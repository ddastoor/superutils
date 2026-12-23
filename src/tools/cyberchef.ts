// CyberChef Data Recipe Workbench (potentials #70 — Software, PC only).
// Chain 75+ binary-safe operations (Base64/32/58/85, Hex/Hexdump, XOR/Brute-Force, AES-256-GCM, RC4,
// ROT/Caesar/Vigenère, hash-wasm MD5/SHA/SHA3/BLAKE2/BLAKE3/HMAC/CRC32, fflate Gzip/Zlib/Deflate,
// URL/IP/Email/Strings extraction, Defang, Entropy, JWT/JSON/CSV/CIDR) with live Magic auto-detect,
// breakpoints, binary file I/O, and bookmarkable #/cyberchef?recipe=... links.
import {
  h, card, stack, row, segmented, button, toggle, textarea,
  downloadBlob, copy, toast, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import {
  CHEF_CATEGORIES, CHEF_OPS, CHEF_OP_MAP, CHEF_STARTER_RECIPES,
  defaultArgsFor, bakeRecipe, detectMagic, formatHexdump,
  serializeRecipe, deserializeRecipe, toBytes, toText,
  type ChefCategory, type RecipeStep, type BakeResult, type MagicSuggestion,
} from '../lib/cyberchef';
import './cyberchef.css';

let stepUid = 1;
const makeStep = (opId: string, args?: Record<string, any>): RecipeStep => ({
  id: `step-${stepUid++}`,
  opId,
  args: { ...defaultArgsFor(opId), ...(args || {}) },
});

const POPULAR_OP_IDS = new Set([
  'from-base64', 'to-base64', 'from-hex', 'to-hex', 'url-decode', 'gunzip', 'gzip',
  'xor', 'xor-bruteforce', 'sha256', 'jwt-decode', 'json-beautify', 'extract-urls', 'defang',
]);

export const mount: Mount = (root) => {
  let activeCat: 'popular' | 'all' | ChefCategory = 'popular';
  let searchQ = '';
  let steps: RecipeStep[] = [];
  let autoBake = true;
  let outputView: 'text' | 'hex' = 'text';

  let inputBytes: Uint8Array = new Uint8Array(0);
  let inputFileName: string | null = null;
  let lastOutput: Uint8Array = new Uint8Array(0);
  let lastMagic: MagicSuggestion | null = null;
  let bakeSeq = 0;
  let unmounted = false;

  const live = h('div', { class: 'cc-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  // =========================================================================
  // PANE 1: OPERATIONS CATALOG
  // =========================================================================
  const searchIn = h('input', {
    type: 'search',
    class: 'input cc-search',
    placeholder: `Search ${CHEF_OPS.length} operations (e.g. base64, gunzip, xor, sha256)…`,
    'aria-label': 'Search CyberChef operations',
  }) as HTMLInputElement;
  searchIn.addEventListener('input', () => {
    searchQ = searchIn.value.trim().toLowerCase();
    renderCatalog();
  });

  const catBar = h('div', { class: 'cc-cats', role: 'group', 'aria-label': 'Operation categories' });
  const opListEl = h('div', { class: 'cc-oplist', tabindex: '0' });

  function renderCategories() {
    const cats: Array<{ id: 'popular' | 'all' | ChefCategory; label: string }> = [
      { id: 'popular', label: 'Popular' },
      ...CHEF_CATEGORIES,
    ];
    catBar.replaceChildren(...cats.map((c) => {
      const btn = h('button', {
        type: 'button',
        class: ['cc-cat-btn', activeCat === c.id && 'is-on'],
        'aria-pressed': String(activeCat === c.id),
        onclick: () => { activeCat = c.id; renderCategories(); renderCatalog(); },
      }, c.label);
      return btn;
    }));
  }

  function renderCatalog() {
    const filtered = CHEF_OPS.filter((op) => {
      if (searchQ) {
        return op.name.toLowerCase().includes(searchQ) ||
               op.desc.toLowerCase().includes(searchQ) ||
               op.id.includes(searchQ);
      }
      if (activeCat === 'popular') return POPULAR_OP_IDS.has(op.id);
      if (activeCat !== 'all' && op.category !== activeCat) return false;
      return true;
    });
    if (!filtered.length) {
      opListEl.replaceChildren(h('div', { class: 'muted small cc-empty' }, 'No operations match that search.'));
      return;
    }
    opListEl.replaceChildren(...filtered.map((op) =>
      h('button', {
        type: 'button',
        class: 'cc-op-btn',
        title: op.desc,
        onclick: () => {
          steps.push(makeStep(op.id));
          renderRecipe();
          if (autoBake) void runBake();
        },
      },
        h('span', { class: 'cc-op-name' }, op.name),
        h('span', { class: 'cc-op-plus', 'aria-hidden': 'true' }, '+'),
      ),
    ));
  }

  const catalogPane = card(`Operations (${CHEF_OPS.length})`, stack(searchIn, catBar, opListEl));
  catalogPane.classList.add('cc-pane', 'cc-pane-ops');

  // =========================================================================
  // PANE 2: RECIPE PIPELINE
  // =========================================================================
  const starterSel = h('select', { class: 'input cc-starter-sel', 'aria-label': 'Load starter recipe' }) as HTMLSelectElement;
  starterSel.appendChild(h('option', { value: '' }, 'Load a starter recipe…'));
  for (const r of CHEF_STARTER_RECIPES) {
    starterSel.appendChild(h('option', { value: r.id }, r.name));
  }
  starterSel.addEventListener('change', () => {
    const pick = CHEF_STARTER_RECIPES.find((r) => r.id === starterSel.value);
    starterSel.value = '';
    if (!pick) return;
    steps = pick.steps.map((s) => makeStep(s.opId, s.args));
    inputFileName = null;
    inputTa.value = pick.sampleInput;
    inputBytes = toBytes(pick.sampleInput);
    syncFileBanner();
    renderRecipe();
    updateMagic();
    void runBake();
    toast(`Loaded recipe: ${pick.name}`, 'ok');
  });

  const recipeListEl = h('div', { class: 'cc-recipe', tabindex: '0' });
  const btnBake = button('Bake', () => void runBake(), { variant: 'primary', icon: 'Play', small: true });
  const autoBakeCb = toggle('Auto-bake', autoBake, (v) => {
    autoBake = v;
    if (v) void runBake();
  });
  const btnClearRecipe = button('Clear', () => {
    steps = [];
    renderRecipe();
    if (autoBake) void runBake();
  }, { variant: 'ghost', small: true });

  const btnShare = button('Share link', () => {
    if (!steps.length) { toast('Add at least one step first.', 'err'); return; }
    const tok = serializeRecipe(steps);
    const url = `${location.origin}${location.pathname}#/cyberchef?recipe=${encodeURIComponent(tok)}`;
    void copy(url).then(() => toast('Copied shareable recipe link', 'ok'));
  }, { variant: 'ghost', icon: 'Link2', small: true });

  const btnSaveJson = button('Save .json', () => {
    const data = JSON.stringify(steps.map(({ opId, args, disabled, breakpoint }) => ({ opId, args, disabled, breakpoint })), null, 2);
    downloadBlob(new Blob([data], { type: 'application/json' }), 'cyberchef-recipe.json');
  }, { variant: 'ghost', icon: 'Download', small: true });

  const loadRecipeInput = h('input', {
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
    'aria-label': 'Load recipe JSON',
  }) as HTMLInputElement;
  loadRecipeInput.addEventListener('change', async () => {
    const f = loadRecipeInput.files?.[0];
    loadRecipeInput.value = '';
    if (!f) return;
    try {
      const arr = JSON.parse(await f.text());
      if (!Array.isArray(arr)) throw new Error('Invalid recipe JSON.');
      steps = arr.filter((x: any) => x?.opId in CHEF_OP_MAP).map((x: any) => ({
        ...makeStep(x.opId, x.args),
        disabled: !!x.disabled,
        breakpoint: !!x.breakpoint,
      }));
      renderRecipe();
      if (autoBake) void runBake();
      toast(`Loaded ${steps.length} recipe steps`, 'ok');
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  });
  const btnLoadJson = button('Load .json', () => loadRecipeInput.click(), { variant: 'ghost', icon: 'Upload', small: true });

  function renderRecipe() {
    if (!steps.length) {
      recipeListEl.replaceChildren(
        h('div', { class: 'muted small cc-empty' }, 'Click any operation on the left (or pick a starter recipe above) to build your pipeline.'),
      );
      return;
    }
    recipeListEl.replaceChildren(...steps.map((st, idx) => {
      const def = CHEF_OP_MAP[st.opId];
      const argEls = def.args.map((argDef) => {
        const curVal = st.args[argDef.key] ?? argDef.default;
        const onVal = (nv: any) => {
          st.args[argDef.key] = nv;
          if (autoBake) void runBake();
        };
        if (argDef.type === 'checkbox') {
          return toggle(argDef.label, Boolean(curVal), onVal);
        }
        if (argDef.type === 'select') {
          const sel = h('select', { class: 'input cc-arg-in', 'aria-label': `${def.name}: ${argDef.label}` }) as HTMLSelectElement;
          for (const [v, l] of (argDef.options || [])) {
            const o = h('option', { value: v }, l) as HTMLOptionElement;
            if (String(curVal) === v) o.selected = true;
            sel.appendChild(o);
          }
          sel.addEventListener('change', () => onVal(sel.value));
          return h('label', { class: 'cc-arg' }, h('span', { class: 'small muted' }, argDef.label), sel);
        }
        const inp = h('input', {
          type: argDef.type === 'number' ? 'number' : 'text',
          class: 'input cc-arg-in',
          value: String(curVal),
          placeholder: argDef.placeholder || '',
          'aria-label': `${def.name}: ${argDef.label}`,
        }) as HTMLInputElement;
        inp.addEventListener('input', () => onVal(argDef.type === 'number' ? Number(inp.value) : inp.value));
        return h('label', { class: 'cc-arg' }, h('span', { class: 'small muted' }, argDef.label), inp);
      });

      const mkMini = (label: string, title: string, active: boolean, fn: () => void) =>
        h('button', { type: 'button', class: ['cc-mini', active && 'is-on'], title, 'aria-label': title, onclick: fn }, label);

      return h('div', { class: ['cc-step', st.disabled && 'is-disabled', st.breakpoint && 'is-break'] },
        h('div', { class: 'cc-step-head' },
          h('strong', { class: 'cc-step-title' }, `${idx + 1}. ${def.name}`),
          h('div', { class: 'cc-step-btns' },
            mkMini('↑', `Move ${def.name} up`, false, () => {
              if (idx === 0) return;
              [steps[idx - 1], steps[idx]] = [steps[idx], steps[idx - 1]];
              renderRecipe();
              if (autoBake) void runBake();
            }),
            mkMini('↓', `Move ${def.name} down`, false, () => {
              if (idx >= steps.length - 1) return;
              [steps[idx + 1], steps[idx]] = [steps[idx], steps[idx + 1]];
              renderRecipe();
              if (autoBake) void runBake();
            }),
            mkMini(st.disabled ? 'Off' : 'On', `${st.disabled ? 'Off' : 'On'}: toggle ${def.name}`, !st.disabled, () => {
              st.disabled = !st.disabled;
              renderRecipe();
              if (autoBake) void runBake();
            }),
            mkMini('BP', `BP: breakpoint after ${def.name}`, !!st.breakpoint, () => {
              st.breakpoint = !st.breakpoint;
              renderRecipe();
              if (autoBake) void runBake();
            }),
            mkMini('×', `Remove ${def.name}`, false, () => {
              steps.splice(idx, 1);
              renderRecipe();
              if (autoBake) void runBake();
            }),
          ),
        ),
        argEls.length ? h('div', { class: 'cc-step-args' }, ...argEls) : null,
      );
    }));
  }

  const recipePane = card('Recipe Pipeline', stack(
    starterSel,
    recipeListEl,
    h('div', { class: 'cc-recipe-bar' }, btnBake, autoBakeCb, btnClearRecipe),
    h('div', { class: 'cc-recipe-bar' }, btnShare, btnSaveJson, btnLoadJson, loadRecipeInput),
  ));
  recipePane.classList.add('cc-pane', 'cc-pane-recipe');

  // =========================================================================
  // PANE 3: INPUT & OUTPUT (BINARY-SAFE)
  // =========================================================================
  const inputTa = textarea({
    rows: 7,
    mono: true,
    placeholder: 'Paste text, Base64, hex, JWT, logs, JSON, or upload a binary file below…',
    onInput: (val) => {
      inputFileName = null;
      inputBytes = toBytes(val);
      syncFileBanner();
      updateMagic();
      if (autoBake) void runBake();
    },
  });
  inputTa.setAttribute('aria-label', 'CyberChef input');

  const fileInput = h('input', { type: 'file', hidden: true, 'aria-label': 'Upload binary file as input' }) as HTMLInputElement;
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { toast('File exceeds 10 MB CyberChef limit.', 'err'); return; }
    inputBytes = new Uint8Array(await f.arrayBuffer());
    inputFileName = f.name;
    inputTa.value = inputBytes.length <= 65536 ? toText(inputBytes) : `[Binary file loaded: ${f.name} — ${fmtBytes(inputBytes.length)}]`;
    syncFileBanner();
    updateMagic();
    if (autoBake) void runBake();
    toast(`Loaded ${f.name} (${fmtBytes(inputBytes.length)})`, 'ok');
  });

  const fileBanner = h('div', { class: 'cc-file-banner' });
  fileBanner.hidden = true;
  function syncFileBanner() {
    if (!inputFileName) { fileBanner.hidden = true; return; }
    fileBanner.hidden = false;
    fileBanner.textContent = `Binary file mode: ${inputFileName} (${fmtBytes(inputBytes.length)}) — typing in the box switches back to text mode.`;
  }

  const magicBanner = h('div', { class: 'cc-magic' });
  magicBanner.hidden = true;

  function updateMagic() {
    lastMagic = detectMagic(inputBytes);
    if (!lastMagic) {
      magicBanner.hidden = true;
      magicBanner.replaceChildren();
      return;
    }
    const sug = lastMagic;
    magicBanner.hidden = false;
    magicBanner.replaceChildren(
      h('div', { class: 'cc-magic-text' },
        h('strong', { class: 'small' }, `Magic: ${sug.label}`),
        h('span', { class: 'mono small muted cc-magic-prev' }, sug.preview),
      ),
      button('Apply Magic', () => {
        steps = sug.steps.map((s) => makeStep(s.opId, s.args));
        renderRecipe();
        void runBake();
        toast(`Applied Magic: ${sug.label}`, 'ok');
      }, { variant: 'primary', icon: 'WandSparkles', small: true }),
    );
  }

  const inStats = h('span', { class: 'mono small muted' }, '0 B');
  const btnUploadIn = button('Open file', () => fileInput.click(), { small: true, variant: 'ghost', icon: 'Upload' });
  const btnClearIn = button('Clear input', () => {
    inputFileName = null;
    inputBytes = new Uint8Array(0);
    inputTa.value = '';
    syncFileBanner();
    updateMagic();
    if (autoBake) void runBake();
  }, { small: true, variant: 'ghost' });

  const outViewSeg = segmented<'text' | 'hex'>(
    [['text', 'Text'], ['hex', 'Hexdump']],
    'text',
    (v) => { outputView = v; renderOutputBuffer(); },
  );
  const outStats = h('div', { class: 'cc-badges' });
  const outError = h('div', { class: 'cc-error' });
  outError.hidden = true;
  const outputTa = textarea({ rows: 9, mono: true, readonly: true, placeholder: 'Baked output appears here…' });
  outputTa.setAttribute('aria-label', 'CyberChef output');

  const btnCopyOut = button('Copy output', () => void copy(outputTa.value).then(() => toast('Copied output', 'ok')), { small: true, icon: 'Copy' });
  const btnDlOut = button('Save binary', () => {
    downloadBlob(new Blob([lastOutput as BlobPart], { type: 'application/octet-stream' }), 'cyberchef-output.bin');
  }, { small: true, icon: 'Download' });
  const btnToInput = button('Output → Input', () => {
    inputBytes = lastOutput.slice();
    inputFileName = null;
    inputTa.value = toText(inputBytes);
    syncFileBanner();
    updateMagic();
    if (autoBake) void runBake();
    toast('Moved output to input', 'ok');
  }, { small: true, variant: 'ghost', icon: 'ArrowUp' });

  function renderOutputBuffer() {
    if (outputView === 'hex') {
      outputTa.value = formatHexdump(lastOutput.subarray(0, 65536), 16) +
        (lastOutput.length > 65536 ? `\n… (${lastOutput.length - 65536} more bytes — use Save binary for full output)` : '');
    } else {
      const s = toText(lastOutput);
      outputTa.value = s.length > 200000 ? s.slice(0, 200000) + `\n… (truncated preview — use Save binary for full ${fmtBytes(lastOutput.length)})` : s;
    }
  }

  async function runBake() {
    const seq = ++bakeSeq;
    inStats.textContent = `${fmtBytes(inputBytes.length)}`;
    outError.hidden = true;
    try {
      const res: BakeResult = await bakeRecipe(inputBytes, steps);
      if (unmounted || seq !== bakeSeq) return;
      lastOutput = res.output;
      renderOutputBuffer();
      const activeCount = res.trace.filter((t) => !t.skipped).length;
      outStats.replaceChildren(
        h('span', { class: 'cc-badge cc-badge-ok' }, `${fmtBytes(res.output.length)}`),
        h('span', { class: 'cc-badge' }, `${activeCount} step${activeCount === 1 ? '' : 's'} · ${res.ms} ms`),
        ...(res.stoppedAtBreakpoint ? [h('span', { class: 'cc-badge cc-badge-bp' }, 'Paused at breakpoint')] : []),
      );
      announce(`Baked ${activeCount} step${activeCount === 1 ? '' : 's'}, output ${fmtBytes(res.output.length)}.`);
    } catch (e) {
      if (unmounted || seq !== bakeSeq) return;
      const msg = errMsg(e);
      outError.textContent = msg;
      outError.hidden = false;
      announce(msg);
    }
  }

  const ioPane = stack(
    card('Input', stack(
      h('div', { class: 'cc-io-head' }, inStats, row(btnUploadIn, btnClearIn, fileInput)),
      fileBanner,
      inputTa,
      magicBanner,
    )),
    card('Output', stack(
      h('div', { class: 'cc-io-head' }, outViewSeg, outStats),
      outError,
      outputTa,
      row(btnCopyOut, btnDlOut, btnToInput),
    )),
  );
  ioPane.classList.add('cc-pane', 'cc-pane-io');

  // Parse optional shareable ?recipe=... from hash query string
  try {
    const qIdx = location.hash.indexOf('?');
    if (qIdx >= 0) {
      const sp = new URLSearchParams(location.hash.slice(qIdx + 1));
      const tok = sp.get('recipe');
      if (tok) steps = deserializeRecipe(tok);
    }
  } catch { /* ignore invalid share token */ }

  renderCategories();
  renderCatalog();
  renderRecipe();

  const board = h('div', { class: 'cc-board' }, catalogPane, recipePane, ioPane);
  root.replaceChildren(live, board);

  if (steps.length) void runBake();

  return () => {
    unmounted = true;
  };
};

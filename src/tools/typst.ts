// Typst Studio (potentials #104 — Documents, PC only).
// Split-pane live Typst editor & vector PDF/SVG typesetter powered by official
// @myriaddreamin/typst-ts-web-compiler + @myriaddreamin/typst-ts-renderer (Rust -> WASM)
// in a dedicated lazy Web Worker with 15 self-hosted fonts and 4 offline @local/* packages.
import {
  h, card, stack, row, button, toggle,
  downloadBlob, toast, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import {
  TYPST_TEMPLATES, TYPST_SNIPPETS, TYPST_FONTS, OFFLINE_TYPST_PACKAGES,
  safeTypstFilename,
  type TypstDiagnostic,
} from '../lib/typst';
import type { TypstAsset, TypstCompileResult } from '../lib/typst-client';
import './typst.css';

function mountSafeSvg(container: HTMLElement, svgText: string) {
  const clean = svgText.replace(/<script[\s\S]*?<\/script>/gi, '');
  const doc = new DOMParser().parseFromString(clean, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
    throw new Error('Could not parse rendered Typst SVG');
  }
  for (const bad of root.querySelectorAll('script, foreignObject')) bad.remove();
  const node = document.importNode(root, true);
  container.replaceChildren(node);
}

export const mount: Mount = (root) => {
  let docName = TYPST_TEMPLATES[0].filename;
  let engineBooted = false;
  let autoCompile = true;
  let compiling = false;
  let pendingRecompile = false;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSvg: string | null = null;
  let zoomPct = 100;
  let assets: TypstAsset[] = [];

  const live = h('div', { class: 'tp-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  // ---- Top Action Toolbar ----
  const tplSel = h('select', { class: 'input tp-tpl-sel', 'aria-label': 'Load Typst template' }) as HTMLSelectElement;
  for (const t of TYPST_TEMPLATES) {
    tplSel.appendChild(h('option', { value: t.id }, t.name));
  }
  tplSel.value = TYPST_TEMPLATES[0].id;

  const autoToggle = toggle('Auto-compile', autoCompile, (v) => {
    autoCompile = v;
    if (v && engineBooted) scheduleCompile();
  });

  const btnCompile = button('Compile', () => void runCompile(false), { small: true, variant: 'primary', icon: 'Play' });
  const btnExportPdf = button('Export PDF', () => void exportPdf(), { small: true, variant: 'primary', icon: 'FileDown' });
  const btnExportSvg = button('Export SVG', () => void exportSvg(), { small: true, icon: 'FileCode' });

  const openInput = h('input', {
    type: 'file',
    accept: '.typ,.txt,text/plain',
    hidden: true,
    'aria-label': 'Open .typ file',
  }) as HTMLInputElement;

  const assetInput = h('input', {
    type: 'file',
    multiple: true,
    accept: '.png,.jpg,.jpeg,.gif,.svg,.typ,.csv,.json,.txt,.toml',
    hidden: true,
    'aria-label': 'Attach project asset file',
  }) as HTMLInputElement;

  const btnOpenTyp = button('Open .typ', () => openInput.click(), { small: true, icon: 'Upload' });
  const btnSaveTyp = button('Save .typ', () => {
    const blob = new Blob([editor.value], { type: 'text/plain;charset=utf-8' });
    const out = safeTypstFilename(docName, 'typ');
    downloadBlob(blob, out);
    toast(`Saved ${out} (${fmtBytes(blob.size)})`, 'ok');
  }, { small: true, icon: 'Save' });
  const btnAttach = button('Attach file', () => assetInput.click(), { small: true, variant: 'ghost', icon: 'Paperclip' });

  // ---- Snippet Strip ----
  const snippetBar = h('div', { class: 'tp-snippets', role: 'group', 'aria-label': 'Insert Typst snippets' },
    ...TYPST_SNIPPETS.map((s) =>
      h('button', {
        type: 'button',
        class: 'tp-chip',
        onclick: () => insertAtCursor(s.code),
      }, s.label),
    ),
  );

  // ---- Attached Assets Strip ----
  const assetBar = h('div', { class: 'tp-assets' });
  assetBar.hidden = true;
  function renderAssets() {
    assetBar.hidden = assets.length === 0;
    assetBar.replaceChildren(
      h('span', { class: 'small muted' }, 'Attached files:'),
      ...assets.map((a, idx) =>
        h('span', { class: 'tp-asset-chip' },
          h('span', { class: 'mono small' }, `${a.name} (${fmtBytes(a.data.length)})`),
          h('button', {
            type: 'button',
            class: 'tp-asset-rm',
            'aria-label': `Remove ${a.name}`,
            onclick: () => {
              assets = assets.filter((_, i) => i !== idx);
              renderAssets();
              if (engineBooted) void runCompile(false);
            },
          }, '×'),
        ),
      ),
    );
  }

  // ---- Offline Packages & Fonts Reference Drawer ----
  const uniqueFamilies = [...new Set(TYPST_FONTS.map((f) => f.family))];
  const refDrawer = h('details', { class: 'tp-ref' },
    h('summary', { class: 'tp-ref-sum' }, 'Offline packages (@local/*) & self-hosted fonts'),
    h('div', { class: 'tp-ref-body' },
      h('div', { class: 'small' },
        h('strong', null, 'Bundled offline packages (no internet): '),
        ...OFFLINE_TYPST_PACKAGES.map((p, i) =>
          h('span', null,
            i > 0 ? ' · ' : '',
            h('code', { class: 'mono' }, `@${p.namespace}/${p.name}:${p.version}`),
            ` (${p.exports.join(', ')})`,
          ),
        ),
      ),
      h('div', { class: 'small muted' },
        h('strong', null, 'Self-hosted fonts: '),
        uniqueFamilies.join(' · '),
        '. Online @preview/* downloads are disabled for offline privacy.',
      ),
    ),
  );

  // ---- Left Pane: Source Editor + Diagnostics ----
  const editor = h('textarea', {
    class: 'input textarea mono tp-editor',
    rows: '22',
    spellcheck: 'false',
    'aria-label': 'Typst source editor',
  }) as HTMLTextAreaElement;
  editor.value = TYPST_TEMPLATES[0].source;

  const editorMeta = h('span', { class: 'small muted mono' }, '');
  function updateEditorMeta() {
    const lines = editor.value.split('\n').length;
    editorMeta.textContent = `${lines} lines · ${editor.value.length.toLocaleString()} chars`;
  }
  updateEditorMeta();

  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      insertAtCursor('  ');
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void runCompile(false);
    }
  });
  editor.addEventListener('input', () => {
    updateEditorMeta();
    if (engineBooted && autoCompile) scheduleCompile();
  });

  const diagBox = h('div', { class: 'tp-diags' });
  diagBox.hidden = true;

  function jumpToLine(line: number | null, col: number | null) {
    if (!line || line < 1) return;
    const parts = editor.value.split('\n');
    let offset = 0;
    for (let i = 0; i < Math.min(line - 1, parts.length); i++) offset += parts[i].length + 1;
    offset += Math.max(0, (col || 1) - 1);
    editor.focus();
    editor.setSelectionRange(offset, offset);
  }

  function renderDiagnostics(diags: TypstDiagnostic[]) {
    diagBox.hidden = diags.length === 0;
    diagBox.replaceChildren(...diags.map((d) => {
      const loc = d.line ? `Line ${d.line}${d.col ? `:${d.col}` : ''}` : d.path;
      return h('div', { class: ['tp-diag', d.severity === 'warning' ? 'is-warn' : 'is-err'] },
        h('div', { class: 'tp-diag-row' },
          h('button', {
            type: 'button',
            class: 'tp-diag-loc mono',
            onclick: () => jumpToLine(d.line, d.col),
          }, loc),
          h('span', { class: 'tp-diag-msg' }, d.message),
        ),
        d.hint ? h('div', { class: 'tp-diag-hint small' }, d.hint) : null,
      );
    }));
  }

  function insertAtCursor(snippet: string) {
    const start = editor.selectionStart ?? editor.value.length;
    const end = editor.selectionEnd ?? editor.value.length;
    editor.value = editor.value.slice(0, start) + snippet + editor.value.slice(end);
    const pos = start + snippet.length;
    editor.focus();
    editor.setSelectionRange(pos, pos);
    updateEditorMeta();
    if (engineBooted && autoCompile) scheduleCompile();
  }

  // ---- Right Pane: Live Vector Preview Stage ----
  const previewMeta = h('span', { class: 'small muted mono' }, 'Engine idle (loads on first compile)');
  const zoomLbl = h('span', { class: 'small mono tp-zoom-lbl' }, '100%');
  const btnZoomOut = button('Zoom −', () => setZoom(zoomPct - 15), { small: true, variant: 'ghost' });
  const btnZoomFit = button('Fit', () => setZoom(100), { small: true, variant: 'ghost' });
  const btnZoomIn = button('Zoom +', () => setZoom(zoomPct + 15), { small: true, variant: 'ghost' });

  const svgHost = h('div', { class: 'tp-svg-host' });
  const statusBanner = h('div', { class: 'tp-status' });
  statusBanner.hidden = true;

  const placeholderBtn = button('Compile & preview', () => void runCompile(false), { variant: 'primary', icon: 'Play' });
  const placeholder = h('div', { class: 'tp-placeholder' },
    h('h4', { class: 'tp-ph-title' }, 'Ready to typeset offline'),
    h('p', { class: 'small muted' },
      'Click Compile & preview (or pick a template / press Ctrl+Enter) to load the Typst Rust WebAssembly compiler and 15 self-hosted fonts locally. Subsequent compiles finish in milliseconds as you type.',
    ),
    placeholderBtn,
  );

  const previewStage = h('div', { class: 'tp-stage' }, statusBanner, placeholder, svgHost);

  function setZoom(pct: number) {
    zoomPct = Math.max(50, Math.min(200, pct));
    zoomLbl.textContent = `${zoomPct}%`;
    svgHost.style.width = `${zoomPct}%`;
  }

  function scheduleCompile() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void runCompile(false);
    }, 300);
  }

  async function runCompile(wantPdf: boolean): Promise<TypstCompileResult | null> {
    if (compiling) {
      pendingRecompile = true;
      return null;
    }
    compiling = true;
    statusBanner.hidden = false;
    statusBanner.textContent = engineBooted ? 'Compiling…' : 'Loading Typst WebAssembly engine…';
    try {
      const { compileTypst } = await import('../lib/typst-client');
      const res = await compileTypst(editor.value, {
        assets,
        wantPdf,
        onProgress: (stage) => {
          statusBanner.hidden = false;
          statusBanner.textContent = stage;
        },
      });
      engineBooted = true;
      statusBanner.hidden = true;
      renderDiagnostics(res.diagnostics);

      if (res.hasError || !res.svg) {
        const count = res.diagnostics.length || 1;
        previewMeta.textContent = `${count} compile error${count === 1 ? '' : 's'} (${res.compileMs} ms)`;
        announce(`Typst compilation failed with ${count} error${count === 1 ? '' : 's'}.`);
        return res;
      }

      lastSvg = res.svg;
      placeholder.hidden = true;
      mountSafeSvg(svgHost, res.svg);
      svgHost.style.width = `${zoomPct}%`;
      previewMeta.textContent = `${res.pageCount} page${res.pageCount === 1 ? '' : 's'} · ${res.widthPt}×${res.heightPt} pt · ${res.compileMs} ms`;
      announce(`Compiled ${res.pageCount} page${res.pageCount === 1 ? '' : 's'} in ${res.compileMs} ms.`);
      return res;
    } catch (err) {
      statusBanner.hidden = true;
      const msg = errMsg(err);
      toast(msg, 'err');
      previewMeta.textContent = 'Compile error';
      announce(`Typst error: ${msg}`);
      return null;
    } finally {
      compiling = false;
      if (pendingRecompile) {
        pendingRecompile = false;
        void runCompile(false);
      }
    }
  }

  async function exportPdf() {
    const res = await runCompile(true);
    if (!res || res.hasError || !res.pdf) {
      toast('Fix compile errors before exporting PDF.', 'err');
      return;
    }
    const blob = new Blob([res.pdf as BlobPart], { type: 'application/pdf' });
    const out = safeTypstFilename(docName, 'pdf');
    downloadBlob(blob, out);
    toast(`Saved ${out} (${res.pageCount} page${res.pageCount === 1 ? '' : 's'}, ${fmtBytes(blob.size)})`, 'ok');
  }

  async function exportSvg() {
    if (!lastSvg || !engineBooted) {
      const res = await runCompile(false);
      if (!res || res.hasError || !res.svg) {
        toast('Fix compile errors before exporting SVG.', 'err');
        return;
      }
    }
    const blob = new Blob([lastSvg!], { type: 'image/svg+xml;charset=utf-8' });
    const out = safeTypstFilename(docName, 'svg');
    downloadBlob(blob, out);
    toast(`Saved ${out} (${fmtBytes(blob.size)})`, 'ok');
  }

  // ---- Template & File Input Events ----
  tplSel.addEventListener('change', () => {
    const tpl = TYPST_TEMPLATES.find((t) => t.id === tplSel.value);
    if (!tpl) return;
    docName = tpl.filename;
    editor.value = tpl.source;
    updateEditorMeta();
    void runCompile(false);
  });

  openInput.addEventListener('change', async () => {
    const f = openInput.files?.[0];
    openInput.value = '';
    if (!f) return;
    docName = f.name;
    editor.value = await f.text();
    updateEditorMeta();
    toast(`Opened ${f.name}`, 'ok');
    void runCompile(false);
  });

  assetInput.addEventListener('change', async () => {
    const files = Array.from(assetInput.files || []);
    assetInput.value = '';
    if (!files.length) return;
    for (const f of files) {
      const data = new Uint8Array(await f.arrayBuffer());
      const cleanName = f.name.replace(/[/\\]+/g, '_');
      const idx = assets.findIndex((a) => a.name === cleanName);
      const entry: TypstAsset = { name: cleanName, data, isText: /\.(typ|csv|json|txt|toml)$/i.test(cleanName) };
      if (idx >= 0) assets[idx] = entry;
      else assets.push(entry);
    }
    renderAssets();
    toast(`Attached ${files.length} file${files.length === 1 ? '' : 's'} (reference by filename in Typst)`, 'ok');
    if (engineBooted) void runCompile(false);
  });

  const leftPane = h('div', { class: 'tp-pane tp-left' },
    h('div', { class: 'tp-pane-head' },
      h('span', { class: 'tp-pane-title' }, 'Typst Markup (/main.typ)'),
      editorMeta,
    ),
    snippetBar,
    editor,
    diagBox,
  );

  const rightPane = h('div', { class: 'tp-pane tp-right' },
    h('div', { class: 'tp-pane-head' },
      previewMeta,
      row(btnZoomOut, zoomLbl, btnZoomIn, btnZoomFit),
    ),
    previewStage,
  );

  root.replaceChildren(
    card(null, stack(
      h('div', { class: 'tp-toolbar' },
        h('div', { class: 'tp-bar-group' }, tplSel, btnCompile, autoToggle),
        h('div', { class: 'tp-bar-group' }, btnOpenTyp, btnAttach, btnSaveTyp, btnExportSvg, btnExportPdf, openInput, assetInput),
      ),
      assetBar,
      refDrawer,
      h('div', { class: 'tp-split' }, leftPane, rightPane),
      live,
    )),
  );

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
  };
};

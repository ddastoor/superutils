// Regex from Examples (potentials #95 — Software, PC only).
// Synthesizes minimal regular expressions from positive & negative examples using Peter M. Stahl's `grex`
// Rust → WebAssembly engine (`@pemistahl/grex`, loaded lazily on first Generate/Preset/Input — zero WASM on open)
// with automatic negative-example tightening, live per-line verification, scratchpad highlighting, and a one-click
// "Try it in the Regex Tester" handoff into `#/regex`.
import type { GrexEngine } from '../wasm/grex';
import {
  h, card, stack, grid2, note, button, field, input, textarea, toggle, select, segmented,
  copy, errMsg, toast, type Mount,
} from '../ui';
import {
  defaultOptions, REGEX_PRESETS, parseExampleLines, synthesizeRegex, buildTesterHref,
  highlightScratchpad, type RegexGenOptions, type SynthesisResult, type AnchorMode,
} from '../lib/regexgen';
import './regexgen.css';

export const mount: Mount = (root) => {
  let grexPromise: Promise<GrexEngine> | null = null;
  const loadGrex = () => (grexPromise ||= import('../wasm/grex').then((m) => m.getGrex()));

  const opts: RegexGenOptions = defaultOptions();
  let hasGenerated = false;
  let lastResult: SynthesisResult | null = null;
  let seq = 0;
  let debounceTimer = 0;

  const live = h('div', { class: 'rg-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  // ---- Inputs
  const posTa = textarea({
    rows: 6,
    mono: true,
    placeholder: 'One matching example per line, e.g.\nINV-2026-001\nINV-2026-042\nINV-2025-999',
  });
  const negTa = textarea({
    rows: 6,
    mono: true,
    placeholder: 'Optional lines that must NOT match, e.g.\nINV-26-001\nORD-2026-001\nINV-2026-ABC',
  });
  const posCountEl = h('span', { class: 'rg-count muted small' }, '0 examples');
  const negCountEl = h('span', { class: 'rg-count muted small' }, '0 exclusions');

  const updateCounts = () => {
    const p = parseExampleLines(posTa.value, opts.trimLines).length;
    const n = parseExampleLines(negTa.value, opts.trimLines).length;
    posCountEl.textContent = `${p} ${p === 1 ? 'example' : 'examples'}`;
    negCountEl.textContent = `${n} ${n === 1 ? 'exclusion' : 'exclusions'}`;
  };

  // ---- Options controls
  const mkOpt = (label: string, key: keyof RegexGenOptions) =>
    toggle(label, Boolean(opts[key]), (v) => {
      (opts as any)[key] = v;
      if (key === 'trimLines') updateCounts();
      if (hasGenerated) scheduleGenerate(0);
    });

  const tDigits = mkOpt('Digits (\\d)', 'digits');
  const tWords = mkOpt('Word chars (\\w)', 'words');
  const tSpace = mkOpt('Whitespace (\\s)', 'whitespace');
  const tNonDigits = mkOpt('Non-digits (\\D)', 'nonDigits');
  const tNonWords = mkOpt('Non-words (\\W)', 'nonWords');
  const tNonSpace = mkOpt('Non-whitespace (\\S)', 'nonWhitespace');

  const tReps = mkOpt('Fold repetitions ({m,n})', 'repetitions');
  const tCase = mkOpt('Case-insensitive (i)', 'caseInsensitive');
  const tCapture = mkOpt('Capturing groups (…)', 'capturingGroups');
  const tEscape = mkOpt('Escape non-ASCII (\\u…)', 'escapeNonAscii');
  const tVerbose = mkOpt('Verbose mode (?x)', 'verbose');
  const tAutoTight = mkOpt('Auto-tighten for negative examples', 'autoTightenNegatives');
  const tTrim = mkOpt('Trim leading/trailing whitespace on lines', 'trimLines');

  const anchorSeg = segmented<AnchorMode>([
    ['both', 'Full line (^…$)'],
    ['word', 'Word (\\b…\\b)'],
    ['start', 'Start (^…)'],
    ['end', 'End (…$)'],
    ['none', 'Unanchored'],
  ], opts.anchors, (v) => {
    opts.anchors = v;
    if (hasGenerated) scheduleGenerate(0);
  });

  const minRepSel = select([['1', '1+ repeat'], ['2', '2+ repeats'], ['3', '3+ repeats']], String(opts.minRepetitions), (v) => {
    opts.minRepetitions = Number(v);
    if (hasGenerated) scheduleGenerate(0);
  }, 'Minimum repetitions');

  const syncOptionControls = () => {
    tDigits.checked = opts.digits;
    tWords.checked = opts.words;
    tSpace.checked = opts.whitespace;
    tNonDigits.checked = opts.nonDigits;
    tNonWords.checked = opts.nonWords;
    tNonSpace.checked = opts.nonWhitespace;
    tReps.checked = opts.repetitions;
    tCase.checked = opts.caseInsensitive;
    tCapture.checked = opts.capturingGroups;
    tEscape.checked = opts.escapeNonAscii;
    tVerbose.checked = opts.verbose;
    tAutoTight.checked = opts.autoTightenNegatives;
    tTrim.checked = opts.trimLines;
    anchorSeg.value = opts.anchors;
    minRepSel.value = String(opts.minRepetitions);
  };

  // ---- Preset buttons
  const presetBar = h('div', { class: 'rg-presets' },
    h('span', { class: 'muted small rg-preset-lbl' }, 'Examples:'),
    ...REGEX_PRESETS.map((pr) => button(pr.label, () => {
      posTa.value = pr.positives.join('\n');
      negTa.value = pr.negatives.join('\n');
      Object.assign(opts, defaultOptions(), pr.options || {});
      syncOptionControls();
      updateCounts();
      void runGenerate();
    }, { small: true, variant: 'ghost' })),
  );

  // ---- Output & Actions
  const outPre = h('pre', { class: 'rg-out-code mono', tabindex: '0', 'aria-label': 'Generated regular expression' });
  const jsOutCode = h('code', { class: 'rg-dialect-code mono' });
  const pyOutCode = h('code', { class: 'rg-dialect-code mono' });
  const noticeSlot = h('div', { class: 'rg-notices' });

  const copyRawBtn = button('Copy pattern', () => {
    if (!lastResult) return;
    void copy(lastResult.rawPattern);
  }, { variant: 'primary', icon: 'Copy' });

  const copyJsBtn = button('Copy JS literal', () => {
    if (!lastResult) return;
    void copy(lastResult.jsLiteral);
  }, { icon: 'Code2', small: true });

  const copyPyBtn = button('Copy Python', () => {
    if (!lastResult) return;
    void copy(lastResult.pythonLiteral);
  }, { icon: 'Copy', small: true });

  const testerLink = h('a', {
    class: 'btn btn-secondary rg-tester-link',
    href: '#/regex',
  }, h('span', null, 'Try it in the Regex Tester →')) as HTMLAnchorElement;

  const generateBtn = button('Generate regex', () => runGenerate(), { variant: 'primary', icon: 'Sparkles' });
  const clearBtn = button('Clear', () => {
    posTa.value = '';
    negTa.value = '';
    hasGenerated = false;
    lastResult = null;
    scratchInput.value = '';
    updateCounts();
    resultSection.hidden = true;
    announce('Cleared examples.');
  }, { variant: 'ghost', icon: 'Trash2' });

  // ---- Live verification list & scratchpad
  const verifySummary = h('div', { class: 'rg-verify-summary' });
  const verifyList = h('div', { class: 'rg-verify-list', tabindex: '0', role: 'region', 'aria-label': 'Example verification results' });

  const scratchInput = input({
    placeholder: 'Type any string to test live against the generated regex…',
    attrs: { class: 'input mono', spellcheck: 'false' },
    onInput: () => renderScratchpad(),
  });
  const scratchPreview = h('div', { class: 'rg-scratch-out mono' });

  function renderScratchpad() {
    if (!lastResult || !scratchInput.value) {
      scratchPreview.replaceChildren(h('span', { class: 'muted small' }, 'Enter text above to see live match highlighting.'));
      return;
    }
    const res = highlightScratchpad(lastResult.jsPattern, lastResult.jsFlags, scratchInput.value);
    const badge = h('span', { class: ['rg-pill', res.matched ? 'rg-pill-ok' : 'rg-pill-no'] }, res.matched ? '✓ Matches' : '✗ No match');
    const hl = h('span', { class: 'rg-scratch-hl' }, ...res.parts.map((pt) => (pt.hit ? h('mark', null, pt.text) : pt.text)));
    scratchPreview.replaceChildren(badge, hl);
  }

  const resultSection = h('div', { class: 'rg-results', hidden: true },
    card('Generated Regex', stack(
      outPre,
      h('div', { class: 'rg-out-actions' }, copyRawBtn, testerLink, copyJsBtn, copyPyBtn),
      h('div', { class: 'rg-dialects' },
        h('div', { class: 'rg-dialect-row' }, h('span', { class: 'muted small' }, 'JavaScript:'), jsOutCode),
        h('div', { class: 'rg-dialect-row' }, h('span', { class: 'muted small' }, 'Python:'), pyOutCode),
      ),
      noticeSlot,
    )),
    card('Verification & Live Test', stack(
      verifySummary,
      verifyList,
      field('Quick live test', scratchInput),
      scratchPreview,
    )),
  );

  async function runGenerate() {
    const my = ++seq;
    const positives = parseExampleLines(posTa.value, opts.trimLines);
    const negatives = parseExampleLines(negTa.value, opts.trimLines);
    updateCounts();

    if (!positives.length) {
      resultSection.hidden = true;
      lastResult = null;
      toast('Enter at least one positive example first', 'info');
      announce('Enter at least one positive example first.');
      return;
    }

    hasGenerated = true;
    announce('Synthesizing regex with grex WebAssembly…');
    let engine: GrexEngine;
    try {
      engine = await loadGrex();
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(`Error loading grex engine: ${errMsg(e)}`);
      return;
    }
    if (my !== seq) return;

    try {
      const res = synthesizeRegex(engine, positives, negatives, opts);
      lastResult = res;

      outPre.textContent = res.rawPattern;
      jsOutCode.textContent = res.jsLiteral;
      pyOutCode.textContent = res.pythonLiteral;
      testerLink.href = buildTesterHref(res, positives, negatives);

      const notices: HTMLElement[] = [];
      if (res.autoTightened.length) {
        notices.push(note(`Auto-tightened for your negative examples: disabled ${res.autoTightened.join(', ')} so all ${negatives.length} exclusion${negatives.length === 1 ? '' : 's'} are rejected.`, 'info'));
      }
      if (res.conflictHint) {
        notices.push(note(res.conflictHint, 'warn'));
      }
      noticeSlot.replaceChildren(...notices);

      const allPosOk = res.positiveMatched === positives.length;
      const allNegOk = res.negativeRejected === negatives.length;
      const summaryPills: HTMLElement[] = [
        h('span', { class: ['rg-pill', allPosOk ? 'rg-pill-ok' : 'rg-pill-err'] },
          `Must match: ${res.positiveMatched}/${positives.length}`),
      ];
      if (negatives.length) {
        summaryPills.push(h('span', { class: ['rg-pill', allNegOk ? 'rg-pill-ok' : 'rg-pill-err'] },
          `Must NOT match: ${res.negativeRejected}/${negatives.length} rejected`));
      }
      verifySummary.replaceChildren(...summaryPills);

      const rows: HTMLElement[] = [];
      for (const c of res.positiveChecks) {
        rows.push(h('div', { class: ['rg-check-row', c.ok ? 'is-ok' : 'is-bad'] },
          h('span', { class: 'rg-check-tag' }, c.ok ? '✓ Match' : '✗ Missed'),
          h('code', { class: 'rg-check-text mono' }, c.text),
        ));
      }
      for (const c of res.negativeChecks) {
        rows.push(h('div', { class: ['rg-check-row', c.ok ? 'is-ok' : 'is-bad'] },
          h('span', { class: 'rg-check-tag' }, c.ok ? '✓ Rejected' : '✗ Leaked'),
          h('code', { class: 'rg-check-text mono' }, c.text),
        ));
      }
      verifyList.replaceChildren(...rows);

      if (!scratchInput.value) scratchInput.value = positives[0] || '';
      renderScratchpad();
      resultSection.hidden = false;
      announce(`Generated regex matching ${res.positiveMatched} of ${positives.length} positive examples.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(`Could not generate regex: ${errMsg(e)}`);
    }
  }

  function scheduleGenerate(delayMs = 180) {
    clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      if (parseExampleLines(posTa.value, opts.trimLines).length > 0) void runGenerate();
    }, delayMs);
  }

  posTa.addEventListener('input', () => {
    updateCounts();
    if (hasGenerated) scheduleGenerate(180);
  });
  negTa.addEventListener('input', () => {
    updateCounts();
    if (hasGenerated) scheduleGenerate(180);
  });

  root.replaceChildren(
    card(null, stack(
      presetBar,
      grid2(
        stack(
          h('div', { class: 'rg-field-head' }, h('strong', null, 'Must match (one per line)'), posCountEl),
          field('Must match examples', posTa),
        ),
        stack(
          h('div', { class: 'rg-field-head' }, h('strong', null, 'Must NOT match (optional)'), negCountEl),
          field('Must NOT match examples', negTa),
        ),
      ),
      h('div', { class: 'rg-gen-bar' }, generateBtn, clearBtn),
      live,
    )),
    card('Pattern Options', stack(
      field('Anchors', anchorSeg),
      h('div', { class: 'rg-opt-group-title muted small' }, 'Character classes'),
      h('div', { class: 'rg-opt-grid' }, tDigits, tWords, tSpace, tNonDigits, tNonWords, tNonSpace),
      h('div', { class: 'rg-opt-group-title muted small' }, 'Structure & matching'),
      h('div', { class: 'rg-opt-grid' }, tReps, tCase, tCapture, tEscape, tVerbose, tAutoTight, tTrim),
      h('div', { class: 'rg-inline-opt' }, field('Repeat threshold', minRepSel)),
    )),
    resultSection,
  );

  updateCounts();

  return () => {
    clearTimeout(debounceTimer);
    seq++;
  };
};

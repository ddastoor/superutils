// Regex from Examples core (potentials #95 — Software, PC only).
// Powered by Peter M. Stahl's `grex` Rust → WebAssembly engine (`@pemistahl/grex`, Apache-2.0) for exact
// DFA-minimized regex synthesis, supplemented with:
//  - JavaScript / Python / PCRE dialect adapters (converting `(?i)` / `(?x)` inline flags cleanly for JS RegExp)
//  - Word-boundary (`\b…\b`) anchor wrapping
//  - Live positive & negative example verification
//  - Automatic anti-overgeneralization refinement when negative ("must NOT match") examples are given
//  - Pre-filled handoff links into SuperUtils' Regex Tester (`#/regex?pattern=…&flags=…&text=…`)
import type { GrexEngine, GrexBuildOptions } from '../wasm/grex';

export type AnchorMode = 'both' | 'start' | 'end' | 'word' | 'none';

export interface RegexGenOptions {
  digits: boolean;
  nonDigits: boolean;
  words: boolean;
  nonWords: boolean;
  whitespace: boolean;
  nonWhitespace: boolean;
  repetitions: boolean;
  minRepetitions: number;
  minSubstringLength: number;
  caseInsensitive: boolean;
  capturingGroups: boolean;
  escapeNonAscii: boolean;
  verbose: boolean;
  anchors: AnchorMode;
  autoTightenNegatives: boolean;
  trimLines: boolean;
}

export function defaultOptions(): RegexGenOptions {
  return {
    digits: true,
    nonDigits: false,
    words: false,
    nonWords: false,
    whitespace: false,
    nonWhitespace: false,
    repetitions: true,
    minRepetitions: 2,
    minSubstringLength: 1,
    caseInsensitive: false,
    capturingGroups: false,
    escapeNonAscii: false,
    verbose: false,
    anchors: 'both',
    autoTightenNegatives: true,
    trimLines: true,
  };
}

export interface LineCheck {
  text: string;
  matched: boolean;
  ok: boolean;
}

export interface SynthesisResult {
  /** Raw PCRE / Rust / Python-compatible regex as emitted by `grex` (with word boundaries if chosen). */
  rawPattern: string;
  /** JavaScript-compatible pattern body (inline `(?i)` / `(?x)` stripped cleanly so `new RegExp(jsPattern, jsFlags)` works). */
  jsPattern: string;
  /** JavaScript RegExp flags (`''` or `'i'`). */
  jsFlags: string;
  /** Copy-ready JavaScript regex literal, e.g. `/^INV-\d{4}-\d{3}$/`. */
  jsLiteral: string;
  /** Copy-ready Python snippet, e.g. `r"^INV-\d{4}-\d{3}$"`. */
  pythonLiteral: string;
  /** Effective options actually used (may differ from requested if auto-tightened for negative examples). */
  effectiveOptions: RegexGenOptions;
  /** Human-readable descriptions of any options disabled automatically so negative examples are rejected. */
  autoTightened: string[];
  /** Verification result for each positive example. */
  positiveChecks: LineCheck[];
  /** Verification result for each negative example. */
  negativeChecks: LineCheck[];
  /** Positive count matched & negative count rejected. */
  positiveMatched: number;
  negativeRejected: number;
  /** Non-empty actionable advice when any negative example still matches despite tightening. */
  conflictHint: string | null;
}

export interface RegexPreset {
  id: string;
  label: string;
  positives: string[];
  negatives: string[];
  options?: Partial<RegexGenOptions>;
}

export const REGEX_PRESETS: RegexPreset[] = [
  {
    id: 'invoices',
    label: 'Invoice IDs',
    positives: ['INV-2026-001', 'INV-2026-042', 'INV-2025-999', 'INV-2024-120'],
    negatives: ['INV-26-001', 'ORD-2026-001', 'INV-2026-1234', 'INV-2026-ABC'],
    options: { digits: true, repetitions: true, anchors: 'both' },
  },
  {
    id: 'dates',
    label: 'ISO Dates',
    positives: ['2026-01-05', '2025-12-31', '2024-07-19', '2023-11-02'],
    negatives: ['2026/01/05', '26-01-05', '2026-1-5', 'not-a-date'],
    options: { digits: true, repetitions: true, anchors: 'both' },
  },
  {
    id: 'semver',
    label: 'SemVer tags',
    positives: ['v1.0.0', 'v1.23.4', 'v2.10.15', 'v0.9.1'],
    negatives: ['1.0.0', 'v1.2', 'v1.2.3.4', 'version-1'],
    options: { digits: true, repetitions: true, anchors: 'both' },
  },
  {
    id: 'hex',
    label: 'Hex Colours',
    positives: ['#ff00aa', '#12ab34', '#000000', '#FFFFFF'],
    negatives: ['#ggg000', 'ff00aa', '#12345', '#1234567'],
    options: { digits: false, words: false, caseInsensitive: true, repetitions: true, anchors: 'both' },
  },
  {
    id: 'levels',
    label: 'Log Levels',
    positives: ['ERROR', 'WARN', 'WARNING', 'INFO', 'DEBUG'],
    negatives: ['TRACE', 'VERBOSE', 'OK', 'ERR'],
    options: { digits: false, words: false, repetitions: false, anchors: 'word' },
  },
  {
    id: 'pincode',
    label: 'PIN / Postal Codes',
    positives: ['400001', '110001', '560034', '600002'],
    negatives: ['40001', '4000012', '40000A', 'ABC123'],
    options: { digits: true, repetitions: true, anchors: 'both' },
  },
];

/** Parse newline-separated example text into non-empty deduplicated lines. */
export function parseExampleLines(raw: string, trimLines = true): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of raw.replace(/\r\n/g, '\n').split('\n')) {
    const val = trimLines ? line.trim() : line;
    if (!val) continue;
    if (!seen.has(val)) {
      seen.add(val);
      out.push(val);
    }
  }
  return out;
}

/** Extract leading inline flag group `(?i)`, `(?x)`, `(?ix)` emitted by `grex`. */
export function splitInlineFlags(raw: string): { flags: string; body: string } {
  const m = /^\(\?([a-z]+)\)(.*)$/s.exec(raw);
  if (!m) return { flags: '', body: raw };
  return { flags: m[1], body: m[2] };
}

/** Wrap an unanchored pattern in `\b…\b` safely (wrapping top-level alternations in `(?:…)`). */
export function wrapWordBoundaries(pattern: string): string {
  // Check whether `pattern` contains an unparenthesized top-level `|`
  let depth = 0;
  let inClass = false;
  let hasTopAlt = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '[' && !inClass) inClass = true;
    else if (ch === ']' && inClass) inClass = false;
    else if (!inClass) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (ch === '|' && depth === 0) { hasTopAlt = true; break; }
    }
  }
  return hasTopAlt ? `\\b(?:${pattern})\\b` : `\\b${pattern}\\b`;
}

/** Clean up grex's unnecessary `\-` escape outside character classes so JS `/u` mode is happy too. */
export function normalizeForJs(pattern: string): string {
  let out = '';
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '\\' && i + 1 < pattern.length) {
      const next = pattern[i + 1];
      if (!inClass && next === '-') {
        out += '-';
        i++;
        continue;
      }
      out += ch + next;
      i++;
      continue;
    }
    if (ch === '[' && !inClass) inClass = true;
    else if (ch === ']' && inClass) inClass = false;
    out += ch;
  }
  return out;
}

/** Format a JS regex literal `/pattern/flags` escaping unescaped forward slashes. */
export function formatJsLiteral(jsPattern: string, jsFlags: string): string {
  let escaped = '';
  let inClass = false;
  for (let i = 0; i < jsPattern.length; i++) {
    const ch = jsPattern[i];
    if (ch === '\\' && i + 1 < jsPattern.length) {
      escaped += ch + jsPattern[i + 1];
      i++;
      continue;
    }
    if (ch === '[' && !inClass) inClass = true;
    else if (ch === ']' && inClass) inClass = false;
    if (ch === '/' && !inClass) escaped += '\\/';
    else escaped += ch;
  }
  return `/${escaped || '(?:)'}/${jsFlags}`;
}

/** Format a copy-ready Python raw string literal. */
export function formatPythonLiteral(rawPattern: string): string {
  if (!rawPattern.includes('"') && !rawPattern.endsWith('\\')) return `r"${rawPattern}"`;
  if (!rawPattern.includes("'") && !rawPattern.endsWith('\\')) return `r'${rawPattern}'`;
  return JSON.stringify(rawPattern);
}

/** Build a single regex with `grex` WASM + dialect conversion. */
function runGrexOnce(engine: GrexEngine, positives: string[], opts: RegexGenOptions): { rawPattern: string; jsPattern: string; jsFlags: string } {
  const buildOpts = (verbose: boolean): GrexBuildOptions => ({
    digits: opts.digits,
    nonDigits: opts.nonDigits,
    words: opts.words,
    nonWords: opts.nonWords,
    whitespace: opts.whitespace,
    nonWhitespace: opts.nonWhitespace,
    repetitions: opts.repetitions,
    minRepetitions: opts.minRepetitions,
    minSubstringLength: opts.minSubstringLength,
    caseInsensitive: opts.caseInsensitive,
    capturingGroups: opts.capturingGroups,
    escapeNonAscii: opts.escapeNonAscii,
    verbose,
    startAnchor: opts.anchors === 'both' || opts.anchors === 'start',
    endAnchor: opts.anchors === 'both' || opts.anchors === 'end',
  });

  let raw = engine.build(positives, buildOpts(opts.verbose));
  let compact = opts.verbose ? engine.build(positives, buildOpts(false)) : raw;

  if (opts.anchors === 'word') {
    const rSplit = splitInlineFlags(raw);
    const wrappedR = wrapWordBoundaries(rSplit.body);
    raw = rSplit.flags ? `(?${rSplit.flags})${wrappedR}` : wrappedR;

    const cSplit = splitInlineFlags(compact);
    const wrappedC = wrapWordBoundaries(cSplit.body);
    compact = cSplit.flags ? `(?${cSplit.flags})${wrappedC}` : wrappedC;
  }

  const cSplit = splitInlineFlags(compact);
  const jsPattern = normalizeForJs(cSplit.body);
  const needI = cSplit.flags.includes('i') || opts.caseInsensitive;
  const needU = jsPattern.includes('\\u{');
  const jsFlags = `${needI ? 'i' : ''}${needU ? 'u' : ''}`;
  return { rawPattern: raw, jsPattern, jsFlags };
}

/** Compile a JS RegExp safely and test an array of examples. */
export function compileJsRegex(jsPattern: string, jsFlags: string): RegExp {
  return new RegExp(jsPattern, jsFlags);
}

export function testExamples(re: RegExp, positives: string[], negatives: string[]): {
  positiveChecks: LineCheck[];
  negativeChecks: LineCheck[];
  positiveMatched: number;
  negativeRejected: number;
} {
  const positiveChecks = positives.map((text) => {
    const matched = re.test(text);
    return { text, matched, ok: matched };
  });
  const negativeChecks = negatives.map((text) => {
    const matched = re.test(text);
    return { text, matched, ok: !matched };
  });
  return {
    positiveChecks,
    negativeChecks,
    positiveMatched: positiveChecks.filter((c) => c.ok).length,
    negativeRejected: negativeChecks.filter((c) => c.ok).length,
  };
}

type TightenableKey = 'nonWhitespace' | 'nonDigits' | 'nonWords' | 'words' | 'whitespace' | 'digits' | 'repetitions' | 'caseInsensitive';

const TIGHTEN_ORDER: Array<{ key: TightenableKey; label: string }> = [
  { key: 'nonWhitespace', label: 'Non-whitespace (\\S)' },
  { key: 'nonDigits', label: 'Non-digits (\\D)' },
  { key: 'nonWords', label: 'Non-words (\\W)' },
  { key: 'words', label: 'Words (\\w)' },
  { key: 'whitespace', label: 'Whitespace (\\s)' },
  { key: 'digits', label: 'Digits (\\d)' },
  { key: 'repetitions', label: 'Repetitions ({m,n})' },
  { key: 'caseInsensitive', label: 'Case-insensitive (i)' },
];

/** Synthesize a regex from positive & optional negative examples using `grex` WASM + smart tightening. */
export function synthesizeRegex(
  engine: GrexEngine,
  positives: string[],
  negatives: string[],
  requested: RegexGenOptions,
): SynthesisResult {
  if (!positives.length) {
    throw new Error('Add at least one example that should match.');
  }

  let effective: RegexGenOptions = { ...requested };
  let built = runGrexOnce(engine, positives, effective);
  let re = compileJsRegex(built.jsPattern, built.jsFlags);
  let checks = testExamples(re, positives, negatives);
  const autoTightened: string[] = [];

  // If any negative example leaked and auto-tighten is enabled, search minimal option drops
  if (requested.autoTightenNegatives && negatives.length > 0 && checks.negativeRejected < negatives.length) {
    const active = TIGHTEN_ORDER.filter((item) => Boolean(requested[item.key]));
    let found = false;

    // 1. Try dropping a single active generalization first (preserves maximum generality!)
    for (const item of active) {
      const candOpts: RegexGenOptions = { ...requested, [item.key]: false };
      const candBuilt = runGrexOnce(engine, positives, candOpts);
      const candChecks = testExamples(compileJsRegex(candBuilt.jsPattern, candBuilt.jsFlags), positives, negatives);
      if (candChecks.positiveMatched === positives.length && candChecks.negativeRejected === negatives.length) {
        effective = candOpts;
        built = candBuilt;
        checks = candChecks;
        autoTightened.push(item.label);
        found = true;
        break;
      }
    }

    // 2. Otherwise cumulatively drop broadest-to-narrowest generalizations until 0 negatives leak
    if (!found && active.length > 1) {
      const candOpts: RegexGenOptions = { ...requested };
      const dropped: string[] = [];
      for (const item of active) {
        candOpts[item.key] = false;
        dropped.push(item.label);
        const candBuilt = runGrexOnce(engine, positives, candOpts);
        const candChecks = testExamples(compileJsRegex(candBuilt.jsPattern, candBuilt.jsFlags), positives, negatives);
        if (candChecks.positiveMatched === positives.length && candChecks.negativeRejected === negatives.length) {
          effective = { ...candOpts };
          built = candBuilt;
          checks = candChecks;
          autoTightened.push(...dropped);
          found = true;
          break;
        }
      }
    }
  }

  let conflictHint: string | null = null;
  if (checks.negativeRejected < negatives.length) {
    const posSet = new Set(positives.map((s) => (effective.caseInsensitive ? s.toLowerCase() : s)));
    const leaked = checks.negativeChecks.filter((c) => !c.ok).map((c) => c.text);
    const hasExactConflict = leaked.some((s) => posSet.has(effective.caseInsensitive ? s.toLowerCase() : s));
    if (hasExactConflict) {
      conflictHint = 'At least one “Must NOT match” line also appears in “Must match” — remove the duplicate or disable case-insensitive matching.';
    } else if (effective.anchors !== 'both') {
      conflictHint = 'A negative example contains a matching substring. Switch anchors to “Full line (^…$)” to require an exact whole-line match.';
    } else if (!requested.autoTightenNegatives) {
      conflictHint = 'Enable “Auto-tighten for negative examples” or turn off character-class generalizations to reject the highlighted negative lines.';
    } else {
      conflictHint = 'Some negative examples still match this pattern; review the highlighted rows below.';
    }
  }

  return {
    rawPattern: built.rawPattern,
    jsPattern: built.jsPattern,
    jsFlags: built.jsFlags,
    jsLiteral: formatJsLiteral(built.jsPattern, built.jsFlags),
    pythonLiteral: formatPythonLiteral(built.rawPattern),
    effectiveOptions: effective,
    autoTightened,
    positiveChecks: checks.positiveChecks,
    negativeChecks: checks.negativeChecks,
    positiveMatched: checks.positiveMatched,
    negativeRejected: checks.negativeRejected,
    conflictHint,
  };
}

/** Build a `#/regex?...` URL pre-populated with the synthesized pattern, flags, and sample lines. */
export function buildTesterHref(res: SynthesisResult, positives: string[], negatives: string[]): string {
  const needsMultiline = res.jsPattern.startsWith('^') || res.jsPattern.endsWith('$');
  const flags = `g${needsMultiline ? 'm' : ''}${res.jsFlags}`;
  const sampleLines = [...positives, ...negatives].join('\n');
  const qs = new URLSearchParams({
    pattern: res.jsPattern,
    flags,
    text: sampleLines,
  });
  return `#/regex?${qs.toString()}`;
}

/** Evaluate a single scratchpad line against the generated pattern and return match spans for live highlighting. */
export function highlightScratchpad(jsPattern: string, jsFlags: string, input: string): { matched: boolean; parts: Array<{ text: string; hit: boolean }> } {
  if (!input) return { matched: false, parts: [] };
  const flags = jsFlags.includes('g') ? jsFlags : `${jsFlags}g`;
  const re = new RegExp(jsPattern, flags);
  const parts: Array<{ text: string; hit: boolean }> = [];
  let last = 0;
  let matched = false;
  let guard = 0;
  for (const m of input.matchAll(re)) {
    if (++guard > 200) break;
    const idx = m.index ?? 0;
    const len = m[0].length;
    matched = true;
    if (idx > last) parts.push({ text: input.slice(last, idx), hit: false });
    if (len > 0) parts.push({ text: m[0], hit: true });
    last = idx + len;
    if (len === 0) break;
  }
  if (last < input.length) parts.push({ text: input.slice(last), hit: false });
  return { matched, parts };
}

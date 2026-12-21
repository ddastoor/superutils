// Exhaustive unit tests for Regex from Examples (potentials #95):
// Instantiates official `@pemistahl/grex` Rust → WebAssembly (`grex_bg.wasm`) directly in Node and tests:
//  - DFA trie minimization, digit (\d), word (\w), whitespace (\s), negated classes (\D/\W/\S), repetitions ({m,n}),
//    case-insensitive (?i) → JS flag conversion, capturing groups, non-ASCII escaping, verbose mode (?x)
//  - All 5 anchor modes (both ^…$, start ^…, end …$, word \b…\b, unanchored)
//  - Automatic negative-example anti-overgeneralization tightening (single-option drop & cumulative drop)
//  - Unavoidable negative conflict diagnostics (duplicate line, substring leak without anchors)
//  - Every built-in preset matching 100% of positives & rejecting 100% of negatives
//  - Regex Tester handoff URL builder, scratchpad highlighter, and edge cases (empty, Unicode, regex metachars)
import { readFileSync } from 'node:fs';

export default async (t, { load }) => {
  const { initGrex } = await load('/src/wasm/grex.ts');
  const rg = await load('/src/lib/regexgen.ts');

  const wasmBytes = readFileSync(new URL('../../node_modules/@pemistahl/grex/browser/grex_bg.wasm', import.meta.url));
  const engine = await initGrex(wasmBytes);

  // ---- 1. Core grex synthesis & options ----
  const invRes = rg.synthesizeRegex(
    engine,
    ['INV-2026-001', 'INV-2026-042', 'INV-2025-999'],
    ['INV-26-001', 'ORD-2026-001', 'INV-2026-ABC'],
    rg.defaultOptions(),
  );
  t.eq(invRes.jsPattern, '^INV-\\d{4}-\\d{3}$', 'synthesizes clean compact invoice regex with \\d and {m,n}');
  t.eq(invRes.jsFlags, '', 'case-sensitive JS flags empty');
  t.eq(invRes.jsLiteral, '/^INV-\\d{4}-\\d{3}$/', 'formats JS literal cleanly');
  t.eq(invRes.positiveMatched, 3, 'all 3 invoice positives match');
  t.eq(invRes.negativeRejected, 3, 'all 3 invoice negatives rejected');
  t.eq(invRes.autoTightened.length, 0, 'no tightening needed when pattern already rejects all negatives');
  t.eq(invRes.conflictHint, null, 'no conflict hint');

  // Verify JS RegExp works in BOTH default and /u Unicode mode!
  const reU = new RegExp(invRes.jsPattern, 'u');
  t.ok(reU.test('INV-2026-001') && !reU.test('INV-2026-ABC'), 'normalized JS pattern compiles & runs cleanly under /u flag');

  // ---- 2. Case-insensitive (?i) flag translation for JS ----
  const ciRes = rg.synthesizeRegex(
    engine,
    ['hello', 'Hello', 'HELLO'],
    ['world', 'hell'],
    { ...rg.defaultOptions(), digits: false, repetitions: false, caseInsensitive: true },
  );
  t.ok(ciRes.rawPattern.startsWith('(?i)'), 'raw PCRE/Rust output carries inline (?i)');
  t.ok(!ciRes.jsPattern.includes('(?i)'), 'JS pattern strips inline (?i)');
  t.eq(ciRes.jsFlags, 'i', 'JS flags carries i');
  t.eq(ciRes.jsLiteral, '/^hello$/i', 'JS literal moves i to trailing flag');
  t.eq(ciRes.positiveMatched, 3, 'all case variants match');
  t.eq(ciRes.negativeRejected, 2, 'negatives rejected');

  // ---- 3. Anchor modes: start, end, word, none ----
  const wordRes = rg.synthesizeRegex(
    engine,
    ['ERROR', 'WARN', 'INFO'],
    ['ERRORS', 'WARNING', 'MYINFO'],
    { ...rg.defaultOptions(), digits: false, repetitions: false, anchors: 'word' },
  );
  t.ok(wordRes.jsPattern.startsWith('\\b') && wordRes.jsPattern.endsWith('\\b'), 'word mode wraps pattern in \\b…\\b');
  t.eq(wordRes.positiveMatched, 3, 'word mode matches standalone words');
  t.eq(wordRes.negativeRejected, 3, 'word mode rejects longer words containing the token');
  const wordRe = new RegExp(wordRes.jsPattern);
  t.ok(wordRe.test('2026 [ERROR] failed'), 'word mode matches embedded token in log line');
  t.ok(!wordRe.test('2026 [ERRORS] failed'), 'word mode does not match substring of larger word');

  const startRes = rg.synthesizeRegex(engine, ['foo1', 'foo2'], ['barfoo1'], { ...rg.defaultOptions(), anchors: 'start' });
  t.ok(startRes.jsPattern.startsWith('^') && !startRes.jsPattern.endsWith('$'), 'start anchor only');
  t.eq(startRes.positiveMatched, 2, 'start anchor matches positives');
  t.eq(startRes.negativeRejected, 1, 'start anchor rejects prefixed negative');

  const endRes = rg.synthesizeRegex(engine, ['a.png', 'b.png'], ['a.png.bak'], { ...rg.defaultOptions(), anchors: 'end' });
  t.ok(!endRes.jsPattern.startsWith('^') && endRes.jsPattern.endsWith('$'), 'end anchor only');
  t.eq(endRes.negativeRejected, 1, 'end anchor rejects suffixed negative');

  const noneRes = rg.synthesizeRegex(engine, ['cat', 'car'], ['dog'], { ...rg.defaultOptions(), digits: false, repetitions: false, anchors: 'none' });
  t.ok(!noneRes.jsPattern.startsWith('^') && !noneRes.jsPattern.endsWith('$'), 'unanchored omits ^ and $');
  t.ok(new RegExp(noneRes.jsPattern).test('my cat ran'), 'unanchored matches inside sentence');

  // ---- 4. Automatic negative-example tightening ----
  // Positives 'A1', 'A2'; Negative 'A9' — with digits=true, grex produces ^A\d$ which leaks 'A9'!
  // Auto-tightening should drop Digits (\d) so grex produces ^A[12]$, rejecting 'A9'!
  const tight1 = rg.synthesizeRegex(
    engine,
    ['A1', 'A2'],
    ['A9'],
    { ...rg.defaultOptions(), digits: true, repetitions: true, autoTightenNegatives: true },
  );
  t.eq(tight1.positiveMatched, 2, 'auto-tightened matches all positives');
  t.eq(tight1.negativeRejected, 1, 'auto-tightened rejects negative A9');
  t.ok(tight1.autoTightened.some((s) => /Digits/i.test(s)), `reports auto-tightened Digits (${tight1.autoTightened.join(', ')})`);
  t.eq(tight1.conflictHint, null, 'no conflict hint after successful tightening');

  // Cumulative tightening: words + digits both active, negative leaks even if only words is dropped
  const tight2 = rg.synthesizeRegex(
    engine,
    ['code-11', 'code-22'],
    ['code-99', 'test-11'],
    { ...rg.defaultOptions(), digits: true, words: true, repetitions: true, autoTightenNegatives: true },
  );
  t.eq(tight2.positiveMatched, 2, 'cumulative tighten matches all positives');
  t.eq(tight2.negativeRejected, 2, 'cumulative tighten rejects both negatives');
  t.ok(tight2.autoTightened.length >= 2, 'reports multiple auto-tightened generalizations');

  // When autoTightenNegatives is OFF, negative leaks and conflictHint advises enabling it
  const noTight = rg.synthesizeRegex(
    engine,
    ['A1', 'A2'],
    ['A9'],
    { ...rg.defaultOptions(), digits: true, autoTightenNegatives: false },
  );
  t.eq(noTight.negativeRejected, 0, 'without auto-tighten, ^A\\d$ leaks A9');
  t.ok(noTight.conflictHint && /Auto-tighten/i.test(noTight.conflictHint), 'conflictHint suggests enabling auto-tighten');

  // ---- 5. Unavoidable conflicts: duplicate example & unanchored substring leak ----
  const dupConflict = rg.synthesizeRegex(engine, ['same'], ['same'], rg.defaultOptions());
  t.eq(dupConflict.negativeRejected, 0, 'identical positive & negative cannot both succeed');
  t.ok(dupConflict.conflictHint && /also appears/i.test(dupConflict.conflictHint), 'detects duplicate positive/negative conflict');

  const subConflict = rg.synthesizeRegex(
    engine,
    ['cat'],
    ['caterpillar'],
    { ...rg.defaultOptions(), digits: false, repetitions: false, anchors: 'none' },
  );
  t.eq(subConflict.negativeRejected, 0, 'unanchored cat matches caterpillar');
  t.ok(subConflict.conflictHint && /Full line/i.test(subConflict.conflictHint), 'suggests Full line anchors on substring leak');

  // ---- 6. Verbose mode, Capturing groups, Escape non-ASCII, Metacharacters & Unicode ----
  const verbRes = rg.synthesizeRegex(
    engine,
    ['alpha-1', 'beta-2'],
    [],
    { ...rg.defaultOptions(), verbose: true },
  );
  t.ok(verbRes.rawPattern.includes('\n') && verbRes.rawPattern.startsWith('(?x)'), 'verbose raw pattern is multiline with (?x)');
  t.ok(!verbRes.jsPattern.includes('(?x)'), 'JS pattern remains compact & valid RegExp even in verbose mode');
  t.eq(verbRes.positiveMatched, 2, 'verbose mode still verifies positives via compact JS pattern');

  const capRes = rg.synthesizeRegex(
    engine,
    ['foo-1', 'bar-1'],
    [],
    { ...rg.defaultOptions(), digits: false, repetitions: false, capturingGroups: true },
  );
  t.ok(capRes.jsPattern.includes('(bar|foo)') || capRes.jsPattern.includes('(foo|bar)'), `capturingGroups uses () not (?:): ${capRes.jsPattern}`);

  const metaExamples = ['price: $10.00 (USD)', 'price: $25.50 (USD)', 'a/b/c?x=1&y=2'];
  const metaRes = rg.synthesizeRegex(engine, metaExamples, ['price: $10.00 (EUR)'], { ...rg.defaultOptions(), digits: false, repetitions: false });
  t.eq(metaRes.positiveMatched, 3, 'metacharacters ($ . ( ) / ? &) escaped accurately');
  t.eq(metaRes.negativeRejected, 1, 'metacharacter negative rejected');
  t.ok(metaRes.jsLiteral.includes('\\/'), 'JS literal escapes forward slashes');

  const uniRes = rg.synthesizeRegex(engine, ['नमस्ते 1', 'नमस्ते 2'], ['hello 1'], { ...rg.defaultOptions(), escapeNonAscii: true });
  t.ok(uniRes.rawPattern.includes('\\u{'), 'escapeNonAscii escapes Devanagari code points');
  t.eq(uniRes.positiveMatched, 2, 'Unicode positives match');
  t.eq(uniRes.negativeRejected, 1, 'Unicode negative rejected');

  // ---- 7. All 6 built-in presets match 100% of positives & reject 100% of negatives ----
  for (const pr of rg.REGEX_PRESETS) {
    const res = rg.synthesizeRegex(engine, pr.positives, pr.negatives, { ...rg.defaultOptions(), ...(pr.options || {}) });
    t.eq(res.positiveMatched, pr.positives.length, `preset "${pr.id}": 100% positives matched`);
    t.eq(res.negativeRejected, pr.negatives.length, `preset "${pr.id}": 100% negatives rejected`);
    t.eq(res.conflictHint, null, `preset "${pr.id}": zero conflict hints`);
  }

  // ---- 8. Helpers: parseExampleLines, buildTesterHref, highlightScratchpad, empty error ----
  t.eq(rg.parseExampleLines(' a \r\n\n b \na\n  \n', true).join(','), 'a,b', 'parseExampleLines trims, skips blanks, dedupes');
  t.eq(rg.parseExampleLines(' a \n a ', false).join('|'), ' a ', 'parseExampleLines respects trimLines=false');

  const href = rg.buildTesterHref(invRes, ['INV-2026-001'], ['ORD-2026-001']);
  t.ok(href.startsWith('#/regex?'), 'buildTesterHref points to #/regex');
  const parsedQs = new URLSearchParams(href.slice('#/regex?'.length));
  t.eq(parsedQs.get('pattern'), invRes.jsPattern, 'handoff URL carries exact JS pattern');
  t.eq(parsedQs.get('flags'), 'gm', 'anchored handoff URL adds gm flags for multiline sample testing');
  t.ok((parsedQs.get('text') || '').includes('INV-2026-001') && (parsedQs.get('text') || '').includes('ORD-2026-001'), 'handoff URL includes both positive and negative lines');

  const hl = rg.highlightScratchpad('\\d{3}', '', 'id 123 and 456!');
  t.ok(hl.matched, 'highlightScratchpad detects match');
  t.eq(hl.parts.filter((p) => p.hit).map((p) => p.text).join(','), '123,456', 'highlightScratchpad marks all hit spans');

  let emptyErr = '';
  try { rg.synthesizeRegex(engine, [], [], rg.defaultOptions()); } catch (e) { emptyErr = e.message; }
  t.ok(/at least one/i.test(emptyErr), 'rejects empty positive examples list');
};

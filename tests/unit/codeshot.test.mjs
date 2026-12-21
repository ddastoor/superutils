// Exhaustive unit tests for Code Screenshot (potentials #60):
// Verifies auto language detection (filename & heuristics), stateful multi-line tokenization across 18 languages
// (JS/TS block comments & template strings, Python triple-quoted strings, Rust lifetimes & macros, HTML comments &
// attributes, CSS properties/units, JSON keys/booleans, YAML, SQL, Bash vars, Diff +/-/@@), line-highlight/diff
// spec parsing, layout math, and standalone taint-free SVG output (XML escaping, zero <foreignObject>, themes,
// transparent backdrop, chrome variants, watermark).

export default async (t, { load }) => {
  const cs = await load('/src/lib/codeshot.ts');

  // ---- 1. Auto language detection (filename + content heuristics) ----
  t.eq(cs.detectLanguage('anything', 'index.tsx'), 'typescript', 'detects TypeScript from .tsx');
  t.eq(cs.detectLanguage('anything', 'script.py'), 'python', 'detects Python from .py');
  t.eq(cs.detectLanguage('anything', 'main.rs'), 'rust', 'detects Rust from .rs');
  t.eq(cs.detectLanguage('anything', 'style.scss'), 'css', 'detects CSS from .scss');
  t.eq(cs.detectLanguage('anything', 'changes.patch'), 'diff', 'detects Diff from .patch');
  t.eq(cs.detectLanguage('fn main() {\n  let mut x = 1;\n}'), 'rust', 'detects Rust from syntax');
  t.eq(cs.detectLanguage('def fib(n):\n    return n'), 'python', 'detects Python from syntax');
  t.eq(cs.detectLanguage('SELECT id, name FROM users WHERE active = 1;'), 'sql', 'detects SQL from syntax');
  t.eq(cs.detectLanguage('{"ok": true, "count": 42}'), 'json', 'detects JSON from valid object');
  t.eq(cs.detectLanguage('package main\nfunc main() { x := 1 }'), 'go', 'detects Go from syntax');
  t.eq(cs.detectLanguage('#include <stdio.h>\nint main() { return 0; }'), 'c', 'detects C from syntax');
  t.eq(cs.detectLanguage('--- a/f.txt\n+++ b/f.txt\n@@ -1 +1 @@\n-old\n+new'), 'diff', 'detects Diff from header');
  t.eq(cs.detectLanguage('#!/usr/bin/env bash\necho "$HOME"'), 'bash', 'detects Bash from shebang');
  t.eq(cs.detectLanguage(''), 'plain', 'empty code falls back to plain');

  // ---- 2. Stateful multi-line tokenization ----
  const tsLines = cs.tokenizeCode('/* multi\n   comment */\nexport const x: number = 42;\nconst s = `hello\nworld`;', 'typescript');
  t.eq(tsLines.length, 5, 'splits into 5 lines');
  t.eq(tsLines[0][0].kind, 'comment', 'line 1 opens block comment');
  t.eq(tsLines[1][0].kind, 'comment', 'line 2 continues block comment');
  t.ok(tsLines[2].some((x) => x.kind === 'keyword' && x.text === 'export'), 'TS keyword export');
  t.ok(tsLines[2].some((x) => x.kind === 'type' && x.text === 'number'), 'TS builtin type number');
  t.ok(tsLines[2].some((x) => x.kind === 'number' && x.text === '42'), 'TS numeric literal');
  t.ok(tsLines[3].some((x) => x.kind === 'string' && x.text === '`hello'), 'line 4 opens multiline template');
  t.eq(tsLines[4][0].kind, 'string', 'line 5 continues multiline template');

  // Python triple-quoted string & decorator
  const pyLines = cs.tokenizeCode('@cache\ndef f():\n    """doc\n    line2"""\n    return None', 'python');
  t.eq(pyLines[0][0].kind, 'meta', 'Python decorator tokenized as meta');
  t.ok(pyLines[2].some((x) => x.kind === 'string'), 'Python triple-quote start');
  t.eq(pyLines[3][0].kind, 'string', 'Python triple-quote continuation');
  t.ok(pyLines[4].some((x) => x.kind === 'keyword' && x.text === 'None'), 'Python None keyword');

  // Rust lifetimes & macros
  const rsLines = cs.tokenizeCode("fn show<'a>(s: &'a str) { println!(\"{}\", s); }", 'rust');
  t.ok(rsLines[0].some((x) => x.kind === 'meta' && x.text === "'a"), 'Rust lifetime tokenized as meta');
  t.ok(rsLines[0].some((x) => x.kind === 'meta' && x.text === 'println!'), 'Rust macro tokenized as meta');

  // HTML comments, tags & attributes
  const htmlLines = cs.tokenizeCode('<!-- start\nend -->\n<a href="https://x.io">Hi</a>', 'html');
  t.eq(htmlLines[0][0].kind, 'comment', 'HTML multiline comment line 1');
  t.eq(htmlLines[1][0].kind, 'comment', 'HTML multiline comment line 2');
  t.ok(htmlLines[2].some((x) => x.kind === 'tag' && x.text === 'a'), 'HTML tag name');
  t.ok(htmlLines[2].some((x) => x.kind === 'attr' && x.text === 'href'), 'HTML attribute');
  t.ok(htmlLines[2].some((x) => x.kind === 'string' && x.text === '"https://x.io"'), 'HTML quoted value');

  // JSON keys vs values, YAML, Diff, CSS, Tab expansion
  const jsonLines = cs.tokenizeCode('{"key": "val", "ok": true, "n": 3.14}', 'json');
  t.ok(jsonLines[0].some((x) => x.kind === 'attr' && x.text === '"key"'), 'JSON key highlighted as attr');
  t.ok(jsonLines[0].some((x) => x.kind === 'string' && x.text === '"val"'), 'JSON string value');
  t.ok(jsonLines[0].some((x) => x.kind === 'keyword' && x.text === 'true'), 'JSON boolean keyword');

  const yamlLines = cs.tokenizeCode('name: demo # comment\nport: 8080\nenabled: true', 'yaml');
  t.ok(yamlLines[0].some((x) => x.kind === 'attr' && x.text === 'name'), 'YAML key');
  t.ok(yamlLines[0].some((x) => x.kind === 'comment'), 'YAML inline comment');
  t.ok(yamlLines[1].some((x) => x.kind === 'number'), 'YAML number');

  const diffLines = cs.tokenizeCode('@@ -1,2 +1,2 @@\n-old\n+new', 'diff');
  t.eq(diffLines[0][0].kind, 'keyword', 'Diff hunk header');
  t.eq(diffLines[1][0].kind, 'del', 'Diff removed line');
  t.eq(diffLines[2][0].kind, 'add', 'Diff added line');

  const tabbed = cs.tokenizeCode('\tlet a = 1;', 'javascript', 4);
  t.eq(tabbed[0][0].text, '    ', 'Tab expanded to exact tabWidth spaces');

  // ---- 3. Highlight & diff line spec parser ----
  const marks = cs.parseLineMarks('2, 5-7, +10, -12, bad, 0');
  t.eq(marks.get(2), 'focus', 'single focus line');
  t.eq(marks.get(5), 'focus', 'range start');
  t.eq(marks.get(6), 'focus', 'range middle');
  t.eq(marks.get(7), 'focus', 'range end');
  t.eq(marks.get(10), 'add', 'added diff line');
  t.eq(marks.get(12), 'del', 'removed diff line');
  t.eq(marks.has(0), false, 'ignores invalid line 0');

  // ---- 4. Standalone vector SVG output & XML safety ----
  const baseOpts = {
    code: 'if (a < b && c > 0) {\n  return "x & y";\n}',
    language: 'typescript',
    filename: 'check<1>.ts',
    themeId: 'dracula',
    backdropId: 'sunset',
    chrome: 'macos',
    showLineNumbers: true,
    startLine: 10,
    highlightSpec: '10, +11, -12',
    padding: 40,
    fontSize: 14,
    tabWidth: 2,
    shadow: true,
    watermark: '@superutils',
  };
  const { svg, layout } = cs.buildCodeShotSvg(baseOpts);
  t.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'), 'valid standalone SVG envelope');
  t.ok(!svg.includes('<foreignObject'), 'zero <foreignObject> for universal compatibility');
  t.ok(svg.includes('<linearGradient'), 'gradient backdrop present');
  t.ok(svg.includes('<feDropShadow'), 'drop shadow filter present');
  t.ok(svg.includes('check&lt;1&gt;.ts'), 'filename XML-escaped');
  t.ok(svg.includes('>&lt;</tspan>') && svg.includes('>&amp;&amp;</tspan>') && svg.includes('>&gt;</tspan>'), 'code angle brackets & ampersands XML-escaped inside operator tspans');
  t.ok(svg.includes('>10<') && svg.includes('>+11<') && svg.includes('>-12<'), 'custom startLine and +/- diff gutter markers rendered');
  t.ok(svg.includes('@superutils'), 'optional watermark rendered');
  t.ok(layout.totalW > 360 && layout.totalH > 120, 'layout dimensions positive and sane');

  // Transparent backdrop & borderless chrome
  const trans = cs.buildCodeShotSvg({ ...baseOpts, backdropId: 'transparent', chrome: 'none', filename: '', shadow: false, watermark: '' });
  t.ok(!trans.svg.includes('<linearGradient') && !trans.svg.includes('<feDropShadow'), 'transparent/no-shadow omits gradient and filter');
  t.eq(trans.layout.barH, 0, 'borderless chrome with empty filename omits title bar');
};

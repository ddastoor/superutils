// Code Screenshot core (potentials #60 — Software, PC only).
// Pure stateful 18-language syntax tokenizer, line-highlight / diff-annotation parser, 8 curated editor themes,
// 10 backdrop presets, exact layout geometry, and standalone taint-free vector SVG generator (no <foreignObject>).
// PNG optimization (@jsquash/oxipng WASM) and SVG optimization (svgo.wasm) run in src/tools/codeshot.ts.

export type TokenKind =
  | 'plain' | 'comment' | 'string' | 'number' | 'keyword'
  | 'type' | 'fn' | 'operator' | 'punct' | 'attr' | 'tag' | 'meta' | 'add' | 'del';

export interface Token {
  kind: TokenKind;
  text: string;
}

export type CodeLanguage =
  | 'auto' | 'typescript' | 'javascript' | 'python' | 'rust' | 'go'
  | 'c' | 'java' | 'csharp' | 'html' | 'css' | 'json' | 'yaml'
  | 'sql' | 'bash' | 'markdown' | 'diff' | 'plain';

export const LANGUAGES: ReadonlyArray<[CodeLanguage, string]> = [
  ['auto', 'Auto-detect'],
  ['typescript', 'TypeScript'],
  ['javascript', 'JavaScript'],
  ['python', 'Python'],
  ['rust', 'Rust'],
  ['go', 'Go'],
  ['c', 'C / C++'],
  ['java', 'Java'],
  ['csharp', 'C#'],
  ['html', 'HTML / XML'],
  ['css', 'CSS / SCSS'],
  ['json', 'JSON'],
  ['yaml', 'YAML'],
  ['sql', 'SQL'],
  ['bash', 'Bash / Shell'],
  ['markdown', 'Markdown'],
  ['diff', 'Diff / Patch'],
  ['plain', 'Plain text'],
];

export interface CodeTheme {
  id: string;
  name: string;
  dark: boolean;
  bg: string;
  barBg: string;
  border: string;
  gutter: string;
  title: string;
  hlBg: string;
  addBg: string;
  delBg: string;
  tokens: Record<TokenKind, string>;
}

export const CODE_THEMES: readonly CodeTheme[] = [
  {
    id: 'onedark', name: 'One Dark Pro', dark: true,
    bg: '#1e222a', barBg: '#181b22', border: '#2e3440', gutter: '#5c6370', title: '#9da5b4',
    hlBg: 'rgba(97, 175, 239, 0.14)', addBg: 'rgba(152, 195, 121, 0.16)', delBg: 'rgba(224, 108, 117, 0.18)',
    tokens: {
      plain: '#abb2bf', comment: '#7f848e', string: '#98c379', number: '#d19a66',
      keyword: '#c678dd', type: '#e5c07b', fn: '#61afef', operator: '#56b6c2',
      punct: '#848b98', attr: '#d19a66', tag: '#e06c75', meta: '#e5c07b', add: '#98c379', del: '#e06c75',
    },
  },
  {
    id: 'dracula', name: 'Dracula', dark: true,
    bg: '#282a36', barBg: '#21222c', border: '#44475a', gutter: '#6272a4', title: '#bd93f9',
    hlBg: 'rgba(189, 147, 249, 0.16)', addBg: 'rgba(80, 250, 123, 0.14)', delBg: 'rgba(255, 85, 85, 0.18)',
    tokens: {
      plain: '#f8f8f2', comment: '#7d8cc4', string: '#f1fa8c', number: '#bd93f9',
      keyword: '#ff79c6', type: '#8be9fd', fn: '#50fa7b', operator: '#ff79c6',
      punct: '#b8bed9', attr: '#50fa7b', tag: '#ff79c6', meta: '#ffb86c', add: '#50fa7b', del: '#ff5555',
    },
  },
  {
    id: 'tokyonight', name: 'Tokyo Night', dark: true,
    bg: '#1a1b26', barBg: '#16161e', border: '#292e42', gutter: '#565f89', title: '#a9b1d6',
    hlBg: 'rgba(122, 162, 247, 0.16)', addBg: 'rgba(158, 206, 106, 0.15)', delBg: 'rgba(247, 118, 142, 0.18)',
    tokens: {
      plain: '#c0caf5', comment: '#6e77a1', string: '#9ece6a', number: '#ff9e64',
      keyword: '#bb9af7', type: '#2ac3de', fn: '#7aa2f7', operator: '#89ddff',
      punct: '#89ddff', attr: '#e0af68', tag: '#f7768e', meta: '#e0af68', add: '#9ece6a', del: '#f7768e',
    },
  },
  {
    id: 'nord', name: 'Nord', dark: true,
    bg: '#2e3440', barBg: '#272c36', border: '#3b4252', gutter: '#6c7a96', title: '#d8dee9',
    hlBg: 'rgba(136, 192, 208, 0.15)', addBg: 'rgba(163, 190, 140, 0.16)', delBg: 'rgba(191, 97, 106, 0.2)',
    tokens: {
      plain: '#eceff4', comment: '#7b88a1', string: '#a3be8c', number: '#b48ead',
      keyword: '#81a1c1', type: '#8fbcbb', fn: '#88c0d0', operator: '#81a1c1',
      punct: '#adb6c8', attr: '#ebcb8b', tag: '#81a1c1', meta: '#d08770', add: '#a3be8c', del: '#bf616a',
    },
  },
  {
    id: 'ghdark', name: 'GitHub Dark', dark: true,
    bg: '#0d1117', barBg: '#161b22', border: '#30363d', gutter: '#6e7681', title: '#c9d1d9',
    hlBg: 'rgba(88, 166, 255, 0.15)', addBg: 'rgba(63, 185, 80, 0.16)', delBg: 'rgba(248, 81, 73, 0.18)',
    tokens: {
      plain: '#e6edf3', comment: '#8b949e', string: '#a5d6ff', number: '#79c0ff',
      keyword: '#ff7b72', type: '#ffa657', fn: '#d2a8ff', operator: '#ff7b72',
      punct: '#8b949e', attr: '#79c0ff', tag: '#7ee787', meta: '#ffa657', add: '#7ee787', del: '#ff7b72',
    },
  },
  {
    id: 'monokai', name: 'Monokai', dark: true,
    bg: '#272822', barBg: '#1e1f1c', border: '#3e3d32', gutter: '#75715e', title: '#cfcfc2',
    hlBg: 'rgba(102, 217, 239, 0.14)', addBg: 'rgba(166, 226, 46, 0.14)', delBg: 'rgba(249, 38, 114, 0.18)',
    tokens: {
      plain: '#f8f8f2', comment: '#88846f', string: '#e6db74', number: '#ae81ff',
      keyword: '#f92672', type: '#66d9ef', fn: '#a6e22e', operator: '#f92672',
      punct: '#cfcfc2', attr: '#a6e22e', tag: '#f92672', meta: '#fd971f', add: '#a6e22e', del: '#f92672',
    },
  },
  {
    id: 'ghlight', name: 'GitHub Light', dark: false,
    bg: '#ffffff', barBg: '#f6f8fa', border: '#d0d7de', gutter: '#6e7781', title: '#57606a',
    hlBg: 'rgba(9, 105, 218, 0.10)', addBg: 'rgba(26, 127, 55, 0.12)', delBg: 'rgba(207, 34, 46, 0.12)',
    tokens: {
      plain: '#1f2328', comment: '#6e7781', string: '#0a3069', number: '#0550ae',
      keyword: '#cf222e', type: '#953800', fn: '#8250df', operator: '#cf222e',
      punct: '#57606a', attr: '#0550ae', tag: '#116329', meta: '#953800', add: '#116329', del: '#cf222e',
    },
  },
  {
    id: 'solarized', name: 'Solarized Light', dark: false,
    bg: '#fdf6e3', barBg: '#eee8d5', border: '#d6cfb9', gutter: '#93a1a1', title: '#586e75',
    hlBg: 'rgba(38, 139, 210, 0.12)', addBg: 'rgba(133, 153, 0, 0.14)', delBg: 'rgba(220, 50, 47, 0.13)',
    tokens: {
      plain: '#586e75', comment: '#93a1a1', string: '#2aa198', number: '#d33682',
      keyword: '#859900', type: '#b58900', fn: '#268bd2', operator: '#657b83',
      punct: '#839496', attr: '#b58900', tag: '#268bd2', meta: '#cb4b16', add: '#859900', del: '#dc322f',
    },
  },
];

export interface BackdropPreset {
  id: string;
  name: string;
  transparent?: boolean;
  /** CSS gradient / colour for UI swatch */
  css: string;
  /** Start/end colours + angle in degrees for SVG & Canvas */
  stops: Array<[number, string]>;
  angleDeg: number;
}

export const BACKDROPS: readonly BackdropPreset[] = [
  { id: 'indigo', name: 'Indigo Pulse', css: 'linear-gradient(135deg, #4f46e5, #06b6d4)', stops: [[0, '#4f46e5'], [1, '#06b6d4']], angleDeg: 135 },
  { id: 'sunset', name: 'Sunset Coral', css: 'linear-gradient(135deg, #f97316, #ec4899)', stops: [[0, '#f97316'], [1, '#ec4899']], angleDeg: 135 },
  { id: 'ocean', name: 'Ocean Breeze', css: 'linear-gradient(135deg, #0ea5e9, #6366f1)', stops: [[0, '#0ea5e9'], [1, '#6366f1']], angleDeg: 135 },
  { id: 'emerald', name: 'Emerald Mint', css: 'linear-gradient(135deg, #10b981, #0d9488)', stops: [[0, '#10b981'], [1, '#0d9488']], angleDeg: 135 },
  { id: 'midnight', name: 'Midnight Slate', css: 'linear-gradient(135deg, #0f172a, #334155)', stops: [[0, '#0f172a'], [1, '#334155']], angleDeg: 135 },
  { id: 'amber', name: 'Amber Gold', css: 'linear-gradient(135deg, #f59e0b, #ef4444)', stops: [[0, '#f59e0b'], [1, '#ef4444']], angleDeg: 135 },
  { id: 'rose', name: 'Rose Violet', css: 'linear-gradient(135deg, #8b5cf6, #ec4899)', stops: [[0, '#8b5cf6'], [1, '#ec4899']], angleDeg: 135 },
  { id: 'carbon', name: 'Carbon Solid', css: '#111827', stops: [[0, '#111827'], [1, '#111827']], angleDeg: 135 },
  { id: 'paper', name: 'Clean Paper', css: '#e5e7eb', stops: [[0, '#e5e7eb'], [1, '#e5e7eb']], angleDeg: 135 },
  { id: 'transparent', name: 'Transparent', transparent: true, css: 'transparent', stops: [], angleDeg: 135 },
];

export type WindowChrome = 'macos' | 'macos-mono' | 'windows' | 'none';

export type LineMark = 'focus' | 'add' | 'del';

/** Parse highlight expressions like `2, 5-7, +9, -4` into a 1-indexed line-number map (relative to displayed line numbers). */
export function parseLineMarks(spec: string): Map<number, LineMark> {
  const out = new Map<number, LineMark>();
  if (!spec.trim()) return out;
  for (const part of spec.split(/[,;\s]+/)) {
    const t = part.trim();
    if (!t) continue;
    let mark: LineMark = 'focus';
    let body = t;
    if (body.startsWith('+')) { mark = 'add'; body = body.slice(1); }
    else if (body.startsWith('-')) { mark = 'del'; body = body.slice(1); }
    const range = /^(\d+)-(\d+)$/.exec(body);
    if (range) {
      const a = Math.max(1, parseInt(range[1], 10));
      const b = Math.min(a + 500, Math.max(a, parseInt(range[2], 10)));
      for (let ln = a; ln <= b; ln++) out.set(ln, mark);
    } else if (/^\d+$/.test(body)) {
      const ln = parseInt(body, 10);
      if (ln >= 1) out.set(ln, mark);
    }
  }
  return out;
}

// ============================================================================
// Auto-detection & Stateful Multi-Language Tokenizer
// ============================================================================

const EXT_LANG: Record<string, Exclude<CodeLanguage, 'auto'>> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  py: 'python', pyi: 'python', rs: 'rust', go: 'go',
  c: 'c', h: 'c', cpp: 'c', cc: 'c', cxx: 'c', hpp: 'c',
  java: 'java', cs: 'csharp', html: 'html', htm: 'html', xml: 'html', svg: 'html',
  css: 'css', scss: 'css', less: 'css', json: 'json', jsonc: 'json',
  yml: 'yaml', yaml: 'yaml', sql: 'sql', sh: 'bash', bash: 'bash', zsh: 'bash',
  md: 'markdown', markdown: 'markdown', diff: 'diff', patch: 'diff', txt: 'plain',
};

export function detectLanguage(code: string, filename = ''): Exclude<CodeLanguage, 'auto'> {
  const ext = (/\.([A-Za-z0-9]+)$/.exec(filename.trim())?.[1] || '').toLowerCase();
  if (ext && EXT_LANG[ext]) return EXT_LANG[ext];

  const s = code.trim();
  if (!s) return 'plain';
  if (/^(diff --git|---\s+\S|\+\+\+\s+\S|@@\s+-\d+)/m.test(s)) return 'diff';
  if (/^#!\/.*(bash|sh|zsh)/m.test(s) || /^\s*(export |echo |curl |grep |sudo |chmod )/m.test(s)) return 'bash';
  if ((s.startsWith('{') || s.startsWith('[')) && /"[^"]+"\s*:/.test(s) && !/=>|function\s/.test(s)) {
    try { JSON.parse(s); return 'json'; } catch { /* not strict JSON */ }
  }
  if (/^\s*<!DOCTYPE html|<html\b|<div\b|<svg\b/i.test(s)) return 'html';
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE TABLE|WITH)\b/im.test(s) && /\b(FROM|INTO|SET|WHERE|VALUES)\b/i.test(s)) return 'sql';
  if (/\bfn\s+\w+\s*\(|\blet\s+mut\b|\bimpl\b|::new\(|\bpub\s+struct\b/.test(s)) return 'rust';
  if (/\bpackage\s+\w+|\bfunc\s+(\([^)]+\)\s*)?\w+\(|:=/.test(s)) return 'go';
  if (/\bdef\s+\w+\s*\(|^\s*from\s+\w+\s+import\b|^\s*class\s+\w+\([^)]*\):/m.test(s)) return 'python';
  if (/^\s*#include\s*[<"]|\bstd::|\bint\s+main\s*\(/m.test(s)) return 'c';
  if (/\bpublic\s+static\s+void\s+main\b|\bSystem\.out\.println\b/.test(s)) return 'java';
  if (/\bnamespace\s+[\w.]+|\bConsole\.WriteLine\b|\busing\s+System;/.test(s)) return 'csharp';
  if (/\binterface\s+\w+|\btype\s+\w+\s*=|:\s*(string|number|boolean|Uint8Array|Promise<)/.test(s)) return 'typescript';
  if (/\b(const|let|var|function|import|export|async|await)\b|=>/.test(s)) return 'javascript';
  if (/^[.#@]?[\w-]+\s*\{[^}]*:[^}]*;/m.test(s)) return 'css';
  if (/^[\w-]+:\s*(\S|$)/m.test(s) && !s.includes(';')) return 'yaml';
  if (/^#{1,6}\s+\S/m.test(s)) return 'markdown';
  return 'plain';
}

const KW: Record<string, Set<string>> = {
  js: new Set(['as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function', 'if', 'implements', 'import', 'in', 'instanceof', 'interface', 'keyof', 'let', 'new', 'null', 'of', 'private', 'protected', 'public', 'readonly', 'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield']),
  py: new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'match', 'case', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield']),
  rs: new Set(['as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum', 'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub', 'ref', 'return', 'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while']),
  go: new Set(['break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough', 'false', 'for', 'func', 'go', 'goto', 'if', 'import', 'interface', 'map', 'nil', 'package', 'range', 'return', 'select', 'struct', 'switch', 'true', 'type', 'var']),
  c: new Set(['auto', 'break', 'case', 'char', 'class', 'const', 'constexpr', 'continue', 'default', 'delete', 'do', 'double', 'else', 'enum', 'extern', 'false', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long', 'namespace', 'new', 'nullptr', 'NULL', 'private', 'protected', 'public', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch', 'template', 'this', 'throw', 'true', 'try', 'typedef', 'typename', 'union', 'unsigned', 'using', 'virtual', 'void', 'volatile', 'while']),
  java: new Set(['abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'false', 'final', 'finally', 'float', 'for', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'new', 'null', 'package', 'private', 'protected', 'public', 'record', 'return', 'sealed', 'short', 'static', 'super', 'switch', 'this', 'throw', 'throws', 'true', 'try', 'var', 'void', 'while']),
  cs: new Set(['abstract', 'as', 'async', 'await', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else', 'enum', 'event', 'false', 'finally', 'float', 'for', 'foreach', 'if', 'in', 'int', 'interface', 'internal', 'is', 'lock', 'long', 'namespace', 'new', 'null', 'object', 'out', 'override', 'params', 'private', 'protected', 'public', 'readonly', 'record', 'ref', 'return', 'sealed', 'short', 'static', 'string', 'struct', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'uint', 'ulong', 'using', 'var', 'virtual', 'void', 'while']),
  sql: new Set(['ADD', 'ALL', 'ALTER', 'AND', 'AS', 'ASC', 'BETWEEN', 'BY', 'CASE', 'CAST', 'CHECK', 'COLUMN', 'CONSTRAINT', 'CREATE', 'CROSS', 'DEFAULT', 'DELETE', 'DESC', 'DISTINCT', 'DROP', 'ELSE', 'END', 'EXISTS', 'FALSE', 'FOREIGN', 'FROM', 'FULL', 'GROUP', 'HAVING', 'IN', 'INDEX', 'INNER', 'INSERT', 'INTO', 'IS', 'JOIN', 'KEY', 'LEFT', 'LIKE', 'LIMIT', 'NOT', 'NULL', 'OFFSET', 'ON', 'OR', 'ORDER', 'OUTER', 'PRIMARY', 'REFERENCES', 'RIGHT', 'SELECT', 'SET', 'TABLE', 'THEN', 'TRUE', 'UNION', 'UNIQUE', 'UPDATE', 'VALUES', 'VIEW', 'WHEN', 'WHERE', 'WITH']),
  bash: new Set(['case', 'do', 'done', 'elif', 'else', 'esac', 'export', 'fi', 'for', 'function', 'if', 'in', 'local', 'readonly', 'return', 'select', 'set', 'then', 'unset', 'until', 'while', 'true', 'false']),
};

const BUILTIN_TYPES = new Set([
  'Array', 'Boolean', 'Date', 'Error', 'Map', 'Number', 'Object', 'Promise', 'RegExp', 'Set', 'String', 'Symbol', 'Uint8Array',
  'Int32Array', 'Float64Array', 'Record', 'Partial', 'Readonly', 'Result', 'Option', 'Vec', 'Box', 'Arc', 'Rc', 'HashMap',
  'i8', 'i16', 'i32', 'i64', 'i128', 'isize', 'u8', 'u16', 'u32', 'u64', 'u128', 'usize', 'f32', 'f64', 'str', 'bool',
  'int8_t', 'uint8_t', 'int32_t', 'uint32_t', 'uint64_t', 'size_t', 'string', 'number', 'boolean', 'any', 'unknown', 'never',
  'List', 'Dict', 'Tuple', 'Optional', 'Union', 'Callable', 'Iterable', 'int', 'float', 'bytes', 'dict', 'list', 'set', 'tuple',
]);

type LexState = 'normal' | 'blockComment' | 'htmlComment' | 'pyTripleDouble' | 'pyTripleSingle' | 'template';

function pushTok(arr: Token[], kind: TokenKind, text: string) {
  if (!text) return;
  const last = arr[arr.length - 1];
  if (last && last.kind === kind) last.text += text;
  else arr.push({ kind, text });
}

function tokenizeLineCLike(
  line: string,
  lang: Exclude<CodeLanguage, 'auto'>,
  state: LexState,
): { tokens: Token[]; state: LexState } {
  const toks: Token[] = [];
  const n = line.length;
  let i = 0;

  const isPy = lang === 'python';
  const isBash = lang === 'bash';
  const isSql = lang === 'sql';
  const isCss = lang === 'css';
  const isJson = lang === 'json';
  const kwKey = lang === 'typescript' || lang === 'javascript' ? 'js'
    : lang === 'python' ? 'py'
    : lang === 'rust' ? 'rs'
    : lang === 'go' ? 'go'
    : lang === 'c' ? 'c'
    : lang === 'java' ? 'java'
    : lang === 'csharp' ? 'cs'
    : lang === 'sql' ? 'sql'
    : lang === 'bash' ? 'bash' : '';
  const kwSet = kwKey ? KW[kwKey] : undefined;

  while (i < n) {
    // Continue multi-line states
    if (state === 'blockComment') {
      const end = line.indexOf('*/', i);
      if (end < 0) { pushTok(toks, 'comment', line.slice(i)); return { tokens: toks, state }; }
      pushTok(toks, 'comment', line.slice(i, end + 2));
      i = end + 2; state = 'normal'; continue;
    }
    if (state === 'pyTripleDouble' || state === 'pyTripleSingle') {
      const delim = state === 'pyTripleDouble' ? '"""' : "'''";
      const end = line.indexOf(delim, i);
      if (end < 0) { pushTok(toks, 'string', line.slice(i)); return { tokens: toks, state }; }
      pushTok(toks, 'string', line.slice(i, end + 3));
      i = end + 3; state = 'normal'; continue;
    }
    if (state === 'template') {
      let j = i;
      while (j < n && line[j] !== '`') {
        if (line[j] === '\\' && j + 1 < n) j += 2;
        else j++;
      }
      if (j >= n) { pushTok(toks, 'string', line.slice(i)); return { tokens: toks, state }; }
      pushTok(toks, 'string', line.slice(i, j + 1));
      i = j + 1; state = 'normal'; continue;
    }

    const ch = line[i];
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < n && /\s/.test(line[j])) j++;
      pushTok(toks, 'plain', line.slice(i, j));
      i = j; continue;
    }

    // Comments
    if (!isPy && !isBash && !isJson && line.startsWith('/*', i)) {
      const end = line.indexOf('*/', i + 2);
      if (end < 0) { pushTok(toks, 'comment', line.slice(i)); return { tokens: toks, state: 'blockComment' }; }
      pushTok(toks, 'comment', line.slice(i, end + 2));
      i = end + 2; continue;
    }
    if ((!isPy && !isBash && !isSql && !isCss && !isJson && line.startsWith('//', i))
      || (isSql && line.startsWith('--', i))
      || ((isPy || isBash) && ch === '#')) {
      pushTok(toks, 'comment', line.slice(i));
      break;
    }

    // Preprocessor / Decorators / Rust macros / Bash vars
    if (lang === 'c' && ch === '#' && line.slice(0, i).trim() === '') {
      let j = i + 1;
      while (j < n && /[A-Za-z_]/.test(line[j])) j++;
      pushTok(toks, 'meta', line.slice(i, j));
      i = j; continue;
    }
    if ((isPy || lang === 'typescript' || lang === 'java' || isCss) && ch === '@' && /[A-Za-z_-]/.test(line[i + 1] || '')) {
      let j = i + 1;
      while (j < n && /[\w.-]/.test(line[j])) j++;
      pushTok(toks, 'meta', line.slice(i, j));
      i = j; continue;
    }
    if (isBash && ch === '$') {
      let j = i + 1;
      if (line[j] === '{') {
        const close = line.indexOf('}', j + 1);
        j = close < 0 ? n : close + 1;
      } else {
        while (j < n && /[\w?!@#*]/.test(line[j])) j++;
      }
      pushTok(toks, 'attr', line.slice(i, j));
      i = j; continue;
    }

    // Python triple-quoted strings
    if (isPy && (line.startsWith('"""', i) || line.startsWith("'''", i))) {
      const delim = line.slice(i, i + 3);
      const end = line.indexOf(delim, i + 3);
      if (end < 0) {
        pushTok(toks, 'string', line.slice(i));
        return { tokens: toks, state: delim === '"""' ? 'pyTripleDouble' : 'pyTripleSingle' };
      }
      pushTok(toks, 'string', line.slice(i, end + 3));
      i = end + 3; continue;
    }

    // Backtick template strings (JS/TS/Go)
    if ((lang === 'typescript' || lang === 'javascript' || lang === 'go') && ch === '`') {
      let j = i + 1;
      while (j < n && line[j] !== '`') {
        if (lang !== 'go' && line[j] === '\\' && j + 1 < n) j += 2;
        else j++;
      }
      if (j >= n) { pushTok(toks, 'string', line.slice(i)); return { tokens: toks, state: 'template' }; }
      pushTok(toks, 'string', line.slice(i, j + 1));
      i = j + 1; continue;
    }

    // Single / Double quoted strings
    if (ch === '"' || ch === "'") {
      // Rust lifetime `'a` is not a char literal
      if (lang === 'rust' && ch === "'" && /[A-Za-z_]/.test(line[i + 1] || '') && line[i + 2] !== "'") {
        let j = i + 1;
        while (j < n && /\w/.test(line[j])) j++;
        pushTok(toks, 'meta', line.slice(i, j));
        i = j; continue;
      }
      let j = i + 1;
      while (j < n && line[j] !== ch) {
        if (line[j] === '\\' && j + 1 < n) j += 2;
        else j++;
      }
      if (j < n) j++;
      const text = line.slice(i, j);
      // JSON property keys before `:`
      if (isJson && ch === '"' && /^\s*:/.test(line.slice(j))) {
        pushTok(toks, 'attr', text);
      } else {
        pushTok(toks, 'string', text);
      }
      i = j; continue;
    }

    // Numbers (hex, binary, oct, float, CSS units/hex colours)
    if (isCss && ch === '#' && /[0-9a-fA-F]{3,8}\b/.test(line.slice(i + 1))) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-F]/.test(line[j])) j++;
      pushTok(toks, 'number', line.slice(i, j));
      i = j; continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(line[i + 1] || ''))) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-FxXoObB._eE+-]/.test(line[j])) {
        if ((line[j] === '+' || line[j] === '-') && !/[eE]/.test(line[j - 1])) break;
        j++;
      }
      if (isCss) while (j < n && /[a-zA-Z%]/.test(line[j])) j++;
      pushTok(toks, 'number', line.slice(i, j));
      i = j; continue;
    }

    // Identifiers, keywords, types, functions
    if (/[A-Za-z_$]/.test(ch) || (isCss && ch === '-' && /[A-Za-z-]/.test(line[i + 1] || ''))) {
      let j = i + 1;
      while (j < n && (isCss ? /[\w-]/.test(line[j]) : /[\w$]/.test(line[j]))) j++;
      const word = line.slice(i, j);
      if (isJson && /^(true|false|null)$/.test(word)) {
        pushTok(toks, 'keyword', word);
      } else if (isCss) {
        const after = line.slice(j).trimStart();
        if (after.startsWith(':')) pushTok(toks, 'attr', word);
        else if (after.startsWith('(')) pushTok(toks, 'fn', word);
        else pushTok(toks, 'tag', word);
      } else if (kwSet && (isSql ? kwSet.has(word.toUpperCase()) : kwSet.has(word))) {
        pushTok(toks, 'keyword', word);
      } else if (BUILTIN_TYPES.has(word) || (/^[A-Z][A-Za-z0-9_]*$/.test(word) && word.length > 1 && !/^[A-Z0-9_]+$/.test(word))) {
        pushTok(toks, 'type', word);
      } else if (line[j] === '(' || (lang === 'rust' && line[j] === '!')) {
        if (lang === 'rust' && line[j] === '!') { pushTok(toks, 'meta', `${word}!`); j++; }
        else pushTok(toks, 'fn', word);
      } else {
        pushTok(toks, 'plain', word);
      }
      i = j; continue;
    }

    // Operators & punctuation
    if (/[+\-*/%=<>!&|^~?:]/.test(ch)) {
      pushTok(toks, 'operator', ch);
      i++; continue;
    }
    pushTok(toks, 'punct', ch);
    i++;
  }
  return { tokens: toks, state };
}

function tokenizeLineHtml(line: string, state: LexState): { tokens: Token[]; state: LexState } {
  const toks: Token[] = [];
  const n = line.length;
  let i = 0;
  while (i < n) {
    if (state === 'htmlComment') {
      const end = line.indexOf('-->', i);
      if (end < 0) { pushTok(toks, 'comment', line.slice(i)); return { tokens: toks, state }; }
      pushTok(toks, 'comment', line.slice(i, end + 3));
      i = end + 3; state = 'normal'; continue;
    }
    if (line.startsWith('<!--', i)) {
      const end = line.indexOf('-->', i + 4);
      if (end < 0) { pushTok(toks, 'comment', line.slice(i)); return { tokens: toks, state: 'htmlComment' }; }
      pushTok(toks, 'comment', line.slice(i, end + 3));
      i = end + 3; continue;
    }
    if (line[i] === '<') {
      const gt = line.indexOf('>', i + 1);
      const tagEnd = gt < 0 ? n : gt + 1;
      const chunk = line.slice(i, tagEnd);
      // Parse tag name, attributes, and quoted values
      const m = /^(<\/?)([!\w:-]+)([\s\S]*?)(\/?>?)$/.exec(chunk);
      if (!m) { pushTok(toks, 'punct', chunk); i = tagEnd; continue; }
      pushTok(toks, 'punct', m[1]);
      pushTok(toks, 'tag', m[2]);
      const rest = m[3];
      let r = 0;
      while (r < rest.length) {
        if (/\s/.test(rest[r])) {
          let s = r + 1; while (s < rest.length && /\s/.test(rest[s])) s++;
          pushTok(toks, 'plain', rest.slice(r, s)); r = s; continue;
        }
        if (rest[r] === '"' || rest[r] === "'") {
          const q = rest[r]; let s = r + 1;
          while (s < rest.length && rest[s] !== q) s++;
          if (s < rest.length) s++;
          pushTok(toks, 'string', rest.slice(r, s)); r = s; continue;
        }
        if (rest[r] === '=') { pushTok(toks, 'operator', '='); r++; continue; }
        let s = r + 1; while (s < rest.length && !/[\s="']/.test(rest[s])) s++;
        pushTok(toks, 'attr', rest.slice(r, s)); r = s;
      }
      pushTok(toks, 'punct', m[4]);
      i = tagEnd; continue;
    }
    const nextLt = line.indexOf('<', i);
    const end = nextLt < 0 ? n : nextLt;
    pushTok(toks, 'plain', line.slice(i, end));
    i = end;
  }
  return { tokens: toks, state };
}

function tokenizeLineYaml(line: string): Token[] {
  const toks: Token[] = [];
  const trimmed = line.trimStart();
  if (trimmed.startsWith('#')) return [{ kind: 'comment', text: line }];
  const kv = /^(\s*(?:-\s+)?)([^:#\n][^:\n]*)(:)(.*)$/.exec(line);
  if (kv) {
    if (kv[1]) pushTok(toks, 'punct', kv[1]);
    pushTok(toks, 'attr', kv[2]);
    pushTok(toks, 'punct', kv[3]);
    const val = kv[4];
    const hashIdx = val.indexOf(' #');
    const mainVal = hashIdx >= 0 ? val.slice(0, hashIdx) : val;
    const comm = hashIdx >= 0 ? val.slice(hashIdx) : '';
    const tv = mainVal.trim();
    if (/^(true|false|null|~|yes|no)$/i.test(tv)) pushTok(toks, 'keyword', mainVal);
    else if (/^-?\d+(\.\d+)?$/.test(tv)) pushTok(toks, 'number', mainVal);
    else if (tv) pushTok(toks, 'string', mainVal);
    else pushTok(toks, 'plain', mainVal);
    if (comm) pushTok(toks, 'comment', comm);
    return toks;
  }
  return [{ kind: 'plain', text: line }];
}

function tokenizeLineDiff(line: string): Token[] {
  if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ')) return [{ kind: 'meta', text: line }];
  if (line.startsWith('@@')) return [{ kind: 'keyword', text: line }];
  if (line.startsWith('+')) return [{ kind: 'add', text: line }];
  if (line.startsWith('-')) return [{ kind: 'del', text: line }];
  return [{ kind: 'plain', text: line }];
}

function tokenizeLineMarkdown(line: string): Token[] {
  if (/^#{1,6}\s/.test(line)) return [{ kind: 'keyword', text: line }];
  if (/^```/.test(line)) return [{ kind: 'meta', text: line }];
  if (/^\s*>\s?/.test(line)) return [{ kind: 'comment', text: line }];
  if (/^\s*[-*+]\s/.test(line)) {
    const m = /^(\s*[-*+]\s)(.*)$/.exec(line)!;
    return [{ kind: 'operator', text: m[1] }, { kind: 'plain', text: m[2] }];
  }
  return [{ kind: 'plain', text: line }];
}

/** Tokenize source code into per-line syntax token arrays, preserving multi-line comment/string state. */
export function tokenizeCode(code: string, lang: Exclude<CodeLanguage, 'auto'>, tabWidth = 2): Token[][] {
  const spaces = ' '.repeat(Math.max(1, Math.min(8, tabWidth)));
  const lines = code.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\t/g, spaces));
  let state: LexState = 'normal';
  return lines.map((line) => {
    if (lang === 'plain') return line ? [{ kind: 'plain', text: line }] : [];
    if (lang === 'diff') return tokenizeLineDiff(line);
    if (lang === 'yaml') return tokenizeLineYaml(line);
    if (lang === 'markdown') return tokenizeLineMarkdown(line);
    if (lang === 'html') {
      const r = tokenizeLineHtml(line, state);
      state = r.state;
      return r.tokens;
    }
    const r = tokenizeLineCLike(line, lang, state);
    state = r.state;
    return r.tokens;
  });
}

// ============================================================================
// Pure Layout & Standalone Vector SVG Renderer (zero <foreignObject>!)
// ============================================================================

export interface RenderOptions {
  code: string;
  language: CodeLanguage;
  filename: string;
  themeId: string;
  backdropId: string;
  chrome: WindowChrome;
  showLineNumbers: boolean;
  startLine: number;
  highlightSpec: string;
  padding: number;
  fontSize: number;
  tabWidth: number;
  shadow: boolean;
  watermark: string;
}

export interface ComputedLayout {
  resolvedLang: Exclude<CodeLanguage, 'auto'>;
  theme: CodeTheme;
  backdrop: BackdropPreset;
  tokensByLine: Token[][];
  marks: Map<number, LineMark>;
  charWidth: number;
  lineHeight: number;
  pad: number;
  winX: number;
  winY: number;
  winW: number;
  winH: number;
  barH: number;
  codePadX: number;
  codePadY: number;
  gutterW: number;
  totalW: number;
  totalH: number;
  startLine: number;
}

export const MONO_FONT_STACK = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, Liberation Mono, monospace';

export function computeShotLayout(opts: RenderOptions): ComputedLayout {
  const resolvedLang = opts.language === 'auto' ? detectLanguage(opts.code, opts.filename) : opts.language;
  const theme = CODE_THEMES.find((t) => t.id === opts.themeId) || CODE_THEMES[0];
  const backdrop = BACKDROPS.find((b) => b.id === opts.backdropId) || BACKDROPS[0];
  const tokensByLine = tokenizeCode(opts.code, resolvedLang, opts.tabWidth);
  const marks = parseLineMarks(opts.highlightSpec);

  const fontSize = Math.max(11, Math.min(24, opts.fontSize || 14));
  const charWidth = fontSize * 0.602;
  const lineHeight = Math.round(fontSize * 1.62);
  const pad = Math.max(0, Math.min(96, opts.padding));
  const startLine = Math.max(1, Math.floor(opts.startLine || 1));
  const maxLineNo = startLine + Math.max(0, tokensByLine.length - 1);
  const gutterDigits = String(maxLineNo).length;
  const gutterW = opts.showLineNumbers ? Math.ceil((gutterDigits + 2.2) * charWidth) : 0;

  const maxChars = Math.max(24, ...tokensByLine.map((line) => line.reduce((s, t) => s + t.text.length, 0)));
  const codePadX = 22;
  const codePadY = 18;
  const barH = opts.chrome === 'none' && !opts.filename.trim() ? 0 : 40;
  const contentW = Math.ceil(gutterW + maxChars * charWidth + codePadX * 2 + 12);
  const minTitleW = opts.filename.trim() ? Math.ceil(opts.filename.trim().length * 8 + 160) : 340;
  const winW = Math.max(360, minTitleW, contentW);
  const winH = barH + codePadY * 2 + Math.max(1, tokensByLine.length) * lineHeight;

  const extraBottom = opts.watermark.trim() ? 18 : 0;
  const totalW = winW + pad * 2;
  const totalH = winH + pad * 2 + extraBottom;

  return {
    resolvedLang, theme, backdrop, tokensByLine, marks,
    charWidth, lineHeight, pad, winX: pad, winY: pad, winW, winH, barH,
    codePadX, codePadY, gutterW, totalW, totalH, startLine,
  };
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Build a crisp, self-contained standalone vector SVG (zero <foreignObject>, works everywhere). */
export function buildCodeShotSvg(opts: RenderOptions): { svg: string; layout: ComputedLayout } {
  const L = computeShotLayout(opts);
  const { theme, backdrop, totalW, totalH, winX, winY, winW, winH, barH, lineHeight, gutterW, codePadX, codePadY, startLine, marks } = L;
  const fontSize = Math.max(11, Math.min(24, opts.fontSize || 14));
  const out: string[] = [];

  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">`);
  out.push('<defs>');
  if (!backdrop.transparent && backdrop.stops.length >= 2) {
    out.push(`<linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">`);
    for (const [stop, color] of backdrop.stops) {
      out.push(`<stop offset="${Math.round(stop * 100)}%" stop-color="${color}"/>`);
    }
    out.push('</linearGradient>');
  }
  if (opts.shadow) {
    out.push(
      '<filter id="sh" x="-15%" y="-15%" width="130%" height="140%">'
      + '<feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#000000" flood-opacity="0.38"/>'
      + '</filter>',
    );
  }
  out.push(`<clipPath id="winClip"><rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" rx="12"/></clipPath>`);
  out.push('</defs>');

  // Backdrop
  if (!backdrop.transparent) {
    const fill = backdrop.stops.length >= 2 ? 'url(#bg)' : backdrop.css;
    out.push(`<rect width="${totalW}" height="${totalH}" fill="${fill}"/>`);
  }

  // Window container
  const shadowAttr = opts.shadow ? ' filter="url(#sh)"' : '';
  out.push(`<g${shadowAttr}>`);
  out.push(`<rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" rx="12" fill="${theme.bg}" stroke="${theme.border}" stroke-width="1"/>`);
  out.push('<g clip-path="url(#winClip)">');

  // Window title bar
  if (barH > 0) {
    out.push(`<rect x="${winX}" y="${winY}" width="${winW}" height="${barH}" fill="${theme.barBg}"/>`);
    out.push(`<line x1="${winX}" y1="${winY + barH}" x2="${winX + winW}" y2="${winY + barH}" stroke="${theme.border}" stroke-width="1"/>`);
    const cy = winY + barH / 2;
    if (opts.chrome === 'macos' || opts.chrome === 'macos-mono') {
      const cols = opts.chrome === 'macos' ? ['#ff5f56', '#ffbd2e', '#27c93f'] : [theme.gutter, theme.gutter, theme.gutter];
      cols.forEach((c, idx) => {
        out.push(`<circle cx="${winX + 20 + idx * 20}" cy="${cy}" r="6" fill="${c}"/>`);
      });
    } else if (opts.chrome === 'windows') {
      const rx = winX + winW - 22;
      out.push(`<line x1="${rx - 44}" y1="${cy}" x2="${rx - 34}" y2="${cy}" stroke="${theme.gutter}" stroke-width="1.5"/>`);
      out.push(`<rect x="${rx - 24}" y="${cy - 4.5}" width="9" height="9" fill="none" stroke="${theme.gutter}" stroke-width="1.4"/>`);
      out.push(`<line x1="${rx - 4}" y1="${cy - 4.5}" x2="${rx + 5}" y2="${cy + 4.5}" stroke="${theme.gutter}" stroke-width="1.5"/>`);
      out.push(`<line x1="${rx + 5}" y1="${cy - 4.5}" x2="${rx - 4}" y2="${cy + 4.5}" stroke="${theme.gutter}" stroke-width="1.5"/>`);
    }
    if (opts.filename.trim()) {
      out.push(
        `<text x="${winX + winW / 2}" y="${cy + 4}" text-anchor="middle" `
        + `font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="13" font-weight="500" fill="${theme.title}">`
        + `${escapeXml(opts.filename.trim())}</text>`,
      );
    }
  }

  // Highlighted line backgrounds & diff bars
  const codeTop = winY + barH + codePadY;
  L.tokensByLine.forEach((_, idx) => {
    const ln = startLine + idx;
    const mark = marks.get(ln);
    if (!mark) return;
    const y = codeTop + idx * lineHeight;
    const fill = mark === 'add' ? theme.addBg : mark === 'del' ? theme.delBg : theme.hlBg;
    const barCol = mark === 'add' ? theme.tokens.add : mark === 'del' ? theme.tokens.del : theme.tokens.fn;
    out.push(`<rect x="${winX}" y="${y}" width="${winW}" height="${lineHeight}" fill="${fill}"/>`);
    out.push(`<rect x="${winX}" y="${y}" width="3.5" height="${lineHeight}" fill="${barCol}"/>`);
  });

  // Code text & line numbers
  out.push(`<g font-family="${MONO_FONT_STACK}" font-size="${fontSize}" xml:space="preserve">`);
  L.tokensByLine.forEach((toks, idx) => {
    const ln = startLine + idx;
    const mark = marks.get(ln);
    const baselineY = Math.round(codeTop + idx * lineHeight + fontSize * 1.15);
    if (opts.showLineNumbers) {
      const gx = Math.round(winX + codePadX + gutterW - L.charWidth * 1.6);
      const lnText = mark === 'add' ? `+${ln}` : mark === 'del' ? `-${ln}` : String(ln);
      const lnColor = mark === 'add' ? theme.tokens.add : mark === 'del' ? theme.tokens.del : theme.gutter;
      out.push(`<text x="${gx}" y="${baselineY}" text-anchor="end" fill="${lnColor}">${escapeXml(lnText)}</text>`);
    }
    const tx = Math.round(winX + codePadX + gutterW);
    if (toks.length) {
      const spans = toks.map((t) => `<tspan fill="${theme.tokens[t.kind]}">${escapeXml(t.text)}</tspan>`).join('');
      out.push(`<text x="${tx}" y="${baselineY}">${spans}</text>`);
    }
  });
  out.push('</g>');

  out.push('</g>'); // end clipPath
  out.push('</g>'); // end shadow group

  // Optional subtle watermark / caption
  if (opts.watermark.trim()) {
    const wmCol = backdrop.transparent ? theme.gutter : (backdrop.id === 'paper' ? '#374151' : 'rgba(255,255,255,0.85)');
    out.push(
      `<text x="${totalW - Math.max(16, L.pad)}" y="${totalH - 12}" text-anchor="end" `
      + `font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="12" font-weight="500" fill="${wmCol}">`
      + `${escapeXml(opts.watermark.trim())}</text>`,
    );
  }

  out.push('</svg>');
  return { svg: out.join('\n'), layout: L };
}

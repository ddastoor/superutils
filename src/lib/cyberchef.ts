// CyberChef Data Recipe Workbench core (potentials #70 — Software, PC only).
// Pure zero-DOM binary-safe ("Dish" = Uint8Array) recipe execution engine with 75+ composable operations
// across Encoding, Ciphers/Crypto, Hashing (hash-wasm WASM), Compression (fflate), Forensics/Extraction,
// Structured Formats, Networking & Text — plus CyberChef's Magic auto-detection and URL recipe serialization.
import { gzipSync, gunzipSync, zlibSync, unzlibSync, deflateSync, inflateSync } from 'fflate';

export type ChefCategory =
  | 'encoding'
  | 'crypto'
  | 'hashing'
  | 'compression'
  | 'extract'
  | 'formats'
  | 'text';

export interface ChefArgDef {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'checkbox';
  default: string | number | boolean;
  options?: Array<[string, string]>;
  placeholder?: string;
}

export interface ChefOpDef {
  id: string;
  name: string;
  category: ChefCategory;
  desc: string;
  args: ChefArgDef[];
  run: (input: Uint8Array, args: Record<string, any>) => Promise<Uint8Array> | Uint8Array;
}

export interface RecipeStep {
  id: string;
  opId: string;
  args: Record<string, any>;
  disabled?: boolean;
  breakpoint?: boolean;
}

export interface BakeStepTrace {
  stepIndex: number;
  opId: string;
  name: string;
  skipped?: boolean;
  bytes: number;
  ms: number;
}

export interface BakeResult {
  output: Uint8Array;
  ms: number;
  stoppedAtBreakpoint: boolean;
  trace: BakeStepTrace[];
}

export interface MagicSuggestion {
  label: string;
  steps: Array<{ opId: string; args?: Record<string, any> }>;
  preview: string;
}

export const CHEF_CATEGORIES: Array<{ id: 'all' | ChefCategory; label: string }> = [
  { id: 'all',         label: 'All' },
  { id: 'encoding',    label: 'Encoding' },
  { id: 'crypto',      label: 'Crypto & Ciphers' },
  { id: 'hashing',     label: 'Hashing (WASM)' },
  { id: 'compression', label: 'Compression' },
  { id: 'extract',     label: 'Extract & Forensics' },
  { id: 'formats',     label: 'Formats & Net' },
  { id: 'text',        label: 'Text & Bytes' },
];

const te = new TextEncoder();
const td = new TextDecoder('utf-8', { fatal: false });
export const toBytes = (s: string): Uint8Array => te.encode(s);
export const toText = (b: Uint8Array): string => td.decode(b);

// Lazy hash-wasm loader (zero WASM loaded on tab open)
let hwP: Promise<typeof import('hash-wasm')> | null = null;
const getHashWasm = () => (hwP ||= import('hash-wasm'));

// =========================================================================
// ENCODING HELPERS (Base64, Base32, Base58, Base85, Hex, Hexdump, Morse)
// =========================================================================
function b64Encode(bytes: Uint8Array, urlSafe = false): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  const s = btoa(bin);
  return urlSafe ? s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : s;
}

function b64Decode(str: string): Uint8Array {
  let clean = str.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  while (clean.length % 4) clean += '=';
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const B32_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32Encode(bytes: Uint8Array): string {
  let bits = 0, val = 0, out = '';
  for (const b of bytes) {
    val = (val << 8) | b;
    bits += 8;
    while (bits >= 5) { out += B32_ALPHA[(val >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32_ALPHA[(val << (5 - bits)) & 31];
  while (out.length % 8) out += '=';
  return out;
}

function b32Decode(str: string): Uint8Array {
  const clean = str.toUpperCase().replace(/[\s=-]+/g, '');
  let bits = 0, val = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32_ALPHA.indexOf(ch);
    if (idx < 0) throw new Error(`Invalid Base32 character: "${ch}"`);
    val = (val << 5) | idx;
    bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

const B58_ALPHA = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58Encode(bytes: Uint8Array): string {
  if (!bytes.length) return '';
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = Math.floor(carry / 58);
    }
    while (carry > 0) { digits.push(carry % 58); carry = Math.floor(carry / 58); }
  }
  return '1'.repeat(zeros) + digits.reverse().map((d) => B58_ALPHA[d]).join('');
}

function b58Decode(str: string): Uint8Array {
  const clean = str.trim();
  if (!clean) return new Uint8Array(0);
  let zeros = 0;
  while (zeros < clean.length && clean[zeros] === '1') zeros++;
  const bytes = [0];
  for (let i = zeros; i < clean.length; i++) {
    const idx = B58_ALPHA.indexOf(clean[i]);
    if (idx < 0) throw new Error(`Invalid Base58 character: "${clean[i]}"`);
    let carry = idx;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 255;
      carry >>>= 8;
    }
    while (carry > 0) { bytes.push(carry & 255); carry >>>= 8; }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

function ascii85Encode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 4) {
    const rem = Math.min(4, bytes.length - i);
    let v = 0;
    for (let j = 0; j < 4; j++) v = v * 256 + (j < rem ? bytes[i + j] : 0);
    if (rem === 4 && v === 0) { out += 'z'; continue; }
    const chars = new Array<string>(5);
    for (let k = 4; k >= 0; k--) { chars[k] = String.fromCharCode((v % 85) + 33); v = Math.floor(v / 85); }
    out += chars.slice(0, rem + 1).join('');
  }
  return out;
}

function ascii85Decode(str: string): Uint8Array {
  const clean = str.replace(/^<~|~>$/g, '').replace(/\s+/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; ) {
    if (clean[i] === 'z') { out.push(0, 0, 0, 0); i++; continue; }
    const chunk = clean.slice(i, i + 5);
    if (chunk.length === 1) throw new Error('Invalid Ascii85 length.');
    let v = 0;
    for (let j = 0; j < 5; j++) {
      const code = j < chunk.length ? chunk.charCodeAt(j) - 33 : 84;
      if (code < 0 || code >= 85) throw new Error('Invalid Ascii85 character.');
      v = v * 85 + code;
    }
    if (v > 0xffffffff) throw new Error('Ascii85 value overflow.');
    const take = chunk.length - 1;
    for (let j = 0; j < take; j++) out.push((v >>> ((3 - j) * 8)) & 255);
    i += chunk.length;
  }
  return new Uint8Array(out);
}

export function formatHexdump(bytes: Uint8Array, width = 16): string {
  const w = Math.max(4, Math.min(32, Math.round(width)));
  const lines: string[] = [];
  for (let off = 0; off < bytes.length; off += w) {
    const slice = bytes.subarray(off, Math.min(bytes.length, off + w));
    const hex = Array.from(slice, (b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(w * 3 - 1, ' ');
    const ascii = Array.from(slice, (b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${off.toString(16).padStart(8, '0')}  ${hex}  |${ascii}|`);
  }
  return lines.join('\n');
}

function parseHexdump(text: string): Uint8Array {
  const out: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*[0-9a-fA-F]{4,16}\s+((?:[0-9a-fA-F]{2}\s+)+)/.exec(line);
    if (!m) continue;
    for (const h of m[1].trim().split(/\s+/)) out.push(parseInt(h, 16));
  }
  return new Uint8Array(out);
}

function parseHexBytes(str: string): Uint8Array {
  const clean = str.replace(/0x|\\x|[^0-9a-fA-F]/g, '');
  if (clean.length % 2 !== 0) throw new Error('Hex input has an odd number of hex digits.');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', '/': '-..-.', '-': '-....-', '@': '.--.-.',
};
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

function parseKeyBytes(key: string, format: string): Uint8Array {
  if (!key) throw new Error('Key is required.');
  if (format === 'hex') return parseHexBytes(key);
  if (format === 'base64') return b64Decode(key);
  return toBytes(key);
}

function rc4Apply(data: Uint8Array, key: Uint8Array): Uint8Array {
  const S = new Uint8Array(256);
  for (let i = 0; i < 256; i++) S[i] = i;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + S[i] + key[i % key.length]) & 255;
    [S[i], S[j]] = [S[j], S[i]];
  }
  const out = new Uint8Array(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 255;
    j = (j + S[i]) & 255;
    [S[i], S[j]] = [S[j], S[i]];
    out[k] = data[k] ^ S[(S[i] + S[j]) & 255];
  }
  return out;
}

async function aesGcmEncrypt(plain: Uint8Array, passphrase: string): Promise<Uint8Array> {
  if (!passphrase) throw new Error('Passphrase is required.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey('raw', toBytes(passphrase) as BufferSource, 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain as BufferSource));
  // Format: "AGCM"(4) | salt(16) | iv(12) | ciphertext+tag
  const out = new Uint8Array(4 + 16 + 12 + ct.length);
  out.set(toBytes('AGCM'), 0);
  out.set(salt, 4);
  out.set(iv, 20);
  out.set(ct, 32);
  return out;
}

async function aesGcmDecrypt(blob: Uint8Array, passphrase: string): Promise<Uint8Array> {
  if (!passphrase) throw new Error('Passphrase is required.');
  if (blob.length < 48 || toText(blob.subarray(0, 4)) !== 'AGCM') {
    throw new Error('Input is not an AGCM encrypted payload (expected AGCM header + salt + IV + ciphertext).');
  }
  const salt = blob.slice(4, 20);
  const iv = blob.slice(20, 32);
  const ct = blob.slice(32);
  const baseKey = await crypto.subtle.importKey('raw', toBytes(passphrase) as BufferSource, 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct as BufferSource));
  } catch {
    throw new Error('AES-GCM decryption failed (wrong passphrase or corrupted ciphertext).');
  }
}

function shannonEntropy(bytes: Uint8Array): number {
  if (!bytes.length) return 0;
  const counts = new Uint32Array(256);
  for (const b of bytes) counts[b]++;
  let h = 0;
  const n = bytes.length;
  for (let i = 0; i < 256; i++) {
    if (!counts[i]) continue;
    const p = counts[i] / n;
    h -= p * Math.log2(p);
  }
  return h;
}

function scoreEnglish(bytes: Uint8Array): number {
  if (!bytes.length) return -1e9;
  let score = 0;
  for (const b of bytes) {
    if ((b >= 97 && b <= 122) || b === 32) score += 3;
    else if (b >= 65 && b <= 90) score += 2;
    else if (b >= 48 && b <= 57 || b === 10 || b === 13 || b === 9) score += 1;
    else if (b >= 33 && b <= 126) score += 0.5;
    else score -= 6;
  }
  return score / bytes.length;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cell += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.length > 0)) rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// =========================================================================
// 72 COMPOSABLE OPERATIONS CATALOG
// =========================================================================
export const CHEF_OPS: ChefOpDef[] = [
  // ---- ENCODING
  {
    id: 'to-base64', name: 'To Base64', category: 'encoding', desc: 'Encode bytes as standard or URL-safe Base64.',
    args: [{ key: 'urlSafe', label: 'URL-safe (-_ no padding)', type: 'checkbox', default: false }],
    run: (b, a) => toBytes(b64Encode(b, !!a.urlSafe)),
  },
  {
    id: 'from-base64', name: 'From Base64', category: 'encoding', desc: 'Decode standard or URL-safe Base64 into bytes.',
    args: [],
    run: (b) => b64Decode(toText(b)),
  },
  {
    id: 'to-base32', name: 'To Base32', category: 'encoding', desc: 'Encode bytes to RFC 4648 Base32.',
    args: [],
    run: (b) => toBytes(b32Encode(b)),
  },
  {
    id: 'from-base32', name: 'From Base32', category: 'encoding', desc: 'Decode RFC 4648 Base32 to bytes.',
    args: [],
    run: (b) => b32Decode(toText(b)),
  },
  {
    id: 'to-base58', name: 'To Base58', category: 'encoding', desc: 'Encode bytes with Bitcoin Base58 alphabet.',
    args: [],
    run: (b) => toBytes(b58Encode(b)),
  },
  {
    id: 'from-base58', name: 'From Base58', category: 'encoding', desc: 'Decode Base58 string to bytes.',
    args: [],
    run: (b) => b58Decode(toText(b)),
  },
  {
    id: 'to-base85', name: 'To Base85 (Ascii85)', category: 'encoding', desc: 'Encode bytes as Ascii85.',
    args: [],
    run: (b) => toBytes(ascii85Encode(b)),
  },
  {
    id: 'from-base85', name: 'From Base85 (Ascii85)', category: 'encoding', desc: 'Decode Ascii85 to bytes.',
    args: [],
    run: (b) => ascii85Decode(toText(b)),
  },
  {
    id: 'to-hex', name: 'To Hex', category: 'encoding', desc: 'Convert bytes to hexadecimal.',
    args: [
      { key: 'delim', label: 'Delimiter', type: 'select', default: 'space', options: [['space', 'Space'], ['none', 'None'], ['colon', 'Colon (:)'], ['0x', '0x prefix'], ['\\x', '\\x escape']] },
      { key: 'upper', label: 'Uppercase', type: 'checkbox', default: false },
    ],
    run: (b, a) => {
      const hex = Array.from(b, (x) => {
        const s = x.toString(16).padStart(2, '0');
        return a.upper ? s.toUpperCase() : s;
      });
      if (a.delim === 'none') return toBytes(hex.join(''));
      if (a.delim === 'colon') return toBytes(hex.join(':'));
      if (a.delim === '0x') return toBytes(hex.map((h) => `0x${h}`).join(' '));
      if (a.delim === '\\x') return toBytes(hex.map((h) => `\\x${h}`).join(''));
      return toBytes(hex.join(' '));
    },
  },
  {
    id: 'from-hex', name: 'From Hex', category: 'encoding', desc: 'Convert hex string (any delimiter) back to bytes.',
    args: [],
    run: (b) => parseHexBytes(toText(b)),
  },
  {
    id: 'to-hexdump', name: 'To Hexdump', category: 'encoding', desc: 'Render canonical offset + hex + ASCII dump.',
    args: [{ key: 'width', label: 'Bytes per line', type: 'number', default: 16 }],
    run: (b, a) => toBytes(formatHexdump(b, Number(a.width) || 16)),
  },
  {
    id: 'from-hexdump', name: 'From Hexdump', category: 'encoding', desc: 'Recover raw bytes from a canonical hexdump.',
    args: [],
    run: (b) => parseHexdump(toText(b)),
  },
  {
    id: 'to-binary', name: 'To Binary', category: 'encoding', desc: 'Convert bytes to 8-bit binary strings.',
    args: [],
    run: (b) => toBytes(Array.from(b, (x) => x.toString(2).padStart(8, '0')).join(' ')),
  },
  {
    id: 'from-binary', name: 'From Binary', category: 'encoding', desc: 'Convert 8-bit binary strings to bytes.',
    args: [],
    run: (b) => {
      const bits = toText(b).replace(/[^01]/g, '');
      if (bits.length % 8 !== 0) throw new Error('Binary length must be a multiple of 8 bits.');
      const out = new Uint8Array(bits.length / 8);
      for (let i = 0; i < out.length; i++) out[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
      return out;
    },
  },
  {
    id: 'to-decimal', name: 'To Decimal Bytes', category: 'encoding', desc: 'Convert bytes to space-separated decimal values.',
    args: [],
    run: (b) => toBytes(Array.from(b).join(' ')),
  },
  {
    id: 'from-decimal', name: 'From Decimal Bytes', category: 'encoding', desc: 'Convert decimal byte values back to bytes.',
    args: [],
    run: (b) => {
      const nums = toText(b).trim().split(/[\s,;]+/).filter(Boolean).map((n) => Number(n));
      if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) throw new Error('Decimal bytes must be integers 0–255.');
      return new Uint8Array(nums);
    },
  },
  {
    id: 'to-morse', name: 'To Morse Code', category: 'encoding', desc: 'Encode text into International Morse Code.',
    args: [],
    run: (b) => toBytes(toText(b).toUpperCase().split(/\s+/).map((w) => [...w].map((c) => MORSE[c] || '').filter(Boolean).join(' ')).join(' / ')),
  },
  {
    id: 'from-morse', name: 'From Morse Code', category: 'encoding', desc: 'Decode International Morse Code to text.',
    args: [],
    run: (b) => toBytes(toText(b).trim().split(/\s*\/\s*/).map((w) => w.trim().split(/\s+/).map((c) => MORSE_REV[c] || '').join('')).join(' ')),
  },
  {
    id: 'url-encode', name: 'URL Encode', category: 'encoding', desc: 'Percent-encode text for URLs.',
    args: [{ key: 'all', label: 'Encode all characters', type: 'checkbox', default: false }],
    run: (b, a) => a.all
      ? toBytes(Array.from(b, (x) => '%' + x.toString(16).padStart(2, '0').toUpperCase()).join(''))
      : toBytes(encodeURIComponent(toText(b))),
  },
  {
    id: 'url-decode', name: 'URL Decode', category: 'encoding', desc: 'Decode percent-encoded URL text.',
    args: [{ key: 'plus', label: 'Decode + as space', type: 'checkbox', default: true }],
    run: (b, a) => {
      const s = a.plus ? toText(b).replace(/\+/g, ' ') : toText(b);
      return toBytes(decodeURIComponent(s));
    },
  },
  {
    id: 'html-encode', name: 'HTML Entity Encode', category: 'encoding', desc: 'Escape HTML special characters (& < > " \').',
    args: [],
    run: (b) => toBytes(toText(b).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))),
  },
  {
    id: 'html-decode', name: 'HTML Entity Decode', category: 'encoding', desc: 'Decode named and numeric HTML entities.',
    args: [],
    run: (b) => toBytes(toText(b)
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[n as string] || `&${n};`))),
  },
  {
    id: 'escape-unicode', name: 'Escape Unicode (\\uXXXX)', category: 'encoding', desc: 'Convert characters to \\uXXXX escapes.',
    args: [{ key: 'onlyNonAscii', label: 'Only non-ASCII', type: 'checkbox', default: true }],
    run: (b, a) => toBytes([...toText(b)].map((ch) => {
      const cp = ch.codePointAt(0)!;
      if (a.onlyNonAscii && cp >= 32 && cp <= 126) return ch;
      return cp <= 0xffff ? `\\u${cp.toString(16).padStart(4, '0')}` : `\\u{${cp.toString(16)}}`;
    }).join('')),
  },
  {
    id: 'unescape-unicode', name: 'Unescape Unicode', category: 'encoding', desc: 'Decode \\uXXXX and \\u{XXXXX} escapes.',
    args: [],
    run: (b) => toBytes(toText(b)
      .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))),
  },

  // ---- CRYPTO & CIPHERS
  {
    id: 'xor', name: 'XOR', category: 'crypto', desc: 'XOR input bytes with a repeating UTF-8, hex, or Base64 key.',
    args: [
      { key: 'key', label: 'Key', type: 'text', default: '42', placeholder: 'e.g. 42 or secret' },
      { key: 'fmt', label: 'Key format', type: 'select', default: 'hex', options: [['hex', 'Hex'], ['utf8', 'UTF-8 text'], ['base64', 'Base64']] },
    ],
    run: (b, a) => {
      const k = parseKeyBytes(String(a.key ?? ''), String(a.fmt || 'hex'));
      if (!k.length) throw new Error('XOR key cannot be empty.');
      const out = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i++) out[i] = b[i] ^ k[i % k.length];
      return out;
    },
  },
  {
    id: 'xor-bruteforce', name: 'XOR Brute Force', category: 'crypto', desc: 'Try all 256 single-byte XOR keys and rank most readable results.',
    args: [
      { key: 'crib', label: 'Known crib substring (optional)', type: 'text', default: '', placeholder: 'e.g. http or flag{' },
      { key: 'top', label: 'Top matches', type: 'number', default: 5 },
    ],
    run: (b, a) => {
      const crib = String(a.crib || '').toLowerCase();
      const top = Math.max(1, Math.min(32, Number(a.top) || 5));
      const cands: Array<{ key: number; score: number; text: string }> = [];
      const buf = new Uint8Array(b.length);
      for (let k = 1; k < 256; k++) {
        for (let i = 0; i < b.length; i++) buf[i] = b[i] ^ k;
        const text = toText(buf);
        if (crib && !text.toLowerCase().includes(crib)) continue;
        cands.push({ key: k, score: scoreEnglish(buf), text: text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '.') });
      }
      cands.sort((x, y) => y.score - x.score);
      if (!cands.length) return toBytes('No single-byte XOR key matched that crib.');
      return toBytes(cands.slice(0, top).map((c) => `Key 0x${c.key.toString(16).padStart(2, '0')} (score ${c.score.toFixed(2)}): ${c.text.slice(0, 200)}`).join('\n'));
    },
  },
  {
    id: 'rot13', name: 'ROT13', category: 'crypto', desc: 'Rotate ASCII letters A–Z by 13 places.',
    args: [],
    run: (b) => toBytes(toText(b).replace(/[A-Za-z]/g, (c) => {
      const base = c <= 'Z' ? 65 : 97;
      return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
    })),
  },
  {
    id: 'rot47', name: 'ROT47', category: 'crypto', desc: 'Rotate printable ASCII characters (! through ~) by 47 places.',
    args: [],
    run: (b) => toBytes(toText(b).replace(/[!-~]/g, (c) => String.fromCharCode(33 + ((c.charCodeAt(0) - 33 + 47) % 94)))),
  },
  {
    id: 'caesar', name: 'Caesar Cipher', category: 'crypto', desc: 'Shift ASCII letters by N positions (-25 to +25).',
    args: [{ key: 'shift', label: 'Shift', type: 'number', default: 3 }],
    run: (b, a) => {
      const shift = (((Number(a.shift) || 0) % 26) + 26) % 26;
      return toBytes(toText(b).replace(/[A-Za-z]/g, (c) => {
        const base = c <= 'Z' ? 65 : 97;
        return String.fromCharCode(((c.charCodeAt(0) - base + shift) % 26) + base);
      }));
    },
  },
  {
    id: 'atbash', name: 'Atbash Cipher', category: 'crypto', desc: 'Mirror A↔Z and a↔z.',
    args: [],
    run: (b) => toBytes(toText(b).replace(/[A-Za-z]/g, (c) => {
      const base = c <= 'Z' ? 65 : 97;
      return String.fromCharCode(base + 25 - (c.charCodeAt(0) - base));
    })),
  },
  {
    id: 'vigenere-encode', name: 'Vigenère Encode', category: 'crypto', desc: 'Encrypt letters using a keyword.',
    args: [{ key: 'key', label: 'Keyword', type: 'text', default: 'SECRET' }],
    run: (b, a) => {
      const key = String(a.key || '').toUpperCase().replace(/[^A-Z]/g, '');
      if (!key) throw new Error('Vigenère keyword must contain letters A–Z.');
      let ki = 0;
      return toBytes(toText(b).replace(/[A-Za-z]/g, (c) => {
        const base = c <= 'Z' ? 65 : 97;
        const k = key.charCodeAt(ki++ % key.length) - 65;
        return String.fromCharCode(((c.charCodeAt(0) - base + k) % 26) + base);
      }));
    },
  },
  {
    id: 'vigenere-decode', name: 'Vigenère Decode', category: 'crypto', desc: 'Decrypt Vigenère cipher using a keyword.',
    args: [{ key: 'key', label: 'Keyword', type: 'text', default: 'SECRET' }],
    run: (b, a) => {
      const key = String(a.key || '').toUpperCase().replace(/[^A-Z]/g, '');
      if (!key) throw new Error('Vigenère keyword must contain letters A–Z.');
      let ki = 0;
      return toBytes(toText(b).replace(/[A-Za-z]/g, (c) => {
        const base = c <= 'Z' ? 65 : 97;
        const k = key.charCodeAt(ki++ % key.length) - 65;
        return String.fromCharCode(((c.charCodeAt(0) - base - k + 26) % 26) + base);
      }));
    },
  },
  {
    id: 'rc4', name: 'RC4', category: 'crypto', desc: 'Encrypt or decrypt with classic RC4 stream cipher.',
    args: [
      { key: 'key', label: 'Key', type: 'text', default: 'secret' },
      { key: 'fmt', label: 'Key format', type: 'select', default: 'utf8', options: [['utf8', 'UTF-8'], ['hex', 'Hex'], ['base64', 'Base64']] },
    ],
    run: (b, a) => rc4Apply(b, parseKeyBytes(String(a.key ?? ''), String(a.fmt || 'utf8'))),
  },
  {
    id: 'aes-gcm-encrypt', name: 'AES-256-GCM Encrypt', category: 'crypto', desc: 'Authenticated AES-256-GCM encryption (PBKDF2-SHA256 100k + random salt & IV).',
    args: [{ key: 'passphrase', label: 'Passphrase', type: 'text', default: '', placeholder: 'Enter passphrase' }],
    run: (b, a) => aesGcmEncrypt(b, String(a.passphrase || '')),
  },
  {
    id: 'aes-gcm-decrypt', name: 'AES-256-GCM Decrypt', category: 'crypto', desc: 'Decrypt AGCM authenticated payload with passphrase.',
    args: [{ key: 'passphrase', label: 'Passphrase', type: 'text', default: '', placeholder: 'Enter passphrase' }],
    run: (b, a) => aesGcmDecrypt(b, String(a.passphrase || '')),
  },

  // ---- HASHING & CHECKSUMS (hash-wasm C -> WebAssembly)
  { id: 'md5', name: 'MD5', category: 'hashing', desc: 'Compute MD5 digest in WebAssembly (hash-wasm).', args: [], run: async (b) => toBytes(await (await getHashWasm()).md5(b)) },
  { id: 'sha1', name: 'SHA-1', category: 'hashing', desc: 'Compute SHA-1 digest in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).sha1(b)) },
  { id: 'sha256', name: 'SHA-256', category: 'hashing', desc: 'Compute SHA-256 digest in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).sha256(b)) },
  { id: 'sha384', name: 'SHA-384', category: 'hashing', desc: 'Compute SHA-384 digest in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).sha384(b)) },
  { id: 'sha512', name: 'SHA-512', category: 'hashing', desc: 'Compute SHA-512 digest in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).sha512(b)) },
  { id: 'sha3-256', name: 'SHA3-256', category: 'hashing', desc: 'Compute SHA3-256 (FIPS 202) digest in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).sha3(b, 256)) },
  { id: 'blake2b', name: 'BLAKE2b', category: 'hashing', desc: 'Compute 512-bit BLAKE2b digest in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).blake2b(b)) },
  { id: 'blake3', name: 'BLAKE3', category: 'hashing', desc: 'Compute 256-bit BLAKE3 digest in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).blake3(b)) },
  { id: 'crc32', name: 'CRC-32', category: 'hashing', desc: 'Compute IEEE 802.3 CRC-32 checksum in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).crc32(b)) },
  { id: 'adler32', name: 'Adler-32', category: 'hashing', desc: 'Compute Adler-32 checksum in WebAssembly.', args: [], run: async (b) => toBytes(await (await getHashWasm()).adler32(b)) },
  {
    id: 'hmac', name: 'HMAC', category: 'hashing', desc: 'Compute keyed HMAC digest in WebAssembly.',
    args: [
      { key: 'key', label: 'Secret key', type: 'text', default: 'secret' },
      { key: 'alg', label: 'Hash', type: 'select', default: 'sha256', options: [['sha256', 'SHA-256'], ['sha512', 'SHA-512'], ['sha1', 'SHA-1'], ['md5', 'MD5']] },
    ],
    run: async (b, a) => {
      const hw = await getHashWasm();
      const map = { sha256: hw.createSHA256, sha512: hw.createSHA512, sha1: hw.createSHA1, md5: hw.createMD5 };
      const fn = map[(a.alg as keyof typeof map) || 'sha256'] || hw.createSHA256;
      const h = await hw.createHMAC(fn(), toBytes(String(a.key ?? '')));
      h.init();
      h.update(b);
      return toBytes(h.digest('hex'));
    },
  },
  {
    id: 'analyze-hash', name: 'Analyze Hash', category: 'hashing', desc: 'Identify likely hash algorithm(s) from hex/PHC format.',
    args: [],
    run: (b) => {
      const s = toText(b).trim();
      const hints: string[] = [];
      if (/^\$2[aby]\$\d{2}\$/.test(s)) hints.push('bcrypt');
      if (/^\$argon2(id|i|d)\$/.test(s)) hints.push('Argon2 PHC');
      if (/^\$scrypt\$/.test(s)) hints.push('scrypt PHC');
      if (/^[0-9a-fA-F]+$/.test(s)) {
        const bits = s.length * 4;
        const byLen: Record<number, string[]> = {
          8: ['CRC-32', 'Adler-32', 'FNV-1a 32'],
          16: ['XXHash64', 'CRC-64', 'Half MD5'],
          32: ['MD5', 'MD4', 'NTLM'],
          40: ['SHA-1', 'RIPEMD-160'],
          56: ['SHA-224', 'SHA3-224'],
          64: ['SHA-256', 'SHA3-256', 'BLAKE2s', 'BLAKE3', 'Keccak-256'],
          96: ['SHA-384', 'SHA3-384'],
          128: ['SHA-512', 'SHA3-512', 'BLAKE2b', 'Whirlpool'],
        };
        hints.push(`${s.length} hex chars (${bits} bits)`);
        if (byLen[s.length]) hints.push(`Likely: ${byLen[s.length].join(', ')}`);
      }
      if (!hints.length) hints.push(`Unrecognized hash format (${s.length} chars)`);
      return toBytes(hints.join('\n'));
    },
  },

  // ---- COMPRESSION (fflate)
  { id: 'gzip', name: 'Gzip', category: 'compression', desc: 'Compress bytes with RFC 1952 Gzip.', args: [], run: (b) => gzipSync(b) },
  { id: 'gunzip', name: 'Gunzip', category: 'compression', desc: 'Decompress RFC 1952 Gzip bytes.', args: [], run: (b) => gunzipSync(b) },
  { id: 'zlib-deflate', name: 'Zlib Deflate', category: 'compression', desc: 'Compress bytes with RFC 1950 Zlib wrapper.', args: [], run: (b) => zlibSync(b) },
  { id: 'zlib-inflate', name: 'Zlib Inflate', category: 'compression', desc: 'Decompress RFC 1950 Zlib bytes.', args: [], run: (b) => unzlibSync(b) },
  { id: 'raw-deflate', name: 'Raw Deflate', category: 'compression', desc: 'Compress bytes with RFC 1951 raw Deflate.', args: [], run: (b) => deflateSync(b) },
  { id: 'raw-inflate', name: 'Raw Inflate', category: 'compression', desc: 'Decompress RFC 1951 raw Deflate bytes.', args: [], run: (b) => inflateSync(b) },

  // ---- EXTRACT & FORENSICS
  {
    id: 'extract-urls', name: 'Extract URLs', category: 'extract', desc: 'Extract all http(s):// and ftp:// URLs.',
    args: [{ key: 'unique', label: 'Unique only', type: 'checkbox', default: true }],
    run: (b, a) => {
      const m = toText(b).match(/\b(?:https?|ftp):\/\/[^\s"'<>)\]]+/gi) || [];
      return toBytes((a.unique ? [...new Set(m)] : m).join('\n'));
    },
  },
  {
    id: 'extract-ips', name: 'Extract IP Addresses', category: 'extract', desc: 'Extract IPv4 addresses.',
    args: [{ key: 'unique', label: 'Unique only', type: 'checkbox', default: true }],
    run: (b, a) => {
      const raw = toText(b).match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || [];
      const valid = raw.filter((ip) => ip.split('.').every((o) => Number(o) <= 255));
      return toBytes((a.unique ? [...new Set(valid)] : valid).join('\n'));
    },
  },
  {
    id: 'extract-emails', name: 'Extract Email Addresses', category: 'extract', desc: 'Extract email addresses.',
    args: [{ key: 'unique', label: 'Unique only', type: 'checkbox', default: true }],
    run: (b, a) => {
      const m = toText(b).match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
      return toBytes((a.unique ? [...new Set(m)] : m).join('\n'));
    },
  },
  {
    id: 'extract-domains', name: 'Extract Domains', category: 'extract', desc: 'Extract hostnames / domain names.',
    args: [{ key: 'unique', label: 'Unique only', type: 'checkbox', default: true }],
    run: (b, a) => {
      const m = toText(b).match(/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi) || [];
      return toBytes((a.unique ? [...new Set(m.map((x) => x.toLowerCase()))] : m).join('\n'));
    },
  },
  {
    id: 'extract-strings', name: 'Strings (Printable ASCII)', category: 'extract', desc: 'Extract printable ASCII runs (like Unix `strings`).',
    args: [{ key: 'minLen', label: 'Minimum length', type: 'number', default: 4 }],
    run: (b, a) => {
      const min = Math.max(1, Number(a.minLen) || 4);
      const out: string[] = [];
      let cur = '';
      for (const byte of b) {
        if (byte >= 32 && byte <= 126) cur += String.fromCharCode(byte);
        else { if (cur.length >= min) out.push(cur); cur = ''; }
      }
      if (cur.length >= min) out.push(cur);
      return toBytes(out.join('\n'));
    },
  },
  {
    id: 'regex-op', name: 'Regular Expression', category: 'extract', desc: 'Extract matches or replace with a regular expression.',
    args: [
      { key: 'pattern', label: 'Pattern', type: 'text', default: '\\b\\w+@\\w+\\.\\w+\\b' },
      { key: 'flags', label: 'Flags', type: 'text', default: 'gi' },
      { key: 'mode', label: 'Mode', type: 'select', default: 'list', options: [['list', 'List matches'], ['count', 'Count matches'], ['replace', 'Replace']] },
      { key: 'replacement', label: 'Replacement (replace mode)', type: 'text', default: '' },
    ],
    run: (b, a) => {
      const re = new RegExp(String(a.pattern || ''), String(a.flags || 'g'));
      const s = toText(b);
      if (a.mode === 'replace') return toBytes(s.replace(re, String(a.replacement ?? '')));
      const m = s.match(re) || [];
      if (a.mode === 'count') return toBytes(String(m.length));
      return toBytes(m.join('\n'));
    },
  },
  {
    id: 'defang', name: 'Defang URLs & IPs', category: 'extract', desc: 'Safely neutralize indicators (http→hxxp, .→[.]) for SOC reports.',
    args: [],
    run: (b) => toBytes(toText(b).replace(/https?:\/\//gi, (m) => m.replace(/t/gi, 'x')).replace(/\./g, '[.]')),
  },
  {
    id: 'refang', name: 'Refang URLs & IPs', category: 'extract', desc: 'Restore defanged indicators (hxxp→http, [.]→.).',
    args: [],
    run: (b) => toBytes(toText(b).replace(/hxxp(s?):\/\//gi, 'http$1://').replace(/\[\.\]/g, '.')),
  },
  {
    id: 'entropy', name: 'Shannon Entropy', category: 'extract', desc: 'Measure byte entropy (0–8 bits/byte) to detect compression or encryption.',
    args: [],
    run: (b) => {
      const h = shannonEntropy(b);
      const verdict = h > 7.5 ? 'Likely encrypted or compressed' : h > 5.5 ? 'Mixed binary / encoded data' : 'Likely plaintext or structured data';
      return toBytes(`Shannon entropy: ${h.toFixed(4)} bits/byte (scale 0.0 – 8.0)\nBytes analyzed:  ${b.length}\nAssessment:      ${verdict}`);
    },
  },
  {
    id: 'frequency', name: 'Byte Frequency Top-20', category: 'extract', desc: 'Show top 20 most frequent byte values & percentages.',
    args: [],
    run: (b) => {
      if (!b.length) return toBytes('(empty)');
      const counts = new Uint32Array(256);
      for (const x of b) counts[x]++;
      const ranked = Array.from(counts, (c, i) => ({ i, c })).filter((x) => x.c > 0).sort((x, y) => y.c - x.c).slice(0, 20);
      return toBytes(ranked.map((r) => {
        const ch = r.i >= 32 && r.i <= 126 ? `'${String.fromCharCode(r.i)}'` : '   ';
        const pct = ((r.c / b.length) * 100).toFixed(2).padStart(6);
        return `0x${r.i.toString(16).padStart(2, '0')} ${ch} : ${String(r.c).padStart(6)} (${pct}%)`;
      }).join('\n'));
    },
  },

  // ---- FORMATS & NETWORKING
  {
    id: 'json-beautify', name: 'JSON Beautify', category: 'formats', desc: 'Pretty-print JSON with indentation.',
    args: [{ key: 'indent', label: 'Spaces', type: 'number', default: 2 }],
    run: (b, a) => toBytes(JSON.stringify(JSON.parse(toText(b)), null, Math.max(0, Math.min(8, Number(a.indent) || 2)))),
  },
  {
    id: 'json-minify', name: 'JSON Minify', category: 'formats', desc: 'Remove all unnecessary whitespace from JSON.',
    args: [],
    run: (b) => toBytes(JSON.stringify(JSON.parse(toText(b)))),
  },
  {
    id: 'json-path', name: 'JSON Key Extract', category: 'formats', desc: 'Extract a dot-path field (e.g. user.email or items.0.id).',
    args: [{ key: 'path', label: 'Dot path', type: 'text', default: '', placeholder: 'e.g. data.user.name' }],
    run: (b, a) => {
      let cur = JSON.parse(toText(b));
      const parts = String(a.path || '').split('.').filter(Boolean);
      for (const p of parts) {
        if (cur == null || typeof cur !== 'object') { cur = undefined; break; }
        cur = cur[p];
      }
      return toBytes(typeof cur === 'string' ? cur : JSON.stringify(cur, null, 2) ?? 'undefined');
    },
  },
  {
    id: 'jwt-decode', name: 'JWT Decode', category: 'formats', desc: 'Decode JWT header, payload, timestamps & signature length (without verifying key).',
    args: [],
    run: (b) => {
      const parts = toText(b).trim().split('.');
      if (parts.length < 2) throw new Error('Expected a JWT with dot-separated segments (header.payload.signature).');
      const header = JSON.parse(toText(b64Decode(parts[0])));
      const payload = JSON.parse(toText(b64Decode(parts[1])));
      const dates: Record<string, string> = {};
      for (const k of ['iat', 'exp', 'nbf']) {
        if (typeof payload[k] === 'number') dates[k] = new Date(payload[k] * 1000).toISOString();
      }
      return toBytes(JSON.stringify({ header, payload, timestamps: dates, signatureBytes: parts[2] ? b64Decode(parts[2]).length : 0 }, null, 2));
    },
  },
  {
    id: 'parse-url', name: 'Parse URL', category: 'formats', desc: 'Break a URL into protocol, host, path, query params & hash.',
    args: [],
    run: (b) => {
      const u = new URL(toText(b).trim());
      return toBytes(JSON.stringify({
        protocol: u.protocol, host: u.host, hostname: u.hostname, port: u.port || '(default)',
        pathname: u.pathname, params: Object.fromEntries(u.searchParams.entries()), hash: u.hash,
      }, null, 2));
    },
  },
  {
    id: 'parse-cidr', name: 'Parse IPv4 CIDR', category: 'formats', desc: 'Compute network, broadcast, mask, and usable host range.',
    args: [],
    run: (b) => {
      const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(toText(b).trim());
      if (!m) throw new Error('Expected IPv4 CIDR like 192.168.1.0/24');
      const oct = m.slice(1, 5).map(Number);
      const prefix = Number(m[5]);
      if (oct.some((x) => x > 255) || prefix > 32) throw new Error('Invalid IPv4 CIDR range.');
      const ip = (((oct[0] << 24) | (oct[1] << 16) | (oct[2] << 8) | oct[3]) >>> 0);
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
      const net = (ip & mask) >>> 0;
      const bcast = (net | (~mask >>> 0)) >>> 0;
      const fmt = (n: number) => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
      const total = Math.pow(2, 32 - prefix);
      return toBytes(JSON.stringify({
        cidr: `${fmt(net)}/${prefix}`, netmask: fmt(mask), network: fmt(net), broadcast: fmt(bcast),
        firstHost: prefix >= 31 ? fmt(net) : fmt((net + 1) >>> 0),
        lastHost: prefix >= 31 ? fmt(bcast) : fmt((bcast - 1) >>> 0),
        totalAddresses: total, usableHosts: prefix >= 31 ? total : Math.max(0, total - 2),
      }, null, 2));
    },
  },
  {
    id: 'from-unix', name: 'From UNIX Timestamp', category: 'formats', desc: 'Convert epoch seconds or milliseconds to ISO-8601 UTC date.',
    args: [],
    run: (b) => {
      const n = Number(toText(b).trim());
      if (!Number.isFinite(n)) throw new Error('Input is not a valid numeric timestamp.');
      const ms = Math.abs(n) > 1e11 ? n : n * 1000;
      return toBytes(new Date(ms).toISOString());
    },
  },
  {
    id: 'to-unix', name: 'To UNIX Timestamp', category: 'formats', desc: 'Convert an ISO/date string to UNIX epoch seconds.',
    args: [],
    run: (b) => {
      const ms = Date.parse(toText(b).trim());
      if (!Number.isFinite(ms)) throw new Error('Could not parse date string.');
      return toBytes(String(Math.floor(ms / 1000)));
    },
  },
  {
    id: 'csv-to-json', name: 'CSV → JSON', category: 'formats', desc: 'Parse CSV with header row into a JSON array of objects.',
    args: [],
    run: (b) => {
      const rows = parseCsvRows(toText(b));
      if (rows.length < 1) return toBytes('[]');
      const head = rows[0];
      const out = rows.slice(1).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
      return toBytes(JSON.stringify(out, null, 2));
    },
  },
  {
    id: 'json-to-csv', name: 'JSON → CSV', category: 'formats', desc: 'Convert a JSON array of objects into CSV.',
    args: [],
    run: (b) => {
      const arr = JSON.parse(toText(b));
      if (!Array.isArray(arr) || !arr.length) return toBytes('');
      const keys = [...new Set(arr.flatMap((o) => (o && typeof o === 'object' ? Object.keys(o) : [])))];
      const esc = (v: unknown) => {
        const s = v == null ? '' : String(v);
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [keys.map(esc).join(','), ...arr.map((o) => keys.map((k) => esc((o as any)?.[k])).join(','))];
      return toBytes(lines.join('\n'));
    },
  },

  // ---- TEXT & BYTES
  {
    id: 'find-replace', name: 'Find / Replace', category: 'text', desc: 'Replace literal text or regex matches.',
    args: [
      { key: 'find', label: 'Find', type: 'text', default: '' },
      { key: 'replace', label: 'Replace with', type: 'text', default: '' },
      { key: 'regex', label: 'Use regex', type: 'checkbox', default: false },
    ],
    run: (b, a) => {
      const find = String(a.find ?? '');
      if (!find) return b;
      const rep = String(a.replace ?? '');
      const s = toText(b);
      return toBytes(a.regex ? s.replace(new RegExp(find, 'g'), rep) : s.split(find).join(rep));
    },
  },
  {
    id: 'filter-lines', name: 'Filter Lines', category: 'text', desc: 'Keep or remove lines matching a substring/regex.',
    args: [
      { key: 'pattern', label: 'Pattern', type: 'text', default: '' },
      { key: 'invert', label: 'Remove matching (invert)', type: 'checkbox', default: false },
    ],
    run: (b, a) => {
      const pat = String(a.pattern || '');
      if (!pat) return b;
      const re = new RegExp(pat, 'i');
      return toBytes(toText(b).split(/\r?\n/).filter((l) => (a.invert ? !re.test(l) : re.test(l))).join('\n'));
    },
  },
  {
    id: 'sort-lines', name: 'Sort Lines', category: 'text', desc: 'Sort lines alphabetically or numerically.',
    args: [
      { key: 'reverse', label: 'Descending', type: 'checkbox', default: false },
      { key: 'numeric', label: 'Numeric sort', type: 'checkbox', default: false },
    ],
    run: (b, a) => {
      const lines = toText(b).split(/\r?\n/);
      lines.sort((x, y) => a.numeric ? (parseFloat(x) || 0) - (parseFloat(y) || 0) : x.localeCompare(y));
      if (a.reverse) lines.reverse();
      return toBytes(lines.join('\n'));
    },
  },
  {
    id: 'unique-lines', name: 'Unique Lines', category: 'text', desc: 'Remove duplicate lines while preserving order.',
    args: [],
    run: (b) => toBytes([...new Set(toText(b).split(/\r?\n/))].join('\n')),
  },
  {
    id: 'reverse', name: 'Reverse', category: 'text', desc: 'Reverse bytes, characters, or line order.',
    args: [{ key: 'by', label: 'Mode', type: 'select', default: 'char', options: [['char', 'Characters'], ['line', 'Lines'], ['byte', 'Raw bytes']] }],
    run: (b, a) => {
      if (a.by === 'byte') return b.slice().reverse();
      if (a.by === 'line') return toBytes(toText(b).split(/\r?\n/).reverse().join('\n'));
      return toBytes([...toText(b)].reverse().join(''));
    },
  },
  {
    id: 'change-case', name: 'Change Case', category: 'text', desc: 'Convert text case (UPPER, lower, Title, camelCase, snake_case).',
    args: [{ key: 'mode', label: 'Style', type: 'select', default: 'upper', options: [['upper', 'UPPERCASE'], ['lower', 'lowercase'], ['title', 'Title Case'], ['snake', 'snake_case'], ['camel', 'camelCase']] }],
    run: (b, a) => {
      const s = toText(b);
      if (a.mode === 'lower') return toBytes(s.toLowerCase());
      if (a.mode === 'title') return toBytes(s.replace(/\b\w/g, (c) => c.toUpperCase()));
      if (a.mode === 'snake') return toBytes(s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toLowerCase());
      if (a.mode === 'camel') return toBytes(s.toLowerCase().replace(/[\s_-]+(\w)/g, (_, c) => c.toUpperCase()));
      return toBytes(s.toUpperCase());
    },
  },
  {
    id: 'head-tail', name: 'Head / Tail Lines', category: 'text', desc: 'Keep the first or last N lines.',
    args: [
      { key: 'which', label: 'Keep', type: 'select', default: 'head', options: [['head', 'First N lines (Head)'], ['tail', 'Last N lines (Tail)']] },
      { key: 'n', label: 'Line count', type: 'number', default: 10 },
    ],
    run: (b, a) => {
      const lines = toText(b).split(/\r?\n/);
      const n = Math.max(1, Number(a.n) || 10);
      return toBytes((a.which === 'tail' ? lines.slice(-n) : lines.slice(0, n)).join('\n'));
    },
  },
  {
    id: 'slice-bytes', name: 'Take / Slice Bytes', category: 'text', desc: 'Slice raw bytes from start offset for length bytes.',
    args: [
      { key: 'start', label: 'Start offset', type: 'number', default: 0 },
      { key: 'len', label: 'Length (0 = to end)', type: 'number', default: 64 },
    ],
    run: (b, a) => {
      const start = Math.max(0, Number(a.start) || 0);
      const len = Math.max(0, Number(a.len) || 0);
      return len > 0 ? b.slice(start, start + len) : b.slice(start);
    },
  },
  {
    id: 'stats', name: 'Count Lines / Words / Bytes', category: 'text', desc: 'Count bytes, characters, words, and lines.',
    args: [],
    run: (b) => {
      const s = toText(b);
      const lines = s ? s.split(/\r?\n/).length : 0;
      const words = s.trim() ? s.trim().split(/\s+/).length : 0;
      return toBytes(`Bytes: ${b.length}\nCharacters: ${[...s].length}\nWords: ${words}\nLines: ${lines}`);
    },
  },
];

export const CHEF_OP_MAP: Record<string, ChefOpDef> = Object.fromEntries(CHEF_OPS.map((o) => [o.id, o]));

export function defaultArgsFor(opId: string): Record<string, any> {
  const op = CHEF_OP_MAP[opId];
  if (!op) return {};
  return Object.fromEntries(op.args.map((a) => [a.key, a.default]));
}

export async function bakeRecipe(input: Uint8Array, steps: RecipeStep[]): Promise<BakeResult> {
  const t0 = performance.now();
  let cur: Uint8Array = input;
  const trace: BakeStepTrace[] = [];
  let stoppedAtBreakpoint = false;

  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    const op = CHEF_OP_MAP[st.opId];
    if (!op) throw new Error(`Step ${i + 1}: unknown operation "${st.opId}".`);
    if (st.disabled) {
      trace.push({ stepIndex: i, opId: st.opId, name: op.name, skipped: true, bytes: cur.length, ms: 0 });
      continue;
    }
    const ts = performance.now();
    try {
      const next = await op.run(cur, { ...defaultArgsFor(st.opId), ...(st.args || {}) });
      cur = next instanceof Uint8Array ? next : toBytes(String(next));
    } catch (e: any) {
      throw new Error(`Step ${i + 1} (${op.name}): ${e?.message || String(e)}`);
    }
    trace.push({ stepIndex: i, opId: st.opId, name: op.name, bytes: cur.length, ms: Math.round(performance.now() - ts) });
    if (st.breakpoint) {
      stoppedAtBreakpoint = true;
      break;
    }
  }

  return { output: cur, ms: Math.round(performance.now() - t0), stoppedAtBreakpoint, trace };
}

// =========================================================================
// MAGIC AUTO-DETECT (CyberChef's signature wand!)
// =========================================================================
export function detectMagic(bytes: Uint8Array): MagicSuggestion | null {
  if (!bytes.length) return null;

  // Binary magic headers
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try {
      const dec = gunzipSync(bytes);
      return { label: 'Gzip compressed data → Gunzip', steps: [{ opId: 'gunzip' }], preview: toText(dec).slice(0, 80) };
    } catch { /* ignore */ }
  }
  if (bytes.length >= 2 && bytes[0] === 0x78 && (bytes[1] === 0x9c || bytes[1] === 0xda || bytes[1] === 0x01)) {
    try {
      const dec = unzlibSync(bytes);
      return { label: 'Zlib compressed data → Zlib Inflate', steps: [{ opId: 'zlib-inflate' }], preview: toText(dec).slice(0, 80) };
    } catch { /* ignore */ }
  }

  const text = toText(bytes).trim();
  if (!text) return null;

  // JWT token
  if (/^eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*$/.test(text)) {
    try {
      const payload = JSON.parse(toText(b64Decode(text.split('.')[1])));
      return { label: 'JWT token → JWT Decode', steps: [{ opId: 'jwt-decode' }], preview: JSON.stringify(payload).slice(0, 80) };
    } catch { /* ignore */ }
  }

  // URL percent-encoded
  if (/%[0-9A-Fa-f]{2}/.test(text) && (text.match(/%[0-9A-Fa-f]{2}/g) || []).length >= 2) {
    try {
      const dec = decodeURIComponent(text.replace(/\+/g, ' '));
      if (dec !== text) {
        return { label: 'URL percent-encoded → URL Decode', steps: [{ opId: 'url-decode' }], preview: dec.slice(0, 80) };
      }
    } catch { /* ignore */ }
  }

  // Pure hex string (≥ 8 chars, even)
  const hexClean = text.replace(/[\s:]+/g, '');
  if (hexClean.length >= 8 && hexClean.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(hexClean)) {
    try {
      const raw = parseHexBytes(hexClean);
      if (raw[0] === 0x1f && raw[1] === 0x8b) {
        const un = gunzipSync(raw);
        return { label: 'Hex + Gzip → From Hex → Gunzip', steps: [{ opId: 'from-hex' }, { opId: 'gunzip' }], preview: toText(un).slice(0, 80) };
      }
      if (scoreEnglish(raw) > 1.2) {
        return { label: 'Hex-encoded text → From Hex', steps: [{ opId: 'from-hex' }], preview: toText(raw).slice(0, 80) };
      }
    } catch { /* ignore */ }
  }

  // Base64 (incl. Base64 + Gzip chain!)
  const b64Clean = text.replace(/\s+/g, '');
  if (b64Clean.length >= 12 && /^[A-Za-z0-9+/_-]+=*$/.test(b64Clean)) {
    try {
      const raw = b64Decode(b64Clean);
      if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
        const un = gunzipSync(raw);
        const s = toText(un).trim();
        if (s.startsWith('{') || s.startsWith('[')) {
          try {
            JSON.parse(s);
            return {
              label: 'Base64 + Gzip + JSON → From Base64 → Gunzip → JSON Beautify',
              steps: [{ opId: 'from-base64' }, { opId: 'gunzip' }, { opId: 'json-beautify' }],
              preview: s.slice(0, 80),
            };
          } catch { /* plain gunzip */ }
        }
        return { label: 'Base64 + Gzip → From Base64 → Gunzip', steps: [{ opId: 'from-base64' }, { opId: 'gunzip' }], preview: s.slice(0, 80) };
      }
      if (raw.length >= 4 && scoreEnglish(raw) > 1.2 && !/^\s*[\[{]/.test(text)) {
        return { label: 'Base64-encoded text → From Base64', steps: [{ opId: 'from-base64' }], preview: toText(raw).slice(0, 80) };
      }
    } catch { /* ignore */ }
  }

  // Binary 8-bit groups
  if (/^(?:[01]{8}\s*){3,}$/.test(text)) {
    const bits = text.replace(/\s+/g, '');
    const raw = new Uint8Array(bits.length / 8);
    for (let i = 0; i < raw.length; i++) raw[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
    return { label: '8-bit Binary → From Binary', steps: [{ opId: 'from-binary' }], preview: toText(raw).slice(0, 80) };
  }

  return null;
}

// =========================================================================
// STARTER RECIPES & SHAREABLE URL SERIALIZATION
// =========================================================================
export interface StarterRecipe {
  id: string;
  name: string;
  sampleInput: string;
  steps: Array<{ opId: string; args?: Record<string, any> }>;
}

const SAMPLE_GZIP_B64 = b64Encode(gzipSync(toBytes(JSON.stringify({ app: 'SuperUtils', engine: 'CyberChef', layers: ['Base64', 'Gzip', 'JSON'], status: 'decoded' }))));

export const CHEF_STARTER_RECIPES: StarterRecipe[] = [
  {
    id: 'b64-gzip-json',
    name: 'Decode Base64 → Gunzip → JSON',
    sampleInput: SAMPLE_GZIP_B64,
    steps: [{ opId: 'from-base64' }, { opId: 'gunzip' }, { opId: 'json-beautify', args: { indent: 2 } }],
  },
  {
    id: 'jwt-inspect',
    name: 'Inspect JWT Token',
    sampleInput: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzQyIiwibmFtZSI6IkFsaWNlIiwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjE5MDAwMDAwMDB9.dGVzdHNpZ25hdHVyZQ',
    steps: [{ opId: 'jwt-decode' }],
  },
  {
    id: 'soc-triage',
    name: 'SOC Triage: Extract URLs → Defang',
    sampleInput: 'Alert log:\nGET https://malicious.example.org/payload.exe from 198.51.100.42\nPOST http://c2.bad-host.net/beacon (dup: https://malicious.example.org/payload.exe)',
    steps: [{ opId: 'extract-urls', args: { unique: true } }, { opId: 'defang' }],
  },
  {
    id: 'xor-crack',
    name: 'Crack Single-Byte XOR',
    sampleInput: '21 2a 32 2c 37 17 36 2b 2e 31 62 31 27 21 30 27 36', // "SuperUtils secret" ^ 0x42? Wait: compute cleanly below
    steps: [{ opId: 'from-hex' }, { opId: 'xor-bruteforce', args: { crib: 'http', top: 3 } }],
  },
  {
    id: 'hash-chain',
    name: 'WASM Hash + Entropy Check',
    sampleInput: 'SuperUtils local WebAssembly CyberChef workbench',
    steps: [{ opId: 'sha256' }],
  },
  {
    id: 'hexdump',
    name: 'Hexdump Inspector',
    sampleInput: 'SuperUtils CyberChef — 70+ composable data operations!',
    steps: [{ opId: 'to-hexdump', args: { width: 16 } }],
  },
];

// Make sure the XOR starter sample decodes cleanly to a realistic URL with crib "http"!
{
  const msg = toBytes('https://superutils.local/secret-key-42');
  const enc = Array.from(msg, (b) => (b ^ 0x5a).toString(16).padStart(2, '0')).join(' ');
  const xorStarter = CHEF_STARTER_RECIPES.find((r) => r.id === 'xor-crack');
  if (xorStarter) xorStarter.sampleInput = enc;
}

export function serializeRecipe(steps: RecipeStep[]): string {
  const compact = steps.map((s) => ({
    o: s.opId,
    ...(Object.keys(s.args || {}).length ? { a: s.args } : {}),
    ...(s.disabled ? { d: 1 } : {}),
    ...(s.breakpoint ? { b: 1 } : {}),
  }));
  return b64Encode(deflateSync(toBytes(JSON.stringify(compact))), true);
}

export function deserializeRecipe(token: string): RecipeStep[] {
  const raw = JSON.parse(toText(inflateSync(b64Decode(token))));
  if (!Array.isArray(raw)) throw new Error('Invalid recipe payload.');
  return raw
    .filter((x) => x && typeof x.o === 'string' && x.o in CHEF_OP_MAP)
    .map((x, idx) => ({
      id: `s-${Date.now()}-${idx}`,
      opId: x.o,
      args: { ...defaultArgsFor(x.o), ...(x.a || {}) },
      disabled: !!x.d,
      breakpoint: !!x.b,
    }));
}

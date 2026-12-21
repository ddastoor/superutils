// Shamir Secret Split (potentials #9) — share formatting, per-share checksum validation, set/threshold inspection,
// and file/text encoding around shamir.wasm (constant-time GF(256) Shamir + SHA-256-64 integrity tag).
// No DOM, so Node unit suites verify every format rule and edge case directly.
import type { ShamirEngine } from '../wasm/shamir';

export const SHARE_PREFIX = 'SU-SHAMIR-1';
export const MAX_SECRET_BYTES = 65536;
export const MAX_SHARES = 255;

export interface EncodedShare {
  index: number;      // 1..255
  threshold: number;  // k (2..255)
  total: number;      // n (informational, 0 if unknown)
  setId: string;      // 8-char hex split ID so mixed splits are detected immediately
  kind: 't' | 'f';    // 't' = UTF-8 text, 'f' = binary file
  filename: string;   // only for kind === 'f'
  bytes: Uint8Array;  // raw share bytes (secret.length + 8)
  token: string;      // full portable share string with 4-hex-char SHA-256 check suffix
}

export interface ParsedShare {
  index: number;
  threshold: number;
  total: number;
  setId: string;
  kind: 't' | 'f';
  filename: string;
  bytes: Uint8Array;
  raw: string;
}

export interface ParseResult {
  shares: ParsedShare[];
  errors: string[];
  warnings: string[];
  ready: boolean;
  needed: number;
  setId: string | null;
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

export function toB64Url(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64Url(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function hexOf(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** 4-hex-char check suffix = first 2 bytes of SHA-256(body) from shamir.wasm. */
export function shareChecksum(eng: ShamirEngine, body: string): string {
  return hexOf(eng.sha256(enc.encode(body)).subarray(0, 2));
}

/** Split a secret (UTF-8 text or binary file) into N self-describing, checksum-verified shares where any K recover it. */
export function splitSecret(
  eng: ShamirEngine,
  opts: { secret: Uint8Array; n: number; k: number; kind?: 't' | 'f'; filename?: string; setId?: string; coeffsOverride?: Uint8Array },
): EncodedShare[] {
  const { secret, n, k, coeffsOverride } = opts;
  const kind = opts.kind ?? 't';
  const filename = kind === 'f' ? (opts.filename || 'secret.bin').replace(/[\r\n:]/g, '_').slice(0, 120) : '';
  const setId = (opts.setId && /^[0-9a-f]{8}$/i.test(opts.setId) ? opts.setId.toLowerCase() : hexOf(eng.random(4)));
  const rawShares = eng.split(secret, n, k, coeffsOverride);
  const meta = kind === 'f' ? `f.${toB64Url(enc.encode(filename))}` : 't';
  return rawShares.map((rs) => {
    const payloadB64 = toB64Url(rs.bytes);
    const body = `${SHARE_PREFIX}:${k}:${n}:${rs.index}:${setId}:${meta}:${payloadB64}`;
    const chk = shareChecksum(eng, body);
    return {
      index: rs.index,
      threshold: k,
      total: n,
      setId,
      kind,
      filename,
      bytes: rs.bytes,
      token: `${body}:${chk}`,
    };
  });
}

/** Parse one share string and verify its per-share 4-hex-char SHA-256 check suffix. */
export function parseShareToken(eng: ShamirEngine, rawLine: string): { share?: ParsedShare; error?: string } {
  // Strip accidental line wraps/whitespace inside a pasted token
  const cleaned = rawLine.trim().replace(/\s+/g, '');
  if (!cleaned) return {};
  const parts = cleaned.split(':');
  if (parts.length !== 8 || parts[0] !== SHARE_PREFIX) {
    return { error: `Unrecognised share format (expected ${SHARE_PREFIX}:…): “${cleaned.slice(0, 32)}${cleaned.length > 32 ? '…' : ''}”.` };
  }
  const [, kStr, nStr, idxStr, setId, meta, payloadB64, chk] = parts;
  const body = parts.slice(0, 7).join(':');
  const expectedChk = shareChecksum(eng, body);
  if (chk.toLowerCase() !== expectedChk) {
    return { error: `Share #${idxStr || '?'} has a typo or damaged character (checksum mismatch: got ${chk}, expected ${expectedChk}).` };
  }
  const threshold = Number(kStr), total = Number(nStr), index = Number(idxStr);
  if (!Number.isInteger(threshold) || threshold < 2 || threshold > MAX_SHARES) return { error: `Invalid threshold K (${kStr}).` };
  if (!Number.isInteger(total) || total < threshold || total > MAX_SHARES) return { error: `Invalid share count N (${nStr}).` };
  if (!Number.isInteger(index) || index < 1 || index > MAX_SHARES) return { error: `Invalid share number (${idxStr}).` };
  if (!/^[0-9a-f]{8}$/i.test(setId)) return { error: `Invalid split ID (${setId}).` };

  let kind: 't' | 'f' = 't';
  let filename = '';
  if (meta === 't') {
    kind = 't';
  } else if (meta.startsWith('f.')) {
    kind = 'f';
    const fnBytes = fromB64Url(meta.slice(2));
    if (!fnBytes) return { error: `Share #${index} has an invalid filename encoding.` };
    filename = dec.decode(fnBytes) || 'secret.bin';
  } else {
    return { error: `Share #${index} has unknown payload type “${meta}”.` };
  }

  const bytes = fromB64Url(payloadB64);
  if (!bytes || bytes.length <= 8) return { error: `Share #${index} has invalid payload data.` };
  return {
    share: { index, threshold, total, setId: setId.toLowerCase(), kind, filename, bytes, raw: cleaned },
  };
}

/** Extract all share tokens from free-form text (one per line, or multiple SU-SHAMIR-1 tokens pasted together). */
export function extractShareLines(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t || t.startsWith('#') || /^(?:Share\s+#?\d+|Split\s+ID|Threshold|Keep\s+safe|Generated)/i.test(t)) continue;
    // Allow "Share 1: SU-SHAMIR-1:..." prefix
    const m = /SU-SHAMIR-1:\S+/.exec(t);
    lines.push(m ? m[0] : t);
  }
  return lines;
}

/** Parse and cross-check a collection of pasted share strings (detects typos, duplicates, mismatched split IDs, missing count). */
export function inspectShares(eng: ShamirEngine, text: string): ParseResult {
  const lines = extractShareLines(text);
  const shares: ParsedShare[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const seenIdx = new Set<number>();
  let ref: ParsedShare | null = null;

  for (const line of lines) {
    const r = parseShareToken(eng, line);
    if (r.error) { errors.push(r.error); continue; }
    if (!r.share) continue;
    const sh = r.share;
    if (!ref) {
      ref = sh;
    } else {
      if (sh.setId !== ref.setId) {
        errors.push(`Share #${sh.index} belongs to a different split (${sh.setId}, expected ${ref.setId}).`);
        continue;
      }
      if (sh.threshold !== ref.threshold || sh.bytes.length !== ref.bytes.length) {
        errors.push(`Share #${sh.index} does not match the threshold or length of share #${ref.index}.`);
        continue;
      }
    }
    if (seenIdx.has(sh.index)) {
      warnings.push(`Duplicate share #${sh.index} ignored — you need ${ref.threshold} distinct shares.`);
      continue;
    }
    seenIdx.add(sh.index);
    shares.push(sh);
  }

  const needed = ref ? Math.max(0, ref.threshold - shares.length) : 0;
  const ready = !!ref && shares.length >= ref.threshold && errors.length === 0;
  return { shares, errors, warnings, ready, needed, setId: ref?.setId ?? null };
}

/** Recover the secret from inspected shares using shamir.wasm (verifies constant-time SHA-256-64 tag). */
export function recoverSecret(eng: ShamirEngine, shares: ParsedShare[]): { bytes: Uint8Array; kind: 't' | 'f'; filename: string; text: string | null } {
  if (!shares.length) throw new Error('Paste at least 2 valid shares first.');
  const ref = shares[0];
  if (shares.length < ref.threshold) {
    throw new Error(`Need at least ${ref.threshold} distinct shares to recover this secret (you provided ${shares.length}).`);
  }
  const bytes = eng.combine(shares.slice(0, ref.threshold).map((s) => ({ index: s.index, bytes: s.bytes })));
  return {
    bytes,
    kind: ref.kind,
    filename: ref.filename,
    text: ref.kind === 't' ? dec.decode(bytes) : null,
  };
}

/** Build a clean printable/savable plain-text card for a single share. */
export function formatShareFile(share: EncodedShare, label?: string): string {
  const lines = [
    `# Shamir Secret Share ${share.index} of ${share.total}`,
    ...(label ? [`# Label: ${label}`] : []),
    `# Split ID: ${share.setId}`,
    `# Threshold: Any ${share.threshold} of ${share.total} shares recover the secret (fewer reveal nothing).`,
    `# Keep safe and store separately from the other shares.`,
    '',
    share.token,
    '',
  ];
  return lines.join('\n');
}

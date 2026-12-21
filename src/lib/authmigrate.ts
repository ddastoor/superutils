// Authenticator Export Reader (potentials #62) — Google Authenticator `otpauth-migration://offline?data=…`
// protobuf decoder, Base32 (RFC 4648) secret encoder, `otpauth://` URI builder, multi-batch merger, and test encoder.
// No DOM, so Node unit suites verify every wire type, enum, multi-page batch, and edge case directly.

export type OtpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512' | 'MD5';
export type OtpType = 'totp' | 'hotp';

export interface MigratedAccount {
  secretBytes: Uint8Array;
  secret: string;       // RFC 4648 Base32 (no padding, uppercase — standard across all authenticator apps)
  name: string;         // account label (may include "Issuer:user@example.com")
  issuer: string;       // explicit issuer field (may be empty)
  algorithm: OtpAlgorithm;
  digits: 6 | 8;
  type: OtpType;
  counter: number;      // HOTP counter (0 for TOTP)
  uri: string;          // standard otpauth://totp/... or otpauth://hotp/...
}

export interface MigrationBatch {
  accounts: MigratedAccount[];
  version: number;
  batchSize: number;
  batchIndex: number;   // 0-based (e.g. 0 of 3 -> "QR 1 of 3")
  batchId: number;
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const utf8Dec = new TextDecoder('utf-8', { fatal: false });
const utf8Enc = new TextEncoder();

/** Encode raw bytes to unpadded RFC 4648 uppercase Base32 (universal otpauth secret format). */
export function toBase32(bytes: Uint8Array): string {
  let out = '';
  let bits = 0;
  let value = 0;
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += B32[(value >>> bits) & 31];
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** Decode standard or URL-safe Base64 (tolerates spaces produced by `+` → ` ` in query strings). */
export function decodeBase64Flexible(raw: string): Uint8Array | null {
  const s = raw.trim().replace(/\s+/g, '+').replace(/-/g, '+').replace(/_/g, '/');
  if (!s || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  const pad = s.length % 4 === 0 ? s : s + '='.repeat(4 - (s.length % 4));
  try {
    const bin = atob(pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

// ---- Protobuf wire reader (Google Authenticator MigrationPayload schema) ----

function readVarint(buf: Uint8Array, pos: { i: number }): bigint {
  let result = 0n;
  let shift = 0n;
  for (let k = 0; k < 10; k++) {
    if (pos.i >= buf.length) throw new Error('Unexpected end of protobuf payload while reading varint.');
    const b = buf[pos.i++];
    result |= BigInt(b & 0x7f) << shift;
    if (b < 0x80) return result;
    shift += 7n;
  }
  throw new Error('Malformed protobuf varint (> 10 bytes).');
}

function skipField(buf: Uint8Array, pos: { i: number }, wire: number): void {
  if (wire === 0) { readVarint(buf, pos); return; }
  if (wire === 1) { if (pos.i + 8 > buf.length) throw new Error('Truncated 64-bit protobuf field.'); pos.i += 8; return; }
  if (wire === 2) {
    const len = Number(readVarint(buf, pos));
    if (len < 0 || pos.i + len > buf.length) throw new Error('Truncated length-delimited protobuf field.');
    pos.i += len;
    return;
  }
  if (wire === 5) { if (pos.i + 4 > buf.length) throw new Error('Truncated 32-bit protobuf field.'); pos.i += 4; return; }
  throw new Error(`Unsupported protobuf wire type ${wire}.`);
}

function mapAlgorithm(v: number): OtpAlgorithm {
  if (v === 2) return 'SHA256';
  if (v === 3) return 'SHA512';
  if (v === 4) return 'MD5';
  return 'SHA1'; // 0 (UNSPECIFIED) and 1 (SHA1) both default to SHA1
}

function mapDigits(v: number): 6 | 8 {
  return v === 2 ? 8 : 6; // 0 (UNSPECIFIED) and 1 (SIX) default to 6; 2 = EIGHT
}

function mapType(v: number): OtpType {
  return v === 1 ? 'hotp' : 'totp'; // 0 (UNSPECIFIED) and 2 (TOTP) default to totp; 1 = HOTP
}

/** Build a standard Key Uri Format `otpauth://` link compatible with Aegis, KeePassXC, Ente, Bitwarden, 2FAS & Apple Passwords. */
export function buildOtpAuthUri(acc: {
  secret: string;
  name: string;
  issuer: string;
  algorithm: OtpAlgorithm;
  digits: 6 | 8;
  type: OtpType;
  counter: number;
}): string {
  const cleanName = acc.name.trim();
  const cleanIssuer = acc.issuer.trim();
  let label: string;
  if (cleanIssuer && cleanName && !cleanName.toLowerCase().startsWith(`${cleanIssuer.toLowerCase()}:`)) {
    label = `${encodeURIComponent(cleanIssuer)}:${encodeURIComponent(cleanName)}`;
  } else if (cleanName) {
    // Preserve literal ':' between issuer and account if already formatted as "Issuer:account"
    const colon = cleanName.indexOf(':');
    label = colon > 0
      ? `${encodeURIComponent(cleanName.slice(0, colon))}:${encodeURIComponent(cleanName.slice(colon + 1))}`
      : encodeURIComponent(cleanName);
  } else if (cleanIssuer) {
    label = encodeURIComponent(cleanIssuer);
  } else {
    label = 'Account';
  }
  const params = new URLSearchParams();
  params.set('secret', acc.secret);
  if (cleanIssuer) params.set('issuer', cleanIssuer);
  if (acc.algorithm !== 'SHA1') params.set('algorithm', acc.algorithm);
  if (acc.digits !== 6) params.set('digits', String(acc.digits));
  if (acc.type === 'hotp') params.set('counter', String(Math.max(0, Math.trunc(acc.counter))));
  return `otpauth://${acc.type}/${label}?${params.toString()}`;
}

function decodeOtpParameters(buf: Uint8Array): MigratedAccount {
  const pos = { i: 0 };
  let secretBytes = new Uint8Array(0);
  let name = '';
  let issuer = '';
  let algorithm: OtpAlgorithm = 'SHA1';
  let digits: 6 | 8 = 6;
  let type: OtpType = 'totp';
  let counter = 0;

  while (pos.i < buf.length) {
    const tag = Number(readVarint(buf, pos));
    const fieldNum = tag >>> 3;
    const wire = tag & 7;
    if (fieldNum === 0) throw new Error('Invalid protobuf field number 0 in OtpParameters.');
    if (fieldNum === 1 && wire === 2) {
      const len = Number(readVarint(buf, pos));
      if (pos.i + len > buf.length) throw new Error('Truncated secret bytes in OtpParameters.');
      secretBytes = buf.slice(pos.i, pos.i + len);
      pos.i += len;
    } else if (fieldNum === 2 && wire === 2) {
      const len = Number(readVarint(buf, pos));
      if (pos.i + len > buf.length) throw new Error('Truncated name string in OtpParameters.');
      name = utf8Dec.decode(buf.subarray(pos.i, pos.i + len));
      pos.i += len;
    } else if (fieldNum === 3 && wire === 2) {
      const len = Number(readVarint(buf, pos));
      if (pos.i + len > buf.length) throw new Error('Truncated issuer string in OtpParameters.');
      issuer = utf8Dec.decode(buf.subarray(pos.i, pos.i + len));
      pos.i += len;
    } else if (fieldNum === 4 && wire === 0) {
      algorithm = mapAlgorithm(Number(readVarint(buf, pos)));
    } else if (fieldNum === 5 && wire === 0) {
      digits = mapDigits(Number(readVarint(buf, pos)));
    } else if (fieldNum === 6 && wire === 0) {
      type = mapType(Number(readVarint(buf, pos)));
    } else if (fieldNum === 7 && wire === 0) {
      const raw = readVarint(buf, pos);
      counter = Number(BigInt.asIntN(64, raw));
    } else {
      skipField(buf, pos, wire);
    }
  }

  if (secretBytes.length === 0) throw new Error(`Account “${name || issuer || 'unknown'}” is missing its secret key.`);
  const secret = toBase32(secretBytes);
  const acc: MigratedAccount = { secretBytes, secret, name, issuer, algorithm, digits, type, counter, uri: '' };
  acc.uri = buildOtpAuthUri(acc);
  return acc;
}

/** Decode raw MigrationPayload protobuf bytes into accounts and batch metadata. */
export function decodeMigrationPayload(bytes: Uint8Array): MigrationBatch {
  if (!bytes.length) throw new Error('Empty migration payload.');
  const pos = { i: 0 };
  const accounts: MigratedAccount[] = [];
  let version = 1;
  let batchSize = 1;
  let batchIndex = 0;
  let batchId = 0;

  while (pos.i < bytes.length) {
    const tag = Number(readVarint(bytes, pos));
    const fieldNum = tag >>> 3;
    const wire = tag & 7;
    if (fieldNum === 0) throw new Error('Invalid protobuf field number 0 in MigrationPayload.');
    if (fieldNum === 1 && wire === 2) {
      const len = Number(readVarint(bytes, pos));
      if (pos.i + len > bytes.length) throw new Error('Truncated OtpParameters entry.');
      accounts.push(decodeOtpParameters(bytes.subarray(pos.i, pos.i + len)));
      pos.i += len;
    } else if (fieldNum === 2 && wire === 0) {
      version = Number(BigInt.asIntN(32, readVarint(bytes, pos)));
    } else if (fieldNum === 3 && wire === 0) {
      batchSize = Math.max(1, Number(BigInt.asIntN(32, readVarint(bytes, pos))));
    } else if (fieldNum === 4 && wire === 0) {
      batchIndex = Math.max(0, Number(BigInt.asIntN(32, readVarint(bytes, pos))));
    } else if (fieldNum === 5 && wire === 0) {
      batchId = Number(BigInt.asIntN(32, readVarint(bytes, pos)));
    } else {
      skipField(bytes, pos, wire);
    }
  }

  if (!accounts.length) throw new Error('No authenticator accounts were found inside this migration payload.');
  return { accounts, version, batchSize, batchIndex, batchId };
}

/** Parse a full `otpauth-migration://offline?data=…` URI (or raw Base64 data param). */
export function decodeMigrationUri(raw: string): MigrationBatch {
  const t = raw.trim();
  if (!t) throw new Error('Paste an otpauth-migration:// URI or scan a transfer QR code.');
  let dataParam: string | null = null;
  if (/^otpauth-migration:\/\//i.test(t)) {
    const q = t.indexOf('?');
    if (q < 0) throw new Error('Missing ?data=… parameter in otpauth-migration:// URI.');
    // Extract raw `data=` manually before URLSearchParams turns '+' into ' ' or mangles percent-encoding
    const m = /(?:^|&)data=([^&]+)/i.exec(t.slice(q + 1));
    if (!m) throw new Error('Missing data parameter in otpauth-migration:// URI.');
    try { dataParam = decodeURIComponent(m[1]); } catch { dataParam = m[1]; }
  } else {
    throw new Error('Expected an otpauth-migration://offline?data=… URI from Google Authenticator’s “Transfer accounts → Export” QR code.');
  }
  const bytes = decodeBase64Flexible(dataParam);
  if (!bytes || !bytes.length) throw new Error('Could not Base64-decode the data= payload.');
  return decodeMigrationPayload(bytes);
}

/** Deduplication key for merging multi-QR exports cleanly without duplicating accounts. */
export function accountKey(a: MigratedAccount): string {
  return `${a.type}|${a.issuer.toLowerCase()}|${a.name.toLowerCase()}|${a.secret}`;
}

// ---- Protobuf Encoder (used by unit & E2E suites to generate authentic real migration URIs) ----

function writeVarint(out: number[], v: bigint): void {
  let u = BigInt.asUintN(64, v);
  do {
    let b = Number(u & 0x7fn);
    u >>= 7n;
    if (u > 0n) b |= 0x80;
    out.push(b);
  } while (u > 0n);
}

function writeBytesField(out: number[], fieldNum: number, data: Uint8Array): void {
  writeVarint(out, BigInt((fieldNum << 3) | 2));
  writeVarint(out, BigInt(data.length));
  for (let i = 0; i < data.length; i++) out.push(data[i]);
}

function writeVarintField(out: number[], fieldNum: number, v: number | bigint): void {
  writeVarint(out, BigInt((fieldNum << 3) | 0));
  writeVarint(out, BigInt(v));
}

export function encodeMigrationPayload(batch: {
  accounts: Array<{
    secretBytes: Uint8Array;
    name: string;
    issuer?: string;
    algorithm?: OtpAlgorithm;
    digits?: 6 | 8;
    type?: OtpType;
    counter?: number;
  }>;
  version?: number;
  batchSize?: number;
  batchIndex?: number;
  batchId?: number;
}): Uint8Array {
  const out: number[] = [];
  const algEnum: Record<OtpAlgorithm, number> = { SHA1: 1, SHA256: 2, SHA512: 3, MD5: 4 };
  for (const a of batch.accounts) {
    const sub: number[] = [];
    writeBytesField(sub, 1, a.secretBytes);
    if (a.name) writeBytesField(sub, 2, utf8Enc.encode(a.name));
    if (a.issuer) writeBytesField(sub, 3, utf8Enc.encode(a.issuer));
    writeVarintField(sub, 4, algEnum[a.algorithm ?? 'SHA1']);
    writeVarintField(sub, 5, a.digits === 8 ? 2 : 1);
    writeVarintField(sub, 6, a.type === 'hotp' ? 1 : 2);
    if (a.type === 'hotp' && a.counter != null) writeVarintField(sub, 7, a.counter);
    writeBytesField(out, 1, new Uint8Array(sub));
  }
  writeVarintField(out, 2, batch.version ?? 1);
  if ((batch.batchSize ?? 1) > 1 || batch.batchSize != null) writeVarintField(out, 3, batch.batchSize ?? 1);
  if (batch.batchIndex != null) writeVarintField(out, 4, batch.batchIndex);
  if (batch.batchId != null) writeVarintField(out, 5, batch.batchId);
  return new Uint8Array(out);
}

export function encodeMigrationUri(batch: Parameters<typeof encodeMigrationPayload>[0]): string {
  const raw = encodeMigrationPayload(batch);
  let bin = '';
  for (let i = 0; i < raw.length; i++) bin += String.fromCharCode(raw[i]);
  return `otpauth-migration://offline?data=${encodeURIComponent(btoa(bin))}`;
}

// age Encrypt (potentials #8) — full `age-encryption.org/v1` implementation (interoperable with `age` & `rage` CLI).
// Uses ONLY WebAssembly cryptographic primitives already hosted on the site (STANDING RULE #1):
// - libsodium.js (official libsodium 1.0.22 WASM): X25519 DH & basepoint, RFC 8439 IETF ChaCha20-Poly1305, CSPRNG, memcmp
// - hash-wasm (WASM): scrypt KDF + HMAC-SHA256 (for HKDF-SHA256 & header MAC)
// Zero DOM — verified in Node unit tests directly against official C2SP/CCTV age v1 test vectors.
import { createHMAC, createSHA256, scrypt as hwScrypt } from 'hash-wasm';
import type { StreamCrypto } from '../wasm/libsodium';

const VERSION_LINE = 'age-encryption.org/v1';
const X25519_LABEL = 'age-encryption.org/v1/X25519';
const SCRYPT_LABEL = 'age-encryption.org/v1/scrypt';
const ARMOR_BEGIN = '-----BEGIN AGE ENCRYPTED FILE-----';
const ARMOR_END = '-----END AGE ENCRYPTED FILE-----';
const CHUNK_SIZE = 65536;
const TAG_SIZE = 16;
const ZERO_NONCE = new Uint8Array(12);
const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder('utf-8', { fatal: true });

// ---- BIP-173 Bech32 (constant = 1; exact format for `age1…` and `AGE-SECRET-KEY-1…`) ----

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const b = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((b >>> i) & 1) chk ^= BECH32_GEN[i];
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >>> 5);
  out.push(0);
  for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
  return out;
}

function convertBits(data: ArrayLike<number>, fromBits: number, toBits: number, pad: boolean): number[] | null {
  let acc = 0;
  let bits = 0;
  const ret: number[] = [];
  const maxv = (1 << toBits) - 1;
  for (let i = 0; i < data.length; i++) {
    const value = data[i];
    if (value < 0 || (value >>> fromBits) !== 0) return null;
    acc = (acc << fromBits) | value;
    bits += fromBits;
    while (bits >= toBits) {
      bits -= toBits;
      ret.push((acc >>> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) ret.push((acc << (toBits - bits)) & maxv);
  } else if (bits >= fromBits || ((acc << (toBits - bits)) & maxv) !== 0) {
    return null;
  }
  return ret;
}

export function bech32Encode(hrp: string, bytes: Uint8Array, upper = false): string {
  const lowerHrp = hrp.toLowerCase();
  const data = convertBits(bytes, 8, 5, true)!;
  const polymod = bech32Polymod([...bech32HrpExpand(lowerHrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const chk: number[] = [];
  for (let i = 0; i < 6; i++) chk.push((polymod >>> (5 * (5 - i))) & 31);
  let out = `${lowerHrp}1`;
  for (const d of data) out += BECH32_CHARSET[d];
  for (const c of chk) out += BECH32_CHARSET[c];
  return upper ? out.toUpperCase() : out;
}

export function bech32Decode(str: string): { hrp: string; bytes: Uint8Array } | null {
  const s = str.trim();
  if (s.length < 8 || s.length > 90) return null;
  let hasLower = false, hasUpper = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 33 || c > 126) return null;
    if (c >= 97 && c <= 122) hasLower = true;
    if (c >= 65 && c <= 90) hasUpper = true;
  }
  if (hasLower && hasUpper) return null;
  const lower = s.toLowerCase();
  const pos = lower.lastIndexOf('1');
  if (pos < 1 || pos + 7 > lower.length) return null;
  const hrp = lower.slice(0, pos);
  const data: number[] = [];
  for (let i = pos + 1; i < lower.length; i++) {
    const d = BECH32_CHARSET.indexOf(lower[i]);
    if (d < 0) return null;
    data.push(d);
  }
  if (bech32Polymod([...bech32HrpExpand(hrp), ...data]) !== 1) return null;
  const raw = convertBits(data.slice(0, -6), 5, 8, false);
  if (!raw) return null;
  return { hrp, bytes: new Uint8Array(raw) };
}

// ---- age Key Generation & Parsing ----

export interface AgeIdentity {
  identity: string;  // AGE-SECRET-KEY-1...
  recipient: string; // age1...
}

export function generateIdentity(sod: StreamCrypto): AgeIdentity {
  const secret = sod.random(32);
  const pub = sod.x25519PublicKey(secret);
  return {
    identity: bech32Encode('age-secret-key-', secret, true),
    recipient: bech32Encode('age', pub, false),
  };
}

export function parseRecipient(str: string): Uint8Array {
  const d = bech32Decode(str);
  if (!d || d.hrp !== 'age' || d.bytes.length !== 32 || str.trim() !== str.trim().toLowerCase()) {
    throw new Error(`Invalid age public recipient “${str.trim().slice(0, 24)}…” (expected lowercase age1…).`);
  }
  return d.bytes;
}

export function parseIdentity(str: string): Uint8Array {
  const d = bech32Decode(str);
  if (!d || d.hrp !== 'age-secret-key-' || d.bytes.length !== 32 || str.trim() !== str.trim().toUpperCase()) {
    throw new Error('Invalid age secret key (expected uppercase AGE-SECRET-KEY-1…).');
  }
  return d.bytes;
}

export function recipientFromIdentity(sod: StreamCrypto, identity: string): string {
  const sec = parseIdentity(identity);
  return bech32Encode('age', sod.x25519PublicKey(sec), false);
}

/** Extract all `AGE-SECRET-KEY-1…` lines from an age-keygen identity file (ignoring # comments and blank lines). */
export function extractIdentities(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t || t.startsWith('#')) continue;
    out.push(t);
  }
  return out;
}

/** Extract all `age1…` recipient lines from a text box (comma or newline separated, ignoring # comments). */
export function extractRecipients(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (!t || t.startsWith('#')) continue;
    for (const part of t.split(/[\s,]+/)) if (part) out.push(part);
  }
  return out;
}

export function formatIdentityFile(kp: AgeIdentity, createdIso = new Date().toISOString()): string {
  return `# created: ${createdIso}\n# public key: ${kp.recipient}\n${kp.identity}\n`;
}

// ---- Strict Base64 (unpadded for age header, padded for ASCII armor) ----

function toB64Raw(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/=+$/, '');
}

function fromB64StrictUnpadded(s: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*$/.test(s) || s.length % 4 === 1) throw new Error('Invalid unpadded Base64 in age header.');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  // Canonical check (reject non-zero trailing padding bits per age v1 spec)
  if (toB64Raw(out) !== s) throw new Error('Non-canonical Base64 encoding in age header.');
  return out;
}

function wrapB64Lines(b64: string, width = 64): string[] {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += width) lines.push(b64.slice(i, i + width));
  return lines;
}

export function armorEncode(raw: Uint8Array): string {
  let s = '';
  for (let i = 0; i < raw.length; i += 0x8000) s += String.fromCharCode(...raw.subarray(i, i + 0x8000));
  const b64 = btoa(s);
  return `${ARMOR_BEGIN}\n${wrapB64Lines(b64, 64).join('\n')}\n${ARMOR_END}\n`;
}

export function isArmored(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 64)).trimStart();
  return head.startsWith(ARMOR_BEGIN);
}

export function armorDecode(text: string): Uint8Array {
  const norm = text.replace(/\r\n/g, '\n').trim();
  const lines = norm.split('\n');
  if (lines[0] !== ARMOR_BEGIN || lines[lines.length - 1] !== ARMOR_END) {
    throw new Error('Invalid age ASCII armor (expected -----BEGIN AGE ENCRYPTED FILE----- … -----END AGE ENCRYPTED FILE-----).');
  }
  const body = lines.slice(1, -1);
  if (!body.length) throw new Error('Empty age ASCII armor payload.');
  for (let i = 0; i < body.length; i++) {
    if (body[i].length > 64 || (i < body.length - 1 && body[i].length !== 64)) {
      throw new Error('Invalid line length in age ASCII armor.');
    }
  }
  const joined = body.join('');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(joined) || joined.length % 4 !== 0) {
    throw new Error('Invalid Base64 inside age ASCII armor.');
  }
  const bin = atob(joined);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---- HKDF-SHA256 & HMAC-SHA256 via hash-wasm ----

async function hmacSha256(key: Uint8Array, msg: Uint8Array): Promise<Uint8Array> {
  const h = await createHMAC(createSHA256(), key);
  h.init();
  h.update(msg);
  return h.digest('binary');
}

/** RFC 5869 HKDF-SHA256 (32-byte output). */
async function hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: string): Promise<Uint8Array> {
  const prk = await hmacSha256(salt.length ? salt : new Uint8Array(32), ikm);
  const infoBytes = utf8Enc.encode(info);
  const t1In = new Uint8Array(infoBytes.length + 1);
  t1In.set(infoBytes, 0);
  t1In[infoBytes.length] = 1;
  return hmacSha256(prk, t1In);
}

async function scryptWrapKey(passphrase: string, salt16: Uint8Array, workFactor: number): Promise<Uint8Array> {
  const label = utf8Enc.encode(SCRYPT_LABEL);
  const fullSalt = new Uint8Array(label.length + salt16.length);
  fullSalt.set(label, 0);
  fullSalt.set(salt16, label.length);
  return hwScrypt({
    password: utf8Enc.encode(passphrase),
    salt: fullSalt,
    costFactor: Math.pow(2, workFactor),
    blockSize: 8,
    parallelism: 1,
    hashLength: 32,
    outputType: 'binary',
  });
}

// ---- STREAM Payload Encrypt / Decrypt (64 KiB chunks, RFC 8439 IETF ChaCha20-Poly1305) ----

function makeStreamNonce(counter: number, isFinal: boolean): Uint8Array {
  const nonce = new Uint8Array(12);
  let c = BigInt(counter);
  for (let i = 10; i >= 0; i--) {
    nonce[i] = Number(c & 0xffn);
    c >>= 8n;
  }
  nonce[11] = isFinal ? 1 : 0;
  return nonce;
}

async function encryptStream(sod: StreamCrypto, fileKey: Uint8Array, plaintext: Uint8Array): Promise<Uint8Array> {
  const streamNonce = sod.random(16);
  const payloadKey = await hkdfSha256(fileKey, streamNonce, 'payload');
  const numChunks = plaintext.length === 0 ? 1 : Math.ceil(plaintext.length / CHUNK_SIZE);
  const out = new Uint8Array(16 + plaintext.length + numChunks * TAG_SIZE);
  out.set(streamNonce, 0);
  let outPos = 16;

  if (plaintext.length === 0) {
    const ct = sod.chacha20Poly1305Encrypt(payloadKey, makeStreamNonce(0, true), new Uint8Array(0));
    out.set(ct, outPos);
    return out;
  }

  let chunkIdx = 0;
  for (let off = 0; off < plaintext.length; off += CHUNK_SIZE) {
    const end = Math.min(plaintext.length, off + CHUNK_SIZE);
    const isFinal = end === plaintext.length;
    const ct = sod.chacha20Poly1305Encrypt(payloadKey, makeStreamNonce(chunkIdx, isFinal), plaintext.subarray(off, end));
    out.set(ct, outPos);
    outPos += ct.length;
    chunkIdx++;
  }
  return out;
}

async function decryptStream(sod: StreamCrypto, fileKey: Uint8Array, payload: Uint8Array): Promise<Uint8Array> {
  if (payload.length < 16 + TAG_SIZE) throw new Error('age payload is truncated.');
  const streamNonce = payload.subarray(0, 16);
  const payloadKey = await hkdfSha256(fileKey, streamNonce, 'payload');
  const ctChunkSize = CHUNK_SIZE + TAG_SIZE;
  const parts: Uint8Array[] = [];
  let totalLen = 0;
  let off = 16;
  let chunkIdx = 0;

  while (off < payload.length) {
    const remaining = payload.length - off;
    const isLast = remaining <= ctChunkSize;
    const slice = payload.subarray(off, isLast ? payload.length : off + ctChunkSize);
    if (slice.length < TAG_SIZE) throw new Error('Truncated ciphertext chunk in age payload.');

    // Try non-final if not definitely last; if last, it MUST authenticate with final flag = 1
    const pt = sod.chacha20Poly1305Decrypt(payloadKey, makeStreamNonce(chunkIdx, isLast), slice);
    if (!pt) {
      // Edge case: payload ends right on a 64 KiB boundary — could be final chunk of size 64 KiB (handled since remaining <= ctChunkSize => isLast=true)
      throw new Error('age payload authentication failed — file is damaged or truncated.');
    }
    if (isLast && chunkIdx > 0 && pt.length === 0) {
      throw new Error('Invalid age stream: trailing empty final chunk.');
    }
    parts.push(pt);
    totalLen += pt.length;
    off += slice.length;
    chunkIdx++;
  }

  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) { out.set(p, pos); pos += p.length; }
  return out;
}

// ---- Header Building & Parsing ----

interface Stanza {
  type: string;
  args: string[];
  body: Uint8Array;
}

function serializeStanza(st: Stanza): string {
  const b64 = toB64Raw(st.body);
  const lines = wrapB64Lines(b64, 64);
  if (b64.length % 64 === 0) lines.push(''); // age spec: final body line must be < 64 chars
  return `-> ${[st.type, ...st.args].join(' ')}\n${lines.join('\n')}\n`;
}

async function buildAgeFile(sod: StreamCrypto, fileKey: Uint8Array, stanzas: Stanza[], plaintext: Uint8Array, armor: boolean): Promise<Uint8Array> {
  const headerNoMac = `${VERSION_LINE}\n${stanzas.map(serializeStanza).join('')}---`;
  const hmacKey = await hkdfSha256(fileKey, new Uint8Array(0), 'header');
  const mac = await hmacSha256(hmacKey, utf8Enc.encode(headerNoMac));
  const headerBytes = utf8Enc.encode(`${headerNoMac} ${toB64Raw(mac)}\n`);
  const payloadBytes = await encryptStream(sod, fileKey, plaintext);
  const raw = new Uint8Array(headerBytes.length + payloadBytes.length);
  raw.set(headerBytes, 0);
  raw.set(payloadBytes, headerBytes.length);
  return armor ? utf8Enc.encode(armorEncode(raw)) : raw;
}

function parseHeader(raw: Uint8Array): { stanzas: Stanza[]; headerNoMac: Uint8Array; mac: Uint8Array; payloadOffset: number } {
  // Scan line by line using LF (0x0a) until the `--- <mac>\n` line
  let pos = 0;
  const readLine = (): { line: string; start: number } => {
    const start = pos;
    let lf = -1;
    for (let i = pos; i < raw.length; i++) {
      if (raw[i] === 0x0a) { lf = i; break; }
    }
    if (lf < 0) throw new Error('Incomplete age header (missing newline).');
    const slice = raw.subarray(start, lf);
    // Reject CR inside binary age headers
    for (let i = 0; i < slice.length; i++) {
      if (slice[i] < 0x20 || slice[i] > 0x7e) throw new Error('Invalid non-ASCII byte in age header.');
    }
    pos = lf + 1;
    return { line: new TextDecoder('ascii').decode(slice), start };
  };

  const vLine = readLine();
  if (vLine.line !== VERSION_LINE) throw new Error(`Not an age v1 file (expected “${VERSION_LINE}”).`);

  const stanzas: Stanza[] = [];
  while (true) {
    const { line, start } = readLine();
    if (line.startsWith('--- ')) {
      const macB64 = line.slice(4);
      const mac = fromB64StrictUnpadded(macB64);
      if (mac.length !== 32) throw new Error('Invalid age header MAC length.');
      if (!stanzas.length) throw new Error('age header has no recipient stanzas.');
      const headerNoMac = raw.subarray(0, start + 3); // up to and including "---"
      return { stanzas, headerNoMac, mac, payloadOffset: pos };
    }
    if (!line.startsWith('-> ')) throw new Error('Malformed age stanza line (expected “-> ” or “--- ”).');
    const args = line.slice(3).split(' ');
    if (!args.length || args.some((a) => !a.length)) throw new Error('Malformed age stanza arguments.');
    const bodyLines: string[] = [];
    while (true) {
      const bl = readLine().line;
      if (bl.length > 64) throw new Error('age stanza body line exceeds 64 characters.');
      bodyLines.push(bl);
      if (bl.length < 64) break;
    }
    const body = fromB64StrictUnpadded(bodyLines.join(''));
    stanzas.push({ type: args[0], args: args.slice(1), body });
  }
}

// ---- Public Encrypt / Decrypt API ----

/** Encrypt bytes to one or more `age1…` X25519 recipients. */
export async function encryptWithRecipients(
  sod: StreamCrypto,
  plaintext: Uint8Array,
  recipients: string[],
  opts: { armor?: boolean } = {},
): Promise<Uint8Array> {
  if (!recipients.length) throw new Error('Enter at least one age1… recipient public key.');
  const pubKeys = recipients.map(parseRecipient);
  const fileKey = sod.random(16);
  const stanzas: Stanza[] = [];

  for (const recipientPub of pubKeys) {
    const ephSecret = sod.random(32);
    const ephPub = sod.x25519PublicKey(ephSecret);
    const shared = sod.x25519Shared(ephSecret, recipientPub);
    const salt = new Uint8Array(64);
    salt.set(ephPub, 0);
    salt.set(recipientPub, 32);
    const wrapKey = await hkdfSha256(shared, salt, X25519_LABEL);
    const wrapped = sod.chacha20Poly1305Encrypt(wrapKey, ZERO_NONCE, fileKey);
    stanzas.push({ type: 'X25519', args: [toB64Raw(ephPub)], body: wrapped });
  }

  return buildAgeFile(sod, fileKey, stanzas, plaintext, !!opts.armor);
}

/** Encrypt bytes with a passphrase using age v1's scrypt recipient stanza (default workFactor=18 matches `age -p`). */
export async function encryptWithPassphrase(
  sod: StreamCrypto,
  plaintext: Uint8Array,
  passphrase: string,
  opts: { armor?: boolean; workFactor?: number } = {},
): Promise<Uint8Array> {
  if (!passphrase) throw new Error('Enter a passphrase to encrypt.');
  const wf = opts.workFactor ?? 18;
  if (!Number.isInteger(wf) || wf < 10 || wf > 20) throw new Error('scrypt work factor must be 10..20.');
  const fileKey = sod.random(16);
  const salt16 = sod.random(16);
  const wrapKey = await scryptWrapKey(passphrase, salt16, wf);
  const wrapped = sod.chacha20Poly1305Encrypt(wrapKey, ZERO_NONCE, fileKey);
  const stanza: Stanza = { type: 'scrypt', args: [toB64Raw(salt16), String(wf)], body: wrapped };
  return buildAgeFile(sod, fileKey, [stanza], plaintext, !!opts.armor);
}

/** Inspect an age file header (binary or ASCII-armored) without decrypting, to tell the UI whether it needs a passphrase or X25519 key. */
export function inspectAge(input: Uint8Array): { armored: boolean; mode: 'scrypt' | 'x25519' | 'other'; stanzaCount: number; workFactor?: number } {
  const armored = isArmored(input);
  const raw = armored ? armorDecode(utf8Dec.decode(input)) : input;
  const { stanzas } = parseHeader(raw);
  if (stanzas.length === 1 && stanzas[0].type === 'scrypt') {
    const wf = Number(stanzas[0].args[1]);
    return { armored, mode: 'scrypt', stanzaCount: 1, workFactor: Number.isInteger(wf) ? wf : undefined };
  }
  if (stanzas.some((s) => s.type === 'X25519')) {
    return { armored, mode: 'x25519', stanzaCount: stanzas.length };
  }
  return { armored, mode: 'other', stanzaCount: stanzas.length };
}

/** Decrypt an age v1 file (binary or ASCII-armored) using one or more `AGE-SECRET-KEY-1…` identities and/or a passphrase. */
export async function decryptAge(
  sod: StreamCrypto,
  input: Uint8Array,
  creds: { identities?: string[]; passphrase?: string },
): Promise<Uint8Array> {
  const raw = isArmored(input) ? armorDecode(utf8Dec.decode(input)) : input;
  const { stanzas, headerNoMac, mac, payloadOffset } = parseHeader(raw);

  // Enforce age v1 rule: a scrypt stanza must be the ONLY stanza in the header
  const hasScrypt = stanzas.some((s) => s.type === 'scrypt');
  if (hasScrypt && stanzas.length > 1) {
    throw new Error('Invalid age header: scrypt passphrase stanza cannot be combined with other recipients.');
  }

  let fileKey: Uint8Array | null = null;

  if (hasScrypt) {
    const st = stanzas[0];
    if (st.args.length !== 2 || st.body.length !== 32) throw new Error('Malformed scrypt stanza.');
    const salt16 = fromB64StrictUnpadded(st.args[0]);
    if (salt16.length !== 16) throw new Error('Invalid scrypt salt length.');
    if (!/^[1-9]\d*$/.test(st.args[1])) throw new Error('Invalid scrypt work factor.');
    const wf = Number(st.args[1]);
    if (wf < 1 || wf > 22) throw new Error(`scrypt work factor ${wf} is outside the safe browser range (1–22).`);
    if (!creds.passphrase) throw new Error('This file is passphrase-encrypted (scrypt) — enter the passphrase to decrypt.');
    const wrapKey = await scryptWrapKey(creds.passphrase, salt16, wf);
    const fk = sod.chacha20Poly1305Decrypt(wrapKey, ZERO_NONCE, st.body);
    if (!fk || fk.length !== 16) throw new Error('Wrong passphrase (or damaged age file).');
    fileKey = fk;
  } else {
    const idList = creds.identities ?? [];
    if (!idList.length) throw new Error('This file is encrypted to X25519 key(s) — paste your AGE-SECRET-KEY-1… identity to decrypt.');
    const parsedIds = idList.map((id) => {
      const sec = parseIdentity(id);
      return { sec, pub: sod.x25519PublicKey(sec) };
    });
    for (const st of stanzas) {
      if (st.type !== 'X25519') continue;
      if (st.args.length !== 1 || st.body.length !== 32) throw new Error('Malformed X25519 stanza.');
      const ephPub = fromB64StrictUnpadded(st.args[0]);
      if (ephPub.length !== 32) throw new Error('Invalid X25519 share length.');
      for (const id of parsedIds) {
        let shared: Uint8Array;
        try { shared = sod.x25519Shared(id.sec, ephPub); } catch { continue; }
        const salt = new Uint8Array(64);
        salt.set(ephPub, 0);
        salt.set(id.pub, 32);
        const wrapKey = await hkdfSha256(shared, salt, X25519_LABEL);
        const fk = sod.chacha20Poly1305Decrypt(wrapKey, ZERO_NONCE, st.body);
        if (fk && fk.length === 16) { fileKey = fk; break; }
      }
      if (fileKey) break;
    }
    if (!fileKey) throw new Error('No matching AGE-SECRET-KEY-1… identity could unlock this file.');
  }

  // Mandatory constant-time header MAC verification BEFORE decrypting payload
  const hmacKey = await hkdfSha256(fileKey, new Uint8Array(0), 'header');
  const expectedMac = await hmacSha256(hmacKey, headerNoMac);
  if (!sod.memcmp(expectedMac, mac)) {
    throw new Error('age header MAC verification failed — the file header has been tampered with or corrupted.');
  }

  return decryptStream(sod, fileKey, raw.subarray(payloadOffset));
}

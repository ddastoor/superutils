// KeePass Vault Viewer core (potentials #68 — Security, PC + mobile).
// Read-only KDBX 3.1 & KDBX 4.0/4.1 vault decryptor and XML parser:
//  - KDFs: Argon2d (KDBX 4), Argon2id (KDBX 4.1) via hash-wasm (WASM); AES-KDF via kdbx.wasm (WASM)
//  - Outer ciphers: AES-256-CBC (WebCrypto), ChaCha20 IETF (libsodium.js WASM), Twofish-256-CBC (kdbx.wasm)
//  - Inner protected-field stream: Salsa20/20 (kdbx.wasm) & ChaCha20 IETF (libsodium.js WASM)
//  - Authentication: KDBX 4 header SHA-256 + HMAC-SHA256 + per-block HMAC-SHA256; KDBX 3.1 streamStartBytes + hashed blocks
//  - Compression: GZip via fflate
//  - Key files: XML v2.0 (with SHA-256 prefix check), XML v1.0, raw 32-byte binary, 64-char hex, arbitrary file SHA-256
//  - TOTP extraction: KeePassXC/DX `otp` (otpauth://), KeePass 2.47+ `TimeOtp-Secret-Base32`, KeeTrayTOTP `TOTP Seed`.
import { gunzipSync } from 'fflate';
import { argon2d, argon2id, createHMAC, createSHA256, createSHA512 } from 'hash-wasm';
import type { StreamCrypto } from '../wasm/libsodium';
import type { KdbxCrypto } from '../wasm/kdbx';

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder('utf-8', { fatal: false });

const SIG1 = 0x9aa2d903;
const SIG2_KDB = 0xb54bfb65;
const SIG2_KDBX = 0xb54bfb67;

export const CIPHER_AES256 = '31c1f2e6bf714350be5805216afc5aff';
export const CIPHER_CHACHA20 = 'd6038a2b8b6f4cb5a524339a31dbb59a';
export const CIPHER_TWOFISH = 'ad68f29f576f4bb9a36ad47af965346c';

export const KDF_ARGON2D = 'ef636ddf8c29444b91f7a9a403e30a0c';
export const KDF_ARGON2ID = '9e298b1956db4773b23dfc3ec6f0a1e6';
export const KDF_AES = 'c9d9f39a628a4460bf740d08c18a4fea';
export const KDF_AES_LEGACY = '7c02bb8279a74ac0927d114a00648238';

const SALSA20_IV = new Uint8Array([0xe8, 0x30, 0x09, 0x4b, 0x97, 0x20, 0x5d, 0x2a]);
const KDBX4_EPOCH_OFFSET_SEC = 62135596800n; // seconds from 0001-01-01T00:00:00Z to 1970-01-01T00:00:00Z

export interface KdbxEngines {
  sod: StreamCrypto;
  kdbx: KdbxCrypto;
}

export interface KdbxHeaderInfo {
  major: number;
  minor: number;
  cipherHex: string;
  cipherName: string;
  kdfName: string;
  compressed: boolean;
  headerEnd: number;
  masterSeed: Uint8Array;
  encryptionIV: Uint8Array;
  // v3 fields
  transformSeed?: Uint8Array;
  transformRounds?: bigint;
  streamStartBytes?: Uint8Array;
  innerStreamId?: number;
  innerStreamKey?: Uint8Array;
  // v4 KDF parameters
  kdfUuid?: string;
  kdfParams?: Record<string, unknown>;
}

export interface KdbxTotpSpec {
  secret: string; // Base32
  algorithm: 'sha1' | 'sha256' | 'sha512';
  digits: number;
  period: number;
}

export interface KdbxAttachment {
  name: string;
  ref: string;
  size: number;
  bytes: Uint8Array;
}

export interface KdbxCustomField {
  key: string;
  value: string;
  protected: boolean;
}

export interface KdbxEntry {
  uuid: string;
  groupId: string;
  groupPath: string;
  inRecycleBin: boolean;
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  tags: string[];
  customFields: KdbxCustomField[];
  attachments: KdbxAttachment[];
  totp?: KdbxTotpSpec;
  created?: string;
  modified?: string;
  expires?: boolean;
  expiryTime?: string;
  historyCount: number;
}

export interface KdbxGroup {
  uuid: string;
  name: string;
  path: string;
  depth: number;
  isRecycleBin: boolean;
  entryCount: number;
}

export interface KdbxVault {
  databaseName: string;
  databaseDescription: string;
  formatVersion: string;
  cipherName: string;
  kdfName: string;
  groups: KdbxGroup[];
  entries: KdbxEntry[];
}

// ============================================================================
// Low-level binary & crypto helpers
// ============================================================================

export function toHex(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, '0');
  return s;
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) throw new Error('Invalid hex string.');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function fromBase64(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function u64leBytes(v: bigint): Uint8Array {
  const out = new Uint8Array(8);
  const dv = new DataView(out.buffer);
  dv.setBigUint64(0, BigInt.asUintN(64, v), true);
  return out;
}

function u32leBytes(v: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, v >>> 0, true);
  return out;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  const h = await createSHA256();
  h.init();
  h.update(data);
  return h.digest('binary');
}

async function sha512(data: Uint8Array): Promise<Uint8Array> {
  const h = await createSHA512();
  h.init();
  h.update(data);
  return h.digest('binary');
}

async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const h = await createHMAC(createSHA256(), key);
  h.init();
  h.update(data);
  return h.digest('binary');
}

function unpadPkcs7(data: Uint8Array): Uint8Array {
  if (!data.length || (data.length & 15) !== 0) throw new Error('Invalid padded ciphertext length.');
  const pad = data[data.length - 1];
  if (pad < 1 || pad > 16) throw new Error('Invalid PKCS#7 padding (wrong key or corrupted data).');
  for (let i = data.length - pad; i < data.length; i++) {
    if (data[i] !== pad) throw new Error('Invalid PKCS#7 padding (wrong key or corrupted data).');
  }
  return data.subarray(0, data.length - pad);
}

async function decryptOuterPayload(
  cipherHex: string,
  key32: Uint8Array,
  iv: Uint8Array,
  ciphertext: Uint8Array,
  engines: KdbxEngines,
): Promise<Uint8Array> {
  if (cipherHex === CIPHER_AES256) {
    if (iv.length !== 16) throw new Error('AES-256-CBC requires a 16-byte IV.');
    const ck = await crypto.subtle.importKey('raw', key32 as BufferSource, { name: 'AES-CBC' }, false, ['decrypt']);
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, ck, ciphertext as BufferSource);
      return new Uint8Array(pt);
    } catch {
      throw new Error('Wrong master password or key file.');
    }
  }
  if (cipherHex === CIPHER_CHACHA20) {
    if (iv.length !== 12) throw new Error('ChaCha20 requires a 12-byte nonce.');
    return engines.sod.chacha20IetfXor(key32, iv, ciphertext, 0);
  }
  if (cipherHex === CIPHER_TWOFISH) {
    if (iv.length !== 16) throw new Error('Twofish-256-CBC requires a 16-byte IV.');
    const raw = engines.kdbx.twofishCbcDecrypt(key32, iv, ciphertext);
    return unpadPkcs7(raw);
  }
  throw new Error(`Unsupported KDBX cipher UUID: ${cipherHex}`);
}

// ============================================================================
// Key File Parsing (XML v2.0, XML v1.0, 32B raw, 64-char hex, arbitrary file)
// ============================================================================

export async function parseKeyFile(bytes: Uint8Array): Promise<Uint8Array> {
  if (!bytes.length) throw new Error('Key file is empty (0 bytes).');

  // Check XML KeyFile (v1.0 or v2.0)
  const text = utf8Dec.decode(bytes).trim();
  if (text.startsWith('<?xml') || text.startsWith('<KeyFile')) {
    const verMatch = /<Version>\s*([^<\s]+)\s*<\/Version>/i.exec(text);
    const dataMatch = /<Data(?:\s+[^>]*?Hash="([0-9a-fA-F]{8})")?[^>]*>([\s\S]*?)<\/Data>/i.exec(text);
    if (dataMatch) {
      const ver = verMatch ? verMatch[1] : '1.00';
      const hashAttr = dataMatch[1];
      const payload = dataMatch[2].replace(/\s+/g, '');
      if (ver.startsWith('2')) {
        const keyBytes = fromHex(payload);
        if (keyBytes.length !== 32) throw new Error(`XML v2.0 key file must decode to 32 bytes (got ${keyBytes.length}).`);
        if (hashAttr) {
          const check = toHex((await sha256(keyBytes)).subarray(0, 4));
          if (check.toLowerCase() !== hashAttr.toLowerCase()) {
            throw new Error('XML v2.0 key file hash check failed — key file may be corrupted.');
          }
        }
        return keyBytes;
      }
      const keyBytes = fromBase64(payload);
      if (keyBytes.length === 32) return keyBytes;
    }
  }

  // Raw 32-byte binary key file
  if (bytes.length === 32) return new Uint8Array(bytes);

  // Raw 64-byte ASCII hex key file
  if (bytes.length === 64 && /^[0-9a-fA-F]{64}$/.test(text)) {
    return fromHex(text);
  }

  // Arbitrary file fallback per KeePass spec: SHA-256 of entire file
  return sha256(bytes);
}

/** Build the 32-byte KDBX Composite Key from optional password and optional key file bytes. */
export async function deriveCompositeKey(password?: string, keyFileBytes?: Uint8Array | null): Promise<Uint8Array> {
  const hasPw = password !== undefined && (password.length > 0 || !keyFileBytes);
  const parts: Uint8Array[] = [];
  if (hasPw) parts.push(await sha256(utf8Enc.encode(password || '')));
  if (keyFileBytes && keyFileBytes.length > 0) parts.push(await parseKeyFile(keyFileBytes));
  if (!parts.length) throw new Error('Provide a master password, a key file, or both.');
  return sha256(concatBytes(...parts));
}

// ============================================================================
// VariantDictionary & Outer Header Parsing
// ============================================================================

function parseVariantDict(buf: Uint8Array): Record<string, unknown> {
  if (buf.length < 2) throw new Error('Truncated KDF VariantDictionary.');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const ver = dv.getUint16(0, true);
  if ((ver >>> 8) !== 1) throw new Error(`Unsupported VariantDictionary version 0x${ver.toString(16)}.`);
  const out: Record<string, unknown> = {};
  let off = 2;
  while (off < buf.length) {
    const type = buf[off++];
    if (type === 0) break;
    if (off + 4 > buf.length) throw new Error('Truncated VariantDictionary key length.');
    const kLen = dv.getUint32(off, true); off += 4;
    if (off + kLen + 4 > buf.length) throw new Error('Truncated VariantDictionary entry.');
    const name = utf8Dec.decode(buf.subarray(off, off + kLen)); off += kLen;
    const vLen = dv.getUint32(off, true); off += 4;
    if (off + vLen > buf.length) throw new Error('Truncated VariantDictionary value.');
    const valSlice = buf.subarray(off, off + vLen);
    const vdv = new DataView(valSlice.buffer, valSlice.byteOffset, valSlice.byteLength);
    off += vLen;
    if (type === 0x04 && vLen === 4) out[name] = vdv.getUint32(0, true);
    else if (type === 0x05 && vLen === 8) out[name] = vdv.getBigUint64(0, true);
    else if (type === 0x08 && vLen === 1) out[name] = valSlice[0] !== 0;
    else if (type === 0x0c && vLen === 4) out[name] = vdv.getInt32(0, true);
    else if (type === 0x0d && vLen === 8) out[name] = vdv.getBigInt64(0, true);
    else if (type === 0x18) out[name] = utf8Dec.decode(valSlice);
    else if (type === 0x42) out[name] = new Uint8Array(valSlice);
    else out[name] = new Uint8Array(valSlice);
  }
  return out;
}

const CIPHER_NAMES: Record<string, string> = {
  [CIPHER_AES256]: 'AES-256-CBC',
  [CIPHER_CHACHA20]: 'ChaCha20',
  [CIPHER_TWOFISH]: 'Twofish-256-CBC',
};

/** Quickly inspect a `.kdbx` file header without decrypting (validates format, version, cipher, KDF). */
export function inspectKdbxHeader(bytes: Uint8Array): KdbxHeaderInfo {
  if (bytes.length < 12) throw new Error('File is too small to be a KeePass (.kdbx) database.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sig1 = dv.getUint32(0, true);
  const sig2 = dv.getUint32(4, true);
  if (sig1 !== SIG1) throw new Error('Not a KeePass database (invalid file signature).');
  if (sig2 === SIG2_KDB) {
    throw new Error('This is a legacy KeePass 1.x (.kdb) file. Convert it to .kdbx in KeePass or KeePassXC to view it here.');
  }
  if (sig2 !== SIG2_KDBX) throw new Error('Not a supported KeePass 2.x (.kdbx) database.');

  const minor = dv.getUint16(8, true);
  const major = dv.getUint16(10, true);
  if (major !== 3 && major !== 4) {
    throw new Error(`Unsupported KDBX version ${major}.${minor} (supported: 3.1, 4.0, 4.1).`);
  }

  let off = 12;
  let cipherHex = '';
  let compressed = false;
  let masterSeed = new Uint8Array(0);
  let encryptionIV = new Uint8Array(0);
  let transformSeed: Uint8Array | undefined;
  let transformRounds: bigint | undefined;
  let streamStartBytes: Uint8Array | undefined;
  let innerStreamId: number | undefined;
  let innerStreamKey: Uint8Array | undefined;
  let kdfParams: Record<string, unknown> | undefined;

  while (off < bytes.length) {
    const id = bytes[off++];
    const lenSize = major >= 4 ? 4 : 2;
    if (off + lenSize > bytes.length) throw new Error('Truncated KDBX header field.');
    const len = lenSize === 4 ? dv.getUint32(off, true) : dv.getUint16(off, true);
    off += lenSize;
    if (off + len > bytes.length) throw new Error('Truncated KDBX header payload.');
    const val = bytes.subarray(off, off + len);
    off += len;

    if (id === 0) break;
    else if (id === 2) cipherHex = toHex(val);
    else if (id === 3 && len === 4) compressed = new DataView(val.buffer, val.byteOffset, 4).getUint32(0, true) === 1;
    else if (id === 4) masterSeed = new Uint8Array(val);
    else if (id === 5) transformSeed = new Uint8Array(val);
    else if (id === 6 && len === 8) transformRounds = new DataView(val.buffer, val.byteOffset, 8).getBigUint64(0, true);
    else if (id === 7) encryptionIV = new Uint8Array(val);
    else if (id === 8) innerStreamKey = new Uint8Array(val);
    else if (id === 9) streamStartBytes = new Uint8Array(val);
    else if (id === 10 && len === 4) innerStreamId = new DataView(val.buffer, val.byteOffset, 4).getUint32(0, true);
    else if (id === 11) kdfParams = parseVariantDict(val);
  }

  if (!cipherHex || !masterSeed.length) throw new Error('KDBX header is missing cipher ID or master seed.');

  let kdfUuid: string | undefined;
  let kdfName = 'AES-KDF';
  if (major >= 4) {
    const rawUuid = kdfParams?.['$UUID'];
    if (!(rawUuid instanceof Uint8Array) || rawUuid.length !== 16) throw new Error('KDBX 4 header is missing KDF $UUID.');
    kdfUuid = toHex(rawUuid);
    if (kdfUuid === KDF_ARGON2D) kdfName = 'Argon2d';
    else if (kdfUuid === KDF_ARGON2ID) kdfName = 'Argon2id';
    else if (kdfUuid === KDF_AES || kdfUuid === KDF_AES_LEGACY) kdfName = 'AES-KDF';
    else kdfName = `Unknown KDF (${kdfUuid})`;
  }

  return {
    major,
    minor,
    cipherHex,
    cipherName: CIPHER_NAMES[cipherHex] || `Unknown (${cipherHex})`,
    kdfName,
    compressed,
    headerEnd: off,
    masterSeed,
    encryptionIV,
    transformSeed,
    transformRounds,
    streamStartBytes,
    innerStreamId,
    innerStreamKey,
    kdfUuid,
    kdfParams,
  };
}

// ============================================================================
// Inner Stream Cipher (Salsa20/20 for KDBX 3.1, ChaCha20 IETF for KDBX 4)
// ============================================================================

interface ProtectedStream {
  decrypt(ciphertext: Uint8Array): Uint8Array;
}

async function createProtectedStream(
  streamId: number,
  streamKey: Uint8Array,
  engines: KdbxEngines,
): Promise<ProtectedStream> {
  if (streamId === 0) {
    return { decrypt: (c) => new Uint8Array(c) };
  }
  if (streamId === 2) {
    // KDBX 3.1 Salsa20/20: key = SHA-256(streamKey), iv = E8 30 09 4B 97 20 5D 2A
    const key32 = await sha256(streamKey);
    let blockCtr = 0n;
    let buf: Uint8Array = new Uint8Array(0);
    let pos = 0;
    const zeros = new Uint8Array(64);
    return {
      decrypt(ct: Uint8Array): Uint8Array {
        const out = new Uint8Array(ct.length);
        for (let i = 0; i < ct.length; i++) {
          if (pos >= buf.length) {
            buf = engines.kdbx.salsa20Xor(key32, SALSA20_IV, zeros, blockCtr++);
            pos = 0;
          }
          out[i] = ct[i] ^ buf[pos++];
        }
        return out;
      },
    };
  }
  if (streamId === 3) {
    // KDBX 4 ChaCha20 IETF: h = SHA-512(streamKey), key = h[0..32], nonce = h[32..44], counter starts at 0
    const h = await sha512(streamKey);
    const key32 = h.subarray(0, 32);
    const nonce12 = h.subarray(32, 44);
    let blockCtr = 0;
    let buf: Uint8Array = new Uint8Array(0);
    let pos = 0;
    const zeros = new Uint8Array(64);
    return {
      decrypt(ct: Uint8Array): Uint8Array {
        const out = new Uint8Array(ct.length);
        for (let i = 0; i < ct.length; i++) {
          if (pos >= buf.length) {
            buf = engines.sod.chacha20IetfXor(key32, nonce12, zeros, blockCtr++);
            pos = 0;
          }
          out[i] = ct[i] ^ buf[pos++];
        }
        return out;
      },
    };
  }
  throw new Error(`Unsupported inner random stream cipher ID: ${streamId}`);
}

// ============================================================================
// Pure-TS Lightweight XML Tree Parser (Node + Browser identical)
// ============================================================================

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  text: string;
  children: XmlNode[];
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

function parseXml(xml: string): XmlNode {
  const root: XmlNode = { tag: '#root', attrs: {}, text: '', children: [] };
  const stack: XmlNode[] = [root];
  let i = 0;
  const n = xml.length;

  while (i < n) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) {
      stack[stack.length - 1].text += decodeXmlEntities(xml.slice(i));
      break;
    }
    if (lt > i) {
      stack[stack.length - 1].text += decodeXmlEntities(xml.slice(i, lt));
    }
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end < 0 ? n : end + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end < 0) { stack[stack.length - 1].text += xml.slice(lt + 9); break; }
      stack[stack.length - 1].text += xml.slice(lt + 9, end);
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      i = end < 0 ? n : end + 1;
      continue;
    }
    if (xml.startsWith('</', lt)) {
      const gt = xml.indexOf('>', lt + 2);
      if (gt < 0) break;
      if (stack.length > 1) stack.pop();
      i = gt + 1;
      continue;
    }

    // Opening or self-closing tag
    let p = lt + 1;
    while (p < n && !/[\s/>]/.test(xml[p])) p++;
    const tag = xml.slice(lt + 1, p);
    const attrs: Record<string, string> = {};
    let selfClosing = false;

    while (p < n) {
      while (p < n && /\s/.test(xml[p])) p++;
      if (xml[p] === '>') { p++; break; }
      if (xml[p] === '/' && xml[p + 1] === '>') { selfClosing = true; p += 2; break; }
      const aStart = p;
      while (p < n && !/[\s=/>]/.test(xml[p])) p++;
      const aName = xml.slice(aStart, p);
      while (p < n && /\s/.test(xml[p])) p++;
      let aVal = '';
      if (xml[p] === '=') {
        p++;
        while (p < n && /\s/.test(xml[p])) p++;
        const q = xml[p];
        if (q === '"' || q === "'") {
          p++;
          const vEnd = xml.indexOf(q, p);
          if (vEnd < 0) { aVal = xml.slice(p); p = n; }
          else { aVal = decodeXmlEntities(xml.slice(p, vEnd)); p = vEnd + 1; }
        } else {
          const vStart = p;
          while (p < n && !/[\s/>]/.test(xml[p])) p++;
          aVal = decodeXmlEntities(xml.slice(vStart, p));
        }
      }
      if (aName) attrs[aName] = aVal;
    }

    const node: XmlNode = { tag, attrs, text: '', children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
    i = p;
  }

  return root.children[0] || root;
}

const child = (n: XmlNode | undefined, tag: string) => n?.children.find((c) => c.tag === tag);
const children = (n: XmlNode | undefined, tag: string) => (n ? n.children.filter((c) => c.tag === tag) : []);
const childText = (n: XmlNode | undefined, tag: string) => (child(n, tag)?.text ?? '').trim();

/** Decrypt every `<Value Protected="True">` in exact XML document traversal order (including History!). */
function decryptProtectedNodes(node: XmlNode, stream: ProtectedStream) {
  if (node.tag === 'Value' && /^true$/i.test(node.attrs.Protected || '')) {
    const ct = fromBase64(node.text.trim());
    node.text = ct.length ? utf8Dec.decode(stream.decrypt(ct)) : '';
  }
  for (const c of node.children) decryptProtectedNodes(c, stream);
}

/** Decode KeePass timestamps: KDBX 3 ISO-8601 string or KDBX 4 base64 little-endian int64 seconds since 0001-01-01. */
export function decodeKdbxTime(raw: string, major: number): string | undefined {
  const t = raw.trim();
  if (!t) return undefined;
  if (t.includes('-') && t.includes('T')) return t;
  if (major >= 4) {
    try {
      const b = fromBase64(t);
      if (b.length === 8) {
        const secs = new DataView(b.buffer, b.byteOffset, 8).getBigInt64(0, true);
        const unixSec = secs - KDBX4_EPOCH_OFFSET_SEC;
        const ms = Number(unixSec) * 1000;
        if (Number.isFinite(ms)) return new Date(ms).toISOString();
      }
    } catch { /* ignore malformed timestamp */ }
  }
  return t;
}

// ============================================================================
// TOTP Config Extraction (KeePassXC/DX `otp`, KeePass 2.47+ `TimeOtp-*`, KeeTrayTOTP)
// ============================================================================

export function extractTotpFromFields(fields: Map<string, string>): KdbxTotpSpec | undefined {
  // 1. KeePassXC / KeePassDX / Strongbox: `otp` = `otpauth://totp/...`
  const otpUri = fields.get('otp') || fields.get('TOTP');
  if (otpUri && /^otpauth:\/\/totp\//i.test(otpUri.trim())) {
    try {
      const u = new URL(otpUri.trim());
      const secret = (u.searchParams.get('secret') || '').replace(/[\s-]+/g, '').toUpperCase();
      if (secret) {
        const algRaw = (u.searchParams.get('algorithm') || 'sha1').toLowerCase();
        const algorithm = (algRaw === 'sha256' || algRaw === 'sha512' ? algRaw : 'sha1') as 'sha1' | 'sha256' | 'sha512';
        const digits = Math.max(4, Math.min(10, parseInt(u.searchParams.get('digits') || '6', 10) || 6));
        const period = Math.max(5, Math.min(300, parseInt(u.searchParams.get('period') || '30', 10) || 30));
        return { secret, algorithm, digits, period };
      }
    } catch { /* fall through */ }
  }

  // 2. KeePass 2.47+ built-in: `TimeOtp-Secret-Base32`
  const kpSecret = fields.get('TimeOtp-Secret-Base32');
  if (kpSecret && kpSecret.trim()) {
    const secret = kpSecret.replace(/[\s-]+/g, '').toUpperCase();
    const algStr = (fields.get('TimeOtp-Algorithm') || '').toLowerCase();
    const algorithm = (algStr.includes('512') ? 'sha512' : algStr.includes('256') ? 'sha256' : 'sha1') as 'sha1' | 'sha256' | 'sha512';
    const digits = Math.max(4, Math.min(10, parseInt(fields.get('TimeOtp-Length') || '6', 10) || 6));
    const period = Math.max(5, Math.min(300, parseInt(fields.get('TimeOtp-Period') || '30', 10) || 30));
    return { secret, algorithm, digits, period };
  }

  // 3. KeeTrayTOTP / KeePass2Android legacy: `TOTP Seed` + `TOTP Settings` ("30;6")
  const seed = fields.get('TOTP Seed');
  if (seed && seed.trim()) {
    const secret = seed.replace(/[\s-]+/g, '').toUpperCase();
    const parts = (fields.get('TOTP Settings') || '30;6').split(';');
    const period = Math.max(5, Math.min(300, parseInt(parts[0] || '30', 10) || 30));
    const digits = Math.max(4, Math.min(10, parseInt(parts[1] || '6', 10) || 6));
    return { secret, algorithm: 'sha1', digits, period };
  }

  return undefined;
}

// ============================================================================
// Main Vault Decryptor (KDBX 3.1 & KDBX 4.0/4.1)
// ============================================================================

export async function openKdbxVault(
  bytes: Uint8Array,
  opts: { password?: string; keyFile?: Uint8Array | null },
  engines: KdbxEngines,
): Promise<KdbxVault> {
  const hdr = inspectKdbxHeader(bytes);
  const headerBytes = bytes.subarray(0, hdr.headerEnd);
  const compositeKey = await deriveCompositeKey(opts.password, opts.keyFile);

  let xmlBytes: Uint8Array;
  let innerStreamId = 0;
  let innerStreamKey: Uint8Array = new Uint8Array(0);
  const binaryPool = new Map<string, Uint8Array>();

  if (hdr.major >= 4) {
    // ---- KDBX 4.0 / 4.1 ----
    const hashOff = hdr.headerEnd;
    if (hashOff + 64 > bytes.length) throw new Error('KDBX 4 file is truncated after header.');
    const expectedHeaderHash = bytes.subarray(hashOff, hashOff + 32);
    const expectedHeaderHmac = bytes.subarray(hashOff + 32, hashOff + 64);

    const actualHeaderHash = await sha256(headerBytes);
    if (!engines.sod.memcmp(actualHeaderHash, expectedHeaderHash)) {
      throw new Error('KDBX 4 header checksum mismatch — the database file is corrupted.');
    }

    // Derive transformed key via KDF
    const p = hdr.kdfParams!;
    let transformedKey: Uint8Array;
    if (hdr.kdfUuid === KDF_ARGON2D || hdr.kdfUuid === KDF_ARGON2ID) {
      const salt = p['S'];
      const parallelism = Number(p['P'] ?? 1);
      const memoryBytes = typeof p['M'] === 'bigint' ? p['M'] : BigInt(Number(p['M'] ?? 0));
      const iterations = typeof p['I'] === 'bigint' ? Number(p['I']) : Number(p['I'] ?? 1);
      if (!(salt instanceof Uint8Array) || !salt.length) throw new Error('KDBX 4 Argon2 KDF is missing salt.');
      const memKiB = Math.max(8, Number(memoryBytes / 1024n));
      if (memKiB > 512 * 1024) {
        throw new Error(`Argon2 memory setting (${Math.round(memKiB / 1024)} MB) is too large for an in-browser unlock.`);
      }
      const fn = hdr.kdfUuid === KDF_ARGON2D ? argon2d : argon2id;
      transformedKey = await fn({
        password: compositeKey,
        salt,
        parallelism: Math.max(1, parallelism),
        iterations: Math.max(1, iterations),
        memorySize: memKiB,
        hashLength: 32,
        outputType: 'binary',
      });
    } else if (hdr.kdfUuid === KDF_AES || hdr.kdfUuid === KDF_AES_LEGACY) {
      const seed = p['S'];
      const rounds = typeof p['R'] === 'bigint' ? p['R'] : BigInt(Number(p['R'] ?? 0));
      if (!(seed instanceof Uint8Array) || seed.length !== 32) throw new Error('KDBX 4 AES-KDF is missing 32-byte seed.');
      transformedKey = await sha256(engines.kdbx.aesKdf(compositeKey, seed, rounds));
    } else {
      throw new Error(`Unsupported KDBX 4 KDF: ${hdr.kdfName}`);
    }

    const masterKey = await sha256(concatBytes(hdr.masterSeed, transformedKey));
    const hmacKey = await sha512(concatBytes(hdr.masterSeed, transformedKey, new Uint8Array([1])));
    const headerHmacKey = await sha512(concatBytes(new Uint8Array(8).fill(0xff), hmacKey));
    const actualHeaderHmac = await hmacSha256(headerHmacKey, headerBytes);
    if (!engines.sod.memcmp(actualHeaderHmac, expectedHeaderHmac)) {
      throw new Error('Wrong master password or key file (header authentication failed).');
    }

    // Verify & assemble HMAC block stream
    let pos = hashOff + 64;
    let blockIndex = 0n;
    const chunks: Uint8Array[] = [];
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    while (pos < bytes.length) {
      if (pos + 36 > bytes.length) throw new Error('KDBX 4 payload is truncated inside HMAC block stream.');
      const blockHmac = bytes.subarray(pos, pos + 32);
      const blockSize = dv.getUint32(pos + 32, true);
      pos += 36;
      if (pos + blockSize > bytes.length) throw new Error('KDBX 4 HMAC block payload exceeds file bounds.');
      const blockData = bytes.subarray(pos, pos + blockSize);
      pos += blockSize;

      const idxBytes = u64leBytes(blockIndex);
      const blockKey = await sha512(concatBytes(idxBytes, hmacKey));
      const calcHmac = await hmacSha256(blockKey, concatBytes(idxBytes, u32leBytes(blockSize), blockData));
      if (!engines.sod.memcmp(calcHmac, blockHmac)) {
        throw new Error(`KDBX 4 integrity check failed at block ${blockIndex} — database may be corrupted or tampered.`);
      }
      if (blockSize === 0) break;
      chunks.push(blockData);
      blockIndex++;
    }

    const ciphertext = concatBytes(...chunks);
    let innerPayload = await decryptOuterPayload(hdr.cipherHex, masterKey, hdr.encryptionIV, ciphertext, engines);
    if (hdr.compressed) innerPayload = gunzipSync(innerPayload);

    // Parse KDBX 4 inner binary header
    const idv = new DataView(innerPayload.buffer, innerPayload.byteOffset, innerPayload.byteLength);
    let ipos = 0;
    let binIdx = 0;
    while (ipos < innerPayload.length) {
      const id = innerPayload[ipos++];
      if (ipos + 4 > innerPayload.length) throw new Error('Truncated KDBX 4 inner header.');
      const len = idv.getUint32(ipos, true); ipos += 4;
      if (ipos + len > innerPayload.length) throw new Error('Truncated KDBX 4 inner header payload.');
      const val = innerPayload.subarray(ipos, ipos + len);
      ipos += len;
      if (id === 0) break;
      else if (id === 1 && len === 4) innerStreamId = new DataView(val.buffer, val.byteOffset, 4).getUint32(0, true);
      else if (id === 2) innerStreamKey = new Uint8Array(val);
      else if (id === 3 && len >= 1) {
        // byte 0 = flags (bit 0 = protected in memory), bytes 1.. = attachment content
        binaryPool.set(String(binIdx++), new Uint8Array(val.subarray(1)));
      }
    }
    xmlBytes = innerPayload.subarray(ipos);
  } else {
    // ---- KDBX 3.1 ----
    if (!hdr.transformSeed || hdr.transformSeed.length !== 32 || !hdr.transformRounds || !hdr.streamStartBytes) {
      throw new Error('KDBX 3.1 header is missing required KDF or stream fields.');
    }
    const transformedKey = await sha256(engines.kdbx.aesKdf(compositeKey, hdr.transformSeed, hdr.transformRounds));
    const masterKey = await sha256(concatBytes(hdr.masterSeed, transformedKey));
    const decrypted = await decryptOuterPayload(
      hdr.cipherHex,
      masterKey,
      hdr.encryptionIV,
      bytes.subarray(hdr.headerEnd),
      engines,
    );
    if (decrypted.length < 32 || !engines.sod.memcmp(decrypted.subarray(0, 32), hdr.streamStartBytes)) {
      throw new Error('Wrong master password or key file.');
    }

    // Read KDBX 3.1 Hashed Block Stream
    const ddv = new DataView(decrypted.buffer, decrypted.byteOffset, decrypted.byteLength);
    let pos = 32;
    let expectIdx = 0;
    const chunks: Uint8Array[] = [];
    while (pos < decrypted.length) {
      if (pos + 40 > decrypted.length) throw new Error('KDBX 3.1 payload truncated in hashed block stream.');
      const idx = ddv.getUint32(pos, true);
      const blockHash = decrypted.subarray(pos + 4, pos + 36);
      const blockSize = ddv.getUint32(pos + 36, true);
      pos += 40;
      if (idx !== expectIdx) throw new Error('KDBX 3.1 block sequence mismatch — database corrupted.');
      if (blockSize === 0) {
        if (blockHash.some((b) => b !== 0)) throw new Error('KDBX 3.1 terminator hash must be all zeroes.');
        break;
      }
      if (pos + blockSize > decrypted.length) throw new Error('KDBX 3.1 block exceeds decrypted stream.');
      const blockData = decrypted.subarray(pos, pos + blockSize);
      pos += blockSize;
      const calc = await sha256(blockData);
      if (!engines.sod.memcmp(calc, blockHash)) {
        throw new Error(`KDBX 3.1 block ${idx} SHA-256 checksum failed — database corrupted.`);
      }
      chunks.push(blockData);
      expectIdx++;
    }

    let rawXml = concatBytes(...chunks);
    if (hdr.compressed) rawXml = gunzipSync(rawXml);
    xmlBytes = rawXml;
    innerStreamId = hdr.innerStreamId ?? 0;
    innerStreamKey = hdr.innerStreamKey ?? new Uint8Array(0);
  }

  // Parse XML & decrypt all Protected="True" values in exact document traversal order
  const xmlText = utf8Dec.decode(xmlBytes);
  const rootEl = parseXml(xmlText);
  if (rootEl.tag !== 'KeePassFile') {
    throw new Error('Decrypted payload is not a valid KeePass XML document.');
  }

  const metaEl = child(rootEl, 'Meta');
  if (hdr.major === 3 && metaEl) {
    const hdrHashB64 = childText(metaEl, 'HeaderHash');
    if (hdrHashB64) {
      const actualHdrHash = await sha256(headerBytes);
      if (!engines.sod.memcmp(actualHdrHash, fromBase64(hdrHashB64))) {
        throw new Error('KDBX 3.1 HeaderHash mismatch — database header was altered.');
      }
    }
    // Load KDBX 3.1 XML <Meta><Binaries><Binary ID="0" Compressed="True">base64</Binary>
    const binsEl = child(metaEl, 'Binaries');
    for (const binEl of children(binsEl, 'Binary')) {
      const id = binEl.attrs.ID ?? '';
      let data = fromBase64(binEl.text.trim());
      if (/^true$/i.test(binEl.attrs.Compressed || '')) data = gunzipSync(data);
      binaryPool.set(id, data);
    }
  }

  const stream = await createProtectedStream(innerStreamId, innerStreamKey, engines);
  decryptProtectedNodes(rootEl, stream);

  const databaseName = childText(metaEl, 'DatabaseName') || 'KeePass Vault';
  const databaseDescription = childText(metaEl, 'DatabaseDescription') || '';
  const recycleBinUuid = childText(metaEl, 'RecycleBinUUID');

  const groups: KdbxGroup[] = [];
  const entries: KdbxEntry[] = [];

  const STANDARD_KEYS = new Set(['Title', 'UserName', 'Password', 'URL', 'Notes']);

  function walkGroup(gNode: XmlNode, parentPath: string, depth: number, parentInTrash: boolean) {
    const uuid = childText(gNode, 'UUID') || `g-${groups.length}`;
    const name = childText(gNode, 'Name') || (depth === 0 ? databaseName : 'Untitled Group');
    const path = parentPath ? `${parentPath} / ${name}` : name;
    const isRecycleBin = parentInTrash || (Boolean(recycleBinUuid) && uuid === recycleBinUuid && recycleBinUuid !== 'AAAAAAAAAAAAAAAAAAAAAA==');

    const groupEntries = children(gNode, 'Entry');
    const grp: KdbxGroup = { uuid, name, path, depth, isRecycleBin, entryCount: groupEntries.length };
    groups.push(grp);

    for (const eNode of groupEntries) {
      const eUuid = childText(eNode, 'UUID') || `e-${entries.length}`;
      const fieldMap = new Map<string, string>();
      const customFields: KdbxCustomField[] = [];

      for (const sNode of children(eNode, 'String')) {
        const k = childText(sNode, 'Key');
        const vNode = child(sNode, 'Value');
        const v = vNode ? vNode.text : '';
        const prot = /^true$/i.test(vNode?.attrs.Protected || '');
        if (!k) continue;
        fieldMap.set(k, v);
        if (!STANDARD_KEYS.has(k)) customFields.push({ key: k, value: v, protected: prot });
      }

      const attachments: KdbxAttachment[] = [];
      for (const bNode of children(eNode, 'Binary')) {
        const nameKey = childText(bNode, 'Key') || 'attachment.bin';
        const vNode = child(bNode, 'Value');
        const ref = vNode?.attrs.Ref ?? '';
        const binBytes = ref !== '' && binaryPool.has(ref)
          ? binaryPool.get(ref)!
          : fromBase64(vNode?.text.trim() || '');
        attachments.push({ name: nameKey, ref, size: binBytes.length, bytes: binBytes });
      }

      const tagsRaw = childText(eNode, 'Tags');
      const tags = tagsRaw ? tagsRaw.split(/[;,]+/).map((s) => s.trim()).filter(Boolean) : [];
      const timesEl = child(eNode, 'Times');
      const histEl = child(eNode, 'History');

      entries.push({
        uuid: eUuid,
        groupId: uuid,
        groupPath: path,
        inRecycleBin: isRecycleBin,
        title: fieldMap.get('Title') || '(Untitled)',
        username: fieldMap.get('UserName') || '',
        password: fieldMap.get('Password') || '',
        url: fieldMap.get('URL') || '',
        notes: fieldMap.get('Notes') || '',
        tags,
        customFields,
        attachments,
        totp: extractTotpFromFields(fieldMap),
        created: decodeKdbxTime(childText(timesEl, 'CreationTime'), hdr.major),
        modified: decodeKdbxTime(childText(timesEl, 'LastModificationTime'), hdr.major),
        expires: /^true$/i.test(childText(timesEl, 'Expires')),
        expiryTime: decodeKdbxTime(childText(timesEl, 'ExpiryTime'), hdr.major),
        historyCount: children(histEl, 'Entry').length,
      });
    }

    for (const sub of children(gNode, 'Group')) {
      walkGroup(sub, path, depth + 1, isRecycleBin);
    }
  }

  const rootGroupWrap = child(rootEl, 'Root');
  for (const topG of children(rootGroupWrap, 'Group')) {
    walkGroup(topG, '', 0, false);
  }

  return {
    databaseName,
    databaseDescription,
    formatVersion: `KDBX ${hdr.major}.${hdr.minor}`,
    cipherName: hdr.cipherName,
    kdfName: hdr.kdfName,
    groups,
    entries,
  };
}

/** Case-insensitive search across entry title, username, URL, group path, tags, notes, and custom field names/non-protected values. */
export function filterKdbxEntries(
  entries: KdbxEntry[],
  opts: { query?: string; groupId?: string; includeRecycleBin?: boolean; onlyTotp?: boolean },
): KdbxEntry[] {
  const q = (opts.query || '').trim().toLowerCase();
  return entries.filter((e) => {
    if (!opts.includeRecycleBin && e.inRecycleBin && opts.groupId !== e.groupId) return false;
    if (opts.groupId && opts.groupId !== '__all__' && e.groupId !== opts.groupId) return false;
    if (opts.onlyTotp && !e.totp) return false;
    if (!q) return true;
    const hay = [
      e.title, e.username, e.url, e.groupPath, e.notes,
      ...e.tags,
      ...e.customFields.map((f) => (f.protected ? f.key : `${f.key} ${f.value}`)),
    ].join('\n').toLowerCase();
    return hay.includes(q);
  });
}

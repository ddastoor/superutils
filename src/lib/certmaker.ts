// Certificate Maker core (potentials #26 — Software, PC only).
// Pure ASN.1 DER encoder/parser + WebCrypto (native C++ RSA-2048/4096, ECDSA P-256/P-384, PBKDF2-SHA256, AES-256-CBC,
// HMAC-SHA256) + fflate ZIP:
//  - Self-signed X.509 v3 certificates (leaf or Root CA) with SANs (DNS, IPv4, IPv6, Email, URI), BasicConstraints,
//    KeyUsage, ExtendedKeyUsage, SubjectKeyIdentifier & AuthorityKeyIdentifier (RFC 5280)
//  - Root CA + CA-signed Leaf certificate chains (verified by `openssl verify -CAfile`)
//  - PKCS#10 Certificate Signing Requests (CSR, RFC 2986) with SAN/EKU extensionRequest (verified by `openssl req -verify`)
//  - PEM ⇄ DER conversion for certificates, CSRs, PKCS#8 private keys & SPKI public keys
//  - Modern RFC 7292 PKCS#12 (.p12 / .pfx) bundler & unpacker using PBES2 (PBKDF2-HMAC-SHA256 + AES-256-CBC) +
//    HMAC-SHA256 MacData (verified by OpenSSL 3.x `openssl pkcs12 -info` with zero legacy ciphers!).
import { zipSync, type Zippable } from 'fflate';

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder('utf-8', { fatal: false });
const EPOCH_ZIP_DATE = new Date(Date.UTC(1980, 0, 1, 0, 0, 0));

// ============================================================================
// Low-level Byte & Base64 / PEM Helpers
// ============================================================================

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

export function toHex(b: Uint8Array, sep = ''): string {
  const parts: string[] = [];
  for (let i = 0; i < b.length; i++) parts.push(b[i].toString(16).padStart(2, '0'));
  return parts.join(sep);
}

function toBase64(b: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (!clean) return new Uint8Array(0);
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function derToPem(der: Uint8Array, label: string): string {
  const b64 = toBase64(der);
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 64) lines.push(b64.slice(i, i + 64));
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

export interface PemBlock {
  label: string;
  der: Uint8Array;
}

/** Extract all PEM blocks from text. */
export function parsePemBlocks(text: string): PemBlock[] {
  const blocks: PemBlock[] = [];
  const re = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    blocks.push({ label: m[1].trim(), der: fromBase64(m[2]) });
  }
  return blocks;
}

/** Accept either PEM text or raw DER bytes and return DER bytes (+ detected label if PEM). */
export function inputToDer(input: string | Uint8Array): { der: Uint8Array; label?: string } {
  if (typeof input === 'string') {
    const blocks = parsePemBlocks(input);
    if (!blocks.length) throw new Error('No valid PEM block (-----BEGIN …-----) found.');
    return { der: blocks[0].der, label: blocks[0].label };
  }
  const head = utf8Dec.decode(input.subarray(0, Math.min(input.length, 64)));
  if (head.includes('-----BEGIN ')) {
    const blocks = parsePemBlocks(utf8Dec.decode(input));
    if (!blocks.length) throw new Error('Malformed PEM file.');
    return { der: blocks[0].der, label: blocks[0].label };
  }
  if (!input.length || input[0] !== 0x30) {
    throw new Error('Input is neither valid PEM text nor a DER-encoded ASN.1 SEQUENCE (0x30).');
  }
  return { der: new Uint8Array(input) };
}

// ============================================================================
// Pure ASN.1 DER Encoder & Parser
// ============================================================================

function derLen(len: number): Uint8Array {
  if (len < 0x80) return new Uint8Array([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) { bytes.unshift(n & 0xff); n >>>= 8; }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

export function derTlv(tag: number, content: Uint8Array): Uint8Array {
  return concat(new Uint8Array([tag]), derLen(content.length), content);
}

export const derSeq = (...items: Uint8Array[]) => derTlv(0x30, concat(...items));
export const derSet = (...items: Uint8Array[]) => derTlv(0x31, concat(...items));
export const derNull = () => new Uint8Array([0x05, 0x00]);
export const derBool = (v: boolean) => new Uint8Array([0x01, 0x01, v ? 0xff : 0x00]);
export const derOctet = (b: Uint8Array) => derTlv(0x04, b);
export const derBitString = (b: Uint8Array, unusedBits = 0) => derTlv(0x03, concat(new Uint8Array([unusedBits]), b));
export const derUtf8 = (s: string) => derTlv(0x0c, utf8Enc.encode(s));
export const derPrintable = (s: string) => derTlv(0x13, utf8Enc.encode(s));
export const derIa5 = (s: string) => derTlv(0x16, utf8Enc.encode(s));
export const derCtxExplicit = (tagNum: number, ...items: Uint8Array[]) => derTlv(0xa0 | tagNum, concat(...items));
export const derCtxImplicit = (tagNum: number, content: Uint8Array, constructed = false) =>
  derTlv((constructed ? 0xa0 : 0x80) | tagNum, content);

export function derBmpString(s: string): Uint8Array {
  const buf = new Uint8Array(s.length * 2);
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    buf[i * 2] = (code >>> 8) & 0xff;
    buf[i * 2 + 1] = code & 0xff;
  }
  return derTlv(0x1e, buf);
}

/** Encode a non-negative integer or big-endian unsigned byte array as DER INTEGER. */
export function derInt(v: number | Uint8Array): Uint8Array {
  let bytes: Uint8Array;
  if (typeof v === 'number') {
    if (!Number.isInteger(v) || v < 0) throw new Error('DER integer must be non-negative.');
    if (v === 0) return new Uint8Array([0x02, 0x01, 0x00]);
    const arr: number[] = [];
    let n = v;
    while (n > 0) { arr.unshift(n & 0xff); n = Math.floor(n / 256); }
    bytes = new Uint8Array(arr);
  } else {
    let start = 0;
    while (start < v.length - 1 && v[start] === 0) start++;
    bytes = v.subarray(start);
  }
  if (bytes[0] & 0x80) bytes = concat(new Uint8Array([0x00]), bytes);
  return derTlv(0x02, bytes);
}

/** Encode dotted OID string (e.g. `1.2.840.113549.1.1.11`) as DER OBJECT IDENTIFIER. */
export function derOid(oid: string): Uint8Array {
  const parts = oid.split('.').map((x) => parseInt(x, 10));
  if (parts.length < 2 || parts.some((n) => !Number.isInteger(n) || n < 0)) {
    throw new Error(`Invalid OID: ${oid}`);
  }
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let n = parts[i];
    if (n === 0) { out.push(0); continue; }
    const tmp: number[] = [];
    while (n > 0) { tmp.unshift(n & 0x7f); n = Math.floor(n / 128); }
    for (let j = 0; j < tmp.length - 1; j++) tmp[j] |= 0x80;
    out.push(...tmp);
  }
  return derTlv(0x06, new Uint8Array(out));
}

export interface DerNode {
  tag: number;
  start: number;
  contentStart: number;
  end: number;
  bytes: Uint8Array;
  content: Uint8Array;
  children: DerNode[];
}

export function parseDer(buf: Uint8Array, offset = 0): DerNode {
  if (offset + 2 > buf.length) throw new Error('Truncated ASN.1 DER element.');
  const tag = buf[offset];
  let lenByte = buf[offset + 1];
  let len = 0;
  let contentStart = offset + 2;
  if (lenByte < 0x80) {
    len = lenByte;
  } else {
    const count = lenByte & 0x7f;
    if (count === 0 || count > 4 || contentStart + count > buf.length) {
      throw new Error('Unsupported or truncated DER length.');
    }
    for (let i = 0; i < count; i++) len = (len * 256) + buf[contentStart + i];
    contentStart += count;
  }
  const end = contentStart + len;
  if (end > buf.length) throw new Error('DER element exceeds buffer length.');
  const content = buf.subarray(contentStart, end);
  const children: DerNode[] = [];
  // Parse children if constructed bit (0x20) is set
  if ((tag & 0x20) !== 0) {
    let pos = contentStart;
    while (pos < end) {
      const child = parseDer(buf, pos);
      children.push(child);
      pos = child.end;
    }
  }
  return { tag, start: offset, contentStart, end, bytes: buf.subarray(offset, end), content, children };
}

export function decodeOid(content: Uint8Array): string {
  if (!content.length) return '';
  const first = content[0];
  const parts: number[] = [Math.min(2, Math.floor(first / 40)), first - Math.min(2, Math.floor(first / 40)) * 40];
  let val = 0;
  for (let i = 1; i < content.length; i++) {
    val = (val * 128) + (content[i] & 0x7f);
    if ((content[i] & 0x80) === 0) { parts.push(val); val = 0; }
  }
  return parts.join('.');
}

// ============================================================================
// Standard OIDs
// ============================================================================

const OID = {
  // Algorithms
  sha256WithRSA: '1.2.840.113549.1.1.11',
  sha384WithRSA: '1.2.840.113549.1.1.12',
  ecdsaWithSHA256: '1.2.840.10045.4.3.2',
  ecdsaWithSHA384: '1.2.840.10045.4.3.3',
  sha256: '2.16.840.1.101.3.4.2.1',
  hmacWithSHA256: '1.2.840.113549.2.9',
  // Subject RDN attributes
  CN: '2.5.4.3',
  C: '2.5.4.6',
  L: '2.5.4.7',
  ST: '2.5.4.8',
  O: '2.5.4.10',
  OU: '2.5.4.11',
  email: '1.2.840.113549.1.9.1',
  // X.509 v3 Extensions
  subjectKeyId: '2.5.29.14',
  keyUsage: '2.5.29.15',
  subjectAltName: '2.5.29.17',
  basicConstraints: '2.5.29.19',
  authorityKeyId: '2.5.29.35',
  extKeyUsage: '2.5.29.37',
  // EKU purposes
  ekuServerAuth: '1.3.6.1.5.5.7.3.1',
  ekuClientAuth: '1.3.6.1.5.5.7.3.2',
  ekuCodeSigning: '1.3.6.1.5.5.7.3.3',
  ekuEmail: '1.3.6.1.5.5.7.3.4',
  // PKCS#9 / CSR
  extensionRequest: '1.2.840.113549.1.9.14',
  friendlyName: '1.2.840.113549.1.9.20',
  localKeyId: '1.2.840.113549.1.9.21',
  // PKCS#7 / PKCS#12 / PBES2
  pkcs7Data: '1.2.840.113549.1.7.1',
  pkcs7EncryptedData: '1.2.840.113549.1.7.6',
  pkcs12ShroudedKeyBag: '1.2.840.113549.1.12.10.1.2',
  pkcs12CertBag: '1.2.840.113549.1.12.10.1.3',
  pkcs12X509Cert: '1.2.840.113549.1.9.22.1',
  pbes2: '1.2.840.113549.1.5.13',
  pbkdf2: '1.2.840.113549.1.5.12',
  aes256Cbc: '2.16.840.1.101.3.4.1.42',
} as const;

// ============================================================================
// Key Generation, Signing, X.509 Subject, SAN & Extensions
// ============================================================================

export type KeyAlgorithm = 'ecdsa-p256' | 'ecdsa-p384' | 'rsa-2048' | 'rsa-4096';

export interface GeneratedKeyPair {
  algorithm: KeyAlgorithm;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  pkcs8Der: Uint8Array;
  spkiDer: Uint8Array;
  privateKeyPem: string;
  publicKeyPem: string;
}

export async function generateCertKeyPair(algorithm: KeyAlgorithm): Promise<GeneratedKeyPair> {
  let kp: CryptoKeyPair;
  if (algorithm === 'ecdsa-p256' || algorithm === 'ecdsa-p384') {
    const namedCurve = algorithm === 'ecdsa-p256' ? 'P-256' : 'P-384';
    kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve }, true, ['sign', 'verify']);
  } else {
    const modulusLength = algorithm === 'rsa-4096' ? 4096 : 2048;
    const hash = algorithm === 'rsa-4096' ? 'SHA-384' : 'SHA-256';
    kp = await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength, publicExponent: new Uint8Array([1, 0, 1]), hash },
      true,
      ['sign', 'verify'],
    );
  }
  const pkcs8Der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', kp.privateKey));
  const spkiDer = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
  return {
    algorithm,
    privateKey: kp.privateKey,
    publicKey: kp.publicKey,
    pkcs8Der,
    spkiDer,
    privateKeyPem: derToPem(pkcs8Der, 'PRIVATE KEY'),
    publicKeyPem: derToPem(spkiDer, 'PUBLIC KEY'),
  };
}

function sigAlgIdentifier(algorithm: KeyAlgorithm): Uint8Array {
  if (algorithm === 'ecdsa-p256') return derSeq(derOid(OID.ecdsaWithSHA256));
  if (algorithm === 'ecdsa-p384') return derSeq(derOid(OID.ecdsaWithSHA384));
  if (algorithm === 'rsa-4096') return derSeq(derOid(OID.sha384WithRSA), derNull());
  return derSeq(derOid(OID.sha256WithRSA), derNull());
}

/** Sign DER TBS bytes and encode signature per RFC 3279 (DER SEQUENCE { INTEGER r, INTEGER s } for ECDSA). */
async function signDer(algorithm: KeyAlgorithm, privateKey: CryptoKey, tbs: Uint8Array): Promise<Uint8Array> {
  if (algorithm === 'ecdsa-p256' || algorithm === 'ecdsa-p384') {
    const hash = algorithm === 'ecdsa-p256' ? 'SHA-256' : 'SHA-384';
    const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash }, privateKey, tbs as BufferSource));
    const half = raw.length / 2;
    return derSeq(derInt(raw.subarray(0, half)), derInt(raw.subarray(half)));
  }
  const raw = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, privateKey, tbs as BufferSource);
  return new Uint8Array(raw);
}

export interface SubjectSpec {
  commonName: string;
  organization?: string;
  organizationalUnit?: string;
  locality?: string;
  state?: string;
  country?: string;
  email?: string;
}

function encodeName(s: SubjectSpec): Uint8Array {
  const rdns: Uint8Array[] = [];
  const add = (oid: string, val?: string, kind: 'utf8' | 'printable' | 'ia5' = 'utf8') => {
    const t = (val || '').trim();
    if (!t) return;
    const encoded = kind === 'printable' ? derPrintable(t) : kind === 'ia5' ? derIa5(t) : derUtf8(t);
    rdns.push(derSet(derSeq(derOid(oid), encoded)));
  };
  if (s.country && s.country.trim()) {
    const c = s.country.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(c)) throw new Error('Country (C) must be a 2-letter ISO code (e.g. IN, US, GB).');
    add(OID.C, c, 'printable');
  }
  add(OID.ST, s.state);
  add(OID.L, s.locality);
  add(OID.O, s.organization);
  add(OID.OU, s.organizationalUnit);
  add(OID.CN, s.commonName);
  add(OID.email, s.email, 'ia5');
  if (!rdns.length) throw new Error('Provide at least a Common Name (CN) for the subject.');
  return derSeq(...rdns);
}

/** Parse IPv4 address string to 4 bytes, or null. */
function parseIpv4(s: string): Uint8Array | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const nums = [1, 2, 3, 4].map((i) => Number(m[i]));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return new Uint8Array(nums);
}

/** Parse IPv6 address string (incl. `::` compression) to 16 bytes, or null. */
function parseIpv6(s: string): Uint8Array | null {
  if (!s.includes(':')) return null;
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parsePart = (p: string) => (p ? p.split(':') : []);
  const left = parsePart(halves[0]);
  const right = halves.length === 2 ? parsePart(halves[1]) : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length >= 8) return null;
  const fill = 8 - left.length - right.length;
  const groups = [...left, ...Array(fill).fill('0'), ...right];
  const out = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(groups[i])) return null;
    const v = parseInt(groups[i], 16);
    out[i * 2] = (v >>> 8) & 0xff;
    out[i * 2 + 1] = v & 0xff;
  }
  return out;
}

export interface SanEntry {
  kind: 'dns' | 'ip' | 'email' | 'uri';
  value: string;
}

/** Parse comma/newline-separated SANs (auto-detecting DNS, IPv4, IPv6, Email, URI, or explicit `DNS:`/`IP:`/`email:`/`URI:` prefix). */
export function parseSanList(raw: string): SanEntry[] {
  const out: SanEntry[] = [];
  const seen = new Set<string>();
  for (const piece of raw.split(/[\n,;]+/)) {
    const t = piece.trim();
    if (!t) continue;
    let kind: SanEntry['kind'] | null = null;
    let val = t;
    const pref = /^(DNS|IP|email|URI):(.*)$/i.exec(t);
    if (pref) {
      kind = pref[1].toLowerCase() as SanEntry['kind'];
      val = pref[2].trim();
    } else if (/^https?:\/\/|^urn:|^spiffe:\/\//i.test(t)) {
      kind = 'uri';
    } else if (t.includes('@') && !t.includes(' ')) {
      kind = 'email';
    } else if (parseIpv4(t) || parseIpv6(t)) {
      kind = 'ip';
    } else {
      kind = 'dns';
    }
    if (!val) continue;
    const key = `${kind}:${val.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind, value: val });
  }
  return out;
}

function encodeSanExtension(sans: SanEntry[]): Uint8Array {
  const entries = sans.map((s) => {
    if (s.kind === 'email') return derCtxImplicit(1, utf8Enc.encode(s.value));
    if (s.kind === 'dns') return derCtxImplicit(2, utf8Enc.encode(s.value));
    if (s.kind === 'uri') return derCtxImplicit(6, utf8Enc.encode(s.value));
    const ip = parseIpv4(s.value) || parseIpv6(s.value);
    if (!ip) throw new Error(`Invalid IP address in SAN: "${s.value}"`);
    return derCtxImplicit(7, ip);
  });
  return derSeq(derOid(OID.subjectAltName), derOctet(derSeq(...entries)));
}

/** Encode RFC 5280 Time (`UTCTime` for 1950–2049, `GeneralizedTime` for >= 2050). */
function encodeTime(d: Date): Uint8Array {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const y = d.getUTCFullYear();
  const rest = `${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
  if (y >= 1950 && y <= 2049) {
    return derTlv(0x17, utf8Enc.encode(`${String(y).slice(-2)}${rest}`));
  }
  return derTlv(0x18, utf8Enc.encode(`${String(y).padStart(4, '0')}${rest}`));
}

/** Extract the raw SubjectPublicKey bit string content from an SPKI DER for SKI hashing (RFC 5280 §4.2.1.2). */
async function subjectKeyIdHash(spkiDer: Uint8Array): Promise<Uint8Array> {
  const root = parseDer(spkiDer);
  const bitStr = root.children[1];
  if (!bitStr || bitStr.tag !== 0x03 || bitStr.content.length < 2) {
    throw new Error('Malformed SubjectPublicKeyInfo DER.');
  }
  const keyBits = bitStr.content.subarray(1); // skip unused-bits byte
  return new Uint8Array(await crypto.subtle.digest('SHA-1', keyBits as BufferSource));
}

function encodeKeyUsageBitString(bits: number[]): Uint8Array {
  // X.509 KeyUsage bit positions: 0=digitalSignature, 2=keyEncipherment, 5=keyCertSign, 6=cRLSign
  let maxBit = 0;
  for (const b of bits) if (b > maxBit) maxBit = b;
  const byteLen = Math.floor(maxBit / 8) + 1;
  const buf = new Uint8Array(byteLen);
  for (const b of bits) buf[Math.floor(b / 8)] |= (0x80 >>> (b % 8));
  // Compute trailing zero unused bits in the final byte (DER BIT STRING canonical rule!)
  const last = buf[byteLen - 1];
  let unused = 0;
  if (last === 0) unused = 0;
  else {
    let m = 1;
    while ((last & m) === 0 && unused < 7) { unused++; m <<= 1; }
  }
  return derBitString(buf, unused);
}

export type EkuPurpose = 'serverAuth' | 'clientAuth' | 'codeSigning' | 'emailProtection';

export interface CertRequestSpec {
  subject: SubjectSpec;
  sans?: SanEntry[];
  days: number;
  isCA?: boolean;
  pathLen?: number;
  eku?: EkuPurpose[];
  notBefore?: Date;
}

export interface IssuedCertificate {
  certDer: Uint8Array;
  certPem: string;
  serialHex: string;
  sha256Fingerprint: string;
  sha1Fingerprint: string;
  notBefore: Date;
  notAfter: Date;
}

/** Generate a self-signed or CA-signed X.509 v3 certificate (RFC 5280). */
export async function issueX509Certificate(
  subjectKey: GeneratedKeyPair,
  spec: CertRequestSpec,
  issuer?: { certDer: Uint8Array; key: GeneratedKeyPair; subject: SubjectSpec },
): Promise<IssuedCertificate> {
  const days = Math.max(1, Math.min(36500, Math.floor(spec.days || 365)));
  const notBefore = spec.notBefore ? new Date(spec.notBefore.getTime()) : new Date(Date.now() - 60_000);
  const notAfter = new Date(notBefore.getTime() + days * 86_400_000);

  // 16-byte positive random serial number (MSB cleared, bit 6 set so always 16 bytes & positive)
  const serial = new Uint8Array(16);
  crypto.getRandomValues(serial);
  serial[0] = (serial[0] & 0x7f) | 0x40;

  const signingKey = issuer ? issuer.key : subjectKey;
  const algId = sigAlgIdentifier(signingKey.algorithm);
  const subjectDer = encodeName(spec.subject);
  const issuerDer = issuer ? encodeName(issuer.subject) : subjectDer;

  const ski = await subjectKeyIdHash(subjectKey.spkiDer);
  const aki = issuer ? await subjectKeyIdHash(issuer.key.spkiDer) : ski;

  const exts: Uint8Array[] = [];
  // BasicConstraints (critical)
  const bcItems: Uint8Array[] = [];
  if (spec.isCA) {
    bcItems.push(derBool(true));
    if (spec.pathLen !== undefined && spec.pathLen >= 0) bcItems.push(derInt(spec.pathLen));
  }
  exts.push(derSeq(derOid(OID.basicConstraints), derBool(true), derOctet(derSeq(...bcItems))));

  // KeyUsage (critical)
  const isRsa = subjectKey.algorithm.startsWith('rsa');
  const kuBits = spec.isCA
    ? [0, 5, 6] // digitalSignature + keyCertSign + cRLSign
    : (isRsa ? [0, 2] : [0]); // digitalSignature (+ keyEncipherment for RSA)
  exts.push(derSeq(derOid(OID.keyUsage), derBool(true), derOctet(encodeKeyUsageBitString(kuBits))));

  // ExtendedKeyUsage (for leaf certs when selected)
  if (!spec.isCA && spec.eku && spec.eku.length > 0) {
    const ekuMap: Record<EkuPurpose, string> = {
      serverAuth: OID.ekuServerAuth,
      clientAuth: OID.ekuClientAuth,
      codeSigning: OID.ekuCodeSigning,
      emailProtection: OID.ekuEmail,
    };
    const ekuOids = spec.eku.map((p) => derOid(ekuMap[p]));
    exts.push(derSeq(derOid(OID.extKeyUsage), derOctet(derSeq(...ekuOids))));
  }

  // SubjectKeyIdentifier & AuthorityKeyIdentifier
  exts.push(derSeq(derOid(OID.subjectKeyId), derOctet(derOctet(ski))));
  exts.push(derSeq(derOid(OID.authorityKeyId), derOctet(derSeq(derCtxImplicit(0, aki)))));

  // SubjectAltName
  if (spec.sans && spec.sans.length > 0) {
    exts.push(encodeSanExtension(spec.sans));
  }

  const tbs = derSeq(
    derCtxExplicit(0, derInt(2)), // v3
    derInt(serial),
    algId,
    issuerDer,
    derSeq(encodeTime(notBefore), encodeTime(notAfter)),
    subjectDer,
    subjectKey.spkiDer,
    derCtxExplicit(3, derSeq(...exts)),
  );

  const sig = await signDer(signingKey.algorithm, signingKey.privateKey, tbs);
  const certDer = derSeq(tbs, algId, derBitString(sig, 0));
  const sha256Fp = new Uint8Array(await crypto.subtle.digest('SHA-256', certDer as BufferSource));
  const sha1Fp = new Uint8Array(await crypto.subtle.digest('SHA-1', certDer as BufferSource));

  return {
    certDer,
    certPem: derToPem(certDer, 'CERTIFICATE'),
    serialHex: toHex(serial, ':').toUpperCase(),
    sha256Fingerprint: toHex(sha256Fp, ':').toUpperCase(),
    sha1Fingerprint: toHex(sha1Fp, ':').toUpperCase(),
    notBefore,
    notAfter,
  };
}

/** Generate a PKCS#10 Certificate Signing Request (CSR, RFC 2986) with optional SANs & EKU extensions. */
export async function generateCsr(
  keyPair: GeneratedKeyPair,
  subject: SubjectSpec,
  sans: SanEntry[] = [],
  eku: EkuPurpose[] = ['serverAuth'],
): Promise<{ csrDer: Uint8Array; csrPem: string }> {
  const subjectDer = encodeName(subject);
  const reqExts: Uint8Array[] = [];
  if (sans.length > 0) reqExts.push(encodeSanExtension(sans));
  if (eku.length > 0) {
    const ekuMap: Record<EkuPurpose, string> = {
      serverAuth: OID.ekuServerAuth,
      clientAuth: OID.ekuClientAuth,
      codeSigning: OID.ekuCodeSigning,
      emailProtection: OID.ekuEmail,
    };
    reqExts.push(derSeq(derOid(OID.extKeyUsage), derOctet(derSeq(...eku.map((p) => derOid(ekuMap[p]))))));
  }

  const attrs = reqExts.length > 0
    ? derCtxImplicit(0, derSeq(derOid(OID.extensionRequest), derSet(derSeq(...reqExts))), true)
    : derCtxImplicit(0, new Uint8Array(0), true);

  const cri = derSeq(derInt(0), subjectDer, keyPair.spkiDer, attrs);
  const algId = sigAlgIdentifier(keyPair.algorithm);
  const sig = await signDer(keyPair.algorithm, keyPair.privateKey, cri);
  const csrDer = derSeq(cri, algId, derBitString(sig, 0));
  return { csrDer, csrPem: derToPem(csrDer, 'CERTIFICATE REQUEST') };
}

// ============================================================================
// Modern RFC 7292 PKCS#12 (.p12 / .pfx) Builder & Unpacker (PBES2 AES-256-CBC + HMAC-SHA256)
// ============================================================================

async function sha256Raw(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource));
}

/** RFC 7292 Appendix B PKCS#12 KDF (SHA-256) for `MacData` key derivation (id = 3). */
async function pkcs12MacKeySha256(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const v = 64; // SHA-256 block size
  const D = new Uint8Array(v).fill(3); // ID = 3 (MAC)

  // BMPString (UTF-16BE) with 2-byte zero terminator per RFC 7292 §B.1
  const pwBmp = new Uint8Array((password.length + 1) * 2);
  for (let i = 0; i < password.length; i++) {
    const c = password.charCodeAt(i);
    pwBmp[i * 2] = (c >>> 8) & 0xff;
    pwBmp[i * 2 + 1] = c & 0xff;
  }

  const padRepeat = (src: Uint8Array): Uint8Array => {
    if (!src.length) return new Uint8Array(0);
    const len = v * Math.ceil(src.length / v);
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = src[i % src.length];
    return out;
  };

  const I = concat(padRepeat(salt), padRepeat(pwBmp));
  let A = await sha256Raw(concat(D, I));
  for (let i = 1; i < iterations; i++) A = await sha256Raw(A);
  return A; // 32 bytes for HMAC-SHA256
}

async function pbes2Encrypt(password: string, plaintext: Uint8Array, iterations = 100_000): Promise<{ algDer: Uint8Array; ciphertext: Uint8Array }> {
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(16);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const baseKey = await crypto.subtle.importKey('raw', utf8Enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  const aesKey = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-CBC', length: 256 },
    false,
    ['encrypt'],
  );
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CBC', iv }, aesKey, plaintext as BufferSource));

  const pbkdf2Params = derSeq(
    derOctet(salt),
    derInt(iterations),
    derSeq(derOid(OID.hmacWithSHA256), derNull()),
  );
  const algDer = derSeq(
    derOid(OID.pbes2),
    derSeq(
      derSeq(derOid(OID.pbkdf2), pbkdf2Params),
      derSeq(derOid(OID.aes256Cbc), derOctet(iv)),
    ),
  );
  return { algDer, ciphertext };
}

async function pbes2Decrypt(password: string, algNode: DerNode, ciphertext: Uint8Array): Promise<Uint8Array> {
  const algOid = decodeOid(algNode.children[0]?.content || new Uint8Array(0));
  if (algOid !== OID.pbes2) {
    throw new Error(`This PKCS#12 uses legacy encryption OID ${algOid}. Only modern PBES2 (AES-256-CBC / PBKDF2) PKCS#12 files are supported for unpacking here.`);
  }
  const params = algNode.children[1];
  const kdfNode = params?.children[0];
  const encNode = params?.children[1];
  const kdfParams = kdfNode?.children[1];
  const salt = kdfParams?.children[0]?.content;
  const iterBytes = kdfParams?.children[1]?.content;
  let iterations = 0;
  if (iterBytes) for (const b of iterBytes) iterations = iterations * 256 + b;

  // Detect PBKDF2 PRF (default SHA-1 if omitted per RFC 8018, or SHA-256/SHA-384/SHA-512)
  let prfHash: 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512' = 'SHA-1';
  for (let i = 2; i < (kdfParams?.children.length ?? 0); i++) {
    const ch = kdfParams!.children[i];
    if (ch.tag === 0x30) {
      const prfOid = decodeOid(ch.children[0]?.content || new Uint8Array(0));
      if (prfOid === '1.2.840.113549.2.9') prfHash = 'SHA-256';
      else if (prfOid === '1.2.840.113549.2.10') prfHash = 'SHA-384';
      else if (prfOid === '1.2.840.113549.2.11') prfHash = 'SHA-512';
    }
  }

  const encOid = decodeOid(encNode?.children[0]?.content || new Uint8Array(0));
  const keyLen = encOid === '2.16.840.1.101.3.4.1.2' ? 128 : encOid === '2.16.840.1.101.3.4.1.22' ? 192 : encOid === OID.aes256Cbc ? 256 : 0;
  if (!keyLen) throw new Error(`Unsupported PBES2 cipher OID ${encOid}.`);
  const iv = encNode?.children[1]?.content;
  if (!salt || !iv || !iterations) throw new Error('Malformed PBES2 parameters in PKCS#12.');

  const baseKey = await crypto.subtle.importKey('raw', utf8Enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  const aesKey = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: prfHash },
    baseKey,
    { name: 'AES-CBC', length: keyLen },
    false,
    ['decrypt'],
  );
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, aesKey, ciphertext as BufferSource));
  } catch {
    throw new Error('Wrong PKCS#12 password (decryption failed).');
  }
}

/** Build a modern RFC 7292 PKCS#12 (`.p12` / `.pfx`) bundle compatible with OpenSSL 3.x, macOS, Windows, and Java. */
export async function buildPkcs12(opts: {
  certDer: Uint8Array;
  privateKeyPkcs8Der: Uint8Array;
  caChainDer?: Uint8Array[];
  password: string;
  friendlyName?: string;
  iterations?: number;
}): Promise<Uint8Array> {
  const iters = Math.max(2048, opts.iterations ?? 60_000);
  const localKeyId = new Uint8Array(await crypto.subtle.digest('SHA-1', opts.certDer as BufferSource));
  const bagAttrs = (includeFriendly: boolean) => {
    const list: Uint8Array[] = [derSeq(derOid(OID.localKeyId), derSet(derOctet(localKeyId)))];
    if (includeFriendly && opts.friendlyName?.trim()) {
      list.push(derSeq(derOid(OID.friendlyName), derSet(derBmpString(opts.friendlyName.trim()))));
    }
    return derSet(...list);
  };

  // 1. Cert SafeContents (leaf + optional CA chain)
  const makeCertBag = (der: Uint8Array, isLeaf: boolean) => derSeq(
    derOid(OID.pkcs12CertBag),
    derCtxExplicit(0, derSeq(derOid(OID.pkcs12X509Cert), derCtxExplicit(0, derOctet(der)))),
    isLeaf ? bagAttrs(true) : derSet(),
  );
  const certBags = [
    makeCertBag(opts.certDer, true),
    ...(opts.caChainDer || []).map((c) => makeCertBag(c, false)),
  ];
  const certSafeContents = derSeq(...certBags);
  const encCerts = await pbes2Encrypt(opts.password, certSafeContents, iters);
  const certContentInfo = derSeq(
    derOid(OID.pkcs7EncryptedData),
    derCtxExplicit(0, derSeq(
      derInt(0),
      derSeq(
        derOid(OID.pkcs7Data),
        encCerts.algDer,
        derCtxImplicit(0, encCerts.ciphertext),
      ),
    )),
  );

  // 2. Shrouded PKCS#8 KeyBag SafeContents
  const encKey = await pbes2Encrypt(opts.password, opts.privateKeyPkcs8Der, iters);
  const epki = derSeq(encKey.algDer, derOctet(encKey.ciphertext));
  const keyBag = derSeq(
    derOid(OID.pkcs12ShroudedKeyBag),
    derCtxExplicit(0, epki),
    bagAttrs(true),
  );
  const keySafeContents = derSeq(keyBag);
  const keyContentInfo = derSeq(
    derOid(OID.pkcs7Data),
    derCtxExplicit(0, derOctet(keySafeContents)),
  );

  // 3. AuthenticatedSafe & MacData (HMAC-SHA256)
  const authSafeBytes = derSeq(certContentInfo, keyContentInfo);
  const authSafeInfo = derSeq(derOid(OID.pkcs7Data), derCtxExplicit(0, derOctet(authSafeBytes)));

  const macSalt = new Uint8Array(16);
  crypto.getRandomValues(macSalt);
  const macIters = 2048;
  const macKeyBytes = await pkcs12MacKeySha256(opts.password, macSalt, macIters);
  const hmacKey = await crypto.subtle.importKey('raw', macKeyBytes as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const macDigest = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, authSafeBytes as BufferSource));

  const macData = derSeq(
    derSeq(derSeq(derOid(OID.sha256), derNull()), derOctet(macDigest)),
    derOctet(macSalt),
    derInt(macIters),
  );

  return derSeq(derInt(3), authSafeInfo, macData);
}

/** Unpack a modern PBES2 PKCS#12 (`.p12` / `.pfx`) file into PEM certificates and PKCS#8 private key(s). */
export async function unpackPkcs12(p12Bytes: Uint8Array, password: string): Promise<{ certsPem: string[]; keysPem: string[] }> {
  const pfx = parseDer(p12Bytes);
  if (pfx.tag !== 0x30 || pfx.children.length < 2) throw new Error('Not a valid PKCS#12 (PFX) ASN.1 structure.');
  const authSafeInfo = pfx.children[1];
  const authSafeContent = authSafeInfo.children[1]?.children[0]?.content;
  if (!authSafeContent) throw new Error('PKCS#12 is missing AuthSafe payload.');

  // Verify MacData if present (for SHA-256 MAC)
  if (pfx.children[2]) {
    const macData = pfx.children[2];
    const digInfo = macData.children[0];
    const digAlg = decodeOid(digInfo?.children[0]?.children[0]?.content || new Uint8Array(0));
    const expectedMac = digInfo?.children[1]?.content;
    const salt = macData.children[1]?.content;
    const iterBytes = macData.children[2]?.content;
    let macIters = 1;
    if (iterBytes) { macIters = 0; for (const b of iterBytes) macIters = macIters * 256 + b; }
    if (digAlg === OID.sha256 && expectedMac && salt) {
      const macKeyBytes = await pkcs12MacKeySha256(password, salt, macIters);
      const hmacKey = await crypto.subtle.importKey('raw', macKeyBytes as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const actualMac = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, authSafeContent as BufferSource));
      let diff = actualMac.length ^ expectedMac.length;
      for (let i = 0; i < Math.min(actualMac.length, expectedMac.length); i++) diff |= actualMac[i] ^ expectedMac[i];
      if (diff !== 0) throw new Error('Wrong PKCS#12 password (MAC verification failed).');
    }
  }

  const certsPem: string[] = [];
  const keysPem: string[] = [];

  const processSafeContents = async (scBytes: Uint8Array) => {
    const sc = parseDer(scBytes);
    for (const bag of sc.children) {
      const bagId = decodeOid(bag.children[0]?.content || new Uint8Array(0));
      const bagVal = bag.children[1]?.children[0];
      if (!bagVal) continue;
      if (bagId === OID.pkcs12CertBag) {
        const certOctet = bagVal.children[1]?.children[0]?.content;
        if (certOctet) certsPem.push(derToPem(certOctet, 'CERTIFICATE'));
      } else if (bagId === OID.pkcs12ShroudedKeyBag) {
        const algNode = bagVal.children[0];
        const ct = bagVal.children[1]?.content;
        if (algNode && ct) {
          const pkcs8 = await pbes2Decrypt(password, algNode, ct);
          keysPem.push(derToPem(pkcs8, 'PRIVATE KEY'));
        }
      }
    }
  };

  const authSafeSeq = parseDer(authSafeContent);
  for (const ci of authSafeSeq.children) {
    const ctOid = decodeOid(ci.children[0]?.content || new Uint8Array(0));
    if (ctOid === OID.pkcs7Data) {
      const raw = ci.children[1]?.children[0]?.content;
      if (raw) await processSafeContents(raw);
    } else if (ctOid === OID.pkcs7EncryptedData) {
      const encData = ci.children[1]?.children[0];
      const eci = encData?.children[1];
      const algNode = eci?.children[1];
      const ct = eci?.children[2]?.content;
      if (algNode && ct) {
        const dec = await pbes2Decrypt(password, algNode, ct);
        await processSafeContents(dec);
      }
    }
  }

  if (!certsPem.length && !keysPem.length) {
    throw new Error('No certificates or private keys found inside this PKCS#12 file.');
  }
  return { certsPem, keysPem };
}

export function packCertBundleZip(files: Array<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const entries: Zippable = {};
  for (const f of files) entries[f.name] = [f.bytes, { mtime: EPOCH_ZIP_DATE }];
  return zipSync(entries, { level: 6 });
}

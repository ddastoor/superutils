// Authenticated symmetric encryption for private Concert Relay Setup Packs (.pbrelay / PBRELAY1.... / QR PNG).
// Uses Node.js built-in crypto exclusively:
//   - KDF: scryptSync(passphrase, fresh 16-byte salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 MiB })
//   - AEAD: AES-256-GCM with fresh 12-byte random IV & 16-byte authentication tag
// Wire format: "PBRELAY1." + base64url( [0x01] || salt(16) || iv(12) || authTag(16) || ciphertext )
//
// Fresh random salt + IV on every export guarantees zero nonce-reuse risk even when reusing a
// familiar spoken family passphrase across routine IP/secret updates.
import { createCipheriv, createDecipheriv, randomBytes, randomInt, scryptSync } from 'node:crypto';

export const RELAY_SETUP_PREFIX = 'PBRELAY1.';
export const RELAY_SETUP_FILE_FORMAT = 'program-builder-relay-setup-v1';
const WIRE_VERSION = 0x01;
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const SCRYPT_PARAMS = { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 } as const;

const SPOKEN_WORDS = [
  'beethoven', 'mozart', 'chopin', 'vivaldi', 'bach', 'brahms', 'handel', 'verdi',
  'puccini', 'debussy', 'ravel', 'schubert', 'haydn', 'mahler', 'sonata', 'prelude',
  'nocturne', 'adagio', 'allegro', 'sitar', 'raga', 'violin', 'piano', 'cello',
] as const;

export interface RelaySetupPlaintext {
  relayUrl: string;
  adminSecret: string;
  defaultMaxAudience: number;
  defaultVenue?: string;
  defaultPresenterName?: string;
  createdAt?: string;
}

export interface EncryptedRelaySetupBundle {
  payloadToken: string;
  fileJson: string;
  createdAt: string;
}

function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str: string): Buffer {
  const norm = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = norm + '==='.slice((norm.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

export function generateSpokenPassphrase(): string {
  const word = SPOKEN_WORDS[randomInt(0, SPOKEN_WORDS.length)];
  const num = randomInt(1000, 10000);
  return `${word}-${num}`;
}

function normalizePassphrase(raw: string): string {
  return String(raw || '').trim();
}

export function normalizeRelaySetupUrl(raw: string): string {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) throw new Error('Relay Server URL is required.');
  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    throw new Error('Relay Server URL is invalid.');
  }
  const isLocal = u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  if (u.protocol !== 'https:' && !isLocal) {
    throw new Error('Relay Server URL must use https:// (except localhost for tests).');
  }
  return u.origin;
}

export function encryptRelaySetupPack(
  input: RelaySetupPlaintext,
  passphrase: string,
): EncryptedRelaySetupBundle {
  const pass = normalizePassphrase(passphrase);
  if (pass.length < 4) {
    throw new Error('Please choose a verbal passcode of at least 4 characters.');
  }
  const relayUrl = normalizeRelaySetupUrl(input.relayUrl);
  const adminSecret = String(input.adminSecret || '').trim();
  if (adminSecret.length < 16) {
    throw new Error('Save a valid Relay Admin Secret (min 16 characters) before creating an encrypted setup pack.');
  }
  const defaultMaxAudience = Math.max(5, Math.min(200, Math.round(Number(input.defaultMaxAudience) || 50)));
  const createdAt = input.createdAt || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  const compact: Record<string, unknown> = {
    u: relayUrl,
    s: adminSecret,
    m: defaultMaxAudience,
    ts: Math.floor(Date.now() / 1000),
  };
  if (input.defaultVenue && input.defaultVenue.trim()) {
    compact.v = input.defaultVenue.trim().slice(0, 140);
  }
  if (input.defaultPresenterName && input.defaultPresenterName.trim()) {
    compact.p = input.defaultPresenterName.trim().slice(0, 100);
  }

  const salt = randomBytes(SALT_LEN);
  const iv = randomBytes(IV_LEN);
  const key = scryptSync(pass, salt, 32, SCRYPT_PARAMS);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from('PBRELAY1', 'utf8'));
  const plaintextBuf = Buffer.from(JSON.stringify(compact), 'utf8');
  const ct = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const tag = cipher.getAuthTag();

  const wire = Buffer.concat([Buffer.from([WIRE_VERSION]), salt, iv, tag, ct]);
  const payloadToken = `${RELAY_SETUP_PREFIX}${base64UrlEncode(wire)}`;
  const fileJson = JSON.stringify(
    {
      format: RELAY_SETUP_FILE_FORMAT,
      createdAt,
      hint: 'Import this file in Program Builder Desktop -> Settings -> Live Concert Cloud Relay using the spoken family passcode.',
      payload: payloadToken,
    },
    null,
    2,
  ) + '\n';

  return { payloadToken, fileJson, createdAt };
}

/**
 * Extracts a `PBRELAY1.<base64url>` token from:
 * - A `.pbrelay` JSON file string
 * - A raw `PBRELAY1....` token
 * - A pasted WhatsApp message with surrounding prose
 */
export function extractRelaySetupToken(rawInput: string): string | null {
  const txt = String(rawInput || '').trim();
  if (!txt) return null;
  if (txt.startsWith('{')) {
    try {
      const parsed = JSON.parse(txt);
      if (typeof parsed?.payload === 'string' && parsed.payload.trim().startsWith(RELAY_SETUP_PREFIX)) {
        const m = parsed.payload.trim().match(/^PBRELAY1\.[A-Za-z0-9_-]{60,2048}$/);
        if (m) return m[0];
      }
    } catch { /* fall through to regex extraction */ }
  }
  const m = txt.match(/PBRELAY1\.[A-Za-z0-9_-]{60,2048}/);
  return m ? m[0] : null;
}

export function decryptRelaySetupPack(rawInput: string, passphrase: string): RelaySetupPlaintext {
  const token = extractRelaySetupToken(rawInput);
  if (!token) {
    throw new Error('Could not find a valid PBRELAY1 encrypted setup pack in this file, image, or text.');
  }
  const pass = normalizePassphrase(passphrase);
  if (!pass) {
    throw new Error('Enter the spoken family passcode to unlock this setup pack.');
  }
  const b64 = token.slice(RELAY_SETUP_PREFIX.length);
  let wire: Buffer;
  try {
    wire = base64UrlDecode(b64);
  } catch {
    throw new Error('This encrypted setup code appears damaged or incomplete.');
  }
  const minLen = 1 + SALT_LEN + IV_LEN + TAG_LEN + 16;
  if (wire.length < minLen || wire[0] !== WIRE_VERSION) {
    throw new Error('Unsupported or damaged relay setup format.');
  }

  let off = 1;
  const salt = wire.subarray(off, off + SALT_LEN); off += SALT_LEN;
  const iv = wire.subarray(off, off + IV_LEN); off += IV_LEN;
  const tag = wire.subarray(off, off + TAG_LEN); off += TAG_LEN;
  const ct = wire.subarray(off);

  const key = scryptSync(pass, salt, 32, SCRYPT_PARAMS);
  let plainStr: string;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from('PBRELAY1', 'utf8'));
    decipher.setAuthTag(tag);
    plainStr = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Incorrect spoken passcode (or corrupted setup pack). Double-check the passcode and try again.');
  }

  let obj: any;
  try {
    obj = JSON.parse(plainStr);
  } catch {
    throw new Error('Decrypted relay setup data is malformed.');
  }
  const relayUrl = normalizeRelaySetupUrl(String(obj?.u || ''));
  const adminSecret = String(obj?.s || '').trim();
  if (adminSecret.length < 16) {
    throw new Error('Decrypted relay setup pack does not contain a valid Admin Secret.');
  }
  const defaultMaxAudience = Math.max(5, Math.min(200, Math.round(Number(obj?.m) || 50)));
  return {
    relayUrl,
    adminSecret,
    defaultMaxAudience,
    ...(typeof obj?.v === 'string' && obj.v.trim() ? { defaultVenue: obj.v.trim() } : {}),
    ...(typeof obj?.p === 'string' && obj.p.trim() ? { defaultPresenterName: obj.p.trim() } : {}),
    ...(typeof obj?.ts === 'number' && obj.ts > 0 ? { createdAt: new Date(obj.ts * 1000).toISOString() } : {}),
  };
}

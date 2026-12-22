// Hidden Message (Steganography) core (potentials #37 — Security, PC + mobile).
// SU-STEGO-1 binary container:
//   - 32-byte header (magic "STG1", flags, bodyLen, 16-byte random salt, IEEE CRC-32) scattered across
//     256 Feistel-permuted 1-bit LSB slots (zero top-left block artifact).
//   - Inner payload (UTF-8 text OR arbitrary file preserving filename & MIME) optionally deflate-compressed
//     via fflate, optionally encrypted with libsodium Argon2id (64 MiB, 2 ops) + RFC 8439 ChaCha20-Poly1305 AEAD
//     (binding header bytes 0..27 as AAD), else protected with a 4-byte CRC-32 integrity check.
//   - Body bits scattered at 1-bit or 2-bit LSB depth across RGB channels (PNG) or 16-bit PCM WAV samples
//     via O(1)-RAM cycle-walking 4-round Feistel permutation in stego.wasm.
import { deflateSync, inflateSync } from 'fflate';
import type { StegoEngine } from '../wasm/stego';
import type { StreamCrypto } from '../wasm/libsodium';

export const STEGO_MAGIC = [0x53, 0x54, 0x47, 0x31] as const; // "STG1"
export const FLAG_ENCRYPTED = 0x01;
export const FLAG_COMPRESSED = 0x02;
export const FLAG_IS_FILE = 0x04;
export const FLAG_BPC_2 = 0x08;

// libsodium interactive Argon2id v1.3 parameters (strong & safe on phones)
export const ARGON2_OPS = 2;
export const ARGON2_MEM_KIB = 65536;
const MAX_INFLATE_BYTES = 64 * 1024 * 1024;

const te = new TextEncoder();
const td = new TextDecoder('utf-8', { fatal: false });

export interface StegoHeader {
  raw: Uint8Array;      // 32 bytes
  encrypted: boolean;
  compressed: boolean;
  isFile: boolean;
  bpc: 1 | 2;
  bodyLen: number;
  salt: Uint8Array;     // 16 bytes
}

export interface SecretInput {
  kind: 'text' | 'file';
  text?: string;
  filename?: string;
  mime?: string;
  bytes?: Uint8Array;
}

export interface EmbedOptions {
  password?: string;
  bpc?: 1 | 2;
  compress?: boolean;
}

export interface ExtractedSecret {
  kind: 'text' | 'file';
  text?: string;
  filename: string;
  mime: string;
  bytes: Uint8Array;
  header: StegoHeader;
}

export interface ImageEmbedResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  psnrDb: number;
  bodyBytes: number;
  capacityBytes: number;
  compressed: boolean;
  encrypted: boolean;
  bpc: 1 | 2;
}

export interface AudioEmbedResult {
  samples: Int16Array;
  snrDb: number;
  bodyBytes: number;
  capacityBytes: number;
  compressed: boolean;
  encrypted: boolean;
  bpc: 1 | 2;
}

/** Max body bytes a carrier with `totalSlots` LSB slots can hold at `bpc` bits/slot. */
export function carrierBodyCapacity(totalSlots: number, bpc: 1 | 2): number {
  const usable = totalSlots - 256;
  if (usable <= 0) return 0;
  return Math.floor((usable * bpc) / 8);
}

/** Max raw payload bytes (after header/crypto overhead) for an image of `width x height`. */
export function maxImagePayloadBytes(width: number, height: number, bpc: 1 | 2, encrypted: boolean): number {
  const cap = carrierBodyCapacity(width * height * 3, bpc);
  const overhead = (encrypted ? 28 : 4) + 16; // AEAD nonce+tag or CRC32 + inner name/mime framing
  return Math.max(0, cap - overhead);
}

/** Max raw payload bytes for a 16-bit PCM WAV with `numSamples` total samples (frames * channels). */
export function maxAudioPayloadBytes(numSamples: number, bpc: 1 | 2, encrypted: boolean): number {
  const cap = carrierBodyCapacity(numSamples, bpc);
  const overhead = (encrypted ? 28 : 4) + 16;
  return Math.max(0, cap - overhead);
}

function packInnerPayload(input: SecretInput): { inner: Uint8Array; isFile: boolean } {
  const isFile = input.kind === 'file';
  const rawFilename = isFile ? (input.filename || 'secret.bin').replace(/[\0/\\]/g, '_').slice(0, 200) : '';
  const rawMime = isFile ? (input.mime || 'application/octet-stream').slice(0, 120) : 'text/plain;charset=utf-8';
  const nameBytes = te.encode(rawFilename);
  const mimeBytes = te.encode(rawMime);
  const data = isFile ? (input.bytes ?? new Uint8Array(0)) : te.encode(input.text ?? '');
  if (!isFile && data.length === 0) throw new Error('Enter a secret message to hide.');
  if (isFile && data.length === 0) throw new Error('The chosen secret file is empty (0 bytes).');

  const out = new Uint8Array(4 + nameBytes.length + mimeBytes.length + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint16(0, nameBytes.length, true);
  out.set(nameBytes, 2);
  dv.setUint16(2 + nameBytes.length, mimeBytes.length, true);
  out.set(mimeBytes, 4 + nameBytes.length);
  out.set(data, 4 + nameBytes.length + mimeBytes.length);
  return { inner: out, isFile };
}

function unpackInnerPayload(inner: Uint8Array, header: StegoHeader): ExtractedSecret {
  if (inner.length < 4) throw new Error('Extracted payload is malformed.');
  const dv = new DataView(inner.buffer, inner.byteOffset, inner.byteLength);
  const nameLen = dv.getUint16(0, true);
  if (2 + nameLen + 2 > inner.length) throw new Error('Extracted payload header is malformed.');
  const filename = td.decode(inner.subarray(2, 2 + nameLen));
  const mimeLen = dv.getUint16(2 + nameLen, true);
  const dataOff = 4 + nameLen + mimeLen;
  if (dataOff > inner.length) throw new Error('Extracted payload metadata is malformed.');
  const mime = td.decode(inner.subarray(4 + nameLen, dataOff)) || 'application/octet-stream';
  const bytes = inner.slice(dataOff);
  if (header.isFile) {
    return { kind: 'file', filename: filename || 'extracted.bin', mime, bytes, header };
  }
  return { kind: 'text', text: td.decode(bytes), filename: '', mime: 'text/plain;charset=utf-8', bytes, header };
}

export function buildHeader32(
  stego: StegoEngine,
  opts: { encrypted: boolean; compressed: boolean; isFile: boolean; bpc: 1 | 2; bodyLen: number; salt: Uint8Array },
): Uint8Array {
  if (opts.salt.length !== 16) throw new Error('Salt must be 16 bytes.');
  const hdr = new Uint8Array(32);
  hdr[0] = STEGO_MAGIC[0];
  hdr[1] = STEGO_MAGIC[1];
  hdr[2] = STEGO_MAGIC[2];
  hdr[3] = STEGO_MAGIC[3];
  let flags = 0;
  if (opts.encrypted) flags |= FLAG_ENCRYPTED;
  if (opts.compressed) flags |= FLAG_COMPRESSED;
  if (opts.isFile) flags |= FLAG_IS_FILE;
  if (opts.bpc === 2) flags |= FLAG_BPC_2;
  hdr[4] = flags;
  const dv = new DataView(hdr.buffer);
  dv.setUint32(8, opts.bodyLen >>> 0, true);
  hdr.set(opts.salt, 12);
  const crc = stego.crc32(hdr.subarray(0, 28));
  dv.setUint32(28, crc >>> 0, true);
  return hdr;
}

export function parseHeader32(stego: StegoEngine, hdr: Uint8Array, totalSlots: number): StegoHeader | null {
  if (hdr.length !== 32) return null;
  if (
    hdr[0] !== STEGO_MAGIC[0] ||
    hdr[1] !== STEGO_MAGIC[1] ||
    hdr[2] !== STEGO_MAGIC[2] ||
    hdr[3] !== STEGO_MAGIC[3]
  ) {
    return null;
  }
  const dv = new DataView(hdr.buffer, hdr.byteOffset, 32);
  const expectedCrc = dv.getUint32(28, true);
  const actualCrc = stego.crc32(hdr.subarray(0, 28));
  if (actualCrc !== expectedCrc) return null;

  const flags = hdr[4];
  const bpc: 1 | 2 = (flags & FLAG_BPC_2) ? 2 : 1;
  const bodyLen = dv.getUint32(8, true);
  if (bodyLen === 0 || bodyLen > carrierBodyCapacity(totalSlots, bpc)) return null;

  return {
    raw: hdr.slice(),
    encrypted: !!(flags & FLAG_ENCRYPTED),
    compressed: !!(flags & FLAG_COMPRESSED),
    isFile: !!(flags & FLAG_IS_FILE),
    bpc,
    bodyLen,
    salt: hdr.slice(12, 28),
  };
}

function encodeEnvelope(
  stego: StegoEngine,
  sodium: StreamCrypto,
  input: SecretInput,
  opts: EmbedOptions,
): { hdr32: Uint8Array; body: Uint8Array; compressed: boolean; encrypted: boolean; bpc: 1 | 2 } {
  const bpc: 1 | 2 = opts.bpc === 2 ? 2 : 1;
  const { inner, isFile } = packInnerPayload(input);

  let payload = inner;
  let compressed = false;
  if (opts.compress !== false) {
    const def = deflateSync(inner, { level: 6 });
    if (def.length < inner.length) {
      payload = def;
      compressed = true;
    }
  }

  const salt = sodium.random(16);
  const password = opts.password ?? '';
  const encrypted = password.length > 0;

  if (encrypted) {
    const bodyLen = 12 + payload.length + 16;
    const hdr32 = buildHeader32(stego, { encrypted: true, compressed, isFile, bpc, bodyLen, salt });
    const key = sodium.pwhash(te.encode(password), salt, ARGON2_OPS, ARGON2_MEM_KIB, 32);
    try {
      const nonce = sodium.random(12);
      const ct = sodium.chacha20Poly1305Encrypt(key, nonce, payload, hdr32.subarray(0, 28));
      const body = new Uint8Array(12 + ct.length);
      body.set(nonce, 0);
      body.set(ct, 12);
      return { hdr32, body, compressed, encrypted: true, bpc };
    } finally {
      key.fill(0);
    }
  } else {
    const bodyLen = payload.length + 4;
    const hdr32 = buildHeader32(stego, { encrypted: false, compressed, isFile, bpc, bodyLen, salt });
    const body = new Uint8Array(bodyLen);
    body.set(payload, 0);
    // Integrity check over (header[0..27] || payload)
    const checkBuf = new Uint8Array(28 + payload.length);
    checkBuf.set(hdr32.subarray(0, 28), 0);
    checkBuf.set(payload, 28);
    const crc = stego.crc32(checkBuf);
    new DataView(body.buffer).setUint32(payload.length, crc >>> 0, true);
    return { hdr32, body, compressed, encrypted: false, bpc };
  }
}

function decodeEnvelope(
  stego: StegoEngine,
  sodium: StreamCrypto | null,
  header: StegoHeader,
  body: Uint8Array,
  password: string,
): ExtractedSecret {
  let payload: Uint8Array;
  if (header.encrypted) {
    if (!password) throw new Error('This file is password-protected. Enter the password to unlock it.');
    if (!sodium) throw new Error('Crypto engine is required to decrypt this file.');
    if (body.length < 28) throw new Error('Hidden encrypted data is truncated.');
    const nonce = body.subarray(0, 12);
    const ct = body.subarray(12);
    const key = sodium.pwhash(te.encode(password), header.salt, ARGON2_OPS, ARGON2_MEM_KIB, 32);
    let plain: Uint8Array | null;
    try {
      plain = sodium.chacha20Poly1305Decrypt(key, nonce, ct, header.raw.subarray(0, 28));
    } finally {
      key.fill(0);
    }
    if (!plain) throw new Error('Wrong password, or the image/audio was altered or re-compressed.');
    payload = plain;
  } else {
    if (body.length < 4) throw new Error('Hidden payload is corrupted.');
    const raw = body.subarray(0, body.length - 4);
    const expectedCrc = new DataView(body.buffer, body.byteOffset + body.length - 4, 4).getUint32(0, true);
    const checkBuf = new Uint8Array(28 + raw.length);
    checkBuf.set(header.raw.subarray(0, 28), 0);
    checkBuf.set(raw, 28);
    const actualCrc = stego.crc32(checkBuf);
    if (actualCrc !== expectedCrc) {
      throw new Error('Hidden message was damaged (the file may have been modified or re-compressed).');
    }
    payload = raw;
  }

  let inner = payload;
  if (header.compressed) {
    try {
      inner = inflateSync(payload);
    } catch {
      throw new Error('Hidden message failed decompression (data corrupted).');
    }
    if (inner.length > MAX_INFLATE_BYTES) throw new Error('Decompressed payload exceeds safety limit.');
  }
  return unpackInnerPayload(inner, header);
}

/** Embed a secret text or file into an opaque RGBA image buffer (alpha forced to 255). */
export function embedInRgba(
  stego: StegoEngine,
  sodium: StreamCrypto,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  input: SecretInput,
  opts: EmbedOptions = {},
): ImageEmbedResult {
  const numPixels = width * height;
  if (numPixels <= 0 || rgba.length < numPixels * 4) throw new Error('Invalid image buffer.');
  const { hdr32, body, compressed, encrypted, bpc } = encodeEnvelope(stego, sodium, input, opts);
  const cap = carrierBodyCapacity(numPixels * 3, bpc);
  if (body.length > cap) {
    throw new Error(`Secret needs ${body.length.toLocaleString()} bytes, but this ${width}×${height} image holds at most ${cap.toLocaleString()} bytes at ${bpc}-bit depth.`);
  }
  // Ensure alpha = 255 on every pixel so browser canvas premultiplication can never corrupt RGB LSBs
  const clean = new Uint8ClampedArray(rgba);
  for (let i = 3; i < numPixels * 4; i += 4) clean[i] = 255;

  const { rgba: outRgba, psnrDb } = stego.embedRgba(clean, numPixels, hdr32, body, bpc);
  return {
    rgba: outRgba,
    width,
    height,
    psnrDb: Math.round(psnrDb * 10) / 10,
    bodyBytes: body.length,
    capacityBytes: cap,
    compressed,
    encrypted,
    bpc,
  };
}

/** Fast inspection (<1 ms) of an RGBA image to see if it carries an SU-STEGO-1 header. */
export function inspectRgbaHeader(
  stego: StegoEngine,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): StegoHeader | null {
  const numPixels = width * height;
  if (numPixels * 3 < 512 || rgba.length < numPixels * 4) return null;
  const raw = stego.extractHdrRgba(rgba, numPixels);
  return parseHeader32(stego, raw, numPixels * 3);
}

/** Extract & authenticate/decrypt a hidden payload from an RGBA image. */
export function extractFromRgba(
  stego: StegoEngine,
  sodium: StreamCrypto | null,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  password = '',
): ExtractedSecret {
  const numPixels = width * height;
  const header = inspectRgbaHeader(stego, rgba, width, height);
  if (!header) {
    throw new Error('No hidden SuperUtils message was found in this image. (If it was sent over a chat app, re-compression may have erased the hidden bits.)');
  }
  const body = stego.extractBodyRgba(rgba, numPixels, header.raw, header.bodyLen, header.bpc);
  return decodeEnvelope(stego, sodium, header, body, password);
}

/** Embed a secret text or file into 16-bit signed PCM audio samples. */
export function embedInPcm16(
  stego: StegoEngine,
  sodium: StreamCrypto,
  samples: Int16Array,
  input: SecretInput,
  opts: EmbedOptions = {},
): AudioEmbedResult {
  if (samples.length < 512) throw new Error('Audio clip is too short to hide a message.');
  const { hdr32, body, compressed, encrypted, bpc } = encodeEnvelope(stego, sodium, input, opts);
  const cap = carrierBodyCapacity(samples.length, bpc);
  if (body.length > cap) {
    throw new Error(`Secret needs ${body.length.toLocaleString()} bytes, but this audio clip holds at most ${cap.toLocaleString()} bytes at ${bpc}-bit depth.`);
  }
  const { samples: outSamples, snrDb } = stego.embedPcm16(samples, hdr32, body, bpc);
  return {
    samples: outSamples,
    snrDb: Math.round(snrDb * 10) / 10,
    bodyBytes: body.length,
    capacityBytes: cap,
    compressed,
    encrypted,
    bpc,
  };
}

/** Fast inspection (<1 ms) of 16-bit PCM audio samples for an SU-STEGO-1 header. */
export function inspectPcm16Header(stego: StegoEngine, samples: Int16Array): StegoHeader | null {
  if (samples.length < 512) return null;
  const raw = stego.extractHdrPcm16(samples);
  return parseHeader32(stego, raw, samples.length);
}

/** Extract & authenticate/decrypt a hidden payload from 16-bit PCM audio samples. */
export function extractFromPcm16(
  stego: StegoEngine,
  sodium: StreamCrypto | null,
  samples: Int16Array,
  password = '',
): ExtractedSecret {
  const header = inspectPcm16Header(stego, samples);
  if (!header) {
    throw new Error('No hidden SuperUtils message was found in this WAV audio file.');
  }
  const body = stego.extractBodyPcm16(samples, header.raw, header.bodyLen, header.bpc);
  return decodeEnvelope(stego, sodium, header, body, password);
}

/* =========================================================================
 * LOSSLESS 16-BIT PCM WAV READER / WRITER (zero float rounding drift)
 * ========================================================================= */

export interface WavPcm16 {
  samples: Int16Array; // interleaved L,R,L,R...
  sampleRate: number;
  channels: number;
}

export function isWavHeader(bytes: Uint8Array): boolean {
  return bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && // RIFF
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45;  // WAVE
}

/** Parse a 16-bit PCM RIFF/WAVE buffer bit-for-bit without float conversion. Returns null if not 16-bit PCM WAV. */
export function parseWavPcm16(bytes: Uint8Array): WavPcm16 | null {
  if (!isWavHeader(bytes) || bytes.length < 44) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 12;
  let audioFmt = 0, channels = 0, sampleRate = 0, bitsPerSample = 0;
  let dataOff = -1, dataLen = 0;

  while (off + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
    const sz = dv.getUint32(off + 4, true);
    const chunkStart = off + 8;
    if (id === 'fmt ' && sz >= 16 && chunkStart + 16 <= bytes.length) {
      audioFmt = dv.getUint16(chunkStart, true);
      channels = dv.getUint16(chunkStart + 2, true);
      sampleRate = dv.getUint32(chunkStart + 4, true);
      bitsPerSample = dv.getUint16(chunkStart + 14, true);
    } else if (id === 'data' && chunkStart <= bytes.length) {
      dataOff = chunkStart;
      dataLen = Math.min(sz, bytes.length - chunkStart);
    }
    off = chunkStart + sz + (sz & 1);
  }

  if (audioFmt !== 1 || bitsPerSample !== 16 || channels < 1 || sampleRate < 1 || dataOff < 0 || dataLen < 2) {
    return null;
  }
  const count = Math.floor(dataLen / 2);
  const samples = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = dv.getInt16(dataOff + i * 2, true);
  }
  return { samples, sampleRate, channels };
}

/** Encode interleaved 16-bit signed PCM samples into a bit-exact 44-byte-header RIFF/WAVE buffer. */
export function encodeWavPcm16(samples: Int16Array, sampleRate: number, channels: number): Uint8Array {
  const dataLen = samples.length * 2;
  const out = new Uint8Array(44 + dataLen);
  const dv = new DataView(out.buffer);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  dv.setUint32(4, 36 + dataLen, true);
  out.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  out.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt 
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, channels, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * channels * 2, true);
  dv.setUint16(32, channels * 2, true);
  dv.setUint16(34, 16, true);
  out.set([0x64, 0x61, 0x74, 0x61], 36); // data
  dv.setUint32(40, dataLen, true);
  for (let i = 0; i < samples.length; i++) {
    dv.setInt16(44 + i * 2, samples[i], true);
  }
  return out;
}

/** Interleave planar Float32 channels [-1, 1] into 16-bit signed PCM (used when converting MP3/OGG/FLAC cover to WAV). */
export function floatChannelsToPcm16(channels: Float32Array[]): Int16Array {
  const ch = channels.length;
  const frames = channels[0]?.length || 0;
  const out = new Int16Array(frames * ch);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i]));
      out[i * ch + c] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    }
  }
  return out;
}

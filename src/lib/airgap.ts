// Air-Gap File Transfer core (potentials #105 — Everyday, PC + mobile).
// Pure zero-DOM RFC 9285 Base45 codec (QR Alphanumeric charset for ~33% higher QR density than Base64),
// IEEE 802.3 CRC-32, fflate-compressed binary file envelope with SHA-256 integrity verification,
// and RFC 6330 RaptorQ fountain stream encoder & stateful loss-tolerant receiver.
import { deflateSync, inflateSync } from 'fflate';
import type { RaptorQModule } from '../wasm/raptorq';

export const AIRGAP_PREFIX = 'AG1:';
export const MAX_AIRGAP_BYTES = 512 * 1024; // 512 KB practical optical transfer ceiling

export type AirgapDensityId = 'easy' | 'balanced' | 'fast';

export interface AirgapDensitySpec {
  id: AirgapDensityId;
  label: string;
  mtu: number;              // RaptorQ symbol payload bytes per QR frame
  ec: 'L' | 'M';            // QR error correction level
  hint: string;
}

export const AIRGAP_DENSITIES: Record<AirgapDensityId, AirgapDensitySpec> = {
  easy:     { id: 'easy',     label: 'Easy scan (120 B)', mtu: 120, ec: 'M', hint: 'Larger QR blocks — easiest for shaky phones or dim screens' },
  balanced: { id: 'balanced', label: 'Balanced (220 B)',  mtu: 220, ec: 'L', hint: 'Best balance of speed and camera reliability' },
  fast:     { id: 'fast',     label: 'High speed (360 B)', mtu: 360, ec: 'L', hint: 'Dense QR — best on large sharp monitors' },
};

// =========================================================================
// RFC 9285 BASE45 (pure QR Alphanumeric charset: 0-9 A-Z space $ % * + - . / :)
// =========================================================================
const B45_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const B45_MAP = new Int8Array(128).fill(-1);
for (let i = 0; i < B45_CHARS.length; i++) B45_MAP[B45_CHARS.charCodeAt(i)] = i;

export function encodeBase45(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      const v = (bytes[i] << 8) | bytes[i + 1];
      const e = Math.floor(v / 2025);
      const rem = v - e * 2025;
      const d = Math.floor(rem / 45);
      const c = rem - d * 45;
      parts.push(B45_CHARS[c] + B45_CHARS[d] + B45_CHARS[e]);
    } else {
      const v = bytes[i];
      const d = Math.floor(v / 45);
      const c = v - d * 45;
      parts.push(B45_CHARS[c] + B45_CHARS[d]);
    }
  }
  return parts.join('');
}

export function decodeBase45(str: string): Uint8Array {
  const len = str.length;
  if (len % 3 === 1) throw new Error('Invalid Base45 length.');
  const out: number[] = [];
  for (let i = 0; i < len; ) {
    if (i + 2 < len) {
      const c = str.charCodeAt(i) < 128 ? B45_MAP[str.charCodeAt(i)] : -1;
      const d = str.charCodeAt(i + 1) < 128 ? B45_MAP[str.charCodeAt(i + 1)] : -1;
      const e = str.charCodeAt(i + 2) < 128 ? B45_MAP[str.charCodeAt(i + 2)] : -1;
      if (c < 0 || d < 0 || e < 0) throw new Error('Invalid Base45 character.');
      const v = c + d * 45 + e * 2025;
      if (v > 0xffff) throw new Error('Base45 value out of 16-bit range.');
      out.push(v >> 8, v & 0xff);
      i += 3;
    } else {
      const c = str.charCodeAt(i) < 128 ? B45_MAP[str.charCodeAt(i)] : -1;
      const d = str.charCodeAt(i + 1) < 128 ? B45_MAP[str.charCodeAt(i + 1)] : -1;
      if (c < 0 || d < 0) throw new Error('Invalid Base45 character.');
      const v = c + d * 45;
      if (v > 0xff) throw new Error('Base45 byte out of 8-bit range.');
      out.push(v);
      i += 2;
    }
  }
  return new Uint8Array(out);
}

// =========================================================================
// IEEE 802.3 CRC-32 & SHA-256
// =========================================================================
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}

export function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export async function sha256Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return new Uint8Array(digest);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// =========================================================================
// SELF-CONTAINED BINARY FILE ENVELOPE (with optional fflate deflate + SHA-256)
// Header: "AG1\0"(4) | flags(1: bit0=deflated) | nameLen(2) | mimeLen(2) | origSize(4) | sha256(32) = 45 B
// =========================================================================
const te = new TextEncoder();
const td = new TextDecoder('utf-8', { fatal: false });

export interface AirgapFilePayload {
  filename: string;
  mime: string;
  bytes: Uint8Array;
  compressed: boolean;
  sha256Hex: string;
}

export async function packAirgapEnvelope(
  bytes: Uint8Array,
  filename: string,
  mime = 'application/octet-stream',
): Promise<{ envelope: Uint8Array; compressed: boolean; sha256Hex: string }> {
  if (bytes.length > MAX_AIRGAP_BYTES) {
    throw new Error(`File is too large for optical QR transfer (max ${Math.round(MAX_AIRGAP_BYTES / 1024)} KB — use Phone ⇄ PC Beam over Wi-Fi for larger files).`);
  }
  const sha = await sha256Bytes(bytes);
  const nameB = te.encode((filename || 'transfer.bin').slice(0, 200));
  const mimeB = te.encode((mime || 'application/octet-stream').slice(0, 120));

  let body = bytes;
  let compressed = false;
  if (bytes.length >= 64) {
    try {
      const def = deflateSync(bytes, { level: 6 });
      if (def.length + 8 < bytes.length) {
        body = def;
        compressed = true;
      }
    } catch { /* keep raw */ }
  }

  const out = new Uint8Array(45 + nameB.length + mimeB.length + body.length);
  const dv = new DataView(out.buffer);
  out[0] = 0x41; out[1] = 0x47; out[2] = 0x31; out[3] = 0x00; // "AG1\0"
  out[4] = compressed ? 1 : 0;
  dv.setUint16(5, nameB.length, false);
  dv.setUint16(7, mimeB.length, false);
  dv.setUint32(9, bytes.length, false);
  out.set(sha, 13);
  out.set(nameB, 45);
  out.set(mimeB, 45 + nameB.length);
  out.set(body, 45 + nameB.length + mimeB.length);

  return { envelope: out, compressed, sha256Hex: bytesToHex(sha) };
}

export async function unpackAirgapEnvelope(envelope: Uint8Array): Promise<AirgapFilePayload> {
  if (envelope.length < 45) throw new Error('Air-gap envelope is truncated.');
  if (envelope[0] !== 0x41 || envelope[1] !== 0x47 || envelope[2] !== 0x31 || envelope[3] !== 0x00) {
    throw new Error('Invalid air-gap envelope magic.');
  }
  const dv = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength);
  const compressed = (envelope[4] & 1) !== 0;
  const nameLen = dv.getUint16(5, false);
  const mimeLen = dv.getUint16(7, false);
  const origSize = dv.getUint32(9, false);
  const expectedSha = envelope.subarray(13, 45);
  const bodyStart = 45 + nameLen + mimeLen;
  if (bodyStart > envelope.length) throw new Error('Corrupt air-gap envelope header.');

  const filename = td.decode(envelope.subarray(45, 45 + nameLen)) || 'transfer.bin';
  const mime = td.decode(envelope.subarray(45 + nameLen, bodyStart)) || 'application/octet-stream';
  const rawBody = envelope.subarray(bodyStart);

  let bytes: Uint8Array;
  if (compressed) {
    try {
      bytes = inflateSync(rawBody);
    } catch {
      throw new Error('Could not decompress air-gap payload.');
    }
  } else {
    bytes = rawBody.slice();
  }

  if (bytes.length !== origSize) {
    throw new Error(`Payload size mismatch (expected ${origSize} B, got ${bytes.length} B).`);
  }
  const actualSha = await sha256Bytes(bytes);
  for (let i = 0; i < 32; i++) {
    if (actualSha[i] !== expectedSha[i]) {
      throw new Error('SHA-256 verification failed — received data did not match sender checksum.');
    }
  }

  return { filename, mime, bytes, compressed, sha256Hex: bytesToHex(actualSha) };
}

// =========================================================================
// OPTICAL FRAME WIRE FORMAT
// Binary: transferId(4B) | transferLen(4B) | mtu(2B) | crc32(4B) | raptorqPacket(...)
// Text:   "AG1:" + Base45(binary)
// =========================================================================
export interface ParsedAirgapFrame {
  transferId: number;
  transferLen: number;
  mtu: number;
  packet: Uint8Array;
  sbn: number; // RaptorQ source block number (byte 0 of packet)
  esi: number; // RaptorQ encoding symbol id (bytes 1..3 big-endian)
}

export function encodeAirgapFrame(
  transferId: number,
  transferLen: number,
  mtu: number,
  packet: Uint8Array,
): string {
  const buf = new Uint8Array(14 + packet.length);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, transferId >>> 0, false);
  dv.setUint32(4, transferLen >>> 0, false);
  dv.setUint16(8, mtu & 0xffff, false);
  buf.set(packet, 14);
  // CRC covers header[0..9] + packet[14..]
  const crcInput = new Uint8Array(10 + packet.length);
  crcInput.set(buf.subarray(0, 10), 0);
  crcInput.set(packet, 10);
  dv.setUint32(10, crc32(crcInput), false);
  return AIRGAP_PREFIX + encodeBase45(buf);
}

export function decodeAirgapFrame(text: string): ParsedAirgapFrame {
  const trimmed = text.trim();
  if (!trimmed.startsWith(AIRGAP_PREFIX)) {
    throw new Error('Not an Air-Gap transfer frame (missing AG1: prefix).');
  }
  const buf = decodeBase45(trimmed.slice(AIRGAP_PREFIX.length));
  if (buf.length < 18) throw new Error('Air-Gap frame too short.');
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const transferId = dv.getUint32(0, false);
  const transferLen = dv.getUint32(4, false);
  const mtu = dv.getUint16(8, false);
  const expectedCrc = dv.getUint32(10, false);
  const packet = buf.slice(14);

  const crcInput = new Uint8Array(10 + packet.length);
  crcInput.set(buf.subarray(0, 10), 0);
  crcInput.set(packet, 10);
  if (crc32(crcInput) !== expectedCrc) {
    throw new Error('Frame CRC-32 checksum mismatch.');
  }
  if (transferLen === 0 || mtu === 0 || packet.length < 4) {
    throw new Error('Malformed Air-Gap frame metadata.');
  }
  const sbn = packet[0];
  const esi = (packet[1] << 16) | (packet[2] << 8) | packet[3];
  return { transferId, transferLen, mtu, packet, sbn, esi };
}

// =========================================================================
// RAPTORQ FOUNTAIN STREAM BUILDER & STATEFUL RECEIVER
// =========================================================================
export interface AirgapStream {
  transferId: number;
  transferIdHex: string;
  transferLen: number;
  origSize: number;
  compressed: boolean;
  sha256Hex: string;
  filename: string;
  mime: string;
  mtu: number;
  ec: 'L' | 'M';
  sourceBlocks: number;
  repairBlocks: number;
  frames: string[];
}

export async function createAirgapStream(
  rq: RaptorQModule,
  bytes: Uint8Array,
  filename: string,
  mime: string,
  density: AirgapDensityId = 'balanced',
  repairRatio = 1.0,
): Promise<AirgapStream> {
  const spec = AIRGAP_DENSITIES[density];
  const { envelope, compressed, sha256Hex } = await packAirgapEnvelope(bytes, filename, mime);

  const mtu = spec.mtu;
  const sourceBlocks = Math.max(1, Math.ceil(envelope.length / mtu));
  const repairPerBlock = Math.max(6, Math.min(250, Math.ceil(sourceBlocks * repairRatio)));

  // Deterministic-length 32-bit transfer ID (random per send session)
  const idArr = new Uint32Array(1);
  crypto.getRandomValues(idArr);
  const transferId = (idArr[0] >>> 0) || 0x13572468;

  const enc = rq.Encoder.with_defaults(envelope, mtu);
  let packets: Uint8Array[];
  try {
    packets = enc.encode(repairPerBlock);
  } finally {
    enc.free();
  }

  const frames = packets.map((pkt) => encodeAirgapFrame(transferId, envelope.length, mtu, pkt));
  return {
    transferId,
    transferIdHex: transferId.toString(16).padStart(8, '0').toUpperCase(),
    transferLen: envelope.length,
    origSize: bytes.length,
    compressed,
    sha256Hex,
    filename,
    mime,
    mtu,
    ec: spec.ec,
    sourceBlocks,
    repairBlocks: Math.max(0, frames.length - sourceBlocks),
    frames,
  };
}

export interface ReceiverProgress {
  transferIdHex: string;
  transferLen: number;
  mtu: number;
  sourceBlocks: number;
  uniquePackets: number;
  sourceSeen: number;
  repairSeen: number;
  duplicates: number;
  seenIds: Set<number>;
  complete: boolean;
}

export class AirgapReceiver {
  private rq: RaptorQModule;
  private decoder: InstanceType<RaptorQModule['Decoder']> | null = null;
  private transferId: number | null = null;
  private transferLen = 0;
  private mtu = 0;
  private sourceBlocks = 0;
  private seen = new Set<number>();
  private sourceSeen = 0;
  private repairSeen = 0;
  private duplicates = 0;
  private completedPayload: AirgapFilePayload | null = null;

  constructor(rq: RaptorQModule) {
    this.rq = rq;
  }

  reset(): void {
    if (this.decoder) {
      try { this.decoder.free(); } catch { /* ignore */ }
      this.decoder = null;
    }
    this.transferId = null;
    this.transferLen = 0;
    this.mtu = 0;
    this.sourceBlocks = 0;
    this.seen.clear();
    this.sourceSeen = 0;
    this.repairSeen = 0;
    this.duplicates = 0;
    this.completedPayload = null;
  }

  getProgress(): ReceiverProgress | null {
    if (this.transferId === null) return null;
    return {
      transferIdHex: this.transferId.toString(16).padStart(8, '0').toUpperCase(),
      transferLen: this.transferLen,
      mtu: this.mtu,
      sourceBlocks: this.sourceBlocks,
      uniquePackets: this.seen.size,
      sourceSeen: this.sourceSeen,
      repairSeen: this.repairSeen,
      duplicates: this.duplicates,
      seenIds: new Set(this.seen),
      complete: this.completedPayload !== null,
    };
  }

  async feedText(frameText: string): Promise<{
    accepted: boolean;
    duplicate?: boolean;
    wrongTransfer?: boolean;
    progress: ReceiverProgress | null;
    completed?: AirgapFilePayload;
  }> {
    if (this.completedPayload) {
      return { accepted: false, duplicate: true, progress: this.getProgress(), completed: this.completedPayload };
    }
    const parsed = decodeAirgapFrame(frameText);
    if (this.transferId === null) {
      this.transferId = parsed.transferId;
      this.transferLen = parsed.transferLen;
      this.mtu = parsed.mtu;
      this.sourceBlocks = Math.max(1, Math.ceil(parsed.transferLen / parsed.mtu));
      this.decoder = this.rq.Decoder.with_defaults(BigInt(parsed.transferLen), parsed.mtu);
    } else if (this.transferId !== parsed.transferId) {
      return { accepted: false, wrongTransfer: true, progress: this.getProgress() };
    }

    const key = (parsed.sbn << 24) | (parsed.esi & 0xffffff);
    if (this.seen.has(key)) {
      this.duplicates++;
      return { accepted: false, duplicate: true, progress: this.getProgress() };
    }
    this.seen.add(key);
    if (parsed.esi < this.sourceBlocks) this.sourceSeen++;
    else this.repairSeen++;

    const raw = this.decoder!.decode(parsed.packet);
    if (raw) {
      try { this.decoder!.free(); } catch { /* ignore */ }
      this.decoder = null;
      const payload = await unpackAirgapEnvelope(raw);
      this.completedPayload = payload;
      return { accepted: true, progress: this.getProgress(), completed: payload };
    }
    return { accepted: true, progress: this.getProgress() };
  }
}

export function isLikelyText(mime: string, bytes: Uint8Array): boolean {
  if (/^text\/|json|xml|svg|javascript|yaml|csv/i.test(mime)) return true;
  if (bytes.length === 0 || bytes.length > 65536) return false;
  let bad = 0;
  const check = Math.min(bytes.length, 512);
  for (let i = 0; i < check; i++) {
    const b = bytes[i];
    if (b === 0 || (b < 9) || (b > 13 && b < 32)) bad++;
  }
  return bad === 0;
}

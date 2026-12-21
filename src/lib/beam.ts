// Phone ⇄ PC Beam core (potentials #79 — Everyday, PC + mobile).
// Pure serverless WebRTC DataChannel signaling codec (SDP minifier + fflate deflate + Base64URL → ~200-char QR payload)
// and binary chunked file-transfer framing with SHA-256 verification.
// Zero external signaling/STUN/TURN servers: pure LAN / Wi-Fi peer-to-peer WebRTC DataChannels.
import { deflateSync, inflateSync } from 'fflate';

export const CHUNK_SIZE = 16 * 1024; // 16 KiB: universally safe across Chrome, Firefox, and Safari SCTP
export const SIGNAL_PREFIX_OFFER = 'B1O:';
export const SIGNAL_PREFIX_ANSWER = 'B1A:';

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder('utf-8', { fatal: false });

export interface CompactCandidate {
  /** IPv4, IPv6, or mDNS `.local` address */
  ip: string;
  port: number;
  proto: 'udp' | 'tcp';
  typ: 'host' | 'srflx' | 'prflx' | 'relay';
  prio: number;
  tcptype?: string;
}

export interface CompactSignal {
  type: 'offer' | 'answer';
  ufrag: string;
  pwd: string;
  /** Colon-separated uppercase SHA-256 fingerprint (32 bytes = 95 chars) */
  fingerprint: string;
  setup: 'actpass' | 'active' | 'passive';
  candidates: CompactCandidate[];
}

function toBase64Url(b: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < b.length; i++) bin += String.fromCharCode(b[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const clean = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const bin = atob(clean + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  if (clean.length !== 64) throw new Error('Expected 32-byte SHA-256 DTLS fingerprint.');
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToFingerprint(b: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < b.length; i++) parts.push(b[i].toString(16).padStart(2, '0').toUpperCase());
  return parts.join(':');
}

/** Extract minimal DataChannel-only fields + ICE candidates from a browser WebRTC SDP. */
export function extractCompactSignal(type: 'offer' | 'answer', sdp: string): CompactSignal {
  const lines = sdp.replace(/\r\n?/g, '\n').split('\n');
  let ufrag = '', pwd = '', fingerprint = '';
  let setup: 'actpass' | 'active' | 'passive' = type === 'offer' ? 'actpass' : 'active';
  const candidates: CompactCandidate[] = [];
  const seenCand = new Set<string>();

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('a=ice-ufrag:')) ufrag = line.slice('a=ice-ufrag:'.length).trim();
    else if (line.startsWith('a=ice-pwd:')) pwd = line.slice('a=ice-pwd:'.length).trim();
    else if (line.startsWith('a=fingerprint:sha-256 ')) fingerprint = line.slice('a=fingerprint:sha-256 '.length).trim().toUpperCase();
    else if (line.startsWith('a=setup:')) {
      const sv = line.slice('a=setup:'.length).trim();
      if (sv === 'actpass' || sv === 'active' || sv === 'passive') setup = sv;
    } else if (line.startsWith('a=candidate:')) {
      // a=candidate:<foundation> <comp> <proto> <prio> <ip> <port> typ <type> ...
      const parts = line.slice('a=candidate:'.length).trim().split(/\s+/);
      if (parts.length >= 8 && parts[1] === '1' && parts[6] === 'typ') {
        const proto = parts[2].toLowerCase() === 'tcp' ? 'tcp' : 'udp';
        const prio = parseInt(parts[3], 10) || 2113937151;
        const ip = parts[4];
        const port = parseInt(parts[5], 10);
        const typ = (['host', 'srflx', 'prflx', 'relay'].includes(parts[7]) ? parts[7] : 'host') as CompactCandidate['typ'];
        let tcptype: string | undefined;
        const ti = parts.indexOf('tcptype');
        if (ti > 0 && parts[ti + 1]) tcptype = parts[ti + 1];
        if (!port || port <= 0 || port > 65535) continue;
        // Skip passive TCP port-9 dummy candidates unless nothing else exists
        if (proto === 'tcp' && port === 9) continue;
        const dedup = `${proto}:${ip}:${port}`;
        if (seenCand.has(dedup)) continue;
        seenCand.add(dedup);
        candidates.push({ ip, port, proto, typ, prio, tcptype });
      }
    }
  }

  if (!ufrag || !pwd || !fingerprint) {
    throw new Error('WebRTC SDP is missing required ICE or DTLS fingerprint lines.');
  }

  // Prefer UDP host candidates first, cap at 8 so QR code stays fast and easy to scan
  candidates.sort((a, b) => {
    const score = (c: CompactCandidate) => (c.proto === 'udp' ? 100 : 0) + (c.typ === 'host' ? 50 : 0) + (c.ip.includes('.') && !c.ip.endsWith('.local') ? 20 : 0);
    return score(b) - score(a) || b.prio - a.prio;
  });

  return { type, ufrag, pwd, fingerprint, setup, candidates: candidates.slice(0, 8) };
}

/** Compress a WebRTC offer or answer SDP into a short QR-friendly `B1O:…` / `B1A:…` string. */
export function encodeSignal(type: 'offer' | 'answer', sdp: string): string {
  const sig = extractCompactSignal(type, sdp);
  const setupCode = sig.setup === 'actpass' ? 'a' : sig.setup === 'passive' ? 'p' : 'c';
  const fpB64 = toBase64Url(hexToBytes(sig.fingerprint));
  const cArr = sig.candidates.map((c) => {
    const pCode = c.proto === 'tcp' ? 't' : 'u';
    const tCode = c.typ === 'host' ? 'h' : c.typ === 'srflx' ? 's' : c.typ === 'prflx' ? 'p' : 'r';
    return c.tcptype ? [c.ip, c.port, pCode, tCode, c.tcptype] : [c.ip, c.port, pCode, tCode];
  });
  const payload = JSON.stringify([sig.ufrag, sig.pwd, fpB64, setupCode, cArr]);
  const compressed = deflateSync(utf8Enc.encode(payload), { level: 9 });
  return `${type === 'offer' ? SIGNAL_PREFIX_OFFER : SIGNAL_PREFIX_ANSWER}${toBase64Url(compressed)}`;
}

/** Reconstruct a valid RFC 8866 / RFC 8841 WebRTC DataChannel SDP from a `CompactSignal`. */
export function reconstructSdp(sig: CompactSignal): string {
  const lines = [
    'v=0',
    'o=- 4611731400430051336 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=extmap-allow-mixed',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${sig.ufrag}`,
    `a=ice-pwd:${sig.pwd}`,
    'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${sig.fingerprint}`,
    `a=setup:${sig.setup}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
  ];
  sig.candidates.forEach((c, idx) => {
    const foundation = String(1000000 + idx);
    const prio = c.prio || (2113937151 - idx * 100);
    const extra = c.proto === 'tcp' ? ` tcptype ${c.tcptype || 'passive'}` : '';
    lines.push(`a=candidate:${foundation} 1 ${c.proto} ${prio} ${c.ip} ${c.port} typ ${c.typ}${extra} generation 0`);
  });
  lines.push('a=end-of-candidates');
  return `${lines.join('\r\n')}\r\n`;
}

/** Decode a `B1O:…` or `B1A:…` QR/text pairing code back into `{ type, sdp, signal }`. */
export function decodeSignal(code: string): { type: 'offer' | 'answer'; sdp: string; signal: CompactSignal } {
  const trimmed = code.trim();
  let type: 'offer' | 'answer';
  let body: string;
  if (trimmed.startsWith(SIGNAL_PREFIX_OFFER)) {
    type = 'offer';
    body = trimmed.slice(SIGNAL_PREFIX_OFFER.length);
  } else if (trimmed.startsWith(SIGNAL_PREFIX_ANSWER)) {
    type = 'answer';
    body = trimmed.slice(SIGNAL_PREFIX_ANSWER.length);
  } else {
    throw new Error('Not a valid Beam pairing code (must start with B1O: or B1A:).');
  }

  let parsed: any;
  try {
    const raw = inflateSync(fromBase64Url(body));
    parsed = JSON.parse(utf8Dec.decode(raw));
  } catch {
    throw new Error('Pairing code is corrupted or incomplete — scan or paste the full code again.');
  }

  if (!Array.isArray(parsed) || parsed.length < 5) {
    throw new Error('Invalid Beam pairing payload.');
  }
  const [ufrag, pwd, fpB64, setupCode, cArr] = parsed;
  if (typeof ufrag !== 'string' || typeof pwd !== 'string' || typeof fpB64 !== 'string' || !Array.isArray(cArr)) {
    throw new Error('Malformed fields inside Beam pairing payload.');
  }
  const fpBytes = fromBase64Url(fpB64);
  if (fpBytes.length !== 32) throw new Error('Invalid DTLS fingerprint length inside pairing code.');
  const fingerprint = bytesToFingerprint(fpBytes);
  const setup: CompactSignal['setup'] = setupCode === 'p' ? 'passive' : setupCode === 'c' ? 'active' : 'actpass';
  const candidates: CompactCandidate[] = cArr.map((row: any, idx: number) => {
    const [ip, port, pCode, tCode, tcptype] = row;
    return {
      ip: String(ip),
      port: Number(port),
      proto: pCode === 't' ? 'tcp' : 'udp',
      typ: tCode === 's' ? 'srflx' : tCode === 'p' ? 'prflx' : tCode === 'r' ? 'relay' : 'host',
      prio: 2113937151 - idx * 100,
      tcptype: tcptype ? String(tcptype) : undefined,
    };
  });

  const signal: CompactSignal = { type, ufrag, pwd, fingerprint, setup, candidates };
  return { type, sdp: reconstructSdp(signal), signal };
}

// ============================================================================
// Binary Chunk Framing & Control Messages for WebRTC DataChannel
// ============================================================================

export type ControlMessage =
  | { t: 'hello'; name: string }
  | { t: 'text'; id: string; text: string; ts: number }
  | { t: 'file-start'; id: number; name: string; size: number; mime: string; chunks: number }
  | { t: 'file-end'; id: number; sha256: string }
  | { t: 'file-ack'; id: number; ok: boolean };

/** Pack a binary data chunk with an 8-byte header (`u32LE fileId`, `u32LE chunkIdx`). */
export function packBinaryChunk(fileId: number, chunkIdx: number, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, fileId >>> 0, true);
  dv.setUint32(4, chunkIdx >>> 0, true);
  out.set(payload, 8);
  return out;
}

/** Unpack an 8-byte-prefixed binary DataChannel frame. */
export function unpackBinaryChunk(buf: ArrayBuffer | Uint8Array): { fileId: number; chunkIdx: number; payload: Uint8Array } {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length < 8) throw new Error('Truncated Beam binary frame.');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  return {
    fileId: dv.getUint32(0, true),
    chunkIdx: dv.getUint32(4, true),
    payload: u8.subarray(8),
  };
}

/** Reassemble chunks into a single Uint8Array and verify total byte size. */
export function assembleChunks(chunks: Array<Uint8Array | undefined>, expectedSize: number): Uint8Array {
  const out = new Uint8Array(expectedSize);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (!c) throw new Error(`Missing chunk #${i} in file transfer.`);
    if (offset + c.length > expectedSize) throw new Error('Received file exceeds declared byte size.');
    out.set(c, offset);
    offset += c.length;
  }
  if (offset !== expectedSize) throw new Error(`Incomplete file transfer (${offset} of ${expectedSize} bytes received).`);
  return out;
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource));
  let s = '';
  for (let i = 0; i < digest.length; i++) s += digest[i].toString(16).padStart(2, '0');
  return s;
}

// Exhaustive unit tests for Phone ⇄ PC Beam (potentials #79):
// Verifies WebRTC SDP compaction & reconstruction (ICE ufrag/pwd, 32-byte SHA-256 DTLS fingerprint, setup role,
// UDP/TCP/IPv4/IPv6/mDNS candidates, passive port-9 filtering, candidate sorting & cap), fflate deflate+Base64URL
// B1O:/B1A: codec size & round-trip, malformed/truncated code rejection, binary chunk pack/unpack, multi-chunk
// file reassembly + missing/overflow/incomplete guards, and SHA-256 verification.

const SAMPLE_OFFER_SDP = [
  'v=0',
  'o=- 8123456789012345678 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'a=group:BUNDLE 0',
  'm=application 54321 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 192.168.1.42',
  'a=ice-ufrag:AbCd1234',
  'a=ice-pwd:SuperLongIcePasswordValue0123456789',
  'a=fingerprint:sha-256 00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:01:23:45:67:89:AB:CD:EF:FE:DC:BA:98:76:54:32:10',
  'a=setup:actpass',
  'a=mid:0',
  'a=sctp-port:5000',
  'a=candidate:1 1 tcp 1518280447 192.168.1.42 9 typ host tcptype active generation 0',
  'a=candidate:2 1 udp 2122260223 192.168.1.42 54321 typ host generation 0',
  'a=candidate:3 1 udp 2122194687 a1b2c3d4-e5f6-4789-abcd-ef0123456789.local 54322 typ host generation 0',
  'a=candidate:4 1 udp 2122129151 fe80::1 54323 typ host generation 0',
  'a=candidate:2 1 udp 2122260223 192.168.1.42 54321 typ host generation 0', // duplicate
  'a=candidate:5 1 tcp 1518214911 192.168.1.42 54324 typ host tcptype passive generation 0',
].join('\r\n') + '\r\n';

const SAMPLE_ANSWER_SDP = SAMPLE_OFFER_SDP
  .replace('a=setup:actpass', 'a=setup:active')
  .replace('a=ice-ufrag:AbCd1234', 'a=ice-ufrag:XyZ98765');

export default async (t, { load }) => {
  const bm = await load('/src/lib/beam.ts');

  // ---- 1. Offer & Answer SDP compaction + reconstruction ----
  const offerCode = bm.encodeSignal('offer', SAMPLE_OFFER_SDP);
  t.ok(offerCode.startsWith('B1O:'), 'offer code starts with B1O:');
  t.ok(offerCode.length < 320, `compressed offer code fits a low-density QR (${offerCode.length} chars)`);

  const decOffer = bm.decodeSignal(offerCode);
  t.eq(decOffer.type, 'offer', 'decoded type is offer');
  t.eq(decOffer.signal.ufrag, 'AbCd1234', 'ufrag preserved');
  t.eq(decOffer.signal.pwd, 'SuperLongIcePasswordValue0123456789', 'ice-pwd preserved');
  t.eq(decOffer.signal.setup, 'actpass', 'setup actpass preserved');
  t.eq(decOffer.signal.fingerprint, '00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:01:23:45:67:89:AB:CD:EF:FE:DC:BA:98:76:54:32:10', '32-byte SHA-256 fingerprint preserved exactly');
  t.eq(decOffer.signal.candidates.length, 4, 'deduped & skipped dummy port-9 TCP candidate (4 kept)');
  t.eq(decOffer.signal.candidates[0].ip, '192.168.1.42', 'UDP IPv4 LAN host candidate prioritized first');
  t.eq(decOffer.signal.candidates[0].proto, 'udp', 'UDP candidate first');
  t.ok(decOffer.sdp.includes('m=application 9 UDP/DTLS/SCTP webrtc-datachannel'), 'reconstructed SDP has DataChannel media line');
  t.ok(decOffer.sdp.includes('a=sctp-port:5000') && decOffer.sdp.includes('a=end-of-candidates'), 'reconstructed SDP has SCTP port and end-of-candidates');
  t.ok(decOffer.sdp.includes('tcptype passive'), 'TCP candidate preserves tcptype');

  const ansCode = bm.encodeSignal('answer', SAMPLE_ANSWER_SDP);
  t.ok(ansCode.startsWith('B1A:'), 'answer code starts with B1A:');
  const decAns = bm.decodeSignal(`  ${ansCode} \n `);
  t.eq(decAns.type, 'answer', 'decoded type is answer (trimmed)');
  t.eq(decAns.signal.setup, 'active', 'setup active preserved');
  t.eq(decAns.signal.ufrag, 'XyZ98765', 'answer ufrag preserved');

  // ---- 2. Malformed SDP & pairing code rejection ----
  const mustThrow = (fn, re, msg) => {
    let err = '';
    try { fn(); } catch (e) { err = e.message; }
    t.ok(re.test(err), `${msg} (got "${err}")`);
  };
  mustThrow(() => bm.encodeSignal('offer', 'v=0\r\ns=-\r\n'), /missing required ICE/i, 'incomplete SDP rejected');
  mustThrow(() => bm.decodeSignal('not-a-beam-code'), /must start with B1O: or B1A:/i, 'wrong prefix rejected');
  mustThrow(() => bm.decodeSignal('B1O:%%%corrupted%%%'), /corrupted or incomplete/i, 'corrupted payload rejected');
  mustThrow(() => bm.decodeSignal(offerCode.slice(0, 20)), /corrupted or incomplete/i, 'truncated code rejected');

  // ---- 3. Binary chunk framing & multi-chunk file assembly + SHA-256 ----
  const payload = Uint8Array.from({ length: 50_000 }, (_, i) => (i * 31 + 17) & 0xff);
  const totalChunks = Math.ceil(payload.length / bm.CHUNK_SIZE);
  t.eq(totalChunks, 4, '50,000 bytes splits into 4 × 16 KB chunks');

  const received = new Array(totalChunks);
  for (let i = 0; i < totalChunks; i++) {
    const slice = payload.subarray(i * bm.CHUNK_SIZE, Math.min(payload.length, (i + 1) * bm.CHUNK_SIZE));
    const frame = bm.packBinaryChunk(7, i, slice);
    t.eq(frame.length, 8 + slice.length, `chunk ${i} framed with 8-byte header`);
    const unpacked = bm.unpackBinaryChunk(frame.buffer);
    t.eq(unpacked.fileId, 7, `chunk ${i} fileId intact`);
    t.eq(unpacked.chunkIdx, i, `chunk ${i} index intact`);
    received[unpacked.chunkIdx] = unpacked.payload;
  }
  const rebuilt = bm.assembleChunks(received, payload.length);
  t.eq(await bm.sha256Hex(rebuilt), await bm.sha256Hex(payload), 'assembled multi-chunk file SHA-256 matches original byte-for-byte');

  // Edge cases: empty 0-byte assembly, truncated frame, missing chunk, size mismatch
  t.eq(bm.assembleChunks([], 0).length, 0, '0-byte file assembles cleanly');
  mustThrow(() => bm.unpackBinaryChunk(new Uint8Array(4)), /Truncated/i, 'short binary frame rejected');
  mustThrow(() => bm.assembleChunks([new Uint8Array(10), undefined], 20), /Missing chunk #1/i, 'missing chunk rejected');
  mustThrow(() => bm.assembleChunks([new Uint8Array(10)], 20), /Incomplete file transfer/i, 'short transfer rejected');
  mustThrow(() => bm.assembleChunks([new Uint8Array(25)], 20), /exceeds declared/i, 'oversized chunk rejected');
};

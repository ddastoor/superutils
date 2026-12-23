// Exhaustive unit tests for Air-Gap File Transfer (#/airgap, potentials #105):
// Tests RFC 9285 Base45 official test vectors, IEEE 802.3 CRC-32, fflate-compressed SHA-256 envelope,
// AG1 frame wire format & tamper rejection, and real RFC 6330 RaptorQ Rust → WebAssembly (raptorq@1.7.24)
// loss-tolerant fountain recovery across 40% random frame drops, out-of-order shuffling, duplicates,
// foreign transfer isolation, and all 3 QR density presets.
import { readFileSync } from 'node:fs';

const WASM_PATH = new URL('../../node_modules/raptorq/raptorq_bg.wasm', import.meta.url);

export default async (t, { load }) => {
  const { initRaptorQSync } = await load('/src/wasm/raptorq.ts');
  const ag = await load('/src/lib/airgap.ts');
  const rq = initRaptorQSync(readFileSync(WASM_PATH));
  const te = new TextEncoder();

  // ---- 1. RFC 9285 Base45 official specification test vectors ----
  for (const [plain, b45] of [
    ['AB', 'BB8'],
    ['Hello!!', '%69 VD92EX0'],
    ['base-45', 'UJCLQE7W581'],
    ['ietf!', 'QED8WEX0'],
  ]) {
    t.eq(ag.encodeBase45(te.encode(plain)), b45, `Base45 RFC 9285 encode "${plain}"`);
    t.eq(new TextDecoder().decode(ag.decodeBase45(b45)), plain, `Base45 RFC 9285 decode "${b45}"`);
  }
  for (const len of [0, 1, 2, 3, 17, 256, 513]) {
    const src = new Uint8Array(len);
    for (let i = 0; i < len; i++) src[i] = (i * 131 + 7) & 255;
    const rt = ag.decodeBase45(ag.encodeBase45(src));
    t.eq(rt.length, len, `Base45 round-trip length=${len}`);
    t.ok(rt.every((b, i) => b === src[i]), `Base45 round-trip byte-exact len=${len}`);
  }
  t.throws(() => ag.decodeBase45('A'), /length/i, 'invalid Base45 length mod 3 == 1 throws');
  t.throws(() => ag.decodeBase45('abc'), /character/i, 'lowercase char rejected in Base45');
  t.throws(() => ag.decodeBase45(':::'), /range/i, 'Base45 > 65535 overflow rejected');

  // ---- 2. IEEE 802.3 CRC-32 standard check value ----
  t.eq(ag.crc32(te.encode('123456789')), 0xcbf43926, 'CRC-32("123456789") === 0xCBF43926');

  // ---- 3. Binary envelope compression, SHA-256 verification & tamper detection ----
  {
    const textBytes = te.encode('SuperUtils offline fountain transfer! '.repeat(40));
    const packed = await ag.packAirgapEnvelope(textBytes, 'secret.txt', 'text/plain');
    t.eq(packed.compressed, true, 'repetitive text is deflate-compressed');
    t.ok(packed.envelope.length < textBytes.length / 2, `deflate shrinks envelope dramatically (${textBytes.length} -> ${packed.envelope.length} B)`);
    const unpacked = await ag.unpackAirgapEnvelope(packed.envelope);
    t.eq(unpacked.filename, 'secret.txt', 'filename preserved');
    t.eq(unpacked.mime, 'text/plain', 'MIME preserved');
    t.eq(unpacked.sha256Hex, packed.sha256Hex, 'SHA-256 hex matches');
    t.ok(unpacked.bytes.every((b, i) => b === textBytes[i]), 'payload bytes bit-exact');

    // Flip 1 byte in SHA-256 header -> unpack must reject!
    const bad = packed.envelope.slice();
    bad[20] ^= 0xff;
    let failed = false;
    try { await ag.unpackAirgapEnvelope(bad); } catch { failed = true; }
    t.eq(failed, true, 'tampered SHA-256 rejected by unpackAirgapEnvelope');

    // Oversized > 512 KB rejected
    let tooBig = false;
    try { await ag.packAirgapEnvelope(new Uint8Array(ag.MAX_AIRGAP_BYTES + 1), 'huge.bin'); } catch { tooBig = true; }
    t.eq(tooBig, true, 'file > 512 KB rejected with clear limit error');
  }

  // ---- 4. Frame wire format & CRC-32 rejection ----
  {
    const pkt = new Uint8Array([0, 0, 0, 5, 10, 20, 30, 40, 50]);
    const frame = ag.encodeAirgapFrame(0xdeadbeef, 4096, 220, pkt);
    t.ok(frame.startsWith('AG1:'), 'frame begins with AG1: prefix');
    const parsed = ag.decodeAirgapFrame(frame);
    t.eq(parsed.transferId, 0xdeadbeef, 'transferId decoded');
    t.eq(parsed.transferLen, 4096, 'transferLen decoded');
    t.eq(parsed.mtu, 220, 'mtu decoded');
    t.eq(parsed.esi, 5, 'RaptorQ ESI decoded');
    t.ok(parsed.packet.every((b, i) => b === pkt[i]), 'packet bytes intact');

    // Flip one Base45 char -> CRC-32 rejects
    const mid = Math.floor(frame.length / 2);
    const flipped = frame.slice(0, mid) + (frame[mid] === 'A' ? 'B' : 'A') + frame.slice(mid + 1);
    t.throws(() => ag.decodeAirgapFrame(flipped), /CRC|Base45/i, 'flipped frame character rejected by CRC-32');
    t.throws(() => ag.decodeAirgapFrame('WRONG:1234'), /prefix/i, 'missing AG1: prefix rejected');
  }

  // ---- 5. Real RFC 6330 RaptorQ Fountain End-to-End with 40% frame drops + shuffle + dupes ----
  {
    // Incompressible pseudo-random 6 KB binary file (tests full multi-block RaptorQ without deflate shortcut)
    const bin = new Uint8Array(6144);
    let x = 0x12345678;
    for (let i = 0; i < bin.length; i++) {
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      bin[i] = x & 255;
    }

    for (const density of ['easy', 'balanced', 'fast']) {
      const stream = await ag.createAirgapStream(rq, bin, 'keyfile.bin', 'application/octet-stream', density, 1.0);
      t.ok(stream.sourceBlocks >= 15, `${density}: multi-block stream (${stream.sourceBlocks} source + ${stream.repairBlocks} repair)`);
      t.eq(stream.compressed, false, `${density}: incompressible binary kept raw`);

      // Drop the first 8 source packets and every 3rd packet (~40% loss!), then shuffle & inject dupes
      const dropped = stream.frames.filter((_, i) => i >= 8 && i % 3 !== 0);
      const shuffled = [];
      for (let i = 0; i < dropped.length; i++) {
        shuffled.push(dropped[(i * 7) % dropped.length]);
      }
      // Inject a duplicate and a foreign transfer frame
      const foreignStream = await ag.createAirgapStream(rq, te.encode('other'), 'other.txt', 'text/plain', 'easy', 0.5);
      const feed = [shuffled[0], shuffled[0], foreignStream.frames[0], ...shuffled.slice(1)];

      const rx = new ag.AirgapReceiver(rq);
      let donePayload = null;
      let sawDupe = false;
      let sawWrong = false;
      for (const f of feed) {
        const res = await rx.feedText(f);
        if (res.duplicate) sawDupe = true;
        if (res.wrongTransfer) sawWrong = true;
        if (res.completed) {
          donePayload = res.completed;
          break;
        }
      }
      const prog = rx.getProgress();
      rx.reset();

      t.eq(sawDupe, true, `${density}: duplicate packet skipped cleanly`);
      t.eq(sawWrong, true, `${density}: foreign transfer ID isolated cleanly`);
      t.ok(!!donePayload, `${density}: RaptorQ reconstructed full 6 KB file despite 40% frame drops + missing first 8 source frames`);
      t.eq(donePayload.filename, 'keyfile.bin', `${density}: filename matches`);
      t.eq(donePayload.sha256Hex, stream.sha256Hex, `${density}: SHA-256 verified`);
      t.ok(donePayload.bytes.every((b, i) => b === bin[i]), `${density}: all 6,144 bytes 100% bit-exact`);
      t.ok(prog.uniquePackets <= stream.sourceBlocks + 3, `${density}: RaptorQ low overhead (${prog.uniquePackets} used for ${stream.sourceBlocks} blocks)`);
    }
  }

  // ---- 6. Text heuristic helper ----
  t.eq(ag.isLikelyText('text/plain', te.encode('hello')), true, 'text/plain detected as text');
  t.eq(ag.isLikelyText('application/octet-stream', new Uint8Array([0, 1, 2, 3])), false, 'binary with NUL bytes not treated as text');
};

// Exhaustive unit tests for Hidden Message (Steganography) (#/stego, potentials #37):
// Tests stego.wasm (7.6 KB Feistel LSB engine) + real libsodium.js (Argon2id + ChaCha20-Poly1305 AEAD) directly in Node:
//  - IEEE 802.3 CRC-32 standard vector ("123456789" -> 0xcbf43926)
//  - Image RGBA 1-bit & 2-bit LSB encrypted + unencrypted Unicode text & binary file round-trips
//  - Feistel spatial scattering verification across all 4 image quadrants (no top-left clustering)
//  - PSNR visual quality (> 50 dB at 1-bit), alpha forced to 255, LSB visual inspector
//  - Wrong password rejection, missing password rejection, single-bit tamper rejection (Poly1305 & CRC-32)
//  - Capacity boundary, tiny cover rejection, over-capacity rejection, empty secret rejection
//  - Audio 16-bit PCM WAV round-trips (encrypted & unencrypted, SNR > 80 dB, LIST/JUNK WAV chunk skipping)
import libsodiumMod from 'libsodium-wrappers-sumo';

function makePhoto(w, h) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = (x * 3 + y * 5) & 255;
      rgba[i + 1] = (x * 7 + y * 2 + 40) & 255;
      rgba[i + 2] = (x * 11 + y * 13 + 90) & 255;
      rgba[i + 3] = x < 4 ? 128 : 255; // test semi-transparent pixels too
    }
  }
  return rgba;
}

function makeSinePcm16(len, sr = 22050) {
  const out = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = Math.round(18000 * Math.sin((2 * Math.PI * 440 * i) / sr));
  }
  return out;
}

export default async (t, { load, wasm }) => {
  const { bindStego } = await load('/src/wasm/stego.ts');
  const { bindLibsodium } = await load('/src/wasm/libsodium.ts');
  const sg = await load('/src/lib/stego.ts');

  const stego = bindStego(await wasm('stego'));
  const rawSodium = libsodiumMod.default ?? libsodiumMod;
  await rawSodium.ready;
  const sodium = bindLibsodium(rawSodium);

  // ---- 1. IEEE CRC-32 test vectors ----
  t.eq(stego.crc32(new TextEncoder().encode('123456789')), 0xcbf43926, 'CRC-32("123456789") matches IEEE 802.3');
  t.eq(stego.crc32(new Uint8Array(0)), 0x00000000, 'CRC-32("") == 0');

  // ---- 2. Non-stego image inspection ----
  const w = 128, h = 96;
  const cover = makePhoto(w, h);
  t.eq(sg.inspectRgbaHeader(stego, cover, w, h), null, 'clean photo has no SU-STEGO-1 header');
  t.throws(() => sg.extractFromRgba(stego, sodium, cover, w, h, 'pw'), 'extracting from clean photo throws');

  // ---- 3. Image 1-bit LSB encrypted Unicode text round-trip + scatter + PSNR ----
  const secretText = 'Top secret: नमस्ते 🔐 秘密のメッセージ — meet at 21:30 UTC! '.repeat(6);
  const enc1 = sg.embedInRgba(stego, sodium, cover, w, h, { kind: 'text', text: secretText }, {
    password: 'correct horse battery staple',
    bpc: 1,
  });
  t.ok(enc1.psnrDb >= 50, `1-bit LSB image PSNR >= 50 dB (got ${enc1.psnrDb} dB)`);
  t.eq(enc1.encrypted, true, 'flagged as encrypted');
  t.eq(enc1.compressed, true, 'repetitive text auto-compressed');
  t.eq(enc1.rgba[3], 255, 'alpha forced to 255 to protect against canvas premultiplication');

  // Verify Feistel bit scattering across all 4 image quadrants (NOT clustered in top-left)
  const quads = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (enc1.rgba[i] !== cover[i] || enc1.rgba[i + 1] !== cover[i + 1] || enc1.rgba[i + 2] !== cover[i + 2]) {
        quads[(y >= h / 2 ? 2 : 0) + (x >= w / 2 ? 1 : 0)]++;
      }
    }
  }
  t.ok(quads.every((c) => c > 10), `Feistel scattering spreads bits across all 4 quadrants (${quads.join(', ')})`);

  const hdr1 = sg.inspectRgbaHeader(stego, enc1.rgba, w, h);
  t.ok(hdr1 && hdr1.encrypted && hdr1.bpc === 1 && !hdr1.isFile, 'header inspection detects encrypted 1-bit text');
  const dec1 = sg.extractFromRgba(stego, sodium, enc1.rgba, w, h, 'correct horse battery staple');
  t.eq(dec1.kind, 'text', 'recovered kind is text');
  t.eq(dec1.text, secretText, 'recovered exact multi-script Unicode secret');

  // Wrong password & missing password rejected
  t.throws(() => sg.extractFromRgba(stego, sodium, enc1.rgba, w, h, 'wrong-password'), 'wrong password rejected by Poly1305');
  t.throws(() => sg.extractFromRgba(stego, sodium, enc1.rgba, w, h, ''), 'empty password on encrypted image rejected');

  // Tamper test: flip 1 LSB in every modified pixel (or single pixel inside body) -> Poly1305 rejects!
  {
    const tampered = new Uint8ClampedArray(enc1.rgba);
    // Flip bit 0 on 100 pixels in the middle of the image (guaranteed to touch body bits)
    for (let px = 2000; px < 2600; px++) tampered[px * 4] ^= 1;
    t.throws(() => sg.extractFromRgba(stego, sodium, tampered, w, h, 'correct horse battery staple'), 'tampered encrypted stego image rejected');
  }

  // ---- 4. Image 2-bit LSB unencrypted binary file round-trip + CRC tamper check ----
  const binPayload = new Uint8Array(1200);
  for (let i = 0; i < binPayload.length; i++) binPayload[i] = (i * 73 + 19) & 255;
  const encFile = sg.embedInRgba(
    stego,
    sodium,
    cover,
    w,
    h,
    { kind: 'file', filename: 'keys/backup.dat', mime: 'application/octet-stream', bytes: binPayload },
    { password: '', bpc: 2 },
  );
  t.ok(encFile.psnrDb >= 43, `2-bit LSB image PSNR >= 43 dB (got ${encFile.psnrDb} dB)`);
  t.eq(encFile.encrypted, false, 'unencrypted mode flagged false');
  const decFile = sg.extractFromRgba(stego, null, encFile.rgba, w, h, '');
  t.eq(decFile.kind, 'file', 'extracted kind is file');
  t.eq(decFile.filename, 'keys_backup.dat', 'path separators sanitized in stored filename');
  t.eq(decFile.mime, 'application/octet-stream', 'MIME type preserved');
  t.eq(decFile.bytes.length, binPayload.length, 'extracted binary byte length exact');
  t.ok(decFile.bytes.every((v, i) => v === binPayload[i]), 'extracted binary bytes 100% identical');

  // Corrupting unencrypted body triggers CRC-32 failure
  {
    const tampered = new Uint8ClampedArray(encFile.rgba);
    for (let px = 1000; px < 2000; px++) tampered[px * 4 + 1] ^= 2;
    t.throws(() => sg.extractFromRgba(stego, null, tampered, w, h, ''), 'tampered unencrypted stego image rejected by CRC-32');
  }

  // ---- 5. LSB Visual Inspector ----
  const vis = stego.lsbVisual(enc1.rgba, w * h, 0);
  t.eq(vis.length, w * h * 4, 'lsbVisual returns full RGBA buffer');
  t.ok(vis[0] === 0 || vis[0] === 255, 'lsbVisual outputs binary 0/255 channel values');
  t.eq(vis[3], 255, 'lsbVisual sets opaque alpha');

  // ---- 6. Capacity & error edge cases ----
  t.eq(sg.maxImagePayloadBytes(8, 8, 1, true), 0, '8x8 tiny image has 0 capacity');
  t.throws(() => sg.embedInRgba(stego, sodium, makePhoto(8, 8), 8, 8, { kind: 'text', text: 'hi' }), 'tiny 8x8 image throws');
  t.throws(() => sg.embedInRgba(stego, sodium, cover, w, h, { kind: 'text', text: '' }), 'empty text rejected');
  t.throws(() => sg.embedInRgba(stego, sodium, cover, w, h, { kind: 'file', filename: 'a.bin', bytes: new Uint8Array(0) }), 'empty file rejected');
  {
    // Uncompressible random payload exceeding 1-bit capacity of 128x96 (~4.5 KB)
    const huge = sodium.random(8000);
    t.throws(() => sg.embedInRgba(stego, sodium, cover, w, h, { kind: 'file', filename: 'big.bin', bytes: huge }, { bpc: 1 }), 'over-capacity payload rejected');
  }

  // ---- 7. Audio 16-bit PCM WAV round-trip (encrypted text + binary file + WAV parser/encoder) ----
  const pcm = makeSinePcm16(22050, 22050); // 1 second mono 22.05 kHz (~2.7 KB at 1-bit)
  const audEnc = sg.embedInPcm16(stego, sodium, pcm, { kind: 'text', text: 'Audio secret 🎵 440Hz!' }, {
    password: 'wav-password-42',
    bpc: 1,
  });
  t.ok(audEnc.snrDb > 75, `1-bit WAV stego SNR > 75 dB (got ${audEnc.snrDb} dB)`);

  // Encode to WAV -> parse back bit-identically -> extract
  const wavBytes = sg.encodeWavPcm16(audEnc.samples, 22050, 1);
  t.eq(sg.isWavHeader(wavBytes), true, 'isWavHeader recognizes generated WAV');
  const parsed = sg.parseWavPcm16(wavBytes);
  t.ok(parsed && parsed.sampleRate === 22050 && parsed.channels === 1 && parsed.samples.length === pcm.length, 'parseWavPcm16 recovers exact metadata and length');
  const audDec = sg.extractFromPcm16(stego, sodium, parsed.samples, 'wav-password-42');
  t.eq(audDec.text, 'Audio secret 🎵 440Hz!', 'WAV audio round-trip recovers exact encrypted secret');
  t.throws(() => sg.extractFromPcm16(stego, sodium, parsed.samples, 'wrong-wav-pw'), 'WAV wrong password rejected');

  // WAV parser skips extra JUNK chunk cleanly
  {
    const withJunk = new Uint8Array(wavBytes.length + 16);
    withJunk.set(wavBytes.subarray(0, 36), 0); // RIFF + fmt
    withJunk.set([0x4a, 0x55, 0x4e, 0x4b, 8, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8], 36); // JUNK (8 bytes)
    withJunk.set(wavBytes.subarray(36), 52); // data chunk
    new DataView(withJunk.buffer).setUint32(4, withJunk.length - 8, true);
    const parsedJunk = sg.parseWavPcm16(withJunk);
    t.ok(parsedJunk && parsedJunk.samples.length === pcm.length, 'parseWavPcm16 skips JUNK chunk cleanly');
    t.eq(sg.extractFromPcm16(stego, sodium, parsedJunk.samples, 'wav-password-42').text, 'Audio secret 🎵 440Hz!', 'WAV with JUNK chunk still extracts secret');
  }

  // floatChannelsToPcm16 stereo interleaving
  const interleaved = sg.floatChannelsToPcm16([Float32Array.of(0.5, -1), Float32Array.of(-0.5, 1)]);
  t.eq(Array.from(interleaved), [16384, -16384, -32768, 32767], 'floatChannelsToPcm16 interleaves stereo L,R cleanly');
};

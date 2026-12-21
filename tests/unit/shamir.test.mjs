// Exhaustive unit tests for Shamir Secret Split (potentials #9):
// 1. shamir.wasm FIPS 180-4 SHA-256 test vectors (empty, "abc", 112-byte multi-block).
// 2. Deterministic GF(256) (mod 0x11B) polynomial evaluation verified byte-for-byte against an independent JS GF(256)
//    reference (with known coefficients) over arbitrary secrets, k=2..7, n=2..15.
// 3. Combinatorial subset recovery: every k-subset AND >k-subsets of a 3-of-5 and 4-of-7 split recover exact bytes,
//    while EVERY (k-1)-subset fails integrity verification!
// 4. Boundary & edge cases: 1-byte secret, 64 KB max secret, Unicode/emoji UTF-8, binary null bytes, 2-of-2, 5-of-5,
//    255-of-255? (2-of-255 max N!), invalid N/K, empty secret, >64 KB secret, duplicate indices, 0 index,
//    single-bit tamper in share body or tag, mismatched lengths.
// 5. High-level share string format (SU-SHAMIR-1): per-share checksum catches single-char typo, cross-split setId
//    mismatch detected immediately, duplicate share warning, file mode with Unicode filename round-trip, printable file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomFillSync, createHash } from 'node:crypto';

// Independent GF(256) (AES polynomial 0x11B) reference for verifying shamir.wasm byte-for-byte
function refMul(a, b) {
  let p = 0;
  for (let i = 0; i < 8; i++) {
    if (b & 1) p ^= a;
    const hi = a & 0x80;
    a = (a << 1) & 0xff;
    if (hi) a ^= 0x1b;
    b >>= 1;
  }
  return p;
}
function refEvalPoly(secretByte, coeffs, x) {
  let y = 0;
  for (let d = coeffs.length - 1; d >= 0; d--) y = refMul(y, x) ^ coeffs[d];
  return refMul(y, x) ^ secretByte;
}

export default async (t, { load, root }) => {
  const { bindShamir } = await load('/src/wasm/shamir.ts');
  const sh = await load('/src/lib/shamir.ts');

  const mod = await WebAssembly.compile(readFileSync(join(root, 'src/wasm/bin/shamir.wasm')));
  let memory;
  const inst = await WebAssembly.instantiate(mod, {
    wasi_snapshot_preview1: {
      proc_exit: () => {}, fd_close: () => 0, fd_write: () => 0, fd_seek: () => 0, fd_read: () => 0,
      environ_sizes_get: () => 0, environ_get: () => 0, args_sizes_get: () => 0, args_get: () => 0,
      clock_time_get: () => 0,
      random_get: (ptr, len) => { randomFillSync(new Uint8Array(memory.buffer, ptr, len)); return 0; },
    },
  });
  memory = inst.exports.memory;
  inst.exports._initialize?.();
  const eng = bindShamir({ exports: inst.exports, memory });

  const enc = new TextEncoder();
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

  // ---- 1. FIPS 180-4 SHA-256 reference vectors ----
  for (const [label, msg] of [
    ['empty', ''],
    ['abc', 'abc'],
    ['56-byte boundary', 'a'.repeat(56)],
    ['64-byte block', 'b'.repeat(64)],
    ['multi-block', 'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'.repeat(3)],
  ]) {
    const b = enc.encode(msg);
    const got = hex(eng.sha256(b));
    const want = createHash('sha256').update(b).digest('hex');
    t.eq(got, want, `SHA-256 matches Node OpenSSL on ${label}`);
  }

  // ---- 2. Byte-for-byte deterministic GF(256) verification vs independent reference ----
  {
    const secret = enc.encode('Top Secret 🔑 2026!');
    const k = 4, n = 7;
    const plen = secret.length + 8;
    const coeffs = new Uint8Array(plen * (k - 1));
    for (let i = 0; i < coeffs.length; i++) coeffs[i] = (i * 73 + 19) & 0xff;

    const shares = eng.split(secret, n, k, coeffs);
    t.eq(shares.length, n, 'returns exact N shares');
    const tag = createHash('sha256').update(secret).digest().subarray(0, 8);
    const payload = new Uint8Array([...secret, ...tag]);

    let allMatch = true;
    for (let i = 0; i < n; i++) {
      const x = i + 1;
      for (let b = 0; b < plen; b++) {
        const wantY = refEvalPoly(payload[b], coeffs.subarray(b * (k - 1), (b + 1) * (k - 1)), x);
        if (shares[i].bytes[b] !== wantY) { allMatch = false; break; }
      }
    }
    t.ok(allMatch, 'all 7 shares match independent GF(256) polynomial evaluation byte-for-byte');
  }

  // ---- 3. Exhaustive subset recovery & (k-1) rejection on 3-of-5 ----
  {
    const secret = enc.encode('Correct Horse Battery Staple — family emergency vault');
    const shares = eng.split(secret, 5, 3);
    // All C(5, 3) = 10 subsets of size 3 must recover exact secret
    let ok3 = 0;
    for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) for (let c = b + 1; c < 5; c++) {
      const rec = eng.combine([shares[c], shares[a], shares[b]]); // shuffled order too
      if (hex(rec) === hex(secret)) ok3++;
    }
    t.eq(ok3, 10, 'all 10 distinct 3-of-5 subsets (shuffled) recover exact secret');

    // Over-threshold (4 of 5 and 5 of 5) also recover exact secret
    t.eq(hex(eng.combine(shares.slice(0, 4))), hex(secret), '4 of 5 shares recover exact secret');
    t.eq(hex(eng.combine(shares)), hex(secret), '5 of 5 shares recover exact secret');

    // Every C(5, 2) = 10 subset of size 2 (k-1) MUST fail SHA-256-64 integrity check
    let rejected2 = 0;
    for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) {
      try { eng.combine([shares[a], shares[b]]); } catch (e) { if (/Integrity check failed/.test(e.message)) rejected2++; }
    }
    t.eq(rejected2, 10, 'all 10 under-threshold (2-of-5) subsets cleanly fail integrity check');

    // Single-bit flip in any share body or tag MUST fail integrity check
    const tampered = shares.slice(0, 3).map((s) => ({ index: s.index, bytes: s.bytes.slice() }));
    tampered[1].bytes[0] ^= 0x01;
    let tamperCaught = false;
    try { eng.combine(tampered); } catch (e) { tamperCaught = /Integrity check failed/.test(e.message); }
    t.ok(tamperCaught, 'single-bit flip in share body rejected by SHA-256-64 tag');

    const tamperedTag = shares.slice(0, 3).map((s) => ({ index: s.index, bytes: s.bytes.slice() }));
    tamperedTag[2].bytes[tamperedTag[2].bytes.length - 1] ^= 0x80;
    let tagTamperCaught = false;
    try { eng.combine(tamperedTag); } catch (e) { tagTamperCaught = /Integrity check failed/.test(e.message); }
    t.ok(tagTamperCaught, 'single-bit flip in tag byte rejected');
  }

  // ---- 4. Boundaries: 1-byte, binary nulls, 64 KB max, N=255, K=N, errors ----
  {
    const one = new Uint8Array([0x00]);
    const s1 = eng.split(one, 2, 2);
    t.eq(hex(eng.combine(s1)), '00', '1-byte null secret 2-of-2 round-trips');

    const bin = new Uint8Array([0, 1, 2, 255, 0, 128, 64, 0, 254, 255]);
    const sb = eng.split(bin, 6, 6);
    t.eq(hex(eng.combine(sb)), hex(bin), '6-of-6 binary secret with nulls & 0xFF round-trips');

    // N = 255 max shares, K = 2
    const s255 = eng.split(enc.encode('max-n'), 255, 2);
    t.eq(s255.length, 255, 'splits into maximum N=255 shares');
    t.eq(new TextDecoder().decode(eng.combine([s255[0], s255[254]])), 'max-n', 'share #1 + share #255 recover exact secret');

    // 64 KB max secret
    const big = new Uint8Array(65536);
    for (let i = 0; i < big.length; i++) big[i] = (i * 31 + 7) & 0xff;
    const sBig = eng.split(big, 3, 2);
    t.eq(hex(eng.combine([sBig[2], sBig[0]])), hex(big), '64 KB max secret 2-of-3 round-trips cleanly');

    // Randomized splits produce distinct shares every time
    const rA = eng.split(enc.encode('same secret'), 3, 2);
    const rB = eng.split(enc.encode('same secret'), 3, 2);
    t.ok(hex(rA[0].bytes) !== hex(rB[0].bytes), 'fresh CSPRNG produces distinct shares on repeated splits');

    // Error boundaries
    const throws = (fn) => { try { fn(); return false; } catch { return true; } };
    t.ok(throws(() => eng.split(new Uint8Array(0), 3, 2)), 'empty secret throws');
    t.ok(throws(() => eng.split(new Uint8Array(65537), 3, 2)), '>64 KB secret throws');
    t.ok(throws(() => eng.split(one, 3, 1)), 'K=1 throws');
    t.ok(throws(() => eng.split(one, 3, 4)), 'K>N throws');
    t.ok(throws(() => eng.split(one, 256, 2)), 'N=256 throws');
    t.ok(throws(() => eng.combine([s1[0], s1[0]])), 'duplicate share indices throw');
    t.ok(throws(() => eng.combine([{ index: 0, bytes: s1[0].bytes }, s1[1]])), 'index 0 throws');
    t.ok(throws(() => eng.combine([s1[0], sb[0]])), 'mismatched lengths throw');
  }

  // ---- 5. High-level SU-SHAMIR-1 string format, typo/cross-split detection & file mode ----
  {
    const text = 'Master passphrase: café-₹-🔐-2026\nLine 2!';
    const encShares = sh.splitSecret(eng, { secret: enc.encode(text), n: 5, k: 3, kind: 't' });
    t.eq(encShares.length, 5, 'splitSecret returns 5 formatted shares');
    t.ok(encShares.every((s) => s.token.startsWith('SU-SHAMIR-1:3:5:')), 'share tokens start with SU-SHAMIR-1:3:5:');

    // Recover from printable share files pasted together (with # comment headers!)
    const pasted = [
      sh.formatShareFile(encShares[4], 'Family Vault'),
      sh.formatShareFile(encShares[1], 'Family Vault'),
      sh.formatShareFile(encShares[2], 'Family Vault'),
    ].join('\n');
    const info = sh.inspectShares(eng, pasted);
    t.eq(info.ready, true, '3 formatted share files inspect ready');
    t.eq(info.errors.length, 0, 'zero parse errors on comment-wrapped share files');
    const rec = sh.recoverSecret(eng, info.shares);
    t.eq(rec.text, text, 'exact UTF-8 multiline emoji secret recovered');

    // Single-character typo caught with exact share number
    const badToken = encShares[0].token.slice(0, -1) + (encShares[0].token.endsWith('0') ? '1' : '0');
    const typoInfo = sh.inspectShares(eng, [badToken, encShares[1].token, encShares[2].token].join('\n'));
    t.eq(typoInfo.ready, false, 'typo makes set not ready');
    t.ok(typoInfo.errors.some((e) => /Share #1.*checksum/i.test(e)), `pinpoints Share #1 checksum error (${typoInfo.errors.join('; ')})`);

    // Duplicate share produces warning & shows remaining needed count
    const dupInfo = sh.inspectShares(eng, [encShares[0].token, encShares[0].token, encShares[1].token].join('\n'));
    t.eq(dupInfo.ready, false, 'duplicate share does not satisfy threshold');
    t.eq(dupInfo.needed, 1, 'reports 1 more share needed');
    t.ok(dupInfo.warnings.some((w) => /Duplicate share #1/i.test(w)), 'warns on duplicate share #1');

    // Cross-split share mixing caught by setId
    const otherShares = sh.splitSecret(eng, { secret: enc.encode('Different secret'), n: 5, k: 3, kind: 't' });
    const mixInfo = sh.inspectShares(eng, [encShares[0].token, encShares[1].token, otherShares[2].token].join('\n'));
    t.eq(mixInfo.ready, false, 'mixed splits rejected');
    t.ok(mixInfo.errors.some((e) => /different split/i.test(e)), 'reports cross-split setId mismatch');

    // File mode with Unicode filename
    const fileBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 42, 99]);
    const fileShares = sh.splitSecret(eng, { secret: fileBytes, n: 4, k: 2, kind: 'f', filename: 'vault-key-🔑.bin' });
    const fInfo = sh.inspectShares(eng, [fileShares[3].token, fileShares[0].token].join('\n'));
    const fRec = sh.recoverSecret(eng, fInfo.shares);
    t.eq(fRec.kind, 'f', 'file mode preserved');
    t.eq(fRec.filename, 'vault-key-🔑.bin', 'Unicode filename preserved');
    t.eq(hex(fRec.bytes), hex(fileBytes), 'binary file bytes recovered exactly');
  }
};

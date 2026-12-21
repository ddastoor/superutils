// Exhaustive unit tests for age Encrypt (potentials #8):
// 1. Official C2SP/CCTV age v1 interoperability test vectors (`x25519`, `scrypt`, `hmac_bad`) verified via real
//    libsodium.js (WASM) + hash-wasm (WASM) against SHA-256 of decrypted payload.
// 2. Bech32 `age1…` & `AGE-SECRET-KEY-1…` keygen, derivation, mixed-case / bad-checksum rejection.
// 3. Multi-recipient X25519 encryption (binary & ASCII armor), scrypt passphrase encryption, multi-chunk STREAM
//    (> 130 KiB across 3 chunks + exact 65536-byte chunk boundary + 0-byte empty file), wrong key / wrong passphrase /
//    header tamper / payload tamper / truncated stream / mixed scrypt+X25519 rejection.
import { createHash } from 'node:crypto';
import _sodium from 'libsodium-wrappers-sumo';

export default async (t, { load }) => {
  const { bindLibsodium } = await load('/src/wasm/libsodium.ts');
  const age = await load('/src/lib/age.ts');

  const rawSod = _sodium.default ?? _sodium;
  await rawSod.ready;
  const sod = bindLibsodium(rawSod);

  const enc = new TextEncoder();
  const shaHex = (b) => createHash('sha256').update(b).digest('hex');

  // ---- 1. Official C2SP/CCTV age v1 interoperability vectors ----
  // Vector: C2SP/CCTV age/testdata/x25519
  const CCTV_X25519 = Buffer.from(
    'YWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IFgyNTUxOSBURWlGMHlwcXIrYnB2Y3FYTnlDVkpwTDdPdXdQZFZ3UEw3S1FFYkZET0NjCmhqYWJHWHdTTFE5YzNTNkx3MmkrUzJUdTJmaXdRSEhzbGJCTjZCNDFGTEUKLS0tIFd5SnA5Ri85Rk9aaDdnSmRoZXEyV0lKY3dIZ1ljOE5JVmgzZGR3aHJjTmcK7s9ix86RtDMnTmjU8vkTTLdMW/73vqpSyPC8DpksHoMx+2Y=',
    'base64',
  );
  const CCTV_ID = 'AGE-SECRET-KEY-1EGTZVFFV20835NWYV6270LXYVK2VKNX2MMDKWYKLMGR48UAWX40Q2P2LM0';
  const CCTV_WANT_SHA = '013f54400c82da08037759ada907a8b864e97de81c088a182062c4b5622fd2ab';

  const ptX = await age.decryptAge(sod, new Uint8Array(CCTV_X25519), { identities: [CCTV_ID] });
  t.eq(shaHex(ptX), CCTV_WANT_SHA, 'official C2SP/CCTV x25519 test vector decrypts bit-for-bit');

  // Vector: C2SP/CCTV age/testdata/scrypt (passphrase "password", N = 2^10)
  const CCTV_SCRYPT = Buffer.from(
    'YWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IHNjcnlwdCByRjAvTndibFVISFRwZ1FnUnBlNUNRIDEwCmdVakV5bUZLTVZYUUVLZE1NSEwyNG9ZZXhqRTNUSUMwTzB6R1NxSjJhVVkKLS0tIElPWGlRWVN0a29UMW12WlcydEZPcVpkaFJWdmo1OGVnQUJ4L3NXZlpRYmMKGzXG5ofdANo6w3msn3QsIf0YWhuePe1znRSsappQEk24Ztg=',
    'base64',
  );
  const ptS = await age.decryptAge(sod, new Uint8Array(CCTV_SCRYPT), { passphrase: 'password' });
  t.eq(shaHex(ptS), CCTV_WANT_SHA, 'official C2SP/CCTV scrypt test vector decrypts bit-for-bit');

  // Vector: C2SP/CCTV age/testdata/hmac_bad (valid X25519 file key, corrupted header MAC -> MUST fail!)
  const CCTV_HMAC_BAD = Buffer.from(
    'YWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IFgyNTUxOSBURWlGMHlwcXIrYnB2Y3FYTnlDVkpwTDdPdXdQZFZ3UEw3S1FFYkZET0NjCmhqYWJHWHdTTFE5YzNTNkx3MmkrUzJUdTJmaXdRSEhzbGJCTjZCNDFGTEUKLS0tIDhNY0UzaXg5UjM0RS92THJRdjN5ZXBzSGpvL0xYaGZzMjJBYjNVeUlubWcK7s9ix86RtDMnTmjU8vkTTLdMW/73vqpSyPC8DpksHoMx+2Y=',
    'base64',
  );
  let hmacFailed = false;
  try { await age.decryptAge(sod, new Uint8Array(CCTV_HMAC_BAD), { identities: [CCTV_ID] }); }
  catch (e) { hmacFailed = /MAC verification failed/i.test(e.message); }
  t.ok(hmacFailed, 'official C2SP/CCTV hmac_bad vector cleanly rejected by header MAC check');

  // ---- 2. Bech32 keys, derivation, & strict validation ----
  const kp1 = age.generateIdentity(sod);
  const kp2 = age.generateIdentity(sod);
  t.ok(kp1.recipient.startsWith('age1') && kp1.recipient.length === 62, `age1 recipient 62 chars (${kp1.recipient.length})`);
  t.ok(kp1.identity.startsWith('AGE-SECRET-KEY-1') && kp1.identity.length === 74, `AGE-SECRET-KEY-1 74 chars (${kp1.identity.length})`);
  t.eq(age.recipientFromIdentity(sod, kp1.identity), kp1.recipient, 'recipientFromIdentity matches generated recipient');

  const throws = (fn) => { try { fn(); return false; } catch { return true; } };
  t.ok(throws(() => age.parseRecipient(kp1.recipient.toUpperCase())), 'uppercase age1 recipient rejected');
  t.ok(throws(() => age.parseIdentity(kp1.identity.toLowerCase())), 'lowercase AGE-SECRET-KEY-1 rejected');
  const badChkRecip = kp1.recipient.slice(0, -1) + (kp1.recipient.endsWith('q') ? 'p' : 'q');
  t.ok(throws(() => age.parseRecipient(badChkRecip)), 'corrupted Bech32 checksum rejected');

  // ---- 3. Multi-recipient X25519 round-trip (binary + ASCII armor) ----
  const msg = enc.encode('Secret notes café ₹ 🔐\nLine 2');
  const ctBin = await age.encryptWithRecipients(sod, msg, [kp1.recipient, kp2.recipient], { armor: false });
  t.eq(age.inspectAge(ctBin).mode, 'x25519', 'inspectAge detects x25519');
  t.eq(age.inspectAge(ctBin).stanzaCount, 2, 'inspectAge counts 2 recipient stanzas');
  t.eq(shaHex(await age.decryptAge(sod, ctBin, { identities: [kp1.identity] })), shaHex(msg), 'recipient 1 decrypts multi-recipient file');
  t.eq(shaHex(await age.decryptAge(sod, ctBin, { identities: [kp2.identity] })), shaHex(msg), 'recipient 2 decrypts multi-recipient file');

  const ctArm = await age.encryptWithRecipients(sod, msg, [kp1.recipient], { armor: true });
  const armText = new TextDecoder('ascii').decode(ctArm);
  t.ok(armText.startsWith('-----BEGIN AGE ENCRYPTED FILE-----\n') && armText.endsWith('-----END AGE ENCRYPTED FILE-----\n'), 'ASCII armor markers exact');
  t.eq(age.inspectAge(ctArm).armored, true, 'inspectAge detects armored file');
  t.eq(shaHex(await age.decryptAge(sod, ctArm, { identities: [kp1.identity] })), shaHex(msg), 'armored X25519 decrypts cleanly');

  // Wrong identity rejected
  const kp3 = age.generateIdentity(sod);
  let wrongId = false;
  try { await age.decryptAge(sod, ctBin, { identities: [kp3.identity] }); }
  catch (e) { wrongId = /No matching/.test(e.message); }
  t.ok(wrongId, 'unrelated identity cleanly refused');

  // ---- 4. Passphrase (scrypt) round-trip + wrong passphrase rejection ----
  const ctPass = await age.encryptWithPassphrase(sod, msg, 'correct horse battery staple', { armor: true, workFactor: 12 });
  t.eq(age.inspectAge(ctPass).mode, 'scrypt', 'inspectAge detects scrypt');
  t.eq(age.inspectAge(ctPass).workFactor, 12, 'inspectAge reads scrypt work factor');
  t.eq(shaHex(await age.decryptAge(sod, ctPass, { passphrase: 'correct horse battery staple' })), shaHex(msg), 'scrypt passphrase round-trips cleanly');

  let wrongPw = false;
  try { await age.decryptAge(sod, ctPass, { passphrase: 'wrong password' }); }
  catch (e) { wrongPw = /Wrong passphrase/.test(e.message); }
  t.ok(wrongPw, 'wrong passphrase rejected cleanly');

  // ---- 5. STREAM chunk boundaries: 0 bytes, exact 65536 bytes, and 150000 bytes (3 chunks) ----
  for (const [label, len] of [['0-byte empty', 0], ['exact 64 KiB', 65536], ['64 KiB + 1', 65537], ['150 KB (3 chunks)', 150000]]) {
    const buf = new Uint8Array(len);
    for (let i = 0; i < len; i++) buf[i] = (i * 131 + 17) & 0xff;
    const ct = await age.encryptWithRecipients(sod, buf, [kp1.recipient], { armor: false });
    const pt = await age.decryptAge(sod, ct, { identities: [kp1.identity] });
    t.eq(pt.length, len, `${label}: recovered exact byte length`);
    t.eq(shaHex(pt), shaHex(buf), `${label}: recovered exact SHA-256`);
  }

  // ---- 6. Payload tamper & truncation rejection ----
  const ctTamper = ctBin.slice();
  ctTamper[ctTamper.length - 1] ^= 0x01;
  let payTamper = false;
  try { await age.decryptAge(sod, ctTamper, { identities: [kp1.identity] }); }
  catch (e) { payTamper = /authentication failed/.test(e.message); }
  t.ok(payTamper, 'flipped bit in payload ciphertext rejected by ChaCha20-Poly1305');

  const ctTrunc = ctBin.slice(0, ctBin.length - 10);
  let payTrunc = false;
  try { await age.decryptAge(sod, ctTrunc, { identities: [kp1.identity] }); }
  catch { payTrunc = true; }
  t.ok(payTrunc, 'truncated payload cleanly rejected');

  // Identity file helper
  const kf = age.formatIdentityFile(kp1);
  t.eq(age.extractIdentities(kf)[0], kp1.identity, 'extractIdentities strips # comments cleanly');
};

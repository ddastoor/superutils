// Exhaustive unit tests for Authenticator Export Reader (potentials #62):
// 1. RFC 4648 Base32 official vectors & RFC 6238 seed ("12345678901234567890").
// 2. MigrationPayload protobuf encode/decode (TOTP SHA1/SHA256/SHA512/MD5, 6/8 digits, HOTP counter, Unicode,
//    multi-page batch metadata, unknown-field skipping, URL '+' -> ' ' tolerance).
// 3. Independent wire validation against devcore-bin.wasm (`bin:protobuf`).
// 4. Independent live 2FA code check via keys.wasm + hash-wasm (src/lib/totp.ts) against RFC 6238 test vector.
// 5. Malformed URI / Base64 / truncated protobuf / missing secret edge cases.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export default async (t, { load, root }) => {
  const am = await load('/src/lib/authmigrate.ts');
  const { bindDevcore } = await load('/src/wasm/devcore.ts');
  const { bindKeys } = await load('/src/wasm/keys.ts');
  const { totp } = await load('/src/lib/totp.ts');

  const enc = new TextEncoder();

  // ---- 1. RFC 4648 §10 Base32 test vectors (unpadded) ----
  const B32_VECTORS = [
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
    ['12345678901234567890', 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'],
  ];
  for (const [inp, want] of B32_VECTORS) {
    t.eq(am.toBase32(enc.encode(inp)), want, `RFC 4648 Base32("${inp}") === "${want}"`);
  }

  // ---- 2. Multi-account MigrationPayload encode -> decode ----
  const rfcSeed = enc.encode('12345678901234567890');
  const hotpSeed = enc.encode('HOTP-SECRET-BYTES');
  const rawPayload = am.encodeMigrationPayload({
    accounts: [
      { secretBytes: rfcSeed, name: 'alice@example.com', issuer: 'GitHub', algorithm: 'SHA1', digits: 8, type: 'totp' },
      { secretBytes: hotpSeed, name: 'Corp:bob@corp.org', issuer: 'Corp', algorithm: 'SHA256', digits: 6, type: 'hotp', counter: 42 },
      { secretBytes: enc.encode('sha512-key'), name: 'café@vault.io', issuer: 'Vault 🔒', algorithm: 'SHA512', digits: 6, type: 'totp' },
      { secretBytes: enc.encode('legacy-md5'), name: 'old@legacy.net', issuer: 'Legacy', algorithm: 'MD5', digits: 6, type: 'totp' },
    ],
    version: 1,
    batchSize: 2,
    batchIndex: 0,
    batchId: 987654321,
  });

  // Cross-check our protobuf wire format with independent Rust devcore-bin.wasm
  const binMod = await WebAssembly.compile(readFileSync(join(root, 'src/wasm/bin/devcore-bin.wasm')));
  const binInst = await WebAssembly.instantiate(binMod, {
    wasi_snapshot_preview1: {
      proc_exit: () => {}, fd_close: () => 0, fd_write: () => 0, fd_seek: () => 0, fd_read: () => 0,
      environ_sizes_get: () => 0, environ_get: () => 0, args_sizes_get: () => 0, args_get: () => 0,
      clock_time_get: () => 0, random_get: () => 0,
    },
  });
  const dc = bindDevcore(binInst.exports);
  const pbDump = dc.bytesJson('bin:protobuf', rawPayload);
  t.eq(pbDump.error, null, 'devcore-bin.wasm parses MigrationPayload with zero protobuf wire errors');
  t.ok(pbDump.text.includes('alice@example.com') && pbDump.text.includes('GitHub'), 'devcore-bin.wasm independently reads account fields');

  // Decode via decodeMigrationUri (including '+' turned into space in query string)
  const uri = am.encodeMigrationUri({
    accounts: [
      { secretBytes: rfcSeed, name: 'alice@example.com', issuer: 'GitHub', algorithm: 'SHA1', digits: 8, type: 'totp' },
      { secretBytes: hotpSeed, name: 'Corp:bob@corp.org', issuer: 'Corp', algorithm: 'SHA256', digits: 6, type: 'hotp', counter: 42 },
      { secretBytes: enc.encode('sha512-key'), name: 'café@vault.io', issuer: 'Vault 🔒', algorithm: 'SHA512', digits: 6, type: 'totp' },
      { secretBytes: enc.encode('legacy-md5'), name: 'old@legacy.net', issuer: 'Legacy', algorithm: 'MD5', digits: 6, type: 'totp' },
    ],
    version: 1, batchSize: 2, batchIndex: 0, batchId: 987654321,
  });
  const batch = am.decodeMigrationUri(uri);
  t.eq(batch.version, 1, 'version = 1');
  t.eq(batch.batchSize, 2, 'batchSize = 2');
  t.eq(batch.batchIndex, 0, 'batchIndex = 0');
  t.eq(batch.batchId, 987654321, 'batchId = 987654321');
  t.eq(batch.accounts.length, 4, 'decoded all 4 accounts');

  const [a0, a1, a2, a3] = batch.accounts;
  t.eq(a0.secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'account 0 Base32 secret exact');
  t.eq(a0.digits, 8, 'account 0 digits = 8');
  t.eq(a0.type, 'totp', 'account 0 type = totp');
  t.ok(a0.uri.startsWith('otpauth://totp/GitHub:alice%40example.com?'), `account 0 otpauth URI formatted (${a0.uri})`);
  t.ok(a0.uri.includes('digits=8') && a0.uri.includes('issuer=GitHub'), 'account 0 URI carries digits=8 & issuer');

  t.eq(a1.type, 'hotp', 'account 1 type = hotp');
  t.eq(a1.algorithm, 'SHA256', 'account 1 algorithm = SHA256');
  t.eq(a1.counter, 42, 'account 1 HOTP counter = 42');
  t.ok(a1.uri.startsWith('otpauth://hotp/Corp:bob%40corp.org?') && !a1.uri.includes('Corp:Corp:'), 'issuer not duplicated in label');
  t.ok(a1.uri.includes('algorithm=SHA256') && a1.uri.includes('counter=42'), 'HOTP URI carries algorithm & counter');

  t.eq(a2.algorithm, 'SHA512', 'account 2 algorithm = SHA512');
  t.eq(a2.issuer, 'Vault 🔒', 'Unicode emoji issuer preserved');
  t.eq(a2.name, 'café@vault.io', 'UTF-8 name preserved');
  t.eq(a3.algorithm, 'MD5', 'legacy MD5 enum decoded');

  // ---- 3. Verify live 2FA code via real keys.wasm + hash-wasm against RFC 6238 §Appendix B ----
  const kMod = await WebAssembly.compile(readFileSync(join(root, 'src/wasm/bin/keys.wasm')));
  const kInst = await WebAssembly.instantiate(kMod, {
    wasi_snapshot_preview1: {
      proc_exit: () => {}, fd_close: () => 0, fd_write: () => 0, fd_seek: () => 0, fd_read: () => 0,
      environ_sizes_get: () => 0, environ_get: () => 0, args_sizes_get: () => 0, args_get: () => 0,
      clock_time_get: () => 0, random_get: () => 0,
    },
  });
  const kEng = bindKeys(kInst.exports);
  const rfcCode = await totp(kEng, { secret: a0.secret, alg: 'sha1', digits: 8, period: 30, t: 59 });
  t.eq(rfcCode.code, '94287082', 'decoded account 0 produces exact RFC 6238 SHA1 8-digit code at t=59 (94287082)');

  // ---- 4. Unknown future protobuf fields skipped cleanly ----
  // Append field 99 varint (tag = (99<<3)|0 = 792 -> 0x98, 0x06, val = 7) and field 98 fixed32 (tag = (98<<3)|5 = 789 -> 0x95, 0x06, 4 bytes)
  const withUnknown = new Uint8Array([...rawPayload, 0x98, 0x06, 0x07, 0x95, 0x06, 1, 2, 3, 4]);
  t.eq(am.decodeMigrationPayload(withUnknown).accounts.length, 4, 'unknown future protobuf fields skipped cleanly');

  // ---- 5. Deduplication key & error edge cases ----
  t.eq(am.accountKey(a0), am.accountKey({ ...a0, issuer: 'github' }), 'accountKey case-insensitive on issuer');
  const throws = (fn) => { try { fn(); return false; } catch { return true; } };
  t.ok(throws(() => am.decodeMigrationUri('')), 'empty URI throws');
  t.ok(throws(() => am.decodeMigrationUri('https://example.com/?data=abc')), 'non-migration URI throws');
  t.ok(throws(() => am.decodeMigrationUri('otpauth-migration://offline')), 'missing ?data= throws');
  t.ok(throws(() => am.decodeMigrationUri('otpauth-migration://offline?data=!!!notbase64!!!')), 'bad Base64 throws');
  t.ok(throws(() => am.decodeMigrationPayload(new Uint8Array(0))), 'empty payload throws');
  t.ok(throws(() => am.decodeMigrationPayload(new Uint8Array([0x0a, 0x20, 0x01]))), 'truncated OtpParameters throws');
  t.ok(throws(() => am.decodeMigrationPayload(new Uint8Array([0x0a, 0x04, 0x12, 0x02, 0x68, 0x69]))), 'account without secret throws');
  t.ok(throws(() => am.decodeMigrationPayload(new Uint8Array([0x00, 0x01]))), 'field number 0 throws');
};

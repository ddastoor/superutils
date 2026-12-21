// Exhaustive unit tests for KeePass Vault Viewer (potentials #68):
// 1. kdbx.wasm official test vectors: NIST FIPS 197 AES-256, DJB eSTREAM Salsa20/20, Schneier Twofish-256.
// 2. Full binary KDBX 3.1 vault (AES-KDF + AES-256-CBC + Salsa20 + GZip + <History> stream sync + XML attachment + HeaderHash).
// 3. Full binary KDBX 4.0 vault (Argon2d + ChaCha20 outer + ChaCha20 inner + GZip + inner binary attachment + int64 base64 dates + KeePassXC TOTP).
// 4. Full binary KDBX 4.1 vault (Argon2id + Twofish-256-CBC + XML v2.0 keyfile with Hash verification).
// 5. All 5 key file formats, all 3 TOTP conventions, tamper/wrong-password/legacy-.kdb/corrupt guards, and entry filtering.
import fs from 'node:fs';
import { webcrypto } from 'node:crypto';
import { gzipSync } from 'fflate';
import { argon2d, argon2id, createHMAC, createSHA256, createSHA512 } from 'hash-wasm';
import _sod from 'libsodium-wrappers-sumo';

const enc = (s) => new TextEncoder().encode(s);
const b64 = (u) => Buffer.from(u).toString('base64');
const hex = (u) => Buffer.from(u).toString('hex');
const unhex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const u16le = (v) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); return b; };
const u32le = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v >>> 0, true); return b; };
const u64le = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };

async function sha256(d) { const h = await createSHA256(); h.init(); h.update(d); return h.digest('binary'); }
async function sha512(d) { const h = await createSHA512(); h.init(); h.update(d); return h.digest('binary'); }
async function hmac256(k, d) { const h = await createHMAC(createSHA256(), k); h.init(); h.update(d); return h.digest('binary'); }

function pkcs7Pad(d) {
  const pad = 16 - (d.length % 16);
  const out = new Uint8Array(d.length + pad);
  out.set(d, 0);
  out.fill(pad, d.length);
  return out;
}

function makeVariantDict(items) {
  const parts = [u16le(0x0100)];
  for (const [type, name, valBytes] of items) {
    const nb = enc(name);
    parts.push(new Uint8Array([type]), u32le(nb.length), nb, u32le(valBytes.length), valBytes);
  }
  parts.push(new Uint8Array([0]));
  return concat(...parts);
}

function makeTlv(major, fields) {
  const parts = [];
  for (const [id, data] of fields) {
    parts.push(new Uint8Array([id]), major >= 4 ? u32le(data.length) : u16le(data.length), data);
  }
  parts.push(new Uint8Array([0]), major >= 4 ? u32le(4) : u16le(4), new Uint8Array([0x0d, 0x0a, 0x0d, 0x0a]));
  return concat(...parts);
}

/** Build a valid KDBX 3.1 binary vault (AES-KDF + AES-256-CBC + Salsa20 + GZip). */
async function buildKdbx31({ password, kdbx, attachBytes }) {
  const masterSeed = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const transformSeed = Uint8Array.from({ length: 32 }, (_, i) => i + 33);
  const iv = Uint8Array.from({ length: 16 }, (_, i) => i + 65);
  const streamKey = Uint8Array.from({ length: 32 }, (_, i) => i + 97);
  const startBytes = Uint8Array.from({ length: 32 }, (_, i) => 0xaa ^ i);
  const rounds = 200n;

  const sig = concat(u32le(0x9aa2d903), u32le(0xb54bfb67), u16le(1), u16le(3));
  const header = concat(sig, makeTlv(3, [
    [2, unhex('31c1f2e6bf714350be5805216afc5aff')], // AES-256-CBC
    [3, u32le(1)], // GZip
    [4, masterSeed],
    [5, transformSeed],
    [6, u64le(rounds)],
    [7, iv],
    [8, streamKey],
    [9, startBytes],
    [10, u32le(2)], // Salsa20
  ]));

  // Encrypt 3 sequential protected values (entry 1 pass, entry 1 history pass, entry 2 pass) using Salsa20
  const sKey = await sha256(streamKey);
  const sIv = new Uint8Array([0xe8, 0x30, 0x09, 0x4b, 0x97, 0x20, 0x5d, 0x2a]);
  const ks = kdbx.salsa20Xor(sKey, sIv, new Uint8Array(128), 0n);
  let kpos = 0;
  const encProt = (str) => {
    const raw = enc(str);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ ks[kpos++];
    return b64(out);
  };

  const hdrHash = b64(await sha256(header));
  const p1 = encProt('S3cr3t-v3-Pass!');
  const p1Hist = encProt('Old-Hist-Pass-99');
  const p2 = encProt('Second-Entry-Pass');
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<KeePassFile>
  <Meta>
    <DatabaseName>Personal v3 Vault</DatabaseName>
    <HeaderHash>${hdrHash}</HeaderHash>
    <RecycleBinUUID>UkVDWUNMRV9CSU5fVVVJRA==</RecycleBinUUID>
    <Binaries><Binary ID="0" Compressed="True">${b64(gzipSync(attachBytes))}</Binary></Binaries>
  </Meta>
  <Root>
    <Group>
      <UUID>Uk9PVF9VVUlE</UUID>
      <Name>Root</Name>
      <Entry>
        <UUID>RU5UUllfMQ==</UUID>
        <Tags>work;critical</Tags>
        <String><Key>Title</Key><Value>GitHub Prod</Value></String>
        <String><Key>UserName</Key><Value>alice@example.com</Value></String>
        <String><Key>Password</Key><Value Protected="True">${p1}</Value></String>
        <String><Key>URL</Key><Value>https://github.com</Value></String>
        <String><Key>TimeOtp-Secret-Base32</Key><Value>JBSWY3DPEHPK3PXP</Value></String>
        <String><Key>TimeOtp-Period</Key><Value>30</Value></String>
        <String><Key>TimeOtp-Length</Key><Value>6</Value></String>
        <Binary><Key>recovery.txt</Key><Value Ref="0"/></Binary>
        <Times><CreationTime>2025-05-01T10:00:00Z</CreationTime><LastModificationTime>2026-01-02T12:00:00Z</LastModificationTime></Times>
        <History>
          <Entry>
            <UUID>RU5UUllfMQ==</UUID>
            <String><Key>Password</Key><Value Protected="True">${p1Hist}</Value></String>
          </Entry>
        </History>
      </Entry>
      <Group>
        <UUID>UkVDWUNMRV9CSU5fVVVJRA==</UUID>
        <Name>Recycle Bin</Name>
        <Entry>
          <UUID>RU5UUllfMg==</UUID>
          <String><Key>Title</Key><Value>Deleted Legacy Account</Value></String>
          <String><Key>Password</Key><Value Protected="True">${p2}</Value></String>
        </Entry>
      </Group>
    </Group>
  </Root>
</KeePassFile>`;

  const gz = gzipSync(enc(xml));
  const block0 = concat(u32le(0), await sha256(gz), u32le(gz.length), gz);
  const blockEnd = concat(u32le(1), new Uint8Array(32), u32le(0));
  const plainPayload = concat(startBytes, block0, blockEnd);

  const compKey = await sha256(await sha256(enc(password)));
  const transKey = await sha256(kdbx.aesKdf(compKey, transformSeed, rounds));
  const masterKey = await sha256(concat(masterSeed, transKey));
  const ck = await webcrypto.subtle.importKey('raw', masterKey, { name: 'AES-CBC' }, false, ['encrypt']);
  const ct = new Uint8Array(await webcrypto.subtle.encrypt({ name: 'AES-CBC', iv }, ck, plainPayload));
  return concat(header, ct);
}

/** Build a valid KDBX 4.0/4.1 binary vault (Argon2d/Argon2id + ChaCha20 or Twofish-256-CBC). */
async function buildKdbx4({ password, keyFileRaw, minor, kdfUuid, cipherUuid, sod, kdbx, attachBytes }) {
  const masterSeed = Uint8Array.from({ length: 32 }, (_, i) => 0x10 + i);
  const salt = Uint8Array.from({ length: 32 }, (_, i) => 0x40 + i);
  const iv = cipherUuid === 'd6038a2b8b6f4cb5a524339a31dbb59a'
    ? Uint8Array.from({ length: 12 }, (_, i) => 0x80 + i)
    : Uint8Array.from({ length: 16 }, (_, i) => 0x80 + i);
  const innerKey = Uint8Array.from({ length: 32 }, (_, i) => 0xc0 + i);

  const kdfDict = makeVariantDict([
    [0x42, '$UUID', unhex(kdfUuid)],
    [0x42, 'S', salt],
    [0x04, 'P', u32le(1)],
    [0x05, 'M', u64le(1024 * 1024)], // 1 MiB for fast deterministic test
    [0x05, 'I', u64le(2)],
    [0x04, 'V', u32le(0x13)],
  ]);

  const sig = concat(u32le(0x9aa2d903), u32le(0xb54bfb67), u16le(minor), u16le(4));
  const header = concat(sig, makeTlv(4, [
    [2, unhex(cipherUuid)],
    [3, u32le(1)], // GZip
    [4, masterSeed],
    [7, iv],
    [11, kdfDict],
  ]));

  // Derive composite key
  const keyParts = [];
  if (password) keyParts.push(await sha256(enc(password)));
  if (keyFileRaw) keyParts.push(keyFileRaw);
  const compKey = await sha256(concat(...keyParts));

  const kdfFn = kdfUuid === 'ef636ddf8c29444b91f7a9a403e30a0c' ? argon2d : argon2id;
  const transKey = await kdfFn({ password: compKey, salt, parallelism: 1, iterations: 2, memorySize: 1024, hashLength: 32, outputType: 'binary' });
  const masterKey = await sha256(concat(masterSeed, transKey));
  const hmacKey = await sha512(concat(masterSeed, transKey, new Uint8Array([1])));
  const hdrHmacKey = await sha512(concat(new Uint8Array(8).fill(0xff), hmacKey));
  const hdrHash = await sha256(header);
  const hdrHmac = await hmac256(hdrHmacKey, header);

  // Inner ChaCha20 stream for protected XML strings
  const h512 = await sha512(innerKey);
  const ks = sod.chacha20IetfXor(h512.subarray(0, 32), h512.subarray(32, 44), new Uint8Array(256), 0);
  let kpos = 0;
  const encProt = (str) => {
    const raw = enc(str);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ ks[kpos++];
    return b64(out);
  };

  // KDBX 4 base64 int64 timestamp for 2026-12-21T00:00:00.000Z
  const unix2026 = BigInt(Math.floor(Date.parse('2026-12-21T00:00:00.000Z') / 1000));
  const kdbxDateB64 = b64(u64le(unix2026 + 62135596800n));

  const pPass = encProt('KDBX4-Ultra-Secret!');
  const pCustom = encProt('PIN-8492');
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<KeePassFile>
  <Meta>
    <DatabaseName>KeePassXC v4 Vault</DatabaseName>
    <DatabaseDescription>Test vault</DatabaseDescription>
  </Meta>
  <Root>
    <Group>
      <UUID>RzAw</UUID>
      <Name>Root</Name>
      <Group>
        <UUID>RzAx</UUID>
        <Name>Banking</Name>
        <Entry>
          <UUID>RTAx</UUID>
          <Tags>finance,2fa</Tags>
          <String><Key>Title</Key><Value>Acme Bank</Value></String>
          <String><Key>UserName</Key><Value>bob.smith</Value></String>
          <String><Key>Password</Key><Value Protected="True">${pPass}</Value></String>
          <String><Key>URL</Key><Value>https://bank.example.org</Value></String>
          <String><Key>Notes</Key><Value>Branch &amp; routing details</Value></String>
          <String><Key>ATM PIN</Key><Value Protected="True">${pCustom}</Value></String>
          <String><Key>otp</Key><Value>otpauth://totp/Acme:bob?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&amp;algorithm=SHA1&amp;digits=6&amp;period=30</Value></String>
          <Binary><Key>statement.bin</Key><Value Ref="0"/></Binary>
          <Times><CreationTime>${kdbxDateB64}</CreationTime><LastModificationTime>${kdbxDateB64}</LastModificationTime></Times>
        </Entry>
      </Group>
    </Group>
  </Root>
</KeePassFile>`;

  // Inner header: streamId=3 (ChaCha20), streamKey, binary 0 (flag=0 + attachBytes), end=0
  const innerHdr = concat(
    new Uint8Array([1]), u32le(4), u32le(3),
    new Uint8Array([2]), u32le(innerKey.length), innerKey,
    new Uint8Array([3]), u32le(1 + attachBytes.length), new Uint8Array([0]), attachBytes,
    new Uint8Array([0]), u32le(0),
  );
  const compressed = gzipSync(concat(innerHdr, enc(xml)));

  let ct;
  if (cipherUuid === 'd6038a2b8b6f4cb5a524339a31dbb59a') {
    ct = sod.chacha20IetfXor(masterKey, iv, compressed, 0);
  } else {
    ct = kdbx.twofishCbcEncrypt(masterKey, iv, pkcs7Pad(compressed));
  }

  // Split into 2 HMAC blocks + terminating 0-length block
  const mid = Math.floor(ct.length / 2);
  const blocks = [ct.subarray(0, mid), ct.subarray(mid), new Uint8Array(0)];
  const hmacBlocks = [];
  for (let i = 0; i < blocks.length; i++) {
    const idxB = u64le(BigInt(i));
    const bk = await sha512(concat(idxB, hmacKey));
    const mac = await hmac256(bk, concat(idxB, u32le(blocks[i].length), blocks[i]));
    hmacBlocks.push(concat(mac, u32le(blocks[i].length), blocks[i]));
  }
  return concat(header, hdrHash, hdrHmac, ...hmacBlocks);
}

export default async (t, { load }) => {
  const { bindLibsodium } = await load('/src/wasm/libsodium.ts');
  const { bindKdbxCrypto } = await load('/src/wasm/kdbx.ts');
  const kp = await load('/src/lib/keepass.ts');

  const rawSod = _sod.default ?? _sod;
  await rawSod.ready;
  const sod = bindLibsodium(rawSod);

  const wasmBytes = fs.readFileSync('src/wasm/bin/kdbx.wasm');
  const { instance } = await WebAssembly.instantiate(wasmBytes, {
    wasi_snapshot_preview1: {
      proc_exit: () => {}, fd_write: () => 0, fd_close: () => 0, fd_seek: () => 0,
      random_get: (p, l) => { webcrypto.getRandomValues(new Uint8Array(instance.exports.memory.buffer, p, l)); return 0; },
    },
  });
  const kdbx = bindKdbxCrypto({ exports: instance.exports, memory: instance.exports.memory });
  const engines = { sod, kdbx };

  // ---- 1. Low-level kdbx.wasm standard test vectors ----
  const aesKey = Uint8Array.from({ length: 32 }, (_, i) => i);
  const aesPt = Uint8Array.from({ length: 16 }, (_, i) => (i << 4) | i);
  t.eq(hex(kdbx.aes256Ecb(aesKey, aesPt)), '8ea2b7ca516745bfeafc49904b496089', 'NIST FIPS 197 AES-256 ECB exact');

  const sKey = new Uint8Array(32); sKey[0] = 0x80;
  t.eq(hex(kdbx.salsa20Xor(sKey, new Uint8Array(8), new Uint8Array(16), 0n)), 'e3be8fdd8beca2e3ea8ef9475b29a6e7', 'DJB Salsa20/20 eSTREAM vector exact');

  const tfOut = kdbx.twofishCbcEncrypt(new Uint8Array(32), new Uint8Array(16), new Uint8Array(16));
  t.eq(hex(tfOut), '57ff739d4dc92c1bd7fc01700cc8216f', 'Schneier Twofish-256 vector exact');
  const multi = Uint8Array.from({ length: 48 }, (_, i) => (i * 7) & 0xff);
  const tfCt = kdbx.twofishCbcEncrypt(aesKey, aesPt, multi);
  t.eq(hex(kdbx.twofishCbcDecrypt(aesKey, aesPt, tfCt)), hex(multi), 'Twofish-256-CBC 3-block round-trip');

  // ---- 2. KDBX 3.1 vault (AES-KDF + AES-256-CBC + Salsa20 + GZip + History + Attachment) ----
  const att3 = enc('Recovery codes: 1111-2222-3333');
  const v3Bytes = await buildKdbx31({ password: 'correct-horse-battery', kdbx, attachBytes: att3 });
  const h3 = kp.inspectKdbxHeader(v3Bytes);
  t.eq(h3.major, 3, 'KDBX 3.1 header major=3');
  t.eq(h3.cipherName, 'AES-256-CBC', 'KDBX 3.1 cipher detected');
  t.eq(h3.kdfName, 'AES-KDF', 'KDBX 3.1 KDF detected');

  const v3 = await kp.openKdbxVault(v3Bytes, { password: 'correct-horse-battery' }, engines);
  t.eq(v3.databaseName, 'Personal v3 Vault', 'KDBX 3.1 database name');
  t.eq(v3.entries.length, 2, 'KDBX 3.1 has 2 entries total (1 active + 1 in Recycle Bin)');
  t.eq(v3.entries[0].title, 'GitHub Prod', 'KDBX 3.1 entry title');
  t.eq(v3.entries[0].password, 'S3cr3t-v3-Pass!', 'KDBX 3.1 Salsa20 protected password decrypted');
  t.eq(v3.entries[0].historyCount, 1, 'KDBX 3.1 history count parsed');
  t.eq(v3.entries[1].password, 'Second-Entry-Pass', 'KDBX 3.1 Salsa20 stays synchronized across <History> protected nodes');
  t.eq(v3.entries[1].inRecycleBin, true, 'Recycle Bin entry flagged');
  t.eq(v3.entries[0].attachments.length, 1, 'KDBX 3.1 XML attachment extracted');
  t.eq(Buffer.from(v3.entries[0].attachments[0].bytes).toString('utf8'), 'Recovery codes: 1111-2222-3333', 'KDBX 3.1 gzipped attachment bytes exact');
  t.eq(v3.entries[0].totp?.secret, 'JBSWY3DPEHPK3PXP', 'KeePass 2.47 TimeOtp-Secret-Base32 extracted');

  // Wrong password on KDBX 3.1
  let v3Wrong = '';
  try { await kp.openKdbxVault(v3Bytes, { password: 'wrong-password' }, engines); } catch (e) { v3Wrong = e.message; }
  t.ok(/Wrong master password/i.test(v3Wrong), 'KDBX 3.1 wrong password rejected cleanly');

  // ---- 3. KDBX 4.0 vault (Argon2d + ChaCha20 + ChaCha20 inner + inner attachment + int64 date + KeePassXC otp) ----
  const att4 = enc('Binary attachment payload KDBX4');
  const v4Bytes = await buildKdbx4({
    password: 'kdbx4-master-pass',
    minor: 0,
    kdfUuid: kp.KDF_ARGON2D,
    cipherUuid: kp.CIPHER_CHACHA20,
    sod,
    kdbx,
    attachBytes: att4,
  });
  const h4 = kp.inspectKdbxHeader(v4Bytes);
  t.eq(h4.major, 4, 'KDBX 4.0 header major=4');
  t.eq(h4.cipherName, 'ChaCha20', 'KDBX 4.0 cipher ChaCha20');
  t.eq(h4.kdfName, 'Argon2d', 'KDBX 4.0 KDF Argon2d');

  const v4 = await kp.openKdbxVault(v4Bytes, { password: 'kdbx4-master-pass' }, engines);
  t.eq(v4.databaseName, 'KeePassXC v4 Vault', 'KDBX 4.0 database name');
  t.eq(v4.entries.length, 1, 'KDBX 4.0 entry count');
  const e4 = v4.entries[0];
  t.eq(e4.groupPath, 'Root / Banking', 'KDBX 4.0 nested group path');
  t.eq(e4.password, 'KDBX4-Ultra-Secret!', 'KDBX 4.0 ChaCha20 inner password decrypted');
  t.eq(e4.customFields.find((f) => f.key === 'ATM PIN')?.value, 'PIN-8492', 'KDBX 4.0 protected custom field decrypted');
  t.eq(e4.notes, 'Branch & routing details', 'XML entities decoded in notes');
  t.eq(e4.created, '2026-12-21T00:00:00.000Z', 'KDBX 4 base64 int64 timestamp decoded accurately');
  t.eq(e4.totp?.secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'KeePassXC otpauth://totp/ extracted');
  t.eq(Buffer.from(e4.attachments[0].bytes).toString('utf8'), 'Binary attachment payload KDBX4', 'KDBX 4 inner binary attachment exact');

  // Tamper tests on KDBX 4.0
  let v4Wrong = '';
  try { await kp.openKdbxVault(v4Bytes, { password: 'bad' }, engines); } catch (e) { v4Wrong = e.message; }
  t.ok(/header authentication failed/i.test(v4Wrong), 'KDBX 4 wrong password caught by HMAC');

  const tamperedHdr = new Uint8Array(v4Bytes);
  tamperedHdr[h4.headerEnd - 1] ^= 0x01; // flips last byte of END field CRLF payload so TLV parses cleanly and SHA-256 catches it
  let hdrErr = '';
  try { await kp.openKdbxVault(tamperedHdr, { password: 'kdbx4-master-pass' }, engines); } catch (e) { hdrErr = e.message; }
  t.ok(/checksum mismatch/i.test(hdrErr), 'KDBX 4 corrupted header caught by SHA-256');

  const tamperedBlk = new Uint8Array(v4Bytes);
  tamperedBlk[tamperedBlk.length - 45] ^= 0xff;
  let blkErr = '';
  try { await kp.openKdbxVault(tamperedBlk, { password: 'kdbx4-master-pass' }, engines); } catch (e) { blkErr = e.message; }
  t.ok(/integrity check failed/i.test(blkErr), 'KDBX 4 tampered payload block caught by block HMAC');

  // ---- 4. KDBX 4.1 vault (Argon2id + Twofish-256-CBC + XML v2.0 Key File) ----
  const rawKey32 = Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 5) & 0xff);
  const keyHash4 = hex((await sha256(rawKey32)).subarray(0, 4)).toUpperCase();
  const xmlV2Key = enc(`<?xml version="1.0" encoding="utf-8"?><KeyFile><Meta><Version>2.00</Version></Meta><Key><Data Hash="${keyHash4}">${hex(rawKey32).toUpperCase()}</Data></Key></KeyFile>`);
  const v41Bytes = await buildKdbx4({
    password: '',
    keyFileRaw: rawKey32,
    minor: 1,
    kdfUuid: kp.KDF_ARGON2ID,
    cipherUuid: kp.CIPHER_TWOFISH,
    sod,
    kdbx,
    attachBytes: enc('twofish-ok'),
  });
  const h41 = kp.inspectKdbxHeader(v41Bytes);
  t.eq(h41.cipherName, 'Twofish-256-CBC', 'KDBX 4.1 Twofish-256-CBC detected');
  t.eq(h41.kdfName, 'Argon2id', 'KDBX 4.1 Argon2id detected');
  const v41 = await kp.openKdbxVault(v41Bytes, { password: '', keyFile: xmlV2Key }, engines);
  t.eq(v41.entries[0].password, 'KDBX4-Ultra-Secret!', 'KDBX 4.1 Argon2id + Twofish-256-CBC + XML v2.0 keyfile unlocks cleanly');

  // ---- 5. All 5 key file formats + bad XML v2.0 hash ----
  t.eq(hex(await kp.parseKeyFile(xmlV2Key)), hex(rawKey32), 'XML v2.0 keyfile parsed');
  const badXmlV2 = enc(`<?xml version="1.0"?><KeyFile><Meta><Version>2.00</Version></Meta><Key><Data Hash="DEADBEEF">${hex(rawKey32)}</Data></Key></KeyFile>`);
  let kfErr = '';
  try { await kp.parseKeyFile(badXmlV2); } catch (e) { kfErr = e.message; }
  t.ok(/hash check failed/i.test(kfErr), 'corrupted XML v2.0 keyfile rejected');

  const xmlV1Key = enc(`<?xml version="1.0"?><KeyFile><Meta><Version>1.00</Version></Meta><Key><Data>${b64(rawKey32)}</Data></Key></KeyFile>`);
  t.eq(hex(await kp.parseKeyFile(xmlV1Key)), hex(rawKey32), 'XML v1.0 keyfile parsed');
  t.eq(hex(await kp.parseKeyFile(rawKey32)), hex(rawKey32), 'raw 32-byte keyfile parsed');
  t.eq(hex(await kp.parseKeyFile(enc(hex(rawKey32)))), hex(rawKey32), '64-char hex keyfile parsed');
  const arbFile = enc('arbitrary photo or document key file longer than thirty-two bytes');
  t.eq(hex(await kp.parseKeyFile(arbFile)), hex(await sha256(arbFile)), 'arbitrary keyfile hashed with SHA-256');

  // ---- 6. Legacy .kdb, malformed files, TOTP legacy format & entry filtering ----
  let kdbErr = '';
  try { kp.inspectKdbxHeader(concat(u32le(0x9aa2d903), u32le(0xb54bfb65), u32le(0))); } catch (e) { kdbErr = e.message; }
  t.ok(/legacy KeePass 1\.x/i.test(kdbErr), 'legacy .kdb rejected with clear conversion hint');

  let badSigErr = '';
  try { kp.inspectKdbxHeader(enc('not a keepass file at all')); } catch (e) { badSigErr = e.message; }
  t.ok(/invalid file signature/i.test(badSigErr), 'non-KDBX file rejected cleanly');

  const legacyTotp = kp.extractTotpFromFields(new Map([['TOTP Seed', 'JBSW Y3DP'], ['TOTP Settings', '60;8']]));
  t.eq(legacyTotp, { secret: 'JBSWY3DP', algorithm: 'sha1', digits: 8, period: 60 }, 'KeeTrayTOTP legacy fields parsed');

  // Filtering: Recycle Bin hidden by default, protected custom values NOT searchable
  t.eq(kp.filterKdbxEntries(v3.entries, {}).length, 1, 'Recycle Bin excluded by default');
  t.eq(kp.filterKdbxEntries(v3.entries, { includeRecycleBin: true }).length, 2, 'Recycle Bin included when requested');
  t.eq(kp.filterKdbxEntries(v4.entries, { query: 'PIN-8492' }).length, 0, 'protected custom field values excluded from search index');
  t.eq(kp.filterKdbxEntries(v4.entries, { query: 'finance', onlyTotp: true }).length, 1, 'tag + TOTP filter finds matching entry');
};

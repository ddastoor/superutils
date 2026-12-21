// KeePass Vault Viewer (#/keepass, Security, PC + mobile; potentials #68):
// Verifies zero WASM loaded on open, instant KDBX header preview, wrong-password HMAC error, full KDBX 4.0 unlock
// (Argon2d + ChaCha20 + XML v2.0 keyfile), masked passwords with Reveal/Hide, live ticking 2FA TOTP code, search &
// filter chips, binary attachment download verified byte-for-byte, Lock & wipe, WCAG 2.2 A/AA both themes, desktop +
// phone geometry, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'fflate';
import { argon2d, createHMAC, createSHA256, createSHA512 } from 'hash-wasm';
import _sod from 'libsodium-wrappers-sumo';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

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

async function makeBrowserTestVault() {
  const sod = _sod.default ?? _sod;
  await sod.ready;
  const masterSeed = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
  const salt = Uint8Array.from({ length: 32 }, (_, i) => i + 41);
  const iv = Uint8Array.from({ length: 12 }, (_, i) => i + 81);
  const innerKey = Uint8Array.from({ length: 32 }, (_, i) => i + 121);
  const keyFileRaw = Uint8Array.from({ length: 32 }, (_, i) => (i * 11 + 3) & 0xff);
  const keyHash4 = hex((await sha256(keyFileRaw)).subarray(0, 4)).toUpperCase();
  const keyFileXml = Buffer.from(`<?xml version="1.0" encoding="utf-8"?><KeyFile><Meta><Version>2.00</Version></Meta><Key><Data Hash="${keyHash4}">${hex(keyFileRaw).toUpperCase()}</Data></Key></KeyFile>`, 'utf8');

  const dictParts = [u16le(0x0100)];
  for (const [type, name, val] of [
    [0x42, '$UUID', unhex('ef636ddf8c29444b91f7a9a403e30a0c')],
    [0x42, 'S', salt],
    [0x04, 'P', u32le(1)],
    [0x05, 'M', u64le(1024 * 1024)],
    [0x05, 'I', u64le(2)],
    [0x04, 'V', u32le(0x13)],
  ]) {
    const nb = enc(name);
    dictParts.push(new Uint8Array([type]), u32le(nb.length), nb, u32le(val.length), val);
  }
  dictParts.push(new Uint8Array([0]));
  const kdfDict = concat(...dictParts);

  const tlv = (id, d) => concat(new Uint8Array([id]), u32le(d.length), d);
  const header = concat(
    u32le(0x9aa2d903), u32le(0xb54bfb67), u16le(0), u16le(4),
    tlv(2, unhex('d6038a2b8b6f4cb5a524339a31dbb59a')), // ChaCha20
    tlv(3, u32le(1)), // GZip
    tlv(4, masterSeed),
    tlv(7, iv),
    tlv(11, kdfDict),
    tlv(0, new Uint8Array([0x0d, 0x0a, 0x0d, 0x0a])),
  );

  const compKey = await sha256(concat(await sha256(enc('MasterPass!2026')), keyFileRaw));
  const transKey = await argon2d({ password: compKey, salt, parallelism: 1, iterations: 2, memorySize: 1024, hashLength: 32, outputType: 'binary' });
  const masterKey = await sha256(concat(masterSeed, transKey));
  const hmacKey = await sha512(concat(masterSeed, transKey, new Uint8Array([1])));
  const hdrHmacKey = await sha512(concat(new Uint8Array(8).fill(0xff), hmacKey));
  const hdrHash = await sha256(header);
  const hdrHmac = await hmac256(hdrHmacKey, header);

  const h512 = await sha512(innerKey);
  const ks = sod.crypto_stream_chacha20_ietf_xor_ic(new Uint8Array(256), h512.subarray(32, 44), 0, h512.subarray(0, 32));
  let kpos = 0;
  const encProt = (str) => {
    const raw = enc(str);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ ks[kpos++];
    return b64(out);
  };

  const p1 = encProt('VaultSecret#77');
  const p2 = encProt('BackupPass#99');
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<KeePassFile>
  <Meta><DatabaseName>Demo Personal Vault</DatabaseName></Meta>
  <Root>
    <Group>
      <UUID>RzA=</UUID><Name>Root</Name>
      <Entry>
        <UUID>RTE=</UUID><Tags>cloud,2fa</Tags>
        <String><Key>Title</Key><Value>Cloud Console</Value></String>
        <String><Key>UserName</Key><Value>admin@demo.org</Value></String>
        <String><Key>Password</Key><Value Protected="True">${p1}</Value></String>
        <String><Key>URL</Key><Value>https://console.demo.org</Value></String>
        <String><Key>otp</Key><Value>otpauth://totp/Cloud:admin?secret=JBSWY3DPEHPK3PXP&amp;digits=6&amp;period=30</Value></String>
        <Binary><Key>codes.txt</Key><Value Ref="0"/></Binary>
      </Entry>
      <Entry>
        <UUID>RTI=</UUID><Tags>home</Tags>
        <String><Key>Title</Key><Value>Home Router</Value></String>
        <String><Key>UserName</Key><Value>root</Value></String>
        <String><Key>Password</Key><Value Protected="True">${p2}</Value></String>
      </Entry>
    </Group>
  </Root>
</KeePassFile>`;

  const attachBytes = enc('BACKUP-CODE-123456');
  const innerHdr = concat(
    new Uint8Array([1]), u32le(4), u32le(3),
    new Uint8Array([2]), u32le(innerKey.length), innerKey,
    new Uint8Array([3]), u32le(1 + attachBytes.length), new Uint8Array([0]), attachBytes,
    new Uint8Array([0]), u32le(0),
  );
  const ct = sod.crypto_stream_chacha20_ietf_xor_ic(gzipSync(concat(innerHdr, enc(xml))), iv, 0, masterKey);
  const b0k = await sha512(concat(u64le(0n), hmacKey));
  const b0m = await hmac256(b0k, concat(u64le(0n), u32le(ct.length), ct));
  const b1k = await sha512(concat(u64le(1n), hmacKey));
  const b1m = await hmac256(b1k, concat(u64le(1n), u32le(0)));
  const kdbxBuf = Buffer.from(concat(header, hdrHash, hdrHmac, b0m, u32le(ct.length), ct, b1m, u32le(0)));
  return { kdbxBuf, keyFileXml };
}

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, select, textarea')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > window.innerWidth + 2 || r.left < -2) {
        clipped.push(`${el.tagName}.${el.className}: [${Math.round(r.left)},${Math.round(r.right)}] > ${window.innerWidth}`);
      }
    }
    return { docOverflow, clipped };
  });
  ok(res.docOverflow <= 1, `${label}: zero horizontal page overflow (${res.docOverflow} px)`);
  ok(!res.clipped.length, `${label}: zero clipped controls ${res.clipped.join('; ')}`);
}

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;
  const { kdbxBuf, keyFileXml } = await makeBrowserTestVault();

  // ---- 1. Open #/keepass: zero heavy WASM loaded on open ----
  const p = await newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/keepass`);
  await p.locator('.drop').waitFor();
  ok(!fetched.some((u) => /\.wasm|libsodium/.test(u)), 'no wasm or libsodium loaded on open');

  // ---- 2. Upload .kdbx: header badge shown immediately without unlocking ----
  await p.locator('.drop input[type=file]').setInputFiles({ name: 'demo.kdbx', mimeType: 'application/octet-stream', buffer: kdbxBuf });
  await p.locator('.kp-db-pill').waitFor();
  const pillText = await p.locator('.kp-db-pill').innerText();
  ok(pillText.includes('KDBX 4.0') && pillText.includes('ChaCha20') && pillText.includes('Argon2d'), `header preview accurate: ${pillText}`);

  // ---- 3. Wrong password caught cleanly ----
  await p.getByLabel('Master password').fill('wrong-pass');
  await p.getByRole('button', { name: 'Unlock vault' }).click();
  await p.locator('.note-err').waitFor({ timeout: 20000 });
  ok(/authentication failed/i.test(await p.locator('.note-err').innerText()), 'wrong password rejected cleanly');

  // ---- 4. Correct password + XML v2.0 keyfile unlocks vault ----
  await p.locator('.kp-key-input').setInputFiles({ name: 'demo.keyx', mimeType: 'application/xml', buffer: keyFileXml });
  await p.getByLabel('Master password').fill('MasterPass!2026');
  await p.getByRole('button', { name: 'Unlock vault' }).click();
  await p.locator('.kp-vault-name').waitFor({ timeout: 20000 });
  ok((await p.locator('.kp-vault-name').innerText()) === 'Demo Personal Vault', 'unlocked vault title shown');
  ok((await p.locator('.kp-entry').count()) === 2, 'both entries rendered');

  // Password masked by default, Reveal shows plaintext, Hide re-masks
  const firstEntry = p.locator('.kp-entry').first();
  ok(!(await firstEntry.innerText()).includes('VaultSecret#77'), 'password masked by default');
  await firstEntry.getByRole('button', { name: 'Reveal' }).click();
  ok((await firstEntry.innerText()).includes('VaultSecret#77'), 'Reveal displays decrypted password');
  await firstEntry.getByRole('button', { name: 'Hide' }).click();
  ok(!(await firstEntry.innerText()).includes('VaultSecret#77'), 'Hide re-masks password');

  // Live 6-digit TOTP code rendered
  const totpText = await firstEntry.locator('.kp-totp-code').innerText();
  ok(/^\d{3} \d{3}$/.test(totpText.trim()), `live 6-digit TOTP code rendered (${totpText})`);

  // Search & 2FA filter chip
  await p.getByRole('button', { name: /2FA \/ TOTP only/ }).click();
  ok((await p.locator('.kp-entry').count()) === 1, '2FA filter shows only TOTP entry');
  await p.getByRole('button', { name: /2FA \/ TOTP only/ }).click();
  await p.getByLabel('Search vault entries').fill('Router');
  ok((await p.locator('.kp-entry').count()) === 1 && (await p.locator('.kp-entry').innerText()).includes('Home Router'), 'live search filters entries');
  await p.getByLabel('Search vault entries').fill('');

  // Attachment download verified byte-for-byte
  const [attDl] = await Promise.all([
    p.waitForEvent('download'),
    firstEntry.getByRole('button', { name: /codes\.txt/ }).click(),
  ]);
  ok(readFileSync(await attDl.path(), 'utf8') === 'BACKUP-CODE-123456', 'downloaded attachment matches exact bytes');

  await checkGeometry(p, ok, 'desktop-1280-unlocked');

  // Lock & wipe returns cleanly to locked screen
  await p.getByRole('button', { name: 'Lock & wipe' }).click();
  await p.getByRole('button', { name: 'Unlock vault' }).waitFor({ state: 'visible' });
  ok((await p.locator('.kp-entry').count()) === 0, 'Lock & wipe clears all entries from DOM');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);
  await p.close();

  // ---- 5. WCAG 2.2 A/AA in light & dark themes (unlocked mobile view) + narrow 320px geometry ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/keepass`);
    await ax.locator('.drop input[type=file]').setInputFiles({ name: 'demo.kdbx', mimeType: 'application/octet-stream', buffer: kdbxBuf });
    await ax.locator('.kp-key-input').setInputFiles({ name: 'demo.keyx', mimeType: 'application/xml', buffer: keyFileXml });
    await ax.getByLabel('Master password').fill('MasterPass!2026');
    await ax.getByRole('button', { name: 'Unlock vault' }).click();
    await ax.locator('.kp-vault-name').waitFor({ timeout: 20000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(
      async (tags) => (await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] }))
        .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`),
      TAGS,
    );
    ok(!vv.length, `${scheme} theme (unlocked): no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile-pixel7-${scheme}`);
    await ax.setViewportSize({ width: 320, height: 640 });
    await checkGeometry(ax, ok, `mobile-320-${scheme}`);
    await ax.close();
  }

  // ---- 6. Shared phone layout audit ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'keepass', { ready: '.drop' });
};

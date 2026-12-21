// Authenticator Export Reader (#/authmigrate, Security, PC + mobile; potentials #62):
// Verifies zero heavy loads at open, decoding a real Google Authenticator Transfer QR code PNG via imageInput +
// zxing-cpp WASM, multi-page batch merging (QR 1 of 2 + QR 2 of 2) with deduplication, live ticking 2FA codes via
// keys.wasm + hash-wasm, masked secret reveal & copy, individual otpauth:// QR SVG generation, .txt & .json backup
// downloads, error handling, Clear all, WCAG 2.2 A/AA both themes, desktop + phone geometry, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

// Build a real protobuf MigrationPayload URI in pure Node (identical to Google Authenticator's format)
function writeVarint(out, v) {
  let u = BigInt(v);
  do { let b = Number(u & 0x7fn); u >>= 7n; if (u > 0n) b |= 0x80; out.push(b); } while (u > 0n);
}
function writeBytes(out, f, bytes) { writeVarint(out, (f << 3) | 2); writeVarint(out, bytes.length); out.push(...bytes); }
function writeInt(out, f, v) { writeVarint(out, (f << 3) | 0); writeVarint(out, v); }
function makeMigUri(accounts, batchSize = 1, batchIndex = 0, batchId = 424242) {
  const out = [];
  for (const a of accounts) {
    const sub = [];
    writeBytes(sub, 1, Buffer.from(a.secret));
    writeBytes(sub, 2, Buffer.from(a.name));
    if (a.issuer) writeBytes(sub, 3, Buffer.from(a.issuer));
    writeInt(sub, 4, a.alg ?? 1); // 1=SHA1, 2=SHA256
    writeInt(sub, 5, a.digits === 8 ? 2 : 1);
    writeInt(sub, 6, a.hotp ? 1 : 2);
    if (a.hotp) writeInt(sub, 7, a.counter ?? 1);
    writeBytes(out, 1, sub);
  }
  writeInt(out, 2, 1);
  writeInt(out, 3, batchSize);
  writeInt(out, 4, batchIndex);
  writeInt(out, 5, batchId);
  return `otpauth-migration://offline?data=${encodeURIComponent(Buffer.from(out).toString('base64'))}`;
}

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, textarea, .am-acc')) {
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

  const uriPage1 = makeMigUri([
    { secret: '12345678901234567890', name: 'alice@example.com', issuer: 'GitHub', alg: 1, digits: 6 },
    { secret: 'SECONDACCOUNTSECRET!', name: 'ops@corp.net', issuer: 'Cloudflare', alg: 2, digits: 8 },
  ], 2, 0, 777111);
  const uriPage2 = makeMigUri([
    { secret: 'HOTPKEYBYTES12345678', name: 'hardware@bank.io', issuer: 'Bank', alg: 1, digits: 6, hotp: true, counter: 7 },
  ], 2, 1, 777111);

  // ---- 1. Generate a real 1024px QR PNG of uriPage1 via the site's own #/qr tab so zxing-cpp scans a genuine QR photo ----
  const qrGen = await newPage();
  await qrGen.goto(`${base}#/qr`);
  await qrGen.locator('textarea, input.input').first().fill(uriPage1);
  await qrGen.waitForTimeout(400);
  const qrDlP = qrGen.waitForEvent('download');
  await qrGen.getByRole('button', { name: 'PNG', exact: true }).click();
  const qrDl = await qrDlP;
  const qrPngBuf = readFileSync(await qrDl.path());

  // ---- 2. Open #/authmigrate: zero heavy downloads on open ----
  const p = await newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/authmigrate`);
  await p.getByRole('button', { name: 'Decode pasted URI', exact: true }).waitFor();
  ok(!fetched.some((u) => /zxing|keys-.*\.wasm|hash-wasm/.test(u)), 'no zxing, keys.wasm, or hash-wasm loaded on open');

  // ---- 3. Upload the real Google Authenticator Transfer QR PNG -> zxing-cpp decodes both accounts! ----
  await p.locator('input[type=file]').first().setInputFiles({
    name: 'google-auth-export-1.png',
    mimeType: 'image/png',
    buffer: qrPngBuf,
  });
  await p.locator('.am-acc').first().waitFor({ timeout: 15000 });
  ok((await p.locator('.am-acc').count()) === 2, 'scanned real QR PNG and extracted 2 accounts');
  ok(/QR 1 of 2/i.test(await p.locator('.am-batch').textContent()), 'multi-QR progress shows QR 1 of 2');

  // Live TOTP codes render via keys.wasm + hash-wasm
  await p.waitForFunction(() => /^\d{3}\s\d{3}$/.test((document.querySelector('.am-code')?.textContent || '').trim()), { timeout: 10000 });
  ok(/^\d{3}\s\d{3}$/.test((await p.locator('.am-code').first().textContent()).trim()), 'live 6-digit TOTP code rendered');
  ok(/^\d{4}\s\d{4}$/.test((await p.locator('.am-code').nth(1).textContent()).trim()), 'live 8-digit SHA256 TOTP code rendered');

  // Secret masked by default; Reveal shows exact Base32 secret
  ok((await p.locator('.am-secret').first().textContent()).includes('•'), 'secret is masked by default');
  await p.locator('.am-acc').first().getByRole('button', { name: 'Reveal secret', exact: true }).click();
  ok((await p.locator('.am-secret').first().textContent()) === 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'Reveal secret shows exact RFC 4648 Base32 secret');

  // Individual scannable QR SVG rendered lazily
  await p.locator('.am-acc').first().getByRole('button', { name: 'Show QR', exact: true }).click();
  await p.locator('.am-acc').first().locator('.am-qr svg').waitFor({ timeout: 10000 });
  ok(await p.locator('.am-acc').first().locator('.am-qr svg').isVisible(), 'individual otpauth:// QR SVG rendered');

  // Copy otpauth:// URI
  await p.locator('.am-acc').first().getByRole('button', { name: 'Copy otpauth://', exact: true }).click();
  ok(/^otpauth:\/\/totp\/GitHub:alice%40example\.com\?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ/.test(await p.evaluate(() => navigator.clipboard.readText())), 'Copy otpauth:// copies valid URI');

  // ---- 4. Merge QR 2 of 2 by pasting URI -> all 2 QR codes complete + 3 unique accounts ----
  await p.locator('textarea').fill(`${uriPage1}\n${uriPage2}`); // includes duplicate page 1 + new page 2
  await p.getByRole('button', { name: 'Decode pasted URI', exact: true }).click();
  ok((await p.locator('.am-acc').count()) === 3, 'merged QR 2 of 2 with deduplication -> 3 total accounts');
  ok(/all 2 QR codes scanned/i.test(await p.locator('.am-batch').textContent()), 'multi-QR export marked complete');
  ok(/HOTP.*counter 7/i.test(await p.locator('.am-acc').nth(2).textContent()), 'HOTP account counter 7 shown');

  // Downloads (.txt & .json)
  const dlTxtP = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Download URIs (.txt)', exact: true }).click();
  ok((await dlTxtP).suggestedFilename() === '2fa-accounts-otpauth.txt', 'downloads 2fa-accounts-otpauth.txt');

  const dlJsonP = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Download JSON backup', exact: true }).click();
  ok((await dlJsonP).suggestedFilename() === '2fa-accounts-backup.json', 'downloads 2fa-accounts-backup.json');

  // Invalid URI error handling
  await p.locator('textarea').fill('https://not-a-migration-link.example');
  await p.getByRole('button', { name: 'Decode pasted URI', exact: true }).click();
  ok(/Expected an otpauth-migration/i.test(await p.locator('.am-status').textContent()), 'non-migration URI reports clear error');

  // Clear all wipes list
  await p.getByRole('button', { name: 'Clear all accounts', exact: true }).click();
  ok((await p.locator('.am-acc').count()) === 0, 'Clear all removes all decoded accounts');

  await checkGeometry(p, ok, 'desktop');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);

  // ---- 5. WCAG 2.2 A/AA & geometry both themes ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/authmigrate`);
    await ax.locator('textarea').fill(uriPage1);
    await ax.getByRole('button', { name: 'Decode pasted URI', exact: true }).click();
    await ax.locator('.am-acc').first().waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile ${scheme}`);
  }

  // ---- 6. Phone layout check ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'authmigrate', { ready: '.am-actions', buttons: ['Decode pasted URI'] });
};

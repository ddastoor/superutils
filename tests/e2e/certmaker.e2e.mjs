// Certificate Maker (#/certmaker, Software, PC only; potentials #26):
// Verifies zero WASM loaded on open, Dev Root CA + signed Leaf generation with optional PKCS#12 (.p12) download &
// ZIP bundle verification, PKCS#10 CSR generation, PEM <-> DER & PKCS#12 unpack round-trip, WCAG 2.2 A/AA light & dark,
// desktop/tablet geometry, and PC-only notice on phone.
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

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

  // ---- 1. Open #/certmaker: zero WASM loaded on open ----
  const p = await newPage({ viewport: { width: 1280, height: 900 } });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/certmaker`);
  await p.getByRole('button', { name: 'Generate certificate & key' }).waitFor();
  ok(!fetched.some((u) => /\.wasm/.test(u)), 'no wasm loaded on open');

  // ---- 2. Generate Dev Root CA + signed Leaf + PKCS#12 (.p12) ----
  await p.getByRole('radio', { name: 'Dev Root CA + signed leaf' }).click();
  await p.getByLabel('Common Name (CN)').fill('api.local');
  await p.getByLabel('PKCS#12 bundle password (optional)').fill('BundlePass!99');
  await p.getByRole('button', { name: 'Generate certificate & key' }).click();
  await p.locator('.cm-pem').nth(2).waitFor({ timeout: 20000 });

  const [zipDl] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: /Download api\.local-certs\.zip/ }).click(),
  ]);
  const zEntries = unzipSync(new Uint8Array(readFileSync(await zipDl.path())));
  ok(
    Boolean(zEntries['api.local.crt']) && Boolean(zEntries['api.local.key'])
    && Boolean(zEntries['api.local-fullchain.pem']) && Boolean(zEntries['root-ca.crt'])
    && Boolean(zEntries['api.local.p12']),
    `ZIP bundle contains cert, key, fullchain, root CA, and .p12 (${Object.keys(zEntries).join(', ')})`,
  );

  // ---- 3. Generate PKCS#10 CSR ----
  await p.getByRole('radio', { name: 'Generate CSR' }).click();
  await p.getByRole('button', { name: 'Generate CSR & private key' }).click();
  await p.locator('.cm-pem').first().waitFor({ timeout: 15000 });
  const csrPem = await p.locator('.cm-pem').first().innerText();
  ok(csrPem.includes('-----BEGIN CERTIFICATE REQUEST-----'), 'CSR PEM generated cleanly');

  // ---- 4. Convert mode: unpack the generated .p12 back into PEM certs & key ----
  await p.getByRole('radio', { name: 'PEM ⇄ DER ⇄ PFX' }).click();
  await p.locator('.cm-convert-wrap .drop input[type=file]').nth(1).setInputFiles({
    name: 'api.local.p12',
    mimeType: 'application/x-pkcs12',
    buffer: Buffer.from(zEntries['api.local.p12']),
  });
  await p.getByLabel('PKCS#12 unpack password').fill('BundlePass!99');
  await p.getByRole('button', { name: 'Unpack .p12 → PEM' }).click();
  await p.locator('.cm-convert-wrap .cm-pem').nth(2).waitFor({ timeout: 15000 });
  const unpackedText = await p.locator('.cm-convert-wrap').innerText();
  ok(unpackedText.includes('Extracted Certificate #1') && unpackedText.includes('Extracted Private Key #1'), 'PKCS#12 unpacked into PEM cert chain and private key');

  await checkGeometry(p, ok, 'desktop-1280');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);
  await p.close();

  // ---- 5. WCAG 2.2 A/AA in light & dark themes (desktop & tablet 1024px) ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/certmaker`);
    await ax.getByRole('button', { name: 'Generate certificate & key' }).click();
    await ax.locator('.cm-pem').first().waitFor({ timeout: 15000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(
      async (tags) => (await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] }))
        .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`),
      TAGS,
    );
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `desktop-1280-${scheme}`);
    await ax.setViewportSize({ width: 1024, height: 768 });
    await checkGeometry(ax, ok, `tablet-1024-${scheme}`);
    await ax.close();
  }

  // ---- 6. Phone direct-link shows PC-only notice (owner rule: Software tabs are PC only) ----
  const m = await newPage({ ...devices['iPhone 13'] });
  await m.goto(`${base}#/certmaker`);
  await m.locator('main').getByText(/computer|PC|desktop/i).first().waitFor({ timeout: 10000 });
  ok(/computer|PC|desktop/i.test(await m.locator('main').innerText()), 'phone shows PC-only notice for Software tool');
  await m.close();
};

// WireGuard Config Generator (#/wireguard, Software, PC only; potentials #27):
// Verifies phone PC-only notice, zero wasm loaded at open, full server + multi-peer config generation via libsodium.js,
// scannable QR SVG rendering via zxing-cpp, .zip bundle download, standalone keypair & RFC 7748 `wg pubkey` derivation,
// validation errors, layout geometry (zero overflow / clipping), and WCAG 2.2 A/AA in light & dark themes.
import { readFileSync } from 'node:fs';
const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, select, textarea, .wg-conf-card')) {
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

  // ---- 1. Phone: PC-only Software tab shows standard desktop notice ----
  const ph = await newPage({ ...devices['Pixel 7'] });
  await ph.goto(`${base}#/wireguard`);
  await ph.locator('main').waitFor();
  ok(/PC|computer|desktop|larger screen/i.test(await ph.locator('main').textContent()), 'mobile shows PC-only notice for Software tab');
  ok(!ph.errors.length, `mobile notice clean ${ph.errors.join(' | ')}`);

  // ---- 2. Desktop open: zero wasm fetched on open ----
  const p = await newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/wireguard`);
  await p.getByRole('button', { name: 'Generate keys & configs', exact: true }).waitFor();
  ok(!fetched.some((u) => /\.wasm|libsodium|zxing/.test(u)), 'no libsodium or zxing loaded on open');

  // ---- 3. Generate dual-stack server + 3 peer configs ----
  await p.getByRole('textbox', { name: 'Server public endpoint host' }).fill('vpn.myhome.net');
  await p.getByRole('textbox', { name: 'IPv6 ULA prefix (optional)' }).fill('fd42:42:42::/64');
  await p.getByRole('textbox', { name: 'Client peer names (comma-separated)' }).fill('pixel, macbook, ipad');
  await p.getByRole('button', { name: 'Generate keys & configs', exact: true }).click();
  await p.locator('.wg-conf-card').first().waitFor({ timeout: 10000 });

  ok((await p.locator('.wg-conf-card').count()) === 4, 'rendered 1 server + 3 peer config cards');
  const srvConf = await p.getByRole('textbox', { name: 'Server config wg0.conf' }).inputValue();
  const peerConf = await p.getByRole('textbox', { name: 'Client config pixel.conf' }).inputValue();
  ok(srvConf.includes('ListenPort = 51820') && srvConf.includes('fd42:42:42::1/64') && srvConf.includes('MASQUERADE'), 'wg0.conf contains ListenPort, IPv6, and NAT rules');
  ok(peerConf.includes('Endpoint = vpn.myhome.net:51820') && peerConf.includes('PresharedKey = ') && peerConf.includes('0.0.0.0/0, ::/0'), 'pixel.conf contains endpoint, PSK, and dual-stack full tunnel');

  // Copy pixel.conf
  await p.locator('.wg-conf-card').nth(1).getByRole('button', { name: 'Copy', exact: true }).click();
  ok((await p.evaluate(() => navigator.clipboard.readText())) === peerConf, 'Copy copies exact pixel.conf');

  // Show QR for pixel.conf -> renders SVG lazily
  await p.locator('.wg-conf-card').nth(1).getByRole('button', { name: 'Show QR for phone app', exact: true }).click();
  await p.locator('.wg-conf-card').nth(1).locator('.wg-qr svg').waitFor({ timeout: 10000 });
  ok(await p.locator('.wg-conf-card').nth(1).locator('.wg-qr svg').isVisible(), 'WireGuard phone QR SVG rendered');

  // Download all (.zip)
  const dlP = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Download all (.zip)', exact: true }).click();
  const dl = await dlP;
  ok(dl.suggestedFilename() === 'wireguard-configs.zip', `downloads wireguard-configs.zip (${dl.suggestedFilename()})`);

  // ---- 4. Standalone `wg pubkey` RFC 7748 derivation check ----
  const alicePriv = Buffer.from('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a', 'hex').toString('base64');
  const alicePub = Buffer.from('8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a', 'hex').toString('base64');
  await p.getByRole('textbox', { name: 'WireGuard private key' }).fill(alicePriv);
  await p.getByRole('button', { name: 'Derive public key', exact: true }).click();
  ok((await p.getByRole('textbox', { name: 'Derived WireGuard public key' }).inputValue()) === alicePub, 'Derive public key matches RFC 7748 Alice vector');

  // New keypair + PSK button
  await p.getByRole('button', { name: 'New keypair + PSK', exact: true }).click();
  ok((await p.getByRole('textbox', { name: 'Generated PresharedKey' }).inputValue()).length === 44, 'New keypair + PSK generates 44-char PSK');

  // Validation error on bad CIDR
  await p.getByRole('textbox', { name: 'IPv4 VPN subnet (CIDR)' }).fill('999.999.0.0/24');
  await p.getByRole('button', { name: 'Generate keys & configs', exact: true }).click();
  ok(/Invalid IPv4 VPN subnet/i.test(await p.locator('.wg-status').first().textContent()), 'invalid CIDR reports clear error');

  await checkGeometry(p, ok, 'desktop');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);

  // ---- 5. WCAG 2.2 A/AA & geometry light & dark ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/wireguard`);
    await ax.getByRole('button', { name: 'Generate keys & configs', exact: true }).click();
    await ax.locator('.wg-conf-card').first().waitFor({ timeout: 10000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`), TAGS);
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `desktop ${scheme}`);
  }
};

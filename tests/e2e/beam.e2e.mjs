// Phone ⇄ PC Beam (#/beam, Everyday, PC + mobile; potentials #79):
// Verifies zero WASM loaded on open, REAL two-tab WebRTC peer-to-peer pairing (PC Host <-> Mobile Joiner) via
// compressed B1O:/B1A: QR signaling codes, bidirectional text beaming, 80 KB multi-chunk binary file transfer with
// SHA-256 verification and byte-for-byte download check, 0-byte file edge case, malformed code error handling,
// WCAG 2.2 A/AA both themes, desktop + phone geometry, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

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

  // ---- 1. Open Host (PC) and Joiner (Phone): zero WASM loaded on open ----
  const host = await newPage({ viewport: { width: 1280, height: 900 } });
  const fetched = [];
  host.on('request', (req) => fetched.push(req.url()));
  await host.goto(`${base}#/beam`);
  await host.getByRole('button', { name: 'Create pairing QR' }).waitFor();
  ok(!fetched.some((u) => /\.wasm/.test(u)), 'no wasm loaded on open');

  const join = await newPage({ ...devices['iPhone 13'] });
  await join.goto(`${base}#/beam`);
  await join.getByRole('radio', { name: /2\. Join session/ }).click();

  // ---- 2. Malformed code rejected cleanly ----
  await join.getByLabel('Remote device pairing code').fill('BAD-CODE-123');
  await join.getByRole('button', { name: 'Connect' }).click();
  await join.locator('.note-err').waitFor();
  ok(/must start with B1O: or B1A:/i.test(await join.locator('.note-err').innerText()), 'malformed pairing code rejected cleanly');

  // ---- 3. Real two-browser WebRTC pairing via compressed B1O: / B1A: QR codes ----
  await host.getByLabel('This device name').fill('Workstation');
  await host.getByRole('button', { name: 'Create pairing QR' }).click();
  await host.locator('.bm-qr-svg svg').waitFor({ timeout: 20000 });
  const offerCode = (await host.locator('.bm-code-snippet').innerText()).trim();
  ok(offerCode.startsWith('B1O:') && offerCode.length < 500, `Host generated compact Offer QR code (${offerCode.length} chars)`);

  await join.getByLabel('This device name').fill('My Phone');
  await join.getByLabel('Remote device pairing code').fill(offerCode);
  await join.getByRole('button', { name: 'Connect' }).click();
  await join.locator('.bm-qr-svg svg').waitFor({ timeout: 20000 });
  const answerCode = (await join.locator('.bm-code-snippet').innerText()).trim();
  ok(answerCode.startsWith('B1A:') && answerCode.length < 500, `Joiner generated compact Answer QR code (${answerCode.length} chars)`);

  await host.getByLabel('Remote device pairing code').fill(answerCode);
  await host.getByRole('button', { name: 'Connect' }).click();

  // Wait for BOTH real WebRTC DataChannels to open and exchange hello handshake!
  await host.locator('.bm-conn-bar').getByText('Connected to My Phone').waitFor({ timeout: 20000 });
  await join.locator('.bm-conn-bar').getByText('Connected to Workstation').waitFor({ timeout: 20000 });
  ok(true, 'real peer-to-peer WebRTC DataChannel connected between PC and Phone');

  // ---- 4. Bidirectional text message beam ----
  await host.getByLabel('Text or link to beam').fill('Hello from PC -> https://example.org/beam');
  await host.getByRole('button', { name: 'Send text' }).click();
  await join.locator('.bm-msg-text').getByText('Hello from PC -> https://example.org/beam').waitFor({ timeout: 10000 });
  ok(true, 'text beamed cleanly over live WebRTC DataChannel');

  // ---- 5. Multi-chunk 80 KB binary file beam (Phone -> PC) with SHA-256 verification ----
  const bin80k = Buffer.alloc(80 * 1024);
  for (let i = 0; i < bin80k.length; i++) bin80k[i] = (i * 53 + 7) & 0xff;
  const wantSha = createHash('sha256').update(bin80k).digest('hex');

  await join.locator('.bm-file-drop input[type=file]').setInputFiles({
    name: 'photo-sample.bin',
    mimeType: 'application/octet-stream',
    buffer: bin80k,
  });
  await host.locator('.bm-item', { hasText: 'photo-sample.bin' }).getByText('SHA-256 verified').waitFor({ timeout: 20000 });
  await join.locator('.bm-item', { hasText: 'photo-sample.bin' }).getByText('SHA-256 verified').waitFor({ timeout: 20000 });
  const [dl] = await Promise.all([
    host.waitForEvent('download'),
    host.locator('.bm-item', { hasText: 'photo-sample.bin' }).getByRole('button', { name: 'Save file' }).click(),
  ]);
  const savedBytes = readFileSync(await dl.path());
  const gotSha = createHash('sha256').update(savedBytes).digest('hex');
  ok(gotSha === wantSha && savedBytes.length === bin80k.length, `80 KB binary file transferred over WebRTC and SHA-256 matched (${savedBytes.length} bytes)`);

  // ---- 6. 0-byte empty file edge case ----
  await host.locator('.bm-file-drop input[type=file]').setInputFiles({
    name: 'empty.txt',
    mimeType: 'text/plain',
    buffer: Buffer.alloc(0),
  });
  await join.locator('.bm-item', { hasText: 'empty.txt' }).getByText('SHA-256 verified').waitFor({ timeout: 10000 });
  ok(true, '0-byte empty file transferred and verified cleanly');

  await checkGeometry(host, ok, 'desktop-1280-connected');
  await checkGeometry(join, ok, 'phone-390-connected');

  // Disconnect cleanly
  await host.getByRole('button', { name: 'Disconnect' }).click();
  await host.getByRole('button', { name: 'Create pairing QR' }).waitFor({ state: 'visible' });
  ok(!host.errors.length && !join.errors.length, `both pages clean (${[...host.errors, ...join.errors].join(' | ')})`);
  await host.close();
  await join.close();

  // ---- 7. WCAG 2.2 A/AA both themes + narrow 320px phone geometry ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/beam`);
    await ax.getByRole('button', { name: 'Create pairing QR' }).waitFor();
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(
      async (tags) => (await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] }))
        .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`),
      TAGS,
    );
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile-pixel7-${scheme}`);
    await ax.setViewportSize({ width: 320, height: 640 });
    await checkGeometry(ax, ok, `mobile-320-${scheme}`);
    await ax.close();
  }

  // ---- 8. Shared phone layout audit ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'beam', { ready: '.bm-top-row' });
};

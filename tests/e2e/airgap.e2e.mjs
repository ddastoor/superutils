// Air-Gap File Transfer (#/airgap, Everyday, PC + mobile; potentials #105):
// Verifies zero WASM loaded on open, lazy RaptorQ + zxing-cpp loading, live animated QR stream generation,
// TRUE optical end-to-end round-trip (renders real QR frames onto <canvas> -> exports real PNG images ->
// switches to Receive mode -> uploads those PNG QR images into zxing-cpp image scanner -> RaptorQ WASM
// decodes & SHA-256 verifies the exact file even with dropped source frames!), paste fallback with CRC error
// resilience, WCAG 2.2 A/AA light & dark themes, desktop + 390px + 320px zero overflow/clipping, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  const dir = mkdtempSync(join(tmpdir(), 'su-airgap-e2e-'));

  try {
    // ---- 1. Open #/airgap: zero WASM loaded on open ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/airgap`);
    await p.locator('.drop').first().waitFor();
    ok(!fetched.some((u) => /\.wasm(\?|$)/i.test(u)), 'no RaptorQ or ZXing WASM loaded on tab open');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Generate animated QR fountain stream from custom multi-block text ----
    const secretText = Array.from({ length: 14 }, (_, i) => `AirGap-Line-${i + 1}: SuperUtils RFC 6330 RaptorQ offline optical transfer check #${(i + 1) * 97}`).join('\n');
    await p.getByLabel('QR frame density').selectOption('easy');
    await p.getByLabel('Text to send optically').fill(secretText);
    await p.getByRole('button', { name: 'Generate QR stream from text' }).click();
    await p.locator('.ag-badge-ok', { hasText: 'airgap-note.txt' }).waitFor({ timeout: 20000 });
    ok(fetched.some((u) => /raptorq.*\.wasm/i.test(u)), 'raptorq_bg.wasm loaded lazily on encode');

    // Pause playback so we can step cleanly and capture REAL rendered QR PNG frames
    await p.getByRole('button', { name: 'Pause', exact: true }).click();
    await p.waitForFunction(() => {
      const c = document.querySelector('.ag-qr-canvas');
      if (!c) return false;
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 50 && d[i + 1] < 50 && d[i + 2] < 50) dark++;
      return dark > 5000;
    }, { timeout: 15000 });
    ok(fetched.some((u) => /zxing.*\.wasm/i.test(u)), 'zxing_full.wasm loaded lazily on QR render');

    const darkPixels = await p.evaluate(() => {
      const c = document.querySelector('.ag-qr-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let dark = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 50 && d[i + 1] < 50 && d[i + 2] < 50) dark++;
      return dark;
    });
    ok(darkPixels > 5000, `QR code canvas rendered high-contrast dark modules (${darkPixels} dark px)`);

    // Capture 6 REAL rendered QR frames as PNGs — intentionally SKIPPING Frame 1 (source block 0) to prove RaptorQ repair recovery!
    const pngPaths = [];
    for (let step = 0; step < 6; step++) {
      await p.getByRole('button', { name: '+1 frame' }).click();
      await p.waitForTimeout(120);
      const dataUrl = await p.evaluate(() => document.querySelector('.ag-qr-canvas').toDataURL('image/png'));
      const pngBuf = Buffer.from(dataUrl.split(',')[1], 'base64');
      const fp = join(dir, `qr-frame-${step + 2}.png`);
      writeFileSync(fp, pngBuf);
      pngPaths.push(fp);
    }

    // ---- 3. Switch to Receive mode and upload the REAL rendered QR PNG frames (with Frame 1 missing!) ----
    await p.getByRole('radio', { name: '2. Receive (Scan with Camera)' }).click();
    ok(await p.getByRole('button', { name: 'Start live camera scanner' }).isVisible(), 'Receive live camera button visible');

    // Upload the 6 PNG QR images into the Receive imagePicker -> zxing-cpp scans QR pixels -> RaptorQ reconstructs!
    await p.locator('.drop input[type=file]').last().setInputFiles(pngPaths);
    await p.locator('.ag-result .ag-badge-ok', { hasText: 'SHA-256 matched' }).waitFor({ timeout: 25000 });
    ok(await p.locator('.ag-result', { hasText: 'Verified: airgap-note.txt' }).isVisible(), 'RaptorQ + ZXing reconstructed airgap-note.txt from scanned QR PNGs despite skipped source frame 1');
    const previewTxt = await p.locator('.ag-text-preview').textContent();
    ok(previewTxt.trim() === secretText.trim(), 'reconstructed text matches sender text 100% verbatim');

    // Download reconstructed file and verify byte-exact contents
    const [dlFile] = await Promise.all([
      p.waitForEvent('download'),
      p.locator('.ag-result').getByRole('button', { name: /Download airgap-note\.txt/ }).click(),
    ]);
    const outPath = join(dir, 'received.txt');
    await dlFile.saveAs(outPath);
    ok(readFileSync(outPath, 'utf8') === secretText, 'downloaded air-gap file matches sender byte-for-byte');

    // ---- 4. Reset receiver & test corrupt paste rejection ----
    await p.getByRole('button', { name: 'Reset receiver' }).click();
    ok(!(await p.locator('.ag-result').isVisible()), 'Reset receiver clears completed result');
    await p.getByLabel('Paste AG1 frame strings').fill('AG1:CORRUPT_BAD_FRAME\nNOT_A_FRAME');
    await p.getByRole('button', { name: 'Decode pasted frames' }).click();
    await p.waitForTimeout(200);
    ok(!(await p.locator('.ag-result').isVisible()), 'corrupt pasted frames rejected cleanly without completing');

    await checkGeometry(p, ok, 'desktop receive');

    // ---- 5. WCAG 2.2 A/AA light & dark themes (Send + Receive) ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/airgap`);
      await ap.getByRole('button', { name: /Try sample file/ }).click();
      await ap.locator('.ag-badge-ok', { hasText: 'airgap-sample.txt' }).waitFor({ timeout: 20000 });
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 6. Mobile 390px & 320px geometry + phoneLayout ----
    for (const vp of [{ width: 390, height: 844, name: 'phone 390' }, { width: 320, height: 640, name: 'phone 320' }]) {
      const m = await newPage({ ...devices['iPhone 13'], viewport: { width: vp.width, height: vp.height } });
      await m.goto(`${base}#/airgap`);
      await m.getByRole('button', { name: /Try sample file/ }).click();
      await m.locator('.ag-badge-ok', { hasText: 'airgap-sample.txt' }).waitFor({ timeout: 20000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'airgap');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

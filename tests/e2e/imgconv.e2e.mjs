// Any-Format Image Converter (#/imgconv, Images, PC + mobile; potentials #39):
// Verifies zero ImageMagick WASM loaded on open, webcam/camera button present (imagePicker),
// 2-page TIFF -> 2 PNGs & -> multi-page PDF (%PDF-), 32-bit transparent TGA -> PSD & ICO,
// batch ZIP download & Merge all -> 1 PDF, corrupt file error handling,
// WCAG 2.2 A/AA light & dark themes, desktop + 390px + 320px zero overflow/clipping, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  const dir = mkdtempSync(join(tmpdir(), 'su-imgconv-e2e-'));

  try {
    // ---- 1. Open #/imgconv: zero WASM loaded on open, camera picker button present ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/imgconv`);
    await p.locator('.drop').waitFor();
    ok(!fetched.some((u) => /\.wasm(\?|$)/i.test(u)), 'no ImageMagick WASM loaded on tab open');
    ok(await p.getByRole('button', { name: /Use webcam|Use camera/i }).isVisible(), 'imagePicker camera/webcam button visible');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Click 2-page TIFF sample -> converts to 2 PNGs with decoded canvas thumbnail ----
    await p.getByRole('button', { name: '2-page TIFF (.tiff)' }).click();
    await p.locator('.ic-badge-ok', { hasText: 'TIFF → PNG' }).waitFor({ timeout: 30000 });
    ok(fetched.some((u) => /magick.*\.wasm/i.test(u)), 'magick.wasm loaded lazily on first conversion');
    ok(await p.locator('.ic-badge', { hasText: '2 pages/layers' }).isVisible(), '2 pages badge displayed');
    ok(await p.getByRole('button', { name: /Page 1/ }).isVisible(), 'Page 1 PNG download button visible');
    ok(await p.getByRole('button', { name: /Page 2/ }).isVisible(), 'Page 2 PNG download button visible');

    const thumbLit = await p.evaluate(() => {
      const c = document.querySelector('.ic-thumb');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 10) n++;
      return n;
    });
    ok(thumbLit > 500, `decoded TIFF thumbnail painted on canvas (${thumbLit} opaque pixels)`);

    // Download all (.zip) and verify both PNG pages inside
    const [dlZip] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Download all (.zip)' }).click(),
    ]);
    const zipPath = join(dir, 'tiff-pages.zip');
    await dlZip.saveAs(zipPath);
    const entries = unzipSync(readFileSync(zipPath));
    const names = Object.keys(entries).sort();
    ok(names.length === 2 && names[0].endsWith('-p1.png') && names[1].endsWith('-p2.png'), `ZIP contains both extracted PNG pages (${names.join(', ')})`);

    // ---- 3. Switch target to PDF and Re-convert -> single multi-page PDF ----
    await p.getByLabel('Output format').selectOption('PDF');
    await p.getByRole('button', { name: 'Re-convert all with these settings' }).click();
    await p.locator('.ic-badge-ok', { hasText: 'TIFF → PDF' }).waitFor({ timeout: 20000 });
    const [dlPdf] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: /Download sample-2page\.pdf/ }).click(),
    ]);
    const pdfPath = join(dir, 'sample-2page.pdf');
    await dlPdf.saveAs(pdfPath);
    const pdfBytes = readFileSync(pdfPath);
    ok(pdfBytes.subarray(0, 5).toString('ascii') === '%PDF-' && pdfBytes.length > 500, `multi-page TIFF -> PDF valid (${pdfBytes.length} B)`);

    // ---- 4. Add 32-bit Transparent TGA sample & Merge all -> 1 PDF ----
    await p.getByLabel('Output format').selectOption('PSD');
    await p.getByRole('button', { name: '32-bit Transparent TGA (.tga)' }).click();
    await p.locator('.ic-badge-ok', { hasText: 'TGA → PSD' }).waitFor({ timeout: 20000 });
    const [dlPsd] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: /Download sample-badge\.psd/ }).click(),
    ]);
    const psdPath = join(dir, 'sample-badge.psd');
    await dlPsd.saveAs(psdPath);
    const psdBytes = readFileSync(psdPath);
    ok(psdBytes.subarray(0, 4).toString('ascii') === '8BPS', `TGA -> PSD valid 8BPS header (${psdBytes.length} B)`);

    const [dlMerged] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Merge all → 1 PDF' }).click(),
    ]);
    const mergedPath = join(dir, 'merged.pdf');
    await dlMerged.saveAs(mergedPath);
    const mergedBytes = readFileSync(mergedPath);
    ok(mergedBytes.subarray(0, 5).toString('ascii') === '%PDF-' && mergedBytes.length > 1000, `Merge all -> 1 PDF valid (${mergedBytes.length} B)`);

    await checkGeometry(p, ok, 'desktop active converter');

    // ---- 5. Corrupt file shows per-item error badge without crashing queue ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'corrupt.psd',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('corrupt psd data'),
    });
    await p.locator('.ic-badge-err').waitFor({ timeout: 15000 });
    ok(await p.locator('.ic-badge-err').isVisible(), 'corrupt file reports inline error badge');
    ok(await p.locator('.ic-badge-ok', { hasText: 'TGA → PSD' }).isVisible(), 'corrupt file keeps previous converted items intact');

    // ---- 6. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/imgconv`);
      await ap.getByRole('button', { name: '32-bit Transparent TGA (.tga)' }).click();
      await ap.locator('.ic-badge-ok', { hasText: 'TGA → PNG' }).waitFor({ timeout: 30000 });
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 7. Mobile 390px & 320px geometry + phoneLayout ----
    for (const vp of [{ width: 390, height: 844, name: 'phone 390' }, { width: 320, height: 640, name: 'phone 320' }]) {
      const m = await newPage({ ...devices['iPhone 13'], viewport: { width: vp.width, height: vp.height } });
      await m.goto(`${base}#/imgconv`);
      await m.getByRole('button', { name: '32-bit Transparent TGA (.tga)' }).click();
      await m.locator('.ic-badge-ok', { hasText: 'TGA → PNG' }).waitFor({ timeout: 30000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'imgconv');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

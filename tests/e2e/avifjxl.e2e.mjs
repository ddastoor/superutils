// AVIF / JPEG XL Converter (#/avifjxl, Images, PC + mobile; potentials #7):
// Verifies zero WASM loaded on open, PNG → AVIF & PNG → JPEG XL encoding (lazily loading single-thread WASM codecs),
// real downloaded .avif & .jxl magic-byte inspection, round-trip decoding of .avif + .jxl → PNG batch ZIP verified via
// unzipSync + PNG IHDR header, camera/webcam button compliance, corrupt file error handling, WCAG 2.2 A/AA light & dark,
// desktop + 390px + 320px zero overflow/clipping, and phoneLayout.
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
  const dir = mkdtempSync(join(tmpdir(), 'su-avifjxl-e2e-'));

  try {
    const pngFixture = readFileSync(new URL('../fixtures/images/coffee.png', import.meta.url));

    // ---- 1. Open #/avifjxl: zero WASM loaded on open, webcam button present ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/avifjxl`);
    await p.locator('.drop').waitFor();
    ok(!fetched.some((u) => /avif_enc|avif_dec|jxl_enc|jxl_dec|\.wasm/i.test(u)), 'no AVIF/JXL WASM loaded on tab open');
    ok((await p.getByRole('button', { name: /camera|webcam/i }).count()) >= 1, 'camera/webcam button present beside image picker');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Convert PNG → AVIF (default output) ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'coffee.png',
      mimeType: 'image/png',
      buffer: pngFixture,
    });
    await p.locator('.aj-row').first().waitFor({ timeout: 25000 });
    ok(fetched.some((u) => /avif_enc.*\.wasm/i.test(u)), 'avif_enc.wasm loaded lazily on first AVIF encode');
    ok(!fetched.some((u) => /jxl_enc.*\.wasm/i.test(u)), 'jxl_enc.wasm not fetched while only AVIF was used');
    ok((await p.locator('.aj-name').first().textContent()) === 'coffee.avif', 'output named coffee.avif');

    const [dlAvif] = await Promise.all([
      p.waitForEvent('download'),
      p.locator('.aj-row').first().getByRole('button', { name: 'Save' }).click(),
    ]);
    const avifPath = join(dir, 'coffee.avif');
    await dlAvif.saveAs(avifPath);
    const avifBytes = readFileSync(avifPath);
    ok(avifBytes.subarray(4, 8).toString('ascii') === 'ftyp' && avifBytes.subarray(8, 32).toString('ascii').includes('avif'), `downloaded AVIF has valid ISO-BMFF ftyp/avif header (${avifBytes.length} B)`);

    // ---- 3. Switch to JPEG XL & Re-convert ----
    await p.getByRole('radio', { name: 'JPEG XL' }).click();
    await p.getByRole('button', { name: 'Re-convert with current settings' }).click();
    await p.locator('.aj-name', { hasText: 'coffee.jxl' }).waitFor({ timeout: 25000 });
    ok(fetched.some((u) => /jxl_enc.*\.wasm/i.test(u)), 'jxl_enc.wasm loaded lazily on JXL encode');
    ok(await p.locator('.aj-thumb').first().getAttribute('src').then((s) => !!s && s.startsWith('data:image/png')), 'JXL result displays decoded canvas thumbnail preview');

    const [dlJxl] = await Promise.all([
      p.waitForEvent('download'),
      p.locator('.aj-row').first().getByRole('button', { name: 'Save' }).click(),
    ]);
    const jxlPath = join(dir, 'coffee.jxl');
    await dlJxl.saveAs(jxlPath);
    const jxlBytes = readFileSync(jxlPath);
    const isJxlMagic = (jxlBytes[0] === 0xff && jxlBytes[1] === 0x0a) || jxlBytes.subarray(4, 8).toString('ascii') === 'JXL ';
    ok(isJxlMagic, `downloaded JXL has valid JPEG XL magic signature (${jxlBytes.length} B)`);

    // ---- 4. Clear, switch output to PNG, upload BOTH .avif & .jxl → batch ZIP round-trip ----
    await p.getByRole('button', { name: 'Clear all' }).click();
    await p.getByRole('radio', { name: 'PNG' }).click();
    await p.locator('.drop input[type=file]').setInputFiles([
      { name: 'from-avif.avif', mimeType: 'image/avif', buffer: avifBytes },
      { name: 'from-jxl.jxl', mimeType: 'image/jxl', buffer: jxlBytes },
    ]);
    await p.locator('.aj-row').nth(1).waitFor({ timeout: 25000 });
    ok(fetched.some((u) => /avif_dec.*\.wasm/i.test(u)) && fetched.some((u) => /jxl_dec.*\.wasm/i.test(u)), 'both avif_dec.wasm and jxl_dec.wasm loaded on AVIF+JXL decode');

    const [dlZip] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Download all (.zip)' }).click(),
    ]);
    const zipPath = join(dir, 'converted-png.zip');
    await dlZip.saveAs(zipPath);
    const entries = unzipSync(new Uint8Array(readFileSync(zipPath)));
    ok('from-avif.png' in entries && 'from-jxl.png' in entries, 'batch ZIP contains both decoded PNGs');
    const isPng = (u8) => u8.length > 24 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47;
    ok(isPng(entries['from-avif.png']) && isPng(entries['from-jxl.png']), 'both round-tripped PNGs have valid PNG magic headers');

    await checkGeometry(p, ok, 'desktop active results');

    // ---- 5. Corrupt file error handling ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'broken.jxl',
      mimeType: 'image/jxl',
      buffer: Buffer.from('not a valid jxl image'),
    });
    await p.locator('.note-err').first().waitFor({ timeout: 10000 });
    ok((await p.locator('.aj-row').count()) === 2, 'corrupt file reports error without losing valid results');

    // ---- 6. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/avifjxl`);
      await ap.locator('.drop input[type=file]').setInputFiles({
        name: 'coffee.png',
        mimeType: 'image/png',
        buffer: pngFixture,
      });
      await ap.locator('.aj-row').first().waitFor({ timeout: 25000 });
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
      await m.goto(`${base}#/avifjxl`);
      await m.locator('.drop input[type=file]').setInputFiles({
        name: 'coffee.png',
        mimeType: 'image/png',
        buffer: pngFixture,
      });
      await m.locator('.aj-row').first().waitFor({ timeout: 25000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'avifjxl');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

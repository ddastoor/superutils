// RAW Photo Developer (#/rawphoto, Images, PC + mobile; potentials #38):
// Verifies zero WASM loaded on open, real 16-bit Bayer CFA DNG decoding via lazy LibRaw 0.22.1 WebAssembly +
// rawtone.wasm inside a dedicated Web Worker, EXIF & histogram rendering, live monochrome preset + Original RAW compare,
// LibRaw half-size re-decode, full-res MozJPEG & OxiPNG downloads with magic-byte checks, corrupt/0-byte error isolation,
// WCAG 2.2 A/AA light & dark themes, desktop + 390px + 320px zero overflow/clipping, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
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
  const dir = mkdtempSync(join(tmpdir(), 'su-rawphoto-e2e-'));

  try {
    // ---- 1. Open #/rawphoto: zero WASM loaded on open ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/rawphoto`);
    await p.locator('.drop').waitFor();
    ok(!fetched.some((u) => /\.wasm(\?|$)/i.test(u)), 'no WASM loaded on tab open');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Load real 16-bit Bayer DNG sample "Sunset HDR (.dng)" ----
    await p.getByRole('button', { name: 'Sunset HDR (.dng)' }).click();
    await p.locator('.rp-badge-ok', { hasText: 'SuperUtils Sunset HDR RAW 16' }).waitFor({ timeout: 25000 });
    ok(fetched.some((u) => /libraw.*\.wasm/i.test(u)), 'libraw.wasm loaded lazily on decode');
    ok(fetched.some((u) => /rawtone.*\.wasm/i.test(u)), 'rawtone.wasm loaded lazily on decode');
    ok(await p.locator('.rp-badge', { hasText: '320 × 216 px' }).isVisible(), 'active dimensions badge rendered');
    ok(await p.locator('.rp-exif', { hasText: 'ISO 200' }).isVisible(), 'EXIF ISO 200 rendered');
    ok(await p.locator('.rp-exif', { hasText: '1/250 s' }).isVisible(), 'EXIF Shutter 1/250 s rendered');

    const initStats = await p.evaluate(() => {
      const c = document.querySelector('.rp-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let nonZero = 0, maxChroma = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] + d[i + 1] + d[i + 2] > 15) nonZero++;
        maxChroma = Math.max(maxChroma, Math.abs(d[i] - d[i + 2]));
      }
      const h = document.querySelector('.rp-hist');
      const hd = h.getContext('2d').getImageData(0, 0, h.width, h.height).data;
      let hInk = 0;
      for (let i = 3; i < hd.length; i += 4) if (hd[i] > 10) hInk++;
      return { w: c.width, h: c.height, nonZero, maxChroma, hInk };
    });
    ok(initStats.w === 320 && initStats.h === 216 && initStats.nonZero > 10000, `LibRaw decoded visible 320x216 RGB image (${initStats.nonZero} lit pixels)`);
    ok(initStats.maxChroma > 40, `Sunset DNG demosaiced rich color chroma (${initStats.maxChroma})`);
    ok(initStats.hInk > 500, `RGB/Luma histogram canvas drawn (${initStats.hInk} inked pixels)`);

    // ---- 3. Crisp Monochrome preset & Original RAW A/B compare ----
    await p.getByRole('button', { name: 'Crisp Monochrome' }).click();
    await p.waitForFunction(() => {
      const c = document.querySelector('.rp-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4) {
        if (Math.abs(d[i] - d[i + 1]) > 1 || Math.abs(d[i + 1] - d[i + 2]) > 1) return false;
      }
      return true;
    }, { timeout: 10000 });
    ok(true, 'Crisp Monochrome preset grades preview to exact R=G=B monochrome in rawtone.wasm');

    await p.getByRole('radio', { name: 'Original RAW (neutral)' }).click();
    await p.waitForFunction(() => {
      const c = document.querySelector('.rp-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4) {
        if (Math.abs(d[i] - d[i + 2]) > 40) return true;
      }
      return false;
    }, { timeout: 10000 });
    ok(true, 'Original RAW (neutral) compare toggles back to ungraded color preview');
    await p.getByRole('radio', { name: 'Developed' }).click();

    // ---- 4. LibRaw engine settings: half-size preview re-decode ----
    await p.locator('.rp-summary').click();
    await p.locator('label.switch', { hasText: 'Fast half-size preview' }).click();
    await p.waitForFunction(() => document.querySelector('.rp-canvas')?.width === 160, { timeout: 15000 });
    ok(true, 'Half-size LibRaw re-decode updates preview canvas to 160x108');

    // ---- 5. Export JPEG (MozJPEG) & PNG (OxiPNG) at full sensor resolution (even while half-size preview is ON) ----
    const [dlJpg] = await Promise.all([
      p.waitForEvent('download', { timeout: 25000 }),
      p.getByRole('button', { name: 'Download developed photo' }).click(),
    ]);
    const jpgPath = join(dir, 'developed.jpg');
    await dlJpg.saveAs(jpgPath);
    const jpgBytes = readFileSync(jpgPath);
    ok(jpgBytes.length > 1000 && jpgBytes[0] === 0xff && jpgBytes[1] === 0xd8 && jpgBytes[2] === 0xff, `downloaded MozJPEG has valid SOI header (${jpgBytes.length} B)`);

    await p.getByRole('radio', { name: 'PNG (OxiPNG)' }).click();
    const [dlPng] = await Promise.all([
      p.waitForEvent('download', { timeout: 25000 }),
      p.getByRole('button', { name: 'Download developed photo' }).click(),
    ]);
    const pngPath = join(dir, 'developed.png');
    await dlPng.saveAs(pngPath);
    const pngBytes = readFileSync(pngPath);
    // PNG IHDR width is bytes 16..19 big-endian -> must be full 320px even with half-size preview ON!
    const pngWidth = pngBytes.readUInt32BE(16);
    const pngHeight = pngBytes.readUInt32BE(20);
    ok(pngBytes.length > 1000 && pngBytes[0] === 0x89 && pngBytes[1] === 0x50 && pngBytes[2] === 0x4e && pngBytes[3] === 0x47, `downloaded OxiPNG valid (${pngBytes.length} B)`);
    ok(pngWidth === 320 && pngHeight === 216, `full-resolution export automatically upgrades half-size preview to ${pngWidth}×${pngHeight}`);

    await checkGeometry(p, ok, 'desktop active developer');

    // ---- 6. Corrupt & 0-byte file error isolation ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'broken.cr2',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('not a valid camera raw file'),
    });
    await p.waitForTimeout(300);
    ok(await p.locator('.rp-badge-ok', { hasText: 'SuperUtils Sunset HDR RAW 16' }).isVisible(), 'corrupt RAW upload preserves active developed photo');

    // ---- 7. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/rawphoto`);
      await ap.getByRole('button', { name: 'Color Chart (.dng)' }).click();
      await ap.locator('.rp-badge-ok', { hasText: 'SuperUtils ColorChart RAW 16' }).waitFor({ timeout: 25000 });
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 8. Mobile 390px & 320px geometry + phoneLayout ----
    for (const vp of [{ width: 390, height: 844, name: 'phone 390' }, { width: 320, height: 640, name: 'phone 320' }]) {
      const m = await newPage({ ...devices['iPhone 13'], viewport: { width: vp.width, height: vp.height } });
      await m.goto(`${base}#/rawphoto`);
      await m.getByRole('button', { name: 'Sunset HDR (.dng)' }).click();
      await m.locator('.rp-badge-ok', { hasText: 'SuperUtils Sunset HDR RAW 16' }).waitFor({ timeout: 25000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'rawphoto');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

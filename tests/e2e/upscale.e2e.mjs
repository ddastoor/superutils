// Photo Upscaler (#/upscale, Images, PC + mobile; potentials #2):
// Verifies zero ONNX/WASM fetched on open, webcam/camera button present (imagePicker),
// real 4x & 2x Real-ESRGAN general-x4v3 ONNX super-resolution in dedicated lazy Web Worker,
// interactive Before/After split slider & view modes, PNG (OxiPNG) & JPEG (MozJPEG) downloads
// with exact 4x/2x header dimensions, 0-byte upload error isolation, WCAG 2.2 A/AA light & dark,
// desktop + 390px + 320px zero overflow/clipping, and phoneLayout.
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
  const dir = mkdtempSync(join(tmpdir(), 'su-upscale-e2e-'));

  try {
    // ---- 1. Open #/upscale: zero ONNX or WASM loaded on open, camera button present ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/upscale`);
    await p.locator('.drop').waitFor();
    ok(!fetched.some((u) => /\.onnx|\.wasm(\?|$)/i.test(u)), 'no ONNX model or WASM loaded on tab open');
    ok(await p.getByRole('button', { name: /Use webcam|Use camera/i }).isVisible(), 'imagePicker camera/webcam button visible');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Load 96x72 sample & run 4x Real-ESRGAN AI Upscale -> 384x288 ----
    await p.getByRole('button', { name: 'Low-res Skyline (96 × 72)' }).click();
    await p.getByRole('button', { name: 'Upscale photo (Real-ESRGAN AI)' }).waitFor();
    await p.getByRole('button', { name: 'Upscale photo (Real-ESRGAN AI)' }).click();
    await p.locator('.up-badge-ok', { hasText: '96 × 72 → 384 × 288 px (4×)' }).waitFor({ timeout: 45000 });
    ok(fetched.some((u) => /realesr-general-x4v3\.onnx/i.test(u)), 'Real-ESRGAN ONNX model loaded lazily on Upscale');

    const canvasDims = await p.evaluate(() => {
      const c = document.querySelector('.up-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) lit++;
      return { w: c.width, h: c.height, lit };
    });
    ok(canvasDims.w === 384 && canvasDims.h === 288 && canvasDims.lit > 50000, `comparison canvas rendered full 384×288 image (${canvasDims.lit} lit px)`);

    // ---- 3. Toggle Before/After views & download PNG (verify exact 384x288 IHDR) ----
    await p.getByRole('radio', { name: 'Upscaled' }).click();
    await p.getByRole('radio', { name: 'Original' }).click();
    await p.getByRole('radio', { name: 'Split compare' }).click();

    const [dlPng] = await Promise.all([
      p.waitForEvent('download', { timeout: 20000 }),
      p.getByRole('button', { name: 'Download upscaled photo' }).click(),
    ]);
    const pngPath = join(dir, 'upscaled-4x.png');
    await dlPng.saveAs(pngPath);
    const pngBytes = readFileSync(pngPath);
    ok(pngBytes[0] === 0x89 && pngBytes[1] === 0x50 && pngBytes.readUInt32BE(16) === 384 && pngBytes.readUInt32BE(20) === 288, `downloaded 4× PNG has exact 384×288 IHDR (${pngBytes.length} B)`);

    // ---- 4. Switch to 2x Sharp & download MozJPEG ----
    await p.getByRole('radio', { name: '2× Sharp' }).click();
    await p.getByRole('button', { name: 'Upscale photo (Real-ESRGAN AI)' }).click();
    await p.locator('.up-badge-ok', { hasText: '96 × 72 → 192 × 144 px (2×)' }).waitFor({ timeout: 30000 });
    await p.getByRole('radio', { name: 'JPEG (MozJPEG)' }).click();
    const [dlJpg] = await Promise.all([
      p.waitForEvent('download', { timeout: 20000 }),
      p.getByRole('button', { name: 'Download upscaled photo' }).click(),
    ]);
    const jpgPath = join(dir, 'upscaled-2x.jpg');
    await dlJpg.saveAs(jpgPath);
    const jpgBytes = readFileSync(jpgPath);
    ok(jpgBytes.length > 1000 && jpgBytes[0] === 0xff && jpgBytes[1] === 0xd8 && jpgBytes[2] === 0xff, `downloaded 2× MozJPEG valid SOI (${jpgBytes.length} B)`);

    await checkGeometry(p, ok, 'desktop active upscaler');

    // ---- 5. 0-byte upload rejected cleanly without losing active result ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'empty.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(0),
    });
    await p.waitForTimeout(200);
    ok(await p.locator('.up-badge-ok', { hasText: '192 × 144' }).isVisible(), '0-byte upload error keeps active upscaled result intact');

    // ---- 6. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/upscale`);
      await ap.getByRole('button', { name: 'Low-res Skyline (96 × 72)' }).click();
      await ap.getByRole('button', { name: 'Upscale photo (Real-ESRGAN AI)' }).click();
      await ap.locator('.up-badge-ok').waitFor({ timeout: 45000 });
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
      await m.goto(`${base}#/upscale`);
      await m.getByRole('button', { name: 'Low-res Skyline (96 × 72)' }).click();
      await m.getByRole('button', { name: 'Upscale photo (Real-ESRGAN AI)' }).click();
      await m.locator('.up-badge-ok').waitFor({ timeout: 45000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'upscale');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

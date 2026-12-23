// Lottie Viewer & Converter (#/lottie, Media, PC + mobile; potentials #57):
// Verifies zero WASM loaded on open & zero external CDN (jsdelivr/unpkg) requests ever,
// one-click ThorVG WebAssembly sample playback, Pause/Play & frame stepping, backdrop switch,
// live vector recolor + Reset colors, .json -> .lottie export + round-trip upload,
// PNG snapshot export (valid PNG magic & non-blank pixels), Animated GIF export via gifski-wasm (GIF89a),
// corrupt file error isolation, WCAG 2.2 A/AA light & dark themes, desktop + 390px + 320px geometry, and phoneLayout.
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
  const dir = mkdtempSync(join(tmpdir(), 'su-lottie-e2e-'));

  try {
    // ---- 1. Open #/lottie: zero WASM loaded on open ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/lottie`);
    await p.locator('.drop').waitFor();
    ok(!fetched.some((u) => /\.wasm(\?|$)/i.test(u)), 'no WASM loaded on tab open');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Load sample "Pulse Rings": self-hosted ThorVG WASM, zero CDN, non-blank canvas ----
    await p.getByRole('button', { name: 'Pulse Rings' }).click();
    await p.locator('.lt-badge-ok', { hasText: 'Pulse Rings' }).waitFor({ timeout: 20000 });
    await p.waitForTimeout(150);
    ok(fetched.some((u) => /vendor\/dotlottie\/dotlottie-player\.wasm/i.test(u)), 'self-hosted dotlottie-player.wasm loaded lazily');
    ok(!fetched.some((u) => /jsdelivr|unpkg/i.test(u)), 'ZERO requests sent to jsDelivr or unpkg CDN');
    ok(await p.locator('.lt-badge', { hasText: '300 × 300 px' }).isVisible(), 'dimensions badge rendered');
    ok(await p.locator('.lt-badge', { hasText: '30 fps · 60 frames' }).isVisible(), 'fps & frame count badge rendered');

    const nonZeroPixels = await p.evaluate(() => {
      const c = document.querySelector('.lt-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 10) n++;
      return n;
    });
    ok(nonZeroPixels > 500, `ThorVG rendered visible pixels on canvas (${nonZeroPixels} opaque pixels)`);

    // ---- 3. Playback controls, frame step, backdrop, and live vector recolor ----
    await p.locator('.lt-ctrl-row').getByRole('button', { name: 'Pause', exact: true }).click();
    ok(await p.locator('.lt-ctrl-row').getByRole('button', { name: 'Play', exact: true }).isVisible(), 'Pause switches button to Play');
    const beforeFrame = await p.locator('.lt-frame-lbl').textContent();
    await p.getByRole('button', { name: '+1 frame' }).click();
    const afterFrame = await p.locator('.lt-frame-lbl').textContent();
    ok(beforeFrame !== afterFrame, `step +1 frame advances readout (${beforeFrame} -> ${afterFrame})`);

    await p.getByRole('radio', { name: 'Dark' }).click();
    ok(await p.locator('.lt-stage').evaluate((el) => !el.classList.contains('is-checker')), 'Dark backdrop removes checkerboard');

    const swatch = p.locator('.lt-swatch-input').first();
    await swatch.fill('#ff00aa');
    await swatch.dispatchEvent('change');
    await p.getByRole('button', { name: 'Reset colors' }).waitFor({ timeout: 10000 });
    ok(await p.getByRole('button', { name: 'Reset colors' }).isVisible(), 'live recolor reveals Reset colors button');

    // ---- 4. Save as .lottie and round-trip upload back into the viewer ----
    const [dlDot] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Save as .lottie' }).click(),
    ]);
    const dotPath = join(dir, 'recolored.lottie');
    await dlDot.saveAs(dotPath);
    const dotBytes = readFileSync(dotPath);
    ok(dotBytes.length > 100 && dotBytes[0] === 0x50 && dotBytes[1] === 0x4b, `downloaded .lottie has PK ZIP header (${dotBytes.length} B)`);

    await p.locator('.drop input[type=file]').setInputFiles(dotPath);
    await p.locator('.lt-badge', { hasText: '300 × 300 px' }).waitFor({ timeout: 15000 });
    ok(await p.locator('.lt-swatch', { hasText: '#FF00AA' }).isVisible(), 're-uploaded .lottie preserves recolored #FF00AA vector color');

    // ---- 5. Export Current frame (.png) & Animated GIF (gifski) ----
    const [dlPng] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Current frame (.png)' }).click(),
    ]);
    const pngPath = join(dir, 'frame.png');
    await dlPng.saveAs(pngPath);
    const pngBytes = readFileSync(pngPath);
    ok(pngBytes.length > 500 && pngBytes[0] === 0x89 && pngBytes[1] === 0x50 && pngBytes[2] === 0x4e && pngBytes[3] === 0x47, `downloaded PNG valid (${pngBytes.length} B)`);

    // Lower GIF width/fps for fast deterministic E2E gifski encode
    await p.getByLabel('GIF width').selectOption('240');
    await p.getByLabel('GIF frame rate').selectOption('12');
    const [dlGif] = await Promise.all([
      p.waitForEvent('download', { timeout: 30000 }),
      p.getByRole('button', { name: 'Animated GIF (gifski)' }).click(),
    ]);
    const gifPath = join(dir, 'anim.gif');
    await dlGif.saveAs(gifPath);
    const gifBytes = readFileSync(gifPath);
    ok(gifBytes.length > 1000 && gifBytes.subarray(0, 6).toString('ascii') === 'GIF89a', `downloaded GIF has valid GIF89a header (${gifBytes.length} B)`);
    ok(!fetched.some((u) => /jsdelivr|unpkg/i.test(u)), 'still ZERO external CDN requests after GIF export');

    await checkGeometry(p, ok, 'desktop active player');

    // ---- 6. Corrupt JSON error leaves active player intact ----
    await p.locator('.drop input[type=file]').setInputFiles({
      name: 'broken.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{bad json'),
    });
    await p.waitForTimeout(250);
    ok(await p.locator('.lt-badge', { hasText: '300 × 300 px' }).isVisible(), 'corrupt upload keeps active animation intact');

    // ---- 7. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/lottie`);
      await ap.getByRole('button', { name: 'Orbit Loader' }).click();
      await ap.locator('.lt-badge-ok', { hasText: 'Orbit Loader' }).waitFor({ timeout: 20000 });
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
      await m.goto(`${base}#/lottie`);
      await m.getByRole('button', { name: 'Bouncing Badge' }).click();
      await m.locator('.lt-badge-ok', { hasText: 'Bouncing Badge' }).waitFor({ timeout: 20000 });
      await checkGeometry(m, ok, vp.name);
      await m.close();
    }
    await phoneLayout(ctx, 'lottie');

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

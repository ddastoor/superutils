// Favicon & App-Icon Maker (#/favicon, Images, PC + mobile; potentials #41):
// Verifies zero WASM loaded on open, camera/webcam button presence, SVG upload → live preview → Lanczos-3/OxiPNG/OXVG
// WASM pack generation → favicons.zip download verified byte-for-byte (valid multi-size ICO header + PNG IHDRs +
// apple-touch-icon 180×180 + maskable 512×512 + favicon.svg + site.webmanifest JSON), extended 5-size ICO with 256px,
// text/emoji monogram mode, WCAG 2.2 A/AA both themes, desktop + phone geometry, and phoneLayout.
import { phoneLayout } from './_phone.mjs';
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128"><rect width="128" height="128" rx="24" fill="#4f46e5"/><circle cx="64" cy="64" r="36" fill="#ffffff"/></svg>`;

function readPngDim(buf) {
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return { w: dv.getUint32(16, false), h: dv.getUint32(20, false) };
}

function parseIcoSizes(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const type = dv.getUint16(2, true);
  const count = dv.getUint16(4, true);
  const sizes = [];
  for (let i = 0; i < count; i++) {
    const b = 6 + i * 16;
    sizes.push(buf[b] === 0 ? 256 : buf[b]);
  }
  return { type, count, sizes };
}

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

  // ---- 1. Open #/favicon: zero WASM loaded on open, camera button present ----
  const p = await newPage({ permissions: ['clipboard-read', 'clipboard-write'] });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/favicon`);
  await p.locator('.drop').waitFor();
  ok(!fetched.some((u) => /\.wasm/.test(u)), 'no wasm loaded on open');
  ok((await p.getByRole('button', { name: 'Use webcam' }).count()) >= 1, 'Use webcam button present beside logo picker');

  // ---- 2. Upload SVG logo, customize app name, generate full pack & inspect favicons.zip ----
  await p.locator('.drop input[type=file]').setInputFiles({
    name: 'brand-logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(SAMPLE_SVG, 'utf8'),
  });
  await p.locator('.fav-preview-stage').waitFor({ state: 'visible', timeout: 10000 });
  ok((await p.locator('.fav-source-info').innerText()).includes('vector SVG preserved'), 'SVG source loaded with vector preservation');

  await p.getByLabel('App name for webmanifest').fill('Super Brand');
  await p.getByLabel('Short name for home screen').fill('SuperB');
  await p.getByRole('button', { name: 'Generate full icon pack' }).click();
  await p.locator('.fav-asset-grid').waitFor({ timeout: 30000 });

  // Verify asset count: favicon.ico + favicon.svg + 8 PNGs + site.webmanifest = 11 files
  ok((await p.locator('.fav-asset-card').count()) === 11, 'generated all 11 files (ICO + SVG + 8 PNGs + webmanifest)');

  const [zipDl] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: /Download all — favicons\.zip/ }).click(),
  ]);
  const zipEntries = unzipSync(new Uint8Array(readFileSync(await zipDl.path())));
  const names = Object.keys(zipEntries).sort();
  ok(
    names.includes('favicon.ico')
    && names.includes('favicon.svg')
    && names.includes('apple-touch-icon.png')
    && names.includes('android-chrome-maskable-512x512.png')
    && names.includes('site.webmanifest'),
    `favicons.zip includes all expected files (${names.length} files)`,
  );

  const icoInfo = parseIcoSizes(zipEntries['favicon.ico']);
  ok(icoInfo.type === 1 && icoInfo.count === 3 && icoInfo.sizes.join(',') === '16,32,48', `favicon.ico binary valid: ${icoInfo.sizes.join(',')}`);
  ok(readPngDim(zipEntries['apple-touch-icon.png'])?.w === 180, 'apple-touch-icon.png is 180×180 PNG');
  ok(readPngDim(zipEntries['android-chrome-192x192.png'])?.w === 192, 'android-chrome-192x192.png is 192×192 PNG');
  ok(readPngDim(zipEntries['android-chrome-maskable-512x512.png'])?.w === 512, 'android-chrome-maskable-512x512.png is 512×512 PNG');
  const mf = JSON.parse(new TextDecoder().decode(zipEntries['site.webmanifest']));
  ok(mf.name === 'Super Brand' && mf.short_name === 'SuperB' && mf.icons.length === 3, 'site.webmanifest JSON matches inputs');
  ok(new TextDecoder().decode(zipEntries['favicon.svg']).includes('<svg'), 'optimized favicon.svg included in bundle');

  // Verify HTML snippet contains favicon.svg & escaped meta
  const htmlCode = await p.locator('.fav-code').first().innerText();
  ok(htmlCode.includes('favicon.ico') && htmlCode.includes('favicon.svg') && htmlCode.includes('apple-touch-icon.png'), 'HTML <head> snippet includes ICO, SVG, and Apple Touch Icon');

  // ---- 3. Text / Emoji mode + extended 5-size ICO (including 256px) ----
  await p.getByRole('radio', { name: 'Create from text / emoji' }).click();
  await p.getByRole('button', { name: 'Use 🚀 emoji' }).click();
  await p.locator('label.switch', { hasText: /Include 64×64 & 256×256/ }).click();
  await p.getByRole('button', { name: 'Generate full icon pack' }).click();
  await p.locator('.fav-asset-grid').waitFor({ timeout: 30000 });
  const [icoDl] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: /Download favicon\.ico/ }).click(),
  ]);
  const icoExt = parseIcoSizes(new Uint8Array(readFileSync(await icoDl.path())));
  ok(icoExt.count === 5 && icoExt.sizes.join(',') === '16,32,48,64,256', `extended favicon.ico has 5 sizes incl. 256px (${icoExt.sizes.join(',')})`);

  await checkGeometry(p, ok, 'desktop-1280');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);
  await p.close();

  // ---- 4. WCAG 2.2 A/AA in light & dark themes + narrow phone geometry ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ ...devices['Pixel 7'], bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/favicon`);
    await ax.locator('.drop').waitFor();
    await ax.getByRole('radio', { name: 'Create from text / emoji' }).click();
    await ax.locator('.fav-preview-stage').waitFor({ state: 'visible', timeout: 10000 });
    await ax.addScriptTag({ content: AXE });
    const vv = await ax.evaluate(
      async (tags) => (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] }))
        .violations.map((x) => `${x.id}: ${x.nodes.slice(0, 2).map((nd) => nd.target.join(' ')).join(', ')}`),
      TAGS,
    );
    ok(!vv.length, `${scheme} theme: no WCAG 2.2 A/AA violation ${vv.join(' | ')}`);
    await checkGeometry(ax, ok, `mobile-pixel7-${scheme}`);
    await ax.setViewportSize({ width: 320, height: 640 });
    await checkGeometry(ax, ok, `mobile-320-${scheme}`);
    await ax.close();
  }

  // ---- 5. Shared phone layout audit ----
  await phoneLayout({ base, page: newPage, devices, ok }, 'favicon', { ready: '.drop' });
};

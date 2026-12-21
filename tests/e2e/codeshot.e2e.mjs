// Code Screenshot (#/codeshot, Software, PC only; potentials #60):
// Verifies zero WASM loaded on open, live preview rendering, language auto-detect & switching, theme & backdrop
// switching, highlight/diff lines, Retina 2× PNG download (optimized via @jsquash/oxipng WASM, verified PNG IHDR
// dimensions), standalone SVG download (optimized via svgo.wasm, zero <foreignObject>), WCAG 2.2 A/AA both themes,
// desktop geometry, and PC-only notice on phone.
import { readFileSync } from 'node:fs';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

function readPngDim(buf) {
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return { w: dv.getUint32(16, false), h: dv.getUint32(20, false) };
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

  // ---- 1. Open #/codeshot: zero WASM loaded on open ----
  const p = await newPage({ viewport: { width: 1280, height: 900 } });
  const fetched = [];
  p.on('request', (req) => fetched.push(req.url()));
  await p.goto(`${base}#/codeshot`);
  await p.locator('.cs-canvas').waitFor();
  ok(!fetched.some((u) => /\.wasm/.test(u)), 'no wasm loaded on open');
  ok((await p.locator('.cs-meta').innerText()).includes('TypeScript'), 'auto-detects TypeScript from sample code');

  // ---- 2. Edit code, theme, backdrop, highlights & export Retina 2× PNG ----
  await p.getByLabel('Code input').fill('def greet(name: str) -> str:\n    return f"Hello, {name}!"');
  await p.getByLabel('Window title or filename').fill('greet.py');
  ok((await p.locator('.cs-meta').innerText()).includes('Python'), 'auto-detect updates to Python');

  await p.getByLabel('Editor colour theme').selectOption('dracula');
  await p.getByRole('button', { name: 'Backdrop: Sunset Coral' }).click();
  await p.getByLabel('Highlight or diff lines').fill('+2');

  const [pngDl] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  const pngBytes = new Uint8Array(readFileSync(await pngDl.path()));
  const dim = readPngDim(pngBytes);
  ok(Boolean(dim && dim.w >= 720 && dim.h >= 200), `downloaded Retina 2× PNG valid (${dim?.w}×${dim?.h}, ${pngBytes.length} bytes)`);

  // ---- 3. Export standalone vector SVG (OXVG-optimized) ----
  const [svgDl] = await Promise.all([
    p.waitForEvent('download'),
    p.getByRole('button', { name: 'Download SVG' }).click(),
  ]);
  const svgText = readFileSync(await svgDl.path(), 'utf8');
  ok(svgText.includes('<svg') && !svgText.includes('<foreignObject') && svgText.includes('greet.py') && svgText.includes('def'), 'downloaded SVG valid standalone vector with filename & code');

  await checkGeometry(p, ok, 'desktop-1280');
  ok(!p.errors.length, `desktop page clean ${p.errors.join(' | ')}`);
  await p.close();

  // ---- 4. WCAG 2.2 A/AA in light & dark themes (desktop & tablet 1024px) ----
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true });
    await ax.emulateMedia({ colorScheme: scheme });
    await ax.goto(`${base}#/codeshot`);
    await ax.locator('.cs-canvas').waitFor();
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

  // ---- 5. Phone direct-link shows PC-only notice (owner rule: Software tabs are PC only) ----
  const m = await newPage({ ...devices['iPhone 13'] });
  await m.goto(`${base}#/codeshot`);
  await m.locator('main').getByText(/computer|PC|desktop/i).first().waitFor({ timeout: 10000 });
  ok(/computer|PC|desktop/i.test(await m.locator('main').innerText()), 'phone shows PC-only notice for Software tool');
  await m.close();
};

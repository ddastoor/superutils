// Whiteboard / Sketch Diagrams (#/whiteboard, Documents, PC only; potentials #21):
// Verifies zero WASM loaded on open, hand-drawn roughjs canvas rendering, drawing a new box & editing its label,
// Undo/Redo, switching templates, Save .excalidraw & round-trip Open .excalidraw, Export 2× PNG (valid PNG magic)
// and Export standalone vector SVG (<svg), WCAG 2.2 A/AA light & dark themes, desktop + tablet geometry, and phone PC-only notice.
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
  const dir = mkdtempSync(join(tmpdir(), 'su-whiteboard-e2e-'));

  try {
    // ---- 1. Open #/whiteboard: zero WASM loaded on open, starter architecture drawn on canvas ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const fetched = [];
    p.on('request', (req) => fetched.push(req.url()));
    await p.goto(`${base}#/whiteboard`);
    await p.locator('.wb-canvas').waitFor();
    ok(!fetched.some((u) => /\.wasm(\?|$)/i.test(u)), 'no WASM loaded on tab open');
    ok(await p.locator('.wb-foot', { hasText: '7 shapes' }).isVisible(), 'System Architecture template loaded with 7 shapes');

    const inked = await p.evaluate(() => {
      const c = document.querySelector('.wb-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let nonWhite = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 245 || d[i + 1] < 245 || d[i + 2] < 245) nonWhite++;
      return nonWhite;
    });
    ok(inked > 5000, `roughjs painted visible hand-drawn shapes (${inked} inked px)`);
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Draw a new Sticky Note on canvas, edit its label, test Undo & Redo ----
    await p.getByRole('button', { name: 'Sticky', exact: true }).click();
    await p.locator('.wb-canvas').click({ position: { x: 180, y: 220 } });
    await p.locator('.wb-foot', { hasText: '8 shapes' }).waitFor({ timeout: 5000 });
    await p.getByLabel('Selected shape label').fill('Sprint Goal');
    ok(await p.locator('.wb-selbar').isVisible(), 'newly drawn sticky note is selected with label bar');

    await p.getByRole('button', { name: 'Undo' }).click();
    ok(await p.locator('.wb-foot', { hasText: '7 shapes' }).isVisible(), 'Undo removes added sticky note');
    await p.getByRole('button', { name: 'Redo' }).click();
    ok(await p.locator('.wb-foot', { hasText: '8 shapes' }).isVisible(), 'Redo restores sticky note');

    // ---- 3. Save .excalidraw, Clear canvas, then Open .excalidraw round-trip ----
    const [dlEx] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Save .excalidraw' }).click(),
    ]);
    const exPath = join(dir, 'sketch.excalidraw');
    await dlEx.saveAs(exPath);
    const exJson = JSON.parse(readFileSync(exPath, 'utf8'));
    ok(exJson.type === 'excalidraw' && exJson.version === 2, 'saved valid Excalidraw v2 JSON');

    await p.getByRole('button', { name: 'Clear', exact: true }).click();
    ok(await p.locator('.wb-foot', { hasText: '0 shapes' }).isVisible(), 'Clear empties canvas');

    await p.locator('input[aria-label="Open .excalidraw file"]').setInputFiles(exPath);
    await p.locator('.wb-foot', { hasText: '8 shapes' }).waitFor({ timeout: 5000 });
    ok(true, 're-opening .excalidraw restores all 8 shapes cleanly');

    // ---- 4. Export PNG (OxiPNG) & Export SVG (SVGO) ----
    const [dlPng] = await Promise.all([
      p.waitForEvent('download', { timeout: 20000 }),
      p.getByRole('button', { name: 'Export PNG' }).click(),
    ]);
    const pngPath = join(dir, 'sketch.png');
    await dlPng.saveAs(pngPath);
    const pngBytes = readFileSync(pngPath);
    ok(pngBytes.length > 2000 && pngBytes[0] === 0x89 && pngBytes[1] === 0x50 && pngBytes[2] === 0x4e && pngBytes[3] === 0x47, `Export PNG valid (${pngBytes.length} B)`);

    const [dlSvg] = await Promise.all([
      p.waitForEvent('download', { timeout: 20000 }),
      p.getByRole('button', { name: 'Export SVG' }).click(),
    ]);
    const svgPath = join(dir, 'sketch.svg');
    await dlSvg.saveAs(svgPath);
    const svgText = readFileSync(svgPath, 'utf8');
    ok(svgText.includes('<svg') && svgText.includes('<path') && svgText.includes('Web Client'), `Export SVG valid standalone vector (${svgText.length} chars)`);

    // ---- 5. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/whiteboard`);
      await ap.locator('.wb-canvas').waitFor();
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 6. Tablet 768px & Phone PC-only notice ----
    const tab = await newPage({ viewport: { width: 768, height: 1024 } });
    await tab.goto(`${base}#/whiteboard`);
    await tab.locator('.wb-canvas').waitFor();
    await checkGeometry(tab, ok, 'tablet 768');
    await tab.close();

    const m = await newPage({ ...devices['iPhone 13'] });
    await m.goto(`${base}#/whiteboard`);
    await m.locator('main').getByText(/computer|PC|desktop/i).first().waitFor({ timeout: 10000 });
    ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone PC-only notice renders cleanly');
    await m.close();

    await p.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

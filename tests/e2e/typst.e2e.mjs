// Typst Studio (#/typst, Documents, PC only; potentials #104):
// Verifies zero WASM/fonts loaded on open, lazy Typst Rust WASM boot with zero external requests,
// live multi-page SVG rendering, template switching (3-page 16:9 slides), live auto-compile editing,
// syntax error & offline @preview package diagnostics, attached asset compilation, real %PDF- & .svg
// downloads, Save/Open .typ round-trip, WCAG 2.2 A/AA light & dark themes, desktop + tablet geometry,
// phone PC-only notice, and clean worker termination on leaving the tab.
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
  const dir = mkdtempSync(join(tmpdir(), 'su-typst-e2e-'));
  const origin = new URL(base).origin;

  try {
    // ---- 1. Open #/typst: ZERO WASM & ZERO fonts loaded on tab open ----
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const reqs = [];
    p.on('request', (req) => reqs.push(req.url()));
    await p.goto(`${base}#/typst`);
    await p.locator('.tp-editor').waitFor();
    await p.waitForTimeout(300);

    ok(!reqs.some((u) => /\.wasm(\?|$)|typst-fonts|vendor\/fonts/i.test(u)), 'zero Typst WASM or fonts fetched on tab open');
    ok(await p.getByRole('button', { name: 'Compile & preview' }).isVisible(), 'idle placeholder with Compile & preview button visible');
    await checkGeometry(p, ok, 'desktop initial');

    // ---- 2. Boot Typst Rust WASM lazily & render starter Technical Report ----
    await p.getByRole('button', { name: 'Compile & preview' }).click();
    await p.locator('.tp-svg-host svg.typst-doc').waitFor({ timeout: 45000 });
    const svgBox = await p.locator('.tp-svg-host svg.typst-doc').boundingBox();
    ok(Boolean(svgBox && svgBox.width > 200 && svgBox.height > 200), `live vector SVG rendered (${Math.round(svgBox?.width || 0)}×${Math.round(svgBox?.height || 0)})`);
    ok(reqs.some((u) => /typst_ts_web_compiler.*\.wasm/i.test(u)), 'Typst compiler WASM loaded lazily on first compile');
    ok(reqs.every((u) => u.startsWith(origin) || u.startsWith('blob:') || u.startsWith('data:')), 'zero external CDN or typst.app network requests');

    // ---- 3. Switch template to 16:9 Presentation Slides -> 3 pages ----
    await p.getByLabel('Load Typst template').selectOption('slides');
    await p.locator('.tp-pane-head', { hasText: '3 pages' }).waitFor({ timeout: 15000 });
    ok(true, 'switching to 16:9 Presentation Slides compiles 3 pages');

    // ---- 4. Syntax error & online @preview package refusal diagnostics ----
    await p.getByLabel('Typst source editor').fill('#import "@preview/cetz:0.2.0": *\n= Hello');
    await p.locator('.tp-diag-hint', { hasText: /Online package downloads are disabled/i }).waitFor({ timeout: 15000 });
    ok(true, 'online @preview/* import refused locally with bundled @local/* hint');
    ok(reqs.every((u) => u.startsWith(origin) || u.startsWith('blob:') || u.startsWith('data:')), 'still zero external network requests after @preview import');

    await p.getByLabel('Typst source editor').fill('= Broken\n#let x = (1 +');
    await p.locator('.tp-diag-loc', { hasText: 'Line 2:' }).first().waitFor({ timeout: 15000 });
    ok(true, 'syntax error renders clickable Line 2 diagnostic');

    // ---- 5. Attach SVG asset & compile #image("badge.svg") ----
    const badgePath = join(dir, 'badge.svg');
    writeFileSync(badgePath, '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#16a34a"/></svg>');
    await p.locator('input[aria-label="Attach project asset file"]').setInputFiles(badgePath);
    await p.locator('.tp-asset-chip', { hasText: 'badge.svg' }).waitFor({ timeout: 5000 });
    await p.getByLabel('Typst source editor').fill('= Attached Asset Proof\n#image("badge.svg", width: 80pt)');
    await p.locator('.tp-pane-head', { hasText: '1 page' }).waitFor({ timeout: 15000 });
    ok(await p.locator('.tp-diags').isHidden(), 'attached SVG image compiles cleanly with 0 diagnostics');

    // ---- 6. Switch to Itemized Invoice -> Export PDF, Export SVG & Save/Open .typ ----
    await p.getByLabel('Load Typst template').selectOption('invoice');
    await p.locator('.tp-pane-head', { hasText: '1 page' }).waitFor({ timeout: 15000 });

    const [dlPdf] = await Promise.all([
      p.waitForEvent('download', { timeout: 20000 }),
      p.getByRole('button', { name: 'Export PDF' }).click(),
    ]);
    const pdfPath = join(dir, 'invoice.pdf');
    await dlPdf.saveAs(pdfPath);
    const pdfBytes = readFileSync(pdfPath);
    ok(pdfBytes.length > 5000 && pdfBytes.subarray(0, 5).toString() === '%PDF-', `Export PDF valid (%PDF-, ${pdfBytes.length} B)`);

    const [dlSvg] = await Promise.all([
      p.waitForEvent('download', { timeout: 20000 }),
      p.getByRole('button', { name: 'Export SVG' }).click(),
    ]);
    const svgPath = join(dir, 'invoice.svg');
    await dlSvg.saveAs(svgPath);
    const svgText = readFileSync(svgPath, 'utf8');
    ok(svgText.includes('<svg') && svgText.length > 5000, `Export SVG valid (${svgText.length} chars)`);

    const [dlTyp] = await Promise.all([
      p.waitForEvent('download', { timeout: 10000 }),
      p.getByRole('button', { name: 'Save .typ' }).click(),
    ]);
    const typPath = join(dir, 'saved.typ');
    await dlTyp.saveAs(typPath);
    ok(readFileSync(typPath, 'utf8').includes('invoice-table'), 'Save .typ writes Typst source cleanly');

    await p.getByLabel('Typst source editor').fill('= Cleared');
    await p.locator('input[aria-label="Open .typ file"]').setInputFiles(typPath);
    await p.waitForFunction(() => document.querySelector('.tp-editor')?.value.includes('invoice-table'), null, { timeout: 5000 });
    ok(true, 'Open .typ restores source cleanly');

    // ---- 7. Leaving tab terminates Typst worker ----
    await p.goto(`${base}#/`);
    await p.locator('.tile').first().waitFor();
    const liveAfter = await p.evaluate(() => globalThis.__superutilsLive());
    ok(liveAfter.workers === 0, `leaving #/typst cleanly terminates Typst worker (workers=${liveAfter.workers})`);
    await p.close();

    // ---- 8. WCAG 2.2 A/AA light & dark themes ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1280, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/typst`);
      await ap.locator('.tp-editor').waitFor();
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 9. Tablet 768px & Phone PC-only notice ----
    const tab = await newPage({ viewport: { width: 768, height: 1024 } });
    await tab.goto(`${base}#/typst`);
    await tab.locator('.tp-editor').waitFor();
    await checkGeometry(tab, ok, 'tablet 768');
    await tab.close();

    const m = await newPage({ ...devices['iPhone 13'] });
    await m.goto(`${base}#/typst`);
    await m.locator('main').getByText(/computer|PC|desktop/i).first().waitFor({ timeout: 10000 });
    ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone PC-only notice renders cleanly');
    await m.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

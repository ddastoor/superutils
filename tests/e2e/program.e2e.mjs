// Program Builder (#/program, Media, PC only) — Clean Desktop Download Landing Page E2E Verification.
// Verifies: zero WASM/models/external requests on open, two prominent Windows & Linux download buttons
// plus Ubuntu/Debian .deb link pointing to rolling release `program-builder-desktop`, zero forbidden jargon,
// WCAG 2.2 A/AA light & dark (0 violations), zero horizontal overflow/clipping on desktop & tablet, and phone notice.
import { readFileSync } from 'node:fs';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const JARGON_RE = /\b(FFmpeg|WASM|WebAssembly|loudnorm|H\.264|codec|demux|filtergraph|yt-dlp)\b/i;

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('a, button')) {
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

  // 1. Desktop 1365x900: zero WASM/models, prominent Windows & Linux buttons, exact release URLs, zero jargon
  const p = await newPage({ viewport: { width: 1365, height: 900 } });
  const reqs = [];
  p.on('request', (req) => reqs.push(req.url()));
  await p.goto(`${base}#/program`);
  await p.locator('.pbd-landing').waitFor();
  await p.waitForTimeout(250);

  ok(!reqs.some((u) => /\.wasm(\?|$)|\/models\/|\/vendor\/ffmpeg/i.test(u)), 'zero WASM, ONNX models or FFmpeg loaded on tab open');
  const txt = await p.locator('.pbd-landing').innerText();
  ok(!JARGON_RE.test(txt), `zero forbidden technical jargon on landing page (${txt.match(JARGON_RE)?.[0] || 'clean'})`);

  const winHref = await p.locator('a.pbd-dl-win').getAttribute('href');
  const linuxHref = await p.locator('a.pbd-dl-linux').getAttribute('href');
  const debHref = await p.locator('a.pbd-deb-link').getAttribute('href');
  ok(winHref?.endsWith('/releases/download/program-builder-desktop/Program-Builder-Windows-Setup.exe'), `Windows button links to Program-Builder-Windows-Setup.exe (${winHref})`);
  ok(linuxHref?.endsWith('/releases/download/program-builder-desktop/Program-Builder-Linux.AppImage'), `Linux button links to Program-Builder-Linux.AppImage (${linuxHref})`);
  ok(debHref?.endsWith('/releases/download/program-builder-desktop/Program-Builder-Linux.deb'), `Ubuntu/Debian .deb link points to Program-Builder-Linux.deb (${debHref})`);

  // Ensure old web builder UI is cleanly removed (only download landing page remains)
  ok((await p.locator('.pb-rail, .pb-panel, .pb-welcome').count()) === 0, 'web Program Builder UI cleanly replaced by download-only landing page');
  await checkGeometry(p, ok, 'desktop 1365 landing');

  // Verify leaving tab leaves zero workers
  await p.goto(`${base}#/`);
  await p.locator('.tile').first().waitFor();
  const live = await p.evaluate(() => globalThis.__superutilsLive());
  ok(live.workers === 0, `leaving #/program leaves zero active workers (workers=${live.workers})`);
  await p.close();

  // 2. WCAG 2.2 A/AA light & dark themes (0 violations)
  for (const theme of ['light', 'dark']) {
    const ap = await newPage({ viewport: { width: 1365, height: 900 }, bypassCSP: true, colorScheme: theme });
    await ap.goto(`${base}#/program`);
    await ap.locator('.pbd-landing').waitFor();
    await ap.addScriptTag({ content: AXE });
    const res = await ap.evaluate(async (tags) => {
      const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
      return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
    }, TAGS);
    ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
    await ap.close();
  }

  // 3. Tablet 768x1024 & Phone PC-only notice
  const tab = await newPage({ viewport: { width: 768, height: 1024 } });
  await tab.goto(`${base}#/program`);
  await tab.locator('.pbd-landing').waitFor();
  await checkGeometry(tab, ok, 'tablet 768 landing');
  await tab.close();

  const m = await newPage({ ...devices['iPhone 13'] });
  await m.goto(`${base}#/program`);
  await m.locator('main').getByText(/computer|PC|desktop/i).first().waitFor({ timeout: 10000 });
  ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone PC-only notice renders cleanly');
  await m.close();
};

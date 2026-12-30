// Program Builder (#/program, Media, PC only) — OS-Auto-Detecting Download Landing Page E2E Verification.
// Verifies: zero WASM/models/external requests on open, OS auto-detection (Linux -> Ubuntu/Debian .deb hero
// + copyable 1-line apt command + AppImage/Windows alt links; Windows -> Windows .exe hero + Linux .deb/AppImage
// alt links), exact rolling release `program-builder-desktop` URLs, zero forbidden jargon, WCAG 2.2 A/AA light & dark
// (0 violations), zero horizontal overflow/clipping on desktop & tablet, and phone notice.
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

  // 1. Linux Desktop 1365x900: auto-detects Linux, promotes Ubuntu/Debian .deb hero + copyable apt command + alt links
  const p = await newPage({ viewport: { width: 1365, height: 900 } });
  const reqs = [];
  p.on('request', (req) => reqs.push(req.url()));
  await p.goto(`${base}#/program`);
  await p.locator('.pbd-landing').waitFor();
  await p.waitForTimeout(250);

  ok(!reqs.some((u) => /\.wasm(\?|$)|\/models\/|\/vendor\/ffmpeg/i.test(u)), 'zero WASM, ONNX models or FFmpeg loaded on tab open');
  const txt = await p.locator('.pbd-landing').innerText();
  ok(!JARGON_RE.test(txt), `zero forbidden technical jargon on landing page (${txt.match(JARGON_RE)?.[0] || 'clean'})`);

  const detectedOs = await p.locator('.pbd-landing').getAttribute('data-detected-os');
  ok(detectedOs === 'linux', `Linux runner auto-detected data-detected-os="linux" (got ${detectedOs})`);
  const debHeroHref = await p.locator('a.pbd-dl-btn.pbd-deb-link').getAttribute('href');
  const appImgHref = await p.locator('a.pbd-dl-appimage').getAttribute('href');
  const winAltHref = await p.locator('a.pbd-dl-win').getAttribute('href');
  ok(debHeroHref?.endsWith('/releases/download/program-builder-desktop/Program-Builder-Linux.deb'), `Linux primary hero button links to Program-Builder-Linux.deb (${debHeroHref})`);
  ok(await p.locator('[data-linux-cmd-box="1"]').isVisible(), 'Linux view displays copyable 1-line Ubuntu/Debian apt install command');
  ok(await p.locator('[data-copy-linux-cmd="1"]').isVisible(), 'Linux terminal box includes Copy Command button');
  ok(appImgHref?.endsWith('/releases/download/program-builder-desktop/Program-Builder-Linux.AppImage'), `Universal AppImage fallback links to Program-Builder-Linux.AppImage (${appImgHref})`);
  ok(winAltHref?.endsWith('/releases/download/program-builder-desktop/Program-Builder-Windows-Setup.exe'), `Windows alternate link points to Program-Builder-Windows-Setup.exe (${winAltHref})`);

  // Ensure old web builder UI is cleanly removed (only download landing page remains)
  ok((await p.locator('.pb-rail, .pb-panel, .pb-welcome').count()) === 0, 'web Program Builder UI cleanly replaced by download-only landing page');
  await checkGeometry(p, ok, 'desktop 1365 Linux landing');

  // Verify leaving tab leaves zero workers
  await p.goto(`${base}#/`);
  await p.locator('.tile').first().waitFor();
  const live = await p.evaluate(() => globalThis.__superutilsLive());
  ok(live.workers === 0, `leaving #/program leaves zero active workers (workers=${live.workers})`);
  await p.close();

  // 2. Simulated Windows Visitor: auto-detects Windows -> single prominent Windows .exe hero + zero Linux cmd clutter
  const wp = await newPage({
    viewport: { width: 1365, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  });
  await wp.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'Win32', configurable: true });
    Object.defineProperty(navigator, 'userAgentData', { get: () => ({ platform: 'Windows' }), configurable: true });
  });
  await wp.goto(`${base}#/program`);
  await wp.locator('.pbd-landing').waitFor();
  await wp.waitForTimeout(200);
  ok((await wp.locator('.pbd-landing').getAttribute('data-detected-os')) === 'windows', 'Windows visitor auto-detected data-detected-os="windows"');
  ok((await wp.locator('a.pbd-dl-btn.pbd-dl-win').getAttribute('href'))?.endsWith('/Program-Builder-Windows-Setup.exe'), 'Windows visitor sees Windows .exe as primary hero button');
  ok((await wp.locator('[data-linux-cmd-box="1"]').count()) === 0, 'Windows visitor sees zero Linux terminal command clutter');
  ok((await wp.locator('a.pbd-deb-link').getAttribute('href'))?.endsWith('/Program-Builder-Linux.deb'), 'Windows visitor still has Ubuntu/Debian .deb in Other platforms');
  ok((await wp.locator('a.pbd-dl-appimage').getAttribute('href'))?.endsWith('/Program-Builder-Linux.AppImage'), 'Windows visitor still has AppImage in Other platforms');
  await checkGeometry(wp, ok, 'desktop 1365 Windows landing');
  await wp.close();

  // 3. WCAG 2.2 A/AA light & dark themes (0 violations)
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

  // 4. Tablet 768x1024 & Phone PC-only notice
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

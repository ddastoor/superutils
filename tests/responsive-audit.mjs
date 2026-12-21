// Multi-viewport headless responsive & visual baseline audit across all 260 utilities.
// Viewports (Handover §6.5): 320×640, 360×800, 390×844, 430×932, 768×1024, 1024×768, 1365×900, 1920×1080.
//
// Usage:
//   node tests/responsive-audit.mjs                      # audit all routes across all 8 viewports
//   node tests/responsive-audit.mjs youtube calc         # audit specific route id(s)
//   node tests/responsive-audit.mjs --shots              # also save PNG baselines (1365×900, 390×844, 320×640)
//   node tests/responsive-audit.mjs --compare            # compare current renders against saved PNG baselines
//   node tests/responsive-audit.mjs --out /path/to/dir   # custom external artifact dir (never inside Git)
//   node tests/responsive-audit.mjs --theme dark         # audit in dark theme (default: light)
//
// Always serves built dist/ (run `npm run build` first). Zero extra npm dependencies.
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist');

const args = process.argv.slice(2);
const flags = new Set();
const filters = [];
let outDir = process.env.SUPERUTILS_ARTIFACTS_DIR
  ? path.join(process.env.SUPERUTILS_ARTIFACTS_DIR, 'responsive')
  : path.join(os.homedir(), '.cache', 'superutils-test-artifacts', 'responsive');
let theme = 'light';

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--out' && args[i + 1]) { outDir = path.resolve(args[++i]); }
  else if (a === '--theme' && args[i + 1]) { theme = args[++i]; }
  else if (a.startsWith('--')) { flags.add(a); }
  else { filters.push(a); }
}

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html not found — run `npm run build` first.');
  process.exit(1);
}

const VIEWPORTS = [
  { name: '320x640',   width: 320,  height: 640,  isMobile: true,  hasTouch: true,  deviceScaleFactor: 2, shot: true },
  { name: '360x800',   width: 360,  height: 800,  isMobile: true,  hasTouch: true,  deviceScaleFactor: 3, shot: false },
  { name: '390x844',   width: 390,  height: 844,  isMobile: true,  hasTouch: true,  deviceScaleFactor: 3, shot: true },
  { name: '430x932',   width: 430,  height: 932,  isMobile: true,  hasTouch: true,  deviceScaleFactor: 3, shot: false },
  { name: '768x1024',  width: 768,  height: 1024, isMobile: false, hasTouch: true,  deviceScaleFactor: 2, shot: false },
  { name: '1024x768',  width: 1024, height: 768,  isMobile: false, hasTouch: true,  deviceScaleFactor: 1, shot: false },
  { name: '1365x900',  width: 1365, height: 900,  isMobile: false, hasTouch: false, deviceScaleFactor: 1, shot: true },
  { name: '1920x1080', width: 1920, height: 1080, isMobile: false, hasTouch: false, deviceScaleFactor: 1, shot: false },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function startDistServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const fp = path.join(DIST, rel);
      if (!fp.startsWith(DIST) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}/` });
    });
  });
}

// Load authoritative tool registry via Vite SSR (same mechanism as tests/e2e/os.e2e.mjs)
const vs = await createServer({
  root: ROOT,
  server: { middlewareMode: true, hmr: false, ws: false },
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: [] },
});
const { TOOLS, CATEGORIES } = await vs.ssrLoadModule('/src/registry.ts');
await vs.close();

let routes = [
  { id: 'home', hash: '#/', platform: 'both', title: 'Home' },
  { id: 'settings', hash: '#/settings', platform: 'both', title: 'Settings' },
  ...CATEGORIES.map((c) => ({ id: `cat-${c.id}`, hash: `#/c/${c.id}`, platform: 'both', title: `Category: ${c.title}` })),
  ...TOOLS.map((t) => ({ id: t.id, hash: `#/${t.id}`, platform: t.platform, title: t.title })),
];

if (filters.length) {
  routes = routes.filter((r) => filters.some((f) => r.id === f || r.id.includes(f)));
}

const saveShots = flags.has('--shots');
const compareShots = flags.has('--compare');
const shotBaseDir = path.join(outDir, 'baselines', theme);
const shotCurrDir = path.join(outDir, 'current', theme);
fs.mkdirSync(outDir, { recursive: true });
if (saveShots) fs.mkdirSync(shotBaseDir, { recursive: true });
if (compareShots) fs.mkdirSync(shotCurrDir, { recursive: true });

const t0 = Date.now();
const { server, base } = await startDistServer();
const browser = await chromium.launch({
  headless: true,
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});

const IGNORE_ERR = /Failed to load resource: net::ERR_|ResizeObserver loop/i;

// Pixel-diff two PNG buffers using Chromium's 2D canvas (zero external image-diff packages).
async function diffPngBuffers(page, baseBuf, currBuf) {
  const b64A = baseBuf.toString('base64');
  const b64B = currBuf.toString('base64');
  return page.evaluate(async ([a, b]) => {
    const load = (src) => new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = rej;
      img.src = `data:image/png;base64,${src}`;
    });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const w = Math.max(ia.width, ib.width);
    const h = Math.max(ia.height, ib.height);
    const ca = new OffscreenCanvas(w, h).getContext('2d');
    const cb = new OffscreenCanvas(w, h).getContext('2d');
    ca.drawImage(ia, 0, 0);
    cb.drawImage(ib, 0, 0);
    const da = ca.getImageData(0, 0, w, h).data;
    const db = cb.getImageData(0, 0, w, h).data;
    let changed = 0;
    const total = w * h;
    for (let i = 0; i < da.length; i += 4) {
      if (Math.abs(da[i] - db[i]) > 6 || Math.abs(da[i + 1] - db[i + 1]) > 6 || Math.abs(da[i + 2] - db[i + 2]) > 6) {
        changed++;
      }
    }
    return { widthDiff: ia.width !== ib.width, heightDiff: ia.height !== ib.height, changed, total, pct: +(changed * 100 / Math.max(1, total)).toFixed(3) };
  }, [b64A, b64B]);
}

// Run all 8 viewports in parallel (each viewport runs its own isolated browser context).
const resultsByViewport = await Promise.all(VIEWPORTS.map(async (vp) => {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.isMobile,
    hasTouch: vp.hasTouch,
    deviceScaleFactor: vp.deviceScaleFactor,
    userAgent: vp.isMobile
      ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
      : undefined,
  });
  // Keep settings auto-downloads disabled & set explicit theme before first paint
  await ctx.addInitScript((th) => {
    try {
      localStorage.setItem('su-theme', th);
      localStorage.setItem('su-settings', JSON.stringify({ fileOnChange: false }));
    } catch {}
    window.open = () => null;
  }, theme);

  const page = await ctx.newPage();
  const pageErrs = [];
  page.on('pageerror', (e) => pageErrs.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) {
      if (!IGNORE_ERR.test(m.text())) pageErrs.push(`console.${m.type()}: ${m.text()}`);
    }
  });
  page.on('dialog', (d) => d.dismiss().catch(() => {}));

  // Block external network requests so offline / CSP hygiene holds during audit
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/i, (r) => r.abort('blockedbyclient'));

  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('a.tile').first().waitFor({ timeout: 20000 });

  const vpResults = [];
  for (const r of routes) {
    pageErrs.length = 0;
    await page.evaluate((h) => { location.hash = h; }, r.hash);
    if (r.id === 'home') {
      await page.locator('a.tile').first().waitFor({ timeout: 15000 }).catch(() => {});
    } else if (r.id === 'settings') {
      await page.locator('.tool-body, .card, main').first().waitFor({ timeout: 15000 }).catch(() => {});
    } else if (r.id.startsWith('cat-')) {
      await page.locator('a.tile').first().waitFor({ timeout: 15000 }).catch(() => {});
    } else {
      await page.locator('.tool-body > :not(.loading), .other-device').first().waitFor({ timeout: 15000 }).catch(() => {});
    }
    await page.waitForTimeout(120);

    const metrics = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const docSw = document.documentElement.scrollWidth;
      const bodySw = document.body.scrollWidth;
      const maxSw = Math.max(docSw, bodySw, window.innerWidth);
      const overflowPx = Math.max(0, maxSw - vw);

      const isScrollableX = (el) => {
        const cs = getComputedStyle(el);
        return (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1;
      };
      const isScrollableAncestor = (el) => {
        let p = el.parentElement;
        while (p && p !== document.documentElement && p !== document.body) {
          if (isScrollableX(p)) return true;
          const cs = getComputedStyle(p);
          if (cs.overflowX === 'hidden' && p.classList.contains('sr-only')) return true;
          p = p.parentElement;
        }
        return false;
      };

      const offenders = [];
      if (overflowPx > 1) {
        for (const el of document.querySelectorAll('body *')) {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.right > vw + 1.5 && !isScrollableAncestor(el)) {
            const tag = el.tagName.toLowerCase();
            const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
            offenders.push({
              el: cls ? `${tag}.${cls}` : tag,
              right: Math.round(rect.right),
              width: Math.round(rect.width),
              text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40),
            });
            if (offenders.length >= 6) break;
          }
        }
      }

      const clippedControls = [];
      const cutInHalf = [];
      const overlaps = [];
      const controls = [...document.querySelectorAll('main button, main a.btn, main input:not([type="hidden"]), main select, main textarea, main .seg label')];
      const visRects = [];
      for (const el of controls) {
        if (!el.offsetParent) continue;
        if (el.closest('details:not([open])')) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.opacity === '0') continue;
        if (el.classList.contains('sr-only') || el.closest('.sr-only')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const tag = el.tagName.toLowerCase();
        const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
        const label = (el.textContent || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 35);
        const name = cls ? `${tag}.${cls}` : tag;

        // 1. Viewport horizontal clipping (outside intentionally scrollable ancestors)
        if (!isScrollableAncestor(el) && (rect.right > vw + 2 || rect.left < -2)) {
          clippedControls.push({ el: name, left: Math.round(rect.left), right: Math.round(rect.right), text: label });
        }

        // 2. Cut-in-half check: clipped by a non-scrollable overflow:hidden/clip ancestor (horizontal OR vertical)
        let p = el.parentElement;
        while (p && p !== document.documentElement && p !== document.body) {
          const pcs = getComputedStyle(p);
          const pr = p.getBoundingClientRect();
          const clipX = (pcs.overflowX === 'hidden' || pcs.overflowX === 'clip') && pr.width > 0;
          const clipY = (pcs.overflowY === 'hidden' || pcs.overflowY === 'clip') && pr.height > 0;
          if (clipX && (rect.right > pr.right + 4 || rect.left < pr.left - 4)) {
            if (cutInHalf.length < 5) cutInHalf.push({ el: name, axis: 'x', text: label, by: p.tagName.toLowerCase() + (p.className ? '.' + String(p.className).trim().split(/\s+/)[0] : '') });
            break;
          }
          if (clipY && (rect.bottom > pr.bottom + 4 || rect.top < pr.top - 4)) {
            if (cutInHalf.length < 5) cutInHalf.push({ el: name, axis: 'y', text: label, by: p.tagName.toLowerCase() + (p.className ? '.' + String(p.className).trim().split(/\s+/)[0] : '') });
            break;
          }
          p = p.parentElement;
        }

        // 3. Collect rects for sibling interactive overlap detection (tagging fixed-overlay controls separately)
        const inFixedBar = !!el.closest('.actions') && getComputedStyle(el.closest('.actions')).position === 'fixed';
        visRects.push({ el, name, label, rect, inFixedBar });
      }

      for (let i = 0; i < visRects.length && overlaps.length < 5; i++) {
        for (let j = i + 1; j < visRects.length && overlaps.length < 5; j++) {
          const a = visRects[i], b = visRects[j];
          if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
          // Fixed mobile action bar floats over scrolling page content at scrollY=0 (bottom clearance tested separately)
          if (a.inFixedBar !== b.inFixedBar) continue;
          // Intentional top-right floating Copy button inside .outbox (textarea has padding-right: 52px)
          const boxA = a.el.closest('.outbox'), boxB = b.el.closest('.outbox');
          if (boxA && boxA === boxB) continue;
          const ix = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
          const iy = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
          if (ix > 4 && iy > 4) {
            overlaps.push({ a: `${a.name}(${a.label})`, b: `${b.name}(${b.label})`, px: `${Math.round(ix)}x${Math.round(iy)}` });
          }
        }
      }

      // 4. Vertical scrollability & fixed-bottom-bar clearance at bottom of page
      let bottomCovered = false;
      const docH = document.documentElement.scrollHeight;
      if (docH > window.innerHeight + 8) {
        window.scrollTo(0, docH);
        const fixedBar = [...document.querySelectorAll('.actions')].find((e) => {
          const s = getComputedStyle(e);
          return s.position === 'fixed' && e.offsetParent && e.getBoundingClientRect().height > 0;
        });
        if (fixedBar) {
          const barTop = fixedBar.getBoundingClientRect().top;
          const lastVis = visRects.map((v) => v.el).filter((e) => !fixedBar.contains(e) && e.offsetParent).at(-1);
          if (lastVis) {
            const lr = lastVis.getBoundingClientRect();
            if (lr.bottom > barTop + 4 && lr.top < window.innerHeight) bottomCovered = true;
          }
        }
        window.scrollTo(0, 0);
      }

      // 5. Crushed narrow text column check (e.g. .kv value squeezed to 1-2 chars wide wrapping across 4+ lines)
      const crushedText = [];
      for (const el of document.querySelectorAll('main .kv > *')) {
        if (!el.offsetParent) continue;
        const txt = (el.textContent || '').trim();
        if (txt.length < 6) continue;
        const r = el.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
        if (r.width > 0 && r.width < 60 && r.height > lh * 3.5) {
          crushedText.push({ text: txt.slice(0, 30), w: Math.round(r.width), h: Math.round(r.height) });
          if (crushedText.length >= 5) break;
        }
      }

      const rendered = !!(
        document.querySelector('.tool-body > :not(.loading)') ||
        document.querySelector('.other-device') ||
        document.querySelector('a.tile') ||
        document.querySelector('.card')
      );
      return { vw, maxSw, overflowPx, offenders, clippedControls: clippedControls.slice(0, 5), cutInHalf, overlaps, bottomCovered, crushedText, rendered };
    });

    let visual = null;
    if (vp.shot && (saveShots || compareShots)) {
      const safeId = r.id.replace(/[^a-z0-9_-]/gi, '_');
      const pngName = `${vp.name}__${safeId}.png`;
      const buf = await page.screenshot({ fullPage: false });
      if (saveShots) {
        fs.writeFileSync(path.join(shotBaseDir, pngName), buf);
      }
      if (compareShots) {
        const basePath = path.join(shotBaseDir, pngName);
        if (fs.existsSync(basePath)) {
          const diff = await diffPngBuffers(page, fs.readFileSync(basePath), buf);
          visual = diff;
          if (diff.pct > 0.5 || diff.widthDiff || diff.heightDiff) {
            fs.writeFileSync(path.join(shotCurrDir, pngName), buf);
          }
        } else {
          visual = { missingBaseline: true };
        }
      }
    }

    const errors = [...pageErrs];
    const pass = metrics.rendered && metrics.overflowPx <= 1 && metrics.clippedControls.length === 0
      && metrics.cutInHalf.length === 0 && metrics.overlaps.length === 0 && !metrics.bottomCovered
      && metrics.crushedText.length === 0
      && errors.length === 0
      && (!visual || (!visual.missingBaseline && visual.pct <= 0.5 && !visual.widthDiff && !visual.heightDiff));
    vpResults.push({
      route: r.id,
      hash: r.hash,
      platform: r.platform,
      viewport: vp.name,
      pass,
      rendered: metrics.rendered,
      overflowPx: metrics.overflowPx,
      offenders: metrics.offenders,
      clippedControls: metrics.clippedControls,
      cutInHalf: metrics.cutInHalf,
      overlaps: metrics.overlaps,
      bottomCovered: metrics.bottomCovered,
      crushedText: metrics.crushedText,
      errors,
      visual,
    });
  }

  await ctx.close();
  return { viewport: vp.name, results: vpResults };
}));

await browser.close();
server.close();

const durationMs = Date.now() - t0;
const all = resultsByViewport.flatMap((v) => v.results);
const failed = all.filter((r) => !r.pass);
const byVpSummary = resultsByViewport.map(({ viewport, results }) => ({
  viewport,
  total: results.length,
  passed: results.filter((r) => r.pass).length,
  overflows: results.filter((r) => r.overflowPx > 1).length,
  clipped: results.filter((r) => r.clippedControls.length > 0).length,
  cutInHalf: results.filter((r) => r.cutInHalf.length > 0).length,
  overlaps: results.filter((r) => r.overlaps.length > 0).length,
  bottomCovered: results.filter((r) => r.bottomCovered).length,
  errors: results.filter((r) => r.errors.length > 0).length,
  notRendered: results.filter((r) => !r.rendered).length,
}));

const report = {
  timestamp: new Date().toISOString(),
  theme,
  durationMs,
  routeCount: routes.length,
  viewportCount: VIEWPORTS.length,
  totalChecks: all.length,
  passed: all.length - failed.length,
  failed: failed.length,
  byViewport: byVpSummary,
  failures: failed,
};

const jsonPath = path.join(outDir, `responsive-report-${theme}.json`);
const htmlPath = path.join(outDir, `responsive-report-${theme}.html`);
fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
fs.writeFileSync(htmlPath, `<!doctype html>
<html><head><meta charset="utf-8"><title>SuperUtils 8-Viewport Responsive Audit (${theme})</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem}table{border-collapse:collapse;width:100%;margin:1rem 0}th,td{border:1px solid #ccc;padding:.4rem .6rem;text-align:left}th{background:#f3f4f6}.ok{color:#15803d;font-weight:600}.bad{color:#b91c1c;font-weight:600}code{font-size:12px}</style>
</head><body>
<h1>SuperUtils 8-Viewport Responsive Audit (${theme})</h1>
<p>Routes: <strong>${routes.length}</strong> · Viewports: <strong>${VIEWPORTS.length}</strong> · Total checks: <strong>${all.length}</strong> · Passed: <span class="ok">${report.passed}</span> · Failed: <span class="${failed.length ? 'bad' : 'ok'}">${failed.length}</span> · Duration: <strong>${(durationMs / 1000).toFixed(1)}s</strong></p>
<table><thead><tr><th>Viewport</th><th>Total</th><th>Passed</th><th>Overflows (&gt;1px)</th><th>Clipped Controls</th><th>Console/Page Errors</th><th>Not Rendered</th></tr></thead><tbody>
${byVpSummary.map((s) => `<tr><td>${s.viewport}</td><td>${s.total}</td><td>${s.passed}</td><td>${s.overflows}</td><td>${s.clipped}</td><td>${s.errors}</td><td>${s.notRendered}</td></tr>`).join('')}
</tbody></table>
${failed.length ? `<h2>Failures (${failed.length})</h2><table><thead><tr><th>Viewport</th><th>Route</th><th>Overflow</th><th>Offenders / Clipped / Errors</th></tr></thead><tbody>
${failed.map((f) => `<tr><td>${f.viewport}</td><td><code>${f.hash}</code></td><td>${f.overflowPx}px</td><td><code>${JSON.stringify({ offenders: f.offenders, clipped: f.clippedControls, errors: f.errors, visual: f.visual }).replace(/</g, '&lt;')}</code></td></tr>`).join('')}
</tbody></table>` : '<p class="ok">Zero responsive failures across all tested viewports.</p>'}
</body></html>`);

console.log(`\n8-Viewport Responsive Audit (${theme}) — ${routes.length} routes × ${VIEWPORTS.length} viewports = ${all.length} checks in ${(durationMs / 1000).toFixed(1)}s`);
for (const s of byVpSummary) {
  console.log(`  ${s.viewport.padEnd(9)}  pass ${s.passed}/${s.total}  overflow=${s.overflows}  clipped=${s.clipped}  cut=${s.cutInHalf}  overlap=${s.overlaps}  bottomCov=${s.bottomCovered}  errors=${s.errors}`);
}
if (failed.length) {
  const uniqueRoutes = [...new Set(failed.map((f) => f.route))];
  console.log(`\nFAILURES: ${failed.length} checks across ${uniqueRoutes.length} routes: ${uniqueRoutes.slice(0, 30).join(', ')}${uniqueRoutes.length > 30 ? ' ...' : ''}`);
  for (const f of failed.slice(0, 25)) {
    const why = [
      f.overflowPx > 1 ? `overflow=${f.overflowPx}px (${f.offenders.map((o) => `${o.el}@${o.right}`).join(', ')})` : '',
      f.clippedControls.length ? `clipped=(${f.clippedControls.map((c) => `${c.el}@${c.right}`).join(', ')})` : '',
      f.cutInHalf.length ? `cutInHalf=(${f.cutInHalf.map((c) => `${c.el}[${c.axis}] by ${c.by}`).join(', ')})` : '',
      f.overlaps.length ? `overlaps=(${f.overlaps.map((o) => `${o.a}<>${o.b} ${o.px}`).join(', ')})` : '',
      f.bottomCovered ? 'bottomCoveredByFixedBar' : '',
      f.errors.length ? `errors=(${f.errors[0].slice(0, 100)})` : '',
      !f.rendered ? 'not-rendered' : '',
    ].filter(Boolean).join('; ');
    console.log(`  [${f.viewport}] ${f.hash}: ${why}`);
  }
}
console.log(`Reports: ${jsonPath}\n         ${htmlPath}${saveShots ? `\nBaselines: ${shotBaseDir}` : ''}`);
process.exit(failed.length ? 1 : 0);

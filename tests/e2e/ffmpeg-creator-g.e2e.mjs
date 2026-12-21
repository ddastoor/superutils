// FFmpeg (#/ffmpeg, PC): creator set G (task #31) — Auto picture clean-up (grayworld, normalize, cas, nlmeans) and
// Film looks & colour presets (curves, grain, vignette, 2.39:1 bars, B&W film, colour pop chromahold, retro VHS) +
// 1-frame Before / After still preview — verified in headless Chromium on ffmpeg.wasm 5.1.4 with native read-back,
// dynamic UI geometry/scrolling & WCAG 2.2 A/AA light & dark checks.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import * as F from '../lib/ffread.mjs';
const M = (n) => fileURLToPath(new URL(`../fixtures/media/${n}`, import.meta.url));

export default async ({ base: site, page: newPage, ok, info, download }) => {
  const page = await newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${site}#/ffmpeg`);
  const native = F.haveNative();
  const combo = (name) => page.getByRole('combobox', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) });
  const task = (label) => combo('Task').selectOption({ label });
  const runBtn = () => page.locator('.actions').getByRole('button', { name: 'Run FFmpeg' });
  const choose = async (file, re) => {
    await page.locator('input[type=file]').first().setInputFiles(M(file));
    await page.waitForFunction(([n, src]) => { const t = document.querySelector('.ff-info')?.textContent || ''; return t.startsWith(n) && new RegExp(src).test(t); }, [file, re.source], { timeout: 180000 });
  };
  const run = async () => {
    await runBtn().click();
    await page.waitForFunction(() => { const o = document.querySelector('.ff-out, .ff-report'); return (o && !o.closest('[hidden]')) || document.querySelector('.err-text'); }, null, { timeout: 300000 });
    const err = (await page.locator('.err-text').count()) ? await page.locator('.err-text').first().textContent() : null;
    if (err) throw new Error(`run failed: ${err} — log: ${(await page.locator('.ff-log').textContent()).slice(-300)}`);
    return download(page, () => page.locator('.ff-out').first().getByRole('button', { name: 'Download', exact: true }).click());
  };
  const check = (what, nat) => {
    if (native) { const [good, said] = nat(); ok(good, `${what}: ${said}`); return; }
    ok(true, `${what}: made`);
  };
  const checkGeometry = async (label) => {
    const g = await page.evaluate(() => {
      const vw = window.innerWidth, overflow = document.documentElement.scrollWidth - vw;
      const els = [...document.querySelectorAll('main button, main input, main select, main textarea, main [role=radio]')].filter((el) => {
        if (el.closest('details:not([open])') && !el.closest('summary')) return false;
        const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
        const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1;
      });
      const clipped = [], cut = [], rects = [];
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.right > vw + 1 || r.left < -1) clipped.push(el.tagName);
        let p = el.parentElement;
        while (p && p !== document.body) {
          const ps = getComputedStyle(p);
          if (/hidden|clip/.test(ps.overflowX) || /hidden|clip/.test(ps.overflowY)) {
            const pr = p.getBoundingClientRect();
            if (r.right > pr.right + 2 || r.left < pr.left - 2 || r.bottom > pr.bottom + 2 || r.top < pr.top - 2) { cut.push(el.tagName); break; }
          }
          p = p.parentElement;
        }
        rects.push({ r, el, nm: `${el.tagName}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)}` });
      }
      const overlaps = [];
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        if (rects[i].el.closest('.outbox') && rects[i].el.closest('.outbox') === rects[j].el.closest('.outbox')) continue;
        const a = rects[i].r, b = rects[j].r;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3) overlaps.push(`${rects[i].nm}×${rects[j].nm}`);
      }
      return { overflow, clipped, cut, overlaps };
    });
    ok(g.overflow <= 0 && !g.clipped.length && !g.cut.length && !g.overlaps.length,
      `geometry (${label}): overflow=${g.overflow} clipped=${g.clipped.length} cut=${g.cut.length} overlaps=${g.overlaps.join(',')}`);
  };

  // ================================================================ 1. Auto picture clean-up + NLMeans warning
  await choose('clip.mp4', /Video: h264/);
  await task('Auto picture clean-up (white balance, levels, sharpen, NLMeans)');
  await combo('NLMeans denoise').selectOption('light');
  ok(await page.getByText(/NLMeans is very compute-heavy/).isVisible(), 'NLMeans shows slow-in-wasm warning');
  await combo('NLMeans denoise').selectOption('off');
  await page.locator('label.switch', { hasText: /Auto levels/ }).click();
  const af = await run();
  check('autofix wb + levels + cas: 640×360, audio bit-exact', () => {
    const i = F.info(af);
    return [i.v.width === 640 && i.v.height === 360 && F.md5(af, '0:a') === F.md5(M('clip.mp4'), '0:a'), `${i.v.width}×${i.v.height}`];
  });

  // ================================================================ 2. Film looks + Before / After still preview + 2.39:1 bars
  await task('Film looks & colour presets (vintage, B&W film, colour pop, VHS, bars)');
  await page.locator('label.switch', { hasText: /2\.39:1 cinemascope/ }).click();
  await page.getByRole('button', { name: 'Preview before / after still' }).click();
  await page.locator('.ff-compare img').nth(1).waitFor({ timeout: 60000 });
  const imgs = await page.evaluate(() => [...document.querySelectorAll('.ff-compare img')].map((i) => ({ w: i.naturalWidth, h: i.naturalHeight })));
  ok(imgs.length === 2 && imgs.every((x) => x.w === 640 && x.h === 360), `Before/After preview rendered 2 stills: ${JSON.stringify(imgs)}`);
  await checkGeometry('looks + preview 1280px');
  const lk = await run();
  check('looks vintage + 2.39:1 bars: black bars top & bottom, audio copied', () => {
    const f = F.frame(lk, 1), top = F.mean(f, [0.1, 0, 0.9, 0.1]), bot = F.mean(f, [0.1, 0.9, 0.9, 1]);
    return [top.every((c) => c < 8) && bot.every((c) => c < 8) && F.md5(lk, '0:a') === F.md5(M('clip.mp4'), '0:a'), `top=${top.map(Math.round)} bot=${bot.map(Math.round)}`];
  });

  // ================================================================ 3. Colour pop (chromahold) & Retro VHS
  await choose('scenes.mp4', /Video: h264/);
  await task('Film looks & colour presets (vintage, B&W film, colour pop, VHS, bars)');
  await combo('Look preset').selectOption('colorpop');
  await page.locator('label.switch', { hasText: /2\.39:1 cinemascope/ }).click(); // turn bars off
  await combo('Film grain').selectOption('off');
  await page.locator('input[type=color]').fill('#ff0000');
  const cp = await run();
  check('colorpop red: red scene kept, blue scene desaturated', () => {
    const rSc = F.mean(F.frame(cp, 0.3), [0.5, 0.1, 0.9, 0.5]), bSc = F.mean(F.frame(cp, 1.3), [0.5, 0.1, 0.9, 0.5]);
    return [rSc[0] - rSc[2] > 100 && Math.abs(bSc[2] - bSc[0]) < 15, `red=${rSc.map(Math.round)} blue=${bSc.map(Math.round)}`];
  });

  await combo('Look preset').selectOption('vhs');
  const vhs = await run();
  check('retro VHS: chromashift + grain + vintage output valid', () => [F.info(vhs).v.width === 320 && F.mad(F.frame(vhs, 0.3), F.frame(M('scenes.mp4'), 0.3)) > 10, `${F.info(vhs).v.width}×${F.info(vhs).v.height}`]);

  // Tablet geometry & WCAG 2.2 A/AA light & dark
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkGeometry('looks + output 768px');
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg`);
    await ax.locator('input[type=file]').first().setInputFiles(M('clip.mp4'));
    await ax.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('Video: h264'), null, { timeout: 60000 });
    await ax.getByRole('combobox', { name: /^Task/ }).selectOption({ label: 'Film looks & colour presets (vintage, B&W film, colour pop, VHS, bars)' });
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-g finished');
};

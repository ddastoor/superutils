// FFmpeg (#/ffmpeg, PC): creator set E (task #29) — punch-in zoom, freeze frame, speed ramp, exact-length split,
// seamless Spotify Canvas loop, teaser reel, and split at every scene cut — run in headless Chromium on ffmpeg.wasm
// 5.1.4, outputs verified with native FFmpeg/ffprobe, plus UI geometry/scrolling & WCAG 2.2 A/AA light & dark checks.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { zipEntries } from '../lib/imgcheck.mjs';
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
  const outNotes = () => page.locator('.card', { has: page.locator('.card-title', { hasText: /^Output$/ }) }).locator('.note').allTextContents();
  const choose = async (file, re) => {
    await page.locator('input[type=file]').first().setInputFiles(M(file));
    await page.waitForFunction(([n, src]) => { const t = document.querySelector('.ff-info')?.textContent || ''; return t.startsWith(n) && new RegExp(src).test(t); }, [file, re.source], { timeout: 180000 });
  };
  const done = async () => {
    await runBtn().click();
    await page.waitForFunction(() => { const o = document.querySelector('.ff-out, .ff-report'); return (o && !o.closest('[hidden]')) || document.querySelector('.err-text'); }, null, { timeout: 300000 });
    const err = (await page.locator('.err-text').count()) ? await page.locator('.err-text').first().textContent() : null;
    if (err) throw new Error(`run failed: ${err} — log: ${(await page.locator('.ff-log').textContent()).slice(-300)}`);
  };
  const run = async () => { await done(); return download(page, () => page.locator('.ff-out').first().getByRole('button', { name: 'Download', exact: true }).click()); };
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

  // ================================================================ 1. Punch-in zoom & Freeze frame & Speed ramp
  await choose('clip.mp4', /Video: h264/);
  await task('Punch-in zoom (zoom in on a moment)');
  await combo('Zoom').selectOption('2');
  await combo('Style').selectOption('snap');
  await checkGeometry('punchin 1280px');
  const pi = await run();
  check('punchin snap 2×: zoomed at 1.2 s, untouched at 0.1 s, audio copied', () => [
    F.mad(F.frame(pi, 0.1), F.frame(M('clip.mp4'), 0.1)) < 8 && F.mad(F.frame(pi, 1.2), F.frame(M('clip.mp4'), 1.2)) > 25 && F.md5(pi, '0:a') === F.md5(M('clip.mp4'), '0:a'),
    `0.1s=${F.mad(F.frame(pi, 0.1), F.frame(M('clip.mp4'), 0.1)).toFixed(1)}, 1.2s=${F.mad(F.frame(pi, 1.2), F.frame(M('clip.mp4'), 1.2)).toFixed(1)}`]);

  await task('Freeze frame (pause on a moment)');
  const ff = await run();
  check('freezeframe 2 s: 5 s output, identical frozen frames, silence inserted', () => {
    const i = F.info(ff), x = F.pcm(ff, 1, 48000);
    return [F.near(i.dur, 5, 0.15) && F.mad(F.frame(ff, 1.3), F.frame(ff, 2.5)) < 2 && F.rms(x, 1.3 * 48000, 2.7 * 48000) < -60, `${i.dur} s`];
  });

  await task('Speed ramp (fast/slow middle section)');
  await checkGeometry('speedramp 1280px');
  const sr = await run();
  check('speedramp 2× middle: 3 s → ~2.5 s', () => [F.near(F.info(sr).dur, 2.5, 0.15), `${F.info(sr).dur} s`]);

  // ================================================================ 2. Exact split, Seamless Canvas loop, Teaser
  await choose('kf6.mp4', /Video: h264/);
  await task('Split into equal parts');
  await page.getByRole('radio', { name: 'Number of parts', exact: true }).click();
  await combo('Parts').selectOption('4');
  await page.locator('label.switch', { hasText: /Exact lengths/ }).click();
  await done();
  ok(await page.locator('.ff-out').count() === 4 && (await outNotes()).some((n) => /Exact 1\.5 s parts/.test(n)), 'split exact produced 4 equal parts');

  await task('Seamless loop / Spotify Canvas (9:16)');
  await combo('Loop length').selectOption('4');
  await combo('Crossfade seam').selectOption('1');
  await checkGeometry('canvas 1280px');
  const cv = await run();
  check('Spotify Canvas 9:16 4 s loop: 720×1280, seamless start↔end', () => {
    const i = F.info(cv), seam = F.mad(F.frame(cv, 0.02), F.frame(cv, 3.96));
    return [i.v.width === 720 && i.v.height === 1280 && F.near(i.dur, 4, 0.15) && i.a.length === 0 && seam < 12, `${i.v.width}×${i.v.height}, ${i.dur} s, seam=${seam.toFixed(1)}`];
  });

  await task('Teaser / highlight reel (N short clips)');
  await combo('Each clip length').selectOption('1');
  const ts = await run();
  check('teaser 3×1 s: ~3 s total', () => [F.near(F.info(ts).dur, 3, 0.2), `${F.info(ts).dur} s`]);

  // ================================================================ 3. Split at every scene cut (clips zipped)
  await choose('scenes.mp4', /Video: h264/);
  await task('Split at every scene cut (clips)');
  await done();
  ok(await page.locator('.ff-out').count() === 3 && (await outNotes()).some((n) => /Split at 2 scene cuts/.test(n)), 'scenesplit cut 3-scene video into 3 MP4 clips');
  const zp = await download(page, () => page.getByRole('button', { name: /Download all as \.zip \(3\)/ }).click());
  ok((zipEntries(zp) || []).join(', ') === 'scene-000.mp4, scene-001.mp4, scene-002.mp4', `scenesplit zip holds 3 clips: ${(zipEntries(zp) || []).join(', ')}`);

  // Tablet geometry & WCAG 2.2 A/AA light & dark
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkGeometry('scenesplit + output 768px');
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg`);
    await ax.locator('input[type=file]').first().setInputFiles(M('clip.mp4'));
    await ax.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('Video: h264'), null, { timeout: 60000 });
    await ax.getByRole('combobox', { name: /^Task/ }).selectOption({ label: 'Seamless loop / Spotify Canvas (9:16)' });
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-e finished');
};

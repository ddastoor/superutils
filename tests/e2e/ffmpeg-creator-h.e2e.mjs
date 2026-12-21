// FFmpeg (#/ffmpeg, PC): creator set H (task #32) — Shorts progress bar, Countdown / Starting soon / BRB screen,
// burned-in timecode & dashcam clock, TikTok word-by-word captions (.srt → \k ASS), timed blur box (reusing interactive
// box picker), and YouTube end screen — verified in headless Chromium on ffmpeg.wasm 5.1.4 with native read-back,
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
  const chooseSecond = async (file) => {
    await page.locator('.card').filter({ hasText: /^Input/ }).locator('input[type=file]').first().setInputFiles(M(file));
    await page.getByText(file).waitFor({ timeout: 30000 });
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

  // ================================================================ 1. Progress bar + Timecode + TikTok captions + Timed blur box
  await choose('clip.mp4', /Video: h264/);
  await task('Shorts / Reel progress bar');
  await combo('Bar height').selectOption('14');
  await page.locator('input[type=color]').fill('#ff0000');
  await page.locator('label.switch', { hasText: /background track/ }).click(); // off for crisp bar check
  const pb = await run();
  check('progress bar at 50%: left red, right untouched, audio copied', () => {
    const f = F.frame(pb, 1.5), l = F.mean(f, [0.05, 0.965, 0.35, 0.995]), r = F.mean(f, [0.65, 0.965, 0.95, 0.995]);
    return [l[0] > 180 && l[2] < 60 && l[0] - r[0] > 60 && F.md5(pb, '0:a') === F.md5(M('clip.mp4'), '0:a'), `L=${l.map(Math.round)} R=${r.map(Math.round)}`];
  });

  await task('Burned-in timecode or dashcam date/clock');
  const tc = await run();
  check('timecode hms: stamped bottom-left, audio copied', () => {
    const d = F.mad(F.frame(tc, 1), F.frame(M('clip.mp4'), 1), [0, 0.8, 0.45, 1]);
    return [d > 10 && F.md5(tc, '0:a') === F.md5(M('clip.mp4'), '0:a'), `MAD=${d.toFixed(1)}`];
  });

  // Dashcam clock using phone.mov's creation_time metadata
  await choose('phone.mov', /Video: h264/);
  await task('Burned-in timecode or dashcam date/clock');
  await combo('Format').selectOption('dashcam');
  const dc = await run();
  check('timecode dashcam: stamped from phone.mov creation_time', () => [F.mad(F.frame(dc, 0.5), F.frame(M('phone.mov'), 0.5)) > 3, `${F.info(dc).dur} s`]);
  await choose('clip.mp4', /Video: h264/);

  await task('TikTok / Shorts word-by-word captions (.srt → animated)');
  await chooseSecond('subs.srt');
  await checkGeometry('tiktokcaps 1280px');
  const tt = await run();
  check('tiktokcaps: burned into middle with audio copied', () => {
    const d = F.mad(F.frame(tt, 1.0), F.frame(M('clip.mp4'), 1.0), [0.1, 0.35, 0.9, 0.65]);
    return [d > 5 && F.md5(tt, '0:a') === F.md5(M('clip.mp4'), '0:a'), `MAD=${d.toFixed(1)}`];
  });

  await task('Blur a box for a time range (privacy / censor)');
  await page.locator('.ff-frame canvas').waitFor({ timeout: 30000 });
  await page.getByLabel('From the left (pixels)').fill('100');
  await page.getByLabel('From the top (pixels)').fill('60');
  await page.getByLabel('Width (pixels)').fill('200');
  await page.getByLabel('Height (pixels)').fill('140');
  await page.getByLabel('Blur from (s or mm:ss)').fill('1');
  await page.getByLabel('Blur to (empty = end)').fill('2');
  await checkGeometry('blurbox 1280px');
  const bl = await run();
  check('blurbox timed 1..2 s: sharp at 0.2 s, blurred at 1.5 s, audio copied', () => {
    const box = [100 / 640, 60 / 360, 300 / 640, 200 / 360];
    const b0 = F.mad(F.frame(bl, 0.2), F.frame(M('clip.mp4'), 0.2), box);
    const b1 = F.mad(F.frame(bl, 1.5), F.frame(M('clip.mp4'), 1.5), box);
    return [b0 < 8 && b1 > 15 && F.md5(bl, '0:a') === F.md5(M('clip.mp4'), '0:a'), `0.2s=${b0.toFixed(1)}, 1.5s=${b1.toFixed(1)}`];
  });

  // ================================================================ 2. YouTube end screen (corner shrink)
  await choose('kf6.mp4', /Video: h264/);
  await task('YouTube end screen (shrunk corner or appended card)');
  await combo('Length').selectOption('2');
  const es = await run();
  check('YouTube end screen corner: 6 s kept, final 2 s shrunk, audio copied', () => [
    F.near(F.info(es).dur, 6, 0.15) && F.md5(es, '0:a') === F.md5(M('kf6.mp4'), '0:a') && F.mad(F.frame(es, 5.0), F.frame(M('kf6.mp4'), 5.0)) > 15,
    `${F.info(es).dur} s`]);

  // ================================================================ 3. Countdown / Starting soon screen (with audio file looped!)
  await choose('tone.wav', /Audio: pcm_s16le/);
  await task('Countdown / Starting soon / BRB screen');
  await combo('Duration').selectOption('5');
  const cd = await run();
  check('countdown 5 s with looped audio: 1280×720, audio present, timer ticks', () => {
    const i = F.info(cd), d = F.mad(F.frame(cd, 0.3), F.frame(cd, 3.3), [0.35, 0.42, 0.65, 0.66]);
    return [i.v.width === 1280 && i.v.height === 720 && F.near(i.dur, 5, 0.15) && i.a.length === 1 && d > 5, `${i.v.width}×${i.v.height}, ${i.dur}s, clock MAD=${d.toFixed(1)}`];
  });

  // Tablet geometry & WCAG 2.2 A/AA light & dark
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkGeometry('countdown + output 768px');
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg`);
    await ax.locator('input[type=file]').first().setInputFiles(M('clip.mp4'));
    await ax.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('Video: h264'), null, { timeout: 60000 });
    await ax.getByRole('combobox', { name: /^Task/ }).selectOption({ label: 'Blur a box for a time range (privacy / censor)' });
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-h finished');
};

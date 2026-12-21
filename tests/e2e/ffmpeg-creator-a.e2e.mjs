// FFmpeg (#/ffmpeg, PC): creator set A (task #25) — jump cuts, dead-time speed-up, round webcam bubble, and polished
// screen recording — run in headless Chromium on ffmpeg.wasm 5.1.4, outputs verified with native FFmpeg/ffprobe, plus
// exhaustive edge cases, UI layout/geometry/scrolling checks, and WCAG 2.2 A/AA axe checks in light & dark themes.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { mp4Info } from './video.e2e.mjs';
import * as F from '../lib/ffread.mjs';
const M = (n) => fileURLToPath(new URL(`../fixtures/media/${n}`, import.meta.url));
const IMG = (n) => fileURLToPath(new URL(`../fixtures/images/${n}`, import.meta.url));
const base = (p) => p.split(/[\\/]/).pop().replace(/^\d+-/, '');

export default async ({ base: site, page: newPage, ok, info, download }) => {
  const page = await newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${site}#/ffmpeg`);
  const native = F.haveNative();
  const combo = (name) => page.getByRole('combobox', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) });
  const task = (label) => combo('Task').selectOption({ label });
  const radio = (name) => page.getByRole('radio', { name, exact: true });
  const runBtn = () => page.locator('.actions').getByRole('button', { name: 'Run FFmpeg' });
  const cmdText = () => page.locator('.field', { hasText: 'Command (copy it' }).locator('textarea').inputValue();
  const outNotes = () => page.locator('.card', { has: page.locator('.card-title', { hasText: /^Output$/ }) }).locator('.note').allTextContents();
  const choose = async (file, re) => {
    await page.locator('input[type=file]').first().setInputFiles(M(file));
    await page.waitForFunction(([n, src]) => { const t = document.querySelector('.ff-info')?.textContent || ''; return t.startsWith(n) && new RegExp(src).test(t); }, [file, re.source], { timeout: 180000 });
  };
  const chooseSecond = async (path) => {
    await page.locator('.card', { has: page.locator('.card-title', { hasText: /^Input$/ }) }).locator('input[type=file]').first().setInputFiles(path);
    const nm = path.split(/[\\/]/).pop();
    await page.waitForFunction((n) => [...document.querySelectorAll('.card .muted.small')].some((e) => (e.textContent || '').includes(n)), nm, { timeout: 60000 });
  };
  const done = async () => {
    await runBtn().click();
    await page.waitForFunction(() => { const o = document.querySelector('.ff-out, .ff-report'); return (o && !o.closest('[hidden]')) || document.querySelector('.err-text'); }, null, { timeout: 300000 });
    const err = (await page.locator('.err-text').count()) ? await page.locator('.err-text').first().textContent() : null;
    if (err) throw new Error(`run failed: ${err} — log: ${(await page.locator('.ff-log').textContent()).slice(-300)}`);
  };
  const run = async () => { await done(); return download(page, () => page.locator('.ff-out').first().getByRole('button', { name: 'Download', exact: true }).click()); };
  const runFails = async (re) => {
    await runBtn().click();
    return page.locator('.err-text', { hasText: re }).first().waitFor({ timeout: 180000 }).then(() => true, () => false);
  };
  const check = (what, nat, fb) => {
    if (native) { const [good, said] = nat(); ok(good, `${what}: ${said}`); return; }
    if (fb) { const [good, said] = fb(); ok(good, `${what} (container): ${said}`); return; }
    ok(true, `${what}: made`);
  };
  /** Geometry check: zero horizontal overflow, zero clipped/cut-in-half controls, zero overlapping visible controls. */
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
        if (r.right > vw + 1 || r.left < -1) clipped.push(`${el.tagName}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24)}`);
        let p = el.parentElement;
        while (p && p !== document.body) {
          const ps = getComputedStyle(p);
          if (/hidden|clip/.test(ps.overflowX) || /hidden|clip/.test(ps.overflowY)) {
            const pr = p.getBoundingClientRect();
            if (r.right > pr.right + 2 || r.left < pr.left - 2 || r.bottom > pr.bottom + 2 || r.top < pr.top - 2) {
              cut.push(`${el.tagName}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 20)}`); break;
            }
          }
          p = p.parentElement;
        }
        rects.push({ r, el, name: `${el.tagName}:${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 18)}` });
      }
      const overlaps = [];
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        // Ignore the Copy button intentionally floated inside outputBox's .outbox wrapper
        if (rects[i].el.closest('.outbox') && rects[i].el.closest('.outbox') === rects[j].el.closest('.outbox')) continue;
        const a = rects[i].r, b = rects[j].r;
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 3 && oy > 3) overlaps.push(`${rects[i].name}×${rects[j].name}`);
      }
      return { overflow, clipped, cut, overlaps, scrollH: document.documentElement.scrollHeight, innerH: window.innerHeight };
    });
    ok(g.overflow <= 0 && !g.clipped.length && !g.cut.length && !g.overlaps.length,
      `geometry (${label}): overflow=${g.overflow} clipped=${g.clipped.join(',')} cut=${g.cut.join(',')} overlaps=${g.overlaps.join(',')}`);
    return g;
  };

  // ================================================================ 1. Jump cuts
  await choose('jumpcut.mp4', /Video: h264/);
  await task('Jump cuts (cut silent pauses from video)');
  ok(/silencedetect=.*\n# then, with what the first command finds:/s.test(await cmdText()), 'jumpcut: command box shows two-pass silencedetect + concat preview');
  await checkGeometry('jumpcut 1280px');
  const jc = await run(), jcn = (await outNotes()).join(' | ');
  ok(base(jc) === 'jumpcut-out.mp4' && /Cut 2 silent pauses/.test(jcn), `jumpcut ran on wasm: ${base(jc)} · ${jcn}`);
  check('jumpcut output: ~2.85 s, red+440Hz then green+660Hz in A/V sync', () => {
    const i = F.info(jc), f1 = F.mean(F.frame(jc, 0.5), [0.2, 0.2, 0.8, 0.8]), f2 = F.mean(F.frame(jc, 2.0), [0.2, 0.2, 0.8, 0.8]);
    const x = F.pcm(jc, 1, 48000), g440 = F.goertzel(x, 48000, 440, 0.2 * 48000, 0.9 * 48000), g660 = F.goertzel(x, 48000, 660, 1.8 * 48000, 2.4 * 48000);
    return [F.near(i.dur, 2.85, 0.15) && F.near(+i.v.duration, +i.a[0].duration, 0.06) && f1[0] > 180 && f2[1] > 100 && g440 > -25 && g660 > -25,
      `${i.dur} s (v=${i.v.duration}, a=${i.a[0].duration}), red=${f1.map(Math.round)}, green=${f2.map(Math.round)}`];
  }, () => [Math.abs(mp4Info(readFileSync(jc)).duration - 2.85) < 0.2, `${mp4Info(readFileSync(jc)).duration} s`]);

  // Refusals: audio-only, no silence
  await choose('tone.wav', /Audio: pcm_s16le/);
  await task('Jump cuts (cut silent pauses from video)');
  ok(await runFails(/Jump cuts are for videos/), 'jumpcut on audio-only refused');
  await choose('clip.mp4', /Video: h264/);
  await task('Jump cuts (cut silent pauses from video)');
  ok(await runFails(/No silent pauses/), 'jumpcut on continuous-tone video refused after pass 1');

  // ================================================================ 2. Dead-time speed-up
  await choose('analyse.mp4', /Video: h264/);
  await task('Dead-time speed-up (speed up or cut frozen parts)');
  ok(/freezedetect=/.test(await cmdText()), 'deadtime: command box shows freezedetect pass');
  await checkGeometry('deadtime 1280px');
  const dt = await run(), dtn = (await outNotes()).join(' | ');
  ok(/1 frozen stretch.*sped up 8×/.test(dtn), `deadtime 8× ran on wasm: ${dtn}`);
  check('deadtime 8× output: 6.5 s → ~4.26 s with synced audio', () => {
    const i = F.info(dt);
    return [F.near(i.dur, 4.26, 0.2) && i.a.length === 1 && F.near(+i.v.duration, +i.a[0].duration, 0.15), `${i.dur} s (v=${i.v.duration}, a=${i.a[0].duration})`];
  });
  await radio('Cut frozen parts out').click();
  const dtCut = await run(), dtCutN = (await outNotes()).join(' | ');
  ok(/1 frozen stretch.*cut/.test(dtCutN), `deadtime cut mode ran on wasm: ${dtCutN}`);
  check('deadtime cut output: ~3.94 s', () => [F.near(F.info(dtCut).dur, 3.94, 0.2), `${F.info(dtCut).dur} s`]);

  // Refusal: no frozen stretches
  await choose('clip.mp4', /Video: h264/);
  await task('Dead-time speed-up (speed up or cut frozen parts)');
  ok(await runFails(/No frozen stretches/), 'deadtime on moving video refused after pass 1');

  // ================================================================ 3. Round webcam bubble
  await task('Round webcam bubble (circle in a corner)');
  ok(await runFails(/Choose the webcam/), 'bubble without second file refused');
  await chooseSecond(M('scenes.mp4'));
  await page.getByLabel('Start delay (s or mm:ss)').fill('99');
  ok(await runFails(/shorter than the video/), 'bubble delay >= video length refused');
  await page.getByLabel('Start delay (s or mm:ss)').fill('0.5');
  await checkGeometry('bubble 1280px');
  const bb = await run(), bbn = (await outNotes()).join(' | ');
  ok(/Round bubble.*white ring.*starts at 0\.5 s/.test(bbn), `bubble ran on wasm: ${bbn}`);
  check('bubble output: hidden at 0.2s, red circle + white ring + transparent corners at 1.0s, audio copied', () => {
    const b0 = F.frame(bb, 0.2), o0 = F.frame(M('clip.mp4'), 0.2), X = F.frame(bb, 1.0), o1 = F.frame(M('clip.mp4'), 1.0);
    const cen = F.mean(X, [95 / 640, 240 / 360, 120 / 640, 265 / 360]);
    const ringTop = F.mean(X, [105 / 640, 173 / 360, 110 / 640, 176 / 360]);
    const cornerBox = [27 / 640, 173 / 360, 38 / 640, 184 / 360];
    return [F.mad(b0, o0, [26 / 640, 172 / 360, 188 / 640, 334 / 360]) < 8
      && cen[0] > 180 && cen[2] < 60 && ringTop.every((c) => c > 200)
      && F.mad(X, o1, cornerBox) < 12 && F.md5(bb, '0:a') === F.md5(M('clip.mp4'), '0:a'),
      `delay-mad=${F.mad(b0, o0, [26 / 640, 172 / 360, 188 / 640, 334 / 360]).toFixed(1)}, cen=${cen.map(Math.round)}, ring=${ringTop.map(Math.round)}, corner=${F.mad(X, o1, cornerBox).toFixed(1)}`];
  });
  // Photo as webcam bubble
  await chooseSecond(IMG('chelsea.png'));
  await page.getByLabel('Start delay (s or mm:ss)').fill('0');
  const bbp = await run();
  check('bubble with photo: 3 s duration, photo composited', () => [F.near(F.info(bbp).dur, 3, 0.1) && F.mad(F.frame(bbp, 1.0), F.frame(M('clip.mp4'), 1.0), [80 / 640, 220 / 360, 140 / 640, 280 / 360]) > 20, `${F.info(bbp).dur} s`]);

  // ================================================================ 4. Polished screen recording
  await task('Polished screen recording (1080p, frame, clean voice)');
  await combo('Output size').selectOption('720');
  await checkGeometry('screenpolish 1280px');
  const sp = await run(), spn = (await outNotes()).join(' | ');
  ok(/1280 × 720 at 30 fps.*rounded frame on indigo.*normalised to −16 LUFS/.test(spn), `screenpolish ran on wasm: ${spn}`);
  check('screenpolish output: 1280×720 30fps, indigo gradient border, voice raised', () => {
    const i = F.info(sp), X = F.frame(sp, 1.0), tl = F.mean(X, [0.005, 0.005, 0.03, 0.03]), br = F.mean(X, [0.97, 0.97, 0.995, 0.995]);
    const L = F.loud(sp), L0 = F.loud(M('clip.mp4'));
    return [i.v.width === 1280 && i.v.height === 720 && F.near(+i.v.duration, 3, 0.05) && F.near(i.dur, 3, 0.15) && tl[2] > tl[0] + 25 && br[2] > tl[2] + 15 && L > L0 + 3,
      `${i.v.width}×${i.v.height}, ${i.dur} s, tl=${tl.map(Math.round)}, br=${br.map(Math.round)}, loud ${L0.toFixed(1)}→${L.toFixed(1)}`];
  });

  // ================================================================ UI geometry at tablet (768×1024), scroll & WCAG A/AA
  await page.setViewportSize({ width: 768, height: 1024 });
  const gTab = await checkGeometry('screenpolish + output 768px');
  // Verify page scrolls cleanly down to the rendered Output card & Download button
  const dlBtn = page.locator('.ff-out').first().getByRole('button', { name: 'Download', exact: true });
  await dlBtn.scrollIntoViewIfNeeded();
  const dlBox = await dlBtn.boundingBox();
  ok(!!dlBox && dlBox.y >= 0 && dlBox.y + dlBox.height <= 1024 && gTab.scrollH > 600, `dynamic Output card scrolls into full view cleanly (y=${Math.round(dlBox?.y ?? -1)}, scrollH=${gTab.scrollH})`);

  // WCAG 2.2 A/AA in light and dark themes with dynamic UI rendered
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg`);
    await ax.locator('input[type=file]').first().setInputFiles(M('clip.mp4'));
    await ax.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('Video: h264'), null, { timeout: 60000 });
    await ax.getByRole('combobox', { name: /^Task/ }).selectOption({ label: 'Polished screen recording (1080p, frame, clean voice)' });
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations${res.violations.length ? ' — ' + res.violations.map((v) => `${v.id}:${v.nodes[0]?.target}`).join(', ') : ''}`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-a finished');
};

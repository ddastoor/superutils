// FFmpeg (#/ffmpeg, PC): creator set C (task #27) — 3D LUT (.cube) with blend intensity, animated lower third &
// prepended title card, platform presets (YouTube, Reels/TikTok, WhatsApp size cap, X), and ProRes/DNxHR .mov
// editing intermediates — run in headless Chromium on ffmpeg.wasm 5.1.4, read back with native FFmpeg/ffprobe, plus
// edge cases, dynamic UI geometry/scrolling, and WCAG 2.2 A/AA light & dark checks.
import { fileURLToPath } from 'node:url';
import { readFileSync, statSync } from 'node:fs';
import * as F from '../lib/ffread.mjs';
const M = (n) => fileURLToPath(new URL(`../fixtures/media/${n}`, import.meta.url));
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
  const check = (what, nat) => {
    if (native) { const [good, said] = nat(); ok(good, `${what}: ${said}`); return; }
    ok(true, `${what}: made`);
  };
  const checkGeometry = async (label) => {
    const g = await page.evaluate(() => {
      const vw = window.innerWidth, overflow = document.documentElement.scrollWidth - vw;
      const els = [...document.querySelectorAll('main button, main input, main select, main textarea, main [role=radio]')].filter((el) => {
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
        rects.push({ r, el });
      }
      const overlaps = [];
      for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        if (rects[i].el.closest('.outbox') && rects[i].el.closest('.outbox') === rects[j].el.closest('.outbox')) continue;
        const a = rects[i].r, b = rects[j].r;
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3) overlaps.push(`${i}x${j}`);
      }
      return { overflow, clipped, cut, overlaps };
    });
    ok(g.overflow <= 0 && !g.clipped.length && !g.cut.length && !g.overlaps.length,
      `geometry (${label}): overflow=${g.overflow} clipped=${g.clipped.length} cut=${g.cut.length} overlaps=${g.overlaps.length}`);
  };

  // ================================================================ 1. LUT (.cube) + blend intensity
  await choose('clip.mp4', /Video: h264/);
  await task('Apply a colour LUT (.cube, .3dl, .csp)');
  ok(await runFails(/Choose a 3D LUT/), 'LUT without file refused');
  await chooseSecond(M('subs.srt'));
  ok(await runFails(/must be \.cube/), 'non-LUT file refused');
  await chooseSecond(M('warm.cube'));
  await checkGeometry('lut 1280px');
  const l100 = await run(), l100n = (await outNotes()).join(' | ');
  ok(/LUT applied at 100 % \(2³ cube\)/.test(l100n), `LUT 100% ran on wasm: ${l100n}`);
  // Lower intensity to 50% via slider
  await page.locator('input[type=range]').first().fill('50');
  await page.locator('input[type=range]').first().dispatchEvent('input');
  const l50 = await run(), l50n = (await outNotes()).join(' | ');
  ok(/LUT blended at 50 %/.test(l50n), `LUT 50% ran on wasm: ${l50n}`);
  check('LUT 100% & 50% blend pixels shift warmly and preserve audio bit-exact', () => {
    const f0 = F.mean(F.frame(M('clip.mp4'), 1), [0.1, 0.1, 0.9, 0.9]), f100 = F.mean(F.frame(l100, 1), [0.1, 0.1, 0.9, 0.9]), f50 = F.mean(F.frame(l50, 1), [0.1, 0.1, 0.9, 0.9]);
    return [f100[0] > f0[0] + 15 && f100[2] < f0[2] - 20 && f50[0] > f0[0] + 5 && f50[0] < f100[0] - 5 && F.md5(l100, '0:a') === F.md5(M('clip.mp4'), '0:a'),
      `orig=${f0.map(Math.round)} → 50%=${f50.map(Math.round)} → 100%=${f100.map(Math.round)}`];
  });

  // ================================================================ 2. Lower third + Title card
  await task('Lower third / animated title card');
  await checkGeometry('lower third 1280px');
  await page.getByLabel('Name', { exact: true }).fill('Grace Hopper');
  await page.getByLabel('Role / handle (optional)', { exact: true }).fill('Computer Scientist');
  const lt = await run(), ltn = (await outNotes()).join(' | ');
  ok(/Animated lower third shown from 0\.5 s/.test(ltn), `lower third ran on wasm: ${ltn}`);
  check('lower third drawn bottom-left at 1.5s, hidden at 0.1s', () => {
    const b0 = F.frame(lt, 0.1), o0 = F.frame(M('clip.mp4'), 0.1), mid = F.frame(lt, 1.5), oMid = F.frame(M('clip.mp4'), 1.5);
    return [F.mad(b0, o0, [0.04, 0.65, 0.55, 0.9]) < 8 && F.mad(mid, oMid, [0.04, 0.65, 0.55, 0.9]) > 20,
      `0.1s=${F.mad(b0, o0, [0.04, 0.65, 0.55, 0.9]).toFixed(1)}, 1.5s=${F.mad(mid, oMid, [0.04, 0.65, 0.55, 0.9]).toFixed(1)}`];
  });
  await radio('Prepended title card').click();
  await combo('Length').selectOption('2');
  const tc = await run(), tcn = (await outNotes()).join(' | ');
  ok(/2 s animated title card prepended/.test(tcn), `title card ran on wasm: ${tcn}`);
  check('title card prepended: 5 s total, indigo card at 1.0 s', () => {
    const i = F.info(tc), fCard = F.mean(F.frame(tc, 1.0), [0.02, 0.02, 0.15, 0.15]);
    return [F.near(i.dur, 5.0, 0.15) && fCard[2] > fCard[0] + 20, `${i.dur} s, card=${fCard.map(Math.round)}`];
  });

  // ================================================================ 3. Platform presets
  await task('Platform preset (YouTube, Reels/TikTok, WhatsApp, X …)');
  await combo('Platform').selectOption('reels');
  await combo('Fit shape').selectOption('blur');
  await checkGeometry('platform reels 1280px');
  const rl = await run(), rln = (await outNotes()).join(' | ');
  ok(/Instagram Reel \/ TikTok.*1080 × 1920/.test(rln), `Reels preset ran on wasm: ${rln}`);
  check('Reels 9:16 preset: 1080×1920 @ 25 fps', () => {
    const i = F.info(rl);
    return [i.v.width === 1080 && i.v.height === 1920 && F.near(i.dur, 3, 0.15), `${i.v.width}×${i.v.height}, ${i.dur} s`];
  });
  await combo('Platform').selectOption('whatsapp');
  const wa = await run();
  check('WhatsApp preset: 1280×720 under 16 MB', () => {
    const i = F.info(wa), sz = statSync(wa).size;
    return [i.v.width === 1280 && i.v.height === 720 && sz <= 16_000_000, `${i.v.width}×${i.v.height}, ${(sz / 1000).toFixed(0)} KB`];
  });

  // ================================================================ 4. Editing intermediates (ProRes & DNxHR)
  await task('Editing intermediate (ProRes / DNxHR .mov)');
  await checkGeometry('intermediate 1280px');
  const pr = await run(), prn = (await outNotes()).join(' | ');
  ok(base(pr) === 'clip-out.mov' && /ProRes 422 LT.*16-bit PCM/.test(prn), `ProRes LT ran on wasm: ${base(pr)} · ${prn}`);
  check('ProRes 422 LT .mov: yuv422p10le + pcm_s16le', () => {
    const i = F.info(pr);
    return [i.v.codec_name === 'prores' && i.v.pix_fmt === 'yuv422p10le' && i.a[0].codec_name === 'pcm_s16le', `${i.v.codec_name} ${i.v.pix_fmt} + ${i.a[0].codec_name}`];
  });
  await combo('Editing codec').selectOption('dnxhr_hq');
  await combo('Sound (uncompressed PCM)').selectOption('s24le');
  const dx = await run();
  check('DNxHR HQ .mov: dnxhd yuv422p + pcm_s24le', () => {
    const i = F.info(dx);
    return [i.v.codec_name === 'dnxhd' && i.v.pix_fmt === 'yuv422p' && i.a[0].codec_name === 'pcm_s24le', `${i.v.codec_name} ${i.v.pix_fmt} + ${i.a[0].codec_name}`];
  });

  // Tablet geometry & WCAG 2.2 A/AA light & dark
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkGeometry('intermediate + output 768px');
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg`);
    await ax.locator('input[type=file]').first().setInputFiles(M('clip.mp4'));
    await ax.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('Video: h264'), null, { timeout: 60000 });
    await ax.getByRole('combobox', { name: /^Task/ }).selectOption({ label: 'Lower third / animated title card' });
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-c finished');
};

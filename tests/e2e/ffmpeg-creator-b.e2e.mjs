// FFmpeg (#/ffmpeg, PC): creator set B (task #26) — auto-ducking, voice polish keeping video, and two-pass loudness
// targets (−14 / −16 / −23 / −24 LUFS, −1 / −2 dBTP) — run in headless Chromium on ffmpeg.wasm 5.1.4, read back with
// native FFmpeg/ffprobe, plus edge cases, UI geometry/scrolling, and WCAG 2.2 A/AA light & dark checks.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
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

  // ================================================================ 1. Two-pass Loudness Targets
  await choose('stereo.mp4', /Audio: aac.*stereo/);
  await task('Normalise loudness');
  ok(/print_format=json.*\n# then, with what the first command finds:.*linear=true/s.test(await cmdText()), 'loudnorm shows two-pass measurement + linear second pass');
  await checkGeometry('loudnorm 1280px');
  await combo('Target loudness').selectOption('-14');
  await combo('True peak ceiling').selectOption('-1');
  const ln14 = await run(), ln14n = (await outNotes()).join(' | ');
  ok(/Normalised to −14 LUFS.*−1\.0 dBTP/.test(ln14n), `loudnorm −14 LUFS ran on wasm: ${ln14n}`);
  check('loudnorm −14 LUFS: measured ≈ −14 LUFS, video stream copied bit-for-bit', () => {
    const L = F.loud(ln14);
    return [F.near(L, -14, 1.0) && F.md5(ln14, '0:v') === F.md5(M('stereo.mp4'), '0:v'), `${L.toFixed(1)} LUFS`];
  });
  await combo('Target loudness').selectOption('-23');
  await combo('True peak ceiling').selectOption('-2');
  const ln23 = await run(), ln23n = (await outNotes()).join(' | ');
  ok(/Normalised to −23 LUFS.*−2\.0 dBTP/.test(ln23n), `loudnorm −23 LUFS ran on wasm: ${ln23n}`);
  check('loudnorm −23 LUFS: measured ≈ −23 LUFS', () => { const L = F.loud(ln23); return [F.near(L, -23, 1.0), `${L.toFixed(1)} LUFS`]; });

  // ================================================================ 2. Voice polish keeping video
  await task('Voice polish (clean speech, video copied)');
  await checkGeometry('voicepolish 1280px');
  await combo('Loudness target').selectOption('-14');
  const vp = await run(), vpn = (await outNotes()).join(' | ');
  ok(/Voice polished \(video copied\) and normalised to −14 LUFS/.test(vpn), `voicepolish ran on wasm: ${vpn}`);
  check('voicepolish stereo video: bit-exact video MD5, 2 channels, near −14 LUFS', () => {
    const i = F.info(vp), L = F.loud(vp);
    return [F.md5(vp, '0:v') === F.md5(M('stereo.mp4'), '0:v') && i.a[0].channels === 2 && F.near(L, -14, 1.5), `${i.a[0].channels} ch, ${L.toFixed(1)} LUFS`];
  });
  // 5.1 MKV voice polish
  await choose('surround.mkv', /Audio: ac3/);
  await task('Voice polish (clean speech, video copied)');
  const vp6 = await run();
  check('voicepolish 5.1 MKV: 6 channels kept, video bit-exact copied', () => {
    const i = F.info(vp6);
    return [base(vp6) === 'surround-out.mkv' && i.a[0].channels === 6 && F.md5(vp6, '0:v') === F.md5(M('surround.mkv'), '0:v'), `${base(vp6)} ${i.a[0].channel_layout}`];
  });

  // ================================================================ 3. Auto-ducking
  await choose('silent-320.mp4', /Video: h264/);
  await task('Auto-ducking (music lowers under voice)');
  ok(await runFails(/needs sound/), 'duck on silent video refused');
  await choose('jumpcut.mp4', /Video: h264/);
  await task('Auto-ducking (music lowers under voice)');
  ok(await runFails(/Choose the background music/), 'duck without music file refused');
  await chooseSecond(M('tone.mp3'));
  await combo('Music level in pauses').selectOption('60');
  await combo('Ducking depth').selectOption('strong');
  await combo('Rise-back speed').selectOption('150');
  await checkGeometry('duck 1280px');
  const dk = await run(), dkn = (await outNotes()).join(' | ');
  ok(/Music at 60 % auto-ducked \(strong, 150 ms release\) under voice/.test(dkn), `duck ran on wasm: ${dkn}`);
  check('duck output: 5 s duration, video bit-exact copied, music dips during voice and rises in silence', () => {
    const i = F.info(dk), x = F.pcm(dk, 1, 48000);
    // tone.mp3 is 660 Hz; jumpcut.mp4 has 440 Hz during 0-1.2s and silence during 1.2-2.6s
    const mVoice = F.goertzel(x, 48000, 660, 0.3 * 48000, 1.0 * 48000);
    const mPause = F.goertzel(x, 48000, 660, 1.8 * 48000, 2.4 * 48000);
    return [F.near(i.dur, 5, 0.1) && F.md5(dk, '0:v') === F.md5(M('jumpcut.mp4'), '0:v') && mPause - mVoice > 6,
      `dur=${i.dur} s, 660Hz voice=${mVoice.toFixed(1)} dB vs pause=${mPause.toFixed(1)} dB (dip ${(mPause - mVoice).toFixed(1)} dB)`];
  });

  // Tablet geometry & scroll + WCAG 2.2 A/AA in light & dark
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkGeometry('duck + output 768px');
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg`);
    await ax.locator('input[type=file]').first().setInputFiles(M('stereo.mp4'));
    await ax.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('Audio: aac'), null, { timeout: 60000 });
    await ax.getByRole('combobox', { name: /^Task/ }).selectOption({ label: 'Voice polish (clean speech, video copied)' });
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-b finished');
};

// FFmpeg (#/ffmpeg, PC): creator set F (task #30) — audio repair (adeclip/adeclick/afftdn/dialoguenhance), OBS
// multi-track (extract/mix/keep), split at silent gaps, karaoke phase cancellation (with honest notice + bass-keep),
// and separate-mic FFT auto-sync (audio.wasm GCC-PHAT in worker) — verified in headless Chromium on ffmpeg.wasm 5.1.4
// with native read-back, dynamic UI geometry/scrolling & WCAG 2.2 A/AA light & dark checks.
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
  const chooseSecond = async (file) => {
    await page.locator('.card').filter({ hasText: /^Input/ }).locator('input[type=file]').first().setInputFiles(M(file));
    await page.getByText(file).waitFor({ timeout: 30000 });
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

  // ================================================================ 1. Audio repair (stereo + dialogue boost)
  await choose('stereo.mp4', /Audio: aac/);
  await task('Audio repair (de-clip, de-click, denoise, dialogue boost)');
  await page.locator('label.switch', { hasText: /Boost centre dialogue/ }).click();
  await checkGeometry('repair 1280px');
  const rep = await run();
  check('repair stereo + dialogue boost: video copied bit-for-bit, 2ch stereo out', () => {
    const i = F.info(rep);
    return [i.a[0].channels === 2 && F.md5(rep, '0:v') === F.md5(M('stereo.mp4'), '0:v'), `${i.a[0].channels}ch, ${i.dur}s`];
  });

  // ================================================================ 2. OBS multi-track (extract & mix)
  await choose('obs.mkv', /Audio: pcm_s16le/);
  await task('OBS multi-track audio (extract or mix tracks)');
  ok(await page.getByText(/Track 2 — Mic/).isVisible(), 'OBS track list shows stream title "Track 2 — Mic"');
  await checkGeometry('obstracks 1280px');
  await done();
  ok(await page.locator('.ff-out').count() === 2, 'OBS extract produced 2 separate tracks');
  const obsZip = await download(page, () => page.getByRole('button', { name: /Download all as \.zip \(2\)/ }).click());
  ok((zipEntries(obsZip) || []).some((n) => /track-2-Mic\.m4a$/.test(n)), `OBS zip names Mic track: ${(zipEntries(obsZip) || []).join(', ')}`);

  await page.getByRole('radio', { name: 'Mix chosen tracks', exact: true }).click();
  const obsMix = await run();
  check('OBS mix: 1 mixed audio track, video copied bit-for-bit', () => {
    const i = F.info(obsMix);
    return [i.a.length === 1 && F.md5(obsMix, '0:v') === F.md5(M('obs.mkv'), '0:v'), `${i.a.length} audio stream`];
  });

  // ================================================================ 3. Split at silent gaps
  await choose('pauses.wav', /Audio: pcm_s16le/);
  await task('Split at silent gaps (songs / talks)');
  await combo('Gap length between tracks').selectOption('1');
  await combo('Minimum track length').selectOption('1');
  await done();
  ok(await page.locator('.ff-out').count() === 2 && (await outNotes()).some((n) => /Split at 1 silent gap \(0:02\.75\) into 2 tracks/.test(n)), 'gapsplit cut pauses.wav at internal gap into 2 tracks');

  // ================================================================ 4. Karaoke centre vocal cancel
  await choose('karaoke-mix.wav', /stereo|2 channels/);
  await task('Karaoke (remove centred vocals — phase cancel)');
  ok(await page.getByText(/NOT an AI vocal remover/).isVisible(), 'karaoke shows honest phase-cancellation disclaimer');
  const kar = await run();
  check('karaoke bass-keep: 1 kHz vocal cancelled >25 dB, 440 Hz guitar & 80 Hz bass preserved', () => {
    const leftCh = (p) => { const s = F.pcm(p, 2, 16000); return Float32Array.from({ length: s.length >> 1 }, (_, i) => s[i * 2]); };
    const oL = leftCh(M('karaoke-mix.wav')), x = leftCh(kar), a0 = 4000, a1 = 28000;
    const vOrig = F.goertzel(oL, 16000, 1000, a0, a1), vOut = F.goertzel(x, 16000, 1000, a0, a1);
    const gOut = F.goertzel(x, 16000, 440, a0, a1), bOut = F.goertzel(x, 16000, 80, a0, a1);
    return [vOrig - vOut > 25 && gOut > -20 && bOut > -22, `vocal -${(vOrig - vOut).toFixed(1)} dB, guitar ${gOut.toFixed(1)} dB, bass ${bOut.toFixed(1)} dB`];
  });

  // ================================================================ 5. Separate-mic FFT auto-sync (audio.wasm worker!)
  await choose('micsync-cam.mp4', /Video: h264/);
  await task('Auto-sync separate microphone (FFT match)');
  await combo('Maximum offset to search').selectOption('5');
  await chooseSecond('micsync-mic.wav');
  await checkGeometry('micsync 1280px');
  const ms = await run();
  const msNotes = await outNotes();
  ok(msNotes.some((n) => /trimmed by 3[45]\d\.\d ms at start/.test(n) && /FFT match confidence/.test(n)),
    `micsync measured ~350 ms offset in audio.wasm: ${msNotes.join(' | ')}`);
  check('micsync output: video bit-exact & residual lag < 10 ms vs camera', () => {
    const lagMs = F.lagOf(ms, M('micsync-cam.mp4'), 1, 0, -2400, 2400);
    return [F.md5(ms, '0:v') === F.md5(M('micsync-cam.mp4'), '0:v') && Math.abs(lagMs) < 10, `residual lag ${lagMs.toFixed(2)} ms`];
  });

  // Tablet geometry & WCAG 2.2 A/AA light & dark
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkGeometry('micsync + output 768px');
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg`);
    await ax.locator('input[type=file]').first().setInputFiles(M('obs.mkv'));
    await ax.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('pcm_s16le'), null, { timeout: 60000 });
    await ax.getByRole('combobox', { name: /^Task/ }).selectOption({ label: 'OBS multi-track audio (extract or mix tracks)' });
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-f finished');
};

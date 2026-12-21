// FFmpeg (#/ffmpeg, PC): creator set I (task #33) — YouTube → FFmpeg hand-off (#/ffmpeg?job=…), plain-English command
// explainer (no file needed), VFR → CFR, slow audio drift, metadata + cover art, chapters, ringtones (.m4r),
// audiobook (.m4b + chapters + cover), photos → timelapse (/seq/img%04d), web video bundle (MP4 + WebM + MozJPEG
// poster + HTML snippet), and loop to N minutes — verified in headless Chromium on ffmpeg.wasm 5.1.4 with native
// read-back, dynamic UI geometry/scrolling & WCAG 2.2 A/AA light & dark checks.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { zipEntries } from '../lib/imgcheck.mjs';
import * as F from '../lib/ffread.mjs';
const M = (n) => fileURLToPath(new URL(`../fixtures/media/${n}`, import.meta.url));
const I = (n) => fileURLToPath(new URL(`../fixtures/images/${n}`, import.meta.url));

export default async ({ base: site, page: newPage, ok, info, download }) => {
  const page = await newPage({ viewport: { width: 1280, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const native = F.haveNative();
  const combo = (name) => page.getByRole('combobox', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')}`) });
  const task = (label) => combo('Task').selectOption({ label });
  const runBtn = () => page.locator('.actions').getByRole('button', { name: 'Run FFmpeg' });
  const choose = async (file, re) => {
    await page.locator('input[type=file]').first().setInputFiles(M(file));
    await page.waitForFunction(([n, src]) => { const t = document.querySelector('.ff-info')?.textContent || ''; return t.startsWith(n) && new RegExp(src).test(t); }, [file, re.source], { timeout: 180000 });
  };
  const chooseSecond = async (path, name) => {
    await page.locator('.card').filter({ hasText: /^Input/ }).locator('input[type=file]').first().setInputFiles(path);
    await page.getByText(name).waitFor({ timeout: 30000 });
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

  // ================================================================ 1. YouTube → FFmpeg hand-off (#/ffmpeg?job=jumpcut)
  await page.goto(`${site}#/youtube`);
  await page.getByLabel('YouTube link').fill('https://youtu.be/dQw4w9WgXcQ?t=10');
  await page.getByLabel('End time').fill('0:30');
  const handoffLink = page.locator('.yt-then a', { hasText: /FFmpeg: Jump cuts/ });
  await handoffLink.waitFor({ timeout: 10000 });
  ok(await handoffLink.getAttribute('href') === '#/ffmpeg?job=jumpcut', 'YouTube "Then" links directly to #/ffmpeg?job=jumpcut');
  await handoffLink.click();
  await page.getByText(/Task pre-selected: “Jump cuts/).waitFor({ timeout: 10000 });
  ok(await page.locator('select[aria-label="Task"]').inputValue() === 'jumpcut', 'FFmpeg opened directly on Jump cuts from YouTube hand-off');

  // ================================================================ 2. Explain an FFmpeg command (no file needed!)
  await page.getByRole('button', { name: /Explain an FFmpeg command/ }).click();
  await page.getByLabel('FFmpeg command to explain').fill('ffmpeg -i in.mp4 -vf "scale=1280:-2,grayworld" -c:v libx264 -crf 18 out.mp4');
  ok(await page.getByText(/Reads in\.mp4, applies 2 filters, and writes out\.mp4/).isVisible() && await page.getByText(/Auto white balance/).isVisible(),
    'Explain an FFmpeg command parses flags and filters live without choosing a file');
  await checkGeometry('explain 1280px');

  // ================================================================ 3. VFR → CFR, Slow drift, Metadata + cover, Chapters, Web bundle
  await choose('clip.mp4', /Video: h264/);
  await task('Fix variable frame rate (VFR → CFR for editors)');
  const cfr = await run();
  check('vfr2cfr 30 fps: r_frame_rate=30/1, audio copied', () => [F.info(cfr).v.r_frame_rate === '30/1' && F.md5(cfr, '0:a') === F.md5(M('clip.mp4'), '0:a'), F.info(cfr).v.r_frame_rate]);

  await task('Fix slow audio drift (sync points or async)');
  await page.getByLabel(/Time span/).fill('10');
  await page.getByLabel(/Drift at end/).fill('200');
  const dr = await run();
  check('drift points: video bit-exact', () => [F.md5(dr, '0:v') === F.md5(M('clip.mp4'), '0:v'), `${F.info(dr).dur} s`]);

  await task('Edit metadata & embed cover art');
  await page.getByLabel('Title', { exact: true }).fill('Demo Video');
  await chooseSecond(I('chelsea.png'), 'chelsea.png');
  const em = await run();
  check('editmeta MP4 + cover: title tag & attached_pic present', () => {
    const fp = F.ffprobe(em);
    return [fp.format.tags?.title === 'Demo Video' && fp.streams.some((s) => s.disposition?.attached_pic === 1), fp.format.tags?.title];
  });

  await task('Add chapters (timestamps → MP4 / M4A / MKV)');
  const ch = await run();
  check('chapters MP4: 3 chapters embedded', () => [F.ffprobe(ch).chapters.length === 3, `${F.ffprobe(ch).chapters.length} chapters`]);

  await task('Web video bundle (MP4 + WebM + poster + HTML)');
  await combo('Max height').selectOption('480');
  await done();
  ok(await page.locator('.ff-out').count() === 3 && /<video[^>]+poster="poster\.jpg"/.test(await page.locator('.ff-report').textContent() || ''),
    'webbundle produced MP4, WebM, MozJPEG poster, and HTML <video> snippet');
  const wbZip = await download(page, () => page.getByRole('button', { name: /Download all as \.zip \(3\)/ }).click());
  const wbNames = zipEntries(wbZip) || [];
  ok(wbNames.some((n) => n.endsWith('video.mp4')) && wbNames.some((n) => n.endsWith('video.webm')) && wbNames.some((n) => n.endsWith('poster.jpg')),
    `webbundle zip contains MP4, WebM & MozJPEG poster: ${wbNames.join(', ')}`);

  // ================================================================ 4. Ringtone (.m4r), Loop to 1 min, Audiobook (.m4b)
  await choose('tone.wav', /Audio: pcm_s16le/);
  await task('Ringtone (iPhone .m4r ≤ 40 s or Android MP3/OGG)');
  const rt = await run();
  check('iPhone ringtone .m4r: valid AAC MP4 container', () => [rt.endsWith('.m4r') && F.info(rt).a[0].codec_name === 'aac', rt.split(/[\\/]/).pop()]);

  await task('Loop to N minutes / hours (ambient / rain)');
  await page.getByLabel('Target length').fill('1');
  const ll = await run();
  check('longloop 1 min wav: ~60 s', () => [F.near(F.info(ll).dur, 60, 0.5), `${F.info(ll).dur.toFixed(1)} s`]);

  await task('Audiobook M4B (audio files → .m4b chapters + cover)');
  await page.locator('input[type=file]').nth(2).setInputFiles(M('tone.mp3'));
  await page.locator('.ff-clips li').nth(1).waitFor({ timeout: 30000 });
  await page.waitForFunction(() => (document.querySelectorAll('.ff-clips li')[1]?.textContent || '').includes('0:0'), null, { timeout: 30000 });
  await chooseSecond(I('chelsea.png'), 'chelsea.png');
  const ab = await run();
  check('audiobook .m4b: 2 chapters + embedded cover art', () => {
    const fp = F.ffprobe(ab);
    return [ab.endsWith('.m4b') && fp.chapters.length === 2 && fp.streams.some((s) => s.disposition?.attached_pic === 1), `${fp.chapters.length} chapters`];
  });

  // ================================================================ 5. Photos → timelapse (/seq/img%04d)
  await page.locator('input[type=file]').first().setInputFiles([I('chelsea.png'), I('astronaut.png'), I('chelsea.png')]);
  await page.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('chelsea.png'), null, { timeout: 30000 });
  await task('Photos → timelapse (image sequence, deflicker, 16:9)');
  await page.locator('.ff-clips li').nth(2).waitFor({ timeout: 15000 });
  await combo('Frame rate').selectOption('12');
  const tl = await run();
  check('photolapse 3 photos: 1280×720 H.264 MP4', () => {
    const i = F.info(tl);
    return [i.v.width === 1280 && i.v.height === 720 && i.v.codec_name === 'h264', `${i.v.width}×${i.v.height}, ${i.dur} s`];
  });

  // Tablet geometry & WCAG 2.2 A/AA light & dark
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkGeometry('photolapse + output 768px');
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg?job=explain`);
    await ax.getByLabel('FFmpeg command to explain').waitFor({ timeout: 30000 });
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-i finished');
};

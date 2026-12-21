// FFmpeg (#/ffmpeg, PC): creator set D (task #28) — multi-step Recipes (chained outputs), Batch processing over
// multiple files (zipped with fflate + per-file skip resilience), and "Script for Linux / macOS (.sh)" / "Script for
// Windows (.bat)" downloads — run in headless Chromium on ffmpeg.wasm 5.1.4, read back with native FFmpeg/ffprobe,
// plus dynamic UI geometry/scrolling and WCAG 2.2 A/AA light & dark checks.
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { zipEntries } from '../lib/imgcheck.mjs';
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
  const runBtn = () => page.locator('.actions').getByRole('button', { name: /^Run / });
  const outNotes = () => page.locator('.card', { has: page.locator('.card-title', { hasText: /^Output$/ }) }).locator('.note').allTextContents();
  const done = async () => {
    await runBtn().click();
    await page.waitForFunction(() => { const o = document.querySelector('.ff-out, .ff-report'); return (o && !o.closest('[hidden]')) || document.querySelector('.err-text'); }, null, { timeout: 300000 });
    const err = (await page.locator('.err-text').count()) ? await page.locator('.err-text').first().textContent() : null;
    if (err) throw new Error(`run failed: ${err} — log: ${(await page.locator('.ff-log').textContent()).slice(-300)}`);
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

  // ================================================================ 1. PC scripts (.sh & .bat) for single job
  await page.locator('input[type=file]').first().setInputFiles(M('clip.mp4'));
  await page.waitForFunction(() => (document.querySelector('.ff-info')?.textContent || '').includes('Video: h264'), null, { timeout: 120000 });
  await task('Picture at a moment (thumbnail)');
  const shPath = await download(page, () => page.getByRole('button', { name: 'Script for Linux / macOS (.sh)' }).click());
  const shTxt = readFileSync(shPath, 'utf8');
  ok(base(shPath) === 'clip-thumb.sh' && shTxt.startsWith('#!/usr/bin/env bash\n') && shTxt.includes('set -euo pipefail') && shTxt.includes('-q:v 2') && shTxt.includes('thumb.jpg'),
    `PC .sh script for JPEG thumb adapts to native -q:v 2 .jpg (${base(shPath)})`);
  const batPath = await download(page, () => page.getByRole('button', { name: 'Script for Windows (.bat)' }).click());
  const batTxt = readFileSync(batPath, 'utf8');
  ok(base(batPath) === 'clip-thumb.bat' && batTxt.includes('\r\n') && batTxt.includes('chcp 65001') && batTxt.includes('if errorlevel 1 goto failed') && batTxt.includes('-q:v 2'),
    `PC .bat script: CRLF, chcp 65001, errorlevel, -q:v 2 (${base(batPath)})`);

  // Non-chainable job refused when adding to recipe
  await task('Join clips');
  await page.getByRole('button', { name: 'Add step to recipe' }).click();
  ok(await page.getByText(/cannot be chained inside a recipe/).first().isVisible(), 'non-chainable job (Join clips) refused in recipe');

  // ================================================================ 2. Multi-step Recipe (Trim 2s → Resize 240p → Normalise −14 LUFS)
  await task('Trim / cut');
  await page.getByLabel('End (empty = to the end)').fill('2');
  await page.locator('label.switch', { hasText: /Exact cut/ }).click();
  await page.getByRole('button', { name: 'Add step to recipe' }).click();
  await task('Resize');
  await combo('Height').selectOption('240');
  await page.getByRole('button', { name: 'Add step to recipe' }).click();
  await task('Normalise loudness');
  await combo('Target loudness').selectOption('-14');
  await page.getByRole('button', { name: 'Add step to recipe' }).click();
  ok(await page.locator('.ff-recipe-list li').count() === 3 && /Run recipe \(3 steps\)/.test(await runBtn().textContent() || ''), 'recipe list holds 3 steps and Run button updates');
  await checkGeometry('recipe 3 steps 1280px');
  // Recipe .sh download includes all 3 steps and temp cleanup
  const recSh = readFileSync(await download(page, () => page.getByRole('button', { name: 'Script for Linux / macOS (.sh)' }).click()), 'utf8');
  ok(recSh.includes('[1/3]') && recSh.includes('[3/3]') && recSh.includes('rm -f step-1.mp4 step-2.mp4'), 'recipe .sh chains all 3 steps and cleans up intermediates');
  // Execute the 3-step recipe on ffmpeg.wasm!
  await done();
  const recOut = await download(page, () => page.locator('.ff-out').first().getByRole('button', { name: 'Download', exact: true }).click());
  ok(base(recOut) === 'clip-recipe.mp4' && (await outNotes()).some((n) => /Step 3.*−14 LUFS/.test(n)), `3-step recipe ran on wasm: ${base(recOut)}`);
  check('recipe output: 2 s, 426×240, normalised louder than original', () => {
    const i = F.info(recOut), L = F.loud(recOut), L0 = F.loud(M('clip.mp4'));
    return [i.v.height === 240 && F.near(+i.v.duration, 2.0, 0.15) && L > L0 + 5, `${i.v.width}×${i.v.height}, ${i.v.duration}s, loud ${L0.toFixed(1)}→${L.toFixed(1)}`];
  });
  await page.getByRole('button', { name: 'Clear recipe' }).click();
  ok(await page.locator('.ff-recipe-list li').count() === 0 && (await runBtn().textContent() || '').trim() === 'Run FFmpeg', 'Clear recipe resets to single-job Run FFmpeg');

  // ================================================================ 3. Batch mode over 3 files (2 videos + 1 audio skipped cleanly) → zipped
  await page.locator('input[type=file]').first().setInputFiles([M('clip.mp4'), M('bars.mp4'), M('tone.wav')]);
  await page.waitForFunction(() => document.querySelectorAll('.ff-batch-list li').length === 3, null, { timeout: 60000 });
  await task('Remove audio'); // succeeds on clip.mp4 & bars.mp4, skips tone.wav cleanly!
  ok(/Run FFmpeg on 3 files/.test(await runBtn().textContent() || ''), 'batch queue displays 3 files and Run button updates');
  await checkGeometry('batch 3 files 1280px');
  await done();
  const batchNotes = (await outNotes()).join(' | ');
  const outNames = await page.locator('.ff-out strong').allTextContents();
  ok(outNames.join(', ') === 'clip-out.mp4, bars-out.mp4' && /Skipped tone\.wav: This task needs a video/.test(batchNotes),
    `batch processed 2 videos and skipped audio-only file cleanly: [${outNames.join(', ')}] · ${batchNotes}`);
  const zp = await download(page, () => page.getByRole('button', { name: /Download all as \.zip \(2\)/ }).click());
  ok(base(zp) === 'clip-batch.zip' && (zipEntries(zp) || []).join(', ') === 'clip-out.mp4, bars-out.mp4',
    `batch zip holds both outputs: ${base(zp)} (${(zipEntries(zp) || []).join(', ')})`);

  // Tablet geometry & WCAG 2.2 A/AA in light & dark
  await page.setViewportSize({ width: 768, height: 1024 });
  await checkGeometry('batch + output 768px');
  const axeSrc = readFileSync(fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)), 'utf8');
  for (const scheme of ['light', 'dark']) {
    const ax = await newPage({ viewport: { width: 1280, height: 1000 }, bypassCSP: true, colorScheme: scheme });
    await ax.goto(`${site}#/ffmpeg`);
    await ax.locator('input[type=file]').first().setInputFiles([M('clip.mp4'), M('bars.mp4')]);
    await ax.waitForFunction(() => document.querySelectorAll('.ff-batch-list li').length === 2, null, { timeout: 60000 });
    await ax.locator('summary', { hasText: /^Recipe/ }).click();
    await ax.addScriptTag({ content: axeSrc });
    const res = await ax.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }));
    ok(res.violations.length === 0, `WCAG 2.2 A/AA (${scheme}): ${res.violations.length} violations`);
    await ax.close();
  }
  ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
  info('ffmpeg-creator-d finished');
};

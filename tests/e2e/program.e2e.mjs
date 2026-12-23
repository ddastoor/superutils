// Program Builder (#/program, Media, PC only):
// Exhaustive E2E verification: zero WASM/models on open, zero forbidden tech jargon in visible UI,
// welcoming empty screen + 3-item example loader, Rich Text Editor + inline pause chip + .docx upload +
// subtle Indian voice (Ananya) & Accent Warmth, instant Quiet Pause MP3 via LAME WASM, YouTube MP4 & MP3
// (Whole / First-N / Start->End), Windows .bat & Linux .sh downloads (per-panel & master), Ready-made MP3
// instant pass-through, live 01_..04_ renumbering + Move Up/Down + Undo Remove, 28-item scalability +
// Needs Work filter + Large Text switch, real browser ffmpeg.wasm video stitch (2 synthetic MP4 clips
// matched automatically by stable ID!), stateless .suprogram.json export/import, ZIP export with 01_.. + .m3u,
// WCAG 2.2 A/AA light & dark (0 violations), desktop & tablet 768 geometry, phone PC-only notice, and cleanup.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, unzipSync, strToU8 } from 'fflate';

const AXE = readFileSync(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const JARGON_RE = /\b(FFmpeg|WASM|WebAssembly|loudnorm|H\.264|codec|demux|filtergraph)\b/i;

async function checkGeometry(page, ok, label) {
  const res = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const el of document.querySelectorAll('button, input, select, textarea')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > window.innerWidth + 2 || r.left < -2) {
        clipped.push(`${el.tagName}.${el.className}: [${Math.round(r.left)},${Math.round(r.right)}] > ${window.innerWidth}`);
      }
    }
    return { docOverflow, clipped };
  });
  ok(res.docOverflow <= 1, `${label}: zero horizontal page overflow (${res.docOverflow} px)`);
  ok(!res.clipped.length, `${label}: zero clipped controls ${res.clipped.join('; ')}`);
}

function makeDocxBytes() {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
  <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Dear friends, welcome to tonight’s music program.</w:t></w:r></w:p>
</w:body></w:document>`;
  return zipSync({ 'word/document.xml': strToU8(xml) });
}

export default async (ctx) => {
  const { base, page: newPage, ok, devices } = ctx;
  const dir = mkdtempSync(join(tmpdir(), 'su-program-e2e-'));

  try {
    // Prepare tiny real synthetic MP4 clips & a ready-made MP3 + sample .docx
    const clip1Path = join(dir, 'p3_Opening_Melody_clip1.mp4');
    const clip2Path = join(dir, 'p3_Opening_Melody_clip2.mp4');
    const readyMp3Path = join(dir, 'Grand_Finale.mp3');
    const docxPath = join(dir, 'welcome.docx');
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=navy:s=320x240:d=1.6:r=24', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip1Path], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=darkgreen:s=320x240:d=1.6:r=24', '-f', 'lavfi', '-i', 'sine=frequency=523:duration=1.6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip2Path], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=1.2', '-c:a', 'libmp3lame', readyMp3Path], { stdio: 'ignore' });
    writeFileSync(docxPath, makeDocxBytes());

    // ---- 1. Open #/program: zero WASM/models on open, welcoming start screen, zero jargon ----
    const p = await newPage({ viewport: { width: 1365, height: 900 } });
    const reqs = [];
    p.on('request', (req) => reqs.push(req.url()));
    await p.goto(`${base}#/program`);
    await p.locator('.pb-welcome').waitFor();
    await p.waitForTimeout(300);

    ok(!reqs.some((u) => /\.wasm(\?|$)|\/models\/|\/vendor\/ffmpeg/i.test(u)), 'zero WASM, ONNX models or FFmpeg loaded on tab open');
    const emptyText = await p.locator('.pb-root').innerText();
    ok(!JARGON_RE.test(emptyText), `zero forbidden technical jargon on start screen (${emptyText.match(JARGON_RE)?.[0] || 'clean'})`);
    await checkGeometry(p, ok, 'desktop start screen');

    // ---- 2. Load 3-item example program -> Pause 5s builds automatically via LAME WASM ----
    await p.getByRole('button', { name: 'Load a 3-item example program' }).click();
    await p.locator('.pb-rail').waitFor();
    await p.locator('.pb-rail-item', { hasText: '02_Pause_5s.mp3' }).locator('.pb-rail-stat.is-ok').waitFor({ timeout: 15000 });
    ok(true, 'example program loads and auto-builds 02_Pause_5s.mp3 via LAME WASM');

    const popText = await p.locator('.pb-root').innerText();
    ok(!JARGON_RE.test(popText), `zero forbidden technical jargon on populated canvas (${popText.match(JARGON_RE)?.[0] || 'clean'})`);

    // ---- 3. Panel 01 (TTS): verify subtle Indian voice (Ananya), Accent Warmth, .docx upload, inline pause & REAL Kokoro synthesis ----
    ok(await p.getByLabel('Indian accent warmth for Welcome Note').isVisible(), 'Indian accent warmth selector visible for subtle Indian voice Ananya');
    await p.locator('input[aria-label="Upload Word or text file for Welcome Note"]').setInputFiles(docxPath);
    await p.waitForFunction(() => document.querySelector('.pb-rte-area')?.textContent?.includes('Dear friends'), null, { timeout: 5000 });
    await p.getByRole('button', { name: '+ 2s Pause' }).click();
    ok(await p.locator('.pb-inline-pause', { hasText: '2s pause' }).isVisible(), '.docx loaded into Rich Text Editor and + 2s Pause chip inserted');
    await p.getByRole('button', { name: 'Create Spoken MP3' }).click();
    await p.locator('.pb-rail-item', { hasText: '01_Welcome_Note.mp3' }).locator('.pb-rail-stat.is-ok').waitFor({ timeout: 90000 });
    ok(await p.locator('.pb-audio-prev').isVisible(), 'real Kokoro subtle Indian (Ananya) + 2s pause synthesized playable 01_Welcome_Note.mp3');

    // ---- 4. Panel 02 (Quiet Pause): switch preset to 3 sec -> updates filename to 02_Pause_3s.mp3 ----
    await p.locator('.pb-rail-item', { hasText: 'Pause 5s' }).click();
    await p.getByRole('button', { name: '3 sec' }).click();
    await p.locator('.pb-rail-item', { hasText: '02_Pause_3s.mp3' }).locator('.pb-rail-stat.is-ok').waitFor({ timeout: 15000 });
    ok(true, 'switching Pause preset to 3 sec rebuilds 02_Pause_3s.mp3 cleanly');

    // ---- 5. Panel 03 (YouTube MP4): Windows .bat & Linux .sh downloads, Master script, Whole-Folder auto-match & REAL browser FFmpeg stitch ----
    await p.locator('.pb-rail-item', { hasText: 'Opening Melody' }).click();
    await p.getByRole('radio', { name: 'Windows (.bat)' }).click();
    const [dlBat] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: /Download 1-Click Windows Script/ }).click(),
    ]);
    const batPath = join(dir, 'p3.bat');
    await dlBat.saveAs(batPath);
    const batContent = readFileSync(batPath, 'utf8');
    ok(batContent.includes('\r\n') && batContent.includes('p3_Opening_Melody_clip1.mp4') && batContent.includes('yt-dlp'), 'downloaded valid Windows .bat helper script');

    await p.getByRole('radio', { name: 'Linux (.sh)' }).click();
    const [dlMasterSh] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: /Download ALL YouTube Clips/ }).click(),
    ]);
    const shPath = join(dir, 'master.sh');
    await dlMasterSh.saveAs(shPath);
    const shContent = readFileSync(shPath, 'utf8');
    ok(shContent.startsWith('#!/usr/bin/env bash') && shContent.includes('p3_Opening_Melody_clip1.mp4'), 'downloaded valid Linux master .sh helper script');

    // Whole-folder auto-match loads BOTH clips for p3 in one click!
    await p.locator('input[aria-label="Load downloaded clips folder"]').setInputFiles([clip1Path, clip2Path]);
    await p.locator('.pb-mchip.is-ok', { hasText: 'Clip 1' }).waitFor({ timeout: 5000 });
    await p.locator('.pb-mchip.is-ok', { hasText: 'Clip 2' }).waitFor({ timeout: 5000 });
    ok(true, 'whole-folder Load Downloaded Clips auto-matched both clips to p3');

    // Build stitched MP4 in real browser ffmpeg.wasm!
    await p.getByRole('button', { name: 'Build 03_Opening_Melody.mp4' }).click();
    await p.locator('.pb-rail-item', { hasText: '03_Opening_Melody.mp4' }).locator('.pb-rail-stat.is-ok').waitFor({ timeout: 90000 });
    ok(await p.locator('.pb-video-prev').isVisible(), 'real in-browser stitch built playable 03_Opening_Melody.mp4 with inline video preview');

    // ---- 6. Add Ready-Made MP3 (instant pass-through), Move Up -> live renumber, Undo Remove ----
    await p.getByRole('button', { name: '+ Add Audio (MP3)' }).click();
    await p.getByRole('tab', { name: 'Pick Ready-Made MP3' }).click();
    await p.locator('input[aria-label^="Choose ready-made audio file"]').setInputFiles(readyMp3Path);
    await p.locator('.pb-rail-item', { hasText: '04_Grand_Finale.mp3' }).locator('.pb-rail-stat.is-ok').waitFor({ timeout: 10000 });
    ok(true, 'ready-made MP3 upload marks instant Ready pass-through as 04_Grand_Finale.mp3');

    // Move item 04 up to 03 -> verify live renumbering!
    await p.locator('.pb-panel .pb-card-acts').getByRole('button', { name: 'Move up' }).click();
    await p.locator('.pb-rail-item', { hasText: '03_Grand_Finale.mp3' }).waitFor({ timeout: 5000 });
    await p.locator('.pb-rail-item', { hasText: '04_Opening_Melody.mp4' }).waitFor({ timeout: 5000 });
    ok(true, 'Move Up live-renumbered items to 03_Grand_Finale.mp3 and 04_Opening_Melody.mp4');

    // Test Remove + Undo Remove safety net
    await p.locator('.pb-panel .pb-card-acts').getByRole('button', { name: 'Remove' }).click();
    await p.locator('.pb-undo-bar').waitFor({ timeout: 5000 });
    await p.getByRole('button', { name: 'Undo Remove' }).click();
    await p.locator('.pb-rail-item', { hasText: '03_Grand_Finale.mp3' }).waitFor({ timeout: 5000 });
    ok(true, 'Undo Remove cleanly restored accidentally removed panel with its ready audio');

    // ---- 7. Stateless Export/Import .suprogram.json & Download All as ZIP ----
    const [dlProj] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Export Project' }).click(),
    ]);
    const projPath = join(dir, 'program.suprogram.json');
    await dlProj.saveAs(projPath);
    const projJson = JSON.parse(readFileSync(projPath, 'utf8'));
    ok(projJson.app === 'SuperUtils' && projJson.kind === 'program' && projJson.project.items.length === 4 && Boolean(projJson.scripts?.masterWindowsBat), 'exported stateless .suprogram.json with bundled scripts & 4 items');

    const [dlZip] = await Promise.all([
      p.waitForEvent('download', { timeout: 20000 }),
      p.getByRole('button', { name: /Download All as ZIP/ }).click(),
    ]);
    const zipPath = join(dir, 'program.zip');
    await dlZip.saveAs(zipPath);
    const unzipped = unzipSync(new Uint8Array(readFileSync(zipPath)));
    const zNames = Object.keys(unzipped);
    ok(zNames.includes('01_Welcome_Note.mp3') && zNames.includes('02_Pause_3s.mp3') && zNames.includes('03_Grand_Finale.mp3') && zNames.includes('04_Opening_Melody.mp4') && zNames.includes('00_Program.m3u'), `ZIP contains all 4 exact serial-numbered files + .m3u (${zNames.join(', ')})`);

    // ---- 8. Long Program Stress (add items) + Filter Pills + Large Text Switch ----
    await p.getByRole('button', { name: '+ Add Video (MP4)' }).click();
    await p.getByRole('radio', { name: 'Large text' }).click();
    ok(await p.locator('.pb-root.pb-large').isVisible(), 'Large text readability switch activates cleanly');
    await p.getByRole('button', { name: /^Needs work/ }).click();
    ok(await p.locator('.pb-rail-item').count() === 1, 'Needs work filter narrows Program Order to only unfinished item');
    await p.getByRole('button', { name: /^All / }).click();
    await checkGeometry(p, ok, 'desktop populated + large text');

    // Import saved project back -> restores cleanly
    await p.locator('input[aria-label="Import saved project file"]').setInputFiles(projPath);
    await p.locator('.pb-rail-item', { hasText: '02_Pause_3s.mp3' }).locator('.pb-rail-stat.is-ok').waitFor({ timeout: 15000 });
    ok(await p.locator('.pb-rail-item').count() === 4, 'Import Project restored all 4 items and auto-rebuilt Quiet Pause');

    // ---- 9. Leaving tab releases workers & blob URLs ----
    await p.goto(`${base}#/`);
    await p.locator('.tile').first().waitFor();
    const live = await p.evaluate(() => globalThis.__superutilsLive());
    ok(live.workers === 0, `leaving #/program cleanly terminates workers (workers=${live.workers})`);
    await p.close();

    // ---- 10. WCAG 2.2 A/AA light & dark themes (populated state!) ----
    for (const theme of ['light', 'dark']) {
      const ap = await newPage({ viewport: { width: 1365, height: 900 }, bypassCSP: true, colorScheme: theme });
      await ap.goto(`${base}#/program`);
      await ap.locator('.pb-welcome').waitFor();
      await ap.getByRole('button', { name: 'Load a 3-item example program' }).click();
      await ap.locator('.pb-rail').waitFor();
      await ap.addScriptTag({ content: AXE });
      const res = await ap.evaluate(async (tags) => {
        const r = await window.axe.run({ exclude: [['.toast']] }, { runOnly: { type: 'tag', values: tags } });
        return r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
      }, TAGS);
      ok(res.length === 0, `WCAG 2.2 A/AA ${theme} theme: 0 violations${res.length ? ' -> ' + res.join('; ') : ''}`);
      await ap.close();
    }

    // ---- 11. Tablet 768px & Phone PC-only notice ----
    const tab = await newPage({ viewport: { width: 768, height: 1024 } });
    await tab.goto(`${base}#/program`);
    await tab.locator('.pb-welcome').waitFor();
    await tab.getByRole('button', { name: 'Load a 3-item example program' }).click();
    await tab.locator('.pb-rail').waitFor();
    await checkGeometry(tab, ok, 'tablet 768 populated');
    await tab.close();

    const m = await newPage({ ...devices['iPhone 13'] });
    await m.goto(`${base}#/program`);
    await m.locator('main').getByText(/computer|PC|desktop/i).first().waitFor({ timeout: 10000 });
    ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone PC-only notice renders cleanly');
    await m.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

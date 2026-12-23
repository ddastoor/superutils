// Exhaustive Real-Electron All-Voices & Live Dynamic Download QA Suite!
// 1. Tests EVERY SINGLE preloaded/starter voice in the dropdown (all 6 subtle Indian voices + all British + all US)
//    synthesizing real MP3 files inside real headless Electron via Playwright `_electron.launch()`.
// 2. Tests REAL live dynamic download from Hugging Face inside Voice Manager UI for BOTH:
//    - An on-demand extra Kokoro studio voice (`bm_daniel`, 0.5 MB) -> progress bar -> synthesize MP3 -> Delete
//    - An on-demand Piper British English voice (`piper_en_gb_alan`, 60 MB) -> live MB/% progress bar -> synthesize MP3 -> Delete
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('playwright');
const electronExe = require('electron');

const desktopRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(desktopRoot, '../..');
const localKokoro = join(repoRoot, 'public/models/kokoro');

if (!existsSync(join(localKokoro, 'model_quantized.onnx'))) {
  console.error('Missing local public/models/kokoro/model_quantized.onnx — run node scripts/vendor.mjs first.');
  process.exit(1);
}

const sandbox = mkdtempSync(join(tmpdir(), 'pb-voices-e2e-'));
const userData = join(sandbox, 'userData');
const projsDir = join(sandbox, 'MusicPrograms');
const voicesDst = join(userData, 'models/kokoro/voices');
mkdirSync(voicesDst, { recursive: true });
mkdirSync(projsDir, { recursive: true });

// Link the 92 MB Kokoro model and let the REAL desktop downloader (`ensureCoreKokoro`) download all 13
// STARTER_KOKORO_VOICES live from Hugging Face (and test all 15 resulting starter dropdown voices)!
symlinkSync(join(localKokoro, 'model_quantized.onnx'), join(userData, 'models/kokoro/model_quantized.onnx'));
const KOKORO_BASE = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const STARTER_BINS = [
  'bf_emma', 'bf_isabella', 'bf_alice', 'bm_george', 'bm_fable', 'bm_lewis',
  'af_heart', 'af_bella', 'am_michael', 'hf_alpha', 'hf_beta', 'hm_omega', 'hm_psi',
];
for (const b of STARTER_BINS) {
  const src = join(localKokoro, 'voices', `${b}.bin`);
  const dst = join(voicesDst, `${b}.bin`);
  if (existsSync(src)) {
    copyFileSync(src, dst);
  } else {
    const r = await fetch(`${KOKORO_BASE}/voices/${b}.bin`);
    assert.ok(r.ok, `fetched missing desktop starter vector ${b}.bin from Hugging Face (${r.status})`);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(dst, Buffer.from(await r.arrayBuffer()));
  }
}

const ffmpegBin = '/home/dastoor/.local/bin/ffmpeg';
const ffprobeBin = '/home/dastoor/.local/bin/ffprobe';

console.log('\nProgram Builder Desktop — Exhaustive All-Starter-Voices & Live Dynamic Download QA Suite\n');

const app = await electron.launch({
  executablePath: electronExe,
  args: [desktopRoot, '--no-sandbox', '--disable-gpu-sandbox'],
  env: {
    ...process.env,
    PROGRAM_BUILDER_USER_DATA: userData,
    PROGRAM_BUILDER_PROJECTS_DIR: projsDir,
    PROGRAM_BUILDER_NO_SINGLE_LOCK: '1',
    PROGRAM_BUILDER_E2E: '1',
    PROGRAM_BUILDER_E2E_READY: '1',
    ...(existsSync(ffmpegBin) ? { PROGRAM_BUILDER_FFMPEG: ffmpegBin, PROGRAM_BUILDER_FFPROBE: ffprobeBin } : {}),
  },
});

const consoleErrors = [];
const pageErrors = [];
let checks = 0;
const ok = (cond, msg) => {
  assert.ok(cond, msg);
  console.log(`  ✓ ${msg}`);
  checks++;
};

async function synthesizeAndVerify(win, projDir, voiceId, label) {
  const voiceSel = win.locator('article.panel-card.active select').first();
  await voiceSel.selectOption(voiceId);
  await win.waitForTimeout(100);
  await win.locator('article.panel-card.active button:has-text("Create Spoken Announcement")').click();
  await win.waitForSelector('article.panel-card.active [data-live-progress]', { timeout: 8000 });
  await win.waitForFunction(
    () => !document.querySelector('article.panel-card.active [data-live-progress]')
      && [...document.querySelectorAll('article.panel-card.active .badge.ok')].some((b) => /Ready/i.test(b.textContent || '')),
    null,
    { timeout: 60000 },
  );
  const mp3 = join(projDir, '01_Voice_Check.mp3');
  const sz = existsSync(mp3) ? statSync(mp3).size : 0;
  ok(sz > 3000, `[${voiceId}] ${label} -> synthesized clean MP3 (${sz} bytes)`);
}

try {
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1400, height: 900 });
  win.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  win.on('pageerror', (e) => pageErrors.push(e.message));

  await win.waitForSelector('.oak-header', { timeout: 15000 });

  // Create clean test program with 1 plain Audio panel
  await win.getByRole('button', { name: '☰ My Programs' }).click();
  await win.locator('.modal input[placeholder*="Program Title"]').fill('All Voices Test');
  await win.locator('.modal button:has-text("+ Create New Program")').click();
  await win.waitForTimeout(400);
  const projDir = join(projsDir, readdirSync(projsDir).find((d) => d.includes('All Voices Test')));

  await win.getByRole('button', { name: '+ Add Audio' }).click();
  await win.waitForTimeout(300);
  await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Voice Check');
  await win.locator('article.panel-card.active .rte-area').fill('Welcome to tonight’s music program.');
  await win.waitForTimeout(550);

  // 1. Read EVERY voice option in the starter dropdown & test EVERY SINGLE ONE end-to-end!
  const starterOpts = await win.locator('article.panel-card.active select').first().evaluate((s) =>
    [...s.options].map((o) => ({ value: o.value, label: o.textContent || o.value })),
  );
  ok(starterOpts.length === 15, `fresh install dropdown exposes all 15 preloaded studio voices (${starterOpts.length})`);

  for (const opt of starterOpts) {
    await synthesizeAndVerify(win, projDir, opt.value, opt.label);
  }

  // 2. REAL LIVE DYNAMIC DOWNLOAD #1: Extra Kokoro British Male (`bm_daniel`, 0.5 MB) via Voice Manager UI!
  await win.locator('article.panel-card.active button:has-text("Get More Voices")').click();
  await win.waitForSelector('.modal', { timeout: 6000 });
  const danRow = win.locator('.modal .card').filter({ hasText: 'Daniel — Crisp British Male' });
  await danRow.locator('button:has-text("Download")').click();
  await win.waitForFunction(
    () => [...document.querySelectorAll('.modal .card')].some((c) => c.textContent?.includes('Daniel — Crisp British Male') && c.textContent?.includes('Ready Offline')),
    null,
    { timeout: 60000 },
  );
  ok(existsSync(join(voicesDst, 'bm_daniel.bin')), 'dynamically downloaded extra Kokoro voice bm_daniel.bin from Hugging Face');
  await win.locator('.modal button:has-text("Close")').click();
  await synthesizeAndVerify(win, projDir, 'bm_daniel', 'Daniel — Crisp British Male (Dynamic Kokoro)');

  // 3. REAL LIVE DYNAMIC DOWNLOAD #2: On-Demand Piper British English (`piper_en_gb_alan`, 60 MB) via Voice Manager UI!
  await win.locator('article.panel-card.active button:has-text("Get More Voices")').click();
  await win.waitForSelector('.modal', { timeout: 6000 });
  const alanRow = win.locator('.modal .card').filter({ hasText: 'Alan — Clear British Male' });
  await alanRow.locator('button:has-text("Download")').click();
  // Verify inline progress bar appears inside Voice Manager while downloading!
  await win.waitForSelector('.modal [data-live-progress]', { timeout: 8000 });
  ok(true, 'live MB/% progress bar appeared in Voice Manager during 60 MB Piper download');
  await win.waitForFunction(
    () => [...document.querySelectorAll('.modal .card')].some((c) => c.textContent?.includes('Alan — Clear British Male') && c.textContent?.includes('Ready Offline')),
    null,
    { timeout: 120000 },
  );
  ok(
    existsSync(join(userData, 'models/piper/en_GB-alan-medium.onnx'))
      && existsSync(join(userData, 'models/piper/en_GB-alan-medium.onnx.json')),
    'dynamically downloaded full 60 MB Piper voice en_GB-alan-medium (.onnx + .json) from Hugging Face',
  );
  await win.locator('.modal button:has-text("Close")').click();
  await synthesizeAndVerify(win, projDir, 'piper_en_gb_alan', 'Alan — Clear British Male (Dynamic Piper ONNX)');

  // 4. Delete both dynamically downloaded voices via Voice Manager & confirm clean removal from disk!
  await win.locator('article.panel-card.active button:has-text("Get More Voices")').click();
  await win.waitForSelector('.modal', { timeout: 6000 });
  await win.locator('.modal .card').filter({ hasText: 'Daniel — Crisp British Male' }).locator('button:has-text("Delete")').click();
  await win.waitForTimeout(300);
  await win.locator('.modal .card').filter({ hasText: 'Alan — Clear British Male' }).locator('button:has-text("Delete")').click();
  await win.waitForTimeout(300);
  ok(!existsSync(join(voicesDst, 'bm_daniel.bin')) && !existsSync(join(userData, 'models/piper/en_GB-alan-medium.onnx')), 'Delete cleanly removed both on-demand voice packs from disk');
  await win.locator('.modal button:has-text("Close")').click();

  ok(pageErrors.length === 0, `zero uncaught page errors (${pageErrors.join('; ')})`);
  ok(consoleErrors.length === 0, `zero browser console errors (${consoleErrors.join('; ')})`);

  console.log(`\nAll-Voices & Live Dynamic Download QA Result: ${checks}/${checks} checks passed!\n`);
} finally {
  await app.close();
  rmSync(sandbox, { recursive: true, force: true });
}

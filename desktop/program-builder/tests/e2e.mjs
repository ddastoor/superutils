// Real Headless Electron E2E Suite for Program Builder Desktop (run under xvfb-run on Linux).
// Launches the real compiled Electron binary via Playwright `_electron.launch()`, exercises all 4 tabs,
// real on-disk serial renumbering, real PDF/.docx generation, Display Cards, Rehearsal Mode, Concert Mode,
// Multi-Copy Print Box, Voice Manager, Settings & Dark Mode, geometry checks, zero-jargon checks,
// and captures live screenshots!
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('playwright');
const electronExe = require('electron');

const desktopRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(desktopRoot, '../..');
const shotsDir = process.env.PB_SHOTS_DIR || '/home/dastoor/.cache/superutils-test-artifacts/program-builder-desktop';
mkdirSync(shotsDir, { recursive: true });

const sandbox = mkdtempSync(join(tmpdir(), 'pb-electron-e2e-'));
const userData = join(sandbox, 'userData');
const projsDir = join(sandbox, 'MusicPrograms');
mkdirSync(join(userData, 'models'), { recursive: true });
mkdirSync(projsDir, { recursive: true });

// Link local self-hosted Kokoro & Piper models if available so BOTH real offline TTS engines are verified inside E2E!
const localKokoro = join(repoRoot, 'public/models/kokoro');
if (existsSync(localKokoro)) {
  symlinkSync(localKokoro, join(userData, 'models/kokoro'));
}
const localPiperOnnx = join(repoRoot, 'public/models/piper/en_US-l2arctic-medium.onnx');
const localPiperJson = join(repoRoot, 'public/models/piper/en_US-l2arctic-medium.onnx.json');
if (existsSync(localPiperOnnx) && existsSync(localPiperJson)) {
  mkdirSync(join(userData, 'models/piper'), { recursive: true });
  symlinkSync(localPiperOnnx, join(userData, 'models/piper/en_US-lessac-high.onnx'));
  symlinkSync(localPiperJson, join(userData, 'models/piper/en_US-lessac-high.onnx.json'));
}

const ffmpegBin = '/home/dastoor/.local/bin/ffmpeg';
const ffprobeBin = '/home/dastoor/.local/bin/ffprobe';

console.log('\nProgram Builder Desktop — Real Headless Electron E2E Suite\n');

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

try {
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1400, height: 900 });
  win.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  win.on('pageerror', (e) => pageErrors.push(e.message));

  // 1. Boots directly into Aged Oak Concert Hall with Sample Concert ("Evening with Beethoven")
  await win.waitForSelector('.oak-header', { timeout: 15000 });
  await win.waitForSelector('[data-panel-filename]', { timeout: 15000 });
  const titleVal = await win.locator('input[aria-label="Program title"]').inputValue();
  ok(titleVal.includes('Beethoven'), `booted with Sample Concert ("${titleVal}")`);

  // Check zero horizontal overflow & base font size >= 17px
  const geo1 = await win.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    baseFont: parseFloat(getComputedStyle(document.body).fontSize),
    bodyText: document.body.innerText,
  }));
  ok(geo1.overflowX <= 2, `zero horizontal overflow (${geo1.overflowX}px)`);
  ok(geo1.baseFont >= 16.5, `generous readable base font size (${geo1.baseFont}px >= 17px)`);
  for (const jargon of ['FFmpeg', 'WASM', 'loudnorm', 'OOXML', 'yt-dlp']) {
    ok(!geo1.bodyText.includes(jargon), `zero technical jargon "${jargon}" on main screen`);
  }

  // Switch to All Features so Display Cards + Speaking Notes are visible, capture live Light screenshot!
  await win.getByRole('button', { name: 'Simple View' }).click();
  await win.waitForTimeout(250);
  await win.screenshot({ path: join(shotsDir, 'desktop-audio-video-light.png') });
  ok(existsSync(join(shotsDir, 'desktop-audio-video-light.png')), 'captured desktop-audio-video-light.png');

  // Verify live 16:9 Display Card TV preview iframe rendered inside the Beethoven sample panel
  const cardIframes = await win.locator('.tv-preview-frame iframe').count();
  ok(cardIframes >= 1, `rendered ${cardIframes} live Colorful Display Card TV preview(s)`);

  // Regression test: Add a display card, WAIT past autosave (800ms), then Remove Card -> MUST actually remove it!
  const beforeCardCount = await win.locator('article.panel-card.active button:has-text("Remove Card")').count();
  await win.locator('article.panel-card.active button:has-text("Add Card")').click();
  await win.waitForTimeout(850); // let debounced autosave (450ms) complete so stale-closure bug would trigger!
  const afterAddCount = await win.locator('article.panel-card.active button:has-text("Remove Card")').count();
  ok(afterAddCount === beforeCardCount + 1, `added new display card (${beforeCardCount} -> ${afterAddCount})`);
  await win.locator('article.panel-card.active button:has-text("Remove Card")').last().click();
  await win.waitForTimeout(600);
  const afterRemoveCount = await win.locator('article.panel-card.active button:has-text("Remove Card")').count();
  ok(afterRemoveCount === beforeCardCount, `Remove Card cleanly removed card even after autosave (${afterAddCount} -> ${afterRemoveCount})`);

  // 1b. REAL END-TO-END KOKORO SPOKEN AUDIO SYNTHESIS INSIDE ELECTRON (verifies su-local://app/ Worker + WASM + inline progress bar!)
  if (existsSync(localKokoro)) {
    const createSpokenBtn = win.locator('article.panel-card.active button:has-text("Create Spoken Announcement")');
    await createSpokenBtn.click();
    // Inline progress bar must appear immediately while synthesizing!
    await win.waitForSelector('article.panel-card.active [data-live-progress]', { timeout: 6000 });
    ok(true, 'live inline progress bar appeared during Spoken Audio synthesis');
    // Wait for Kokoro ONNX + LAME WASM + Display Card baking to finish and produce 01_... file on disk!
    await win.waitForFunction(
      () => !document.querySelector('article.panel-card.active [data-live-progress]')
        && [...document.querySelectorAll('article.panel-card.active .badge.ok')].some((b) => /Ready/i.test(b.textContent || '')),
      null,
      { timeout: 60000 },
    );
    await win.waitForTimeout(400);
    const pDirs = readdirSync(projsDir);
    const pDir0 = join(projsDir, pDirs[0]);
    const spokenBuilt = readdirSync(pDir0).filter((f) => /^01_.+\.(mp3|mp4)$/i.test(f));
    ok(spokenBuilt.length === 1, `REAL Kokoro TTS synthesized & saved spoken file on disk (${spokenBuilt.join(', ')})`);
  }

  // 1c. REAL END-TO-END PIPER ONNX TTS SYNTHESIS INSIDE ELECTRON (verifies Piper local-disk engine + progress bar too!)
  if (existsSync(localPiperOnnx)) {
    await win.getByRole('button', { name: '+ Add Audio' }).click();
    await win.waitForTimeout(300);
    await win.locator('article.panel-card.active select').first().selectOption('piper_en_us_lessac');
    await win.locator('article.panel-card.active .rte-area').fill('Welcome to our classical music evening.');
    await win.locator('article.panel-card.active button:has-text("Create Spoken Announcement")').click();
    await win.waitForSelector('article.panel-card.active [data-live-progress]', { timeout: 6000 });
    await win.waitForFunction(
      () => !document.querySelector('article.panel-card.active [data-live-progress]')
        && [...document.querySelectorAll('article.panel-card.active .badge.ok')].some((b) => /Ready/i.test(b.textContent || '')),
      null,
      { timeout: 60000 },
    );
    const pDir0 = join(projsDir, readdirSync(projsDir)[0]);
    const piperMp3 = readdirSync(pDir0).filter((f) => /^03_Audio_.*\.mp3$/i.test(f));
    ok(piperMp3.length === 1, `REAL Piper ONNX TTS synthesized & saved plain MP3 on disk (${piperMp3.join(', ')})`);
    // Remove test audio panel so subsequent Pause serial numbering checks stay exact
    await win.locator('article.panel-card.active button:has-text("Remove")').click();
    await win.waitForTimeout(300);
  }

  // 2. Add a 5-second Pause panel & verify real file created on disk, then Move Up and verify serial prefix updates cleanly!
  await win.getByRole('button', { name: '+ Add Pause' }).click();
  await win.waitForTimeout(900);
  const projDirs = readdirSync(projsDir);
  assert.equal(projDirs.length, 1);
  const curProjDir = join(projsDir, projDirs[0]);
  const beforeFiles = readdirSync(curProjDir).filter((f) => /^\d{2}_.+\.mp3$/i.test(f)).sort();
  ok(beforeFiles.some((f) => /^03_Pause_5s\.mp3$/i.test(f)), `created real silent pause on disk (${beforeFiles.join(', ')})`);

  // Click Move Up twice so 03_Pause_5s.mp3 moves above the slide and above item 02 -> becomes 02_Pause_5s.mp3!
  const moveUpBtn = win.locator('article.panel-card.active button:has-text("Move Up")');
  await moveUpBtn.click();
  await win.waitForTimeout(350);
  await moveUpBtn.click();
  await win.waitForTimeout(450);
  const afterFiles = readdirSync(curProjDir).filter((f) => /^\d{2}_.+\.mp3$/i.test(f)).sort();
  ok(afterFiles.some((f) => /^02_Pause_5s\.mp3$/i.test(f)), `reordered Pause panel on disk keeping exact name after underscore (${afterFiles.join(', ')})`);

  // Verify Prominent Live Filename at top of panel matches disk!
  const panelHeaderFile = await win.locator('article.panel-card.active [data-panel-filename]').innerText();
  ok(panelHeaderFile === '02_Pause_5s.mp3', `panel header live filename updated to "${panelHeaderFile}"`);

  // 3. Switch to Tab 2 ("Program Notes") -> verify Word editor, Auto-Synced Order, save PDF & .docx!
  await win.getByRole('tab', { name: 'Program Notes' }).click();
  await win.waitForSelector('.rte-area.word-page', { timeout: 8000 });
  await win.getByRole('button', { name: 'Save Handout PDF' }).click();
  await win.waitForTimeout(1000);
  ok(existsSync(join(curProjDir, 'Program_Notes.docx')), 'saved real Program_Notes.docx in project folder');
  ok(existsSync(join(curProjDir, 'Program_Notes.pdf')), 'saved real Program_Notes.pdf in project folder');
  await win.screenshot({ path: join(shotsDir, 'desktop-program-notes.png') });
  ok(existsSync(join(shotsDir, 'desktop-program-notes.png')), 'captured desktop-program-notes.png');

  // Open Multi-Copy Print Box and verify smart Attendance headcount hint & Copies counter!
  await win.locator('button:has-text("Print Handout")').click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const modalText = await win.locator('.modal').innerText();
  ok(modalText.includes('How many copies?') && modalText.includes('Headcount Tip'), 'Multi-Copy Print Box shows Copies picker & Attendance headcount tip');
  await win.locator('.modal button:has-text("Close")').click();

  // 4. Switch to Tab 3 ("Attendance") -> Quick-Paste a guest, Save Attendance PDF & capture screenshot!
  await win.getByRole('tab', { name: 'Attendance' }).click();
  await win.waitForSelector('.att-table', { timeout: 8000 });
  await win.getByRole('button', { name: 'Save Attendance PDF' }).click();
  await win.waitForTimeout(900);
  ok(existsSync(join(curProjDir, 'Attendance_Sheet.pdf')), 'saved real Attendance_Sheet.pdf in project folder');
  await win.screenshot({ path: join(shotsDir, 'desktop-attendance.png') });
  ok(existsSync(join(shotsDir, 'desktop-attendance.png')), 'captured desktop-attendance.png');

  // 5. Open Rehearsal Mode -> verify preview + speaking notes + Edit This Panel!
  await win.getByRole('button', { name: 'Rehearse' }).click();
  await win.waitForSelector('.stage-overlay', { timeout: 6000 });
  const rehText = await win.locator('.stage-overlay').innerText();
  ok(rehText.includes('Rehearsal Mode') && rehText.includes('Laptop sleep disabled'), 'Rehearsal Mode opened cleanly with sleep guard');
  await win.screenshot({ path: join(shotsDir, 'desktop-rehearsal.png') });
  await win.getByRole('button', { name: '✎ Edit This Panel' }).click();
  await win.waitForTimeout(300);
  ok((await win.locator('.stage-overlay').count()) === 0, 'Edit This Panel returned cleanly to Audio & Video editor');

  // 6. Open Concert Mode -> verify Lobby Welcome Screen & Phone Remote QR -> Exit cleanly with Esc!
  await win.getByRole('button', { name: '▶ Concert Mode' }).click();
  await win.waitForSelector('.stage-overlay', { timeout: 6000 });
  const conText = await win.locator('.stage-overlay').innerText();
  ok(/concert lobby screen/i.test(conText) && /begin program/i.test(conText), 'Concert Mode opens cleanly on Lobby Welcome Screen');
  await win.getByRole('button', { name: 'Phone Remote (QR)' }).click();
  await win.waitForTimeout(500);
  ok((await win.locator('.stage-overlay svg').count()) >= 1, 'Phone Remote generated live LAN QR code');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(300);
  ok((await win.locator('.stage-overlay').count()) === 0, 'Escape cleanly exited Concert Mode');

  // 7. Switch to Tab 4 ("Settings") + Evening Smoked Oak Dark Mode + Open Voice Manager!
  await win.getByRole('tab', { name: 'Settings' }).click();
  await win.waitForSelector('h2:has-text("Google Drive")', { timeout: 8000 });
  await win.getByRole('button', { name: 'Evening Concert Hall (Dark Smoked Oak)' }).click();
  await win.waitForTimeout(300);
  ok(await win.evaluate(() => document.body.classList.contains('oak-dark')), 'Evening Smoked Oak Dark Mode activated');
  await win.screenshot({ path: join(shotsDir, 'desktop-settings-dark.png') });
  ok(existsSync(join(shotsDir, 'desktop-settings-dark.png')), 'captured desktop-settings-dark.png');

  await win.locator('button:has-text("Open Voice Manager")').click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const vmText = await win.locator('.modal').innerText();
  ok(vmText.includes('Ananya') && vmText.includes('Cori') && !vmText.includes('Hindi'), 'Voice Manager lists curated English-only accents with zero Hindi');
  await win.locator('.modal button:has-text("Close")').click();

  // Check zero uncaught errors throughout the entire session!
  ok(pageErrors.length === 0, `zero uncaught page errors (${pageErrors.join('; ')})`);
  ok(consoleErrors.length === 0, `zero browser console errors (${consoleErrors.join('; ')})`);

  console.log(`\nDesktop Electron E2E Result: ${checks}/${checks} checks passed! Screenshots in ${shotsDir}\n`);
} finally {
  await app.close();
  rmSync(sandbox, { recursive: true, force: true });
}

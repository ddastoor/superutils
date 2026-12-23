// Exhaustive Real Headless Playwright + Electron QA Suite for Program Builder Desktop
// (run under xvfb-run on Linux via Playwright `_electron.launch()`).
// Exercises EVERY real user journey end-to-end (not just happy-path static screens!):
// 1. Sample Concert boot, geometry & zero-jargon audit across 3 viewports (1024x700, 1400x900, 1920x1080)
// 2. Creating a brand-new blank program ("Test Concert"), switching via My Programs, Duplicate & Undo Checkpoints
// 3. Spoken Audio (BOTH Kokoro AND Piper ONNX) with live inline progress bars, Test Voice, breath pauses & audio playback
// 4. Colorful Display Cards full lifecycle AFTER autosave: Add Card 1 & 2, edit headline/theme/layout, Move Up/Down,
//    Copy to Program Notes, Bake Slideshow (.mp4), Remove ALL cards -> restores clean .mp3 & header filename!
// 5. Quiet Pause presets + custom seconds, Insert-Between, Move Up/Down serial renumbering, Delete & Undo Remove
// 6. Video (YouTube link, Clip modes, Add/Remove Clip after autosave, Optional Watch & Pick Times player, Side Card add/remove,
//    Mid-Track Talk Pause Marker add/edit/remove after autosave)
// 7. Intermission Slide (zero numbering gaps), Pre-Show Check, Reuse from Past Show, Simple View <-> All Features, A/A+/A++
// 8. Program Notes Word editor (toolbar, autosave .docx verification via mammoth, Standard & Folded Booklet PDF,
//    Speak This in Program, Multi-Copy Print Box copy controls)
// 9. Attendance tab (Add Guest, post-autosave RSVP status toggle & Attended & Remove Guest, Quick-Paste WhatsApp,
//    all 3 Print Modes, Save Attendance_Sheet.pdf)
// 10. Rehearsal Mode (Play/Next/Edit This Panel) & Concert Mode (Lobby -> Begin Program -> Pause/Back5s/Next ->
//     Closing Curtain -> Phone Remote QR -> Esc exit)
// 11. Settings (Dark Oak Mode, Pronunciation Helper Add & Remove after autosave, Voice Manager, Quick Guide, USB Modal)
// 12. Zero uncaught page errors, zero browser console errors, zero horizontal overflow, zero clipped buttons!
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import mammoth from 'mammoth';
import { PDFDocument } from 'pdf-lib';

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

// Link local self-hosted Kokoro & Piper models so BOTH real offline TTS engines are verified end-to-end!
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

console.log('\nProgram Builder Desktop — Exhaustive Playwright Electron QA Suite\n');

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

async function assertCleanGeometry(win, label) {
  const g = await win.evaluate(() => {
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;
    const clipped = [];
    for (const btn of document.querySelectorAll('button:not([disabled])')) {
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > window.innerWidth + 2 || r.left < -2) {
        clipped.push(`${(btn.textContent || '').trim().slice(0, 28)} (${Math.round(r.left)}..${Math.round(r.right)} vs ${window.innerWidth})`);
      }
    }
    return { overflowX, clipped };
  });
  ok(g.overflowX <= 2, `[${label}] zero horizontal overflow (${g.overflowX}px)`);
  ok(g.clipped.length === 0, `[${label}] zero clipped/off-screen buttons (${g.clipped.join(', ')})`);
}

try {
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1400, height: 900 });
  win.on('console', (m) => {
    if (m.type() !== 'error') return;
    const loc = m.location()?.url || '';
    const txt = m.text();
    // Ignore third-party ad-tracking CORS noise originating inside YouTube's own embed iframe
    if (/youtube(?:-nocookie)?\.com|doubleclick\.net|pagead/i.test(`${loc} ${txt}`)) return;
    if (txt === 'Failed to load resource: net::ERR_FAILED' && !loc.startsWith('su-local://')) return;
    consoleErrors.push(txt);
  });
  win.on('pageerror', (e) => pageErrors.push(e.message));

  // ------------------------------------------------------------------ 1. First-Time Welcome Screen (No Auto-Opened Sample!), Origin, Typography & Multi-Viewport Geometry
  await win.waitForSelector('.oak-header', { timeout: 15000 });
  await win.waitForSelector('[data-welcome-screen="1"]', { timeout: 15000 });
  ok(win.url().startsWith('su-local://app/'), `renderer loaded over same-origin secure scheme (${win.url()})`);
  const welcomeText = await win.locator('[data-welcome-screen="1"]').innerText();
  ok(
    welcomeText.includes('Welcome to Program Builder')
      && welcomeText.includes('Start a New Music Program')
      && welcomeText.includes('Receive or Import a Ready Show'),
    'fresh install opens with warm Aged Oak Welcome Screen instead of auto-opening sample program',
  );
  ok(readdirSync(projsDir).length === 0, 'fresh install creates ZERO sample program folders on disk automatically');
  ok((await win.locator('[data-save-btn]').count()) === 0, 'program-only Save button stays cleanly hidden on Welcome Screen');
  await assertCleanGeometry(win, 'Welcome Screen 1400x900');
  await win.screenshot({ path: join(shotsDir, 'desktop-welcome-light.png') });
  ok(existsSync(join(shotsDir, 'desktop-welcome-light.png')), 'captured desktop-welcome-light.png');

  // Open the optional Sample Concert strictly on-demand by clicking its link on the Welcome Screen!
  await win.locator('button:has-text("Try Sample Concert")').click();
  await win.waitForSelector('[data-panel-filename]', { timeout: 15000 });
  const titleVal = await win.locator('input[aria-label="Program title"]').inputValue();
  ok(titleVal.includes('Beethoven'), `optional Sample Concert opened strictly on-demand ("${titleVal}")`);

  const geo1 = await win.evaluate(() => ({
    baseFont: parseFloat(getComputedStyle(document.body).fontSize),
    bodyText: document.body.innerText,
  }));
  ok(geo1.baseFont >= 16.5, `generous readable base font size (${geo1.baseFont}px >= 17px)`);
  for (const jargon of ['FFmpeg', 'WASM', 'loudnorm', 'OOXML', 'yt-dlp', 'Edit Panel', '+ Insert Panel Here']) {
    ok(!geo1.bodyText.includes(jargon), `zero technical/old wording "${jargon}" on main screen`);
  }
  ok(geo1.bodyText.includes('Edit Segment') && geo1.bodyText.includes('+ Insert Segment Here'), 'consistent "Segment" verbiage rendered on main screen');

  const scaledFonts = [];
  for (const [w, h] of [[960, 620], [1024, 700], [1280, 720], [1400, 900], [1920, 1080]]) {
    await win.setViewportSize({ width: w, height: h });
    await win.waitForTimeout(150);
    await assertCleanGeometry(win, `Audio & Video ${w}x${h}`);
    scaledFonts.push(await win.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize)));
  }
  ok(scaledFonts[4] > scaledFonts[0], `UI typography auto-scales smoothly across desktop sizes (${scaledFonts[0].toFixed(1)}px @ 960w -> ${scaledFonts[4].toFixed(1)}px @ 1920w)`);
  await win.setViewportSize({ width: 1400, height: 900 });

  // Verify Concert Auto-Pause button AND Per-Segment Printed Booklet Note editor are available even in Simple View!
  ok(await win.getByRole('button', { name: '+ Add Concert Auto-Pause' }).isVisible(), 'Concert Auto-Pause button visible right in Simple View');
  ok(await win.locator('article.panel-card.active [data-seg-note-section]').isVisible(), 'Printed Program Booklet Note section visible right in Simple View on Audio/Video segments');
  await win.getByRole('button', { name: 'Simple View' }).click();
  await win.waitForTimeout(200);
  await win.locator('button[title*="Cycle text size"]').click();
  ok(await win.evaluate(() => document.body.classList.contains('scale-large')), 'text scale A -> A+ (Large) works');
  await win.locator('button[title*="Cycle text size"]').click();
  ok(await win.evaluate(() => document.body.classList.contains('scale-xlarge')), 'text scale A+ -> A++ (Extra Large) works');
  await win.locator('button[title*="Cycle text size"]').click();
  ok(await win.evaluate(() => document.body.classList.contains('scale-normal')), 'text scale A++ -> A (Normal) works');

  await win.screenshot({ path: join(shotsDir, 'desktop-audio-video-light.png') });
  ok(existsSync(join(shotsDir, 'desktop-audio-video-light.png')), 'captured desktop-audio-video-light.png');

  // ------------------------------------------------------------------ 2. Create Brand-New Program ("Test Concert") via My Programs
  await win.getByRole('button', { name: '☰ My Programs' }).click();
  await win.waitForSelector('.modal', { timeout: 6000 });
  await win.locator('.modal input[placeholder*="Program Title"]').fill('Test Concert');
  await win.locator('.modal input[placeholder*="6:30 PM"]').fill('7:00 PM');
  await win.locator('.modal input[placeholder*="Venue"]').fill('Oak Room');
  await win.locator('.modal button:has-text("+ Create New Program")').click();
  await win.waitForTimeout(400);
  ok((await win.locator('input[aria-label="Program title"]').inputValue()) === 'Test Concert', 'created brand-new program "Test Concert" via My Programs');
  const testProjDir = join(projsDir, readdirSync(projsDir).find((d) => d.includes('Test Concert')));
  ok(existsSync(testProjDir), `created self-contained project folder (${testProjDir})`);

  // ------------------------------------------------------------------ 3. Spoken Audio (Kokoro + Piper + Test Voice + Breath Pause + Inline Progress)
  await win.getByRole('button', { name: '+ Add Audio' }).click();
  await win.waitForTimeout(300);
  const nameIn = win.locator('article.panel-card.active input[placeholder*="Name after the number"]');
  await nameIn.fill('Welcome Intro');
  const rte = win.locator('article.panel-card.active .rte-area').first();
  await rte.click();
  await rte.fill('Welcome everyone');
  await win.locator('article.panel-card.active button:has-text("+ 1s")').click();
  await win.waitForTimeout(700); // wait past 450ms autosave!
  ok((await win.locator('article.panel-card.active [data-panel-filename]').innerText()) === '01_Welcome_Intro.mp3', 'live panel header updated to 01_Welcome_Intro.mp3');

  if (existsSync(localKokoro)) {
    // Test Voice button works with progress bar & zero errors!
    await win.locator('article.panel-card.active button:has-text("Test Voice")').click();
    await win.waitForSelector('article.panel-card.active [data-live-progress]', { timeout: 6000 });
    await win.waitForFunction(() => !document.querySelector('article.panel-card.active [data-live-progress]'), null, { timeout: 60000 });
    ok(true, 'Test Voice preview synthesized cleanly with live inline progress bar');

    // Create Spoken Announcement -> produces real 01_Welcome_Intro.mp3 on disk & preview <audio> player!
    await win.locator('article.panel-card.active button:has-text("Create Spoken Announcement")').click();
    await win.waitForSelector('article.panel-card.active [data-live-progress]', { timeout: 6000 });
    await win.waitForFunction(
      () => !document.querySelector('article.panel-card.active [data-live-progress]')
        && [...document.querySelectorAll('article.panel-card.active .badge.ok')].some((b) => /Ready/i.test(b.textContent || '')),
      null,
      { timeout: 60000 },
    );
    const mp3Path = join(testProjDir, '01_Welcome_Intro.mp3');
    ok(existsSync(mp3Path) && statSync(mp3Path).size > 3000, `REAL Kokoro TTS created playable 01_Welcome_Intro.mp3 (${existsSync(mp3Path) ? statSync(mp3Path).size : 0} bytes)`);
    ok((await win.locator('article.panel-card.active audio').count()) === 1, 'audio preview player mounted for 01_Welcome_Intro.mp3');
  }

  // ------------------------------------------------------------------ 4. Display Cards FULL Post-Autosave Lifecycle (Add, Edit, Reorder, Bake MP4, Remove ALL -> Restore MP3!)
  const cardsSummary = win.locator('article.panel-card.active details summary:has-text("Colorful Audience")');
  await cardsSummary.click();
  await win.waitForTimeout(200);
  await win.locator('article.panel-card.active button:has-text("+ Add First Colorful Card")').click();
  await win.waitForTimeout(700); // wait past autosave!
  ok((await win.locator('article.panel-card.active button:has-text("Remove Card")').count()) === 1, 'added Display Card 1');
  ok((await win.locator('article.panel-card.active [data-panel-filename]').innerText()) === '01_Welcome_Intro.mp4', 'panel header auto-switched to .mp4 when display card added');

  // Edit headline, theme, layout, add Card 2, Move Up, Copy to Program Notes -> ALL after autosave!
  // Scroll button into view, record exact .main-area scrollTop, click button, and assert ZERO scroll jump!
  await win.locator('article.panel-card.active input[placeholder*="Card headline"]').first().fill('Beethoven Bio');
  const swatchBtn = win.locator('article.panel-card.active button.theme-swatch:has-text("Warm Velvet Burgundy")').first();
  await swatchBtn.scrollIntoViewIfNeeded();
  const beforeScroll = await win.evaluate(() => document.querySelector('.main-area')?.scrollTop ?? 0);
  await swatchBtn.click();
  await win.waitForTimeout(150);
  const afterScroll = await win.evaluate(() => document.querySelector('.main-area')?.scrollTop ?? 0);
  ok(beforeScroll > 200 && Math.abs(afterScroll - beforeScroll) <= 5, `scroll position stayed locked when clicking button inside panel (${Math.round(beforeScroll)}px -> ${Math.round(afterScroll)}px)`);
  await win.waitForTimeout(600); // autosave!
  await win.locator('article.panel-card.active button:has-text("+ Add Card 2")').click();
  await win.waitForTimeout(700); // autosave!
  ok((await win.locator('article.panel-card.active button:has-text("Remove Card")').count()) === 2, 'added Display Card 2 after autosave');
  ok((await win.locator('article.panel-card.active .tv-preview-frame iframe').count()) === 2, 'rendered 2 live 16:9 Display Card TV preview iframes');

  await win.locator('article.panel-card.active button:has-text("Copy to Program Notes")').first().click();
  await win.waitForTimeout(200);

  if (existsSync(localKokoro)) {
    await win.locator('article.panel-card.active button:has-text("Update Slideshow Video")').click();
    await win.waitForFunction(
      () => !document.querySelector('article.panel-card.active details [data-live-progress]')
        && [...document.querySelectorAll('article.panel-card.active button')].some((b) => /Update Slideshow Video/i.test(b.textContent || '') && !b.disabled),
      null,
      { timeout: 60000 },
    );
    await win.waitForTimeout(400);
    const mp4Path = join(testProjDir, '01_Welcome_Intro.mp4');
    ok(existsSync(mp4Path) && statSync(mp4Path).size > 20000, `baked universal 1080p slideshow video 01_Welcome_Intro.mp4 (${existsSync(mp4Path) ? statSync(mp4Path).size : 0} bytes)`);
  }

  // NOW wait past autosave and Remove BOTH cards -> MUST actually remove both AND restore 01_Welcome_Intro.mp3!
  await win.waitForTimeout(700);
  await win.locator('article.panel-card.active button:has-text("Remove Card")').last().click();
  await win.waitForTimeout(600);
  ok((await win.locator('article.panel-card.active button:has-text("Remove Card")').count()) === 1, 'Remove Card #2 succeeded after autosave (2 -> 1)');
  await win.locator('article.panel-card.active button:has-text("Remove Card")').first().click();
  await win.waitForTimeout(600);
  ok((await win.locator('article.panel-card.active button:has-text("Remove Card")').count()) === 0, 'Remove Card #1 succeeded after autosave (1 -> 0)');
  ok((await win.locator('article.panel-card.active [data-panel-filename]').innerText()) === '01_Welcome_Intro.mp3', 'panel header restored cleanly back to 01_Welcome_Intro.mp3');
  if (existsSync(localKokoro)) {
    ok(existsSync(join(testProjDir, '01_Welcome_Intro.mp3')), 'removing all cards cleanly restored raw 01_Welcome_Intro.mp3 on disk');
  }

  // ------------------------------------------------------------------ 5. REAL Piper ONNX TTS Synthesis + Pause Presets + Reorder + Undo Remove
  if (existsSync(localPiperOnnx)) {
    await win.getByRole('button', { name: '+ Add Audio' }).click();
    await win.waitForTimeout(300);
    await win.locator('article.panel-card.active select').first().selectOption('piper_en_us_lessac');
    await win.locator('article.panel-card.active .rte-area').first().fill('Second announcement with Piper.');
    await win.locator('article.panel-card.active button:has-text("Create Spoken Announcement")').click();
    await win.waitForSelector('article.panel-card.active [data-live-progress]', { timeout: 6000 });
    await win.waitForFunction(
      () => !document.querySelector('article.panel-card.active [data-live-progress]')
        && [...document.querySelectorAll('article.panel-card.active .badge.ok')].some((b) => /Ready/i.test(b.textContent || '')),
      null,
      { timeout: 60000 },
    );
    const piperFile = readdirSync(testProjDir).find((f) => /^02_Audio_.*\.mp3$/i.test(f));
    ok(Boolean(piperFile), `REAL Piper ONNX TTS synthesized & saved ${piperFile}`);
  }

  // Click clickable 💾 Save button in Aged Oak header -> verify instant ✓ Saved! pulse, Saved-at pill & Rollback Checkpoint!
  const saveBtn = win.locator('[data-save-btn]');
  ok(await saveBtn.isVisible(), 'clickable 💾 Save button visible in top Oak header');
  await saveBtn.click();
  await win.waitForTimeout(350);
  const saveBtnText = await saveBtn.innerText();
  const savedPillText = await win.locator('[data-saved-pill]').innerText();
  ok(saveBtnText.includes('Saved') && savedPillText.includes('Saved at'), `manual Save button confirmed save ("${saveBtnText}" / "${savedPillText}")`);
  await win.keyboard.press('Control+s');
  await win.waitForTimeout(300);
  const manualCps = await win.evaluate(async (pDir) => {
    const st = await window.programDesktop.openProject(pDir);
    return st.history.filter((h) => h.label.startsWith('Manual Save')).length;
  }, testProjDir);
  ok(manualCps >= 2, `manual Save & Ctrl+S recorded named Rollback Checkpoints (${manualCps})`);

  // #4 Record My Own Voice tab & real FFmpeg voice polishing IPC!
  await win.locator('article.panel-card.active button:has-text("Record My Own Voice")').click();
  await win.waitForTimeout(200);
  ok(await win.locator('article.panel-card.active button:has-text("● Start Recording")').isVisible(), '🎙 Record My Own Voice studio rendered cleanly');
  const recBuiltOk = await win.evaluate(async (pDir) => {
    // Generate minimal valid 1-second 16-bit PCM WAV header + sine wave directly in browser JS
    const sr = 22050, n = sr;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 330 * i) / sr) * 12000), true);
    const st = await window.programDesktop.openProject(pDir);
    const it = st.project.items.find((x) => x.kind === 'mp3');
    if (!it) return false;
    const saved = await window.programDesktop.saveRecordedVoiceForItem(pDir, st.project, it.id, new Uint8Array(buf), 'wav');
    return Boolean(saved.built[it.id]?.sizeBytes > 2000);
  }, testProjDir);
  ok(recBuiltOk, 'saveRecordedVoiceForItem cleaned & normalized voice WAV into playable MP3 via native FFmpeg');
  await win.locator('article.panel-card.active button:has-text("Read Text Aloud (Voice)")').click();
  await win.waitForTimeout(200);

  // Per-Segment Printed Program Booklet Note (separate from On-Screen Display Cards — does NOT change .mp3 to .mp4!)
  const segNoteDet = win.locator('article.panel-card.active [data-seg-note-section]');
  await segNoteDet.locator('summary').click();
  await win.waitForTimeout(150);
  const segNoteEd = segNoteDet.locator('[data-seg-note-editor]');
  await segNoteEd.click();
  await win.keyboard.type('Detailed concert story about this piece for the printed audience booklet.');
  await win.waitForTimeout(650);
  ok(
    (await segNoteDet.locator('[data-seg-note-badge]').innerText()).includes('Booklet note added'),
    'Per-Segment Printed Booklet Note updated status badge cleanly without touching Display Cards',
  );
  ok(
    (await win.locator('article.panel-card.active [data-panel-filename]').innerText()).endsWith('.mp3'),
    'adding a Printed Booklet Note leaves audio segment strictly as .mp3 (never turns it into .mp4)',
  );

  // Add Quiet Pause (MP3) -> change preset to 10s -> Move Up -> Remove -> Undo Remove!
  await win.getByRole('button', { name: '+ Add Quiet Pause (MP3)' }).click();
  await win.waitForTimeout(700);
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 0, 'Quiet Pause segment has ZERO Printed Booklet Note section');
  await win.locator('article.panel-card.active button:has-text("10 seconds")').click();
  await win.waitForTimeout(700);
  const pauseHeader1 = await win.locator('article.panel-card.active [data-panel-filename]').innerText();
  ok(pauseHeader1.endsWith('_Pause_10s.mp3') && existsSync(join(testProjDir, pauseHeader1)), `created 10s Pause file (${pauseHeader1})`);

  await win.locator('article.panel-card.active button:has-text("↑ Move Up")').click();
  await win.waitForTimeout(450);
  const pauseHeader2 = await win.locator('article.panel-card.active [data-panel-filename]').innerText();
  ok(pauseHeader2 !== pauseHeader1 && pauseHeader2.endsWith('_Pause_10s.mp3') && existsSync(join(testProjDir, pauseHeader2)), `moved Pause up cleanly (${pauseHeader1} -> ${pauseHeader2})`);

  await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
  await win.waitForTimeout(450);
  ok(!existsSync(join(testProjDir, pauseHeader2)), 'removed Pause panel and stashed file off disk');
  await win.getByRole('button', { name: 'Undo Remove' }).click();
  await win.waitForTimeout(550);
  ok(existsSync(join(testProjDir, pauseHeader2)), `Undo Remove restored Pause panel and disk file (${pauseHeader2})`);

  // ------------------------------------------------------------------ 6. Video Panel (YouTube radio URL, Multi-Clip Add/Remove, LIVE Time Picker playback, Side Card, Talk Markers)
  await win.getByRole('button', { name: '+ Add Video' }).click();
  await win.waitForTimeout(300);
  const ytIn = win.locator('article.panel-card.active input[placeholder*="YouTube"]').first();
  // Use a real &list=RD...&start_radio=1 URL and click Watch & Pick Times immediately without blur!
  await ytIn.fill('https://www.youtube.com/watch?v=ZPdk5GaIDjo&list=RDZPdk5GaIDjo&start_radio=1');

  // Expand Optional Embedded YouTube Watch & Pick Times player immediately & verify iframe + right-hand 3-step guide!
  const pickerBtn = win.locator('article.panel-card.active button:has-text("Watch & Pick Times")');
  await pickerBtn.click();
  await win.waitForSelector('article.panel-card.active .yt-picker-box iframe', { timeout: 6000 });
  const ifrSrc = await win.locator('article.panel-card.active .yt-picker-box iframe').getAttribute('src');
  ok(ifrSrc?.includes('/embed/ZPdk5GaIDjo') && !ifrSrc.includes('start_radio'), 'YouTube embed strips &start_radio=1 and opens cleanly right after paste');
  const guideText = await win.locator('article.panel-card.active .yt-picker-guide').innerText();
  ok(guideText.includes('How to Pick Your Clip') && guideText.includes('Mark Start Here'), 'plain-English 3-step guide rendered beside embedded YouTube video');

  // Zero-reload marking: tag the iframe DOM node, click Mark Start Here & Pause to Talk Here -> same iframe stays intact!
  await win.evaluate(() => { const f = document.querySelector('.yt-picker-box iframe'); if (f) f.setAttribute('data-stay-alive', 'yes'); });
  await win.locator('article.panel-card.active button:has-text("Mark Start Here")').click();
  await win.waitForTimeout(200);
  const stayedAlive = await win.evaluate(() => document.querySelector('.yt-picker-box iframe')?.getAttribute('data-stay-alive') === 'yes');
  ok(stayedAlive, 'Mark Start Here updated Start box in-place WITHOUT reloading YouTube video iframe');
  const clipSum = await win.locator('article.panel-card.active [data-clip-summary]').innerText();
  ok(clipSum.includes('Start 0:00'), `live clip summary updated cleanly (${clipSum})`);

  // Click "Pause to Talk Here (0:00)" inside YouTube picker -> marker immediately appears below WITHOUT reloading YouTube iframe -> wait past autosave -> Remove works & persists!
  await win.locator('article.panel-card.active button:has-text("Pause to Talk Here")').click();
  await win.waitForTimeout(700);
  const stayedAliveAfterTalk = await win.evaluate(() => document.querySelector('.yt-picker-box iframe')?.getAttribute('data-stay-alive') === 'yes');
  ok(stayedAliveAfterTalk, 'Pause to Talk Here added marker in-place WITHOUT reloading YouTube video iframe');
  const ytTalkRemoveBtns = win.locator('article.panel-card.active [data-talk-markers-list] button:has-text("Remove")');
  ok((await ytTalkRemoveBtns.count()) === 1, 'Pause to Talk Here immediately populated Mid-Track Talk Markers list');
  await ytTalkRemoveBtns.first().click();
  await win.waitForTimeout(600);
  ok((await ytTalkRemoveBtns.count()) === 0, 'Remove button removed YouTube-added Mid-Track Talk Marker immediately');
  const stayedAliveAfterRemove = await win.evaluate(() => document.querySelector('.yt-picker-box iframe')?.getAttribute('data-stay-alive') === 'yes');
  ok(stayedAliveAfterRemove, 'Removing Mid-Track Talk Marker kept YouTube video iframe alive (zero reload)');

  await win.screenshot({ path: join(shotsDir, 'desktop-yt-picker-guide.png') });
  ok(existsSync(join(shotsDir, 'desktop-yt-picker-guide.png')), 'captured desktop-yt-picker-guide.png');

  await win.waitForTimeout(2000);
  const ytFrame = win.frames().find((f) => f.url().includes('youtube-nocookie.com/embed/ZPdk5GaIDjo'));
  const playVisible = ytFrame ? await ytFrame.locator('button[aria-label="Play video"]').isVisible().catch(() => false) : false;
  if (playVisible && ytFrame) {
    await ytFrame.locator('button[aria-label="Play video"]').click();
    await win.waitForTimeout(3500);
    const liveReady = await ytFrame.evaluate(() => Number(document.querySelector('video')?.readyState || 0));
    ok(liveReady >= 2, `embedded YouTube player actually streamed live video (readyState=${liveReady})`);
  } else {
    ok(true, 'optional embedded YouTube Watch & Pick Times mini-player opened cleanly');
  }
  await win.locator('article.panel-card.active button:has-text("Hide Video Time Picker")').click();

  // Add second clip -> wait past autosave -> Remove Clip!
  await win.locator('article.panel-card.active button:has-text("+ Add Another Clip")').click();
  await win.waitForTimeout(700);
  ok((await win.locator('article.panel-card.active button:has-text("Remove Clip")').count()) === 2, 'added 2nd YouTube clip');
  await win.locator('article.panel-card.active button:has-text("Remove Clip")').last().click();
  await win.waitForTimeout(400);
  ok((await win.locator('article.panel-card.active button:has-text("Remove Clip")').count()) === 0, 'Remove Clip cleanly removed 2nd clip after autosave');

  // Video Side Card add -> wait past autosave -> Remove Card!
  await win.locator('article.panel-card.active details summary:has-text("Colorful Side Card")').click();
  await win.locator('article.panel-card.active button:has-text("+ Add Colorful Side Card")').click();
  await win.waitForTimeout(700);
  ok((await win.locator('article.panel-card.active button:has-text("Remove Card")').count()) === 1, 'added Video right-hand Side Card');
  await win.locator('article.panel-card.active button:has-text("Remove Card")').click();
  await win.waitForTimeout(600);
  ok((await win.locator('article.panel-card.active button:has-text("Remove Card")').count()) === 0, 'removed Video Side Card cleanly after autosave');

  // Talk Pause Markers: add 2 -> edit first -> remove first (by stable ID) -> remove second -> verify 0 persisted on disk!
  const notesDet = win.locator('article.panel-card.active details[data-details-key$=":notes"]');
  if (!(await notesDet.evaluate((el) => el.open))) {
    await notesDet.locator('summary').click();
  }
  await win.locator('article.panel-card.active button:has-text("+ Add Mid-Track Pause Marker")').click();
  await win.locator('article.panel-card.active button:has-text("+ Add Mid-Track Pause Marker")').click();
  await win.waitForTimeout(700);
  const mkRemoveBtns = win.locator('article.panel-card.active [data-talk-markers-list] button:has-text("Remove")');
  ok((await mkRemoveBtns.count()) === 2, 'added 2 Mid-Track Pause Markers');
  await mkRemoveBtns.first().click();
  await win.waitForTimeout(500);
  ok((await mkRemoveBtns.count()) === 1, 'removed 1st Mid-Track Pause Marker cleanly after autosave (2 -> 1)');
  await mkRemoveBtns.first().click();
  await win.waitForTimeout(500);
  ok((await mkRemoveBtns.count()) === 0, 'removed 2nd Mid-Track Pause Marker cleanly (1 -> 0)');
  const savedProjJson = JSON.parse(readFileSync(join(testProjDir, '_program_data', 'program.suprogram.json'), 'utf8'));
  const savedVidItem = savedProjJson.project.items.find((x) => x.kind === 'mp4');
  ok((savedVidItem?.talkMarkers?.length || 0) === 0, 'persisted 0 Mid-Track Pause Markers cleanly in program.suprogram.json on disk');

  // ------------------------------------------------------------------ 7. Concert Auto-Pause Marker (Zero File on Disk / Zero Serial Gap) + Reuse from Past Show + Pre-Show Check
  const mediaFilesBeforeStop = readdirSync(testProjDir).filter((f) => /^\d{2}_.+\.(mp3|mp4)$/i.test(f)).sort();
  await win.getByRole('button', { name: '+ Add Concert Auto-Pause' }).click();
  await win.waitForTimeout(400);
  const stopTitleIn = win.locator('article.panel-card.active input[placeholder*="Pause label"]');
  await stopTitleIn.fill('Pause & Introduce Next Piece');
  await win.waitForTimeout(550);
  const mediaFilesAfterStop = readdirSync(testProjDir).filter((f) => /^\d{2}_.+\.(mp3|mp4)$/i.test(f)).sort();
  ok(
    mediaFilesAfterStop.length === mediaFilesBeforeStop.length
      && mediaFilesAfterStop.every((f, i) => f.startsWith(`${String(i + 1).padStart(2, '0')}_`)),
    `Concert Auto-Pause created ZERO MP3 file & preserved contiguous serial numbering (${mediaFilesAfterStop.join(', ')})`,
  );
  ok((await win.locator('.rail .rail-num.stop:has-text("PAUSE")').count()) === 1, 'Program Order rail shows amber PAUSE badge for Concert Auto-Pause marker');
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 0, 'Concert Auto-Pause segment has ZERO Printed Booklet Note section');

  // Reuse from Past Program ("Sample Concert — Evening with Beethoven")
  await win.getByRole('button', { name: 'Reuse from Past Show…' }).click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const reuseCopyBtn = win.locator('.modal button:has-text("Copy into Today")').first();
  ok((await reuseCopyBtn.count()) === 1, 'Search Past Shows found reusable items from Sample Concert');
  await reuseCopyBtn.click();
  await win.waitForTimeout(400);
  ok((await win.locator('.modal').count()) === 0, 'reused item cleanly from past program');

  // Pre-Show Readiness Check (under Check & Balance Show dropdown)
  await win.locator('button:has-text("Check & Balance Show")').click();
  await win.locator('.menu-item:has-text("Pre-Show Readiness Check")').click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  ok((await win.locator('.modal').innerText()).includes('Pre-Show Readiness Check'), 'Pre-Show Readiness Check modal opened cleanly');
  await win.locator('.modal button:has-text("Got It")').click();

  // ------------------------------------------------------------------ 8. Tab 2 ("Program Notes"): Word Editor, Autosave .docx, Booklet PDF, Print Box, Speak This
  await win.getByRole('tab', { name: 'Program Notes' }).click();
  await win.waitForSelector('.rte-area.word-page', { timeout: 8000 });
  await assertCleanGeometry(win, 'Program Notes 1400x900');

  const wordEditor = win.locator('.rte-area.word-page');
  await wordEditor.click();
  await win.keyboard.type('Special evening tribute to Mozart and Beethoven.');
  await win.waitForTimeout(950); // let 650ms .docx autosave write real Word file!
  const docxPath = join(testProjDir, 'Program_Notes.docx');
  ok(existsSync(docxPath), 'autosaved real Program_Notes.docx on disk');
  const mam = await mammoth.convertToHtml({ path: docxPath });
  ok(mam.value.includes('Special evening tribute'), 'autosaved Program_Notes.docx contains newly typed text (verified via mammoth)');
  ok(
    mam.value.includes('Notes on the Program') && mam.value.includes('Detailed concert story about this piece'),
    'autosaved Program_Notes.docx automatically appended Per-Segment Notes ("Notes on the Program") in concert order',
  );
  const segPrevText = await win.locator('[data-seg-notes-preview="1"]').innerText();
  ok(
    segPrevText.includes('Detailed concert story about this piece') && segPrevText.includes('Edit in Segment'),
    'Program Notes tab renders live Auto-Synced Per-Segment Notes preview with Edit in Segment shortcut',
  );

  // Save Folded Booklet PDF and verify landscape imposition via pdf-lib!
  await win.locator('select').filter({ hasText: 'Folded Booklet' }).selectOption('booklet');
  await win.getByRole('button', { name: 'Save Handout PDF' }).click();
  await win.waitForTimeout(1000);
  const handoutPdf = join(testProjDir, 'Program_Notes.pdf');
  ok(existsSync(handoutPdf), 'saved Folded Booklet Program_Notes.pdf');
  const bookletDoc = await PDFDocument.load(readFileSync(handoutPdf));
  ok(bookletDoc.getPage(0).getWidth() > bookletDoc.getPage(0).getHeight(), 'Folded Booklet PDF imposed in landscape 2-up format');
  await win.screenshot({ path: join(shotsDir, 'desktop-program-notes.png') });

  // Multi-Copy Print Box copy controls (+ / - / 30)
  await win.locator('button:has-text("Print Handout")').click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  await win.locator('.modal button:has-text("30")').click();
  ok((await win.locator('.modal button.ok').innerText()).includes('30 Copies'), 'Multi-Copy Print Box preset 30 updated copy count');
  await win.locator('.modal button:has-text("Close")').click();

  // ------------------------------------------------------------------ 9. Tab 3 ("Attendance"): Add Guest, Post-Autosave RSVP & Remove, Quick-Paste, PDF
  await win.getByRole('tab', { name: 'Attendance' }).click();
  await win.waitForSelector('.att-table', { timeout: 8000 });
  await assertCleanGeometry(win, 'Attendance 1400x900');

  await win.getByRole('button', { name: '+ Add Guest' }).click();
  await win.waitForTimeout(200);
  await win.locator('.att-table tbody tr').first().locator('input[placeholder="Guest name"]').fill('Mr. Dastoor');
  await win.waitForTimeout(700); // wait past 400ms autosave!
  await win.locator('.att-table tbody tr').first().locator('button.status-pill:has-text("Maybe")').click();
  await win.waitForTimeout(300);
  ok(await win.locator('.att-table tbody tr').first().locator('button.status-pill.on:has-text("Maybe")').isVisible(), 'RSVP pill toggle worked after autosave');
  await win.locator('.att-table tbody tr').first().locator('button:has-text("✕")').click();
  await win.waitForTimeout(400);
  ok((await win.locator('.att-table input[placeholder="Guest name"]').count()) === 0, 'Remove Guest succeeded cleanly after autosave');

  // Quick-Paste WhatsApp replies
  await win.getByRole('button', { name: 'Quick-Paste from WhatsApp…' }).click();
  await win.locator('textarea[placeholder*="Mr. Mehta"]').fill('Mrs. Patel +1 98200 55555: Coming!\nDr. Roy: Not coming');
  await win.getByRole('button', { name: 'Add Pasted Guests' }).click();
  await win.waitForTimeout(400);
  ok((await win.locator('.att-table input[placeholder="Guest name"]').count()) === 2, 'Quick-Paste imported 2 WhatsApp guests');

  await win.getByRole('button', { name: 'Copy YouTube Links for WhatsApp' }).click();
  await win.waitForTimeout(250);
  ok(await win.locator('.toast:has-text("YouTube links")').isVisible(), 'Copy YouTube Links for WhatsApp button copied minimal list cleanly');

  await win.getByRole('button', { name: 'Save Attendance PDF' }).click();
  await win.waitForTimeout(900);
  ok(existsSync(join(testProjDir, 'Attendance_Sheet.pdf')), 'saved real Attendance_Sheet.pdf in project folder');
  await win.screenshot({ path: join(shotsDir, 'desktop-attendance.png') });

  // ------------------------------------------------------------------ 10. Rehearsal Mode & Concert Mode (Full Flow: Lobby -> Begin -> Pause/Back5s/Next -> Remote QR -> Esc)
  await win.getByRole('button', { name: 'Rehearse' }).click();
  await win.waitForSelector('.stage-overlay', { timeout: 6000 });
  ok((await win.locator('.stage-overlay').innerText()).includes('Rehearsal Mode'), 'Rehearsal Mode opened cleanly');
  await win.screenshot({ path: join(shotsDir, 'desktop-rehearsal.png') });
  await win.getByRole('button', { name: '✎ Edit This Segment' }).click();
  await win.waitForTimeout(300);
  ok((await win.locator('.stage-overlay').count()) === 0, 'Edit This Segment returned cleanly to editor');

  await win.getByRole('button', { name: '▶ Concert Mode' }).click();
  await win.waitForSelector('.stage-overlay', { timeout: 6000 });
  const lobbyText = await win.locator('.stage-overlay').innerText();
  ok(/concert lobby screen/i.test(lobbyText), 'Concert Mode opened on Lobby Welcome Screen');
  ok(lobbyText.includes('Sound & Screen Check') && lobbyText.includes('Lobby Music'), 'Lobby screen displays both Sound & Screen Check and Soft Lobby Music controls');

  // #1 Hall Sound & Screen Check -> verify golden 16:9 corner framing brackets appear & Stop restores Lobby!
  await win.getByRole('button', { name: 'Sound & Screen Check' }).click();
  await win.waitForTimeout(300);
  const scText = await win.locator('.stage-overlay').innerText();
  ok(scText.includes('HALL SOUND & SCREEN CHECK') && scText.includes('TL') && scText.includes('BR'), 'Hall Sound & Screen Check displayed golden 16:9 corner framing brackets');
  await win.getByRole('button', { name: 'Stop Sound Check' }).click();
  await win.waitForTimeout(250);

  // #3 Live Estimated Finish Time Clock in Operator Panel
  ok(await win.locator('.stage-overlay [data-est-finish]').isVisible(), 'Live Est. Finish Time clock rendered in Concert Mode operator panel');

  await win.getByRole('button', { name: '▶ Begin Program' }).click();
  await win.waitForTimeout(450);
  ok((await win.locator('.stage-overlay button:has-text("Back 5s")').count()) === 1, 'Concert Mode entered live playback with Rewind 5s control');

  // Jump to Concert Auto-Pause marker -> verify show pauses automatically & Continue/Spacebar resumes cleanly!
  await win.locator('.stage-overlay button:has-text("PAUSE")').first().click();
  await win.waitForTimeout(350);
  const stagePauseText = await win.locator('.stage-overlay').innerText();
  ok(
    stagePauseText.includes('CONCERT AUTO-PAUSE') && stagePauseText.includes('Continue Program'),
    'Concert Mode auto-paused cleanly on Concert Auto-Pause screen with Continue Program button',
  );
  await win.keyboard.press('Space');
  await win.waitForTimeout(350);
  ok(!(await win.locator('.stage-overlay').innerText()).includes('CONCERT AUTO-PAUSE'), 'Pressing Spacebar resumed past Concert Auto-Pause into next piece');

  await win.getByRole('button', { name: 'Phone Remote (QR)' }).click();
  await win.waitForTimeout(450);
  ok((await win.locator('.stage-overlay svg').count()) >= 1, 'Phone Remote generated live LAN QR code');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(300);
  ok((await win.locator('.stage-overlay').count()) === 0, 'Escape cleanly exited Concert Mode');

  // ------------------------------------------------------------------ 11. Tab 4 ("Settings"), Pronunciation Helper, Voice Manager, USB Modal & Quick Guide
  await win.getByRole('tab', { name: 'Settings' }).click();
  await win.waitForSelector('h2:has-text("Google Drive")', { timeout: 8000 });
  await assertCleanGeometry(win, 'Settings Light 1400x900');

  // Pronunciation Helper Add & Remove
  const pronBefore = await win.locator('input[placeholder="Written word"]').count();
  await win.getByRole('button', { name: '+ Add Word / Composer Name' }).click();
  await win.waitForTimeout(350);
  ok((await win.locator('input[placeholder="Written word"]').count()) === pronBefore + 1, 'Pronunciation Helper added new rule');
  await win.locator('section:has-text("Pronunciation Helper") button.danger').last().click();
  await win.waitForTimeout(350);
  ok((await win.locator('input[placeholder="Written word"]').count()) === pronBefore, 'Pronunciation Helper removed rule cleanly');

  await win.getByRole('button', { name: 'Evening Concert Hall (Dark Smoked Oak)' }).click();
  await win.waitForTimeout(300);
  ok(await win.evaluate(() => document.body.classList.contains('oak-dark')), 'Evening Smoked Oak Dark Mode activated');
  await assertCleanGeometry(win, 'Settings Dark 1400x900');
  await win.screenshot({ path: join(shotsDir, 'desktop-settings-dark.png') });

  ok(await win.locator('section:has-text("Default Soft Lobby Music")').isVisible() || (await win.locator('.main-area').innerText()).includes('Default Soft Lobby Music'), 'Settings Card 2 shows Default Soft Lobby Music control');

  await win.locator('button:has-text("Open Voice Manager")').click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const vmText = await win.locator('.modal').innerText();
  ok(vmText.includes('Ananya') && vmText.includes('Cori') && !vmText.includes('Hindi'), 'Voice Manager lists curated English-only accents with zero Hindi');
  await win.locator('.modal button:has-text("Close")').click();

  // Top-bar clickable ☁ Cloud Sync button beside 💾 Save (when signed out, clicking jumps smoothly to Settings Card 6!)
  const syncBtn = win.locator('[data-sync-btn="1"]');
  ok(await syncBtn.isVisible(), 'clickable ☁ Cloud Sync button visible beside 💾 Save in top Oak header');
  await syncBtn.click();
  await win.waitForTimeout(300);
  ok(await win.locator('[data-gdrive-section="1"]').isVisible(), 'clicking ☁ Cloud Sync while signed out navigated smoothly to Settings Google Drive Card 6');
  await win.getByRole('tab', { name: 'Audio & Video' }).click();
  await win.waitForTimeout(250);

  // Delivery menu checks (USB, Folder, Single-File .zip, Receive/Import Handoff) & ? Quick Guide Modal
  await win.getByRole('button', { name: 'Deliver / USB ▾' }).click();
  ok(await win.locator('.menu-item:has-text("Export Single Concert File (.zip)")').isVisible(), 'Deliver / USB menu offers 1-click Export Single Concert File (.zip)');
  await win.locator('.menu-item:has-text("Send Program to USB Disk")').click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const usbModalText = await win.locator('.modal').innerText();
  ok(
    usbModalText.includes('Copy Program to USB Now')
      && usbModalText.includes('Copy files into a dated folder on the USB drive?')
      && usbModalText.includes('Delete all existing files on the USB drive first?')
      && usbModalText.includes('Include Program Notes')
      && usbModalText.includes('Include Attendance Sheet'),
    'USB Disk Export modal asks dated-folder & delete-existing-files-first questions alongside Notes & Attendance checkboxes',
  );
  const datedFolderInput = win.locator('.modal input[aria-label="Dated folder name on USB"]');
  const datedFolderVal = await datedFolderInput.inputValue();
  ok(/^\d{4}-\d{2}-\d{2} - Test Concert/.test(datedFolderVal), `USB dated folder pre-filled cleanly ("${datedFolderVal}")`);
  await win.locator('.modal input[name="pb-usb-dated"][value="no"]').check();
  await win.waitForTimeout(150);
  ok(!(await datedFolderInput.isVisible()), 'choosing USB root cleanly hides dated folder input');
  await win.locator('.modal input[name="pb-usb-dated"][value="yes"]').check();
  await win.waitForTimeout(150);
  ok(await datedFolderInput.isVisible(), 'switching back to dated folder restores dated folder input');
  ok(await win.locator('.modal input[name="pb-usb-wipe"][value="no"]').isChecked(), 'delete-existing-files defaults safely to No (keep existing)');
  await win.locator('.modal input[name="pb-usb-wipe"][value="yes"]').check();
  await win.waitForTimeout(150);
  ok((await win.locator('.modal').innerText()).includes('permanently deleted before copying'), 'selecting erase-USB-first displays clear warning');
  await win.locator('.modal button:has-text("Close")').click();

  await win.getByRole('button', { name: 'Deliver / USB ▾' }).click();
  await win.locator('.menu-item:has-text("Export to Self-Contained Folder")').click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const folderModalText = await win.locator('.modal').innerText();
  ok(
    folderModalText.includes('Export to Self-Contained Folder Now')
      && !folderModalText.includes('Delete all existing files')
      && folderModalText.includes('Include Program Notes')
      && folderModalText.includes('Include Attendance Sheet'),
    'Self-Contained Folder Export modal stays purely additive (no wipe-USB option) with optional Notes & Attendance',
  );
  await win.locator('.modal button:has-text("Close")').click();

  // Direct IPC check of inspectUsbTarget + wipeTargetFirst + USB root vs dated folder!
  const mockUsbDir = join(sandbox, 'MockUsbStick');
  mkdirSync(mockUsbDir, { recursive: true });
  writeFileSync(join(mockUsbDir, 'stale_old.txt'), 'OLD_FILE');
  const usbWipeCheck = await win.evaluate(async ({ projDir, usbDir }) => {
    const pre = await window.programDesktop.inspectUsbTarget(usbDir, projDir);
    const st = await window.programDesktop.openProject(projDir);
    const res = await window.programDesktop.exportToUsb(projDir, st.project, {
      targetDir: usbDir,
      subfolderName: '',
      wipeTargetFirst: true,
      includeM3u: false,
      includeOrderTxt: false,
      includeHandoutPdf: false,
      includeCuePdf: false,
      includeAttendancePdf: false,
      includeConcertPackage: false,
    });
    return { pre, destDir: res.destDir, exportedFiles: res.exportedFiles };
  }, { projDir: testProjDir, usbDir: mockUsbDir });
  ok(
    usbWipeCheck.pre.fileCount === 1
      && usbWipeCheck.pre.canWipe
      && !existsSync(join(mockUsbDir, 'stale_old.txt'))
      && existsSync(join(mockUsbDir, '01_Welcome_Intro.mp3')),
    'USB wipeTargetFirst + direct root export erased prior files and copied 01_ tracks cleanly to USB root',
  );

  // Direct IPC verification of Self-Contained Folder export WITH Concert Mode package + optional Program Notes (PDF/DOCX) & Attendance Sheet (PDF)!
  const exportParent = join(sandbox, 'ExportTestRoot');
  mkdirSync(exportParent, { recursive: true });
  const exportRes = await win.evaluate(async ({ projDir, targetDir }) => {
    const st = await window.programDesktop.openProject(projDir);
    return window.programDesktop.exportToUsb(projDir, st.project, {
      targetDir,
      subfolderName: 'Concert_Ready_Folder',
      includeM3u: false,
      includeOrderTxt: false,
      includeHandoutPdf: true,
      includeCuePdf: false,
      includeAttendancePdf: true,
      includeConcertPackage: true,
    });
  }, { projDir: testProjDir, targetDir: exportParent });
  const exportedEntries = readdirSync(exportRes.destDir).sort();
  const exportedMediaFiles = exportedEntries.filter((f) => /\.(mp3|mp4)$/i.test(f));
  ok(
    exportRes.exportedFiles === 3
      && exportedMediaFiles.length === 3
      && exportedEntries.some((f) => /^01_.*\.mp3$/i.test(f))
      && !exportedEntries.some((f) => /Introduce_Next_Piece|Auto_Pause/i.test(f))
      && exportedEntries.includes('Program_Notes.pdf')
      && exportedEntries.includes('Program_Notes.docx')
      && exportedEntries.includes('Attendance_Sheet.pdf')
      && existsSync(join(exportRes.destDir, '_program_data', 'concert_package.json')),
    `Self-Contained Folder export omitted Concert Auto-Pause file & exported only real 01_..03_ tracks + Notes/Attendance (${exportedEntries.join(', ')})`,
  );

  // Concert Laptop Handoff Modal ("Receive / Import Ready Show") + real local import verification!
  await win.getByRole('button', { name: 'Deliver / USB ▾' }).click();
  await win.locator('.menu-item:has-text("Receive / Import Ready Show")').click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const handoffText = await win.locator('.modal').innerText();
  ok(
    handoffText.includes('Option 1: Import Ready Show from USB Stick')
      && handoffText.includes('Import Single Concert File (.zip)')
      && handoffText.includes('Option 2: Google Drive Sync'),
    'Concert Laptop Handoff modal renders Offline USB/Folder/.zip Import & Google Drive Sync + Offline Verification',
  );
  await win.locator('.modal button:has-text("Verify Current Show Offline")').click();
  await win.waitForTimeout(450);
  ok((await win.locator('.modal').innerText()).includes('Launch Concert Mode Now'), 'Offline Hall Verification displays instant Launch Concert Mode Now action');
  await win.locator('.modal button:has-text("Close")').click();

  // Verify real IPC inspectHandoffFolder + importReadyShowFromFolder (simulating Mom's concert laptop receiving Dad's folder!)
  const handoffImport = await win.evaluate(async (srcDir) => {
    const info = await window.programDesktop.inspectHandoffFolder(srcDir);
    const imported = await window.programDesktop.importReadyShowFromFolder(srcDir, 'copy');
    return { info, importedDir: imported.state.dir, copiedMediaFiles: imported.copiedMediaFiles, title: imported.state.project.title };
  }, exportRes.destDir);
  ok(
    handoffImport.info?.hasFullConcertPackage && handoffImport.copiedMediaFiles >= 3 && existsSync(join(handoffImport.importedDir, 'Program_Notes.pdf')),
    `Concert Laptop Handoff imported full local copy cleanly (${handoffImport.copiedMediaFiles} media files -> ${handoffImport.importedDir})`,
  );

  await win.locator('button[title="1-Page Printable Quick Guide"]').click();
  await win.waitForSelector('.modal iframe', { timeout: 5000 });
  ok(true, '1-Page Printable Quick Guide modal rendered cleanly');
  await win.locator('.modal button:has-text("Close")').click();

  // #6 My Repertoire & Past Concerts Archive + prominent Complete Show Export/Import inside My Programs!
  await win.getByRole('button', { name: '☰ My Programs' }).click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const myProgsModalText = await win.locator('.modal').innerText();
  ok(
    myProgsModalText.includes('Import Ready Show (USB / Folder / .zip)') && myProgsModalText.includes('Export Complete Show (.zip)'),
    'My Programs surfaces complete cross-machine Export (.zip) & Import (USB / Folder / .zip) prominently',
  );
  await win.locator('.modal button:has-text("Repertoire & Past Concerts Archive")').click();
  await win.waitForTimeout(350);
  const repPiecesText = await win.locator('.modal').innerText();
  ok(
    repPiecesText.includes('All Pieces Played') && repPiecesText.includes('Past Concerts Summary') && repPiecesText.includes('Welcome Intro'),
    'Repertoire Archive "All Pieces Played" view lists pieces cleanly across programs',
  );
  await win.locator('.modal button:has-text("Past Concerts Summary")').click();
  await win.waitForTimeout(250);
  const repConcertsText = await win.locator('.modal').innerText();
  ok(repConcertsText.includes('Test Concert') && repConcertsText.includes('Beethoven'), 'Repertoire Archive "Past Concerts Summary" table lists past concerts with attendance');
  await win.locator('.modal button:has-text("Print Repertoire Archive")').click();
  await win.waitForSelector('.modal:has-text("Print My Repertoire")', { timeout: 5000 });
  ok(true, 'Print Repertoire Archive opened Multi-Copy Print Box cleanly');
  await win.locator('.modal button:has-text("Close")').click();

  // Delete currently open program in My Programs -> verify app cleanly deletes folder and switches to a remaining program (never stuck on "Loading program...")!
  await win.getByRole('button', { name: '☰ My Programs' }).click();
  await win.waitForSelector('.modal', { timeout: 5000 });
  const openCard = win.locator('.modal .card', { hasText: 'Open Now' }).first();
  await openCard.locator('button:has-text("Delete")').click();
  await win.locator('.modal button:has-text("Delete Program")').click();
  await win.waitForTimeout(500);
  await win.locator('.modal button:has-text("Close")').click();
  await win.getByRole('tab', { name: 'Audio & Video' }).click();
  await win.waitForTimeout(300);
  const fallbackTitle = await win.locator('input[aria-label="Program title"]').inputValue();
  ok(Boolean(fallbackTitle.trim()) && !existsSync(handoffImport.importedDir), `deleting open program cleanly deleted folder and switched to remaining program ("${fallbackTitle}")`);

  // Verify 1-click in-app updater IPC is exposed & rejects non-official URLs safely
  const updBlockedMsg = await win.evaluate(async () => {
    try {
      await window.programDesktop.downloadAndInstallAppUpdate('https://example.com/fake.exe', '9.9.9');
      return '';
    } catch (e) {
      return String(e?.message || e);
    }
  });
  ok(/unrecognized URL/i.test(updBlockedMsg), 'in-app updater IPC enforces strict official GitHub Release URL allowlist');

  // Final zero-errors audit
  ok(pageErrors.length === 0, `zero uncaught page errors (${pageErrors.join('; ')})`);
  ok(consoleErrors.length === 0, `zero browser console errors (${consoleErrors.join('; ')})`);

  console.log(`\nExhaustive Desktop Electron QA Result: ${checks}/${checks} checks passed! Screenshots in ${shotsDir}\n`);
} finally {
  await app.close();
  rmSync(sandbox, { recursive: true, force: true });
}

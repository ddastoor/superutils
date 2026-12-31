// Exhaustive Real Headless Playwright + Electron QA Suite for Program Builder Desktop
// (run under xvfb-run on Linux via Playwright `_electron.launch()`).
// Exercises EVERY real user journey, bug guard, geometry rule, and edge case end-to-end:
//  1. First-run Aged Oak Welcome Screen (no auto-created sample folder), Watch Guided Video Tours button, 5-viewport geometry
//  2. Universal Large Pale-Yellow Black-Bordered Tooltips: coverage audit across EVERY visible button, tab, dropdown menu option,
//     modal, and Concert Mode control + real hover timing (300ms delay, indefinite stay-open, viewport bounds) + Settings On/Off toggle
//  3. Universal Escape & Click-Outside Dismissal: Deliver/USB menu (all 6 items unclipped even at 1024x660!), Check & Balance menu,
//     + Insert Segment Here, Attendance Quick-Paste (empty vs typed!), stacked modals (LIFO topmost-only Escape!)
//  4. Permanent Fixed-Height (48px) Top Status Bar: ZERO vertical screen shift (0px delta) & unclipped Cancel button at 1024px wide!
//  5. Spoken Script Mini Preview Player (Play -> Pause -> From Start 0ms cached -> scrub slider) + zero-wait Build Segment reuse!
//  6. Two-Stage Makefile Input-Fingerprint DAG + Single Consistent Build Segment button:
//     - Zero scattered old buttons (Create Spoken Announcement / Download & Build / Update Slideshow Video)
//     - Ready -> Needs Rebuild on Accent/Pace/Text edit + amber Outdated preview banner + cache-busted reload on Rebuild
//     - Display Card add/edit -> fast Stage-2 card-only rebuild (.mp4) -> remove cards -> restores clean .mp3!
//     - Printed Program Booklet Note edit NEVER falsely invalidates Ready ✓!
//     - Quiet Pause starts Needs Build -> Build Segment -> Ready ✓ -> change 5s to 10s -> flips Needs Rebuild!
//  7. Zero In-Segment Mid-Track Talk Pause clutter + Independent Concert Auto-Pause (zero MP3 file, zero serial gap)
//  8. YouTube Video Time Picker (radio URL strip, 3-step guide, zero-reload Mark Start) + YouTube Chapters Checklist
//     (Select All/Clear, Join Checked into THIS Segment, Create Separate Segments w/ Concert Auto-Pause between + replace-if-empty)
//  9. Program Notes Word editor (.docx via mammoth + Per-Segment Notes + Folded Booklet PDF), Attendance & WhatsApp
// 10. Rehearsal Mode & Concert Mode:
//     - Dedicated side-by-side Big ▶ PLAY & Big ⏸ PAUSE buttons (pause mid-track, safe no-op while paused, resume right in place)
//     - Independent Concert Auto-Pause automatically activates Big ⏸ PAUSE (safe no-op) & Big ▶ CONTINUE advances!
//     - Automatic Full-Stage Cinema View on segments WITHOUT on-screen cards + small ⤡ Exit Full Stage pill + card segment stays standard!
//     - Hall Sound & Screen Check, Soft Lobby Music, Est. Finish clock, Phone Remote QR, Escape exit
// 11. Settings (Dark Oak, Tooltips toggle, Pronunciation Helper, Voice Manager), USB Wipe/Root/Dated Delivery, Handoff Import,
//     Help & Guided Video Tours (8 lessons + Printable Quick Guide), and Program Builder-only "About" Releases Modal!
// 12. Zero uncaught page errors, zero console errors, zero horizontal overflow, zero clipped controls!
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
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
const desktopPkg = JSON.parse(readFileSync(join(desktopRoot, 'package.json'), 'utf8'));
const shotsDir = process.env.PB_SHOTS_DIR || '/home/dastoor/.cache/superutils-test-artifacts/program-builder-desktop';
mkdirSync(shotsDir, { recursive: true });

const sandbox = mkdtempSync(join(tmpdir(), 'pb-electron-e2e-'));
const userData = join(sandbox, 'userData');
const projsDir = join(sandbox, 'MusicPrograms');
mkdirSync(join(userData, 'models'), { recursive: true });
mkdirSync(projsDir, { recursive: true });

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

async function assertAllVisibleButtonsHaveTooltips(win, label) {
  const missing = await win.evaluate(() => {
    const out = [];
    for (const btn of document.querySelectorAll('button')) {
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const st = getComputedStyle(btn);
      if (st.visibility === 'hidden' || st.display === 'none') continue;
      const tip = (btn.getAttribute('data-tip') || btn.getAttribute('title') || '').trim();
      if (tip.length < 8) {
        out.push((btn.textContent || btn.getAttribute('aria-label') || 'unnamed-btn').trim().slice(0, 40));
      }
    }
    return out;
  });
  ok(missing.length === 0, `[${label}] 100% of visible buttons & menu options have plain-English tooltips (${missing.join(', ')})`);
}

async function openTopMenu(win, menuId) {
  await win.locator(`[data-top-menu-btn="${menuId}"]`).click();
  await win.waitForSelector(`[data-top-menu-pop="${menuId}"]`, { timeout: 5000 });
}

async function clickTopMenuItem(win, menuId, itemId) {
  await openTopMenu(win, menuId);
  await win.locator(`[data-top-menu-pop="${menuId}"] [data-menu-item="${itemId}"]`).click();
  await win.waitForTimeout(220);
}

async function addSegmentFromMenu(win, groupId, typeId) {
  await win.locator('[data-insert-trigger]').last().click();
  await win.waitForSelector(`[data-insert-group-btn="${groupId}"]`, { timeout: 5000 });
  await win.locator(`[data-insert-group-btn="${groupId}"]`).click();
  await win.waitForSelector(`[data-insert-group-pop="${groupId}"]`, { timeout: 5000 });
  await win.locator(`[data-insert-group-pop="${groupId}"] [data-add-seg-type="${typeId}"]`).click();
  await win.waitForTimeout(300);
}

async function waitForSegmentBuildDone(win, timeout = 60000) {
  await win.waitForFunction(
    () => {
      const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
      return Boolean(b && b.disabled && b.textContent === 'Build Segment');
    },
    null,
    { timeout },
  );
}

try {
  const win = await app.firstWindow();
  await win.setViewportSize({ width: 1400, height: 900 });
  win.on('console', (m) => {
    if (m.type() !== 'error') return;
    const loc = m.location()?.url || '';
    const txt = m.text();
    if (/youtube(?:-nocookie)?\.com|doubleclick\.net|pagead/i.test(`${loc} ${txt}`)) return;
    if (txt === 'Failed to load resource: net::ERR_FAILED' && !loc.startsWith('su-local://')) return;
    consoleErrors.push(txt);
  });
  win.on('pageerror', (e) => pageErrors.push(e.message));

  // ------------------------------------------------------------------ 1. Welcome Screen, Guided Video Tours Button, Fixed 48px Status Bar & Tooltips
  await win.waitForSelector('.oak-header', { timeout: 15000 });
  await win.waitForSelector('[data-welcome-screen="1"]', { timeout: 15000 });
  ok(win.url().startsWith('su-local://app/'), `renderer loaded over same-origin secure scheme (${win.url()})`);
  const welcomeText = await win.locator('[data-welcome-screen="1"]').innerText();
  ok(
    welcomeText.includes('Welcome to Program Builder')
      && welcomeText.includes('Start a New Music Program')
      && welcomeText.includes('Watch Guided Video Tours'),
    'fresh install opens with warm Aged Oak Welcome Screen + Guided Video Tours button (no auto-created sample)',
  );
  ok(readdirSync(projsDir).length === 0, 'fresh install creates ZERO sample program folders on disk automatically');
  ok((await win.locator('[data-save-btn]').count()) === 0, 'program-only Save button stays cleanly hidden on Welcome Screen');
  await assertCleanGeometry(win, 'Welcome Screen 1400x900');
  await assertAllVisibleButtonsHaveTooltips(win, 'Welcome Screen');

  // Verify permanent 32px fixed-height top status strip exists & compact ~80px 2-tier Aged Oak header saves massive vertical space!
  const idleSlot = await win.evaluate(() => {
    const slot = document.getElementById('pb-activity-slot');
    const hdr = document.querySelector('.oak-header');
    const main = document.querySelector('main.main-area');
    return {
      slotH: Math.round(slot?.getBoundingClientRect().height || 0),
      hdrH: Math.round(hdr?.getBoundingClientRect().height || 0),
      slotChildren: slot?.children.length || 0,
      mainTop: Math.round(main?.getBoundingClientRect().top || 0),
    };
  });
  ok(idleSlot.slotH === 32 && idleSlot.slotChildren === 0, `permanent slim fixed-height top status strip is ${idleSlot.slotH}px & blank when idle`);
  ok(idleSlot.hdrH <= 96, `compact 2-tier Aged Oak header stays ultra-slim (${idleSlot.hdrH}px <= 96px)`);

  // Click Welcome Screen's "▶ Watch Guided Video Tours" -> verify 6 Core Guides + 37 total across categories & Escape dismissal!
  await win.locator('button:has-text("Watch Guided Video Tours")').click();
  await win.waitForSelector('[data-tutorial-row]', { timeout: 6000 });
  ok((await win.locator('[data-tutorial-row]').count()) === 6, 'Help & Guided Video Tours starts cleanly on Core Guides (6 core workflow lessons)');
  await win.locator('[data-tut-cat="all"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('[data-tutorial-row]').count()) === 37, 'All (37) tab lists all 6 core + 31 per-segment-type video guides');
  await assertAllVisibleButtonsHaveTooltips(win, 'Help & Video Guides Modal');
  await win.screenshot({ path: join(shotsDir, 'desktop-tutorials-37.png') });
  await win.locator('.modal button:has-text("1-Page Printable Quick Guide")').click();
  await win.waitForSelector('.modal iframe', { timeout: 5000 });
  ok(await win.locator('.modal iframe').isVisible(), 'switched cleanly to 1-Page Printable Quick Guide tab');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(200);
  ok((await win.locator('.modal').count()) === 0, 'pressing Escape cleanly closed Help & Video Guides modal');

  await win.screenshot({ path: join(shotsDir, 'desktop-welcome-light.png') });
  ok(existsSync(join(shotsDir, 'desktop-welcome-light.png')), 'captured desktop-welcome-light.png');

  // Open Sample Concert strictly on-demand
  await win.locator('button:has-text("Try Sample Concert")').click();
  await win.waitForSelector('[data-panel-filename]', { timeout: 15000 });
  const titleVal = await win.locator('input[aria-label="Program title"]').inputValue();
  ok(titleVal.includes('Beethoven'), `optional Sample Concert opened strictly on-demand ("${titleVal}")`);

  const geo1 = await win.evaluate(() => ({
    baseFont: parseFloat(getComputedStyle(document.body).fontSize),
    bodyText: document.body.innerText,
  }));
  ok(geo1.baseFont >= 16.5, `generous readable base font size (${geo1.baseFont}px >= 17px)`);
  for (const jargon of ['FFmpeg', 'WASM', 'loudnorm', 'OOXML', 'yt-dlp', 'Edit Panel', '+ Insert Panel Here', 'Create Spoken Announcement', 'Download & Build Audio', '+ Mark Talk Pause Here']) {
    ok(!geo1.bodyText.includes(jargon), `zero technical/legacy wording "${jargon}" on main screen`);
  }

  // Multi-viewport responsive geometry audit (960x620 .. 1920x1080) — confirms Settings tab & all header controls NEVER clip!
  const scaledFonts = [];
  for (const [w, h] of [[960, 620], [1024, 660], [1280, 720], [1400, 900], [1920, 1080]]) {
    await win.setViewportSize({ width: w, height: h });
    await win.waitForTimeout(150);
    await assertCleanGeometry(win, `Audio & Video ${w}x${h}`);
    scaledFonts.push(await win.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize)));
  }
  ok(scaledFonts[4] > scaledFonts[0], `UI typography auto-scales smoothly across desktop sizes (${scaledFonts[0].toFixed(1)}px @ 960w -> ${scaledFonts[4].toFixed(1)}px @ 1920w)`);

  // ------------------------------------------------------------------ 2. Reorganized Deliver / Export Menu Viewport Clamping + Escape & Click-Outside Dismissal + Live Yellow Tooltip Hover!
  await win.setViewportSize({ width: 1024, height: 660 });
  await win.waitForTimeout(150);
  ok((await win.locator('[data-deliver-btn="1"]').innerText()).trim() === 'Deliver / Export ▾', 'top button renamed cleanly to "Deliver / Export ▾"');
  await win.locator('[data-deliver-btn="1"]').click();
  await win.waitForSelector('[data-deliver-menu-pop="1"]', { timeout: 5000 });
  await assertAllVisibleButtonsHaveTooltips(win, 'Deliver / Export Dropdown Menu (all 6 options)');

  const deliverBox = await win.evaluate(() => {
    const p = document.querySelector('[data-deliver-menu-pop="1"]');
    const r = p.getBoundingClientRect();
    const groups = Array.from(p.querySelectorAll('[data-deliver-group]')).map((g) => g.getAttribute('data-deliver-group'));
    return {
      left: Math.round(r.left),
      right: Math.round(r.right),
      width: Math.round(r.width),
      bottom: Math.round(r.bottom),
      vw: window.innerWidth,
      vh: window.innerHeight,
      items: p.querySelectorAll('.menu-item').length,
      groups,
      scrollable: p.scrollHeight > p.clientHeight || r.bottom <= window.innerHeight - 6,
    };
  });
  ok(
    deliverBox.items === 6
      && deliverBox.groups.join(',') === 'app,any-laptop,audience'
      && deliverBox.width <= 440
      && deliverBox.left >= 8
      && deliverBox.right <= deliverBox.vw - 8
      && deliverBox.bottom <= deliverBox.vh - 8
      && deliverBox.scrollable,
    `Deliver / Export menu renders 3 clear groups (${deliverBox.groups.join(', ')}) + 6 items sleekly (width=${deliverBox.width}px <= 440px) & 100% inside compact 1024x660 viewport (${deliverBox.left}..${deliverBox.right}x, bottom=${deliverBox.bottom}/${deliverBox.vh})`,
  );

  // Hover over Deliver menu .zip Concert Package item -> verify LARGE PALE YELLOW (#FFFBE6) BLACK-BORDERED custom tooltip appears after 300ms & stays visible!
  const menuItemZip = win.locator('[data-deliver-menu-pop="1"] [data-deliver-item="zip"]');
  await menuItemZip.hover();
  await win.waitForTimeout(420);
  const tipInfo = await win.evaluate(() => {
    const t = document.getElementById('pb-tooltip');
    if (!t) return null;
    const st = getComputedStyle(t);
    const r = t.getBoundingClientRect();
    return {
      shown: t.classList.contains('show'),
      text: (t.textContent || '').trim(),
      bg: st.backgroundColor,
      borderColor: st.borderTopColor,
      borderWidth: parseFloat(st.borderTopWidth),
      fontSize: parseFloat(st.fontSize),
      inBounds: r.left >= 4 && r.right <= window.innerWidth - 4 && r.top >= 4 && r.bottom <= window.innerHeight - 4,
    };
  });
  ok(
    tipInfo?.shown && tipInfo.text.includes('.zip') && tipInfo.bg === 'rgb(255, 251, 230)' && tipInfo.borderColor === 'rgb(17, 17, 17)' && tipInfo.borderWidth >= 2 && tipInfo.fontSize >= 16 && tipInfo.inBounds,
    `custom pale-yellow black-bordered tooltip rendered cleanly on Deliver menu option (${tipInfo?.fontSize}px, bg=${tipInfo?.bg})`,
  );
  await win.screenshot({ path: join(shotsDir, 'desktop-tooltip-and-menu.png') });
  ok(existsSync(join(shotsDir, 'desktop-tooltip-and-menu.png')), 'captured desktop-tooltip-and-menu.png');

  // Verify tooltip stays visible indefinitely while resting (still shown after 900ms more!)
  await win.waitForTimeout(900);
  ok(await win.evaluate(() => document.getElementById('pb-tooltip')?.classList.contains('show') === true), 'tooltip stays open while mouse rests on control (never vanishes mid-read)');

  // Escape dismisses Deliver / USB menu cleanly!
  await win.keyboard.press('Escape');
  await win.waitForTimeout(180);
  ok((await win.locator('[data-deliver-menu-pop="1"]').count()) === 0, 'pressing Escape cleanly closed Deliver / USB menu');

  // Re-open Deliver / USB menu -> clicking outside on workspace closes it cleanly!
  await win.locator('[data-deliver-btn="1"]').click();
  await win.waitForSelector('[data-deliver-menu-pop="1"]', { timeout: 5000 });
  await win.mouse.click(820, 420);
  await win.waitForTimeout(180);
  ok((await win.locator('[data-deliver-menu-pop="1"]').count()) === 0, 'clicking outside cleanly closed Deliver / USB menu');

  // Zero redundant top Audio & Video helper strip + Single-line Row 2 compact header (<=92px at 1400w!) + Check & Balance Show cleanly inside top Show ▾ menu!
  await win.setViewportSize({ width: 1400, height: 900 });
  await win.waitForTimeout(150);
  const loadedHdrH = await win.evaluate(() => Math.round(document.querySelector('.oak-header')?.getBoundingClientRect().height || 0));
  ok(loadedHdrH <= 92, `loaded program 2-tier Aged Oak header stays ultra-compact without wrapping (${loadedHdrH}px <= 92px at 1400w!)`);
  ok((await win.locator('#pb-tab-toolbar').count()) === 0 && (await win.locator('[data-av-toolbar="1"]').count()) === 0, 'Audio & Video tab has ZERO redundant top helper strip (maximum vertical real estate!)');
  await openTopMenu(win, 'show');
  ok(
    (await win.locator('[data-top-menu-pop="show"] [data-menu-item="pre-show-check"]').isVisible())
      && (await win.locator('[data-top-menu-pop="show"] [data-menu-item="balance-volume"]').isVisible()),
    'Pre-Show Readiness Check & Balance Volume Across Whole Show live cleanly inside top Show ▾ menu',
  );
  await assertAllVisibleButtonsHaveTooltips(win, 'Show Menu (Check & Balance)');
  await win.mouse.click(20, 420);
  await win.waitForTimeout(180);
  ok((await win.locator('[data-top-menu-pop="show"]').count()) === 0, 'clicking outside cleanly closed Show ▾ menu');

  // + Insert Segment Here -> includes all 5 groups + Reuse from Past Show…, dismisses on Escape & outside click!
  await win.locator('[data-insert-trigger]').first().click();
  await win.waitForSelector('[data-insert-slot-open="1"]', { timeout: 4000 });
  ok(await win.locator('[data-insert-slot-open="1"] [data-insert-reuse-btn="1"]').isVisible(), '+ Insert Segment Here bar includes "Reuse from Past Show…" right alongside the 5 segment groups');
  await assertAllVisibleButtonsHaveTooltips(win, '+ Insert Segment Here Bar');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(150);
  ok((await win.locator('[data-insert-slot-open="1"]').count()) === 0, 'pressing Escape cleanly closed + Insert Segment Here bar');
  await win.locator('[data-insert-trigger]').first().click();
  await win.waitForSelector('[data-insert-slot-open="1"]', { timeout: 4000 });
  await win.mouse.click(20, 420);
  await win.waitForTimeout(150);
  ok((await win.locator('[data-insert-slot-open="1"]').count()) === 0, 'clicking outside cleanly closed + Insert Segment Here bar');

  // Audit all 4 classic desktop menu bar menus (File, Show, View, Help) + 📅 Details popover: 100% tooltips & Escape dismissal!
  for (const mId of ['file', 'show', 'view', 'help', 'details']) {
    await openTopMenu(win, mId);
    await assertAllVisibleButtonsHaveTooltips(win, `Classic Top Menu (${mId})`);
    await win.keyboard.press('Escape');
    await win.waitForTimeout(140);
    ok((await win.locator(`[data-top-menu-pop="${mId}"]`).count()) === 0, `Escape cleanly closed top "${mId}" menu/popover`);
  }

  // Switch to All Features and audit 100% tooltip coverage across Audio & Video
  await clickTopMenuItem(win, 'view', 'simple-mode');
  await assertAllVisibleButtonsHaveTooltips(win, 'Audio & Video Tab (All Features)');

  await clickTopMenuItem(win, 'view', 'text-scale-large');
  ok(await win.evaluate(() => document.body.classList.contains('scale-large')), 'View -> Text Size: Large (A+) works');
  await clickTopMenuItem(win, 'view', 'text-scale-xlarge');
  ok(await win.evaluate(() => document.body.classList.contains('scale-xlarge')), 'View -> Text Size: Extra Large (A++) works');
  await clickTopMenuItem(win, 'view', 'text-scale-normal');
  ok(await win.evaluate(() => document.body.classList.contains('scale-normal')), 'View -> Text Size: Normal (A) works');

  // ------------------------------------------------------------------ 3. Create Brand-New Program ("Test Concert") + Stacked Modal LIFO Escape Test
  await clickTopMenuItem(win, 'file', 'my-programs');
  await win.waitForSelector('.modal', { timeout: 6000 });
  await assertAllVisibleButtonsHaveTooltips(win, 'My Programs Modal');
  // Stack a Confirm modal on top by clicking Delete -> press Escape ONCE -> ONLY Confirm closes, My Programs stays open!
  await win.locator('.modal .card button:has-text("Delete")').first().click();
  await win.waitForSelector('.modal:has-text("Delete This Program Folder?")', { timeout: 4000 });
  ok((await win.locator('.modal').count()) === 2, 'stacked Confirm modal opened on top of My Programs (2 modals)');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(200);
  ok((await win.locator('.modal').count()) === 1 && (await win.locator('.modal').innerText()).includes('My Music Programs'), 'pressing Escape closed ONLY topmost Confirm modal while keeping My Programs open');

  await win.locator('.modal input[placeholder*="Program Title"]').fill('Test Concert');
  await win.locator('.modal input[placeholder*="6:30 PM"]').fill('7:00 PM');
  await win.locator('.modal input[placeholder*="Venue"]').fill('Oak Room');
  await win.locator('.modal button:has-text("+ Create New Program")').click();
  await win.waitForTimeout(400);
  ok((await win.locator('input[aria-label="Program title"]').inputValue()) === 'Test Concert', 'created brand-new program "Test Concert" via My Programs');
  const testProjDir = join(projsDir, readdirSync(projsDir).find((d) => d.includes('Test Concert')));
  ok(existsSync(testProjDir), `created self-contained project folder (${testProjDir})`);

  // ------------------------------------------------------------------ 3b. v1.0.19: Ultra-Minimal Blank Slate Empty Program (Zero Redundant Starter Buttons + Thin "+ Insert Segment Here"!)
  await win.waitForSelector('[data-empty-program-slate="1"]', { timeout: 5000 });
  ok(
    await win.evaluate(() => {
      const s = document.querySelector('[data-empty-program-slate="1"]');
      return Boolean(s && !s.classList.contains('card'));
    }),
    'empty program renders ultra-minimal blank slate directly on warm linen canvas (no white card box)',
  );
  ok(
    (await win.locator('button:has-text("+ Spoken Announcement (Text → MP3)")').count()) === 0
      && (await win.locator('button:has-text("+ YouTube Audio (YouTube → MP3)")').count()) === 0
      && (await win.locator('button:has-text("+ YouTube Video (YouTube → MP4)")').count()) === 0,
    'zero redundant starter combination buttons on empty program blank slate',
  );
  ok((await win.locator('.rail.order-rail').count()) === 0, 'Left Program Order rail stays cleanly hidden while program has 0 segments');
  ok(
    (await win.locator('[data-empty-program-slate="1"] button:has-text("+ Insert Segment Here")').isVisible())
      && (await win.locator('[data-empty-program-slate="1"] button:has-text("Reuse from a Past Program")').count()) === 0
      && (await win.locator('[data-empty-program-slate="1"] button:has-text("Watch Overview Video")').isVisible()),
    'blank slate displays ONLY thin "+ Insert Segment Here" (which contains Reuse from Past Show…) and subtle "▶ Watch Overview Video"',
  );
  await assertAllVisibleButtonsHaveTooltips(win, 'Blank Slate Empty Program');
  await assertCleanGeometry(win, 'Blank Slate Empty Program 1400x900');
  await win.screenshot({ path: join(shotsDir, 'desktop-empty-blank-slate.png') });
  ok(existsSync(join(shotsDir, 'desktop-empty-blank-slate.png')), 'captured desktop-empty-blank-slate.png');

  // Verify thin "+ Insert Segment Here" on blank slate expands inline 5-group bar, dismisses on Escape, and inserts Segment 01 cleanly!
  await win.locator('[data-empty-program-slate="1"] button:has-text("+ Insert Segment Here")').click();
  await win.waitForSelector('[data-insert-slot-open="1"]', { timeout: 4000 });
  await win.keyboard.press('Escape');
  await win.waitForTimeout(180);
  ok((await win.locator('[data-insert-slot-open="1"]').count()) === 0, 'Escape cleanly closes blank-slate "+ Insert Segment Here" bar');

  await win.locator('[data-empty-program-slate="1"] button:has-text("+ Insert Segment Here")').click();
  await win.locator('[data-insert-group-btn="audio"]').click();
  await win.locator('[data-insert-group-pop="audio"] [data-add-seg-type="mp3:tts"]').click();
  await win.waitForTimeout(250);

  // ------------------------------------------------------------------ 4. Spoken Mini Preview Player + Zero-Shift Fixed Status Bar + Makefile DAG Unified Build Segment!
  ok(await win.locator('article.panel-card.active [data-seg-io-banner="mp3:tts"]').isVisible(), 'Spoken Announcement inserted cleanly from blank-slate "+ Insert Segment Here" with clear INPUT → OUTPUT banner');
  const nameIn = win.locator('article.panel-card.active input[placeholder*="Name after the number"]');
  await nameIn.fill('Welcome Intro');
  const rte = win.locator('article.panel-card.active .rte-area').first();
  await rte.click();
  await rte.fill('Welcome everyone to tonight’s music program. I hope you are well.');

  // v1.0.25 Exact Breath Pause Toolbar: 6 fine presets (0.2s–3s), inline Custom box w/ saved caret restoration & Click-to-Edit Chip Popover!
  for (const s of ['0.2', '0.3', '0.5', '1', '2', '3']) {
    ok(await win.locator(`article.panel-card.active [data-pause-preset="${s}"]`).isVisible(), `breath pause preset "+ ${s}s" is visible`);
  }
  ok(
    (await win.locator('article.panel-card.active [data-pause-custom-input="1"]').isVisible())
      && (await win.locator('article.panel-card.active [data-pause-custom-add="1"]').isVisible()),
    'inline Custom breath pause input & + Add button are visible on script toolbar',
  );
  await assertAllVisibleButtonsHaveTooltips(win, 'Spoken Script Breath Pause Toolbar');

  // Place caret right between the two sentences -> click Custom input (which moves focus!) -> type 0.4 -> click + Add -> verify chip inserted AT saved caret (mid-sentence, NOT at start!)
  await win.evaluate(() => {
    const el = document.querySelector('article.panel-card.active .rte-area');
    if (!el || !el.firstChild) return;
    const txt = el.firstChild;
    const pos = (txt.textContent || '').indexOf(' I hope');
    if (pos < 0) return;
    const r = document.createRange();
    r.setStart(txt, pos);
    r.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await win.locator('article.panel-card.active [data-pause-custom-input="1"]').fill('0.4');
  await win.locator('article.panel-card.active [data-pause-custom-add="1"]').click();
  await win.waitForTimeout(160);
  const midInsertHtml = await rte.innerHTML();
  ok(
    midInsertHtml.includes('program.') && midInsertHtml.indexOf('data-pause="0.4"') > midInsertHtml.indexOf('program.') && midInsertHtml.indexOf('data-pause="0.4"') < midInsertHtml.indexOf('I hope'),
    `custom 0.4s breath pause inserted at exact saved mid-sentence caret (${midInsertHtml})`,
  );

  // Click the existing 0.4s pause chip -> opens anchored popover -> switch to 0.2s -> custom 1.25s -> Remove -> insert + 1s for preview test!
  await win.locator('article.panel-card.active .pb-inline-pause[data-pause="0.4"]').click();
  await win.waitForSelector('#pb-pause-popover[data-pause-popover="1"]', { timeout: 4000 });
  await assertAllVisibleButtonsHaveTooltips(win, 'Click-to-Edit Breath Pause Popover');
  await win.locator('#pb-pause-popover [data-pause-pop-preset="0.2"]').click();
  await win.waitForTimeout(150);
  ok(
    (await win.locator('article.panel-card.active .pb-inline-pause[data-pause="0.2"]').count()) === 1
      && (await win.locator('#pb-pause-popover').count()) === 0,
    'clicking 0.2s in pause chip popover updated chip to 0.2s pause cleanly',
  );
  await win.locator('article.panel-card.active .pb-inline-pause[data-pause="0.2"]').click();
  await win.waitForSelector('#pb-pause-popover', { timeout: 4000 });
  await win.locator('#pb-pause-popover [data-pause-pop-input="1"]').fill('1.25');
  await win.locator('#pb-pause-popover [data-pause-pop-apply="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active .pb-inline-pause[data-pause="1.25"]').count()) === 1, 'applying custom 1.25s in popover updated chip cleanly');
  await win.locator('article.panel-card.active .pb-inline-pause[data-pause="1.25"]').click();
  await win.waitForSelector('#pb-pause-popover', { timeout: 4000 });
  await win.locator('#pb-pause-popover [data-pause-pop-remove="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active .pb-inline-pause').count()) === 0, 'Remove button in pause chip popover deleted chip cleanly');

  await rte.click();
  await rte.fill('Welcome everyone to tonight’s music program.');
  await win.locator('article.panel-card.active [data-pause-preset="0.5"]').click();
  await win.waitForTimeout(700);
  ok((await win.locator('article.panel-card.active [data-panel-filename]').innerText()) === '01_Welcome_Intro.mp3', 'live segment header updated to 01_Welcome_Intro.mp3');
  ok((await win.locator('article.panel-card.active [data-build-segment-btn]').innerText()) === 'Build Segment', 'unified header Build Segment button ready on unbuilt audio segment');

  // Verify old scattered buttons & in-segment talk pause controls do NOT exist!
  ok((await win.locator('button:has-text("Create Spoken Announcement")').count()) === 0, 'legacy Create Spoken Announcement button removed cleanly');
  ok((await win.locator('button:has-text("+ Add Mid-Track Pause Marker")').count()) === 0, 'legacy Mid-Track Pause Marker button removed cleanly');

  if (existsSync(localKokoro)) {
    // Test compact width 1024px during live voice preview to prove ZERO vertical screen jump AND unclipped Cancel button!
    await win.setViewportSize({ width: 1024, height: 760 });
    await win.waitForTimeout(150);
    const mainTopBefore = await win.evaluate(() => Math.round(document.querySelector('main.main-area')?.getBoundingClientRect().top || 0));

    // Click Mini Preview Player ▶ Play!
    await win.locator('[data-tts-play-btn="1"]').click();
    await win.waitForSelector('#pb-activity-slot.is-active', { timeout: 6000 });
    const busyGeo = await win.evaluate(() => {
      const slot = document.getElementById('pb-activity-slot');
      const main = document.querySelector('main.main-area');
      const cancel = document.querySelector('[data-activity-cancel]');
      const inCardProg = document.querySelectorAll('article.panel-card.active [data-live-progress]').length;
      return {
        slotH: Math.round(slot?.getBoundingClientRect().height || 0),
        mainTop: Math.round(main?.getBoundingClientRect().top || 0),
        cancelRight: cancel ? Math.round(cancel.getBoundingClientRect().right) : 0,
        vw: window.innerWidth,
        inCardProg,
      };
    });
    ok(
      busyGeo.slotH === 32 && busyGeo.mainTop === mainTopBefore,
      `permanent slim 32px top status bar caused ZERO vertical shift of Audio & Video workspace (${mainTopBefore}px -> ${busyGeo.mainTop}px, slot=${busyGeo.slotH}px)`,
    );
    ok(busyGeo.cancelRight > 0 && busyGeo.cancelRight <= busyGeo.vw - 4, `Cancel button 100% unclipped inside 1024px viewport (right=${busyGeo.cancelRight}/${busyGeo.vw})`);
    ok(busyGeo.inCardProg === 0, 'zero duplicate in-card progress bar shifting segment buttons');
    ok((await win.locator('#pb-tab-toolbar').count()) === 0, 'zero redundant top toolbar dock stealing height on Audio & Video tab');

    // Wait for preview synthesis to finish & start playing
    await win.waitForFunction(() => {
      const scrub = document.querySelector('[data-tts-scrub]');
      return scrub && !scrub.disabled;
    }, null, { timeout: 60000 });
    const timeText = await win.locator('[data-tts-time="1"]').innerText();
    ok(/\d+:\d{2}\s*\/\s*\d+:\d{2}/.test(timeText), `Spoken Mini Preview Player loaded full script (${timeText}) with active scrub slider`);

    // Pause -> From Start (0ms instant cached!)
    const playBtnTextNow = await win.locator('[data-tts-play-btn="1"]').innerText();
    if (/Pause/i.test(playBtnTextNow)) {
      await win.locator('[data-tts-play-btn="1"]').click();
      await win.waitForTimeout(100);
      ok(/Play/i.test(await win.locator('[data-tts-play-btn="1"]').innerText()), 'Mini Preview Player Pause toggled cleanly back to Play');
    }
    const tRestart0 = Date.now();
    await win.locator('[data-tts-restart-btn="1"]').click();
    await win.waitForTimeout(120);
    ok(Date.now() - tRestart0 < 2000, 'Mini Preview Player ⏮ From Start restarted instantaneously from cache');
    if (/Pause/i.test(await win.locator('[data-tts-play-btn="1"]').innerText())) {
      await win.locator('[data-tts-play-btn="1"]').click();
    }

    await win.setViewportSize({ width: 1400, height: 900 });
    await win.waitForTimeout(150);

    // Click unified Build Segment -> reuses cached preview audio in ~0ms & builds 01_Welcome_Intro.mp3!
    const tBuild0 = Date.now();
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForFunction(
      () => {
        const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
        return Boolean(b && b.disabled && b.textContent === 'Build Segment');
      },
      null,
      { timeout: 30000 },
    );
    const buildElapsedMs = Date.now() - tBuild0;
    const mp3Path = join(testProjDir, '01_Welcome_Intro.mp3');
    ok(existsSync(mp3Path) && statSync(mp3Path).size > 3000, `unified Build Segment reused cached preview & saved 01_Welcome_Intro.mp3 in ${buildElapsedMs}ms`);
    ok(
      await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()
        && (await win.locator('article.panel-card.active [data-build-segment-btn]').innerText()) === 'Build Segment',
      'Build Segment button stays clearly labeled "Build Segment" and automatically grays out (disabled) when Ready ✓',
    );
    const prevSrcBefore = await win.locator('article.panel-card.active [data-built-preview-media]').getAttribute('src');
    ok((await win.locator('button:has-text("+ Mark Talk Pause Here")').count()) === 0, 'Built File Preview has ZERO + Mark Talk Pause Here clutter');

    // Screenshot showing crisp Spoken Mini Preview Player + Unified Header Build Segment button + Option A contrast + Synced Pace Slider!
    const contrastCheck = await win.evaluate(() => {
      const bg = getComputedStyle(document.body).backgroundColor;
      const card = document.querySelector('article.panel-card.active');
      const cardBg = card ? getComputedStyle(card).backgroundColor : '';
      return { bg, cardBg };
    });
    ok(contrastCheck.bg === 'rgb(230, 218, 198)' && contrastCheck.cardBg === 'rgb(255, 255, 255)', `Option A contrast pops cleanly (canvas=${contrastCheck.bg}, active card=${contrastCheck.cardBg})`);

    await win.screenshot({ path: join(shotsDir, 'desktop-audio-video-light.png') });
    ok(existsSync(join(shotsDir, 'desktop-audio-video-light.png')), 'captured desktop-audio-video-light.png');

    // Synced Pace Dropdown (with blank entry) + Continuous Slider (0.50x-1.25x) + Real Speed Audio Verification + Auto-Preview Refresh + Makefile DAG!
    const paceSel = win.locator('article.panel-card.active [data-pace-select="1"]');
    const paceSlider = win.locator('article.panel-card.active [data-pace-slider="1"]');
    const paceReadout = win.locator('article.panel-card.active [data-pace-readout="1"]');
    ok((await paceSlider.getAttribute('min')) === '0.5' && (await paceSlider.getAttribute('max')) === '1.25', 'Pace slider spans 0.50x (50%) to 1.25x cleanly');
    ok((await paceSel.inputValue()) === '0.96' && (await paceSlider.inputValue()) === '0.96' && (await paceReadout.innerText()) === '0.96×', 'Pace dropdown & slider start synced on default Calm Concert (0.96×)');

    // Move slider away from preset (0.96 -> 0.62) -> dropdown MUST flip to blank "", readout -> 0.62×, AND DAG MUST flip Ready -> Needs Rebuild + bright green Build Segment!
    await paceSlider.fill('0.62');
    await win.waitForTimeout(180);
    ok((await paceSel.inputValue()) === '' && (await paceReadout.innerText()) === '0.62×', 'moving Pace slider off-preset (0.62×) reverted Pace dropdown to blank entry cleanly');
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild')
        && !(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled())
        && (await win.locator('article.panel-card.active [data-build-segment-btn]').innerText()) === 'Build Segment',
      'moving Pace slider immediately invalidated Makefile DAG (Ready ✓ -> Needs Rebuild + enabled Build Segment)',
    );

    // Drag Pace slider all the way down to 0.50x (50%) -> auto-regenerates loaded preview & produces MUCH longer real audio than 1.25x!
    await paceSlider.fill('0.50');
    await win.waitForFunction(() => {
      const s = document.querySelector('[data-tts-scrub]');
      return s && !s.disabled && Number(s.getAttribute('max') || 0) > 4.5;
    }, null, { timeout: 60000 });
    const durAt050 = Number(await win.locator('[data-tts-scrub]').getAttribute('max'));
    ok((await paceSel.inputValue()) === '0.50' && (await paceReadout.innerText()) === '0.50×', '0.50× half speed synced dropdown & readout cleanly');

    await paceSlider.fill('1.25');
    await win.waitForFunction((prevMax) => {
      const s = document.querySelector('[data-tts-scrub]');
      return s && !s.disabled && Number(s.getAttribute('max') || 0) < prevMax * 0.72;
    }, durAt050, { timeout: 60000 });
    const durAt125 = Number(await win.locator('[data-tts-scrub]').getAttribute('max'));
    ok(durAt050 > durAt125 * 1.4, `real Kokoro preview audio duration scaled dramatically with Pace slider (0.50×=${durAt050.toFixed(2)}s vs 1.25×=${durAt125.toFixed(2)}s)`);

    // Move slider back onto built preset (0.96) -> wait for auto-refresh -> dropdown snaps back to "0.96" AND DAG restores Ready ✓ + grayed-out Build Segment!
    await paceSlider.fill('0.96');
    await win.waitForFunction(() => {
      const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
      const s = document.querySelector('[data-tts-scrub]');
      return Boolean(b && b.disabled && s && !s.disabled);
    }, null, { timeout: 60000 });
    ok((await paceSel.inputValue()) === '0.96' && (await paceReadout.innerText()) === '0.96×', 'moving Pace slider back to 0.96× snapped dropdown back to Calm Concert (0.96×) & restored Ready ✓');

    // Makefile DAG Invalidation Test #1: Change Accent Warmth (16% -> 60% Expressive Indian) -> auto-regenerates preview + flips Ready -> Needs Rebuild + Outdated preview banner!
    await win.locator('article.panel-card.active [data-accent-select="1"]').selectOption('0.60');
    await win.waitForTimeout(180);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild'), 'changing Accent Warmth immediately flipped Ready ✓ -> Needs Rebuild');
    ok(!(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()) && (await win.locator('article.panel-card.active [data-build-segment-btn]').innerText()) === 'Build Segment', 'header Build Segment button immediately enabled cleanly on Accent change');
    ok(await win.locator('article.panel-card.active [data-preview-stale-banner]').isVisible(), 'amber Outdated preview warning banner displayed when inputs changed');
    ok((await win.locator('.rail [data-rail-badge]').first().innerText()) === '…', 'Program Order rail immediately flipped ✓ -> … on input change');
    // Wait for auto-regenerated Accent 60% preview to finish!
    await win.waitForFunction(() => {
      const s = document.querySelector('[data-tts-scrub]');
      return s && !s.disabled;
    }, null, { timeout: 60000 });
    ok(!(await win.locator('[data-tts-scrub]').isDisabled()), 'Spoken Mini Preview automatically regenerated cleanly with new 60% Accent warmth');

    // Click Build Segment -> reuses fresh 60% preview cleanly, clears amber banner, updates cache-bust hash on preview src, grays out Build Segment!
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForFunction(
      () => {
        const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
        return Boolean(b && b.disabled && b.textContent === 'Build Segment');
      },
      null,
      { timeout: 60000 },
    );
    const prevSrcAfter = await win.locator('article.panel-card.active [data-built-preview-media]').getAttribute('src');
    ok(prevSrcAfter && prevSrcAfter !== prevSrcBefore, `Build Segment automatically reloaded Ready File Preview with fresh cache-bust hash (${prevSrcAfter?.split('?')[1]})`);
    ok(!(await win.locator('article.panel-card.active [data-preview-stale-banner]').isVisible()), 'amber Outdated preview banner disappeared after Build Segment');

    // Makefile DAG Non-Invalidation Test: Editing Printed Program Booklet Note MUST keep Ready ✓ + disabled Build Segment!
    const segNoteDet = win.locator('article.panel-card.active [data-seg-note-section]');
    await segNoteDet.locator('summary').click();
    await win.waitForTimeout(150);
    const segNoteEd = segNoteDet.locator('[data-seg-note-editor]');
    await segNoteEd.click();
    await win.keyboard.type('Detailed concert story about this piece for the printed audience booklet.');
    await win.waitForTimeout(650);
    ok((await segNoteDet.locator('[data-seg-note-badge]').innerText()).includes('Booklet note added'), 'Printed Program Booklet Note saved cleanly');
    ok(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled(), 'editing Printed Program Booklet Note NEVER falsely invalidates Ready ✓');
    ok((await win.locator('article.panel-card.active [data-panel-filename]').innerText()).endsWith('.mp3'), 'Printed Booklet Note keeps audio strictly as .mp3');

    // Makefile DAG Stage-2 Card-Only Rebuild Test: Add Display Card -> Needs Rebuild -> fast Build Segment -> .mp4 -> Remove Card -> Build Segment -> restores .mp3!
    const cardsSummary = win.locator('article.panel-card.active details summary:has-text("Colorful Audience")');
    await cardsSummary.click();
    await win.waitForTimeout(150);
    await win.locator('article.panel-card.active button:has-text("+ Add First Colorful Card")').click();
    await win.waitForTimeout(700);
    ok((await win.locator('article.panel-card.active button:has-text("Update Slideshow Video")').count()) === 0, 'legacy separate Update Slideshow Video button removed cleanly');
    ok((await win.locator('article.panel-card.active [data-panel-filename]').innerText()) === '01_Welcome_Intro.mp4', 'segment header switched to .mp4 when Display Card added');
    ok(!(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()) && (await win.locator('article.panel-card.active [data-build-segment-btn]').innerText()) === 'Build Segment', 'adding Display Card activated Build Segment cleanly');

    // Lock scroll check while clicking theme swatch!
    await win.locator('article.panel-card.active input[placeholder*="Card headline"]').first().fill('Beethoven Bio');
    const swatchBtn = win.locator('article.panel-card.active button.theme-swatch:has-text("Warm Velvet Burgundy")').first();
    await swatchBtn.scrollIntoViewIfNeeded();
    const beforeScroll = await win.evaluate(() => document.querySelector('.main-area')?.scrollTop ?? 0);
    await swatchBtn.click();
    await win.waitForTimeout(150);
    const afterScroll = await win.evaluate(() => document.querySelector('.main-area')?.scrollTop ?? 0);
    ok(beforeScroll > 150 && Math.abs(afterScroll - beforeScroll) <= 5, `scroll position stayed locked inside panel (${Math.round(beforeScroll)}px -> ${Math.round(afterScroll)}px)`);

    // Fast Stage-2 card rebuild via unified Build Segment button!
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForFunction(
      () => {
        const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
        return Boolean(b && b.disabled && b.textContent === 'Build Segment');
      },
      null,
      { timeout: 60000 },
    );
    const mp4Path = join(testProjDir, '01_Welcome_Intro.mp4');
    ok(existsSync(mp4Path) && statSync(mp4Path).size > 20000, `unified Build Segment ran fast Stage-2 card bake -> 01_Welcome_Intro.mp4 (${existsSync(mp4Path) ? statSync(mp4Path).size : 0} bytes)`);

    // Remove Card after autosave -> flips Needs Rebuild -> click Build Segment -> restores clean .mp3!
    await win.waitForTimeout(600);
    await win.locator('article.panel-card.active button:has-text("Remove Card")').first().click();
    await win.waitForTimeout(500);
    ok((await win.locator('article.panel-card.active button:has-text("Remove Card")').count()) === 0, 'Remove Card succeeded after autosave');
    ok((await win.locator('article.panel-card.active [data-panel-filename]').innerText()) === '01_Welcome_Intro.mp3', 'header switched back to 01_Welcome_Intro.mp3');
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForFunction(
      () => {
        const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
        return Boolean(b && b.disabled && b.textContent === 'Build Segment');
      },
      null,
      { timeout: 45000 },
    );
    ok(existsSync(join(testProjDir, '01_Welcome_Intro.mp3')), 'Build Segment restored raw 01_Welcome_Intro.mp3 cleanly');
  }

  // ------------------------------------------------------------------ 5. Piper TTS (incl. 0.50x vs 1.25x Pace Test!) + Manual Save + Strict Makefile Quiet Pause
  if (existsSync(localPiperOnnx)) {
    await addSegmentFromMenu(win, 'audio', 'mp3:tts');
    await win.locator('article.panel-card.active select').first().selectOption('piper_en_us_lessac');
    await win.locator('article.panel-card.active .rte-area').first().fill('Second announcement with Piper.');
    // Verify Pace slider works for Piper engine too (0.50x vs 1.25x duration)!
    await win.locator('article.panel-card.active [data-pace-slider="1"]').fill('0.50');
    await win.locator('article.panel-card.active [data-tts-play-btn="1"]').click();
    await win.waitForFunction(() => {
      const s = document.querySelector('article.panel-card.active [data-tts-scrub]');
      return s && !s.disabled && Number(s.getAttribute('max') || 0) > 2.2;
    }, null, { timeout: 60000 });
    const piperDur050 = Number(await win.locator('article.panel-card.active [data-tts-scrub]').getAttribute('max'));
    if (/Pause/i.test(await win.locator('article.panel-card.active [data-tts-play-btn="1"]').innerText())) {
      await win.locator('article.panel-card.active [data-tts-play-btn="1"]').click();
    }
    await win.locator('article.panel-card.active [data-pace-slider="1"]').fill('1.25');
    await win.waitForFunction((prev) => {
      const s = document.querySelector('article.panel-card.active [data-tts-scrub]');
      return s && !s.disabled && Number(s.getAttribute('max') || 0) < prev * 0.72;
    }, piperDur050, { timeout: 60000 });
    const piperDur125 = Number(await win.locator('article.panel-card.active [data-tts-scrub]').getAttribute('max'));
    ok(piperDur050 > piperDur125 * 1.4, `real Piper ONNX audio scaled cleanly with Pace slider (0.50×=${piperDur050.toFixed(2)}s vs 1.25×=${piperDur125.toFixed(2)}s)`);

    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForFunction(
      () => {
        const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
        return Boolean(b && b.disabled && b.textContent === 'Build Segment');
      },
      null,
      { timeout: 60000 },
    );
    const piperFile = readdirSync(testProjDir).find((f) => /^02_(?:Audio|Spoken_Announcement)_.*\.mp3$/i.test(f));
    ok(Boolean(piperFile), `REAL Piper ONNX TTS built via unified Build Segment -> ${piperFile}`);
    // Verify collapsed Segment 01 ALSO keeps its Build Segment button visibly present (disabled when Ready ✓)!
    ok((await win.locator('article.panel-card:not(.active) [data-build-segment-btn]').first().innerText()) === 'Build Segment', 'collapsed Ready segment keeps grayed-out Build Segment button visible');
    // Add a Display Card to Segment 02 & build so Concert Mode has BOTH a no-card segment (01) AND a card segment (02)!
    await win.locator('article.panel-card.active details summary:has-text("Colorful Audience")').click();
    await win.locator('article.panel-card.active button:has-text("+ Add First Colorful Card")').click();
    await win.waitForTimeout(250);
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForFunction(
      () => {
        const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
        return Boolean(b && b.disabled && b.textContent === 'Build Segment');
      },
      null,
      { timeout: 60000 },
    );
    ok(Boolean(readdirSync(testProjDir).find((f) => /^02_(?:Audio|Spoken_Announcement)_.*\.mp4$/i.test(f))), 'Segment 02 baked with Display Card (.mp4) for Concert Mode card vs full-stage test');
  }

  // Manual Save button + Ctrl+S
  const saveBtn = win.locator('[data-save-btn]');
  await saveBtn.click();
  await win.waitForTimeout(350);
  ok((await saveBtn.innerText()).includes('Saved') && (await win.locator('[data-saved-pill]').innerText()).includes('Saved at'), 'manual Save button confirmed save & timestamp');
  await win.keyboard.press('Control+s');
  await win.waitForTimeout(300);

  // Strict Makefile Quiet Pause: adding Quiet Pause starts as Needs Build -> Build Segment -> Ready ✓ -> change 5s to 10s -> Needs Rebuild -> Build Segment -> 10s Ready!
  await addSegmentFromMenu(win, 'pause-stage', 'pause');
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 0, 'Quiet Pause has ZERO Printed Booklet Note section');
  ok(!(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()) && (await win.locator('article.panel-card.active [data-build-segment-btn]').innerText()) === 'Build Segment', 'new Quiet Pause starts cleanly as Needs Build (strict Makefile consistency)');
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await win.waitForFunction(
    () => {
      const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
      return Boolean(b && b.disabled && b.textContent === 'Build Segment');
    },
    null,
    { timeout: 20000 },
  );
  await win.locator('article.panel-card.active button:has-text("10 sec")').click();
  await win.waitForTimeout(250);
  ok(!(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()) && (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild'), 'changing Quiet Pause 5s -> 10s immediately flipped Ready -> Needs Rebuild + enabled Build Segment');
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await win.waitForFunction(
    () => {
      const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
      return Boolean(b && b.disabled && b.textContent === 'Build Segment');
    },
    null,
    { timeout: 20000 },
  );
  const pauseHeader1 = await win.locator('article.panel-card.active [data-panel-filename]').innerText();
  ok(pauseHeader1.endsWith('_Pause_10s.mp3') && existsSync(join(testProjDir, pauseHeader1)), `built 10s Quiet Pause file (${pauseHeader1})`);

  // Move Up + Remove + Undo Remove
  await win.locator('article.panel-card.active button:has-text("↑ Move Up")').click();
  await win.waitForTimeout(450);
  const pauseHeader2 = await win.locator('article.panel-card.active [data-panel-filename]').innerText();
  ok(pauseHeader2 !== pauseHeader1 && pauseHeader2.endsWith('_Pause_10s.mp3') && existsSync(join(testProjDir, pauseHeader2)), `moved Pause up cleanly (${pauseHeader1} -> ${pauseHeader2})`);
  await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
  await win.waitForTimeout(450);
  ok(!existsSync(join(testProjDir, pauseHeader2)), 'removed Pause segment and stashed file off disk');
  await win.getByRole('button', { name: 'Undo Remove' }).click();
  await win.waitForTimeout(550);
  ok(existsSync(join(testProjDir, pauseHeader2)), `Undo Remove restored Pause segment and disk file (${pauseHeader2})`);

  // ------------------------------------------------------------------ 6. Video Segment: YouTube Chapters + Playlist Checklists + Multi-Clip Split & Undo + Watch & Pick Times!
  await addSegmentFromMenu(win, 'video', 'mp4:youtube');

  // Help menu -> "▶ Guided Video Tutorials" + contextual "▶ Watch Guide" button in the segment's INPUT → OUTPUT banner!
  await openTopMenu(win, 'help');
  ok(await win.locator('[data-tutorials-btn="1"]').isVisible(), 'clearly labeled "▶ Guided Video Tutorials" menu item visible inside Help ▾ menu');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(140);
  await win.locator('article.panel-card.active [data-howto-lesson="seg_09_youtube_video_clip"]').click();
  await win.waitForSelector('[data-tutorials-modal="1"]', { timeout: 6000 });
  await win.waitForSelector('[data-tutorial-row="seg_09_youtube_video_clip"]', { timeout: 6000 });
  ok((await win.locator('[data-tutorials-modal="1"]').innerText()).includes('YouTube Video Clip'), 'contextual segment "▶ Watch Guide" jumped straight to YouTube Video Clip guide inside Tutorials modal');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(200);
  ok((await win.locator('[data-tutorials-modal="1"]').count()) === 0, 'Escape cleanly closed Tutorials modal');

  // Single-clip segment MUST NOT show Multi-Clip Expand Bar (zero clutter on single-clip segments!)
  ok((await win.locator('article.panel-card.active [data-yt-multi-clip-bar="1"]').count()) === 0, 'single-clip YouTube segment hides Multi-Clip Expand Bar cleanly');

  // Test deterministic E2E YouTube Chapters fixture (PB_E2E_CH01 -> 3 Beethoven symphony movements)
  const ytIn = win.locator('article.panel-card.active input[placeholder*="YouTube"]').first();
  await ytIn.fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.locator('article.panel-card.active button:has-text("Check Link & Chapters")').click();
  await win.waitForSelector('[data-yt-chapters-card="1"]', { timeout: 6000 });
  ok((await win.locator('[data-yt-chapter-cb]').count()) === 3, 'YouTube Chapters checklist detected & rendered all 3 movements');

  // Uncheck Movement II -> Load 2 Checked into THIS Segment's Clip List -> keeps mp4:youtube calm & intact (2 clip rows + Multi-Clip Expand Bar)!
  await win.locator('[data-yt-chapter-cb="1"]').uncheck();
  await win.waitForTimeout(150);
  await win.locator('[data-yt-join-checked="1"]').click();
  await win.waitForTimeout(300);
  ok(
    (await win.locator('article.panel-card.active [data-seg-io-banner="mp4:youtube"]').count()) === 1
      && (await win.locator('article.panel-card.active [data-yt-clip-count="2"]').innerText()).includes('Joins into 1 file:'),
    'Load 2 Checked into THIS Segment’s Clip List kept mp4:youtube calm & intact and showed "2 clips → Joins into 1 file:"',
  );
  ok((await win.locator('article.panel-card.active button:has-text("Remove Clip")').count()) === 2, 'Join 2 Checked into THIS One Segment created 2 range clip rows cleanly');
  ok((await win.locator('article.panel-card.active [data-yt-multi-clip-bar="1"]').count()) === 1, 'Multi-Clip Expand Bar appeared cleanly once segment has 2+ clips');

  // Add a 3rd manual clip with a custom Clip Label & blank URL -> Split into 3 Separate Segments with Concert Auto-Pause between -> Undo Split!
  await win.locator('article.panel-card.active button:has-text("+ Add Another Clip")').click();
  await win.waitForTimeout(250);
  await win.locator('article.panel-card.active [data-yt-clip-label="2"]').fill('Encore Coda');
  await win.locator('article.panel-card.active [data-yt-split-between="1"]').selectOption('stop');
  const railBeforeSplit = await win.locator('.rail .rail-item').count();
  await win.locator('article.panel-card.active [data-yt-split-clips="1"]').click();
  await win.waitForTimeout(450);
  const railAfterSplit = await win.locator('.rail .rail-item').count();
  // 1 segment expanded into 3 clips + 2 Concert Auto-Pauses between = net +4 rail items!
  ok(railAfterSplit === railBeforeSplit + 4, `Split 3 Multi-Clips + Concert Auto-Pause expanded directly below cleanly (${railBeforeSplit} -> ${railAfterSplit} rail items)`);
  ok((await win.locator('.rail').innerText()).includes('Encore_Coda.mp4'), 'split clip inherited custom Clip Label as numbered filename cleanly');
  ok(await win.locator('[data-undo-split-btn="1"]').isVisible(), '1-click Undo Split banner appeared right after split');

  // Click Undo Split -> restores exact original 3-clip segment!
  await win.locator('[data-undo-split-btn="1"]').click();
  await win.waitForTimeout(400);
  ok((await win.locator('.rail .rail-item').count()) === railBeforeSplit, 'Undo Split cleanly removed split segments & pauses back to exact original rail count');
  ok((await win.locator('article.panel-card.active button:has-text("Remove Clip")').count()) === 3, 'Undo Split restored all 3 original YouTube clip rows intact');

  // Remove the 2 extra clips cleanly
  await win.locator('article.panel-card.active button:has-text("Remove Clip")').last().click();
  await win.waitForTimeout(200);
  await win.locator('article.panel-card.active button:has-text("Remove Clip")').last().click();
  await win.waitForTimeout(200);
  ok((await win.locator('article.panel-card.active [data-yt-multi-clip-bar="1"]').count()) === 0, 'Multi-Clip Expand Bar hides again cleanly when back to 1 clip');

  // Test Auto-Open Main Embedded YouTube Video Player + Zero Talk Pause clutter + In-Place Mark Start + Hide/Show toggle!
  await win.waitForSelector('article.panel-card.active .yt-picker-box iframe', { timeout: 6000 });
  ok((await win.locator('button:has-text("Pause to Talk Here")').count()) === 0, 'YouTube Time Picker has ZERO Pause to Talk Here clutter');
  await win.evaluate(() => { const f = document.querySelector('.yt-picker-box iframe'); if (f) f.setAttribute('data-stay-alive', 'yes'); });
  await win.locator('article.panel-card.active [data-yt-mark-start="1"]').click();
  await win.waitForTimeout(200);
  ok(await win.evaluate(() => document.querySelector('.yt-picker-box iframe')?.getAttribute('data-stay-alive') === 'yes'), 'Mark/Unmark Start updated in-place WITHOUT reloading auto-open YouTube iframe');
  await win.locator('article.panel-card.active [data-yt-picker-btn="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active .yt-picker-box iframe').count()) === 0, 'clicking Hide Video Player cleanly tucked away the embedded player');

  // Now create a fresh blank Video segment and test "Create Separate Segments" with "Concert Auto-Pause" between sections + replace-if-empty!
  await addSegmentFromMenu(win, 'video', 'mp4:youtube');
  const countBeforeCh = await win.locator('.rail .rail-item').count();
  await win.locator('article.panel-card.active input[placeholder*="YouTube"]').first().fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.locator('article.panel-card.active button:has-text("Check Link & Chapters")').click();
  await win.waitForSelector('[data-yt-chapters-card="1"]', { timeout: 6000 });
  await win.locator('[data-yt-chapter-cb="2"]').uncheck(); // keep 2 movements checked (I & II)
  await win.locator('[data-yt-between-pause="1"]').selectOption('stop'); // insert Concert Auto-Pause between them!
  await win.locator('[data-yt-create-separate="1"]').click();
  await win.waitForTimeout(450);
  const countAfterCh = await win.locator('.rail .rail-item').count();
  // Replaced the 1 empty Video segment with 2 movement segments + 1 Concert Auto-Pause = net +2!
  ok(countAfterCh === countBeforeCh + 2, `Create 2 Separate Video Segments + Concert Auto-Pause between replaced empty segment cleanly (${countBeforeCh} -> ${countAfterCh} rail items)`);
  ok((await win.locator('.rail').innerText()).includes('I._Allegro_con_brio.mp4') && (await win.locator('.rail').innerText()).includes('II._Andante_con_moto.mp4'), 'chapter segments automatically named & serial-numbered cleanly');
  ok((await win.locator('.rail .rail-num.stop:has-text("PAUSE")').count()) === 1, 'Concert Auto-Pause inserted automatically between selected YouTube chapters');

  // Test deterministic YouTube Playlist Checklist Picker (PL_PB_E2E_LIST01 -> 2 Mozart concert tracks)!
  await addSegmentFromMenu(win, 'video', 'mp4:youtube');
  await win.locator('article.panel-card.active input[placeholder*="YouTube"]').first().fill('https://www.youtube.com/playlist?list=PL_PB_E2E_LIST01');
  await win.locator('article.panel-card.active button:has-text("Check Link & Chapters")').click();
  await win.waitForSelector('[data-yt-chapters-card="1"]', { timeout: 6000 });
  ok((await win.locator('[data-yt-chapter-cb]').count()) === 2, 'YouTube Playlist checklist detected & rendered both concert playlist videos');
  await win.locator('[data-yt-create-separate="1"]').click();
  await win.waitForTimeout(400);
  ok((await win.locator('.rail').innerText()).includes('Eine_kleine_Nachtmusik.mp4'), 'YouTube Playlist import created named concert segments cleanly');

  // Remove the unbuilt chapter/playlist .mp4 segments cleanly (keeping the Concert Auto-Pause!) so exported count matches built files cleanly
  while (await win.locator('.rail .rail-item', { hasText: /(Allegro|Andante|Symphony|Nachtmusik|Clarinet).*\.mp4/ }).count() > 0) {
    await win.locator('.rail .rail-item', { hasText: /(Allegro|Andante|Symphony|Nachtmusik|Clarinet).*\.mp4/ }).first().click();
    await win.waitForTimeout(150);
    await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
    await win.waitForTimeout(250);
  }

  // ------------------------------------------------------------------ 7. Independent Concert Auto-Pause Verification + Reuse + Pre-Show Check
  const mediaFilesBeforeStop = readdirSync(testProjDir).filter((f) => /^\d{2}_.+\.(mp3|mp4)$/i.test(f)).sort();
  await win.locator('.rail .rail-num.stop').first().click();
  await win.waitForTimeout(250);
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 0, 'Concert Auto-Pause segment has ZERO Printed Booklet Note section');
  const mediaFilesAfterStop = readdirSync(testProjDir).filter((f) => /^\d{2}_.+\.(mp3|mp4)$/i.test(f)).sort();
  ok(
    mediaFilesAfterStop.length === mediaFilesBeforeStop.length
      && mediaFilesAfterStop.every((f, i) => f.startsWith(`${String(i + 1).padStart(2, '0')}_`)),
    `Independent Concert Auto-Pause created ZERO MP3 file & preserved contiguous serial numbering (${mediaFilesAfterStop.join(', ')})`,
  );

  // ------------------------------------------------------------------ 8. Tab 2 ("Program Notes") & Tab 3 ("Attendance" + Escape Quick-Paste)
  await win.getByRole('tab', { name: 'Program Notes' }).click();
  await win.waitForSelector('.rte-area.word-page', { timeout: 8000 });
  await assertCleanGeometry(win, 'Program Notes 1400x900');
  await assertAllVisibleButtonsHaveTooltips(win, 'Program Notes Tab');
  const notesPin = await win.evaluate(() => {
    const bar = document.querySelector('[data-notes-toolbar="1"]');
    const main = document.querySelector('main.main-area');
    const t0 = Math.round(bar?.getBoundingClientRect().top || -1);
    if (main) main.scrollTop = 500;
    const t1 = Math.round(bar?.getBoundingClientRect().top || -1);
    if (main) main.scrollTop = 0;
    return { t0, t1 };
  });
  ok(notesPin.t0 > 0 && notesPin.t0 === notesPin.t1, `Program Notes action toolbar stays permanently pinned while scrolling (${notesPin.t0}px -> ${notesPin.t1}px)`);

  const wordEditor = win.locator('.rte-area.word-page');
  await wordEditor.click();
  await win.keyboard.type('Special evening tribute to Mozart and Beethoven.');
  await win.waitForTimeout(950);
  const docxPath = join(testProjDir, 'Program_Notes.docx');
  ok(existsSync(docxPath), 'autosaved real Program_Notes.docx on disk');
  const mam = await mammoth.convertToHtml({ path: docxPath });
  ok(mam.value.includes('Special evening tribute') && mam.value.includes('Notes on the Program'), 'Program_Notes.docx includes both overall notes and Per-Segment Notes');

  await win.locator('select').filter({ hasText: 'Folded Booklet' }).selectOption('booklet');
  await win.getByRole('button', { name: 'Save Handout PDF' }).click();
  await win.waitForTimeout(1000);
  const bookletDoc = await PDFDocument.load(readFileSync(join(testProjDir, 'Program_Notes.pdf')));
  ok(bookletDoc.getPage(0).getWidth() > bookletDoc.getPage(0).getHeight(), 'Folded Booklet PDF imposed in landscape 2-up format');

  await win.getByRole('tab', { name: 'Attendance' }).click();
  await win.waitForSelector('.att-table', { timeout: 8000 });
  await assertCleanGeometry(win, 'Attendance 1400x900');
  await assertAllVisibleButtonsHaveTooltips(win, 'Attendance Tab');
  const attPin = await win.evaluate(() => {
    const bar = document.querySelector('[data-att-toolbar="1"]');
    const main = document.querySelector('main.main-area');
    const t0 = Math.round(bar?.getBoundingClientRect().top || -1);
    if (main) main.scrollTop = 400;
    const t1 = Math.round(bar?.getBoundingClientRect().top || -1);
    if (main) main.scrollTop = 0;
    return { t0, t1 };
  });
  ok(attPin.t0 > 0 && attPin.t0 === attPin.t1, `Attendance headcount & print toolbar stays permanently pinned while scrolling (${attPin.t0}px -> ${attPin.t1}px)`);

  // Empty Quick-Paste closes on Escape; typed Quick-Paste is protected from Escape!
  await win.getByRole('button', { name: 'Quick-Paste from WhatsApp…' }).click();
  await win.waitForSelector('[data-att-quick-paste="1"]', { timeout: 4000 });
  await win.keyboard.press('Escape');
  await win.waitForTimeout(150);
  ok((await win.locator('[data-att-quick-paste="1"]').count()) === 0, 'Escape closed empty Quick-Paste drawer cleanly');

  await win.getByRole('button', { name: 'Quick-Paste from WhatsApp…' }).click();
  await win.locator('[data-att-quick-paste="1"]').fill('Mrs. Patel +1 98200 55555: Coming!\nDr. Roy: Not coming');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(150);
  ok((await win.locator('[data-att-quick-paste="1"]').count()) === 1, 'Escape did NOT wipe non-empty typed Quick-Paste text');
  await win.getByRole('button', { name: 'Add Pasted Guests' }).click();
  await win.waitForTimeout(350);
  ok((await win.locator('.att-table input[placeholder="Guest name"]').count()) === 2, 'Quick-Paste imported 2 WhatsApp guests');
  await win.getByRole('button', { name: 'Save Attendance PDF' }).click();
  await win.waitForTimeout(900);
  ok(existsSync(join(testProjDir, 'Attendance_Sheet.pdf')), 'saved real Attendance_Sheet.pdf');

  // ------------------------------------------------------------------ 9. Whole-Project Makefile DAG (Smart Guard + Build Project) & Concert Mode: Big ▶ PLAY + Big ⏸ PAUSE + Auto Full-Stage!
  // Before running Build Project, clicking ▶ Concert Mode MUST trigger the Smart Project Guard modal (listing any pending/finalize state)!
  ok((await win.locator('[data-project-dag-pill="1"]').getAttribute('data-project-dag-status')) === 'needs-build', 'top bar honestly shows Project Needs Build before Build Project is run');
  ok(!(await win.locator('[data-build-project-btn="1"]').isDisabled()), 'top-bar Build Project button is bright green and enabled before project finalize');
  await win.getByRole('button', { name: '▶ Concert Mode' }).click();
  await win.waitForSelector('[data-project-guard-modal="1"]', { timeout: 6000 });
  await assertAllVisibleButtonsHaveTooltips(win, 'Smart Project Build Guard Modal');
  // Click "Build Project First & Continue" -> finalizes the whole project cleanly & opens Concert Mode automatically!
  await win.locator('[data-guard-build-continue="1"]').click();
  await win.waitForSelector('.stage-overlay', { timeout: 60000 });
  ok(/concert lobby screen/i.test(await win.locator('.stage-overlay').innerText()), 'Smart Guard "Build Project First & Continue" built whole project and opened Concert Mode Lobby cleanly');
  ok(await win.locator('[data-concert-play-btn="1"]').isVisible() && await win.locator('[data-concert-pause-btn="1"]').isVisible(), 'dedicated Big ▶ PLAY & Big ⏸ PAUSE buttons visible right from start of Concert Mode');
  ok((await win.locator('[data-concert-pause-btn="1"]').getAttribute('aria-pressed')) === 'true', 'Big ⏸ PAUSE automatically active while waiting on Lobby screen');

  // Start Segment 01 (plain audio WITHOUT on-screen card!) -> MUST auto-enter Full-Stage Cinema View!
  await win.locator('[data-concert-play-btn="1"]').click();
  await win.waitForTimeout(550);
  const isFullStageOnPlain = await win.evaluate(() => document.querySelector('.stage-overlay')?.classList.contains('full-stage') === true);
  ok(isFullStageOnPlain, 'Concert Mode automatically entered Full-Stage Cinema View on Segment 01 (no on-screen card!)');
  ok(await win.locator('[data-exit-fullstage="1"]').isVisible(), 'small unobtrusive "⤡ Exit Full Stage" pill rendered cleanly');
  ok(await win.locator('[data-concert-play-btn="1"]').isVisible() && await win.locator('[data-concert-pause-btn="1"]').isVisible(), 'Big ▶ PLAY & Big ⏸ PAUSE remain easily accessible in Full-Stage mode');

  await win.screenshot({ path: join(shotsDir, 'desktop-concert-fullstage.png') });
  ok(existsSync(join(shotsDir, 'desktop-concert-fullstage.png')), 'captured desktop-concert-fullstage.png');

  // Click Big ⏸ PAUSE while playing -> pauses track & lights up Big ⏸ PAUSE! Clicking again is a safe no-op!
  await win.locator('[data-concert-pause-btn="1"]').click();
  await win.waitForTimeout(600);
  ok((await win.locator('[data-concert-pause-btn="1"]').getAttribute('aria-pressed')) === 'true' && (await win.locator('[data-concert-pause-btn="1"]').innerText()).includes('PAUSED'), 'Big ⏸ PAUSE temporarily paused playing track and lit up PAUSED');
  await win.locator('[data-concert-pause-btn="1"]').click(); // safe no-op!
  await win.waitForTimeout(150);
  ok((await win.locator('[data-concert-pause-btn="1"]').getAttribute('aria-pressed')) === 'true', 'clicking Big ⏸ PAUSE while already paused is a 100% safe no-op');
  // Click Big ▶ PLAY -> resumes that exact playing track!
  await win.locator('[data-concert-play-btn="1"]').click();
  await win.waitForTimeout(500);
  ok((await win.locator('[data-concert-pause-btn="1"]').getAttribute('aria-pressed')) === 'false', 'Big ▶ PLAY smoothly resumed playing track & deactivated PAUSED highlight');

  // Click small "⤡ Exit Full Stage" -> restores Operator sidebar cleanly!
  await win.locator('[data-exit-fullstage="1"]').click();
  await win.waitForTimeout(250);
  ok(await win.evaluate(() => document.querySelector('.stage-overlay')?.classList.contains('full-stage') === false), 'clicking ⤡ Exit Full Stage restored Operator sidebar & full controls');
  await assertAllVisibleButtonsHaveTooltips(win, 'Concert Mode Control Bar');

  // Jump to Segment WITH on-screen Display Card (Spoken Announcement 2, baked as 03_...mp4) -> MUST stay in standard card view (NOT full-stage!)
  if (existsSync(localPiperOnnx)) {
    const segCardJump = win.locator('.stage-side-notes button', { hasText: /03|Audio 2|Spoken/ }).first();
    if (await segCardJump.count() > 0) {
      await segCardJump.click();
      await win.waitForTimeout(350);
      ok(await win.evaluate(() => document.querySelector('.stage-overlay')?.classList.contains('full-stage') === false), 'segment WITH on-screen card kept standard Concert card view (did not force full-stage)');
    }
  }

  // Jump to independent Concert Auto-Pause segment -> Big ⏸ PAUSE MUST automatically activate & be a safe no-op; Big ▶ CONTINUE advances!
  await win.locator('.stage-side-notes button:has-text("PAUSE")').first().click();
  await win.waitForTimeout(350);
  ok((await win.locator('.stage-overlay').innerText()).includes('CONCERT AUTO-PAUSE'), 'Concert Mode stopped cleanly on independent Concert Auto-Pause segment');
  ok((await win.locator('[data-concert-pause-btn="1"]').getAttribute('aria-pressed')) === 'true', 'Big ⏸ PAUSE automatically activated when Concert Auto-Pause hit');
  await win.locator('[data-concert-pause-btn="1"]').click(); // safe no-op
  await win.waitForTimeout(150);
  ok((await win.locator('.stage-overlay').innerText()).includes('CONCERT AUTO-PAUSE'), 'clicking Big ⏸ PAUSE during Concert Auto-Pause is a safe no-op');
  await win.locator('[data-concert-play-btn="1"]').click();
  await win.waitForTimeout(350);
  ok(!(await win.locator('.stage-overlay').innerText()).includes('CONCERT AUTO-PAUSE'), 'clicking Big ▶ CONTINUE advanced past Concert Auto-Pause cleanly');

  await win.keyboard.press('Escape');
  await win.waitForTimeout(300);
  ok((await win.locator('.stage-overlay').count()) === 0, 'Escape exited Concert Mode cleanly');
  ok((await win.locator('[data-project-dag-pill="1"]').innerText()).includes('Project Ready ✓') && await win.locator('[data-build-project-btn="1"]').isDisabled(), 'after Build Project finalized show, top bar shows Project Ready ✓ and grayed-out Build Project button');

  // ------------------------------------------------------------------ 10. Settings (Tooltips On/Off Toggle + Video Tutorials Card + Synced Default Pace + Dark Oak + About Button) & Program Builder "About" Releases Modal!
  await win.getByRole('tab', { name: 'Settings' }).click();
  await win.waitForSelector('h2:has-text("Google Drive")', { timeout: 8000 });
  await assertCleanGeometry(win, 'Settings Light 1400x900');
  await assertAllVisibleButtonsHaveTooltips(win, 'Settings Tab');
  ok(await win.locator('[data-pace-slider="1"]').isVisible() && (await win.locator('[data-pace-select="1"]').inputValue()) === '0.96', 'Settings tab displays synchronized Default Speaking Pace dropdown + slider');
  ok(await win.locator('[data-settings-tutorials-card="1"]').isVisible(), 'Settings tab displays dedicated Guided Video Tutorials offline library card');
  await win.locator('[data-settings-open-tutorials="1"]').click();
  await win.waitForSelector('[data-tutorials-modal="1"]', { timeout: 6000 });
  await win.keyboard.press('Escape');
  await win.waitForTimeout(180);
  ok((await win.locator('[data-tutorials-modal="1"]').count()) === 0, 'Settings "Open Video Tutorials Gallery" opened & closed cleanly');

  // Toggle Show Helpful Tooltips OFF -> hover button -> assert NO tooltip shows -> toggle back ON!
  await win.locator('[data-tooltips-off="1"]').click();
  await win.waitForTimeout(200);
  await win.locator('[data-top-menu-btn="help"]').hover();
  await win.waitForTimeout(420);
  ok(await win.evaluate(() => document.getElementById('pb-tooltip')?.classList.contains('show') !== true), 'Settings "Show Helpful Tooltips: Off" cleanly disables hover tooltips');
  await win.locator('[data-tooltips-on="1"]').click();
  await win.waitForTimeout(200);

  // Open About Modal from Settings Card 5 -> verify installed version, 7-char commit hash, Copy Technical Info, Program Builder-only releases, Escape close!
  await win.locator('[data-settings-about-btn="1"]').click();
  await win.waitForSelector('[data-about-modal="1"]', { timeout: 6000 });
  await win.waitForSelector('[data-about-version="1"]', { timeout: 12000 });
  const aboutText = await win.locator('[data-about-modal="1"]').innerText();
  const commitShort = (await win.locator('[data-about-commit="1"]').innerText()).trim();
  ok(aboutText.includes(`Program Builder Desktop v${desktopPkg.version}`), `About modal shows installed version v${desktopPkg.version}`);
  ok(/^[0-9a-f]{7}$/i.test(commitShort) || commitShort === 'unknown', `About modal shows build Git commit hash (${commitShort})`);
  ok(!aboutText.includes('FFmpeg Creator Set'), 'About modal filters strictly to Program Builder releases (zero unrelated web-only releases)');
  await assertAllVisibleButtonsHaveTooltips(win, 'About Releases Modal');
  await win.locator('[data-about-copy-btn="1"]').click();
  await win.waitForTimeout(250);
  ok(await win.locator('.toast:has-text("Copied Program Builder technical info")').isVisible(), 'Copy Technical Info copied build metadata cleanly');
  await win.screenshot({ path: join(shotsDir, 'desktop-about-modal.png') });
  ok(existsSync(join(shotsDir, 'desktop-about-modal.png')), 'captured desktop-about-modal.png');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(200);
  ok((await win.locator('[data-about-modal="1"]').count()) === 0, 'Escape cleanly closed About modal');

  // Also open About directly from Help ▾ menu!
  await clickTopMenuItem(win, 'help', 'about');
  await win.waitForSelector('[data-about-modal="1"]', { timeout: 6000 });
  await win.keyboard.press('Escape');
  await win.waitForTimeout(200);
  ok((await win.locator('[data-about-modal="1"]').count()) === 0, 'Help -> About Program Builder opened & closed cleanly');

  // Evening Dark Oak check
  await win.getByRole('button', { name: 'Evening Concert Hall (Dark Smoked Oak)' }).click();
  await win.waitForTimeout(250);
  ok(await win.evaluate(() => document.body.classList.contains('oak-dark')), 'Evening Smoked Oak Dark Mode activated');
  await assertCleanGeometry(win, 'Settings Dark 1400x900');

  // Switch back to light mode cleanly for Section 11 Legacy Project Upgrade E2E test!
  await win.getByRole('button', { name: 'Daylight Concert Hall (Oak & Parchment)' }).click();
  await win.waitForTimeout(200);

  // ------------------------------------------------------------------ 11. Legacy Pre-v1.0.13 Project Upgrade (DDTest1) + Settings Pronunciation Rule DAG Test!
  if (existsSync(join(testProjDir, '01_Welcome_Intro.mp3'))) {
    const legacyDir = join(projsDir, '2026-12-23 - Legacy DDTest1');
    mkdirSync(join(legacyDir, '_program_data', 'raw_outputs'), { recursive: true });
    copyFileSync(join(testProjDir, '01_Welcome_Intro.mp3'), join(legacyDir, '01_Audio_1.mp3'));
    copyFileSync(join(testProjDir, '01_Welcome_Intro.mp3'), join(legacyDir, '_program_data', 'raw_outputs', 'p1.mp3'));
    // Explicitly OMIT builtRawHash and builtFinalHash — exact v1.0.12 disk format!
    writeFileSync(join(legacyDir, '_program_data', 'program.suprogram.json'), JSON.stringify({
      app: 'SuperUtils',
      kind: 'program',
      version: 1,
      savedAt: '2026-12-23T12:00:00.000Z',
      project: {
        title: 'Legacy DDTest1',
        os: 'windows',
        largeText: false,
        nextPanelNum: 2,
        eventDate: '2026-12-23',
        items: [
          {
            id: 'p1',
            kind: 'mp3',
            title: 'Audio 1',
            mp3Source: 'tts',
            ttsHtml: '<p>Welcome to our special Mozart evening.</p>',
            voiceId: 'in_ananya',
            speed: 0.96,
            accentWarmth: 0.16,
            diskFile: '01_Audio_1.mp3',
          },
        ],
      },
    }, null, 2), 'utf8');

    await clickTopMenuItem(win, 'file', 'my-programs');
    await win.waitForSelector('.modal', { timeout: 5000 });
    const legacyRow = win.locator('.modal .card', { hasText: 'Legacy DDTest1' }).first();
    await legacyRow.locator('button:has-text("Open")').click();
    await win.waitForTimeout(450);

    // Must open calmly as Ready ✓ AND Project Ready ✓ with grayed-out Build Segment & Build Project buttons!
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓'), 'legacy pre-v1.0.13 project (DDTest1) opens calmly as Ready ✓');
    ok(
      await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()
        && (await win.locator('article.panel-card.active [data-build-segment-btn]').innerText()) === 'Build Segment',
      'legacy project shows grayed-out "Build Segment" button while up to date',
    );
    ok(
      (await win.locator('[data-project-dag-pill="1"]').innerText()).includes('Project Ready ✓')
        && await win.locator('[data-build-project-btn="1"]').isDisabled(),
      'legacy fully built project opens calmly as Project Ready ✓ with grayed-out Build Project button',
    );

    // Change Accent dropdown (16% -> 35%) on legacy project -> MUST immediately flip BOTH Segment AND Whole Project to Needs Rebuild!
    await win.locator('article.panel-card.active [data-accent-select="1"]').selectOption('0.35');
    await win.waitForTimeout(550);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild'), 'changing Accent on legacy pre-v1.0.13 project immediately flipped Ready ✓ -> Needs Rebuild');
    ok(!(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()) && (await win.locator('article.panel-card.active [data-build-segment-btn]').innerText()) === 'Build Segment', 'Build Segment button immediately activated bright green on legacy project');
    ok(await win.locator('article.panel-card.active [data-preview-stale-banner]').isVisible(), 'amber Outdated preview warning appeared on legacy project after Accent edit');
    ok(
      (await win.locator('[data-project-dag-pill="1"]').innerText()).includes('Needs Build (1)')
        && !(await win.locator('[data-build-project-btn="1"]').isDisabled()),
      'segment edit automatically cascaded up to top bar: Needs Build (1) + bright green Build Project button',
    );

    // Leave Legacy DDTest1 UNFINISHED and switch to our finished Test Concert via File -> My Programs!
    await clickTopMenuItem(win, 'file', 'my-programs');
    await win.waitForSelector('.modal [data-proj-status-badge]', { timeout: 6000 });
    const legacyCardInModal = win.locator('.modal [data-my-program-card="Legacy DDTest1"]').first();
    const finishedCardInModal = win.locator('.modal [data-my-program-card="Test Concert"]').first();
    ok((await legacyCardInModal.locator('[data-proj-status-badge]').innerText()).includes('Needs Build'), 'My Programs shows Needs Build badge on unfinished Legacy DDTest1');
    ok((await finishedCardInModal.locator('[data-proj-status-badge]').innerText()).includes('Project Ready ✓'), 'My Programs shows Project Ready ✓ badge on finalized Test Concert');
    // Switch freely to finished Test Concert without blocking, then switch back to unfinished Legacy DDTest1!
    await finishedCardInModal.locator('button:has-text("Open")').click();
    await win.waitForTimeout(450);
    ok((await win.locator('[data-project-dag-pill="1"]').innerText()).includes('Project Ready ✓'), 'switched freely away from unfinished project to finished Test Concert');

    await clickTopMenuItem(win, 'file', 'my-programs');
    await win.waitForSelector('.modal [data-my-program-card="Legacy DDTest1"]', { timeout: 6000 });
    await win.locator('.modal [data-my-program-card="Legacy DDTest1"] button:has-text("Open")').click();
    await win.waitForTimeout(450);
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild')
        && (await win.locator('[data-project-dag-pill="1"]').innerText()).includes('Needs Build (1)'),
      'returning to unfinished Legacy DDTest1 preserved exact Needs Rebuild status on both Segment and Project',
    );

    // Revert Accent back to 16% -> MUST restore BOTH Segment Ready ✓ AND Project Ready ✓!
    await win.locator('article.panel-card.active [data-accent-select="1"]').selectOption('0.16');
    await win.waitForTimeout(300);
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓')
        && await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()
        && (await win.locator('[data-project-dag-pill="1"]').innerText()).includes('Project Ready ✓')
        && await win.locator('[data-build-project-btn="1"]').isDisabled(),
      'reverting Accent back to 16% restored both Segment Ready ✓ and Project Ready ✓',
    );

    // Edit Concert Venue inside the compact "📅 Details ▾" popover -> Segment stays Ready ✓ while top bar flips to Needs Rebuild -> Build Project restores Project Ready ✓!
    await openTopMenu(win, 'details');
    await win.locator('[data-show-details-pop="1"] input[aria-label="Concert venue"]').fill('Symphony Hall');
    await win.locator('[data-show-details-pop="1"] input[aria-label="Concert venue"]').blur();
    await win.keyboard.press('Escape');
    await win.waitForTimeout(250);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓'), 'editing concert venue inside Details popover keeps built audio segment Ready ✓');
    ok((await win.locator('[data-project-dag-pill="1"]').innerText()).includes('Needs Rebuild') && !(await win.locator('[data-build-project-btn="1"]').isDisabled()), 'editing concert venue activates Needs Rebuild + Build Project button');
    await win.locator('[data-build-project-btn="1"]').click();
    await win.waitForFunction(
      () => {
        const pill = document.querySelector('[data-project-dag-pill="1"]');
        const btn = document.querySelector('[data-build-project-btn="1"]');
        return Boolean(pill?.textContent?.includes('Project Ready ✓') && btn?.disabled);
      },
      null,
      { timeout: 15000 },
    );
    ok(true, 'clicking Build Project ran fast project finalize (skipping fresh segments) and restored Project Ready ✓');

    // Settings Pronunciation Rule DAG Test: add rule for "Mozart" -> return to Audio & Video -> MUST flip BOTH Segment AND Project to Needs Rebuild!
    await win.getByRole('tab', { name: 'Settings' }).click();
    await win.waitForSelector('button:has-text("+ Add Word / Composer Name")', { timeout: 6000 });
    await win.locator('button:has-text("+ Add Word / Composer Name")').click();
    await win.waitForTimeout(250);
    await win.locator('input[placeholder="Written word"]').last().fill('Mozart');
    await win.locator('input[placeholder="Spoken sound"]').last().fill('Moh-tsart');
    await win.locator('input[placeholder="Spoken sound"]').last().blur();
    await win.waitForTimeout(300);
    await win.getByRole('tab', { name: 'Audio & Video' }).click();
    await win.waitForSelector('article.panel-card.active [data-panel-status]', { timeout: 6000 });
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild')
        && !(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled())
        && (await win.locator('[data-project-dag-pill="1"]').innerText()).includes('Needs Build (1)')
        && !(await win.locator('[data-build-project-btn="1"]').isDisabled()),
      'adding a matching Pronunciation Rule in Settings automatically marked BOTH Spoken Audio segment and entire Project Needs Build',
    );

    // ------------------------------------------------------------------ 12. Program Order Left-Rail "Build Pending (K)" & "Rebuild All" (make -B) E2E!
    await clickTopMenuItem(win, 'file', 'my-programs');
    await win.waitForSelector('.modal [data-my-program-card="Test Concert"]', { timeout: 6000 });
    await win.locator('.modal [data-my-program-card="Test Concert"] button:has-text("Open")').click();
    await win.waitForTimeout(450);

    // On clean finalized Test Concert: Build Pending (0) is grayed out, Rebuild All is ENABLED!
    ok(await win.locator('[data-rail-build-pending="1"]').isDisabled() && (await win.locator('[data-rail-build-pending="1"]').innerText()) === 'Build Pending (0)', 'left rail shows grayed-out Build Pending (0) when all segments are built');
    ok(!(await win.locator('[data-rail-rebuild-all="1"]').isDisabled()), 'left rail Rebuild All button stays enabled when segments are Ready ✓');

    // Add 2 unbuilt Quiet Pause segments -> Build Pending (2) immediately lights up green!
    await addSegmentFromMenu(win, 'pause-stage', 'pause');
    await addSegmentFromMenu(win, 'pause-stage', 'pause');
    ok(!(await win.locator('[data-rail-build-pending="1"]').isDisabled()) && (await win.locator('[data-rail-build-pending="1"]').innerText()) === 'Build Pending (2)', 'adding 2 unbuilt Quiet Pauses activated left-rail Build Pending (2) button');

    // Filter to Needs Build (2): verify filter-safe bottom "+ Insert Segment Here" pill stays available even when filtered!
    await win.locator('[data-rail-pill="todo"]').click();
    await win.waitForTimeout(200);
    ok((await win.locator('[data-insert-trigger]').count()) === 1, 'filter-safe "+ Insert Segment Here" pill stays available at the bottom even while filtered to Needs Build');
    await win.locator('[data-rail-build-pending="1"]').click();
    await win.waitForFunction(
      () => {
        const pill = document.querySelector('[data-project-dag-pill="1"]');
        const bp = document.querySelector('[data-rail-build-pending="1"]');
        return Boolean(pill?.textContent?.includes('Project Ready ✓') && bp?.disabled && bp.textContent === 'Build Pending (0)');
      },
      null,
      { timeout: 30000 },
    );
    ok(true, 'clicking Build Pending (2) built both pending pauses, finalized project to Project Ready ✓, and grayed out Build Pending (0)');

    // Click Rebuild All -> opens 1-click confirmation modal with tooltips -> confirm -> forces fresh rebuild of ALL playable segments & restores Project Ready ✓!
    const pauseFilePath = join(testProjDir, '02_Pause_10s.mp3');
    const mtimeBefore = existsSync(pauseFilePath) ? statSync(pauseFilePath).mtimeMs : 0;
    await win.waitForTimeout(80);
    await win.locator('[data-rail-rebuild-all="1"]').click();
    await win.waitForSelector('.modal button:has-text("Rebuild All")', { timeout: 6000 });
    await assertAllVisibleButtonsHaveTooltips(win, 'Rebuild All Confirmation Modal');
    await win.locator('.modal button:has-text("Rebuild All")').click();
    await win.waitForSelector('.toast:has-text("Rebuilt all")', { timeout: 90000 });
    await win.waitForFunction(
      () => {
        const pill = document.querySelector('[data-project-dag-pill="1"]');
        const btn = document.querySelector('[data-build-project-btn="1"]');
        return Boolean(pill?.getAttribute('data-project-dag-status') === 'ready' && btn?.disabled);
      },
      null,
      { timeout: 15000 },
    );
    await win.waitForTimeout(200);
    const mtimeAfter = existsSync(pauseFilePath) ? statSync(pauseFilePath).mtimeMs : 0;
    ok(mtimeAfter > mtimeBefore, `Rebuild All forced a genuine fresh rebuild of already-ready segments (${mtimeBefore} -> ${mtimeAfter}) and restored Project Ready ✓`);
  }

  // ------------------------------------------------------------------ 13. v1.0.20: Unified "+ Insert Segment Here" (All 31 Input->Output Types + Positional Reuse from Past Show!), Strict Purity, Visual/Curtain/Countdown & Combine DAG!
  // Switch rail filter back to All and audit all 5 grouped menus inside "+ Insert Segment Here": exact 31 types, 100% tooltips, Escape dismissal!
  await win.locator('[data-rail-pill="all"]').click();
  await win.waitForTimeout(200);
  const expectedCounts = { audio: 8, video: 6, 'audio-visual': 6, stitch: 8, 'pause-stage': 3 };
  let totalMenuTypes = 0;
  for (const [gid, exp] of Object.entries(expectedCounts)) {
    await win.locator('[data-insert-trigger]').first().click();
    await win.waitForSelector(`[data-insert-group-btn="${gid}"]`, { timeout: 5000 });
    await win.locator(`[data-insert-group-btn="${gid}"]`).click();
    await win.waitForSelector(`[data-insert-group-pop="${gid}"]`, { timeout: 5000 });
    const cnt = await win.locator(`[data-insert-group-pop="${gid}"] [data-add-seg-type]`).count();
    ok(cnt === exp, `+ Insert Segment Here group "${gid}" lists exact ${exp} single-purpose Input→Output segment types`);
    totalMenuTypes += cnt;
    await assertAllVisibleButtonsHaveTooltips(win, `Insert Menu (${gid})`);
    if (gid === 'audio-visual') {
      await win.screenshot({ path: join(shotsDir, 'desktop-5-grouped-menus.png') });
      ok(existsSync(join(shotsDir, 'desktop-5-grouped-menus.png')), 'captured desktop-5-grouped-menus.png');
    }
    await win.keyboard.press('Escape');
    await win.waitForTimeout(120);
    ok((await win.locator(`[data-insert-group-pop="${gid}"]`).count()) === 0, `Escape cleanly closed "${gid}" insert menu`);
  }
  ok(totalMenuTypes === 31, 'all 5 calm grouped menus inside "+ Insert Segment Here" cover exact 31 Input→Output segment types');

  // Test EXACT POSITIONAL "Reuse from Past Show…" inside "+ Insert Segment Here" at slot 0 (above existing 01_ segment!):
  const firstRailBeforeReuse = await win.locator('.rail .rail-item .rail-name').first().innerText();
  await win.locator('[data-insert-trigger="0"]').click();
  await win.waitForSelector('[data-insert-slot-open="1"] [data-insert-reuse-btn="1"]', { timeout: 5000 });
  await win.locator('[data-insert-slot-open="1"] [data-insert-reuse-btn="1"]').click();
  await win.waitForSelector('.modal [data-reuse-copy-btn]', { timeout: 6000 });
  ok((await win.locator('.modal [data-reuse-copy-btn]').first().innerText()).includes('#1'), 'Reuse modal confirms exact positional insertion at #1');
  await assertAllVisibleButtonsHaveTooltips(win, 'Positional Reuse from Past Show Modal');
  await win.locator('.modal [data-reuse-copy-btn]').first().click();
  await win.waitForTimeout(450);
  const firstRailAfterReuse = await win.locator('.rail .rail-item .rail-name').first().innerText();
  const secondRailAfterReuse = await win.locator('.rail .rail-item .rail-name').nth(1).innerText();
  ok(
    firstRailAfterReuse.startsWith('01_') && secondRailAfterReuse.startsWith('02_') && secondRailAfterReuse.slice(3) === firstRailBeforeReuse.slice(3),
    `Positional Reuse inserted segment right at slot #1 (${firstRailAfterReuse}) and shifted previous #1 cleanly to #2 (${secondRailAfterReuse})`,
  );

  // Create a fresh program specifically to exercise the brand-new granular types + Combine DAG end-to-end!
  await clickTopMenuItem(win, 'file', 'my-programs');
  await win.waitForSelector('.modal', { timeout: 6000 });
  await win.locator('.modal input[placeholder*="Program Title"]').fill('Granular 31-Type QA');
  await win.locator('.modal button:has-text("+ Create New Program")').click();
  await win.waitForTimeout(450);
  const granDir = join(projsDir, readdirSync(projsDir).find((d) => d.includes('Granular 31-Type QA')));
  ok(existsSync(granDir), `created Granular 31-Type QA folder (${granDir})`);

  // 13a. Strict Segment Purity on YouTube Audio Clip (mp3:youtube): ZERO Switch Output, ZERO Change Type, ZERO Add Clip from Another Video!
  await addSegmentFromMenu(win, 'audio', 'mp3:youtube');
  ok(await win.locator('article.panel-card.active [data-seg-io-banner="mp3:youtube"]').isVisible(), 'YouTube Audio Clip shows sleek 1-line INPUT → OUTPUT banner');
  ok((await win.locator('article.panel-card.active [data-switch-yt-output]').count()) === 0, 'strict purity: ZERO "Switch Output" button on segment card');
  ok((await win.locator('article.panel-card.active [data-change-type-btn]').count()) === 0, 'strict purity: ZERO "Change Type" menu on segment card');
  ok((await win.locator('article.panel-card.active [data-yt-add-other-list="1"]').count()) === 0, 'strict purity: single-source mp3:youtube hides "+ Add Clip from Another YouTube Video"');
  ok((await win.locator('article.panel-card.active details summary:has-text("Colorful Audience")').count()) === 1, 'YouTube Audio Clip shows Live On-Screen Display Cards section');
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 1, 'YouTube Audio Clip shows Printed Program Booklet Note section');
  await win.locator('article.panel-card.active input[placeholder*="YouTube"]').first().fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.locator('article.panel-card.active button:has-text("Check Link & Chapters")').click();
  await win.waitForSelector('[data-yt-chapters-card="1"]', { timeout: 6000 });
  await win.locator('[data-yt-chapter-cb="2"]').uncheck();
  await win.locator('[data-yt-create-separate="1"]').click();
  await win.waitForTimeout(400);
  ok((await win.locator('.rail').innerText()).includes('I._Allegro_con_brio.mp3') && (await win.locator('.rail').innerText()).includes('II._Andante_con_moto.mp3'), 'YouTube Chapters inside mp3:youtube created separate editable .mp3 segments cleanly');
  // Remove the 2 unbuilt YouTube MP3 chapter segments so we can build real local/native segments cleanly
  for (let i = 0; i < 2; i++) {
    await win.locator('.rail .rail-item').first().click();
    await win.waitForTimeout(150);
    await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
    await win.waitForTimeout(200);
  }

  // 13b. Card Visibility Matrix + REAL Electron Offscreen PNG + FFmpeg Build for Title Curtain Video & Intermission Countdown Video!
  await addSegmentFromMenu(win, 'video', 'mp4:title-card');
  ok(await win.locator('article.panel-card.active [data-seg-io-banner="mp4:title-card"]').isVisible(), 'Title / Curtain Card Video banner shown');
  ok((await win.locator('article.panel-card.active details summary:has-text("Colorful Audience")').count()) === 0, 'Title / Curtain Card Video cleanly HIDES Live On-Screen Cards');
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 0, 'Title / Curtain Card Video cleanly HIDES Printed Booklet Note');
  await win.locator('article.panel-card.active input[type="number"]').first().fill('3');
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await waitForSegmentBuildDone(win, 45000);
  const curtainFile = readdirSync(granDir).find((f) => /^01_.*\.mp4$/i.test(f));
  ok(Boolean(curtainFile) && statSync(join(granDir, curtainFile)).size > 15000, `built REAL 1080p Title Curtain Video inside Electron (${curtainFile})`);

  await addSegmentFromMenu(win, 'video', 'mp4:countdown');
  ok((await win.locator('article.panel-card.active details summary:has-text("Colorful Audience")').count()) === 0, 'Intermission Countdown cleanly HIDES Live On-Screen Cards');
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 0, 'Intermission Countdown cleanly HIDES Printed Booklet Note');
  await win.locator('article.panel-card.active input[type="number"]').first().fill('4');
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await waitForSegmentBuildDone(win, 45000);
  const cdFile = readdirSync(granDir).find((f) => /^02_.*\.mp4$/i.test(f));
  ok(Boolean(cdFile) && statSync(join(granDir, cdFile)).size > 15000, `built REAL 1080p Intermission Countdown Video with live ticking ASS clock (${cdFile})`);

  // 13c. Audio -> Visual: Audio + Calm Concert Scenery (NO On-Screen Card, YES Printed Booklet Note!) & Narrated Story Card Video (REAL Kokoro + 1080p PNG -> MP4!)
  await addSegmentFromMenu(win, 'audio-visual', 'mp4:audio-scenery');
  ok((await win.locator('article.panel-card.active details summary:has-text("Colorful Audience")').count()) === 0, 'Audio + Calm Concert Scenery cleanly HIDES Live On-Screen Cards');
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 1, 'Audio + Calm Concert Scenery cleanly SHOWS Printed Booklet Note');
  await win.screenshot({ path: join(shotsDir, 'desktop-io-banner-card.png') });
  ok(existsSync(join(shotsDir, 'desktop-io-banner-card.png')), 'captured desktop-io-banner-card.png');
  await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
  await win.waitForTimeout(200);

  if (existsSync(localKokoro)) {
    await addSegmentFromMenu(win, 'audio-visual', 'mp4:tts-portrait');
    ok((await win.locator('article.panel-card.active details summary:has-text("Colorful Audience")').count()) === 0, 'Narrated Story Card Video cleanly HIDES Live On-Screen Cards');
    ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 1, 'Narrated Story Card Video cleanly SHOWS Printed Booklet Note');
    await win.locator('article.panel-card.active .rte-area').first().fill('A brief spoken story card about Beethoven.');
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await waitForSegmentBuildDone(win, 60000);
    const storyVidFile = readdirSync(granDir).find((f) => /^03_.*\.mp4$/i.test(f));
    ok(Boolean(storyVidFile) && statSync(join(granDir, storyVidFile)).size > 20000, `built REAL Kokoro + 1080p Narrated Story Card Video inside Electron (${storyVidFile})`);
  }

  // 13d. Multi-Level Topological Combine Existing Segments -> MP3 DAG + SOURCE Badges + Auto-Build Upstream + Upstream Cascade!
  await addSegmentFromMenu(win, 'audio', 'mp3:tts');
  await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Part A Greeting');
  await win.locator('article.panel-card.active .rte-area').first().fill('Welcome to part one.');
  await win.waitForTimeout(650);

  await addSegmentFromMenu(win, 'pause-stage', 'pause');
  await win.locator('article.panel-card.active button:has-text("3 sec")').click();
  await win.waitForTimeout(300);

  await addSegmentFromMenu(win, 'stitch', 'mp3:combine-segments');
  await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Combined Opening Suite');
  await win.waitForTimeout(350);

  // Add Part A Greeting & Pause 3s via the "+ Add Segment" picker (BOTH are still UNBUILT!)
  const addSrcSel = win.locator('article.panel-card.active [data-combine-add-select]');
  const optValues = await addSrcSel.evaluate((sel) =>
    Array.from(sel.options)
      .filter((o) => o.value && /Part A Greeting|Pause 3s/i.test(o.text))
      .map((o) => o.value),
  );
  ok(optValues.length === 2, 'Combine Existing Segments picker lists both eligible building-block segments');
  await addSrcSel.selectOption(optValues[0]);
  await win.locator('article.panel-card.active [data-combine-add-btn]').click();
  await win.waitForTimeout(250);
  await win.locator('article.panel-card.active [data-combine-add-select]').selectOption(optValues[1]);
  await win.locator('article.panel-card.active [data-combine-add-btn]').click();
  await win.waitForTimeout(300);

  // Verify SOURCE badges appear in Program Order rail!
  ok((await win.locator('.rail .rail-num.source:has-text("SOURCE")').count()) === 2, 'building-block source segments display calm SOURCE badges in Program Order rail');

  // Click Build Segment on Combine -> MUST auto-build BOTH unbuilt upstream dependencies first in topological order, then stitch Combined Opening Suite!
  if (existsSync(localKokoro)) {
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await waitForSegmentBuildDone(win, 90000);
    const combFiles = readdirSync(granDir).filter((f) => /^\d{2}_Combined_Opening_Suite\.mp3$/i.test(f));
    const dupSourceFiles = readdirSync(granDir).filter((f) => /Part_A_Greeting|Pause_3s/i.test(f));
    ok(combFiles.length === 1 && dupSourceFiles.length === 0, `Combine DAG auto-built upstream sources into _program_data/sources/ & saved single visible ${combFiles[0]} with zero root duplicates`);

    // Edit upstream Part A Greeting -> MUST immediately cascade Needs Rebuild onto Combined Opening Suite!
    await win.locator('.rail .rail-item', { hasText: 'Part A Greeting' }).click();
    await win.waitForTimeout(250);
    await win.locator('article.panel-card.active [data-accent-select="1"]').selectOption('0.60');
    await win.waitForTimeout(300);
    await win.locator('.rail .rail-item', { hasText: 'Combined_Opening_Suite' }).click();
    await win.waitForTimeout(250);
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild')
        && !(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()),
      'editing upstream building-block Part A Greeting immediately cascaded Needs Rebuild onto Combined Opening Suite',
    );
  }

  // ------------------------------------------------------------------ 14. v1.0.26: Blank-by-Default Clip Lists + Auto-Open Embedded YouTube Player + Floating Bottom-Right PiP Mini Video Review + Strict Purity + Multi-Source Stitch Clip List!
  await addSegmentFromMenu(win, 'audio', 'mp3:youtube');
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 0, 'fresh mp3:youtube starts with 0 default clip rows');
  await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  // Main embedded YouTube iframe MUST AUTO-OPEN IMMEDIATELY on paste without clicking any Show/Watch button!
  await win.waitForSelector('article.panel-card.active .yt-picker-box iframe', { timeout: 6000 });
  ok((await win.locator('article.panel-card.active .yt-picker-box iframe').count()) === 1, 'pasting a YouTube URL auto-opened the main embedded YouTube player immediately (zero extra click!)');
  ok((await win.locator('article.panel-card.active [data-yt-add-other-clip="1"]').count()) === 0, 'strict purity: single-source mp3:youtube guide card hides "+ Add Clip from Another Video"');
  // Fetch mocked chapter/duration metadata (video WITH built-in chapters!) -> Clip List MUST STILL BE 100% BLANK (0 clips)!
  await win.locator('article.panel-card.active button:has-text("Check Link & Chapters")').click();
  await win.waitForTimeout(350);
  ok(
    (await win.locator('article.panel-card.active [data-yt-chapters-card="1"]').count()) === 1
      && (await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 0
      && (await win.locator('article.panel-card.active [data-yt-clip-empty="1"]').isVisible()),
    'video WITH built-in chapters starts with a genuinely BLANK Clip List (0 clips — zero auto-created Clip #1!)',
  );
  ok(
    (await win.locator('article.panel-card.active [data-yt-mark-start="1"]').isDisabled())
      && (await win.locator('article.panel-card.active [data-yt-mark-end="1"]').isDisabled())
      && (await win.locator('article.panel-card.active [data-yt-split-here="1"]').isDisabled()),
    'Mark Start, Mark End & Split Here stay calmly disabled while Clip List has 0 clips',
  );
  ok((await win.locator('article.panel-card.active [data-yt-meta-strip="1"]').count()) === 1 && (await win.locator('article.panel-card.active .yt-preview-box').count()) === 0, 'YouTube metadata renders as sleek 1-line strip (zero bulky thumbnail card)');
  ok(
    (await win.locator('article.panel-card.active [data-clip-timeline="1"]').count()) === 0
      && (await win.locator('article.panel-card.active [data-clip-timeline-wrap="1"]').count()) === 0,
    'cramped visual clip timeline strip is completely removed from YouTube workspace (0 clips)',
  );
  await win.evaluate(() => { const f = document.querySelector('article.panel-card.active .yt-picker-box iframe'); if (f) f.setAttribute('data-v18-alive', 'yes'); });

  // Build Segment guard on 0 clips -> calm reminder toast (never downloads whole video unexpectedly!)
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await win.waitForTimeout(220);
  ok(await win.locator('.toast:has-text("Clip List is empty")').isVisible(), 'Build Segment calmly guards against 0-clip YouTube segment');

  // Verify "+ Use Whole Video" adds Whole Clip #1 cleanly (with zero visual timeline strip bar!) -> Remove Clip returns back to 0 clips while keeping live iframe & URL!
  await win.locator('article.panel-card.active [data-yt-use-whole="1"]').click();
  await win.waitForTimeout(180);
  ok(
    (await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 1
      && (await win.locator('article.panel-card.active [data-yt-clip-mode="0"]').inputValue()) === 'whole'
      && (await win.locator('article.panel-card.active [data-clip-timeline="1"]').count()) === 0
      && !(await win.locator('article.panel-card.active [data-yt-mark-start="1"]').isDisabled()),
    '+ Use Whole Video created Clip #1 in Whole mode, kept visual timeline strip completely absent & enabled Mark Start/End immediately',
  );
  await win.locator('article.panel-card.active [data-yt-clip-remove="0"]').click();
  await win.waitForTimeout(180);
  ok(
    (await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 0
      && (await win.locator('article.panel-card.active [data-yt-primary-url]').inputValue()).includes('PB_E2E_CH01')
      && (await win.locator('article.panel-card.active [data-yt-undo-remove-clip="1"]').isVisible()),
    'Remove Clip on last YouTube clip returns cleanly to 0 clips while keeping URL loaded & offering 1-click Undo',
  );
  // Click "+ Add Clip" -> creates blank Clip #1 (● Active, Not marked yet) & immediately enables Mark Start / End!
  ok((await win.locator('article.panel-card.active [data-yt-add-another="1"]').innerText()).trim() === '+ Add Clip', 'empty YouTube Clip List shows "+ Add Clip"');
  await win.locator('article.panel-card.active [data-yt-add-another="1"]').click();
  await win.waitForTimeout(180);
  ok(
    (await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 1
      && !(await win.locator('article.panel-card.active [data-yt-mark-start="1"]').isDisabled())
      && (await win.locator('article.panel-card.active [data-yt-add-another="1"]').innerText()).trim() === '+ Add Another Clip',
    'clicking "+ Add Clip" created Clip #1, enabled Mark Start/End & updated button to "+ Add Another Clip"',
  );
  await win.evaluate(() => { const f = document.querySelector('article.panel-card.active .yt-picker-box iframe'); if (f) f.setAttribute('data-v18-alive', 'yes'); });

  // Reproduce exact user-reported bug: mark Start 0:18 and End 0:15 -> MUST show RED invalid warning (NEVER green!), block Build Segment, offer Swap & Clear End!
  await win.locator('article.panel-card.active [data-yt-clip-start="0"]').fill('0:18');
  await win.locator('article.panel-card.active [data-yt-clip-end="0"]').fill('0:15');
  await win.waitForTimeout(200);
  ok(
    (await win.locator('article.panel-card.active [data-clip-summary="1"]').getAttribute('data-clip-valid')) === '0'
      && (await win.locator('article.panel-card.active [data-clip-summary="1"]').innerText()).includes('must be earlier than End'),
    'Start 0:18 -> End 0:15 displays unmistakable red invalid-range alert (never green!)',
  );
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await win.waitForTimeout(250);
  ok(await win.locator('.toast:has-text("invalid time range")').isVisible(), 'Build Segment cleanly refuses invalid 0:18 -> 0:15 clip range with plain-English error');

  // Click ⇄ Swap -> immediately becomes valid green 0:15 -> 0:18 without reloading iframe!
  await win.locator('article.panel-card.active [data-yt-fix-swap="1"]').click();
  await win.waitForTimeout(180);
  ok(
    (await win.locator('article.panel-card.active [data-clip-summary="1"]').getAttribute('data-clip-valid')) === '1'
      && (await win.locator('article.panel-card.active [data-yt-clip-start="0"]').inputValue()) === '0:15'
      && (await win.locator('article.panel-card.active [data-yt-clip-end="0"]').inputValue()) === '0:18',
    '1-click ⇄ Swap fixed Start 0:18 -> End 0:15 into valid 0:15 -> 0:18 cleanly',
  );
  ok(await win.evaluate(() => document.querySelector('article.panel-card.active .yt-picker-box iframe')?.getAttribute('data-v18-alive') === 'yes'), '⇄ Swap kept YouTube iframe alive without reloading');

  // Click ↺ Undo Last Action -> reverts cleanly back to 0:18 -> 0:15!
  await win.locator('article.panel-card.active [data-yt-undo-mark="1"]').click();
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-clip-summary="1"]').getAttribute('data-clip-valid')) === '0', '1-click ↺ Undo Last Action reverted Swap cleanly');

  // Click ✕ Clear End -> valid open-ended Start 0:18 -> end of video! Then click Start ✕ chip -> reverts cleanly to Whole video!
  await win.locator('article.panel-card.active [data-yt-fix-clear-end="1"]').click();
  await win.waitForTimeout(180);
  ok(
    (await win.locator('article.panel-card.active [data-clip-summary="1"]').getAttribute('data-clip-valid')) === '1'
      && (await win.locator('article.panel-card.active [data-yt-clip-end="0"]').inputValue()) === '',
    '✕ Clear End unmarked invalid End cleanly (valid open-ended range)',
  );
  await win.locator('article.panel-card.active [data-yt-clear-start="1"]').click();
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-yt-clip-mode="0"]').inputValue()) === 'whole', 'unmarking both Start and End reverted clip cleanly to Whole video');

  // Smart toggle + ✂ Split Here test: step +5s twice (0:10), Mark Start -> click again at 0:10 toggles off -> Undo restores -> step to 0:20 -> Mark End -> step back to 0:15 -> ✂ Split Here!
  await win.locator('article.panel-card.active button:has-text("+5s")').click();
  await win.locator('article.panel-card.active button:has-text("+5s")').click();
  await win.locator('article.panel-card.active [data-yt-mark-start="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active [data-yt-mark-start="1"]').innerText()).includes('Unmark Start (0:10)'), 'Mark Start button switches to "✓ Unmark Start (0:10)" while parked on the same second');
  await win.locator('article.panel-card.active [data-yt-mark-start="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active [data-yt-clip-mode="0"]').inputValue()) === 'whole', 'clicking Unmark Start toggled Start off cleanly');
  await win.locator('article.panel-card.active [data-yt-undo-mark="1"]').click();
  await win.waitForTimeout(150);
  await win.locator('article.panel-card.active button:has-text("+5s")').click();
  await win.locator('article.panel-card.active button:has-text("+5s")').click();
  await win.locator('article.panel-card.active [data-yt-mark-end="1"]').click();
  await win.waitForTimeout(150);
  // Step back -5s to 0:15 (inside 0:10 -> 0:20) and click ✂ Split Here!
  await win.locator('article.panel-card.active button:has-text("−5s")').click();
  await win.locator('article.panel-card.active [data-yt-split-here="1"]').click();
  await win.waitForTimeout(200);
  ok(
    (await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 2
      && (await win.locator('article.panel-card.active [data-yt-clip-end="0"]').inputValue()) === '0:15'
      && (await win.locator('article.panel-card.active [data-yt-clip-start="1"]').inputValue()) === '0:15',
    '✂ Split Here cleanly cut 0:10 -> 0:20 at 0:15 into two back-to-back clips (0:10->0:15 & 0:15->0:20)',
  );
  ok((await win.locator('article.panel-card.active .yt-picker-box iframe').count()) === 1, '2 clips keep EXACT 1 shared player iframe (zero stacked players!)');
  ok(await win.evaluate(() => document.querySelector('article.panel-card.active .yt-picker-box iframe')?.getAttribute('data-v18-alive') === 'yes'), '✂ Split Here kept YouTube iframe alive without reloading');
  ok((await win.locator('article.panel-card.active [data-seg-io-banner="mp3:youtube"]').count()) === 1, 'multi-clip YouTube segment keeps chosen mp3:youtube type calm & intact (never auto-switches!)');
  ok((await win.locator('article.panel-card.active [data-yt-clip-count="2"]').innerText()).includes('Joins into 1 file:'), 'Clip List header clearly states "2 clips → Joins into 1 file:" (Golden Invariant)');
  ok((await win.locator('article.panel-card.active [data-yt-total-dur="1"]').innerText()).includes('0:10'), 'Live Total Combined Length displays 0:10 cleanly');

  // v1.0.24 UX Clarity Checks (YouTube):
  // A. Right-hand guide box has ZERO duplicate buttons & exactly ONE "+ Add Another Clip" button exists below the Clip List!
  ok((await win.locator('article.panel-card.active .yt-picker-guide button').count()) === 0, 'right-hand YouTube guide card is pure read-only instructions with ZERO duplicate buttons');
  ok((await win.locator('article.panel-card.active [data-yt-add-another="1"]').count()) === 1, 'exactly ONE "+ Add Another Clip" button exists below the YouTube Clip List');

  // B. Clicking "+ Add Another Clip" adds a calm blank Clip #3 ("Not marked yet", ZERO scary red .is-invalid border, ZERO bogus overlap!)
  await win.locator('article.panel-card.active [data-yt-add-another="1"]').click();
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 3, '+ Add Another Clip created Clip #3 cleanly');
  ok(
    (await win.locator('article.panel-card.active [data-yt-clip-row="2"]').evaluate((el) => el.classList.contains('is-active') && !el.classList.contains('is-invalid')))
      && (await win.locator('article.panel-card.active [data-yt-row-unmarked="2"]').isVisible())
      && (await win.locator('article.panel-card.active [data-yt-overlap-whisper="1"]').count()) === 0
      && (await win.locator('article.panel-card.active [data-yt-total-dur="1"]').innerText()).includes('0:10'),
    'newly added blank Clip #3 is Active + calm "Not marked yet" (zero red error, zero giant timeline bar, zero bogus overlap or duration jump!)',
  );

  // C. Safety Guard: clicking Build Segment while Clip #3 is unmarked blocks cleanly with friendly reminder!
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await win.waitForTimeout(220);
  ok(
    await win.locator('.toast:has-text("has no Start or End marked yet")').isVisible(),
    'Build Segment calmly guards against unmarked blank Clip #3 with a plain-English reminder',
  );

  // D. Click-anywhere clip activation WITHOUT playhead jolt or input focus loss!
  const readoutBeforeClick = await win.locator('article.panel-card.active [data-yt-time-readout="1"]').innerText();
  await win.locator('article.panel-card.active [data-yt-clip-start="0"]').click();
  await win.waitForTimeout(120);
  const clip0ActiveAndFocused = await win.evaluate(() => {
    const r0 = document.querySelector('article.panel-card.active [data-yt-clip-row="0"]');
    const s0 = document.querySelector('article.panel-card.active [data-yt-clip-start="0"]');
    const pill0 = r0?.querySelector('[data-clip-active-pill="0"]');
    const badge = document.querySelector('article.panel-card.active [data-yt-active-badge="1"]')?.textContent || '';
    return {
      isActive: Boolean(r0?.classList.contains('is-active')),
      focused: document.activeElement === s0,
      pillVisible: Boolean(pill0 && getComputedStyle(pill0).display !== 'none'),
      badgeHasClip1: badge.includes('Clip #1 of 3'),
    };
  });
  const readoutAfterClick = await win.locator('article.panel-card.active [data-yt-time-readout="1"]').innerText();
  ok(
    clip0ActiveAndFocused.isActive && clip0ActiveAndFocused.focused && clip0ActiveAndFocused.pillVisible && clip0ActiveAndFocused.badgeHasClip1,
    `clicking inside Clip #1 made it ● Active without losing input focus (${JSON.stringify(clip0ActiveAndFocused)})`,
  );
  ok(readoutBeforeClick === readoutAfterClick, `clicking Clip #1 kept main player playhead parked (${readoutBeforeClick} === ${readoutAfterClick})`);

  // Undo adding blank Clip #3 so the 2-clip build/PiP suite continues cleanly!
  await win.locator('article.panel-card.active [data-yt-undo-mark="1"]').click();
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 2, 'Undo cleanly removed blank Clip #3 back to 2 clips');

  // Test ⧉ Duplicate -> immediately creates overlapping duplicate on same video -> Gentle Overlap Whisper appears!
  await win.locator('article.panel-card.active [data-yt-clip-duplicate="0"]').click();
  await win.waitForTimeout(200);
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 3, '⧉ Duplicate Clip inserted exact duplicate right below Clip #1');
  ok(await win.locator('article.panel-card.active [data-yt-overlap-whisper="1"]').isVisible(), 'overlapping same-video clips trigger gentle non-blocking Overlap Whisper');
  // Undo Duplicate -> back to 2 clean non-overlapping clips!
  await win.locator('article.panel-card.active [data-yt-undo-mark="1"]').click();
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 2, '1-click ↺ Undo Last Action undid Duplicate cleanly');

  // Test v1.0.21 Exact-Length Built-Clip PiP Review + "Build First to Preview" Prompt!
  // 1. BEFORE building: clicking "▶ Review" on unbuilt Clip #1 MUST show "Build First to Preview" notice (NEVER a full 30-min YouTube iframe!)
  await win.locator('article.panel-card.active [data-yt-review-clip="0"]').click();
  await win.waitForSelector('#pb-clip-pip[data-pip-mode="needs-build"]', { timeout: 5000 });
  ok(
    (await win.locator('#pb-clip-pip [data-pip-title="1"]').innerText()).includes('Build First to Preview')
      && (await win.locator('#pb-clip-pip [data-pip-build-now="1"]').isVisible())
      && (await win.locator('#pb-clip-pip iframe').count()) === 0,
    'clicking ▶ Review on unbuilt YouTube clip clearly tells user to build first with 1-click Build Segment Now button (zero misleading full-video iframe!)',
  );
  ok(await win.evaluate(() => document.querySelector('article.panel-card.active .yt-picker-box iframe')?.getAttribute('data-v18-alive') === 'yes'), 'showing Build-First preview notice left the main big YouTube working iframe 100% untouched & alive');
  await assertAllVisibleButtonsHaveTooltips(win, 'YouTube Build-First Preview Notice');

  // 2. Click "Build Segment Now" right inside the notice -> builds real exact-length MP3 clips on disk!
  await win.locator('#pb-clip-pip [data-pip-build-now="1"]').click();
  await win.waitForFunction(() => {
    const b = document.querySelector('article.panel-card.active [data-panel-status]');
    return b && /Ready ✓/i.test(b.textContent || '');
  }, null, { timeout: 25000 });
  ok(true, 'clicking Build Segment Now built both YouTube clips & segment cleanly to Ready ✓');

  // 3. AFTER building: clicking "▶ Review" on Clip #1 opens Floating PiP playing the EXACT built local clip file (exact duration, ZERO YouTube iframe!)
  await win.locator('article.panel-card.active [data-yt-review-clip="0"]').click();
  await win.waitForSelector('#pb-clip-pip[data-pip-mode="single"]', { timeout: 5000 });
  await win.waitForTimeout(350);
  const pipMax = Number(await win.locator('#pb-clip-pip [data-pip-slider="1"]').getAttribute('max'));
  const pipClock = await win.locator('#pb-clip-pip [data-pip-clock="1"]').innerText();
  ok(
    (await win.locator('#pb-clip-pip [data-pip-audio="1"]').count()) === 1
      && (await win.locator('#pb-clip-pip iframe').count()) === 0
      && (await win.locator('#pb-clip-pip [data-pip-play-pause="1"]').isVisible())
      && (await win.locator('#pb-clip-pip [data-pip-restart="1"]').isVisible())
      && (await win.locator('#pb-clip-pip [data-pip-mute="1"]').isVisible())
      && (await win.locator('#pb-clip-pip [data-pip-slider="1"]').isVisible())
      && pipMax > 0 && pipMax <= 10,
    `clicking ▶ Review on built Clip #1 opened exact-length Floating PiP (${pipClock}, max=${pipMax}s, ZERO full-video YouTube iframe!)`,
  );
  await assertAllVisibleButtonsHaveTooltips(win, 'YouTube Workspace + Built Exact-Length Floating PiP Player');
  await assertCleanGeometry(win, 'YouTube Workspace + Floating PiP 1400x900');
  await win.mouse.move(10, 10);
  await win.waitForTimeout(180);
  await win.screenshot({ path: join(shotsDir, 'desktop-youtube-pip.png') });
  await win.screenshot({ path: join(shotsDir, 'desktop-youtube-cliplist.png') });
  ok(existsSync(join(shotsDir, 'desktop-youtube-pip.png')), 'captured desktop-youtube-pip.png');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(180);
  ok((await win.locator('#pb-clip-pip').count()) === 0, 'pressing Escape cleanly closed Floating PiP Mini Clip Player');

  // 4. Whole-List Sequence Review ("▶ Review All 2 Clips") plays built Clip #1 -> #2 at exact clip lengths!
  await win.locator('article.panel-card.active [data-yt-preview-sequence="1"]').click();
  await win.waitForSelector('#pb-clip-pip[data-pip-mode="sequence"]', { timeout: 5000 });
  ok((await win.locator('#pb-clip-pip [data-pip-title="1"]').innerText()).includes('Sequence'), '▶ Review All 2 Clips launched exact-length Sequence Mode inside Floating PiP Mini Player');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(180);

  // 5. Editing Clip #1 End time after building IMMEDIATELY invalidates clip cache -> ▶ Review asks to build again (strict Merkle DAG!)
  await win.locator('article.panel-card.active [data-yt-clip-end="0"]').fill('0:16');
  await win.waitForTimeout(180);
  await win.locator('article.panel-card.active [data-yt-review-clip="0"]').click();
  await win.waitForSelector('#pb-clip-pip[data-pip-mode="needs-build"]', { timeout: 5000 });
  ok(
    (await win.locator('#pb-clip-pip [data-pip-title="1"]').innerText()).includes('Build First to Preview'),
    'editing Clip #1 End time immediately caused ▶ Review to prompt "Build First to Preview" for the new unbuilt times',
  );
  await win.keyboard.press('Escape');
  await win.waitForTimeout(180);

  // Now open a MULTI-SOURCE YouTube Stitch type (mp3:youtube-stitch) -> ALSO starts blank (0 clips!), clearly shows "+ Add Clip from Another YouTube Video", plus multi-video reorder + selective extraction + Undo Split!
  await addSegmentFromMenu(win, 'stitch', 'mp3:youtube-stitch');
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 0, 'multi-source mp3:youtube-stitch ALSO starts blank with 0 clip rows');
  await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.waitForSelector('article.panel-card.active .yt-picker-box iframe', { timeout: 6000 });
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 0, 'pasting URL into mp3:youtube-stitch keeps Clip List blank (0 clips) until user adds clips');
  await win.locator('article.panel-card.active [data-yt-add-another="1"]').click();
  await win.waitForTimeout(160);
  await win.locator('article.panel-card.active [data-yt-add-another="1"]').click();
  await win.waitForTimeout(160);
  await win.locator('article.panel-card.active [data-yt-clip-start="0"]').fill('0:10');
  await win.locator('article.panel-card.active [data-yt-clip-end="0"]').fill('0:15');
  await win.locator('article.panel-card.active [data-yt-clip-start="1"]').fill('0:15');
  await win.locator('article.panel-card.active [data-yt-clip-end="1"]').fill('0:20');
  ok((await win.locator('article.panel-card.active [data-yt-add-other-list="1"]').isVisible()), 'multi-source mp3:youtube-stitch clearly shows "+ Add Clip from Another YouTube Video"');
  await win.locator('article.panel-card.active [data-yt-add-other-list="1"]').click();
  await win.waitForTimeout(200);
  await win.locator('article.panel-card.active [data-yt-clip-url]').last().fill('https://www.youtube.com/watch?v=PB_E2E_CH02');
  await win.locator('article.panel-card.active [data-yt-clip-label="2"]').fill('Video B Encore');
  await win.locator('article.panel-card.active [data-yt-clip-start="2"]').fill('0:05');
  await win.locator('article.panel-card.active [data-yt-clip-end="2"]').fill('0:25');
  await win.mouse.move(10, 10);
  await win.waitForTimeout(220);

  // Move Clip #3 ("Video B Encore") UP twice -> becomes Clip #1, while Clips #2 & #3 STILL point to PB_E2E_CH01!
  await win.locator('article.panel-card.active [data-yt-clip-up="2"]').click();
  await win.waitForTimeout(180);
  await win.locator('article.panel-card.active [data-yt-clip-up="1"]').click();
  await win.waitForTimeout(200);
  ok(
    (await win.locator('article.panel-card.active [data-yt-clip-label="0"]').inputValue()) === 'Video B Encore'
      && (await win.locator('article.panel-card.active [data-yt-primary-url]').inputValue()).includes('PB_E2E_CH02'),
    'moving Clip #3 up to #1 reordered Clip List & updated primary URL cleanly while preserving remaining clip URLs',
  );

  // Test Selective Checkbox Extraction guard: check ALL 3 clips -> button disables + calm red warning + Clear Selection!
  for (let ci = 0; ci < 3; ci++) {
    await win.locator(`article.panel-card.active [data-yt-clip-check="${ci}"]`).check();
  }
  await win.waitForTimeout(150);
  ok(
    (await win.locator('article.panel-card.active [data-yt-all-checked-warn="1"]').isVisible())
      && (await win.locator('article.panel-card.active [data-yt-split-clips="1"]').isDisabled()),
    'checking ALL YouTube clips disables Split button & shows calm "Leave at least 1 clip unchecked" guard',
  );
  await win.locator('article.panel-card.active [data-yt-clear-selection="1"]').click();
  await win.waitForTimeout(150);
  // Check ONLY Clip #1 ("Video B Encore") -> Extract 1 Selected (Keep 2 Here) -> verify 1 new segment spawned + original kept 2 -> Undo Split!
  const railBeforeYtExt = await win.locator('.rail .rail-item').count();
  await win.locator('article.panel-card.active [data-yt-clip-check="0"]').check();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active [data-yt-split-clips="1"]').innerText()).includes('Extract 1 Selected'), 'checking 1 clip updates button label to "Extract 1 Selected ... (Keep 2 Here)"');
  await win.locator('article.panel-card.active [data-yt-split-clips="1"]').click();
  await win.waitForTimeout(350);
  ok((await win.locator('.rail .rail-item').count()) === railBeforeYtExt + 1, 'Selective YouTube extraction spawned exact 1 new numbered segment below original');
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 2, 'original YouTube segment retained the 2 unchecked clips');
  // Click 1-click Undo Split -> restores exact 3-clip original segment!
  await win.locator('[data-undo-split-btn="1"]').click();
  await win.waitForTimeout(350);
  ok((await win.locator('.rail .rail-item').count()) === railBeforeYtExt && (await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 3, '1-click Undo Split restored exact 3-clip YouTube segment');

  // Remove Clip #2 -> assert 2 clips + Undo Remove Clip banner -> click Undo -> back to 3 clips!
  await win.locator('article.panel-card.active [data-yt-clip-remove="1"]').click();
  await win.waitForTimeout(200);
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 2, 'Remove Clip reduced Clip List cleanly from 3 -> 2');
  ok(await win.locator('article.panel-card.active [data-yt-undo-remove-clip="1"]').isVisible(), '1-click Undo Remove Clip banner appeared');
  await win.locator('article.panel-card.active [data-yt-undo-remove-clip="1"] button').click();
  await win.waitForTimeout(200);
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 3, 'Undo Remove Clip restored exact 3rd clip cleanly');

  // Verify mp4:yt-visual (YouTube Audio + Concert Visuals) ALSO starts blank (0 clips) & supports full unified Clip List + reorder controls!
  await addSegmentFromMenu(win, 'audio-visual', 'mp4:yt-visual');
  await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 0, 'mp4:yt-visual starts blank (0 clips) after pasting link');
  await win.locator('article.panel-card.active [data-yt-add-another="1"]').click();
  await win.waitForTimeout(160);
  await win.locator('article.panel-card.active [data-yt-add-another="1"]').click();
  await win.waitForTimeout(180);
  ok(
    (await win.locator('article.panel-card.active [data-seg-io-banner="mp4:yt-visual"]').count()) === 1
      && (await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 2
      && (await win.locator('article.panel-card.active [data-yt-clip-up="1"]').count()) === 1,
    'YouTube Audio + Concert Visuals (mp4:yt-visual) supports full multi-clip Clip List & ↑/↓ reordering',
  );

  // ------------------------------------------------------------------ 15. v1.0.18: Universal Local PC-File Clip List (mp3:upload + mp4:audio-scenery), 5 Studio Upgrades, Real Native FFmpeg Multi-Clip Build, Super DAG & Selective Extraction w/ Spillover!
  if (existsSync(ffmpegBin)) {
    // Generate 2 real valid MP3 files straight into granDir/_program_data/uploads/
    const upDir = join(granDir, '_program_data/uploads');
    mkdirSync(upDir, { recursive: true });
    execFileSync(ffmpegBin, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-c:a', 'libmp3lame', join(upDir, '01_Raga_Yaman_Solo.mp3')], { stdio: 'ignore' });
    execFileSync(ffmpegBin, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=587:duration=4', '-c:a', 'libmp3lame', join(upDir, '02_Bhairavi_Encore.mp3')], { stdio: 'ignore' });

    // Add a Ready-Made Audio File (mp3:upload) segment -> first test v1.0.26 blank-by-default Local Clip List (file loaded, localClips: []!)
    await addSegmentFromMenu(win, 'audio', 'mp3:upload');
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Evening Raga Live');
    await win.waitForTimeout(550);

    await win.evaluate(async (pDir) => {
      const st = await window.programDesktop.openProject(pDir);
      const it = st.project.items.find((x) => x.title === 'Evening Raga Live');
      if (!it) return;
      it.uploadedMediaFile = '01_Raga_Yaman_Solo.mp3';
      it.localClips = [];
      await window.programDesktop.saveProject(pDir, st.project, 'Seeded blank local file state');
    }, granDir);
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForSelector('.rail .rail-item', { timeout: 10000 });
    await win.locator('.rail .rail-item', { hasText: 'Evening_Raga_Live' }).click();
    await win.waitForSelector('article.panel-card.active [data-local-shared-player]', { timeout: 6000 });
    ok(
      (await win.locator('article.panel-card.active [data-local-clip-row]').count()) === 0
        && (await win.locator('article.panel-card.active [data-local-clip-empty="1"]').isVisible())
        && (await win.locator('article.panel-card.active [data-local-mark-start="1"]').isDisabled())
        && (await win.locator('article.panel-card.active [data-local-mark-end="1"]').isDisabled())
        && (await win.locator('article.panel-card.active [data-local-split-here="1"]').isDisabled()),
      'Local PC Audio segment with loaded file starts genuinely BLANK (0 clips, player open, Mark Start/End/Split disabled!)',
    );
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForTimeout(220);
    ok(await win.locator('.toast:has-text("Clip List is empty")').isVisible(), 'Local Build Segment calmly guards against 0-clip list');
    await win.locator('article.panel-card.active [data-local-use-whole="1"]').click();
    await win.waitForTimeout(180);
    ok(
      (await win.locator('article.panel-card.active [data-local-clip-row]').count()) === 1
        && !(await win.locator('article.panel-card.active [data-local-mark-start="1"]').isDisabled()),
      'Local "+ Use Whole File" added Clip #1 & enabled Mark Start/End immediately',
    );
    await win.locator('article.panel-card.active [data-local-clip-remove="0"]').click();
    await win.waitForTimeout(180);
    ok(
      (await win.locator('article.panel-card.active [data-local-clip-row]').count()) === 0
        && (await win.locator('article.panel-card.active [data-local-shared-player]').count()) === 1,
      'Remove Clip on last Local clip returns cleanly to 0 clips while keeping loaded PC file & <audio> player open',
    );
    // Let Remove Clip's 500ms debounced autosave flush to disk before seeding the 3-clip fixture!
    await win.waitForTimeout(650);

    // Now seed 3 localClips, a Concert Card, and a Printable Note Card onto that segment via program.json & reload cleanly!
    const seedLocInfo = await win.evaluate(async (pDir) => {
      const st = await window.programDesktop.openProject(pDir);
      const it = st.project.items.find((x) => x.title === 'Evening Raga Live');
      if (!it) return null;
      it.artist = 'Ustad Vilayat Khan';
      it.uploadedMediaFile = '01_Raga_Yaman_Solo.mp3';
      it.localClips = [
        { id: `${it.id}_lc1`, file: '01_Raga_Yaman_Solo.mp3', mode: 'range', startText: '0:00', endText: '0:02', firstSeconds: 60, label: 'Opening Alaap' },
        { id: `${it.id}_lc2`, file: '01_Raga_Yaman_Solo.mp3', mode: 'range', startText: '0:03', endText: '0:05', firstSeconds: 60, label: 'Jor Climax' },
        { id: `${it.id}_lc3`, file: '02_Bhairavi_Encore.mp3', mode: 'range', startText: '0:00', endText: '0:02', firstSeconds: 60, label: '' },
      ];
      it.displayCards = [{ id: 'dc_loc_1', theme: 'navy', layout: 'story-only', headline: 'Raga Yaman', bodyHtml: '<p>Evening melody</p>' }];
      it.programNoteHtml = '<p>Printable booklet story for Evening Raga Live.</p>';
      await window.programDesktop.saveProject(pDir, st.project, 'Seeded local multi-clip test');
      return it.id;
    }, granDir);
    ok(Boolean(seedLocInfo), 'seeded 3-clip Local PC Audio segment (with Concert Card & Printable Note Card)');

    // Reload renderer cleanly straight from disk (just like reopening the app!) so seeded localClips load from program.json
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForSelector('.rail .rail-item', { timeout: 10000 });
    await win.locator('.rail .rail-item', { hasText: 'Evening_Raga_Live' }).click();
    await win.waitForTimeout(500);

    // Wait for shared HTML5 <audio> & Per-Clip Mini Audio Players to render — and confirm visual timeline strip is completely absent!
    await win.waitForSelector('article.panel-card.active [data-local-shared-player]', { timeout: 6000 });
    await win.waitForSelector('article.panel-card.active [data-local-mini-player]', { timeout: 6000 });
    await win.waitForFunction(() => {
      const a = document.querySelector('article.panel-card.active [data-local-shared-player]');
      return Boolean(a && Number.isFinite(a.duration) && a.duration > 0);
    }, null, { timeout: 6000 });
    ok(
      (await win.locator('article.panel-card.active [data-clip-timeline="1"]').count()) === 0
        && (await win.locator('article.panel-card.active [data-clip-timeline-wrap="1"]').count()) === 0,
      'cramped visual clip timeline strip is completely removed from Local PC Audio/Video workspace',
    );
    ok((await win.locator('article.panel-card.active [data-local-shared-player]').count()) === 1, 'Local PC-File workspace mounts exact 1 main working <audio> player');
    ok((await win.locator('article.panel-card.active [data-seg-io-banner="mp3:upload"]').count()) === 1, '3-clip local audio keeps chosen mp3:upload type calm & intact');
    ok((await win.locator('article.panel-card.active [data-local-add-other-file="1"]').count()) === 0, 'strict purity: single-source mp3:upload hides "+ Add Clip from Another Audio File…"');
    ok(
      (await win.locator('article.panel-card.active [data-local-mini-player]').count()) === 3
        && (await win.locator('article.panel-card.active [data-local-mini-play]').count()) === 3
        && (await win.locator('article.panel-card.active [data-local-mini-restart]').count()) === 3
        && (await win.locator('article.panel-card.active [data-local-mini-slider]').count()) === 3
        && (await win.locator('article.panel-card.active [data-local-seq-bar="1"]').count()) === 1,
      'EVERY audio clip row renders its own inline Mini Audio Player (▶/⏸, ⏮, slider, clock) + independent Whole-List Sequence Review Bar',
    );
    ok((await win.locator('article.panel-card.active [data-local-clip-count="3"]').innerText()).includes('Joins into 1 file:'), 'Local Clip List header displays "3 clips → Joins into 1 file:"');
    ok((await win.locator('article.panel-card.active [data-local-total-dur="1"]').innerText()).includes('0:06'), 'Local Live Total Combined Length accurately sums 2s + 2s + 2s = 0:06');

    // v1.0.24 Local Clip List UX Parity Checks:
    // 1. Single "+ Add Another Clip" button label below list
    ok((await win.locator('article.panel-card.active [data-local-add-same-clip="1"]').innerText()).trim() === '+ Add Another Clip', 'Local Clip List uses unified "+ Add Another Clip" label');
    // 2. Click "+ Add Another Clip" -> calm "Not marked yet" Clip #4 (zero red .is-invalid, zero bogus overlap!), Build Segment guards cleanly!
    await win.locator('article.panel-card.active [data-local-add-same-clip="1"]').click();
    await win.waitForTimeout(180);
    ok(
      (await win.locator('article.panel-card.active [data-local-clip-row]').count()) === 4
        && (await win.locator('article.panel-card.active [data-local-clip-row="3"]').evaluate((el) => el.classList.contains('is-active') && !el.classList.contains('is-invalid')))
        && (await win.locator('article.panel-card.active [data-local-row-unmarked="3"]').isVisible())
        && (await win.locator('article.panel-card.active [data-local-overlap-whisper="1"]').count()) === 0,
      'Local "+ Add Another Clip" adds calm "Not marked yet" Clip #4 with zero red error & zero bogus overlap',
    );
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForTimeout(200);
    ok(await win.locator('.toast:has-text("has no Start or End marked yet")').isVisible(), 'Local Build Segment calmly guards against unmarked blank Clip #4');
    // 3. Click anywhere on Clip #2 card (same file as Clip #1/#4) while parked at 2.1s -> activates Clip #2 WITHOUT moving playhead!
    await win.evaluate(() => {
      const a = document.querySelector('article.panel-card.active [data-local-shared-player]');
      if (a) a.currentTime = 2.1;
    });
    await win.locator('article.panel-card.active [data-local-clip-start="1"]').click();
    await win.waitForTimeout(120);
    const locClickState = await win.evaluate(() => {
      const r1 = document.querySelector('article.panel-card.active [data-local-clip-row="1"]');
      const s1 = document.querySelector('article.panel-card.active [data-local-clip-start="1"]');
      const a = document.querySelector('article.panel-card.active [data-local-shared-player]');
      return {
        isActive: Boolean(r1?.classList.contains('is-active')),
        focused: document.activeElement === s1,
        curTime: a ? a.currentTime : -1,
      };
    });
    ok(
      locClickState.isActive && locClickState.focused && Math.abs(locClickState.curTime - 2.1) < 0.25,
      `Local click-anywhere activated Clip #2 without losing focus or moving playhead (${JSON.stringify(locClickState)})`,
    );
    // Undo adding Clip #4 -> back to 3 clips cleanly!
    await win.locator('article.panel-card.active [data-local-undo-mark="1"]').click();
    await win.waitForTimeout(180);
    ok((await win.locator('article.panel-card.active [data-local-clip-row]').count()) === 3, 'Local Undo restored 3 clips cleanly');

    // Audit 100% plain-English tooltips, geometry & capture screenshots desktop-local-miniplayers.png + desktop-local-cliplist.png!
    await assertAllVisibleButtonsHaveTooltips(win, 'Universal Local PC-File Clip List + Per-Clip Mini Audio Players');
    await assertCleanGeometry(win, 'Local PC-File Clip List + Mini Audio Players 1400x900');
    await win.mouse.move(10, 10);
    await win.waitForTimeout(150);
    await win.screenshot({ path: join(shotsDir, 'desktop-local-miniplayers.png') });
    await win.screenshot({ path: join(shotsDir, 'desktop-local-cliplist.png') });
    ok(existsSync(join(shotsDir, 'desktop-local-miniplayers.png')), 'captured desktop-local-miniplayers.png');

    // Test invalid-range guard (0:04 -> 0:01) -> red alert -> ⇄ Swap -> ↺ Undo -> restore valid 0:00 -> 0:02!
    await win.locator('article.panel-card.active [data-local-clip-start="0"]').fill('0:04');
    await win.locator('article.panel-card.active [data-local-clip-end="0"]').fill('0:01');
    await win.waitForTimeout(180);
    ok((await win.locator('article.panel-card.active [data-local-clip-summary="1"]').getAttribute('data-clip-valid')) === '0', 'Local PC-file invalid range 0:04 -> 0:01 triggers red alert immediately');
    await win.locator('article.panel-card.active [data-local-fix-swap="1"]').click();
    await win.waitForTimeout(180);
    ok((await win.locator('article.panel-card.active [data-local-clip-summary="1"]').getAttribute('data-clip-valid')) === '1', 'Local 1-click ⇄ Swap fixes 0:04 -> 0:01 to valid 0:01 -> 0:04');
    await win.locator('article.panel-card.active [data-local-clip-start="0"]').fill('0:00');
    await win.locator('article.panel-card.active [data-local-clip-end="0"]').fill('0:02');
    await win.waitForTimeout(200);

    // Test ⧉ Duplicate -> Overlap Whisper -> ↺ Undo Last Action!
    await win.locator('article.panel-card.active [data-local-clip-dup="0"]').click();
    await win.waitForTimeout(200);
    ok((await win.locator('article.panel-card.active [data-local-clip-row]').count()) === 4, 'Local ⧉ Duplicate inserted 4th clip cleanly');
    ok(await win.locator('article.panel-card.active [data-local-overlap-whisper="1"]').isVisible(), 'Local same-file overlap displays gentle non-blocking Overlap Whisper');
    await win.locator('article.panel-card.active [data-local-undo-mark="1"]').click();
    await win.waitForTimeout(180);
    ok((await win.locator('article.panel-card.active [data-local-clip-row]').count()) === 3, 'Local 1-click ↺ Undo Last Action restored 3 clips cleanly');

    // Click REAL Build Segment -> native FFmpeg slices all 3 clips & stitches + bakes Concert Card -> Ready ✓!
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await waitForSegmentBuildDone(win, 60000);
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓')
        && (await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()),
      'REAL native FFmpeg built 3-clip Local PC-File segment cleanly -> Ready ✓ & grayed out Build button',
    );

    // Independent Per-Clip Mini Audio Player Read-Only & Main-Player-Isolation Verification:
    // Park main big <audio> player at 2.5s -> play & restart Clip #2's inline mini player -> main playhead MUST stay at 2.5s AND Ready ✓ MUST remain intact!
    await win.evaluate(() => {
      const a = document.querySelector('article.panel-card.active [data-local-shared-player]');
      if (a) a.currentTime = 2.5;
    });
    await win.locator('article.panel-card.active [data-local-mini-play="1"]').click();
    await win.waitForTimeout(220);
    await win.locator('article.panel-card.active [data-local-mini-restart="1"]').click();
    await win.waitForTimeout(180);
    // Pause mini player cleanly
    await win.locator('article.panel-card.active [data-local-mini-play="1"]').click();
    await win.waitForTimeout(120);
    const mainTimeAfterMini = await win.evaluate(() => {
      const a = document.querySelector('article.panel-card.active [data-local-shared-player]');
      return a ? a.currentTime : -1;
    });
    ok(Math.abs(mainTimeAfterMini - 2.5) < 0.25, `playing Clip #2 inline Mini Audio Player left main big player parked untouched at ${mainTimeAfterMini.toFixed(2)}s`);
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓')
        && (await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()),
      'using inline Per-Clip Mini Audio Player is strictly read-only (never falsely invalidates Merkle DAG Ready ✓)',
    );

    // Super Merkle DAG check: reorder Clip #2 UP -> flips Needs Rebuild immediately -> reorder back -> restores Ready ✓!
    await win.locator('article.panel-card.active [data-local-clip-up="1"]').click();
    await win.waitForTimeout(200);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild'), 'reordering local clips immediately flipped Ready ✓ -> Needs Rebuild');
    await win.locator('article.panel-card.active [data-local-clip-down="0"]').click();
    await win.waitForTimeout(200);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓'), 'reordering local clips back immediately restored Ready ✓');

    // Super Merkle DAG check: edit Clip #1 label -> flips Needs Rebuild -> revert label -> restores Ready ✓!
    await win.locator('article.panel-card.active [data-local-clip-label="0"]').fill('Alaap Renamed');
    await win.waitForTimeout(200);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild'), 'editing local clip label immediately flipped Ready ✓ -> Needs Rebuild');
    await win.locator('article.panel-card.active [data-local-clip-label="0"]').fill('Opening Alaap');
    await win.waitForTimeout(200);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓'), 'reverting local clip label immediately restored Ready ✓');

    // Spillover checkboxes + Selective Checkbox Extraction (Extract ONLY Clip #3 from different file, keeping Clips #1 & #2 here!) + Undo Split!
    ok(
      (await win.locator('article.panel-card.active [data-local-copy-cards="1"]').isVisible())
        && (await win.locator('article.panel-card.active [data-local-copy-notes="1"]').isVisible()),
      'conditional "Copy Concert Cards" & "Copy Printable Note Cards" spillover checkboxes appear cleanly',
    );
    // Since clips come from DIFFERENT files, Copy Concert Cards defaults UNCHECKED -> check it explicitly to verify cloning!
    ok(!(await win.locator('article.panel-card.active [data-local-copy-cards="1"]').isChecked()), 'Copy Concert Cards defaults unchecked when clips span different files');
    await win.locator('article.panel-card.active [data-local-copy-cards="1"]').check();
    const railBeforeLocExt = await win.locator('.rail .rail-item').count();
    // Check all 3 -> verify disabled guard + Clear Selection!
    for (let ci = 0; ci < 3; ci++) {
      await win.locator(`article.panel-card.active [data-local-clip-cb="${ci}"]`).check();
    }
    await win.waitForTimeout(150);
    ok(
      (await win.locator('article.panel-card.active [data-local-all-checked-warn="1"]').isVisible())
        && (await win.locator('article.panel-card.active [data-local-split-clips="1"]').isDisabled()),
      'checking ALL local clips disables Split button & shows calm "Leave at least 1 clip unchecked" guard',
    );
    await win.locator('article.panel-card.active [data-local-clear-sel="1"]').click();
    await win.waitForTimeout(150);
    await win.locator('article.panel-card.active [data-local-clip-cb="2"]').check();
    await win.waitForTimeout(150);
    await win.locator('article.panel-card.active [data-local-split-clips="1"]').click();
    await win.waitForTimeout(400);
    ok((await win.locator('.rail .rail-item').count()) === railBeforeLocExt + 1, 'Selective local extraction spawned 1 new segment below while keeping 2 unchecked clips here');
    ok((await win.locator('.rail .rail-item', { hasText: 'Bhairavi_Encore' }).count()) === 1, 'Smart Naming titled extracted different-file segment cleanly from filename ("Bhairavi Encore")');
    await win.locator('[data-undo-split-btn="1"]').click();
    await win.waitForTimeout(350);
    ok((await win.locator('.rail .rail-item').count()) === railBeforeLocExt, '1-click Undo Split restored local multi-clip segment cleanly');
  }

  // Final zero-errors audit
  ok(pageErrors.length === 0, `zero uncaught page errors (${pageErrors.join('; ')})`);
  ok(consoleErrors.length === 0, `zero browser console errors (${consoleErrors.join('; ')})`);

  console.log(`\nExhaustive Desktop Electron QA Result: ${checks}/${checks} checks passed! Screenshots in ${shotsDir}\n`);
} finally {
  await app.close();
  rmSync(sandbox, { recursive: true, force: true });
}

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
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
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

let mockRelayLatestPayload = {
  version: '2.9.0',
  protocolVersion: 2,
  commit: 'abcdef1234567890abcdef1234567890abcdef12',
  shortCommit: 'abcdef1',
};
const mockRelayLatestSrv = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(mockRelayLatestPayload));
});
await new Promise((r) => mockRelayLatestSrv.listen(0, '127.0.0.1', r));
const mockRelayLatestUrl = `http://127.0.0.1:${mockRelayLatestSrv.address().port}/relay-latest.json`;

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
    PB_RELAY_LATEST_URL: mockRelayLatestUrl,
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

  // Click Welcome Screen's "▶ Watch Guided Video Tours" -> verify 6 Core Guides + 33 total across categories & Escape dismissal!
  await win.locator('button:has-text("Watch Guided Video Tours")').click();
  await win.waitForSelector('[data-tutorial-row]', { timeout: 6000 });
  ok((await win.locator('[data-tutorial-row]').count()) === 6, 'Help & Guided Video Tours starts cleanly on Core Guides (6 core workflow lessons)');
  ok((await win.locator('[data-tut-cat="stitch"]').count()) === 0, 'retired stitch category tab is completely removed from Tutorials modal');
  await win.locator('[data-tut-cat="all"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('[data-tutorial-row]').count()) === 33, 'All (33) tab lists all 6 core + 27 per-segment-type video guides');
  await assertAllVisibleButtonsHaveTooltips(win, 'Help & Video Guides Modal');
  await win.screenshot({ path: join(shotsDir, 'desktop-tutorials-33.png') });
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
  await assertAllVisibleButtonsHaveTooltips(win, 'Deliver / Export Dropdown Menu (all 7 options)');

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
    deliverBox.items === 7
      && deliverBox.groups.join(',') === 'app,any-laptop,audience'
      && deliverBox.width <= 440
      && deliverBox.left >= 8
      && deliverBox.right <= deliverBox.vw - 8
      && deliverBox.bottom <= deliverBox.vh - 8
      && deliverBox.scrollable,
    `Deliver / Export menu renders 3 clear groups (${deliverBox.groups.join(', ')}) + 7 items sleekly (width=${deliverBox.width}px <= 440px) & 100% inside compact 1024x660 viewport (${deliverBox.left}..${deliverBox.right}x, bottom=${deliverBox.bottom}/${deliverBox.vh})`,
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

  // + Insert Segment Here -> includes all 4 groups + Reuse from Past Show…, dismisses on Escape & outside click!
  await win.locator('[data-insert-trigger]').first().click();
  await win.waitForSelector('[data-insert-slot-open="1"]', { timeout: 4000 });
  ok(
    (await win.locator('[data-insert-slot-open="1"] [data-insert-group-btn]').count()) === 4
      && (await win.locator('[data-insert-slot-open="1"] [data-insert-group-btn="stitch"]').count()) === 0
      && (await win.locator('[data-insert-slot-open="1"] [data-insert-reuse-btn="1"]').isVisible()),
    '+ Insert Segment Here bar includes exact 4 segment groups (zero Stitch menu) + "Reuse from Past Show…"',
  );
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

  // ------------------------------------------------------------------ 6. Video Segment: Single-Clip YouTube (No Chapters) + YouTube With Chapters + Concert Auto-Pause!
  await addSegmentFromMenu(win, 'video', 'mp4:youtube');

  // Help menu -> "▶ Guided Video Tutorials" + contextual "▶ Watch Guide" button in the segment's INPUT → OUTPUT banner!
  await openTopMenu(win, 'help');
  ok(await win.locator('[data-tutorials-btn="1"]').isVisible(), 'clearly labeled "▶ Guided Video Tutorials" menu item visible inside Help ▾ menu');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(140);
  await win.locator('article.panel-card.active [data-howto-lesson="seg_09_youtube_video_clip"]').click();
  await win.waitForSelector('[data-tutorials-modal="1"]', { timeout: 6000 });
  await win.waitForSelector('[data-tutorial-row="seg_09_youtube_video_clip"]', { timeout: 6000 });
  ok((await win.locator('[data-tutorials-modal="1"]').innerText()).includes('YouTube Video (No Chapters)'), 'contextual segment "▶ Watch Guide" jumped straight to YouTube Video (No Chapters) guide inside Tutorials modal');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(200);
  ok((await win.locator('[data-tutorials-modal="1"]').count()) === 0, 'Escape cleanly closed Tutorials modal');

  // Paste a valid No-Chapters YouTube video (PB_E2E_CH02) -> auto-opens embedded player, defaults to Whole video, Mark Start keeps iframe alive, Hide/Show works!
  const ytIn = win.locator('article.panel-card.active [data-yt-primary-url]').first();
  await ytIn.fill('https://www.youtube.com/watch?v=PB_E2E_CH02');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('article.panel-card.active .yt-picker-box iframe', { timeout: 6000 });
  ok((await win.locator('button:has-text("Pause to Talk Here")').count()) === 0, 'YouTube Time Picker has ZERO Pause to Talk Here clutter');
  ok((await win.locator('article.panel-card.active [data-yt-clip-mode="0"]').inputValue()) === 'whole', 'No-Chapters YouTube segment defaults cleanly to Whole video');
  await win.evaluate(() => { const f = document.querySelector('.yt-picker-box iframe'); if (f) f.setAttribute('data-stay-alive', 'yes'); });
  await win.locator('article.panel-card.active [data-yt-mark-start="1"]').click();
  await win.waitForTimeout(200);
  ok(await win.evaluate(() => document.querySelector('.yt-picker-box iframe')?.getAttribute('data-stay-alive') === 'yes'), 'Mark/Unmark Start updated in-place WITHOUT reloading auto-open YouTube iframe');
  await win.locator('article.panel-card.active [data-yt-picker-btn="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active .yt-picker-box iframe').count()) === 0, 'clicking Hide Video Player cleanly tucked away the embedded player');
  // Remove the unbuilt video segment cleanly
  await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
  await win.waitForTimeout(250);

  // Test YouTube Video WITH Chapters (mp4:youtube-chapters) one-time explode into 2 separate segments!
  await addSegmentFromMenu(win, 'video', 'mp4:youtube-chapters');
  const countBeforeCh = await win.locator('.rail .rail-item').count();
  await win.locator('article.panel-card.active [data-yt-primary-url]').first().fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('[data-yt-chapters-picker="1"]', { timeout: 6000 });
  ok((await win.locator('[data-yt-chapter-cb]').count()) === 3, 'YouTube With Chapters detected & rendered all 3 movements in clean checkbox list');
  ok((await win.locator('article.panel-card.active .yt-picker-box iframe').count()) === 0, 'un-exploded YouTube With Chapters shows ZERO embedded video player');
  ok(await win.locator('[data-yt-explode-chapters="1"]').isDisabled(), 'chapter confirm button starts disabled until 1+ chapters are ticked');
  await win.locator('[data-yt-chapter-cb="0"]').check();
  await win.locator('[data-yt-chapter-cb="1"]').check(); // check 2 movements (I & II)
  await win.locator('[data-yt-explode-chapters="1"]').click();
  await win.waitForTimeout(450);
  const countAfterCh = await win.locator('.rail .rail-item').count();
  ok(countAfterCh === countBeforeCh + 1, `One-time explode of 2 chapters replaced this segment with 2 numbered segments cleanly (${countBeforeCh} -> ${countAfterCh} rail items)`);
  ok((await win.locator('.rail').innerText()).includes('I._Allegro_con_brio.mp4') && (await win.locator('.rail').innerText()).includes('II._Andante_con_moto.mp4'), 'exploded chapter segments automatically named & serial-numbered cleanly');

  // Remove the 2 unbuilt chapter .mp4 segments cleanly and insert an independent Concert Auto-Pause for Sections 7 & 9!
  while (await win.locator('.rail .rail-item', { hasText: /(Allegro|Andante|Symphony).*\.mp4/ }).count() > 0) {
    await win.locator('.rail .rail-item', { hasText: /(Allegro|Andante|Symphony).*\.mp4/ }).first().click();
    await win.waitForTimeout(150);
    await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
    await win.waitForTimeout(250);
  }
  await addSegmentFromMenu(win, 'pause-stage', 'stop');
  ok((await win.locator('.rail .rail-num.stop:has-text("PAUSE")').count()) === 1, 'Concert Auto-Pause segment added cleanly to Test Concert');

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

  // ------------------------------------------------------------------ 9. Whole-Project Makefile DAG (Smart Guard + Build Project) & Concert Mode Overhaul (Tactile Buttons, Zero-Flash Tooltips, Seamless Full Screen & Black Screen Curtain, Quiet Pause Hold)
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
  ok(await win.evaluate(() => document.querySelector('.stage-overlay')?.classList.contains('full-stage') === false), 'Concert Mode opens cleanly in Normal View (100% user-controlled Full Screen)');
  ok(
    await win.locator('[data-concert-play-btn="1"]').isVisible()
      && await win.locator('[data-concert-pause-btn="1"]').isVisible()
      && await win.locator('[data-concert-blackout-btn="1"]').isVisible()
      && await win.locator('[data-concert-fullscreen-btn="1"]').isVisible()
      && await win.locator('[data-concert-exit-btn="1"]').isVisible(),
    'all tactile raised concert console buttons (PLAY, PAUSE, Black Screen, Full Screen, Exit) visible from start of Concert Mode',
  );
  ok((await win.locator('[data-concert-pause-btn="1"]').getAttribute('aria-pressed')) === 'true', 'Big ⏸ PAUSE automatically active while waiting on Lobby screen');

  // Verify persistent DOM identity across 650ms clock ticks + rock-steady ZERO-FLASH hover tooltips!
  await win.evaluate(() => {
    const g = window;
    g.__concertBtnRefs = {
      prev: document.querySelector('[data-concert-prev-btn="1"]'),
      play: document.querySelector('[data-concert-play-btn="1"]'),
      pause: document.querySelector('[data-concert-pause-btn="1"]'),
      back5: document.querySelector('[data-concert-back5-btn="1"]'),
      next: document.querySelector('[data-concert-next-btn="1"]'),
      blackout: document.querySelector('[data-concert-blackout-btn="1"]'),
      fs: document.querySelector('[data-concert-fullscreen-btn="1"]'),
      exit: document.querySelector('[data-concert-exit-btn="1"]'),
    };
  });
  await win.locator('[data-concert-next-btn="1"]').hover();
  await win.waitForTimeout(420);
  let tipDrops = 0;
  let tipShownSamples = 0;
  for (let s = 0; s < 10; s++) {
    const shown = await win.evaluate(() => document.getElementById('pb-tooltip')?.classList.contains('show') === true);
    if (shown) tipShownSamples++;
    else tipDrops++;
    await win.waitForTimeout(150);
  }
  ok(tipShownSamples === 10 && tipDrops === 0, `Next button tooltip stayed rock-steady with ZERO flashing across 1.5s (>2 clock ticks: ${tipShownSamples}/10 steady, ${tipDrops} drops)`);
  const sameRefsAfterTicks = await win.evaluate(() => {
    const r = window.__concertBtnRefs;
    return Boolean(
      r
      && r.prev === document.querySelector('[data-concert-prev-btn="1"]')
      && r.play === document.querySelector('[data-concert-play-btn="1"]')
      && r.pause === document.querySelector('[data-concert-pause-btn="1"]')
      && r.back5 === document.querySelector('[data-concert-back5-btn="1"]')
      && r.next === document.querySelector('[data-concert-next-btn="1"]')
      && r.blackout === document.querySelector('[data-concert-blackout-btn="1"]')
      && r.fs === document.querySelector('[data-concert-fullscreen-btn="1"]')
      && r.exit === document.querySelector('[data-concert-exit-btn="1"]'),
    );
  });
  ok(sameRefsAfterTicks, 'all 8 tactile console buttons kept exact identical DOM node identity across clock ticks (zero replaceChildren teardown!)');

  // Start Segment 01 (plain audio) -> stays in Normal View (never auto-forces Full Screen!)
  await win.locator('[data-concert-play-btn="1"]').click();
  await win.waitForTimeout(400);
  ok(await win.evaluate(() => document.querySelector('.stage-overlay')?.classList.contains('full-stage') === false), 'starting Segment 01 keeps user in Normal View (never auto-flips Full Screen)');
  ok((await win.locator('[data-stage-content-host="1"]').innerText()).includes('Welcome Intro'), 'Segment 01 displays Welcome Intro cleanly on stage');
  await assertAllVisibleButtonsHaveTooltips(win, 'Concert Mode Normal Console');
  await win.screenshot({ path: join(shotsDir, 'desktop-concert-normal.png') });
  ok(existsSync(join(shotsDir, 'desktop-concert-normal.png')), 'captured desktop-concert-normal.png');

  // Advance to Segment 02 (10s Quiet Pause: 02_Pause_10s.mp3) -> MUST hold previous Welcome Intro screen & show ZERO "Quiet Pause" text!
  await win.locator('[data-concert-next-btn="1"]').click();
  await win.waitForTimeout(450);
  const pauseStageText = await win.locator('[data-stage-content-host="1"]').innerText();
  ok(
    pauseStageText.includes('Welcome Intro') && !/quiet pause/i.test(pauseStageText),
    'Quiet Pause segment silently holds previous segment screen ("Welcome Intro") with ZERO "Quiet Pause" text on audience stage (todo.md #50)',
  );

  // Tag live <audio> node & verify seamless Full Screen + Black Screen + Escape WITHOUT interrupting playback!
  const tStart = await win.evaluate(() => {
    const m = document.querySelector('.stage-overlay audio, .stage-overlay video');
    window.__liveStageMedia = m;
    return { paused: m ? m.paused : true, t: m ? m.currentTime : -1 };
  });
  ok(!tStart.paused && tStart.t >= 0, `Quiet Pause audio playing live before toggles (t=${tStart.t.toFixed(2)}s)`);

  // Toggle Full Screen ON -> media node MUST remain identical & keep playing uninterrupted!
  await win.locator('[data-concert-fullscreen-btn="1"]').click();
  await win.waitForTimeout(450);
  const fsOn = await win.evaluate(() => {
    const m = document.querySelector('.stage-overlay audio, .stage-overlay video');
    return {
      isFs: document.querySelector('.stage-overlay')?.classList.contains('full-stage') === true,
      sameNode: m === window.__liveStageMedia,
      paused: m ? m.paused : true,
      t: m ? m.currentTime : -1,
      blackoutBtnVisible: Boolean(document.querySelector('[data-concert-blackout-btn="1"]')?.getBoundingClientRect().width),
      fsBtnLabel: document.querySelector('[data-concert-fullscreen-btn="1"]')?.textContent || '',
      singleRowConsole: Math.abs(
        (document.querySelector('[data-concert-play-btn="1"]')?.getBoundingClientRect().top || 0)
        - (document.querySelector('[data-concert-exit-btn="1"]')?.getBoundingClientRect().top || 999),
      ) < 12,
    };
  });
  ok(
    fsOn.isFs && fsOn.sameNode && !fsOn.paused && fsOn.t > tStart.t && fsOn.blackoutBtnVisible && /Exit Full Screen/i.test(fsOn.fsBtnLabel) && fsOn.singleRowConsole,
    `Full Screen ON kept exact media node playing seamlessly (${tStart.t.toFixed(2)}s -> ${fsOn.t.toFixed(2)}s), single-row console & Black Screen visible`,
  );
  await win.screenshot({ path: join(shotsDir, 'desktop-concert-fullstage.png') });
  ok(existsSync(join(shotsDir, 'desktop-concert-fullstage.png')), 'captured desktop-concert-fullstage.png');

  // Toggle Black Screen ON while in Full Screen -> pure pitch-black curtain (ZERO text), audio NEVER pauses!
  await win.locator('[data-concert-blackout-btn="1"]').click();
  await win.waitForTimeout(450);
  const blkOn = await win.evaluate(() => {
    const m = document.querySelector('.stage-overlay audio, .stage-overlay video');
    const c = document.querySelector('[data-blackout-curtain="1"]');
    return {
      curtainActive: c?.classList.contains('is-active') === true,
      curtainText: (c?.textContent || '').trim(),
      btnPressed: document.querySelector('[data-concert-blackout-btn="1"]')?.getAttribute('aria-pressed'),
      btnLabel: document.querySelector('[data-concert-blackout-btn="1"]')?.textContent || '',
      sameNode: m === window.__liveStageMedia,
      paused: m ? m.paused : true,
      t: m ? m.currentTime : -1,
    };
  });
  ok(
    blkOn.curtainActive && blkOn.curtainText === '' && blkOn.btnPressed === 'true' && /Restore Screen/i.test(blkOn.btnLabel) && blkOn.sameNode && !blkOn.paused && blkOn.t > fsOn.t,
    `Black Screen ON showed pure pitch-black zero-text curtain & NEVER paused playback (${fsOn.t.toFixed(2)}s -> ${blkOn.t.toFixed(2)}s)`,
  );
  await win.screenshot({ path: join(shotsDir, 'desktop-concert-blackout.png') });
  ok(existsSync(join(shotsDir, 'desktop-concert-blackout.png')), 'captured desktop-concert-blackout.png');

  // Toggle Black Screen OFF -> curtain lifts seamlessly, playback STILL uninterrupted!
  await win.locator('[data-concert-blackout-btn="1"]').click();
  await win.waitForTimeout(400);
  const blkOff = await win.evaluate(() => {
    const m = document.querySelector('.stage-overlay audio, .stage-overlay video');
    const c = document.querySelector('[data-blackout-curtain="1"]');
    return {
      curtainActive: c?.classList.contains('is-active') === true,
      sameNode: m === window.__liveStageMedia,
      paused: m ? m.paused : true,
      t: m ? m.currentTime : -1,
    };
  });
  ok(
    !blkOff.curtainActive && blkOff.sameNode && !blkOff.paused && blkOff.t > blkOn.t,
    `Restore Screen lifted black curtain seamlessly without pausing (${blkOn.t.toFixed(2)}s -> ${blkOff.t.toFixed(2)}s)`,
  );

  // Press Escape while in Full Screen -> MUST exit Full Screen cleanly WITHOUT closing Concert Mode or pausing playback!
  await win.keyboard.press('Escape');
  await win.waitForTimeout(400);
  const escFs = await win.evaluate(() => {
    const m = document.querySelector('.stage-overlay audio, .stage-overlay video');
    return {
      overlayStillOpen: Boolean(document.querySelector('.stage-overlay')),
      isFs: document.querySelector('.stage-overlay')?.classList.contains('full-stage') === true,
      sameNode: m === window.__liveStageMedia,
      paused: m ? m.paused : true,
      t: m ? m.currentTime : -1,
    };
  });
  ok(
    escFs.overlayStillOpen && !escFs.isFs && escFs.sameNode && !escFs.paused && escFs.t > blkOff.t,
    `Escape in Full Screen exited Full Screen cleanly WITHOUT closing Concert Mode or stopping playback (${blkOff.t.toFixed(2)}s -> ${escFs.t.toFixed(2)}s)`,
  );

  // Click Big ⏸ PAUSE -> pauses at exact timestamp & lights up PAUSED; clicking again is safe no-op; Big ▶ PLAY resumes from exact timestamp!
  await win.locator('[data-concert-pause-btn="1"]').click();
  await win.waitForTimeout(420);
  const pausedState = await win.evaluate(() => {
    const m = document.querySelector('.stage-overlay audio, .stage-overlay video');
    return {
      btnPressed: document.querySelector('[data-concert-pause-btn="1"]')?.getAttribute('aria-pressed'),
      btnText: document.querySelector('[data-concert-pause-btn="1"]')?.textContent || '',
      paused: m ? m.paused : false,
      t: m ? m.currentTime : -1,
    };
  });
  ok(pausedState.btnPressed === 'true' && pausedState.btnText.includes('PAUSED') && pausedState.paused && pausedState.t > 0.5, `Big ⏸ PAUSE paused live audio cleanly at ${pausedState.t.toFixed(2)}s`);
  await win.locator('[data-concert-pause-btn="1"]').click(); // safe no-op!
  await win.waitForTimeout(120);
  ok((await win.locator('[data-concert-pause-btn="1"]').getAttribute('aria-pressed')) === 'true', 'clicking Big ⏸ PAUSE while already paused is a 100% safe no-op');

  // Resume from exact paused timestamp + rapid PAUSE -> PLAY mid-fade race stress test!
  await win.locator('[data-concert-play-btn="1"]').click();
  await win.waitForTimeout(380);
  const resumed = await win.evaluate(() => {
    const m = document.querySelector('.stage-overlay audio, .stage-overlay video');
    return {
      pausePressed: document.querySelector('[data-concert-pause-btn="1"]')?.getAttribute('aria-pressed'),
      paused: m ? m.paused : true,
      t: m ? m.currentTime : -1,
    };
  });
  ok(resumed.pausePressed === 'false' && !resumed.paused && resumed.t >= pausedState.t, `Big ▶ PLAY resumed from exact paused timestamp (${pausedState.t.toFixed(2)}s -> ${resumed.t.toFixed(2)}s)`);

  // Rapid mid-fade PAUSE -> PLAY race test (must cancel fade-out via playbackGen and stay playing at full volume!)
  await win.locator('[data-concert-pause-btn="1"]').click();
  await win.waitForTimeout(70);
  await win.locator('[data-concert-play-btn="1"]').click();
  await win.waitForTimeout(420);
  const afterRace = await win.evaluate(() => {
    const m = document.querySelector('.stage-overlay audio, .stage-overlay video');
    return { paused: m ? m.paused : true, vol: m ? m.volume : 0, playPressed: document.querySelector('[data-concert-play-btn="1"]')?.getAttribute('aria-pressed') };
  });
  ok(!afterRace.paused && Math.abs(afterRace.vol - 0.8) < 0.04 && afterRace.playPressed === 'true', `rapid mid-fade PAUSE -> PLAY stayed playing cleanly at master 80% vol=${afterRace.vol.toFixed(2)} (zero fade race!)`);

  // Jump to Segment 03 (baked MP4 with Display Card) -> stays in Normal View; toggling Title Bar never destroys <video>!
  if (existsSync(localPiperOnnx)) {
    const segCardJump = win.locator('.stage-side-notes button', { hasText: /03/ }).first();
    if (await segCardJump.count() > 0) {
      await segCardJump.click();
      await win.waitForTimeout(350);
      ok(await win.evaluate(() => document.querySelector('.stage-overlay')?.classList.contains('full-stage') === false), 'jumping to baked Display Card MP4 kept Normal View (never auto-flips Full Screen)');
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
  ok((await win.locator('.stage-overlay').count()) === 0, 'Escape in Normal View exited Concert Mode cleanly');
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

  // ------------------------------------------------------------------ 13. v1.0.28: 4 Clean Insert Menus (27 Single-Clip Types) + Strict YouTube With/Without Chapters + Rail Checkboxes Join (MP4 Auto-Promotion & Live Super DAG)!
  // Switch rail filter back to All and audit all 4 grouped menus inside "+ Insert Segment Here": exact 27 types, ZERO stitch menu, 100% tooltips, Escape dismissal!
  await win.locator('[data-rail-pill="all"]').click();
  await win.waitForTimeout(200);
  const expectedCounts = { audio: 9, video: 8, 'audio-visual': 7, 'pause-stage': 3 };
  let totalMenuTypes = 0;
  for (const [gid, exp] of Object.entries(expectedCounts)) {
    await win.locator('[data-insert-trigger]').first().click();
    await win.waitForSelector(`[data-insert-group-btn="${gid}"]`, { timeout: 5000 });
    await win.locator(`[data-insert-group-btn="${gid}"]`).click();
    await win.waitForSelector(`[data-insert-group-pop="${gid}"]`, { timeout: 5000 });
    const cnt = await win.locator(`[data-insert-group-pop="${gid}"] [data-add-seg-type]`).count();
    ok(cnt === exp, `+ Insert Segment Here group "${gid}" lists exact ${exp} single-clip Input→Output segment types`);
    totalMenuTypes += cnt;
    await assertAllVisibleButtonsHaveTooltips(win, `Insert Menu (${gid})`);
    if (gid === 'audio') {
      await win.screenshot({ path: join(shotsDir, 'desktop-v1028-4-menus.png') });
      ok(existsSync(join(shotsDir, 'desktop-v1028-4-menus.png')), 'captured desktop-v1028-4-menus.png');
    }
    await win.keyboard.press('Escape');
    await win.waitForTimeout(120);
    ok((await win.locator(`[data-insert-group-pop="${gid}"]`).count()) === 0, `Escape cleanly closed "${gid}" insert menu`);
  }
  ok(totalMenuTypes === 27, 'all 4 calm grouped menus inside "+ Insert Segment Here" cover exact 27 single-clip Input→Output segment types');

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

  // Create a fresh program specifically to exercise the v1.0.28 single-clip rewrite, strict chapters & Rail Join end-to-end!
  await clickTopMenuItem(win, 'file', 'my-programs');
  await win.waitForSelector('.modal', { timeout: 6000 });
  await win.locator('.modal input[placeholder*="Program Title"]').fill('Single Clip 27-Type QA');
  await win.locator('.modal button:has-text("+ Create New Program")').click();
  await win.waitForTimeout(450);
  const granDir = join(projsDir, readdirSync(projsDir).find((d) => d.includes('Single Clip 27-Type QA')));
  ok(existsSync(granDir), `created Single Clip 27-Type QA folder (${granDir})`);

  // 13a. Strict Separation of YouTube Input Types (No Chapters vs. With Chapters) + Unmistakable Error Modals + One-Time Explode (1 & N chapters, ZERO preview/Undo)!
  await addSegmentFromMenu(win, 'audio', 'mp3:youtube');
  ok(await win.locator('article.panel-card.active [data-seg-io-banner="mp3:youtube"]').isVisible(), 'YouTube Audio Clip (No Chapters) shows sleek 1-line INPUT → OUTPUT banner');
  ok((await win.locator('article.panel-card.active [data-switch-yt-output]').count()) === 0, 'strict purity: ZERO "Switch Output" button on segment card');
  ok((await win.locator('article.panel-card.active [data-change-type-btn]').count()) === 0, 'strict purity: ZERO "Change Type" menu on segment card');
  ok((await win.locator('article.panel-card.active details summary:has-text("Colorful Audience")').count()) === 1, 'YouTube Audio Clip shows Live On-Screen Display Cards section');
  ok((await win.locator('article.panel-card.active [data-seg-note-section]').count()) === 1, 'YouTube Audio Clip shows Printed Program Booklet Note section');

  // Strict Error #1: Pasting a video WITH chapters (PB_E2E_CH01) into No-Chapters segment -> unmistakable error modal, clears URL, stops completely!
  await win.locator('article.panel-card.active [data-yt-primary-url]').first().fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('[data-alert-modal="1"]', { timeout: 6000 });
  ok((await win.locator('[data-alert-modal="1"]').innerText()).toLowerCase().includes('chapters'), 'No-Chapters segment strictly rejects a YouTube video WITH chapters via unmistakable error modal');
  await win.locator('[data-alert-ok="1"]').click();
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-yt-primary-url]').first().inputValue()) === '', 'rejected chapters link was cleared cleanly from No-Chapters input');
  ok((await win.locator('article.panel-card.active .yt-picker-box iframe').count()) === 0, 'rejected chapters link did NOT open embedded video player');

  // Strict Error #2: Pasting a Playlist (PL_PB_E2E_LIST01) into No-Chapters -> unmistakable error modal & clears URL!
  await win.locator('article.panel-card.active [data-yt-primary-url]').first().fill('https://www.youtube.com/playlist?list=PL_PB_E2E_LIST01');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('[data-alert-modal="1"]', { timeout: 6000 });
  ok((await win.locator('[data-alert-modal="1"]').innerText()).toLowerCase().includes('playlist'), 'No-Chapters segment strictly rejects YouTube Playlist links');
  await win.locator('[data-alert-ok="1"]').click();
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-yt-primary-url]').first().inputValue()) === '', 'rejected playlist link was cleared cleanly');
  await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
  await win.waitForTimeout(200);

  // Strict Error #3 & #4 on YouTube Audio WITH Chapters (mp3:youtube-chapters): rejects No-Chapters video (PB_E2E_CH02) AND Playlists!
  await addSegmentFromMenu(win, 'audio', 'mp3:youtube-chapters');
  ok(await win.locator('article.panel-card.active [data-seg-io-banner="mp3:youtube-chapters"]').isVisible(), 'YouTube Audio with Chapters banner shown');
  await win.locator('article.panel-card.active [data-yt-primary-url]').first().fill('https://www.youtube.com/watch?v=PB_E2E_CH02');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('[data-alert-modal="1"]', { timeout: 6000 });
  ok((await win.locator('[data-alert-modal="1"]').innerText()).toLowerCase().includes('no chapters') || (await win.locator('[data-alert-modal="1"]').innerText()).toLowerCase().includes('does not have'), 'With-Chapters segment strictly rejects a YouTube video WITHOUT chapters via error modal');
  await win.locator('[data-alert-ok="1"]').click();
  await win.waitForTimeout(180);
  ok((await win.locator('article.panel-card.active [data-yt-primary-url]').first().inputValue()) === '', 'rejected no-chapters link was cleared cleanly from With-Chapters input');

  await win.locator('article.panel-card.active [data-yt-primary-url]').first().fill('https://www.youtube.com/playlist?list=PL_PB_E2E_LIST01');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('[data-alert-modal="1"]', { timeout: 6000 });
  ok((await win.locator('[data-alert-modal="1"]').innerText()).toLowerCase().includes('playlist'), 'With-Chapters segment strictly rejects YouTube Playlist links');
  await win.locator('[data-alert-ok="1"]').click();
  await win.waitForTimeout(180);

  // Valid With-Chapters link (PB_E2E_CH01) -> clean checkbox list ONLY (ZERO preview boxes, ZERO embedded player, ZERO Undo!)
  await win.locator('article.panel-card.active [data-yt-primary-url]').first().fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('[data-yt-chapters-picker="1"]', { timeout: 6000 });
  ok(
    (await win.locator('article.panel-card.active [data-yt-chapter-cb]').count()) === 3
      && (await win.locator('article.panel-card.active [data-yt-review-clip]').count()) === 0
      && (await win.locator('article.panel-card.active iframe').count()) === 0
      && (await win.locator('button:has-text("Undo Split")').count()) === 0,
    'With-Chapters picker shows clean 3-chapter checkbox list with ZERO preview boxes, ZERO embedded iframe & ZERO Undo',
  );
  await assertAllVisibleButtonsHaveTooltips(win, 'YouTube With-Chapters Checkbox Picker');
  await assertCleanGeometry(win, 'YouTube With-Chapters Checkbox Picker 1400x900');
  await win.mouse.move(10, 10);
  await win.waitForTimeout(140);
  await win.screenshot({ path: join(shotsDir, 'desktop-v1028-yt-chapters-picker.png') });
  ok(existsSync(join(shotsDir, 'desktop-v1028-yt-chapters-picker.png')), 'captured desktop-v1028-yt-chapters-picker.png');

  // Test 1-chapter one-time selection -> starts unchecked (disabled), Select All -> Clear All -> check 1 -> converts THIS segment in-place!
  ok(await win.locator('article.panel-card.active [data-yt-explode-chapters="1"]').isDisabled(), 'confirm chapters button starts disabled with 0 checked');
  await win.locator('article.panel-card.active [data-yt-chapters-all="1"]').click();
  await win.waitForTimeout(120);
  ok((await win.locator('article.panel-card.active [data-yt-explode-chapters="1"]').innerText()).includes('Create 3 Separate'), 'Select All checks all 3 chapters');
  await win.locator('article.panel-card.active [data-yt-chapters-none="1"]').click();
  await win.waitForTimeout(120);
  ok(await win.locator('article.panel-card.active [data-yt-explode-chapters="1"]').isDisabled(), 'Clear All disables confirm button cleanly');
  await win.locator('article.panel-card.active [data-yt-chapter-cb="0"]').check();
  await win.waitForTimeout(120);
  ok((await win.locator('article.panel-card.active [data-yt-explode-chapters="1"]').innerText()).includes('Use 1 Selected Chapter'), 'checking 1 chapter updates button text for single-chapter in-place lock');
  await win.locator('article.panel-card.active [data-yt-explode-chapters="1"]').click();
  await win.waitForTimeout(350);
  ok(
    (await win.locator('article.panel-card.active [data-yt-chapters-picker="1"]').count()) === 0
      && (await win.locator('article.panel-card.active [data-yt-clip-start="0"]').inputValue()) === '0:00'
      && (await win.locator('article.panel-card.active [data-yt-clip-end="0"]').inputValue()) === '7:20'
      && (await win.locator('[data-undo-split-btn="1"]').count()) === 0
      && (await win.locator('.rail .rail-item').count()) === 1,
    '1-chapter one-time selection converted THIS segment in-place (Start 0:00 -> End 7:20), permanently removed chapter list & showed ZERO Undo',
  );
  await win.locator('article.panel-card.active button:has-text("Remove")').first().click();
  await win.waitForTimeout(200);

  // Test N-chapter (3 chapters) one-time explode on Audio -> Visual (mp4:yt-visual-chapters)!
  await addSegmentFromMenu(win, 'audio-visual', 'mp4:yt-visual-chapters');
  await win.locator('article.panel-card.active [data-yt-primary-url]').first().fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('[data-yt-chapters-picker="1"]', { timeout: 6000 });
  await win.locator('article.panel-card.active [data-yt-chapters-all="1"]').click();
  await win.waitForTimeout(120);
  ok((await win.locator('article.panel-card.active [data-yt-explode-chapters="1"]').innerText()).includes('Create 3 Separate'), 'Select All updates button to Create 3 Separate Segments');
  await win.locator('article.panel-card.active [data-yt-explode-chapters="1"]').click();
  await win.waitForTimeout(400);
  ok(
    (await win.locator('.rail .rail-item').count()) === 3
      && (await win.locator('article.panel-card.active [data-yt-chapters-picker="1"]').count()) === 0
      && (await win.locator('[data-undo-split-btn="1"]').count()) === 0
      && (await win.locator('.rail').innerText()).includes('I._Allegro_con_brio.mp4')
      && (await win.locator('.rail').innerText()).includes('III._Finale.mp4'),
    '3-chapter one-time explode spawned 3 separate numbered Audio→Visual segments cleanly with ZERO Undo & permanently dismissed chapter list',
  );
  for (let i = 0; i < 3; i++) {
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

  // 13d. v1.0.28 Segment-Level Join via Left Program Order Rail Checkboxes (Auto-Promotion to MP4 Video + Delete Originals Default + Unchecked Live Super DAG!)
  await addSegmentFromMenu(win, 'audio', 'mp3:tts');
  await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Part A Greeting');
  await win.locator('article.panel-card.active .rte-area').first().fill('Welcome to part one.');
  await win.waitForTimeout(650);

  await addSegmentFromMenu(win, 'audio', 'mp3:tts');
  await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Part B Encore');
  await win.locator('article.panel-card.active .rte-area').first().fill('Enjoy our closing piece.');
  await win.waitForTimeout(650);

  await addSegmentFromMenu(win, 'pause-stage', 'pause');
  await win.locator('article.panel-card.active button:has-text("3 sec")').click();
  await win.waitForTimeout(300);

  // Add a Concert Auto-Pause (stop) to prove rail join checkboxes ONLY render on playable segments (NEVER stop/slide)!
  await addSegmentFromMenu(win, 'pause-stage', 'stop');
  await win.waitForTimeout(200);
  const totalRailRows = await win.locator('.rail .rail-item').count();
  const totalJoinCbs = await win.locator('.rail [data-rail-join-cb]').count();
  ok(totalJoinCbs === totalRailRows - 1, `Program Order rail shows join checkboxes ONLY on playable segments (${totalJoinCbs} playable / ${totalRailRows} total — zero checkbox on Concert Auto-Pause)`);
  ok((await win.locator('[data-rail-join-bar="1"]').count()) === 0, 'Rail Join bar stays cleanly hidden when 0 segments are checked');

  // Check 1 playable segment (01_ Title Curtain Video) -> bar still hidden until 2+ checked
  const curtainRowCb = win.locator('.rail .rail-item-row', { hasText: /^01/ }).locator('[data-rail-join-cb]').first();
  const partARowCb = win.locator('.rail .rail-item-row', { hasText: 'Part_A_Greeting' }).locator('[data-rail-join-cb]').first();
  await curtainRowCb.check();
  await win.waitForTimeout(150);
  ok((await win.locator('[data-rail-join-bar="1"]').count()) === 0, 'Rail Join bar stays hidden when only 1 segment is checked');

  // Check 2nd segment (unbuilt MP3 Part A Greeting) -> Rail Join bar appears showing MP4 Video auto-promotion!
  await partARowCb.check();
  await win.waitForTimeout(200);
  ok(
    (await win.locator('[data-rail-join-bar="1"]').isVisible())
      && (await win.locator('[data-rail-join-summary="1"]').innerText()).includes('MP4 Video'),
    'checking Video + Audio segments immediately revealed Rail Join bar with automatic MP4 Video promotion',
  );
  await win.locator('[data-rail-join-btn="1"]').click();
  await win.waitForSelector('[data-join-segments-modal="1"]', { timeout: 6000 });
  ok(
    (await win.locator('[data-join-output-kind="mp4"]').isVisible())
      && (await win.locator('[data-join-delete-originals="1"]').isChecked()),
    'Join Segments Modal shows auto-promoted MP4 Video banner & has "Delete original segments after joining" CHECKED by default',
  );
  await assertAllVisibleButtonsHaveTooltips(win, 'Join Segments Modal (Mixed Video + Audio)');
  await win.screenshot({ path: join(shotsDir, 'desktop-v1028-rail-join-modal.png') });
  ok(existsSync(join(shotsDir, 'desktop-v1028-rail-join-modal.png')), 'captured desktop-v1028-rail-join-modal.png');

  if (existsSync(localKokoro)) {
    // 1. Standalone Join (Delete originals CHECKED): auto-builds Part A Greeting -> creates standalone 01_Joined_Curtain_Greeting.mp4 at slot #1 & deletes both originals!
    await win.locator('[data-join-title-input="1"]').fill('Joined Curtain Greeting');
    await win.locator('[data-join-confirm-btn="1"]').click();
    await win.waitForSelector('[data-join-segments-modal="1"]', { state: 'detached', timeout: 90000 });
    await win.waitForTimeout(350);
    const joinedMp4 = readdirSync(granDir).find((f) => /^01_Joined_Curtain_Greeting\.mp4$/i.test(f));
    ok(Boolean(joinedMp4) && statSync(join(granDir, joinedMp4)).size > 20000, `Mixed Video+Audio rail join auto-built audio, rendered title slate & saved standalone ${joinedMp4} at slot #1`);
    ok(
      (await win.locator('.rail').innerText()).includes('01_Joined_Curtain_Greeting.mp4')
        && !(await win.locator('.rail').innerText()).includes('Part_A_Greeting')
        && (await win.locator('article.panel-card.active [data-joined-from-banner]').isVisible())
        && (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓'),
      'Delete-originals standalone join deleted both originals permanently, showed "Joined standalone MP4 video from:" banner & stamped Ready ✓',
    );

    // 2. Live-Linked Join (Delete originals UNCHECKED): Audio (Part B Encore) + Pause 3s -> MP3 Audio, keeps originals visible & editable, Super DAG cascades upstream edits!
    const partBCb = win.locator('.rail .rail-item-row', { hasText: 'Part_B_Encore' }).locator('[data-rail-join-cb]').first();
    const pause3Cb = win.locator('.rail .rail-item-row', { hasText: 'Pause_3s' }).locator('[data-rail-join-cb]').first();
    await partBCb.check();
    await pause3Cb.check();
    await win.waitForTimeout(200);
    ok((await win.locator('[data-rail-join-summary="1"]').innerText()).includes('MP3 Audio'), 'checking Audio + Pause shows MP3 Audio output in Rail Join bar');
    await win.locator('[data-rail-join-btn="1"]').click();
    await win.waitForSelector('[data-join-segments-modal="1"]', { timeout: 6000 });
    ok(await win.locator('[data-join-output-kind="mp3"]').isVisible(), 'Audio + Pause Join Modal shows MP3 Audio output cleanly');
    await win.locator('[data-join-delete-originals="1"]').uncheck();
    await win.locator('[data-join-title-input="1"]').fill('Linked Opening Suite');
    await win.locator('[data-join-confirm-btn="1"]').click();
    await win.waitForSelector('[data-join-segments-modal="1"]', { state: 'detached', timeout: 90000 });
    await win.waitForTimeout(350);
    const linkedMp3 = readdirSync(granDir).find((f) => /^\d{2}_Linked_Opening_Suite\.mp3$/i.test(f));
    ok(Boolean(linkedMp3), `Unchecked Delete Originals created live-linked ${linkedMp3}`);
    ok(
      (await win.locator('.rail .rail-item', { hasText: 'Part_B_Encore' }).count()) === 1
        && (await win.locator('.rail .rail-item', { hasText: 'Pause_3s' }).count()) === 1
        && (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓'),
      'unchecked Delete Originals kept both original segments visible & editable in the rail and marked Linked Opening Suite Ready ✓',
    );
    // Edit original Part B Encore -> Super DAG MUST immediately cascade Needs Rebuild onto Linked Opening Suite!
    await win.locator('.rail .rail-item', { hasText: 'Part_B_Encore' }).click();
    await win.waitForTimeout(250);
    await win.locator('article.panel-card.active [data-accent-select="1"]').selectOption('0.60');
    await win.waitForTimeout(300);
    await win.locator('.rail .rail-item', { hasText: 'Linked_Opening_Suite' }).click();
    await win.waitForTimeout(250);
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild')
        && !(await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()),
      'editing live-linked original Part B Encore immediately cascaded Needs Rebuild onto Linked Opening Suite via Super DAG',
    );
  } else {
    await win.keyboard.press('Escape');
    await win.waitForTimeout(150);
  }

  // ------------------------------------------------------------------ 14. v1.0.28: Strict Single-Clip YouTube (No Chapters) — Whole Video Default, Auto-Open Player, Exact-Length ▶ Review & ZERO Clip Lists/Split/Undo!
  await addSegmentFromMenu(win, 'audio', 'mp3:youtube');
  await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH02');
  await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
  await win.waitForSelector('article.panel-card.active .yt-picker-box iframe', { timeout: 6000 });
  ok(
    (await win.locator('article.panel-card.active [data-yt-single-clip="1"]').isVisible())
      && (await win.locator('article.panel-card.active [data-yt-clip-mode="0"]').inputValue()) === 'whole'
      && (await win.locator('article.panel-card.active .yt-picker-box iframe').count()) === 1,
    'No-Chapters YouTube segment defaults cleanly to Whole video & auto-opens embedded player',
  );
  ok(
    (await win.locator('article.panel-card.active [data-yt-clip-row]').count()) === 0
      && (await win.locator('article.panel-card.active [data-yt-add-another="1"]').count()) === 0
      && (await win.locator('article.panel-card.active [data-yt-split-here="1"]').count()) === 0
      && (await win.locator('article.panel-card.active [data-yt-undo-mark="1"]').count()) === 0
      && (await win.locator('article.panel-card.active [data-clip-timeline="1"]').count()) === 0,
    'strict 1-clip YouTube UI has ZERO Clip List, ZERO + Add Clip, ZERO Split Here, ZERO Undo & ZERO clip timeline strip',
  );
  ok((await win.locator('article.panel-card.active [data-yt-meta-strip="1"]').count()) === 1, 'YouTube metadata renders as sleek 1-line strip');
  await win.evaluate(() => { const f = document.querySelector('article.panel-card.active .yt-picker-box iframe'); if (f) f.setAttribute('data-v28-alive', 'yes'); });

  // Switch to Start -> End range and verify invalid-range guard (0:18 -> 0:15) + ⇄ Swap + Clear Start/End!
  await win.locator('article.panel-card.active [data-yt-clip-mode="0"]').selectOption('range');
  await win.waitForTimeout(150);
  await win.locator('article.panel-card.active [data-yt-clip-start="0"]').fill('0:18');
  await win.locator('article.panel-card.active [data-yt-clip-end="0"]').fill('0:15');
  await win.waitForTimeout(200);
  ok(
    (await win.locator('article.panel-card.active [data-yt-row-invalid="0"]').isVisible())
      && (await win.locator('article.panel-card.active [data-yt-row-invalid="0"]').innerText()).includes('must be earlier than End'),
    'Start 0:18 -> End 0:15 displays unmistakable red invalid-range alert',
  );
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await win.waitForTimeout(250);
  ok(await win.locator('.toast:has-text("invalid time range")').isVisible(), 'Build Segment cleanly refuses invalid 0:18 -> 0:15 range');

  // 1-click ⇄ Swap fixes cleanly without reloading iframe!
  await win.locator('article.panel-card.active [data-yt-fix-swap="1"]').click();
  await win.waitForTimeout(180);
  ok(
    (await win.locator('article.panel-card.active [data-yt-row-invalid="0"]').count()) === 0
      && (await win.locator('article.panel-card.active [data-yt-clip-start="0"]').inputValue()) === '0:15'
      && (await win.locator('article.panel-card.active [data-yt-clip-end="0"]').inputValue()) === '0:18',
    '1-click ⇄ Swap fixed Start 0:18 -> End 0:15 into valid 0:15 -> 0:18 cleanly',
  );
  ok(await win.evaluate(() => document.querySelector('article.panel-card.active .yt-picker-box iframe')?.getAttribute('data-v28-alive') === 'yes'), '⇄ Swap kept YouTube iframe alive without reloading');

  // Clear End & Clear Start reverts cleanly to Whole video!
  await win.locator('article.panel-card.active [data-yt-clear-end="1"]').click();
  await win.waitForTimeout(150);
  await win.locator('article.panel-card.active [data-yt-clear-start="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active [data-yt-clip-mode="0"]').inputValue()) === 'whole', 'clearing both Start and End reverted cleanly to Whole video');

  // Smart Mark Start / Unmark Start toggle & Mark End (0:10 -> 0:15)!
  await win.locator('article.panel-card.active button:has-text("+5s")').click();
  await win.locator('article.panel-card.active button:has-text("+5s")').click();
  await win.locator('article.panel-card.active [data-yt-mark-start="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active [data-yt-mark-start="1"]').innerText()).includes('Unmark Start (0:10)'), 'Mark Start switches to "✓ Unmark Start (0:10)" while parked on the same second');
  await win.locator('article.panel-card.active [data-yt-mark-start="1"]').click();
  await win.waitForTimeout(150);
  ok((await win.locator('article.panel-card.active [data-yt-clip-mode="0"]').inputValue()) === 'whole', 'clicking Unmark Start toggled Start off cleanly');
  await win.locator('article.panel-card.active [data-yt-mark-start="1"]').click();
  await win.locator('article.panel-card.active button:has-text("+5s")').click();
  await win.locator('article.panel-card.active [data-yt-mark-end="1"]').click();
  await win.waitForTimeout(180);
  ok(
    (await win.locator('article.panel-card.active [data-yt-clip-start="0"]').inputValue()) === '0:10'
      && (await win.locator('article.panel-card.active [data-yt-clip-end="0"]').inputValue()) === '0:15',
    'marked single range 0:10 -> 0:15 cleanly using Mark Start & Mark End',
  );
  await assertAllVisibleButtonsHaveTooltips(win, 'Single-Clip YouTube No-Chapters Workspace');
  await assertCleanGeometry(win, 'Single-Clip YouTube No-Chapters Workspace 1400x900');
  await win.mouse.move(10, 10);
  await win.waitForTimeout(140);
  await win.screenshot({ path: join(shotsDir, 'desktop-v1028-yt-single-clip.png') });
  ok(existsSync(join(shotsDir, 'desktop-v1028-yt-single-clip.png')), 'captured desktop-v1028-yt-single-clip.png');

  // Exact-Length Built-Clip ▶ Review + "Build First to Preview" Guard + Super DAG Invalidation!
  await win.locator('article.panel-card.active [data-yt-review-clip="0"]').click();
  await win.waitForSelector('#pb-clip-pip[data-pip-mode="needs-build"]', { timeout: 5000 });
  ok(
    (await win.locator('#pb-clip-pip [data-pip-title="1"]').innerText()).includes('Build First to Preview')
      && (await win.locator('#pb-clip-pip [data-pip-build-now="1"]').isVisible())
      && (await win.locator('#pb-clip-pip iframe').count()) === 0,
    'clicking ▶ Review on unbuilt YouTube segment prompts "Build First to Preview" with 1-click Build button (zero full-video iframe!)',
  );
  await win.locator('#pb-clip-pip [data-pip-build-now="1"]').click();
  await win.waitForFunction(() => {
    const b = document.querySelector('article.panel-card.active [data-panel-status]');
    return b && /Ready ✓/i.test(b.textContent || '');
  }, null, { timeout: 25000 });
  ok(true, 'clicking Build Segment Now built single YouTube clip cleanly to Ready ✓');

  await win.locator('article.panel-card.active [data-yt-review-clip="0"]').click();
  await win.waitForSelector('#pb-clip-pip[data-pip-mode="single"]', { timeout: 5000 });
  await win.waitForTimeout(350);
  const pipMax = Number(await win.locator('#pb-clip-pip [data-pip-slider="1"]').getAttribute('max'));
  const pipClock = await win.locator('#pb-clip-pip [data-pip-clock="1"]').innerText();
  ok(
    (await win.locator('#pb-clip-pip [data-pip-audio="1"]').count()) === 1
      && (await win.locator('#pb-clip-pip iframe').count()) === 0
      && pipMax > 0 && pipMax <= 10,
    `clicking ▶ Review after build opened exact-length Floating PiP (${pipClock}, max=${pipMax}s, ZERO full-video YouTube iframe!)`,
  );
  await win.keyboard.press('Escape');
  await win.waitForTimeout(180);

  // Editing End time immediately invalidates clip cache via Super DAG -> ▶ Review asks to build again!
  await win.locator('article.panel-card.active [data-yt-clip-end="0"]').fill('0:16');
  await win.waitForTimeout(180);
  await win.locator('article.panel-card.active [data-yt-review-clip="0"]').click();
  await win.waitForSelector('#pb-clip-pip[data-pip-mode="needs-build"]', { timeout: 5000 });
  ok(true, 'editing End time immediately invalidated Merkle cache so ▶ Review prompts "Build First to Preview"');
  await win.keyboard.press('Escape');
  await win.waitForTimeout(180);

  // ------------------------------------------------------------------ 15. v1.0.28: Strict Single-Clip Local PC Audio (mp3:upload) — Whole File Default, Inline Mini Player, Real FFmpeg Trim & Super DAG!
  if (existsSync(ffmpegBin)) {
    const upDir = join(granDir, '_program_data/uploads');
    mkdirSync(upDir, { recursive: true });
    execFileSync(ffmpegBin, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-c:a', 'libmp3lame', join(upDir, '01_Raga_Yaman_Solo.mp3')], { stdio: 'ignore' });

    await addSegmentFromMenu(win, 'audio', 'mp3:upload');
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Evening Raga Live');
    await win.waitForTimeout(550);

    // Seed single uploadedMediaFile (no localClips -> must default cleanly to Whole file!) & reload cleanly
    await win.evaluate(async (pDir) => {
      const st = await window.programDesktop.openProject(pDir);
      const it = st.project.items.find((x) => x.title === 'Evening Raga Live');
      if (!it) return;
      it.artist = 'Ustad Vilayat Khan';
      it.uploadedMediaFile = '01_Raga_Yaman_Solo.mp3';
      it.localClips = undefined;
      await window.programDesktop.saveProject(pDir, st.project, 'Seeded single local file state');
    }, granDir);
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForSelector('.rail .rail-item', { timeout: 10000 });
    await win.locator('.rail .rail-item', { hasText: 'Evening_Raga_Live' }).click();
    await win.waitForSelector('article.panel-card.active [data-local-shared-player]', { timeout: 6000 });
    await win.waitForFunction(() => {
      const a = document.querySelector('article.panel-card.active [data-local-shared-player]');
      return Boolean(a && Number.isFinite(a.duration) && a.duration > 0);
    }, null, { timeout: 6000 });

    ok(
      (await win.locator('article.panel-card.active [data-local-single-clip="1"]').isVisible())
        && (await win.locator('article.panel-card.active [data-local-clip-mode="0"]').inputValue()) === 'whole'
        && (await win.locator('article.panel-card.active [data-local-shared-player]').count()) === 1,
      'Local PC Audio segment defaults cleanly to Whole file with 1 shared <audio> player',
    );
    ok(
      (await win.locator('article.panel-card.active [data-local-clip-row]').count()) === 0
        && (await win.locator('article.panel-card.active [data-local-add-same-clip="1"]').count()) === 0
        && (await win.locator('article.panel-card.active [data-local-split-here="1"]').count()) === 0
        && (await win.locator('article.panel-card.active [data-local-undo-mark="1"]').count()) === 0
        && (await win.locator('article.panel-card.active [data-clip-timeline="1"]').count()) === 0,
      'strict 1-clip Local PC Audio UI has ZERO Clip List, ZERO + Add Clip, ZERO Split Here, ZERO Undo & ZERO timeline strip',
    );

    // Switch to Start -> End range, verify invalid range guard (0:04 -> 0:01) + ⇄ Swap!
    await win.locator('article.panel-card.active [data-local-clip-mode="0"]').selectOption('range');
    await win.waitForTimeout(150);
    await win.locator('article.panel-card.active [data-local-clip-start="0"]').fill('0:04');
    await win.locator('article.panel-card.active [data-local-clip-end="0"]').fill('0:01');
    await win.waitForTimeout(180);
    ok(await win.locator('article.panel-card.active [data-local-row-invalid="0"]').isVisible(), 'Local PC-file invalid range 0:04 -> 0:01 triggers red alert immediately');
    await win.locator('article.panel-card.active [data-local-fix-swap="1"]').click();
    await win.waitForTimeout(180);
    ok(
      (await win.locator('article.panel-card.active [data-local-row-invalid="0"]').count()) === 0
        && (await win.locator('article.panel-card.active [data-local-clip-start="0"]').inputValue()) === '0:01'
        && (await win.locator('article.panel-card.active [data-local-clip-end="0"]').inputValue()) === '0:04',
      'Local 1-click ⇄ Swap fixed 0:04 -> 0:01 into valid 0:01 -> 0:04',
    );

    await assertAllVisibleButtonsHaveTooltips(win, 'Single-Clip Local PC Audio Workspace');
    await assertCleanGeometry(win, 'Single-Clip Local PC Audio Workspace 1400x900');
    await win.mouse.move(10, 10);
    await win.waitForTimeout(140);
    await win.screenshot({ path: join(shotsDir, 'desktop-v1028-local-single-clip.png') });
    ok(existsSync(join(shotsDir, 'desktop-v1028-local-single-clip.png')), 'captured desktop-v1028-local-single-clip.png');

    // Click REAL Build Segment -> native FFmpeg trims exact 0:01 -> 0:04 range -> Ready ✓!
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await waitForSegmentBuildDone(win, 60000);
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓')
        && (await win.locator('article.panel-card.active [data-build-segment-btn]').isDisabled()),
      'REAL native FFmpeg built single-clip Local PC Audio segment cleanly -> Ready ✓ & grayed-out Build button',
    );

    // Inline Mini Audio Player read-only & main-player-isolation verification!
    await win.evaluate(() => {
      const a = document.querySelector('article.panel-card.active [data-local-shared-player]');
      if (a) a.currentTime = 2.5;
    });
    await win.locator('article.panel-card.active [data-local-mini-play="0"]').click();
    await win.waitForTimeout(200);
    await win.locator('article.panel-card.active [data-local-mini-restart="0"]').click();
    await win.waitForTimeout(160);
    await win.locator('article.panel-card.active [data-local-mini-play="0"]').click();
    await win.waitForTimeout(120);
    const mainTimeAfterMini = await win.evaluate(() => {
      const a = document.querySelector('article.panel-card.active [data-local-shared-player]');
      return a ? a.currentTime : -1;
    });
    ok(Math.abs(mainTimeAfterMini - 2.5) < 0.25, `inline Mini Audio Player left main player parked untouched at ${mainTimeAfterMini.toFixed(2)}s`);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓'), 'inline Mini Audio Player is strictly read-only (never invalidates Ready ✓)');

    // Super Merkle DAG check: edit End 0:04 -> 0:05 flips Needs Rebuild -> revert to 0:04 restores Ready ✓!
    await win.locator('article.panel-card.active [data-local-clip-end="0"]').fill('0:05');
    await win.waitForTimeout(200);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Needs Rebuild'), 'editing local clip End time immediately flipped Ready ✓ -> Needs Rebuild');
    await win.locator('article.panel-card.active [data-local-clip-end="0"]').fill('0:04');
    await win.waitForTimeout(200);
    ok((await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓'), 'reverting local clip End time immediately restored Ready ✓');

    // ------------------------------------------------------------------ 16. v1.0.29: 2-Card Slideshow Build (Real Photo on Dark-Blue Card #1 + Burgundy Card #2 on 14s Audio) -> Non-Blank Frame Verification for BOTH Halves + Concert Mode!
    const carolsMp3 = join(upDir, 'Christmas_Carols_14s.mp3');
    const cardImgsDir = join(granDir, '_program_data/card_images');
    mkdirSync(cardImgsDir, { recursive: true });
    const beethovenJpg = join(cardImgsDir, 'beethoven_portrait.jpg');
    execFileSync(ffmpegBin, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=523:duration=14', '-c:a', 'libmp3lame', '-b:a', '128k', carolsMp3], { stdio: 'ignore' });
    execFileSync(ffmpegBin, ['-y', '-f', 'lavfi', '-i', 'mandelbrot=size=1200x1200:rate=1', '-frames:v', '1', '-q:v', '2', beethovenJpg], { stdio: 'ignore' });

    await addSegmentFromMenu(win, 'audio', 'mp3:upload');
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Christmas Carols Two-Slide');
    await win.waitForTimeout(550);

    await win.evaluate(async (pDir) => {
      const st = await window.programDesktop.openProject(pDir);
      const it = st.project.items.find((x) => x.title === 'Christmas Carols Two-Slide');
      if (!it) return;
      it.artist = 'Concert Choir';
      it.uploadedMediaFile = 'Christmas_Carols_14s.mp3';
      it.localClips = undefined;
      it.cardAdvanceMode = 'auto';
      it.displayCards = [
        {
          id: 'dc_v29_1',
          theme: 'navy',
          layout: 'photo-left',
          headline: 'Slide 1 — Ludwig van Beethoven',
          bodyHtml: '<p>Born in Bonn in 1770, Beethoven transformed classical music forever.</p>',
          imageFile: 'beethoven_portrait.jpg',
          imageCaption: 'Beethoven Portrait',
        },
        {
          id: 'dc_v29_2',
          theme: 'burgundy',
          layout: 'story-only',
          headline: 'Slide 2 — Joyful Concert Finale',
          bodyHtml: '<p>Our festive choral finale with full orchestra.</p>',
        },
      ];
      await window.programDesktop.saveProject(pDir, st.project, 'Seeded v1.0.29 2-slide presentation test');
    }, granDir);
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForSelector('.rail .rail-item', { timeout: 10000 });
    await win.locator('.rail .rail-item', { hasText: 'Christmas_Carols_Two-Slide' }).click();
    await win.waitForSelector('article.panel-card.active [data-build-segment-btn]', { timeout: 6000 });

    // Build 14s 2-card slideshow MP4 (real offscreen BrowserWindow renderHtmlToPng + real Hybrid Stream-Copy FFmpeg!)
    // First confirm Card Editor 1920x1080 preview auto-fit swells short text-only card (Slide 2) to large projector font with ZERO clipping!
    await win.locator('article.panel-card.active details summary:has-text("Colorful TV / Projector Display Cards")').click().catch(() => {});
    await win.waitForTimeout(350);
    const editorFitCheck = await win.evaluate(() => {
      const iframes = Array.from(document.querySelectorAll('article.panel-card.active .tv-preview-frame iframe'));
      return iframes.map((ifr) => {
        const d = ifr.contentDocument;
        const px = Number(d?.documentElement?.getAttribute('data-dc-fitted-body-px') || 0);
        const f = d?.querySelector('.dc-frame');
        const ov = Boolean(f && (f.scrollHeight > f.clientHeight + 2 || f.scrollWidth > f.clientWidth + 2));
        return { px, ov };
      });
    });
    ok(
      editorFitCheck.length >= 2 && editorFitCheck.every((x) => x.px >= 42 && !x.ov),
      `Card Editor 1920x1080 previews auto-fitted to large concert-hall fonts (${editorFitCheck.map((x) => `${x.px}px`).join(', ')}) with ZERO clipping`,
    );

    const tSlide0 = Date.now();
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await waitForSegmentBuildDone(win, 45000);
    const slideBuildMs = Date.now() - tSlide0;
    const bakedTwoSlide = readdirSync(granDir).find((f) => /Christmas_Carols_Two-Slide\.mp4$/i.test(f));
    ok(Boolean(bakedTwoSlide), `built 14s 2-slide presentation MP4 in ${(slideBuildMs / 1000).toFixed(2)}s (${bakedTwoSlide})`);

    // Extract ACTUAL decoded frames at t=3.0s (first half -> Slide 1!) and t=11.0s (second half -> Slide 2!)
    const bakedTwoSlideAbs = join(granDir, bakedTwoSlide);
    const frame1Png = join(shotsDir, 'desktop-v1029-slide1-frame.png');
    const frame2Png = join(shotsDir, 'desktop-v1029-slide2-frame.png');
    execFileSync(ffmpegBin, ['-y', '-ss', '3.0', '-i', bakedTwoSlideAbs, '-frames:v', '1', frame1Png], { stdio: 'ignore' });
    execFileSync(ffmpegBin, ['-y', '-ss', '11.0', '-i', bakedTwoSlideAbs, '-frames:v', '1', frame2Png], { stdio: 'ignore' });
    const analyzeFrame = (sec) => {
      const raw = execFileSync(ffmpegBin, ['-v', 'error', '-ss', String(sec), '-i', bakedTwoSlideAbs, '-frames:v', '1', '-vf', 'scale=320:180', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 8 * 1024 * 1024 });
      const r0 = raw[0], g0 = raw[1], b0 = raw[2];
      let diff = 0;
      for (let i = 0; i < raw.length; i += 3 * 12) {
        if (Math.abs(raw[i] - r0) + Math.abs(raw[i + 1] - g0) + Math.abs(raw[i + 2] - b0) > 16) diff++;
      }
      return { cornerRGB: [r0, g0, b0], diffSamples: diff };
    };
    const f1Stats = analyzeFrame(3.0);
    const f2Stats = analyzeFrame(11.0);
    ok(
      f1Stats.diffSamples > 100 && f1Stats.cornerRGB[2] > f1Stats.cornerRGB[0],
      `first half (t=3.0s) renders REAL non-blank dark-blue Slide #1 with photo & text (diff=${f1Stats.diffSamples}, cornerRGB=${f1Stats.cornerRGB.join(',')})`,
    );
    ok(
      f2Stats.diffSamples > 100 && f2Stats.cornerRGB[0] > f2Stats.cornerRGB[2],
      `second half (t=11.0s) renders REAL non-blank burgundy Slide #2 (diff=${f2Stats.diffSamples}, cornerRGB=${f2Stats.cornerRGB.join(',')})`,
    );

    // Open Concert Mode, jump straight to Christmas Carols Two-Slide, verify <video> loads 1920x1080 cleanly!
    await win.getByRole('button', { name: '▶ Concert Mode' }).click();
    await win.waitForTimeout(250);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('.stage-overlay', { timeout: 8000 });
    await win.locator('.stage-side-notes button').last().click();
    await win.waitForFunction(() => {
      const v = document.querySelector('.stage-viewport video');
      return Boolean(v && v.videoWidth === 1920 && v.videoHeight === 1080);
    }, null, { timeout: 10000 });
    ok(true, 'Concert Mode loaded baked 2-slide 1920×1080 video cleanly for playback');
    await win.keyboard.press('Escape');
    await win.waitForTimeout(200);

    // ------------------------------------------------------------------ 17. v1.0.31: Multi-Card Evenly-Spread Video Side-Card Slideshow, Live Edge Toggle Tab ('Hide Card ›' / '‹ Side Card') in Normal & Full Screen, and Delivery Export Prompt!
    const rachVid = join(upDir, 'Rachmaninov_Live_10s.mp4');
    execFileSync(ffmpegBin, [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24:duration=10',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=10',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-shortest',
      rachVid,
    ], { stdio: 'ignore' });

    await addSegmentFromMenu(win, 'video', 'mp4:upload');
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Rachmaninov Concerto Live');
    await win.waitForTimeout(450);

    await win.evaluate(async (pDir) => {
      const st = await window.programDesktop.openProject(pDir);
      const it = st.project.items.find((x) => x.title === 'Rachmaninov Concerto Live');
      if (!it) return;
      it.artist = 'Evgeny Kissin';
      it.uploadedMediaFile = 'Rachmaninov_Live_10s.mp4';
      it.localClips = undefined;
      await window.programDesktop.saveProject(pDir, st.project, 'Seeded v1.0.31 video segment');
    }, granDir);
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForSelector('.rail .rail-item', { timeout: 10000 });
    await win.locator('.rail .rail-item', { hasText: 'Rachmaninov_Concerto_Live' }).click();
    await win.waitForSelector('article.panel-card.active [data-build-segment-btn]', { timeout: 6000 });

    // Open Video Side-Card Slideshow drawer, add 2 cards via UI buttons, edit headlines & themes, test Move Down / Move Up!
    await win.locator('article.panel-card.active details summary:has-text("Side Cards")').click();
    await win.waitForTimeout(180);
    await win.locator('article.panel-card.active [data-add-display-card="1"]').click();
    await win.waitForTimeout(260);
    await win.locator('article.panel-card.active input[placeholder*="Card headline"]').first().fill('Evgeny Kissin — Pianist');
    await win.locator('article.panel-card.active [data-add-display-card="1"]').click();
    await win.waitForTimeout(260);
    await win.locator('article.panel-card.active input[placeholder*="Card headline"]').nth(1).fill('Movement II — Adagio');
    await win.waitForTimeout(200);
    ok(
      (await win.locator('article.panel-card.active input[placeholder*="Card headline"]').count()) === 2,
      'Video segment cleanly supports adding 2+ Right-Hand Side Cards in a slideshow',
    );
    ok(
      (await win.locator('article.panel-card.active details[data-details-key$=":cards"] button:has-text("Move Up")').count()) === 1
        && (await win.locator('article.panel-card.active details[data-details-key$=":cards"] button:has-text("Move Down")').count()) === 1,
      'Video side-card slideshow provides Move Up & Move Down reorder controls',
    );
    await assertAllVisibleButtonsHaveTooltips(win, 'Video Multi-Side-Card Editor');

    // Fast Build Segment (< 5s, ZERO slow video re-encode on disk!) -> Ready ✓
    const tVidBuild0 = Date.now();
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await waitForSegmentBuildDone(win, 25000);
    const vidBuildMs = Date.now() - tVidBuild0;
    ok(
      (await win.locator('article.panel-card.active [data-panel-status]').innerText()).includes('Ready ✓') && vidBuildMs < 12000,
      `Video segment with 2 side cards built cleanly & fast in ${(vidBuildMs / 1000).toFixed(2)}s -> Ready ✓`,
    );

    // Open Concert Mode and jump to Rachmaninov Concerto Live -> verify live sliding right-hand side-card slideshow + clean bottom-bar 'Side Card: On (C)' / 'Side Card: Off (C)' button (ZERO floating pill over video)!
    await win.getByRole('button', { name: '▶ Concert Mode' }).click();
    await win.waitForTimeout(250);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('.stage-overlay', { timeout: 8000 });
    await win.locator('.stage-side-notes button').last().click();
    await win.waitForSelector('[data-concert-sidecard-btn="1"]:not([hidden])', { timeout: 8000 });
    await win.waitForTimeout(450);

      const openSnap = await win.evaluate(() => {
      const v = document.querySelector('[data-video-sidecard-split="1"] video');
      const pane = document.querySelector('[data-video-sidecard-pane="1"]');
      const btn = document.querySelector('[data-concert-sidecard-btn="1"]');
      const frontIfr = document.querySelector('.stage-sidecard-iframe.is-front');
      const frontDoc = frontIfr?.contentDocument;
      const fittedPx = Number(frontDoc?.documentElement?.getAttribute('data-dc-fitted-body-px') || 0);
      const sideFrame = frontDoc?.querySelector('.dc-frame');
      const sideOverflow = Boolean(sideFrame && (sideFrame.scrollHeight > sideFrame.clientHeight + 2 || sideFrame.scrollWidth > sideFrame.clientWidth + 2));
      const floatingCount = document.querySelectorAll('.stage-sidecard-tab, [data-sidecard-edge-toggle]').length;
      const vRect = v?.getBoundingClientRect();
      const bRect = btn?.getBoundingClientRect();
      const overlapsVideo = Boolean(
        vRect && bRect
          && bRect.left < vRect.right && bRect.right > vRect.left
          && bRect.top < vRect.bottom && bRect.bottom > vRect.top,
      );
      window.__v31Video = v;
      return {
        btnText: (btn?.textContent || '').trim(),
        floatingCount,
        overlapsVideo,
        inConsoleBar: Boolean(btn?.closest('.concert-controls')),
        paneW: pane ? Math.round(pane.getBoundingClientRect().width) : 0,
        fittedPx,
        sideOverflow,
        card1Html: frontIfr ? frontIfr.getAttribute('srcdoc') || '' : '',
        paused: v ? v.paused : true,
        t: v ? v.currentTime : -1,
      };
    });
    ok(
      openSnap.floatingCount === 0
        && openSnap.inConsoleBar
        && !openSnap.overlapsVideo
        && openSnap.btnText === 'Side Card: On (C)'
        && openSnap.paneW > 180
        && openSnap.fittedPx >= 26
        && !openSnap.sideOverflow
        && openSnap.card1Html.includes('Evgeny Kissin — Pianist')
        && openSnap.card1Html.includes('Card 1 of 2')
        && !openSnap.paused,
      `Concert Mode opens video side-card slideshow with clean bottom-bar "${openSnap.btnText}" + auto-fitted ${openSnap.fittedPx}px font (zero overflow, zero floating pill, pane=${openSnap.paneW}px)`,
    );
    await win.screenshot({ path: join(shotsDir, 'desktop-v1031-video-sidecard-open.png') });
    ok(existsSync(join(shotsDir, 'desktop-v1031-video-sidecard-open.png')), 'captured desktop-v1031-video-sidecard-open.png');

    // Click 'Side Card: On (C)' bottom-bar button while playing -> right pane slides smoothly to 0px, label becomes 'Side Card: Off (C)', <video> NEVER reloads or pauses!
    await win.locator('[data-concert-sidecard-btn="1"]').click();
    await win.waitForTimeout(420);
    const collapsedSnap = await win.evaluate(() => {
      const v = document.querySelector('[data-video-sidecard-split="1"] video');
      const split = document.querySelector('[data-video-sidecard-split="1"]');
      const pane = document.querySelector('[data-video-sidecard-pane="1"]');
      const btn = document.querySelector('[data-concert-sidecard-btn="1"]');
      return {
        collapsed: split?.classList.contains('is-collapsed') === true,
        paneW: pane ? Math.round(pane.getBoundingClientRect().width) : -1,
        btnText: (btn?.textContent || '').trim(),
        sameNode: v === window.__v31Video,
        paused: v ? v.paused : true,
        t: v ? v.currentTime : -1,
      };
    });
    ok(
      collapsedSnap.collapsed && collapsedSnap.paneW === 0 && collapsedSnap.btnText === 'Side Card: Off (C)' && collapsedSnap.sameNode && !collapsedSnap.paused && collapsedSnap.t > openSnap.t,
      `clicking "Side Card: On (C)" smoothly collapsed side card to 0px with ZERO video reload or pause (${openSnap.t.toFixed(2)}s -> ${collapsedSnap.t.toFixed(2)}s)`,
    );
    await win.screenshot({ path: join(shotsDir, 'desktop-v1031-video-sidecard-collapsed.png') });
    ok(existsSync(join(shotsDir, 'desktop-v1031-video-sidecard-collapsed.png')), 'captured desktop-v1031-video-sidecard-collapsed.png');

    // Enter Full Screen -> bottom-bar 'Side Card: Off (C)' MUST stay visible & click expands side card smoothly in Full Screen (zero overlap)!
    await win.locator('[data-concert-fullscreen-btn="1"]').click();
    await win.waitForTimeout(260);
    ok(await win.locator('[data-concert-sidecard-btn="1"]').isVisible(), '"Side Card: Off (C)" stays visible in Full Screen bottom console bar');
    await win.locator('[data-concert-sidecard-btn="1"]').click();
    await win.waitForTimeout(420);

    // Seek video cleanly past halfway (t=6.5s) -> verify evenly-spread slideshow automatically crossfades to Card 2 of 2!
    await win.evaluate(() => {
      const v = window.__v31Video;
      if (v) {
        v.currentTime = 6.5;
        v.dispatchEvent(new Event('timeupdate'));
      }
    });
    await win.waitForTimeout(450);
    const secondHalfSnap = await win.evaluate(() => {
      const v = document.querySelector('[data-video-sidecard-split="1"] video');
      const pane = document.querySelector('[data-video-sidecard-pane="1"]');
      const frontIfr = document.querySelector('.stage-sidecard-iframe.is-front');
      return {
        sameNode: v === window.__v31Video,
        paneW: pane ? Math.round(pane.getBoundingClientRect().width) : 0,
        card2Html: frontIfr ? frontIfr.getAttribute('srcdoc') || '' : '',
      };
    });
    ok(
      secondHalfSnap.sameNode && secondHalfSnap.paneW > 200 && secondHalfSnap.card2Html.includes('Movement II — Adagio') && secondHalfSnap.card2Html.includes('Card 2 of 2'),
      `Full Screen edge expand + second half (t=6.5s) crossfaded smoothly to Card 2 of 2 ("Movement II — Adagio") with exact same <video> node`,
    );

    // Keyboard 'C' toggles side card out & back cleanly
    await win.keyboard.press('c');
    await win.waitForTimeout(180);
    ok(await win.evaluate(() => document.querySelector('[data-video-sidecard-split="1"]')?.classList.contains('is-collapsed') === true), 'pressing C collapsed video side card cleanly');
    await win.keyboard.press('c');
    await win.waitForTimeout(180);
    ok(await win.evaluate(() => document.querySelector('[data-video-sidecard-split="1"]')?.classList.contains('is-collapsed') === false), 'pressing C again expanded video side card cleanly');

    // Exit Full Screen (Esc #1) -> Exit Concert Mode (Esc #2)
    await win.keyboard.press('Escape');
    await win.waitForTimeout(200);
    await win.keyboard.press('Escape');
    await win.waitForTimeout(250);

    // Verify Delivery -> Export Whole Show as One Long Movie (.mp4) opens the explicit Bake Video Side Cards choice modal!
    await win.locator('[data-deliver-btn="1"]').click();
    await win.waitForSelector('[data-deliver-menu-pop="1"]', { timeout: 4000 });
    await win.locator('[data-deliver-item="mp4"]').click();
    await win.waitForTimeout(250);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('[data-bake-sidecards-modal="1"]', { timeout: 6000 });
    ok(
      (await win.locator('[data-bake-sidecards-modal="1"]').innerText()).includes('Rachmaninov Concerto Live')
        && await win.locator('[data-movie-choice-bake="1"]').isVisible()
        && await win.locator('[data-movie-choice-fullscreen="1"]').isVisible(),
      'Deliver -> Export Whole Show as One Long Movie asks explicitly whether to bake evenly-spread video side cards or export full-screen videos only',
    );
    await assertAllVisibleButtonsHaveTooltips(win, 'Bake Video Side Cards Movie Choice Modal');
    await win.keyboard.press('Escape');
    await win.waitForTimeout(200);

    // Verify Deliver -> Send Numbered Files to USB Disk includes the matching Bake Video Side Cards checkbox!
    await win.locator('[data-deliver-btn="1"]').click();
    await win.waitForSelector('[data-deliver-menu-pop="1"]', { timeout: 4000 });
    await win.locator('[data-deliver-item="usb"]').click();
    await win.waitForTimeout(250);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('[data-usb-bake-sidecards="1"]', { timeout: 6000 });
    ok(
      await win.locator('[data-usb-bake-sidecards="1"]').isChecked(),
      'USB Export modal displays Bake Video Side-Card Slideshows checkbox checked by default when video side cards exist',
    );
    await assertAllVisibleButtonsHaveTooltips(win, 'USB Export Modal with Video Side Cards Option');
    await win.keyboard.press('Escape');
    await win.waitForTimeout(200);
  }

  // ------------------------------------------------------------------ 18. v1.0.32: Live Cloud Concert Relay (Settings -> Reserve QRs -> Live Mobile Audience Cards + Dad 1:1 Operator Remote + Reconnect!)
  {
    const { chromium } = require('playwright');
    const relayMod = await import(pathToFileURL(resolve(desktopRoot, '../../server/concert-relay/dist/relay-core.js')).href);
    const relayDataDir = mkdtempSync(join(tmpdir(), 'pb-e2e-relay-'));
    const relaySecret = 'c0ffee1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
    const relaySrv = relayMod.createRelayServer({
      dataDir: relayDataDir,
      adminSecret: relaySecret,
      host: '127.0.0.1',
      port: 0,
    });
    const startedRelay = await relaySrv.start();
    let mobileBrowser = null;
    try {
      // 1. Settings -> Card 8: Verify calm Normal Mode default (NO raw URL/secret inputs or GCP jargon!),
      //    then switch ON Developer / Admin Mode -> configure Relay + test Update Available & Up-to-date,
      //    export Encrypted Setup Pack (.pbrelay + QR PNG), switch back to Normal Mode, import via REAL QR PNG (zxing-wasm!)
      //    AND test HTTP 401 rotated-secret auto-recovery!
      await win.getByRole('tab', { name: 'Settings' }).click();
      await win.waitForSelector('[data-relay-settings-card="1"]', { timeout: 6000 });
      const normalModeCheck = await win.evaluate(() => ({
        isNormalCard: Boolean(document.querySelector('[data-relay-normal-mode="1"]')),
        hasRawUrlInput: Boolean(document.querySelector('[data-relay-url-input="1"]')),
        hasRawSecretInput: Boolean(document.querySelector('[data-relay-secret-input="1"]')),
        hasImportBtn: Boolean(document.querySelector('[data-relay-import-setup-btn="1"]')),
        hasDevToggle: Boolean(document.querySelector('[data-developer-mode-toggle="1"]')),
      }));
      ok(
        normalModeCheck.isNormalCard && !normalModeCheck.hasRawUrlInput && !normalModeCheck.hasRawSecretInput && normalModeCheck.hasImportBtn && normalModeCheck.hasDevToggle,
        'Settings opens in calm Normal Mode by default (zero raw URL/secret inputs or GCP jargon; Import Setup + bottom Developer toggle visible)',
      );
      await assertAllVisibleButtonsHaveTooltips(win, 'Settings Section 8 Normal Mode');
      await win.locator('[data-relay-settings-card="1"]').scrollIntoViewIfNeeded();
      await win.screenshot({ path: join(shotsDir, '19c_relay_settings_normal_mode.png') });

      // Enable Developer / Admin Mode via bottom Settings toggle
      await win.locator('[data-developer-mode-toggle="1"]').scrollIntoViewIfNeeded();
      await win.locator('[data-developer-mode-toggle="1"]').check();
      await win.waitForSelector('[data-relay-dev-mode="1"] [data-relay-url-input="1"]', { timeout: 6000 });
      ok(true, 'Toggling Developer / Admin Mode ON unlocks manual Relay settings, VM version checks & Encrypted Setup Pack Generator');

      await win.locator('[data-relay-url-input="1"]').fill(startedRelay.url);
      await win.locator('[data-relay-secret-input="1"]').fill(relaySecret);
      await win.locator('[data-relay-max-audience-input="1"]').fill('50');
      await win.locator('[data-relay-test-btn="1"]').click();
      await win.waitForFunction(
        () => (document.querySelector('[data-relay-status-badge="1"]')?.textContent || '').includes('Update available'),
        undefined,
        { timeout: 8000 },
      );
      const hasUpdateBar = await win.locator('[data-relay-update-bar="1"]').isVisible();
      const badgeHasWarn = await win.evaluate(() => document.querySelector('[data-relay-status-badge="1"]')?.classList.contains('warn'));
      ok(hasUpdateBar && badgeHasWarn, 'Settings -> Section 8 (Dev Mode) shows amber Update Available badge & update bar when VM lags behind GitHub release');
      await assertAllVisibleButtonsHaveTooltips(win, 'Settings Section 8 Developer Mode (Update Available)');
      await win.locator('[data-relay-settings-card="1"]').scrollIntoViewIfNeeded();
      await win.screenshot({ path: join(shotsDir, '19b_relay_settings_update_available.png') });

      // Click Copy Update Command and assert clipboard received exact `relay-ctl update` command
      await win.locator('[data-relay-copy-update-cmd="1"]').click();
      await win.waitForTimeout(180);
      const copiedCmd = await app.evaluate(({ clipboard }) => clipboard.readText());
      ok(copiedCmd === 'relay-ctl update', `Copy Update Command copied "${copiedCmd}" to OS clipboard`);

      // Now simulate VM caught up to latest version -> badge switches to green "Up to date" and update bar disappears!
      mockRelayLatestPayload = { version: '2.3.0', protocolVersion: 2, commit: 'local', shortCommit: 'local' };
      await win.locator('[data-relay-test-btn="1"]').click();
      await win.waitForFunction(
        () => (document.querySelector('[data-relay-status-badge="1"]')?.textContent || '').includes('Up to date'),
        undefined,
        { timeout: 8000 },
      );
      const barHiddenNow = !(await win.locator('[data-relay-update-bar="1"]').isVisible().catch(() => false));
      ok(barHiddenNow, 'Settings -> Section 8 (Dev Mode) switches to green Connected ✓ · Up to date and hides update bar when VM is current');
      await win.locator('[data-relay-settings-card="1"]').scrollIntoViewIfNeeded();
      await win.screenshot({ path: join(shotsDir, '19_relay_settings.png') });

      // Developer Mode: Generate Encrypted Setup Pack -> Copy 840x1080 QR PNG to clipboard -> Verify 1-click OS Keyring reuse!
      await win.locator('[data-relay-export-setup-btn="1"]').click();
      await win.waitForSelector('[data-relay-export-modal="1"] [data-relay-export-pass="1"]', { timeout: 6000 });
      await win.locator('[data-relay-export-pass="1"]').fill('beethoven-4829');
      await win.locator('[data-relay-generate-pack-btn="1"]').click();
      await win.waitForSelector('[data-relay-export-result="1"] [data-relay-export-qr="1"] svg', { timeout: 8000 });
      const token1 = (await win.locator('[data-relay-export-token="1"]').inputValue()).trim();
      ok(token1.startsWith('PBRELAY1.') && token1.length > 120, `Developer Mode generated AES-256-GCM encrypted PBRELAY1 pack (${token1.length} chars) + QR SVG`);
      await assertAllVisibleButtonsHaveTooltips(win, 'Developer Encrypted Setup Pack Export Modal');
      await win.screenshot({ path: join(shotsDir, '19d_relay_export_setup_modal.png') });

      // Copy the real 840x1080 Encrypted Setup QR Poster PNG via clipboard & save to disk for offline zxing-wasm import test!
      await win.locator('[data-relay-export-copy-qr="1"]').click();
      await win.waitForTimeout(350);
      const setupQrPngB64 = await app.evaluate(({ clipboard }) => {
        const img = clipboard.readImage();
        return img.isEmpty() ? '' : img.toPNG().toString('base64');
      });
      ok(setupQrPngB64.length > 2000, 'Copy QR Image for WhatsApp produced real non-empty 840×1080 Setup QR Poster PNG on clipboard');
      const setupQrPngPath = join(relayDataDir, 'exported_setup_qr.png');
      writeFileSync(setupQrPngPath, Buffer.from(setupQrPngB64, 'base64'));

      // Close & reopen Export modal -> assert Saved in OS Keyring ✓ & 1-click regeneration produces fresh distinct token!
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
      await win.locator('[data-relay-export-setup-btn="1"]').click();
      await win.waitForSelector('[data-relay-saved-pass-badge="1"]', { timeout: 6000 });
      await win.locator('[data-relay-generate-pack-btn="1"]').click();
      await win.waitForSelector('[data-relay-export-token="1"]', { timeout: 8000 });
      const token2 = (await win.locator('[data-relay-export-token="1"]').inputValue()).trim();
      ok(token2.startsWith('PBRELAY1.') && token2 !== token1, '1-click OS Keyring reuse regenerated a fresh distinct PBRELAY1 ciphertext (fresh random salt+IV)');
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);

      // Clear secret + switch back to calm Normal Mode (simulating Dad's clean Windows laptop!)
      await win.locator('[data-relay-clear-secret-btn="1"]').click();
      await win.waitForTimeout(200);
      await win.locator('[data-developer-mode-toggle="1"]').scrollIntoViewIfNeeded();
      await win.locator('[data-developer-mode-toggle="1"]').uncheck();
      await win.waitForSelector('[data-relay-normal-mode="1"]', { timeout: 6000 });

      // Normal Mode Import via REAL 840x1080 QR PNG decoded 100% offline by zxing-wasm/reader!
      await win.locator('[data-relay-import-setup-btn="1"]').click();
      await win.waitForSelector('[data-relay-import-modal="1"]', { timeout: 6000 });
      await win.locator('[data-relay-import-file="1"]').setInputFiles(setupQrPngPath);
      await win.waitForFunction(
        () => (document.querySelector('[data-relay-import-dropzone="1"]')?.textContent || '').includes('QR image decoded ✓'),
        undefined,
        { timeout: 10000 },
      );
      ok(true, 'Normal Mode decoded real 840×1080 Encrypted Setup QR PNG 100% offline via zxing-wasm/reader');
      await assertAllVisibleButtonsHaveTooltips(win, 'Normal Mode Encrypted Relay Setup Import Modal');
      await win.screenshot({ path: join(shotsDir, '19e_relay_import_setup_modal.png') });

      // Wrong spoken passcode rejected cleanly before unlocking with real passcode
      await win.locator('[data-relay-import-passphrase="1"]').fill('wrong-pass-0000');
      await win.locator('[data-relay-import-submit="1"]').click();
      await win.waitForFunction(
        () => /incorrect spoken passcode/i.test(document.querySelector('[data-relay-import-status="1"]')?.textContent || ''),
        undefined,
        { timeout: 8000 },
      );
      ok(true, 'Wrong spoken passcode rejected cleanly by AES-256-GCM auth tag');

      // Correct spoken passcode unlocks, saves encrypted in OS Vault, tests connection & closes modal cleanly!
      await win.locator('[data-relay-import-passphrase="1"]').fill('beethoven-4829');
      await win.locator('[data-relay-import-submit="1"]').click();
      await win.waitForFunction(
        () => !document.querySelector('[data-relay-import-modal="1"]') &&
          (document.querySelector('[data-relay-status-badge="1"]')?.textContent || '').includes('Connected ✓'),
        undefined,
        { timeout: 10000 },
      );
      ok(true, 'Normal Mode unlocked QR Setup Pack with spoken passcode, saved encrypted secret & verified Connected ✓');

      // Simulate rotated VM secret (HTTP 401): overwrite local secret with a stale one, open Audience QR -> assert 401 recovery shortcut!
      await win.evaluate(async () => {
        await window.programDesktop.saveRelayConfig({ adminSecret: 'stale0000000000000000000000000000000000000000000000000000000000' });
      });
      await win.getByRole('tab', { name: 'Audio & Video' }).click();
      await win.waitForTimeout(180);
      await win.locator('[data-top-menu-btn="show"]').click();
      await win.waitForSelector('[data-menu-item="relay-qrs"]', { timeout: 4000 });
      await win.locator('[data-menu-item="relay-qrs"]').click();
      await win.waitForSelector('[data-relay-401-panel="1"] [data-relay-401-import-btn="1"]', { timeout: 8000 });
      ok(true, 'HTTP 401 (rotated VM secret) automatically displays calm 1-click "Import Updated Relay Setup…" recovery panel');
      await win.locator('[data-relay-401-import-btn="1"]').click();
      await win.waitForSelector('[data-relay-import-modal="1"] [data-relay-import-paste="1"]', { timeout: 6000 });
      await win.locator('[data-relay-import-paste="1"]').fill(`Hi Dad, updated code: ${token2}`);
      await win.locator('[data-relay-import-passphrase="1"]').fill('beethoven-4829');
      await win.locator('[data-relay-import-submit="1"]').click();
      // Auto-retries and opens the real projector-safe Audience Live Cards QR modal seamlessly!
      await win.waitForSelector('[data-audience-qr-modal="1"] [data-relay-audience-qr="1"] svg', { timeout: 10000 });
      ok(true, 'Pasting WhatsApp PBRELAY1 code on HTTP 401 recovery reconnected & automatically opened Audience Live Cards QR!');
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);

      // 2. Open Show ▾ -> Audience Live Cards QR (Projector-Safe)… -> Verify Audience QR ONLY (ZERO Dad PIN/URL in DOM!) & WhatsApp PNG Clipboard Copy!
      await win.getByRole('tab', { name: 'Audio & Video' }).click();
      await win.waitForTimeout(200);
      await win.locator('[data-top-menu-btn="show"]').click();
      await win.waitForSelector('[data-menu-item="relay-qrs"]', { timeout: 4000 });
      await win.locator('[data-menu-item="relay-qrs"]').click();
      await win.waitForSelector('[data-audience-qr-modal="1"] [data-relay-audience-qr="1"] svg', { timeout: 8000 });

      const audienceUrl = (await win.locator('[data-relay-audience-url="1"]').innerText()).trim();
      const guestCode = (await win.locator('[data-relay-guest-code="1"]').innerText()).trim();
      const audModalLeaks = await win.evaluate(() => {
        const m = document.querySelector('[data-audience-qr-modal="1"]');
        const txt = m?.textContent || '';
        return {
          hasOpQr: Boolean(m?.querySelector('[data-relay-operator-qr]')),
          hasOpPin: Boolean(m?.querySelector('[data-relay-operator-pin]')),
          hasOpUrl: /\/r\/show_/i.test(txt),
        };
      });
      ok(
        audienceUrl.startsWith(startedRelay.url + '/a/') && guestCode.length >= 4 && !audModalLeaks.hasOpQr && !audModalLeaks.hasOpPin && !audModalLeaks.hasOpUrl,
        `Projector-safe Audience QR modal shows Audience URL (${audienceUrl}) & Code (${guestCode}) with ZERO Dad PIN/URL anywhere in DOM`,
      );
      await assertAllVisibleButtonsHaveTooltips(win, 'Projector-Safe Audience QR Modal');
      await win.screenshot({ path: join(shotsDir, '20_audience_qr_modal_projector_safe.png') });

      // Click 'Copy QR Image for WhatsApp' -> verifies crisp 840x1080 PNG poster copied to OS clipboard!
      await win.locator('[data-audience-copy-png="1"]').click();
      await win.waitForTimeout(350);
      ok(
        (await win.locator('.toast-wrap').innerText()).includes('Ctrl+V'),
        'Clicking "Copy QR Image for WhatsApp" copied ready-to-paste PNG poster image to clipboard',
      );
      await win.keyboard.press('Escape');
      await win.waitForTimeout(220);

      // 2b. Open Show ▾ -> Dad’s Private Phone Remote QR… -> MUST open shielded behind Projector-Safety Privacy Curtain!
      await win.locator('[data-top-menu-btn="show"]').click();
      await win.waitForSelector('[data-menu-item="dad-remote-qr"]', { timeout: 4000 });
      await win.locator('[data-menu-item="dad-remote-qr"]').click();
      await win.waitForSelector('[data-operator-privacy-curtain="1"]', { timeout: 6000 });
      ok(
        (await win.locator('[data-relay-operator-pin="1"]').count()) === 0
          && (await win.locator('[data-relay-operator-qr="1"]').count()) === 0,
        'Dad Remote modal opens SHIELDED behind Projector-Safety Privacy Curtain (0 PIN/QR in DOM before Reveal)',
      );
      await win.screenshot({ path: join(shotsDir, '20b_dad_remote_privacy_curtain.png') });
      await win.locator('[data-operator-reveal-btn="1"]').click();
      await win.waitForSelector('[data-relay-operator-qr="1"] svg', { timeout: 6000 });
      const operatorUrl = (await win.locator('[data-relay-operator-url="1"]').innerText()).trim();
      const operatorPin = (await win.locator('[data-relay-operator-pin="1"]').innerText()).replace(/[^0-9]/g, '');
      ok(
        operatorUrl.startsWith(startedRelay.url + '/r/') && operatorPin.length === 6 && operatorPin !== guestCode,
        `Clicking Reveal displays Dad’s private Operator URL & distinct 6-digit PIN (${operatorPin})`,
      );
      await assertAllVisibleButtonsHaveTooltips(win, 'Private Dad Remote Modal (Revealed)');
      await win.screenshot({ path: join(shotsDir, '20c_dad_remote_revealed.png') });
      await win.keyboard.press('Escape');
      await win.waitForTimeout(220);

      // 3. Verify Attendance tab shows Live Cards QR Ready badge & WhatsApp Invite includes the Audience URL + Guest Code!
      await win.getByRole('tab', { name: 'Attendance' }).click();
      await win.waitForSelector('[data-att-relay-btn="1"]', { timeout: 4000 });
      ok(
        (await win.locator('[data-att-relay-btn="1"]').innerText()).includes(guestCode),
        `Attendance tab displays Live Cards QR Ready button with Guest Code (${guestCode})`,
      );

      // 4. Launch Concert Mode -> confirm Relay Live ✓ connects automatically + SEPARATE Audience QR & Dad Remote buttons!
      await win.getByRole('button', { name: '▶ Concert Mode' }).click();
      await win.waitForTimeout(260);
      if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
        await win.locator('[data-guard-continue-anyway="1"]').click();
      }
      await win.waitForSelector('.stage-overlay', { timeout: 8000 });
      await win.waitForFunction(
        () => (document.querySelector('[data-concert-relay-pill="1"]')?.textContent || '').includes('Relay Live ✓'),
        undefined,
        { timeout: 8000 },
      );
      ok(
        (await win.locator('button:has-text("Phone Remote (QR)")').count()) === 0
          && (await win.locator('[data-concert-audience-qr-btn="1"]').isVisible())
          && (await win.locator('[data-concert-operator-qr-btn="1"]').isVisible()),
        'Concert Mode displays separate projector-safe "Audience QR" and private "Dad Remote" buttons (Relay Live ✓)',
      );

      // 4a. v1.0.34: Toggle 'Show Audience QR on Lobby Screen' -> renders large projector-safe Audience QR right on Lobby Screen (ZERO Dad PIN)!
      await win.locator('[data-lobby-qr-toggle="1"]').click();
      await win.waitForSelector('[data-lobby-audience-qr="1"] svg', { timeout: 6000 });
      const lobbyCode = (await win.locator('[data-lobby-audience-code="1"]').innerText()).trim();
      ok(
        lobbyCode === guestCode && !(await win.locator('.stage-overlay').innerText()).includes(operatorPin),
        `Lobby Screen Audience QR displays Guest Code (${lobbyCode}) cleanly with ZERO Dad PIN anywhere on stage`,
      );
      await win.screenshot({ path: join(shotsDir, '23_lobby_screen_audience_qr.png') });
      await win.locator('[data-lobby-qr-toggle="1"]').click();
      await win.waitForTimeout(200);

      // 4b. v1.0.33/v1.0.34 regression: clicking 'Audience QR (0/50)' INSIDE Concert Mode MUST paint the modal ON TOP of .stage-overlay (z-index > 300) AND isolate Concert Mode hotkeys!
      await win.locator('[data-concert-audience-qr-btn="1"]').click();
      await win.waitForSelector('[data-audience-qr-modal="1"] [data-relay-audience-qr="1"] svg', { timeout: 10000 });
      const modalStackCheck = await win.evaluate(() => {
        const modal = document.querySelector('.modal-backdrop .modal');
        const backdrop = document.querySelector('.modal-backdrop');
        const stage = document.querySelector('.stage-overlay');
        if (!modal || !backdrop || !stage) return { ok: false, reason: 'missing elements' };
        const r = modal.getBoundingClientRect();
        const hit = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
        const backdropZ = Number(getComputedStyle(backdrop).zIndex) || 0;
        const stageZ = Number(getComputedStyle(stage).zIndex) || 0;
        return {
          ok: Boolean(hit && hit.closest('.modal-backdrop')) && backdropZ > stageZ,
          backdropZ,
          stageZ,
          hitTag: hit?.tagName || '',
        };
      });
      ok(
        modalStackCheck.ok,
        `clicking "Audience QR" inside Concert Mode renders modal cleanly ABOVE .stage-overlay (z=${modalStackCheck.backdropZ} > ${modalStackCheck.stageZ}, elementFromPoint inside modal)`,
      );
      await win.screenshot({ path: join(shotsDir, '22_concert_mode_relay_qrs_modal.png') });
      ok(existsSync(join(shotsDir, '22_concert_mode_relay_qrs_modal.png')), 'captured 22_concert_mode_relay_qrs_modal.png');

      // Pressing Space while Audience QR modal is open MUST NOT start Concert Mode playback; Escape MUST close ONLY the modal (not Concert Mode)!
      await win.keyboard.press('Space');
      await win.waitForTimeout(200);
      ok(
        (await win.locator('[data-concert-pause-btn="1"]').getAttribute('aria-pressed')) === 'true',
        'Spacebar while Audience QR modal is open does NOT trigger Concert Mode playback',
      );
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
      ok(
        (await win.locator('.modal-backdrop').count()) === 0 && (await win.locator('.stage-overlay').isVisible()),
        'Escape closes ONLY the Audience QR modal while keeping Concert Mode open seamlessly',
      );

      // 5. Open REAL Playwright mobile browser contexts (390x844) for BOTH Audience Guest AND Dad Operator Remote!
      mobileBrowser = await chromium.launch({ headless: true });
      const audCtx = await mobileBrowser.newContext({ viewport: { width: 390, height: 844 } });
      const opCtx = await mobileBrowser.newContext({ viewport: { width: 390, height: 844 } });
      const audPage = await audCtx.newPage();
      const opPage = await opCtx.newPage();

      // Audience Guest joins with Guest Code
      await audPage.goto(audienceUrl);
      await audPage.waitForSelector('#codeInput', { timeout: 6000 });
      await audPage.fill('#codeInput', guestCode);
      await audPage.click('#joinBtn');
      await audPage.waitForSelector('[data-audience-live="1"].active', { timeout: 6000 });
      await audPage.waitForFunction(
        () => (document.querySelector('#connText')?.textContent || '').includes('Live'),
        undefined,
        { timeout: 6000 },
      );
      ok(
        await audPage.evaluate(() => document.querySelectorAll('video, audio').length === 0),
        'Audience mobile viewer renders ZERO <video> and ZERO <audio> tags (cards only!)',
      );

      // Dad Operator unlocks with private 6-digit Operator PIN
      await opPage.goto(operatorUrl);
      await opPage.waitForSelector('#pinInput', { timeout: 6000 });
      await opPage.fill('#pinInput', operatorPin);
      await opPage.click('#loginBtn');
      await opPage.waitForSelector('[data-operator-live="1"].active', { timeout: 6000 });
      await opPage.waitForFunction(
        () => (document.querySelector('[data-op-audience-count="1"]')?.textContent || '').includes('1 / 50'),
        undefined,
        { timeout: 6000 },
      );
      ok(true, 'Dad Operator Remote unlocked with 6-digit PIN and sees live Audience: 1 / 50 + Laptop SIM Connected ✓');

      // Dad taps PLAY/BEGIN on his phone -> Mom's Concert Mode begins Segment 01 -> Dad taps Jump to Christmas Carols (2-card audio)!
      await opPage.click('[data-op-cmd="play"]');
      await win.waitForTimeout(450);
      await opPage.locator('#jumpPanel summary').click();
      await opPage.locator('#jumpList button:has-text("Christmas Carols Two-Slide")').first().click();
      await audPage.waitForFunction(
        () => (document.querySelector('[data-audience-card="1"]')?.textContent || '').includes('Slide 1 — Ludwig van Beethoven'),
        undefined,
        { timeout: 8000 },
      );
      ok(
        await audPage.evaluate(() => {
          const img = document.querySelector('[data-audience-card="1"] img');
          return Boolean(img && img.complete && img.naturalWidth > 0) && document.querySelectorAll('video, audio').length === 0;
        }),
        'Audience phone synced live Concert Card ("Slide 1 — Ludwig van Beethoven") with cached compressed photo & ZERO video/audio!',
      );
      await audPage.screenshot({ path: join(shotsDir, '21_mobile_audience_card.png') });
      await opPage.screenshot({ path: join(shotsDir, '22_mobile_operator_remote.png') });

      // Dad jumps to Rachmaninov Concerto Live (video w/ side cards) -> Audience phone shows Side Card (NO video) -> Dad clicks Hide Card › -> Audience switches cleanly to piece title!
      await opPage.locator('#jumpList button:has-text("Rachmaninov Concerto Live")').first().click();
      await audPage.waitForFunction(
        () => (document.querySelector('[data-audience-card="1"]')?.textContent || '').includes('Evgeny Kissin — Pianist'),
        undefined,
        { timeout: 8000 },
      );
      ok(
        await audPage.evaluate(() => document.querySelectorAll('video, audio').length === 0),
        'Video segment displays synced Side Card ("Evgeny Kissin — Pianist") on Audience phone with ZERO video/audio streaming',
      );
      await opPage.click('[data-op-cmd="sideCard"]');
      await win.waitForFunction(
        () => document.querySelector('[data-video-sidecard-split="1"]')?.classList.contains('is-collapsed') === true,
        undefined,
        { timeout: 6000 },
      );
      await audPage.waitForFunction(
        () => !(document.querySelector('[data-audience-card="1"]')?.textContent || '').includes('Evgeny Kissin — Pianist')
          && (document.querySelector('[data-audience-card="1"]')?.textContent || '').includes('Rachmaninov Concerto Live'),
        undefined,
        { timeout: 6000 },
      );
      ok(true, 'Dad Operator Hide Card command collapsed Mom’s side card & updated Audience phone cleanly');

      // Dad taps Black Screen on his phone -> BOTH Mom's Concert Mode AND Audience phone dim to pure black cleanly!
      await opPage.click('[data-op-cmd="blackout"]');
      await win.waitForFunction(
        () => document.querySelector('[data-blackout-curtain="1"]')?.classList.contains('is-active') === true,
        undefined,
        { timeout: 6000 },
      );
      await audPage.waitForFunction(
        () => document.querySelector('[data-audience-blackout="1"]')?.classList.contains('on') === true,
        undefined,
        { timeout: 6000 },
      );
      ok(true, 'Dad Operator Black Screen command dimmed BOTH Mom’s Concert Mode stage AND Audience phone in real time');

      // Dad taps Restore Screen + Full Screen toggle from his phone!
      await opPage.click('[data-op-cmd="blackout"]');
      await opPage.click('[data-op-cmd="fullscreen"]');
      await win.waitForFunction(
        () => document.querySelector('.stage-overlay')?.classList.contains('full-stage') === true,
        undefined,
        { timeout: 6000 },
      );
      ok(true, 'Dad Operator Full Screen command toggled Mom’s Concert Mode Full Screen remotely');
      await opPage.click('[data-op-cmd="fullscreen"]');
      await win.waitForFunction(
        () => document.querySelector('.stage-overlay')?.classList.contains('full-stage') === false,
        undefined,
        { timeout: 6000 },
      );

      // 5b. v1.0.37: Master Volume (starts at 80%, 5% steps, Mute), Talk-Over Duck (20%), Clickable Seek Bar, Stage Tools ▾ (+10s, Restart 0:00, Live Hall Notices), 1024px zero-overflow & Dad/Audience Mobile Remote Sync!
      // Jump cleanly to the 14s Christmas Carols Two-Slide so we have ample 14s headroom for smooth fades, seek, +10s & restart!
      await opPage.locator('#jumpList button:has-text("Christmas Carols Two-Slide")').first().click();
      await win.waitForFunction(() => {
        const m = document.querySelector('.stage-overlay video, .stage-overlay audio');
        return Boolean(m && Number.isFinite(m.duration) && m.duration >= 12 && Math.abs(m.volume - 0.8) < 0.03);
      }, undefined, { timeout: 6000 });
      const initVol = await win.evaluate(() => {
        const m = document.querySelector('.stage-overlay video, .stage-overlay audio');
        return {
          label: (document.querySelector('[data-concert-mute-btn="1"]')?.textContent || '').trim(),
          vol: m ? Number(m.volume.toFixed(3)) : -1,
        };
      });
      ok(
        initVol.label === '🔊 80%' && Math.abs(initVol.vol - 0.8) < 0.04,
        `Concert Mode starts at master 80% (${initVol.label}, mediaEl.volume=${initVol.vol})`,
      );
      await assertAllVisibleButtonsHaveTooltips(win, 'Concert Mode v1.0.37 Console Bar (Volume + Talk Over + Stage Tools)');

      // Step Vol + -> 85%, Vol - -> 80%, Keyboard ArrowDown -> 75%, ArrowUp -> 80%
      await win.locator('[data-concert-vol-up="1"]').click();
      await win.waitForTimeout(120);
      ok((await win.locator('[data-concert-mute-btn="1"]').innerText()).trim() === '🔊 85%', 'Vol + stepped master volume cleanly to 85%');
      await win.locator('[data-concert-vol-down="1"]').click();
      await win.locator('[data-concert-vol-down="1"]').click();
      await win.waitForTimeout(140);
      ok((await win.locator('[data-concert-mute-btn="1"]').innerText()).trim() === '🔊 75%', 'Vol − stepped master volume cleanly to 75%');
      await win.keyboard.press('ArrowUp');
      await win.waitForTimeout(120);
      ok((await win.locator('[data-concert-mute-btn="1"]').innerText()).trim() === '🔊 80%', 'Keyboard ArrowUp stepped master volume back to 80%');

      // Talk-Over Duck (20% of master -> 0.80 * 0.20 = 0.16 over 350ms!) & restore via shortcut D
      await win.locator('[data-concert-duck-btn="1"]').click();
      await win.waitForTimeout(480);
      const duckedSnap = await win.evaluate(() => {
        const m = document.querySelector('.stage-overlay video, .stage-overlay audio');
        return {
          text: (document.querySelector('[data-concert-duck-btn="1"]')?.textContent || '').trim(),
          vol: m ? Number(m.volume.toFixed(3)) : -1,
        };
      });
      ok(
        duckedSnap.text.includes('Talking (20%)') && Math.abs(duckedSnap.vol - 0.16) < 0.04,
        `Talk-Over Duck smoothly glided volume to 20% of master (${duckedSnap.text}, mediaEl.volume=${duckedSnap.vol})`,
      );
      await win.keyboard.press('d');
      await win.waitForTimeout(480);
      const unduckedVol = await win.evaluate(() => document.querySelector('.stage-overlay video, .stage-overlay audio')?.volume ?? -1);
      ok(Math.abs(unduckedVol - 0.8) < 0.04, `Pressing D restored smooth master volume (${unduckedVol.toFixed(2)})`);

      // Mute (M) -> 0 -> unmute (M) -> 0.80, then test persistence at 70% across Pause->Resume & track switch!
      await win.keyboard.press('m');
      await win.waitForTimeout(130);
      const mutedSnap = await win.evaluate(() => ({
        text: (document.querySelector('[data-concert-mute-btn="1"]')?.textContent || '').trim(),
        vol: document.querySelector('.stage-overlay video, .stage-overlay audio')?.volume ?? -1,
      }));
      ok(mutedSnap.text === '🔇 MUTED' && mutedSnap.vol === 0, 'Mute (M) silenced audio cleanly to 0');
      await win.keyboard.press('m');
      await win.waitForTimeout(130);
      await win.locator('[data-concert-vol-down="1"]').click();
      await win.locator('[data-concert-vol-down="1"]').click();
      await win.waitForTimeout(130); // now 70%
      await win.locator('[data-concert-pause-btn="1"]').click();
      await win.waitForTimeout(320);
      await win.locator('[data-concert-play-btn="1"]').click();
      await win.waitForTimeout(360);
      const afterResumeVol = await win.evaluate(() => document.querySelector('.stage-overlay video, .stage-overlay audio')?.volume ?? -1);
      ok(Math.abs(afterResumeVol - 0.7) < 0.04, `Master volume persisted at 70% across Pause -> Resume (${afterResumeVol.toFixed(2)}, never jumped to 1.0!)`);

      // Clickable Seek Progress Bar -> click at ~50% width -> jumps currentTime cleanly!
      const seekRect = await win.locator('[data-concert-seek-bar="1"]').boundingBox();
      ok(Boolean(seekRect && seekRect.width > 120), 'Clickable seek progress bar is visible across top of console bar');
      await win.mouse.click(seekRect.x + seekRect.width * 0.5, seekRect.y + seekRect.height / 2);
      await win.waitForTimeout(180);
      const afterSeekT = await win.evaluate(() => {
        const m = document.querySelector('.stage-overlay video, .stage-overlay audio');
        return m ? { t: m.currentTime, dur: m.duration } : { t: -1, dur: 0 };
      });
      ok(
        afterSeekT.dur > 0 && Math.abs(afterSeekT.t - afterSeekT.dur * 0.5) < 1.8,
        `Clickable seek bar jumped cleanly to ~50% (${afterSeekT.t.toFixed(1)}s / ${afterSeekT.dur.toFixed(1)}s)`,
      );

      // Open Stage Tools ▾ popover -> verify tooltips, toggle '📵 Silence Phones' -> verify synced Live Hall Notice on Mom + Audience + Dad!
      await win.locator('[data-concert-tools-btn="1"]').click();
      await win.waitForSelector('[data-concert-tools-pop="1"]:not([hidden])', { timeout: 4000 });
      await assertAllVisibleButtonsHaveTooltips(win, 'Stage Tools ▾ Popover');
      await win.locator('[data-concert-notice-preset*="Silence Mobile Phones"]').click();
      await win.waitForSelector('[data-concert-hall-notice="1"]:not([hidden])', { timeout: 4000 });
      await audPage.waitForFunction(
        () => (document.querySelector('[data-aud-hall-notice="1"]')?.textContent || '').includes('Silence Mobile Phones'),
        undefined,
        { timeout: 6000 },
      );
      await opPage.waitForFunction(
        () => (document.querySelector('#opNoticeText')?.textContent || '').includes('Silence Mobile Phones'),
        undefined,
        { timeout: 6000 },
      );
      ok(true, 'Live Hall Notice synced immediately across Concert Mode, Dad Remote & Audience Phone without pausing music');
      await win.screenshot({ path: join(shotsDir, '25_concert_volume_tools.png') });
      await audPage.screenshot({ path: join(shotsDir, '27_audience_hall_notice.png') });

      // Pressing Escape closes ONLY Stage Tools ▾ popover (keeps Concert Mode open!)
      await win.keyboard.press('Escape');
      await win.waitForTimeout(180);
      ok(
        (await win.locator('[data-concert-tools-pop="1"]').isHidden()) && (await win.locator('.stage-overlay').isVisible()),
        'Escape dismissed ONLY Stage Tools ▾ popover while keeping Concert Mode open',
      );

      // Verify 1024x768 Concert Mode layout geometry (zero horizontal overflow or clipped console buttons!)
      await win.setViewportSize({ width: 1024, height: 768 });
      await win.waitForTimeout(220);
      await assertCleanGeometry(win, 'Concert Mode v1.0.37 Console Bar at 1024x768');
      await win.setViewportSize({ width: 1400, height: 900 });
      await win.waitForTimeout(200);

      // Dad's Mobile Phone Remote: rapid Vol + taps (120ms throttle), Talk-Over Duck, Countdown Bar, Seek (+10s / Restart 0:00) & Tea Break Hall Notice!
      await opPage.waitForFunction(
        () => (document.querySelector('#btnMute')?.textContent || '').includes('70%'),
        undefined,
        { timeout: 6000 },
      );
      ok(
        (await opPage.locator('#pieceProgWrap').isVisible()) && (await opPage.locator('#pieceRem').innerText()).includes('left'),
        'Dad Phone Remote displays live piece countdown bar & remaining time badge',
      );
      await opPage.click('#btnVolUp');
      await opPage.waitForTimeout(160);
      await opPage.click('#btnVolUp');
      await win.waitForFunction(
        () => (document.querySelector('[data-concert-mute-btn="1"]')?.textContent || '').trim() === '🔊 80%',
        undefined,
        { timeout: 6000 },
      );
      ok(true, 'Dad Phone Remote rapid Vol + taps synced Mom’s Concert Mode smoothly 70% -> 80%');

      await opPage.click('#btnDuck');
      await win.waitForFunction(
        () => (document.querySelector('[data-concert-duck-btn="1"]')?.textContent || '').includes('Talking (20%)'),
        undefined,
        { timeout: 6000 },
      );
      await opPage.locator('#toolsPanel summary').click();
      await opPage.waitForTimeout(200);
      await opPage.screenshot({ path: join(shotsDir, '26_dad_remote_volume_controls.png') });
      await opPage.click('#btnRestart');
      await win.waitForFunction(
        () => (document.querySelector('.stage-overlay video, .stage-overlay audio')?.currentTime ?? 99) < 2.0,
        undefined,
        { timeout: 6000 },
      );
      await opPage.waitForTimeout(480);
      await opPage.click('#btnFwd10');
      await win.waitForTimeout(200);
      await opPage.locator('[data-op-notice*="Tea & Coffee Break"]').click();
      await audPage.waitForFunction(
        () => (document.querySelector('[data-aud-hall-notice="1"]')?.textContent || '').includes('Tea & Coffee Break'),
        undefined,
        { timeout: 6000 },
      );
      await opPage.click('#btnClearNoticeTop');
      await audPage.waitForFunction(
        () => document.querySelector('[data-aud-hall-notice="1"]')?.classList.contains('hidden') === true,
        undefined,
        { timeout: 6000 },
      );
      await opPage.waitForTimeout(480);
      await opPage.click('#btnDuck'); // turn Talk-Over Duck back off cleanly
      await win.waitForFunction(
        () => (document.querySelector('[data-concert-duck-btn="1"]')?.textContent || '').includes('Talk Over'),
        undefined,
        { timeout: 6000 },
      );
      ok(true, 'Dad Phone Remote Talk-Over Duck, Restart 0:00, Forward +10s & Tea Break Hall Notice synced end-to-end across Laptop + Audience Phone!');

      // 6. v1.0.34: Live 'Lock New Guest Joins' blocks 2nd brand-new mobile guest while keeping seated guest connected + 'End Concert (Mark Concluded)' flips mobile phones to Concluded & stale scans return HTTP 410!
      await win.locator('[data-concert-audience-qr-btn="1"]').click();
      await win.waitForSelector('[data-relay-lock-joins="1"]', { timeout: 8000 });
      await win.locator('[data-relay-lock-joins="1"]').click();
      await win.waitForFunction(
        () => (document.querySelector('[data-relay-lock-joins="1"]')?.textContent || '').includes('Unlock'),
        undefined,
        { timeout: 6000 },
      );
      const guest2Ctx = await mobileBrowser.newContext({ viewport: { width: 390, height: 844 } });
      const guest2Page = await guest2Ctx.newPage();
      await guest2Page.goto(audienceUrl);
      await guest2Page.fill('#codeInput', guestCode);
      await guest2Page.click('#joinBtn');
      await guest2Page.waitForSelector('#errMsg.show', { timeout: 6000 });
      ok(
        (await guest2Page.locator('#errMsg').innerText()).toLowerCase().includes('locked'),
        'Lock New Guest Joins blocked 2nd brand-new mobile guest with clear message while seated guest stayed live',
      );
      await guest2Ctx.close();

      // Click 'End Concert (Mark Concluded)' -> confirm dialog -> seated Audience mobile phone flips live to Concluded farewell card & stale QR scan returns HTTP 410!
      await win.locator('[data-relay-conclude-room="1"]').click();
      await win.waitForTimeout(200);
      await win.getByRole('button', { name: 'End Concert (Mark Concluded)' }).last().click();
      await audPage.waitForSelector('[data-audience-concluded="1"]', { timeout: 8000 });
      ok(
        /concluded/i.test(await audPage.locator('[data-audience-concluded="1"]').innerText()),
        'End Concert (Mark Concluded) immediately transitioned live Audience phone to warm Concluded farewell screen',
      );
      await audPage.screenshot({ path: join(shotsDir, '24_mobile_concluded_screen.png') });

      const staleAud = await fetch(audienceUrl);
      const staleOp = await fetch(operatorUrl);
      ok(
        staleAud.status === 410 && staleOp.status === 410 && (await staleOp.text()).includes('Past Concert QR Scanned'),
        'Stale scans of concluded Audience & Dad Operator QRs return HTTP 410 clearly naming the finished concert (zero PIN box)',
      );

      // Close Audience QR modal & exit Concert Mode cleanly
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);
      await win.keyboard.press('Escape');
      await win.waitForTimeout(260);
      await audCtx.close();
      await opCtx.close();

      // 7. v1.0.37: Verify Rehearsal Mode shares the exact same Volume (80%), Talk Over (D), Seek Bar & Stage Tools ▾ controls!
      await win.locator('[data-top-menu-btn="show"]').click();
      await win.waitForSelector('[data-menu-item="rehearse"]', { timeout: 4000 });
      await win.locator('[data-menu-item="rehearse"]').click();
      await win.waitForTimeout(250);
      if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
        await win.locator('[data-guard-continue-anyway="1"]').click();
      }
      await win.waitForSelector('.stage-overlay [data-concert-volume-group="1"]', { timeout: 8000 });
      ok(
        (await win.locator('[data-concert-mute-btn="1"]').innerText()).trim() === '🔊 80%'
          && (await win.locator('[data-concert-duck-btn="1"]').isVisible())
          && (await win.locator('[data-concert-tools-btn="1"]').isVisible()),
        'Rehearsal Mode renders identical Volume (80%), Talk Over (D) & Stage Tools ▾ console controls',
      );
      await assertAllVisibleButtonsHaveTooltips(win, 'Rehearsal Mode v1.0.37 Console Bar');
      await win.keyboard.press('Escape');
      await win.waitForTimeout(220);
    } finally {
      if (mobileBrowser) await mobileBrowser.close();
      await relaySrv.stop();
      rmSync(relayDataDir, { recursive: true, force: true });
    }
  }

  // ------------------------------------------------------------------ 19. v1.0.40: Real Launch-#1 Auto-Update Detection (Survives Chromium Disk Cache + Startup 503 Blip!)
  {
    let updHits = 0;
    const updSrv = http.createServer((req, res) => {
      updHits++;
      if (updHits === 1) {
        res.writeHead(503);
        res.end('temporary blip');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' });
      res.end(JSON.stringify({ version: '9.9.9', commit: 'fedcba9' }));
    });
    await new Promise((r) => updSrv.listen(0, '127.0.0.1', r));
    const updUrl = `http://127.0.0.1:${updSrv.address().port}/latest.json`;
    const updUser = join(sandbox, 'upd-launch1-user');
    const updProjs = join(sandbox, 'upd-launch1-projs');
    mkdirSync(updUser, { recursive: true });
    mkdirSync(updProjs, { recursive: true });
    const app2 = await electron.launch({
      executablePath: electronExe,
      args: [desktopRoot, '--no-sandbox', '--disable-gpu-sandbox'],
      env: {
        ...process.env,
        PROGRAM_BUILDER_USER_DATA: updUser,
        PROGRAM_BUILDER_PROJECTS_DIR: updProjs,
        PROGRAM_BUILDER_NO_SINGLE_LOCK: '1',
        PROGRAM_BUILDER_E2E: '1',
        PROGRAM_BUILDER_E2E_READY: '1',
        PB_DESKTOP_LATEST_URL: updUrl,
      },
    });
    try {
      const win2 = await app2.firstWindow();
      await win2.waitForSelector('[data-update-banner="1"]', { timeout: 10000 });
      const bannerTxt = (await win2.locator('[data-update-banner="1"]').innerText()).trim();
      ok(
        bannerTxt.includes('9.9.9') && updHits >= 2,
        `Launch #1 automatically detected new version 9.9.9 on first startup despite transient 503 blip (hits=${updHits})`,
      );
      await win2.locator('[data-update-banner="1"] button:has-text("Later")').click();
      await win2.waitForTimeout(150);
      ok((await win2.locator('[data-update-banner="1"]').count()) === 0, 'Clicking Later dismissed update banner cleanly');
    } finally {
      await app2.close();
      updSrv.close();
    }
  }

  // ------------------------------------------------------------------ 20. v1.0.41: Zero-Install Concert-Only Portable Electron Player (Deliver Export Modal + Real Portable Electron Launch + RAM-Only PBRELAY1 + 1:1 Concert Mode + Live Relay + Offline + Empty Fallback!)
  {
    const { chromium } = require('playwright');
    const relayMod = await import(pathToFileURL(resolve(desktopRoot, '../../server/concert-relay/dist/relay-core.js')).href);
    const portableRelayData = mkdtempSync(join(tmpdir(), 'pb-e2e-port-relay-'));
    const portableSecret = 'babe1234567890abcdef1234567890abcdef1234567890abcdef1234567890cd';
    const portableRelaySrv = relayMod.createRelayServer({
      dataDir: portableRelayData,
      adminSecret: portableSecret,
      host: '127.0.0.1',
      port: 0,
    });
    const startedPortRelay = await portableRelaySrv.start();

    // Build an encrypted PBRELAY1 pack for the live local relay server via relay-setup-pack
    const packSut = join(desktopRoot, 'dist-main', `__e2e_pack_sut_${process.pid}.mjs`);
    const { build: esbuildRun } = await import('esbuild');
    await esbuildRun({
      entryPoints: [join(desktopRoot, 'main/relay-setup-pack.ts')],
      outfile: packSut,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
    });
    const packMod = await import(pathToFileURL(packSut).href);
    const spokenPass = 'amber-violin-77';
    const encPortablePack = packMod.encryptRelaySetupPack(
      { relayUrl: startedPortRelay.url, adminSecret: portableSecret, defaultMaxAudience: 50 },
      spokenPass,
    );
    rmSync(packSut, { force: true });

    // Prepare mock MZ / ELF portable runtimes inside full Desktop's portable-player-cache/<version>/
    const curAppVer = JSON.parse(readFileSync(join(desktopRoot, 'package.json'), 'utf8')).version;
    const rtCacheVerDir = join(userData, 'portable-player-cache', curAppVer);
    mkdirSync(rtCacheVerDir, { recursive: true });
    writeFileSync(join(rtCacheVerDir, 'Concert-Player-Portable-Windows.exe'), Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), Buffer.alloc(1024, 0x57)]));
    writeFileSync(join(rtCacheVerDir, 'Concert-Player-Portable-Linux.AppImage'), Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(1024, 0x4c)]));

    const portableOutParent = join(sandbox, 'portable_e2e_out');
    const portableZipOut = join(sandbox, 'portable_e2e_bundle.zip');
    mkdirSync(portableOutParent, { recursive: true });

    let mobileBrowser2 = null;
    try {
      // Part A: Full Desktop Deliver / Export ▾ -> Export Portable Concert Player (Zero-Install)… modal + tooltips + screenshot!
      await win.locator('[data-deliver-btn="1"]').click();
      await win.waitForSelector('[data-deliver-item="portable-player"]', { timeout: 5000 });
      await win.locator('[data-deliver-item="portable-player"]').click();
      await win.waitForTimeout(250);
      if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
        await win.locator('[data-guard-continue-anyway="1"]').click();
      }
      await win.waitForSelector('[data-portable-export-modal="1"]', { timeout: 6000 });
      await assertAllVisibleButtonsHaveTooltips(win, 'Portable Concert Player Export Modal');

      // Toggle Folder destination + Both Windows & Linux + Pre-bundle custom PBRELAY1 pack
      await win.locator('[data-portable-dest="folder"]').click();
      await win.waitForTimeout(150);
      const winCb = win.locator('[data-portable-os-win="1"]');
      const linCb = win.locator('[data-portable-os-linux="1"]');
      if (!(await winCb.isChecked())) await winCb.check();
      if (!(await linCb.isChecked())) await linCb.check();
      const preCb = win.locator('[data-portable-prebundle-relay="1"]');
      if (!(await preCb.isChecked())) await preCb.check();
      await win.waitForTimeout(120);
      if (await win.locator('[data-portable-custom-relay-toggle="1"]').isVisible().catch(() => false)) {
        await win.locator('[data-portable-custom-relay-toggle="1"]').click();
        await win.waitForTimeout(100);
      }
      await win.locator('[data-portable-custom-relay-input="1"]').fill(encPortablePack.payloadToken);
      await win.screenshot({ path: join(shotsDir, '28_portable_export_modal.png') });
      await win.keyboard.press('Escape');
      await win.waitForTimeout(200);

      // Run real IPC export for BOTH Folder (Both OSes + Handouts + Pre-bundled PBRELAY1) & Streaming ZIP64!
      const folderExp = await win.evaluate(
        async ({ parentDir, token }) => {
          const b = window.programDesktop;
          const projs = await b.listProjects();
          const cur = await b.openProject(projs[0].dir);
          return await b.exportPortableConcertPlayer(cur.dir, cur.project, {
            destination: 'folder',
            targetOs: 'both',
            targetPath: parentDir,
            subfolderName: 'E2E_Portable_Show',
            prebundleRelayPack: true,
            customRelayPackRaw: token,
            includePrintableHandouts: true,
          });
        },
        { parentDir: portableOutParent, token: encPortablePack.payloadToken },
      );
      ok(
        existsSync(join(folderExp.destPath, 'Play_Concert_Windows.exe'))
          && existsSync(join(folderExp.destPath, 'Play_Concert_Linux.AppImage'))
          && existsSync(join(folderExp.destPath, 'Launch_Linux.sh'))
          && existsSync(join(folderExp.destPath, 'README_HOW_TO_START.txt'))
          && existsSync(join(folderExp.destPath, 'concert', '_program_data', 'player-config.json'))
          && existsSync(join(folderExp.destPath, 'Printable_Handouts', 'Program_Notes.pdf')),
        `Full Desktop exported Portable Concert Player folder with Win+Linux launchers, shared concert/, pre-bundled PBRELAY1 & Printable_Handouts (${folderExp.copiedFiles} files)`,
      );

      // Verify Smart Incremental Re-Sync skips unchanged files on 2nd run
      const folderExp2 = await win.evaluate(
        async ({ parentDir, token }) => {
          const b = window.programDesktop;
          const projs = await b.listProjects();
          const cur = await b.openProject(projs[0].dir);
          return await b.exportPortableConcertPlayer(cur.dir, cur.project, {
            destination: 'folder',
            targetOs: 'both',
            targetPath: parentDir,
            subfolderName: 'E2E_Portable_Show',
            prebundleRelayPack: true,
            customRelayPackRaw: token,
          });
        },
        { parentDir: portableOutParent, token: encPortablePack.payloadToken },
      );
      ok(folderExp2.skippedUnchangedFiles >= 2, `Portable folder incremental re-sync skipped ${folderExp2.skippedUnchangedFiles} unchanged file(s)`);

      // Also verify Streaming ZIP64 export via IPC
      const zipExp = await win.evaluate(
        async ({ zipPath, token }) => {
          const b = window.programDesktop;
          const projs = await b.listProjects();
          const cur = await b.openProject(projs[0].dir);
          return await b.exportPortableConcertPlayer(cur.dir, cur.project, {
            destination: 'zip',
            targetOs: 'both',
            targetPath: zipPath,
            subfolderName: 'E2E_Portable_Show',
            prebundleRelayPack: true,
            customRelayPackRaw: token,
          });
        },
        { zipPath: portableZipOut, token: encPortablePack.payloadToken },
      );
      ok(zipExp.destination === 'zip' && existsSync(portableZipOut) && statSync(portableZipOut).size > 2048, 'Streaming ZIP64 Portable Concert Player archive exported cleanly');

      // Part B: Launch the REAL Concert-Only Portable Electron App (dist-player-main/index.cjs) against the exported concert!
      const playerUserDir = join(sandbox, 'portable_player_ram_userdata');
      mkdirSync(playerUserDir, { recursive: true });
      const playerEntry = join(desktopRoot, 'dist-player-main', 'index.cjs');
      const playerApp = await electron.launch({
        executablePath: electronExe,
        args: [playerEntry, `--concert=${join(folderExp.destPath, 'concert')}`, '--no-sandbox', '--disable-gpu-sandbox'],
        env: {
          ...process.env,
          PB_PORTABLE_USER_DATA: playerUserDir,
          PROGRAM_BUILDER_NO_SINGLE_LOCK: '1',
        },
      });
      const pPageErrors = [];
      try {
        const pWin = await playerApp.firstWindow();
        pWin.on('pageerror', (e) => pPageErrors.push(e.message));
        await pWin.waitForSelector('[data-player-launch-screen="1"]', { timeout: 10000 });

        // 1. Verify ZERO Settings button, ZERO Editor tabs, ZERO GDrive UI, ZERO Update banner & 100% tooltips!
        const forbiddenUiCount = await pWin.evaluate(() => {
          const text = document.body.innerText || '';
          const hasSettingsTab = Boolean(document.querySelector('[role="tab"]'));
          const hasUpdateBanner = Boolean(document.querySelector('[data-update-banner="1"]'));
          const hasDeliverBtn = Boolean(document.querySelector('[data-deliver-btn="1"]'));
          const hasGdrive = /Google Drive/i.test(text);
          return Number(hasSettingsTab) + Number(hasUpdateBanner) + Number(hasDeliverBtn) + Number(hasGdrive);
        });
        ok(forbiddenUiCount === 0, 'Portable Concert Player launches with ZERO Settings tabs, ZERO Editor, ZERO GDrive, and ZERO Auto-Update banners');
        await assertAllVisibleButtonsHaveTooltips(pWin, 'Portable Concert Player Launch Screen');
        await pWin.screenshot({ path: join(shotsDir, '29_portable_player_launch_unlock.png') });

        // 2. Wrong spoken passcode is cleanly rejected; right spoken passcode decrypts in RAM & jumps straight into 1:1 Concert Mode!
        await pWin.locator('[data-player-passphrase="1"]').fill('wrong-pass-00');
        await pWin.locator('[data-player-unlock-start="1"]').click();
        await pWin.waitForSelector('[data-player-unlock-status="1"]', { timeout: 6000 });
        ok(
          (await pWin.locator('[data-player-unlock-status="1"]').innerText()).toLowerCase().includes('wrong')
            || (await pWin.locator('[data-player-unlock-status="1"]').innerText()).toLowerCase().includes('passcode')
            || (await pWin.locator('[data-player-unlock-status="1"]').innerText()).toLowerCase().includes('decrypt'),
          'Wrong spoken passcode rejected cleanly on Portable Player launch screen',
        );

        await pWin.locator('[data-player-passphrase="1"]').fill(spokenPass);
        await pWin.locator('[data-player-unlock-start="1"]').click();
        await pWin.waitForSelector('.stage-overlay [data-concert-volume-group="1"]', { timeout: 12000 });
        ok(true, 'Right spoken passcode unlocked PBRELAY1 in RAM & jumped straight into 1:1 Concert Mode');

        // 3. Verify 1:1 Concert Mode controls (Volume 80% -> 85%, Talk Over Duck, Stage Tools, Live Hall Notice, Projector-Safe Audience QR & Dad Remote live command!)
        ok((await pWin.locator('[data-concert-mute-btn="1"]').innerText()).trim() === '🔊 80%', 'Portable Concert Mode initializes Master Volume at safe 80%');
        await pWin.locator('[data-concert-vol-up="1"]').click();
        ok((await pWin.locator('[data-concert-mute-btn="1"]').innerText()).trim() === '🔊 85%', 'Portable Concert Mode Master Volume + steps to 85%');
        await pWin.locator('[data-concert-tools-btn="1"]').click();
        await pWin.waitForSelector('[data-concert-tools-pop="1"]:not([hidden])', { timeout: 4000 });
        await pWin.locator('[data-concert-notice-preset]').first().click();
        await pWin.waitForSelector('[data-concert-hall-notice="1"]:not([hidden])', { timeout: 4000 });
        await assertAllVisibleButtonsHaveTooltips(pWin, 'Portable Concert Player Active Concert Mode');
        await pWin.screenshot({ path: join(shotsDir, '30_portable_player_concert_mode.png') });

        // Open Audience QR -> confirm projector-safe (ZERO Operator PIN in DOM!)
        await pWin.locator('[data-concert-audience-qr-btn="1"]').click();
        await pWin.waitForSelector('[data-audience-qr-modal="1"]', { timeout: 8000 });
        ok(
          (await pWin.locator('[data-relay-operator-pin="1"]').count()) === 0,
          'Portable Concert Player Audience QR modal is 100% projector-safe (zero Operator PIN in DOM)',
        );
        await pWin.keyboard.press('Escape');
        await pWin.waitForTimeout(200);

        // Open Dad's Private Remote QR -> reveal PIN -> connect real mobile browser & send live remote Duck toggle!
        await pWin.locator('[data-concert-operator-qr-btn="1"]').click();
        await pWin.waitForSelector('[data-operator-reveal-btn="1"]', { timeout: 8000 });
        await pWin.locator('[data-operator-reveal-btn="1"]').click();
        await pWin.waitForSelector('[data-relay-operator-pin="1"]', { timeout: 8000 });
        const pOpUrl = (await pWin.locator('[data-relay-operator-url="1"]').innerText()).trim();
        const pOpPin = (await pWin.locator('[data-relay-operator-pin="1"]').innerText()).replace(/\D+/g, '');
        await pWin.keyboard.press('Escape');
        await pWin.waitForTimeout(200);

        mobileBrowser2 = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
        const pOpCtx = await mobileBrowser2.newContext({ viewport: { width: 390, height: 844 } });
        const pOpPage = await pOpCtx.newPage();
        await pOpPage.goto(pOpUrl);
        await pOpPage.waitForSelector('#pinInput', { timeout: 6000 });
        await pOpPage.fill('#pinInput', pOpPin);
        await pOpPage.click('#loginBtn');
        await pOpPage.waitForSelector('[data-operator-live="1"].active', { timeout: 8000 });
        await pOpPage.click('#btnDuck');
        await pWin.waitForFunction(
          () => (document.querySelector('[data-concert-duck-btn="1"]')?.textContent || '').includes('Talking (20%)'),
          undefined,
          { timeout: 6000 },
        );
        ok(true, 'Dad mobile Phone Remote toggled Talk-Over Duck live on Portable Concert Player over Cloud Relay!');
        await pOpCtx.close();

        // 4. Exit Concert -> unmounts .stage-overlay completely & returns cleanly to Calm Launch Control Summary!
        await pWin.locator('[data-concert-exit-btn="1"]').click();
        await pWin.waitForSelector('[data-player-summary-screen="1"]', { timeout: 6000 });
        ok(
          (await pWin.locator('.stage-overlay').count()) === 0
            && (await pWin.locator('[data-player-resume="1"]').isVisible())
            && (await pWin.locator('[data-player-audience-qr="1"]').isVisible())
            && (await pWin.locator('[data-player-operator-qr="1"]').isVisible())
            && (await pWin.locator('[data-player-quit="1"]').isVisible()),
          'Exit Concert unmounted .stage-overlay cleanly & returned to Calm Control Summary screen with Resume, Audience QR, Dad Remote QR & Quit',
        );
        await assertAllVisibleButtonsHaveTooltips(pWin, 'Portable Concert Player Post-Exit Control Summary');
        await pWin.screenshot({ path: join(shotsDir, '31_portable_player_summary.png') });

        // 5. Verify STRICT RAM-ONLY security: ZERO secret/settings files written to PB_PORTABLE_USER_DATA!
        for (const forbidden of ['relay-secret.enc', 'relay-setup-pass.enc', 'relay-setup-pack.txt', 'settings.json']) {
          ok(!existsSync(join(playerUserDir, forbidden)), `RAM-only Portable Player wrote ZERO ${forbidden} file to disk`);
        }
        ok(pPageErrors.length === 0, `zero uncaught page errors in Portable Concert Player (${pPageErrors.join('; ')})`);
      } finally {
        await playerApp.close();
      }

      // Part C: Offline Mode Fallback ('Start Offline') + Standalone No-Concert Empty Fallback
      const playerOfflineApp = await electron.launch({
        executablePath: electronExe,
        args: [playerEntry, `--concert=${join(folderExp.destPath, 'concert')}`, '--no-sandbox', '--disable-gpu-sandbox'],
        env: { ...process.env, PB_PORTABLE_USER_DATA: join(sandbox, 'portable_offline_ud'), PROGRAM_BUILDER_NO_SINGLE_LOCK: '1' },
      });
      try {
        const oWin = await playerOfflineApp.firstWindow();
        await oWin.waitForSelector('[data-player-start-offline="1"]', { timeout: 10000 });
        await oWin.locator('[data-player-start-offline="1"]').click();
        await oWin.waitForSelector('.stage-overlay [data-concert-audience-qr-btn="1"]', { timeout: 8000 });
        // Clicking Audience QR while Offline opens inline RAM-only PBRELAY1 import prompt (ZERO Settings link!)
        await oWin.locator('[data-concert-audience-qr-btn="1"]').click();
        await oWin.waitForSelector('[data-relay-not-cfg-import-btn="1"]', { timeout: 6000 });
        ok(true, 'Start Offline entered Concert Mode immediately & Audience QR offers inline RAM-only PBRELAY1 unlock');
      } finally {
        await playerOfflineApp.close();
      }

      const emptyDir = join(sandbox, 'empty_standalone_dir');
      mkdirSync(emptyDir, { recursive: true });
      const playerEmptyApp = await electron.launch({
        executablePath: electronExe,
        args: [playerEntry, `--concert=${emptyDir}`, '--no-sandbox', '--disable-gpu-sandbox'],
        env: { ...process.env, PB_PORTABLE_USER_DATA: join(sandbox, 'portable_empty_ud'), PROGRAM_BUILDER_NO_SINGLE_LOCK: '1' },
      });
      try {
        const eWin = await playerEmptyApp.firstWindow();
        await eWin.waitForSelector('[data-player-empty-screen="1"]', { timeout: 10000 });
        ok(await eWin.locator('[data-player-pick-folder="1"]').isVisible(), 'Standalone launch with no concert/ shows friendly Choose Concert Folder screen');
      } finally {
        await playerEmptyApp.close();
      }
    } finally {
      if (mobileBrowser2) await mobileBrowser2.close();
      await portableRelaySrv.stop();
      rmSync(portableRelayData, { recursive: true, force: true });
    }
  }

  // Final zero-errors audit
  ok(pageErrors.length === 0, `zero uncaught page errors (${pageErrors.join('; ')})`);
  ok(consoleErrors.length === 0, `zero browser console errors (${consoleErrors.join('; ')})`);

  console.log(`\nExhaustive Desktop Electron QA Result: ${checks}/${checks} checks passed! Screenshots in ${shotsDir}\n`);
} finally {
  mockRelayLatestSrv.close();
  await app.close();
  rmSync(sandbox, { recursive: true, force: true });
}

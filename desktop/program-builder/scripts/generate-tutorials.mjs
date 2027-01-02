// Automated 33-Video Studio Tutorial Generator for Program Builder Desktop.
// Drives the REAL built Program Builder Desktop app via Playwright + Electron at 1280x720 HD,
// synthesizes warm Ananya (ultra-subtle Indian English, calm 0.93x pace) studio voiceover via
// the app's own real Kokoro ONNX engine, adds glowing antique-gold spotlight highlights & large
// high-contrast captions, and masters:
//   - 6 Core Workflow Guides (Overall Structure & Intent, On-Screen vs Printout Cards,
//     Program Order / Join Segments / Makefile DAG, Attendance & WhatsApp,
//     Rehearsal & Concert Mode, Deliver / Export / Cloud Sync / Updates)
//   - 27 Dedicated Per-Segment-Type Micro-Guides (~28-36s each) covering EVERY Input -> Output type!
//
// Output dir (outside Git): /home/dastoor/.cache/superutils-test-artifacts/program-builder-tutorials/
// Run all 33:         xvfb-run -a --server-args='-screen 0 1440x900x24' node desktop/program-builder/scripts/generate-tutorials.mjs
// Run core 6 only:    ... --core
// Run segments 27:    ... --segments
// Run selective IDs:  ... --only 01_start_to_finish,seg_01_spoken_announcement
// Run selective nums: ... --lessons 1,2,7
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('playwright');

const desktopRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(desktopRoot, '../..');
const electronExe = join(desktopRoot, 'node_modules/electron/dist/electron');
const ffmpegBin = existsSync('/home/dastoor/.local/bin/ffmpeg') ? '/home/dastoor/.local/bin/ffmpeg' : 'ffmpeg';
const ffprobeBin = existsSync('/home/dastoor/.local/bin/ffprobe') ? '/home/dastoor/.local/bin/ffprobe' : 'ffprobe';

// Load authoritative SEGMENT_TYPE_CATALOG & DESKTOP_TUTORIAL_CATALOG directly from TypeScript source
const tmpCatBundle = join(tmpdir(), `pb-tut-cat-${process.pid}.mjs`);
await esbuild({
  stdin: {
    contents: `
      export { SEGMENT_GROUP_META, SEGMENT_TYPE_CATALOG, DESKTOP_TUTORIAL_CATALOG } from './src/lib/program-desktop.ts';
      export { supportsOnScreenDisplayCards, supportsPrintedBookletNote, isPlayableKind } from './src/lib/program.ts';
    `,
    resolveDir: repoRoot,
    loader: 'ts',
  },
  outfile: tmpCatBundle,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
});
const CAT = await import(pathToFileURL(tmpCatBundle).href);
rmSync(tmpCatBundle, { force: true });

// CLI filtering (--core, --segments, --only id1,id2, --lessons 1,2,7)
const args = process.argv.slice(2);
const flagCoreOnly = args.includes('--core');
const flagSegsOnly = args.includes('--segments');
const onlyIdx = args.indexOf('--only');
const onlyIds = onlyIdx >= 0 && args[onlyIdx + 1]
  ? new Set(args[onlyIdx + 1].split(',').map((s) => s.trim()).filter(Boolean))
  : null;
const lessonsIdx = args.indexOf('--lessons');
const onlyNums = lessonsIdx >= 0 && args[lessonsIdx + 1]
  ? new Set(args[lessonsIdx + 1].split(',').map((n) => parseInt(n.trim(), 10)).filter((n) => Number.isFinite(n)))
  : null;

function wantVideo(id, number, isCore) {
  if (onlyIds) return onlyIds.has(id);
  if (onlyNums) return onlyNums.has(number);
  if (flagCoreOnly && !isCore) return false;
  if (flagSegsOnly && isCore) return false;
  return true;
}

const outDir = process.env.PB_TUTORIALS_DIR || '/home/dastoor/.cache/superutils-test-artifacts/program-builder-tutorials';
const audioCacheDir = join(outDir, '.audio-cache');
const workRoot = mkdtempSync(join(tmpdir(), 'pb-tutorial-gen-'));
const sandbox = join(workRoot, 'sandbox');
const userData = join(sandbox, 'userData');
const projsDir = join(sandbox, 'MusicPrograms');
mkdirSync(outDir, { recursive: true });
mkdirSync(audioCacheDir, { recursive: true });
mkdirSync(join(userData, 'models'), { recursive: true });
mkdirSync(projsDir, { recursive: true });

const localKokoro = join(repoRoot, 'public/models/kokoro');
if (!existsSync(localKokoro)) {
  throw new Error(`Missing local Kokoro model directory at ${localKokoro}`);
}
symlinkSync(localKokoro, join(userData, 'models/kokoro'));

const distAssetsDir = join(desktopRoot, 'dist-renderer/assets');
const pmFile = readdirSync(distAssetsDir).find((f) => /^program-media-.*\.js$/.test(f));
if (!pmFile) {
  throw new Error('Could not find built program-media-*.js in dist-renderer/assets/. Run `npm run build` first.');
}
const pmModuleUrl = `su-local://app/assets/${pmFile}`;

function probeSec(filePath) {
  try {
    const out = execFileSync(ffprobeBin, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath], { encoding: 'utf8' }).trim();
    const v = Number(out);
    return Number.isFinite(v) && v > 0 ? v : 4;
  } catch {
    return 4;
  }
}

console.log('\nProgram Builder Desktop — 33-Video Studio Tutorial Generator (Ananya 0.93x · 1280x720 HD)\n');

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
    PROGRAM_BUILDER_FFMPEG: ffmpegBin,
    PROGRAM_BUILDER_FFPROBE: ffprobeBin,
  },
});

const win = await app.firstWindow();
await win.setViewportSize({ width: 1280, height: 720 });
await win.waitForSelector('.oak-header', { timeout: 15000 });

// =========================================================================
// Studio Animated Cursor, Golden Click Ripple & Tactile Click Audio Assets
// =========================================================================
const assetsDir = join(workRoot, 'studio_assets');
mkdirSync(assetsDir, { recursive: true });
const cursorPngPath = join(assetsDir, 'cursor.png');
const rippleMovPath = join(assetsDir, 'ripple.mov');
const clickWavPath = join(assetsDir, 'click.wav');

// 1. Synthesize warm, subtle 28ms tactile click sound (44.1 kHz stereo 16-bit PCM WAV)
{
  const sr = 44100;
  const durSec = 0.028;
  const n = Math.round(sr * durSec);
  const dataBytes = n * 4; // stereo 16-bit
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);  // PCM
  buf.writeUInt16LE(2, 22);  // stereo
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = t < 0.0018 ? (t / 0.0018) : Math.exp(-(t - 0.0018) / 0.0052);
    const wave = 0.56 * Math.sin(2 * Math.PI * 1120 * t)
      + 0.34 * Math.sin(2 * Math.PI * 2480 * t)
      + 0.10 * Math.sin(2 * Math.PI * 3950 * t);
    const s = Math.max(-1, Math.min(1, wave * env * 0.72));
    const v = Math.round(s * 32767);
    buf.writeInt16LE(v, 44 + i * 4);
    buf.writeInt16LE(v, 44 + i * 4 + 2);
  }
  writeFileSync(clickWavPath, buf);
}

// 2. Render crisp high-contrast 48x48 cursor.png (hotspot 6,4) & 12-frame 128x128 golden click ripple PNGs via Canvas
{
  const sprites = await win.evaluate(() => {
    // Cursor 48x48 (tip hotspot at 6, 4)
    const cc = document.createElement('canvas');
    cc.width = 48; cc.height = 48;
    const cctx = cc.getContext('2d');
    cctx.save();
    cctx.shadowColor = 'rgba(0,0,0,0.48)';
    cctx.shadowBlur = 4;
    cctx.shadowOffsetX = 2;
    cctx.shadowOffsetY = 3;
    cctx.beginPath();
    cctx.moveTo(6, 4);
    cctx.lineTo(6, 36);
    cctx.lineTo(14.5, 28.5);
    cctx.lineTo(20.5, 41);
    cctx.lineTo(26, 38.2);
    cctx.lineTo(20, 26);
    cctx.lineTo(31.5, 26);
    cctx.closePath();
    cctx.fillStyle = '#fffdf8';
    cctx.fill();
    cctx.shadowColor = 'transparent';
    cctx.lineWidth = 2.6;
    cctx.lineJoin = 'round';
    cctx.strokeStyle = '#1f1209';
    cctx.stroke();
    cctx.restore();
    const cursorB64 = cc.toDataURL('image/png').split(',')[1];

    // 12-frame expanding antique-gold click ripple (128x128, centered at 64, 64)
    const ripples = [];
    for (let i = 0; i < 12; i++) {
      const u = i / 11;
      const rc = document.createElement('canvas');
      rc.width = 128; rc.height = 128;
      const rctx = rc.getContext('2d');
      const alpha = Math.pow(1 - u, 1.25);
      // Warm soft burst
      const innerR = 8 + u * 28;
      rctx.beginPath();
      rctx.arc(64, 64, innerR, 0, Math.PI * 2);
      rctx.fillStyle = `rgba(255, 232, 163, ${(Math.pow(1 - u, 2) * 0.36).toFixed(3)})`;
      rctx.fill();
      // Expanding antique-gold ring
      const outerR = 12 + u * 44;
      rctx.beginPath();
      rctx.arc(64, 64, outerR, 0, Math.PI * 2);
      rctx.lineWidth = Math.max(1.5, 5.2 * (1 - 0.52 * u));
      rctx.strokeStyle = `rgba(244, 193, 82, ${(alpha * 0.96).toFixed(3)})`;
      rctx.stroke();
      // Secondary crisp halo
      if (u > 0.12) {
        const u2 = (u - 0.12) / 0.88;
        rctx.beginPath();
        rctx.arc(64, 64, 10 + u2 * 32, 0, Math.PI * 2);
        rctx.lineWidth = 2.2 * (1 - 0.5 * u2);
        rctx.strokeStyle = `rgba(255, 245, 210, ${(Math.pow(1 - u2, 1.4) * 0.78).toFixed(3)})`;
        rctx.stroke();
      }
      ripples.push(rc.toDataURL('image/png').split(',')[1]);
    }
    return { cursorB64, ripples };
  });

  writeFileSync(cursorPngPath, Buffer.from(sprites.cursorB64, 'base64'));
  const ripDir = join(assetsDir, 'ripples');
  mkdirSync(ripDir, { recursive: true });
  for (let i = 0; i < sprites.ripples.length; i++) {
    writeFileSync(join(ripDir, `r_${String(i).padStart(2, '0')}.png`), Buffer.from(sprites.ripples[i], 'base64'));
  }
  execFileSync(ffmpegBin, [
    '-y',
    '-framerate', '24',
    '-i', join(ripDir, 'r_%02d.png'),
    '-c:v', 'png',
    '-pix_fmt', 'rgba',
    rippleMovPath,
  ], { stdio: 'ignore' });
}

// Per-beat animation metadata keyed by output PNG path + smooth continuous cursor tracking across beats
const beatMetaByPng = new Map();
let lastCursorPos = { x: 220, y: 500 };

function computeTargetPointFromBox(box) {
  if (!box || box.width < 4 || box.height < 4) return null;
  // Aim directly at center for buttons/tabs/inputs; upper focal zone for giant cards/panels so text stays legible
  const tx = box.width <= 380
    ? Math.round(box.x + box.width * 0.5)
    : Math.round(box.x + Math.min(box.width * 0.42, 190));
  const ty = box.height <= 96
    ? Math.round(box.y + box.height * 0.5)
    : Math.round(box.y + Math.min(box.height * 0.28, 42));
  return {
    x: Math.max(48, Math.min(1232, tx)),
    y: Math.max(24, Math.min(706, ty)),
  };
}

/** Captures a clean pre-click frame + measures the exact click button point for live menu/popover open transitions! */
async function captureBeforeClick(outPng, { selector, index = 0, lessonLabel, stepLabel, caption, captionBottom = 12, scrollTopZero = false }) {
  await clearOverlay();
  await win.mouse.move(1, 1).catch(() => {});
  await win.evaluate((resetScroll) => {
    (document.activeElement)?.blur?.();
    const st = document.createElement('style');
    st.id = 'pb-tut-clean-style';
    st.textContent = '#pb-tooltip, .pb-tooltip, .toast-wrap, .toast { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; }';
    document.head.append(st);
    if (resetScroll) {
      const mainEl = document.querySelector('main.main-area');
      if (mainEl) mainEl.scrollTop = 0;
    }
  }, scrollTopZero);
  await win.waitForTimeout(60);

  const box = await win.evaluate(({ sel, idx }) => {
    const t = document.querySelectorAll(sel)[idx];
    if (!t) return null;
    const r = t.getBoundingClientRect();
    return r.width > 4 && r.height > 4 ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
  }, { sel: selector, idx: index }).catch(() => null);

  await win.evaluate(({ lessonLabel, stepLabel, caption, captionBottom }) => {
    const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const wrap = document.createElement('div');
    wrap.id = 'pb-tut-overlay';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:999998;pointer-events:none;font-family:"Noto Sans",sans-serif;';
    wrap.innerHTML = `
      <div style="position:fixed;top:12px;right:16px;padding:7px 15px;border-radius:999px;background:rgba(43,25,14,0.94);border:2px solid #d4a652;color:#fae0a2;font-size:15px;font-weight:800;letter-spacing:0.03em;box-shadow:0 6px 18px rgba(0,0,0,0.35);">
        ${esc(lessonLabel)} · ${esc(stepLabel)}
      </div>
      <div style="position:fixed;left:36px;right:36px;bottom:${captionBottom}px;padding:11px 22px;border-radius:14px;background:rgba(32,19,11,0.93);border:2px solid #d4a652;color:#fffaf0;font-size:19px;line-height:1.35;font-weight:600;text-align:center;box-shadow:0 10px 28px rgba(0,0,0,0.48);">
        ${esc(caption)}
      </div>
    `;
    document.body.append(wrap);
  }, { lessonLabel, stepLabel, caption, captionBottom });

  await win.waitForTimeout(60);
  await win.screenshot({ path: outPng });
  await clearOverlay();
  return { png: outPng, target: computeTargetPointFromBox(box) };
}

async function openTopMenu(menuId) {
  await win.locator(`[data-top-menu-btn="${menuId}"]`).click();
  await win.waitForSelector(`[data-top-menu-pop="${menuId}"]`, { timeout: 5000 });
}

async function clickTopMenuItem(menuId, itemId) {
  await openTopMenu(menuId);
  await win.locator(`[data-top-menu-pop="${menuId}"] [data-menu-item="${itemId}"]`).click();
  await win.waitForTimeout(240);
}

async function addSegmentFromMenu(groupId, typeId) {
  await win.locator('[data-insert-trigger]').last().click();
  await win.waitForSelector(`[data-insert-group-btn="${groupId}"]`, { timeout: 5000 });
  await win.locator(`[data-insert-group-btn="${groupId}"]`).click();
  await win.waitForSelector(`[data-insert-group-pop="${groupId}"]`, { timeout: 5000 });
  await win.locator(`[data-insert-group-pop="${groupId}"] [data-add-seg-type="${typeId}"]`).click();
  await win.waitForTimeout(260);
}

// Synthesize real Ananya Kokoro studio voiceover MP3 (cached by text hash for instant reruns!)
async function synthAnanyaMp3(text) {
  const hash = createHash('sha256').update(`in_ananya:0.93:0.16:${text}`).digest('hex').slice(0, 16);
  const cachedMp3 = join(audioCacheDir, `${hash}.mp3`);
  if (existsSync(cachedMp3) && statSync(cachedMp3).size > 2000) {
    return { path: cachedMp3, durationSec: probeSec(cachedMp3) };
  }
  const bytesArr = await win.evaluate(async ({ modUrl, spoken }) => {
    const pm = await import(modUrl);
    const res = await pm.synthesizeNarrationMp3(spoken, {
      voiceId: 'in_ananya',
      speed: 0.93,
      accentWarmth: 0.16,
      baseUrl: 'su-local://app/',
    });
    return Array.from(new Uint8Array(await res.blob.arrayBuffer()));
  }, { modUrl: pmModuleUrl, spoken: text });
  writeFileSync(cachedMp3, Buffer.from(bytesArr));
  return { path: cachedMp3, durationSec: probeSec(cachedMp3) };
}

async function clearOverlay() {
  await win.evaluate(() => {
    document.getElementById('pb-tut-overlay')?.remove();
    document.getElementById('pb-tut-card')?.remove();
    document.getElementById('pb-tut-clean-style')?.remove();
  });
}

async function captureTitleCard(outPng, { kicker, title, subtitle, footer }) {
  if (!/Complete/i.test(String(kicker || ''))) {
    lastCursorPos = { x: 220, y: 500 };
  }
  await clearOverlay();
  await win.evaluate(({ kicker, title, subtitle, footer }) => {
    const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const d = document.createElement('div');
    d.id = 'pb-tut-card';
    d.style.cssText = 'position:fixed;inset:0;z-index:999999;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:56px;gap:16px;background:radial-gradient(circle at 50% 35%,#4d2f1c 0%,#26170e 70%,#150c07 100%);border:14px solid #3c2516;outline:3px solid #d4a652;outline-offset:-24px;color:#fff8ec;font-family:"Literata",Georgia,serif;';
    d.innerHTML = `
      <div style="font-family:'Noto Sans',sans-serif;font-size:19px;font-weight:800;letter-spacing:0.15em;text-transform:uppercase;color:#f3c778">${esc(kicker)}</div>
      <h1 style="margin:0;font-size:44px;line-height:1.18;max-width:1020px;color:#fffaf0;text-shadow:0 4px 18px rgba(0,0,0,0.4)">${esc(title)}</h1>
      <p style="margin:0;font-family:'Noto Sans',sans-serif;font-size:23px;line-height:1.45;max-width:920px;color:#e9d8be;font-weight:500">${esc(subtitle)}</p>
      ${footer ? `<div style="margin-top:16px;padding:10px 22px;border-radius:999px;background:rgba(243,199,120,0.16);border:1.5px solid #d4a652;font-family:'Noto Sans',sans-serif;font-size:18px;font-weight:700;color:#f8dfa4">${esc(footer)}</div>` : ''}
    `;
    document.body.append(d);
  }, { kicker, title, subtitle, footer });
  await win.waitForTimeout(70);
  await win.screenshot({ path: outPng });
  await clearOverlay();
}

async function captureLiveBeat(outPng, { lessonLabel, stepLabel, caption, spotlightSelector, spotlightIndex = 0, scrollIntoView = true, scrollTopZero = false, captionBottom = 12, beforeClick = null }) {
  await clearOverlay();
  // Move cursor to neutral top-left corner, blur inputs, and hide any stray tooltips or transient toasts!
  await win.mouse.move(1, 1).catch(() => {});
  await win.evaluate((resetScroll) => {
    (document.activeElement)?.blur?.();
    const st = document.createElement('style');
    st.id = 'pb-tut-clean-style';
    st.textContent = '#pb-tooltip, .pb-tooltip, .toast-wrap, .toast { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; }';
    document.head.append(st);
    if (resetScroll) {
      const mainEl = document.querySelector('main.main-area');
      if (mainEl) mainEl.scrollTop = 0;
    }
  }, scrollTopZero);
  await win.waitForTimeout(80);

  let box = null;
  let clampInsideMain = false;
  let safeTop = 4;
  const safeBottom = 616; // leaves crisp room for bottom caption bar at 720px height

  if (spotlightSelector) {
    try {
      // Smart scroll into the visible band strictly BELOW sticky header/toolbar and ABOVE bottom caption!
      const info = await win.evaluate(({ sel, idx, allowScroll, captionTop }) => {
        const nodes = document.querySelectorAll(sel);
        const target = nodes[idx];
        if (!target) return null;
        const mainEl = document.querySelector('main.main-area');
        const inMain = Boolean(mainEl && mainEl.contains(target));
        const barEl = document.getElementById('pb-tab-toolbar');
        const hdrEl = document.querySelector('.oak-header');
        const barRect = barEl && barEl.getBoundingClientRect().height > 0 ? barEl.getBoundingClientRect() : null;
        const hdrRect = hdrEl ? hdrEl.getBoundingClientRect() : null;
        const stickyBottom = Math.max(barRect ? barRect.bottom : 0, hdrRect ? hdrRect.bottom : 0);

        if (inMain && mainEl && allowScroll) {
          const r0 = target.getBoundingClientRect();
          const visTop = stickyBottom + 12;
          const visBot = captionTop - 12;
          if (r0.top < visTop) {
            mainEl.scrollTop = Math.max(0, mainEl.scrollTop - (visTop - r0.top));
          } else if (r0.bottom > visBot) {
            const delta = r0.bottom - visBot;
            const maxDown = Math.max(0, r0.top - visTop);
            mainEl.scrollTop += Math.min(delta, maxDown);
          }
        }
        const r = target.getBoundingClientRect();
        return {
          x: r.left,
          y: r.top,
          width: r.width,
          height: r.height,
          inMain,
          stickyBottom,
        };
      }, { sel: spotlightSelector, idx: spotlightIndex, allowScroll: scrollIntoView, captionTop: safeBottom });

      if (info && info.width > 4 && info.height > 4) {
        box = { x: info.x, y: info.y, width: info.width, height: info.height };
        clampInsideMain = info.inMain;
        safeTop = info.inMain ? Math.max(4, info.stickyBottom + 2) : 4;
      }
    } catch {
      box = null;
    }
  }

  await win.evaluate(({ lessonLabel, stepLabel, caption, box, clampInsideMain, safeTop, safeBottom, captionBottom }) => {
    const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const wrap = document.createElement('div');
    wrap.id = 'pb-tut-overlay';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:999998;pointer-events:none;font-family:"Noto Sans",sans-serif;';

    let spotHtml = '';
    if (box && box.width > 4 && box.height > 4) {
      const pad = 7;
      const left = Math.max(4, box.x - pad);
      const rawTop = Math.max(4, box.y - pad);
      const rawBot = Math.min(window.innerHeight - 4, box.y + box.height + pad);
      const top = clampInsideMain ? Math.max(safeTop, rawTop) : rawTop;
      const bot = clampInsideMain ? Math.min(safeBottom, rawBot) : rawBot;
      const w = Math.min(window.innerWidth - left - 4, box.width + pad * 2);
      const h = Math.max(0, bot - top);
      if (h > 14 && w > 14) {
        spotHtml = `<div style="position:fixed;left:${left}px;top:${top}px;width:${w}px;height:${h}px;border:4px solid #f4c152;border-radius:12px;box-shadow:0 0 0 6px rgba(244,193,82,0.30),0 0 28px rgba(244,193,82,0.55);background:rgba(255,232,163,0.06);"></div>`;
      }
    }

    const badgeHtml = `
      <div style="position:fixed;top:12px;right:16px;padding:7px 15px;border-radius:999px;background:rgba(43,25,14,0.94);border:2px solid #d4a652;color:#fae0a2;font-size:15px;font-weight:800;letter-spacing:0.03em;box-shadow:0 6px 18px rgba(0,0,0,0.35);">
        ${esc(lessonLabel)} · ${esc(stepLabel)}
      </div>
    `;

    const captionHtml = `
      <div style="position:fixed;left:36px;right:36px;bottom:${captionBottom}px;padding:11px 22px;border-radius:14px;background:rgba(32,19,11,0.93);border:2px solid #d4a652;color:#fffaf0;font-size:19px;line-height:1.35;font-weight:600;text-align:center;box-shadow:0 10px 28px rgba(0,0,0,0.48);">
        ${esc(caption)}
      </div>
    `;

    wrap.innerHTML = spotHtml + badgeHtml + captionHtml;
    document.body.append(wrap);
  }, { lessonLabel, stepLabel, caption, box, clampInsideMain, safeTop, safeBottom, captionBottom });

  await win.waitForTimeout(70);
  await win.screenshot({ path: outPng });
  await clearOverlay();

  // Record deterministic animated cursor glide + golden click ripple target for FFmpeg compositor
  const targetPt = beforeClick?.target || computeTargetPointFromBox(box);
  if (targetPt) {
    let sx = lastCursorPos.x;
    let sy = lastCursorPos.y;
    // If previous position is almost identical to target, nudge start point gently so cursor always shows a clear approach
    if (Math.hypot(targetPt.x - sx, targetPt.y - sy) < 60) {
      sx = targetPt.x > 640 ? Math.max(80, targetPt.x - 190) : Math.min(1180, targetPt.x + 190);
      sy = targetPt.y > 360 ? Math.max(70, targetPt.y - 120) : Math.min(580, targetPt.y + 120);
    }
    beatMetaByPng.set(outPng, {
      beforePng: beforeClick?.png || null,
      cursor: { sx: Math.round(sx), sy: Math.round(sy), tx: targetPt.x, ty: targetPt.y, clickAtSec: 1.38 },
    });
    lastCursorPos = { x: targetPt.x, y: targetPt.y };
  }
}

async function buildLessonMp4(lessonId, lessonNum, title, isCore, beats) {
  const finalMp4 = join(outDir, `${lessonId}.mp4`);
  if (!wantVideo(lessonId, lessonNum, isCore)) {
    const existingDur = existsSync(finalMp4) ? Math.round(probeSec(finalMp4)) : 0;
    const existingBytes = existsSync(finalMp4) ? statSync(finalMp4).size : 0;
    console.log(`  ↷ Skipped #${lessonNum} (${lessonId})`);
    return { id: lessonId, number: lessonNum, title, fileName: `${lessonId}.mp4`, durationSec: existingDur, sizeBytes: existingBytes };
  }
  const lessonWork = join(workRoot, lessonId);
  mkdirSync(lessonWork, { recursive: true });
  const segFiles = [];

  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const audio = await synthAnanyaMp3(b.narration);
    const padTail = i === 0 || i === beats.length - 1 ? 0.55 : 0.65;
    const totalDur = Math.max(3.0, Number((audio.durationSec + padTail).toFixed(2)));
    const segMp4 = join(lessonWork, `seg_${String(i).padStart(2, '0')}.mp4`);
    const meta = beatMetaByPng.get(b.png);
    const fadeOutStart = Math.max(0.25, totalDur - 0.25).toFixed(2);

    if (meta?.cursor) {
      const { sx, sy, tx, ty, clickAtSec } = meta.cursor;
      const x0 = sx - 6;
      const y0 = sy - 4;
      const x1 = tx - 6;
      const y1 = ty - 4;
      const rx = tx - 64;
      const ry = ty - 64;
      const clickMs = Math.round(clickAtSec * 1000);
      const ripStart = clickAtSec.toFixed(2);
      const ripEnd = (clickAtSec + 0.50).toFixed(2);
      const pressEnd = (clickAtSec + 0.11).toFixed(2);
      const swapAt = (clickAtSec + 0.06).toFixed(2);
      // Cubic smoothstep ease-in-out (0.35s -> 1.25s = 0.90s calm glide) + gentle natural arc + 2px click press dip
      const pExpr = 'clip((t-0.35)/0.90,0,1)';
      const eExpr = `(${pExpr}*${pExpr}*(3-2*${pExpr}))`;
      const xExpr = `${x0}+(${x1 - x0})*${eExpr}`;
      const yExpr = `${y0}+(${y1 - y0})*${eExpr}-26*sin(PI*${pExpr})+2*between(t,${ripStart},${pressEnd})`;

      if (meta.beforePng && existsSync(meta.beforePng)) {
        execFileSync(ffmpegBin, [
          '-y',
          '-loop', '1', '-framerate', '24', '-t', String(totalDur), '-i', meta.beforePng,
          '-loop', '1', '-framerate', '24', '-t', String(totalDur), '-i', b.png,
          '-loop', '1', '-framerate', '24', '-t', String(totalDur), '-i', cursorPngPath,
          '-itsoffset', ripStart, '-i', rippleMovPath,
          '-i', audio.path,
          '-i', clickWavPath,
          '-filter_complex',
          `[0:v]scale=1280:720,format=yuva420p[pre];`
          + `[1:v]scale=1280:720,format=yuva420p,fade=t=in:st=${swapAt}:d=0.14:alpha=1[post];`
          + `[pre][post]overlay=0:0:shortest=1[base];`
          + `[base][3:v]overlay=x=${rx}:y=${ry}:eof_action=pass:enable='between(t,${ripStart},${ripEnd})'[r1];`
          + `[r1][2:v]overlay=x='${xExpr}':y='${yExpr}':shortest=1,format=yuv420p,fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOutStart}:d=0.25[v];`
          + `[4:a]adelay=200|200,apad=whole_dur=${totalDur},aresample=44100,aformat=channel_layouts=stereo[voice];`
          + `[5:a]volume=0.26,adelay=${clickMs}|${clickMs},aresample=44100,aformat=channel_layouts=stereo[clk];`
          + `[voice][clk]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
          '-map', '[v]', '-map', '[a]',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-r', '24', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
          '-t', String(totalDur),
          segMp4,
        ], { stdio: 'ignore' });
      } else {
        execFileSync(ffmpegBin, [
          '-y',
          '-loop', '1', '-framerate', '24', '-t', String(totalDur), '-i', b.png,
          '-loop', '1', '-framerate', '24', '-t', String(totalDur), '-i', cursorPngPath,
          '-itsoffset', ripStart, '-i', rippleMovPath,
          '-i', audio.path,
          '-i', clickWavPath,
          '-filter_complex',
          `[0:v]scale=1280:720,format=yuv420p[base];`
          + `[base][2:v]overlay=x=${rx}:y=${ry}:eof_action=pass:enable='between(t,${ripStart},${ripEnd})'[r1];`
          + `[r1][1:v]overlay=x='${xExpr}':y='${yExpr}':shortest=1,format=yuv420p,fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOutStart}:d=0.25[v];`
          + `[3:a]adelay=200|200,apad=whole_dur=${totalDur},aresample=44100,aformat=channel_layouts=stereo[voice];`
          + `[4:a]volume=0.26,adelay=${clickMs}|${clickMs},aresample=44100,aformat=channel_layouts=stereo[clk];`
          + `[voice][clk]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
          '-map', '[v]', '-map', '[a]',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-r', '24', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
          '-t', String(totalDur),
          segMp4,
        ], { stdio: 'ignore' });
      }
    } else {
      execFileSync(ffmpegBin, [
        '-y',
        '-loop', '1', '-framerate', '24', '-t', String(totalDur), '-i', b.png,
        '-i', audio.path,
        '-filter_complex',
        `[0:v]scale=1280:720,format=yuv420p,fade=t=in:st=0:d=0.25,fade=t=out:st=${fadeOutStart}:d=0.25[v];`
        + `[1:a]adelay=200|200,apad=whole_dur=${totalDur},aresample=44100,aformat=channel_layouts=stereo[a]`,
        '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'veryfast', '-crf', '24', '-r', '24', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
        '-shortest',
        segMp4,
      ], { stdio: 'ignore' });
    }
    segFiles.push(segMp4);
  }

  const concatList = join(lessonWork, 'concat.txt');
  writeFileSync(concatList, segFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n') + '\n', 'utf8');

  execFileSync(ffmpegBin, [
    '-y',
    '-f', 'concat', '-safe', '0', '-i', concatList,
    '-c:v', 'copy',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
    '-movflags', '+faststart',
    finalMp4,
  ], { stdio: 'ignore' });

  rmSync(lessonWork, { recursive: true, force: true });
  const dur = probeSec(finalMp4);
  const mb = (statSync(finalMp4).size / 1048576).toFixed(2);
  console.log(`  ✓ #${String(lessonNum).padStart(2, '0')}: ${lessonId}.mp4 (${Math.round(dur)}s · ${mb} MB) — ${title}`);
  return { id: lessonId, number: lessonNum, title, fileName: `${lessonId}.mp4`, durationSec: Math.round(dur), sizeBytes: statSync(finalMp4).size };
}

// Tailored plain-English step instructions & card tips for every one of the 27 single-clip Input -> Output segment types
const SEGMENT_GUIDE_SPECS = {
  'mp3:tts': {
    how: 'Type or paste your spoken introduction, pick a warm studio voice like Ananya, and adjust accent warmth or pace with the slider. Add exact absolute-second breath pauses using the 0.2s to 3s buttons or the Custom seconds box — click any pause chip anytime to adjust or remove it — then click Play to preview before clicking Build Segment.',
    demoSetup: async () => {
      await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Welcome Introduction');
      await win.locator('article.panel-card.active .rte-area').first().fill('Good evening dear friends, and welcome to our Beethoven music program.');
      await win.locator('article.panel-card.active [data-pause-preset="0.5"]').click();
      await win.waitForTimeout(200);
    },
    focusSel: 'article.panel-card.active .rte-bar',
  },
  'mp3:docx-tts': {
    how: 'Click Load Word Document or Text File to import a speech you already wrote in Microsoft Word. It fills the script box cleanly so you can drop exact absolute-second breath pauses (0.2s to 3s or custom), click any pause chip to tweak it, preview aloud, and build your spoken MP3.',
    focusSel: 'article.panel-card.active button:has-text("Load Word")',
  },
  'mp3:tts-music': {
    how: 'First pick a gentle instrumental MP3 as your soft music bed and set its volume slider, then type your script with exact absolute-second breath pauses below. When you click Build Segment, the app fades the music in, lowers it gently beneath your narration, and fades out smoothly.',
    focusSel: 'article.panel-card.active button:has-text("Choose Background Music")',
  },
  'mp3:record': {
    how: 'Click Start Recording to speak in your own voice. You can pause to turn a page, play your take back, and click Build Segment — background hum is gently cleaned and volume balanced for the hall.',
    focusSel: 'article.panel-card.active button:has-text("Start Recording")',
  },
  'mp3:record-music': {
    how: 'Choose a soft instrumental music file first, then record your own spoken introduction with your microphone. Click Build Segment to blend your warm voice smoothly over the gentle music bed.',
    focusSel: 'article.panel-card.active button:has-text("Start Recording")',
  },
  'mp3:youtube': {
    how: 'Paste a YouTube video link that does NOT have chapters. The embedded video player opens automatically and defaults cleanly to the whole video — or pause and mark one Start and End time right here. Click Build Segment to create one crisp MP3 file, then click Review to play your exact built clip length in a floating preview player. Need another clip from the same video? Simply add another segment!',
    demoSetup: async () => {
      await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH02');
      await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
      await win.waitForSelector('article.panel-card.active [data-yt-single-clip="1"]', { timeout: 5000 }).catch(() => {});
      await win.waitForTimeout(220);
    },
    focusSel: 'article.panel-card.active [data-yt-single-clip="1"]',
  },
  'mp3:youtube-chapters': {
    how: 'Paste a YouTube video link that HAS built-in chapters. Every chapter appears right here in one clean checkbox list with zero distracting preview clutter. Tick one chapter to make this segment that chapter, or tick several chapters and click once to turn them into separate numbered MP3 segments in a single step!',
    demoSetup: async () => {
      await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
      await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
      await win.waitForSelector('article.panel-card.active [data-yt-chapters-picker="1"]', { timeout: 5000 }).catch(() => {});
      await win.waitForTimeout(220);
    },
    focusSel: 'article.panel-card.active [data-yt-chapters-picker="1"]',
  },
  'mp3:upload': {
    how: 'Pick one MP3, WAV, or M4A audio file from your computer. It uses the whole file automatically, or you can pause the player and mark one optional Start and End trim — then audition your trim with the built-in mini audio player and click Build Segment for one clean numbered MP3!',
    focusSel: 'article.panel-card.active [data-local-clip-workspace]',
  },
  'mp3:video-extract': {
    how: 'Pick one MP4, MOV, or MKV video from your computer whose music you want as pure audio. It uses the whole video by default, or optionally mark one Start and End trim in the built-in player and click Build Segment to extract one crystal-clear numbered MP3!',
    focusSel: 'article.panel-card.active [data-local-clip-workspace]',
  },
  'mp4:youtube': {
    how: 'Paste a YouTube video link that does NOT have chapters. The embedded player opens automatically and defaults cleanly to the whole video — or mark one Start and End range right here. Click Build Segment to save one crisp HD MP4, then click Review to play your exact built clip length in a floating preview window!',
    demoSetup: async () => {
      await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH02');
      await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
      await win.waitForSelector('article.panel-card.active [data-yt-single-clip="1"]', { timeout: 5000 }).catch(() => {});
      await win.waitForTimeout(220);
    },
    focusSel: 'article.panel-card.active [data-yt-single-clip="1"]',
  },
  'mp4:youtube-chapters': {
    how: 'Paste a YouTube video link that HAS built-in chapters. Every chapter lists cleanly with checkboxes and zero extra preview boxes. Tick one chapter to lock this segment to that chapter, or tick multiple chapters and click once to create separate numbered MP4 video segments in one clean step!',
    demoSetup: async () => {
      await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
      await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
      await win.waitForSelector('article.panel-card.active [data-yt-chapters-picker="1"]', { timeout: 5000 }).catch(() => {});
      await win.waitForTimeout(220);
    },
    focusSel: 'article.panel-card.active [data-yt-chapters-picker="1"]',
  },
  'mp4:upload': {
    how: 'Choose one MP4, MOV, or MKV video stored on your computer. It uses the whole video automatically, or pause the built-in player to mark one optional Start and End trim, check it with Review, and click Build Segment for one clean numbered MP4!',
    focusSel: 'article.panel-card.active [data-local-clip-workspace]',
  },
  'mp4:photos': {
    how: 'Add two or more photos from your computer or Wikipedia, arrange them in order with captions, and optionally choose background music. Clicking Build Segment creates a smooth 1080p crossfading Photo Tribute video.',
    focusSel: 'article.panel-card.active button:has-text("Add Photos")',
  },
  'mp4:title-card': {
    how: 'Type your opening or closing headline, pick a classy concert hall theme, choose how many seconds it stays on screen, and pick the built-in gentle concert chime or silence. Click Build Segment to render a crisp 1080p curtain video.',
    focusSel: 'article.panel-card.active [data-curtain-headline]',
  },
  'mp4:countdown': {
    how: 'Tap a quick duration like 5, 10, or 15 minutes, add optional soft intermission music, and keep the gentle ending chime checked. Click Build Segment to create a real ticking 1080p countdown video for your tea break.',
    focusSel: 'article.panel-card.active [data-countdown-headline]',
  },
  'mp4:webcam': {
    how: 'Click Start Camera to record a warm personal welcome or introduction video right from your laptop webcam. Preview your recording, then click Build Segment to save a crisp balanced MP4 video.',
    focusSel: 'article.panel-card.active button:has-text("Start Camera")',
  },
  'mp4:video-swap-audio': {
    how: 'Choose a visual concert or scenery video from your computer, then pick a superior clean MP3 or WAV recording as its new soundtrack. Click Build Segment to replace the original audio cleanly.',
    focusSel: 'article.panel-card.active button:has-text("Choose Video")',
  },
  'mp4:audio-scenery': {
    how: 'Pick one MP3 or WAV recording from your PC — use the whole file or optionally mark one Start and End trim with the inline mini player — then choose a peaceful 1080p concert backdrop like Candlelit Concert Hall or Moonlit Lake and click Build Segment!',
    focusSel: 'article.panel-card.active [data-local-clip-workspace]',
  },
  'mp4:audio-visualizer': {
    how: 'Pick one PC audio file, optionally mark a single Start and End trim, then choose Golden Sound Wave, Concert Frequency Bars, or Soft Halo Spectrum. Click Build Segment to render one full 1080p video reacting live to every note!',
    focusSel: 'article.panel-card.active [data-local-clip-workspace]',
  },
  'mp4:audio-lyrics': {
    how: 'Pick one song audio file, optionally mark a single Start and End trim above, then paste lyrics, translations, or listening notes below. Click Build Segment to create one crisp 1080p reading guide video your audience can follow effortlessly.',
    focusSel: 'article.panel-card.active [data-local-clip-workspace]',
  },
  'mp4:audio-portrait': {
    how: 'Choose one audio track, optionally mark a single Start and End trim, and pick a composer portrait or album cover from your computer or Wikipedia. Click Build Segment to create one framed 1080p portrait video.',
    focusSel: 'article.panel-card.active [data-local-clip-workspace]',
  },
  'mp4:tts-portrait': {
    how: 'Pick a composer portrait or photo, choose a classy theme, and type your spoken biography with exact absolute-second breath pauses (0.2s to 3s or custom) in the script box below. Click Build Segment to combine warm Ananya narration with a framed 1080p story card video.',
    focusSel: 'article.panel-card.active .rte-bar',
  },
  'mp4:yt-visual': {
    how: 'Paste a YouTube music link WITHOUT chapters whose original video is shaky or dark. Use the whole track or mark one Start and End range, choose Calm Concert Scenery, Live Visualizer, or Composer Portrait, and click Build Segment to pair clean audio with serene 1080p visuals!',
    demoSetup: async () => {
      await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH02');
      await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
      await win.waitForSelector('article.panel-card.active [data-yt-single-clip="1"]', { timeout: 5000 }).catch(() => {});
      await win.waitForTimeout(220);
    },
    focusSel: 'article.panel-card.active [data-yt-single-clip="1"]',
  },
  'mp4:yt-visual-chapters': {
    how: 'Paste a YouTube music link WITH built-in chapters. Tick one or more chapters in the clean checkbox list to create separate Audio plus Concert Visuals segments in a single step, then pick Calm Scenery, Visualizer, or Portrait for each movement and click Build Segment!',
    demoSetup: async () => {
      await win.locator('article.panel-card.active [data-yt-primary-url]').fill('https://www.youtube.com/watch?v=PB_E2E_CH01');
      await win.locator('article.panel-card.active [data-yt-check-link="1"]').click();
      await win.waitForSelector('article.panel-card.active [data-yt-chapters-picker="1"]', { timeout: 5000 }).catch(() => {});
      await win.waitForTimeout(220);
    },
    focusSel: 'article.panel-card.active [data-yt-chapters-picker="1"]',
  },
  pause: {
    how: 'Choose 3, 5, 10, or 15 seconds — or type any exact number of seconds — then click Build Segment to create a clean silent MP3 file that gives natural breathing room between pieces on both Concert Mode and USB sticks.',
    focusSel: 'article.panel-card.active button:has-text("5 sec")',
  },
  stop: {
    how: 'Give this pause a friendly reminder title like Pause and Introduce Chopin. Whenever Concert Mode reaches it, the Big Pause button lights up automatically until you click Continue — and zero MP3 file is created on your USB stick.',
    focusSel: 'article.panel-card.active input[placeholder*="Pause label"]',
  },
  slide: {
    how: 'Type a warm headline and message for your tea break or live talk. Concert Mode displays this big screen slide while you speak live to the room — and creates zero MP3 or MP4 file on USB.',
    focusSel: 'article.panel-card.active input[placeholder*="Intermission"]',
  },
};

const manifest = [];

try {
  // =========================================================================
  // CORE GUIDE 1: Overall Program Structure & Intent of Program Builder
  // =========================================================================
  {
    const lDir = join(workRoot, 'core_01'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Core Guide 1 of 6 · Program Builder Overview',
      title: 'Overall Program Structure & Intent of Program Builder',
      subtitle: 'Compact File/Show/View/Help menu bar, clean + Insert Segment Here bar, clear INPUT → OUTPUT cards, yellow help tips, and strict Makefile DAG builds.',
      footer: 'Narrated by Ananya · 1280×720 HD',
    });
    beats.push({ png: p0, narration: 'Welcome to Program Builder! In this opening guide, let us look at the overall structure and purpose of the app so everything feels calm, spacious, and crystal clear.' });

    // Beat 1: Fresh Welcome Screen (scroll slightly so "+ Create My First Program" sits cleanly above caption!)
    const p1 = join(lDir, '01.png');
    await win.waitForSelector('[data-welcome-screen="1"]', { timeout: 10000 });
    await captureLiveBeat(p1, {
      lessonLabel: 'Core Guide 1', stepLabel: 'Step 1 of 6: Welcome Screen',
      caption: 'Every concert lives neatly in its own self-contained folder on your PC. Type your Title, Date, and Venue to begin!',
      spotlightSelector: '[data-welcome-screen="1"] section:nth-of-type(1)',
      spotlightIndex: 1,
      scrollIntoView: true,
    });
    beats.push({ png: p1, narration: 'When you first open Program Builder, you see this warm Welcome Screen. Simply type your concert name, date, and venue, then click Create My First Program. Every concert lives inside one self-contained folder on your computer.' });

    // Create real concert
    await win.locator('input[aria-label="First program title"]').fill('Evening with Beethoven');
    await win.locator('input[aria-label="First program venue"]').fill('Community Music Hall');
    await win.locator('button:has-text("+ Create My First Program")').click();
    await win.waitForSelector('[data-empty-program-slate="1"]', { timeout: 10000 });
    await win.waitForTimeout(260);
    await clickTopMenuItem('view', 'simple-mode');
    await win.waitForTimeout(220);

    // Beat 2: Clean Blank Slate + Thin "+ Insert Segment Here" + Maximum Workspace Height!
    const p1b = join(lDir, '01b.png');
    await captureLiveBeat(p1b, {
      lessonLabel: 'Core Guide 1', stepLabel: 'Step 2 of 6: Clean Blank Slate',
      caption: 'Every new concert starts as a spacious blank slate — click + Insert Segment Here anywhere to add any segment type or reuse from a past show!',
      spotlightSelector: '[data-empty-program-slate="1"] [data-insert-trigger]',
      scrollIntoView: false,
      scrollTopZero: true,
    });
    beats.push({ png: p1b, narration: 'Each new concert opens as a spacious blank slate with a slim File, Show, View, and Help menu bar at the very top so you get maximum room to work. Simply click Insert Segment Here right on the canvas whenever you want to add a piece.' });

    // Beat 3: Opened "+ Insert Segment Here" Bar (Live click-to-open transition!)
    const preCore1Insert = await captureBeforeClick(join(lDir, '02_pre.png'), {
      selector: '[data-insert-trigger]',
      lessonLabel: 'Core Guide 1',
      stepLabel: 'Step 3 of 6: + Insert Segment Here',
      caption: 'Clicking + Insert Segment Here opens 4 calm menus (+ Audio, + Video, + Audio → Visual, + Pause / Stage) plus Reuse from Past Show!',
      scrollTopZero: true,
    });
    await win.locator('[data-insert-trigger]').first().click();
    await win.waitForSelector('[data-insert-slot-open="1"]', { timeout: 5000 });
    await win.waitForTimeout(160);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Core Guide 1', stepLabel: 'Step 3 of 6: + Insert Segment Here',
      caption: 'Clicking + Insert Segment Here opens 4 calm menus (+ Audio, + Video, + Audio → Visual, + Pause / Stage) plus Reuse from Past Show!',
      spotlightSelector: '[data-insert-slot-open="1"]',
      scrollIntoView: false,
      scrollTopZero: true,
      beforeClick: preCore1Insert,
    });
    beats.push({ png: p2, narration: 'Clicking Insert Segment Here right at the spot you want opens four calm menus—Audio, Video, Audio to Visual, and Pause or Stage—plus Reuse from Past Show. Each segment creates one clean clip, so nothing ever feels crowded.' });

    // Pick Spoken Announcement from the open bar!
    await win.locator('[data-insert-group-btn="audio"]').click();
    await win.waitForSelector('[data-insert-group-pop="audio"]', { timeout: 5000 });
    await win.locator('[data-insert-group-pop="audio"] [data-add-seg-type="mp3:tts"]').click();
    await win.waitForTimeout(260);
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Welcome Introduction');
    await win.locator('article.panel-card.active input[placeholder*="Composer"]').fill('Host');
    await win.locator('article.panel-card.active .rte-area').first().fill('Good evening dear friends, and welcome to our Beethoven music program.');
    await win.waitForTimeout(450);

    // Beat 4: Sleek 1-Line INPUT -> OUTPUT Card Banner & Contextual ▶ Watch Guide Button!
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Core Guide 1', stepLabel: 'Step 4 of 6: INPUT → OUTPUT Banner',
      caption: 'Every segment shows a clean 1-line INPUT → OUTPUT banner with only what belongs to that type — plus a dedicated ▶ Watch Guide button!',
      spotlightSelector: 'article.panel-card.active [data-seg-io-banner]',
      scrollIntoView: true,
      scrollTopZero: true,
    });
    beats.push({ png: p3, narration: 'Whenever you open a segment, a clean one-line banner right at the top shows its exact input and output file—with zero distracting options from other types, plus a Watch Guide button made specifically for that segment.' });

    // Add Quiet Pause & YouTube Video so rail looks rich
    await addSegmentFromMenu('pause-stage', 'pause');
    await addSegmentFromMenu('video', 'mp4:youtube');
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Moonlight Sonata');
    await win.locator('article.panel-card.active input[placeholder*="Composer"]').fill('Ludwig van Beethoven');
    await win.waitForTimeout(450);

    // Beat 5: Compact Header + 4 Main Tabs + Top Project DAG Status!
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Core Guide 1', stepLabel: 'Step 5 of 6: Tabs & Project DAG',
      caption: 'Four tabs hold your whole show (Audio & Video, Program Notes, Attendance, Settings) — while the top right tracks Project Ready ✓!',
      spotlightSelector: '[data-project-dag-group="1"]',
      scrollIntoView: false,
      scrollTopZero: true,
    });
    beats.push({ png: p4, narration: 'Across the slim top bar, four tabs hold your entire evening: Audio and Video, Program Notes, Attendance, and Settings. The top right tracks whether your whole project is Ready or Needs Build, just like a smart checklist.' });

    // Beat 6: Help Menu -> 33 Guided Video Tutorials + Big Pale-Yellow Tooltips (Live click-to-open!)
    const preCore1Help = await captureBeforeClick(join(lDir, '05_pre.png'), {
      selector: '[data-top-menu-btn="help"]',
      lessonLabel: 'Core Guide 1',
      stepLabel: 'Step 6 of 6: Help Menu & 33 Guides',
      caption: 'Rest your mouse on ANY button for a large pale-yellow help tip! Open Help ▾ anytime to browse all 33 short narrated guides.',
      scrollTopZero: true,
    });
    await openTopMenu('help');
    await win.waitForTimeout(160);
    const p5 = join(lDir, '05.png');
    await captureLiveBeat(p5, {
      lessonLabel: 'Core Guide 1', stepLabel: 'Step 6 of 6: Help Menu & 33 Guides',
      caption: 'Rest your mouse on ANY button for a large pale-yellow help tip! Open Help ▾ anytime to browse all 33 short narrated guides.',
      spotlightSelector: '[data-top-menu-pop="help"] [data-tutorials-btn="1"]',
      scrollIntoView: false,
      scrollTopZero: true,
      beforeClick: preCore1Help,
    });
    beats.push({ png: p5, narration: 'If you ever wonder what any button does, rest your mouse over it for a large pale-yellow explanation, or open the Help menu at the top anytime to watch any of our thirty-three short narrated guides.' });
    await win.keyboard.press('Escape');
    await win.waitForTimeout(140);

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Core Guide 1 Complete ✓',
      title: 'Simple Single-Purpose Segments, One Clean Folder',
      subtitle: 'Click + Insert Segment Here anywhere, click Build Segment, and enjoy a stress-free musical evening.',
      footer: 'Up Next: Core Guide 2 — Concert Cards & Printable Note Cards',
    });
    beats.push({ png: pEnd, narration: 'Everything saves automatically as you work. Next, watch Core Guide 2 to see how live Concert Cards and Printable Note Cards work side by side.' });

    manifest.push(await buildLessonMp4('01_start_to_finish', 1, 'Overall Program Structure & Intent of Program Builder', true, beats));
  }

  // Build Segment 01 (Welcome Introduction) & Segment 02 (Quiet Pause) so later guides have real built media!
  await win.locator('.rail-item').first().click();
  await win.waitForTimeout(250);
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await win.waitForFunction(() => Boolean(document.querySelector('article.panel-card.active [data-build-segment-btn]')?.disabled && document.querySelector('article.panel-card.active [data-build-segment-btn]')?.textContent === 'Build Segment'), null, { timeout: 60000 });
  await win.locator('.rail-item').nth(1).click();
  await win.waitForTimeout(250);
  await win.locator('article.panel-card.active [data-build-segment-btn]').click();
  await win.waitForFunction(() => Boolean(document.querySelector('article.panel-card.active [data-build-segment-btn]')?.disabled && document.querySelector('article.panel-card.active [data-build-segment-btn]')?.textContent === 'Build Segment'), null, { timeout: 25000 });

  // =========================================================================
  // CORE GUIDE 2: Program Notes, On-Screen Cards & Per-Segment Printout Cards
  // =========================================================================
  {
    const lDir = join(workRoot, 'core_02'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Core Guide 2 of 6 · Cards & Printed Handouts',
      title: 'Program Notes, On-Screen Cards & Printout Cards',
      subtitle: 'Brief colorful slides for the hall TV — completely separate from rich printed stories & Word .docx handouts.',
      footer: 'Shown Automatically Only Where Each Card Type Makes Sense',
    });
    beats.push({ png: p0, narration: 'Core Guide 2: Program Notes, On-Screen Cards, and Printed Booklet Cards. Let us see how both card types work cleanly without ever mixing up.' });

    await win.locator('.rail-item').first().click();
    await win.waitForTimeout(260);

    // Beat 1: Per-Segment Printed Program Booklet Note
    const segNoteDet = win.locator('article.panel-card.active [data-seg-note-section]');
    await segNoteDet.locator('summary').click();
    await win.waitForTimeout(180);
    await segNoteDet.locator('[data-seg-note-editor]').click();
    await win.keyboard.type('Composed in Vienna in 1801, Beethoven dedicated this beloved work to Countess Giulietta Guicciardi. Listen for the serene moonlit accompaniment.');
    await win.waitForTimeout(450);
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Core Guide 2', stepLabel: 'Step 1 of 4: Printed Booklet Card',
      caption: 'Printed Program Booklet Note: Available on every music, story & visual segment — write detailed stories with photos strictly for your paper handout!',
      spotlightSelector: 'article.panel-card.active [data-seg-note-section]',
      scrollIntoView: true,
    });
    beats.push({ png: p1, narration: 'First is the Printed Program Booklet Note, available on every music, narration, and visual segment—while staying hidden on pauses and timers. Write as rich a story with photos as you like; it prints under the exact segment name so guests can read along while the piece plays.' });

    // Beat 2: Colorful On-Screen Display Cards (shown ONLY on audio & motion-video types!)
    await segNoteDet.locator('summary').click();
    await win.waitForTimeout(180);
    await win.locator('article.panel-card.active details summary:has-text("Colorful Audience")').click();
    await win.waitForTimeout(180);
    await win.locator('article.panel-card.active button:has-text("+ Add First Colorful Card")').click();
    await win.waitForTimeout(350);
    await win.locator('article.panel-card.active input[placeholder*="Card headline"]').first().fill('Ludwig van Beethoven');
    await win.waitForTimeout(250);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Core Guide 2', stepLabel: 'Step 2 of 4: On-Screen Slideshow Cards',
      caption: 'Audio segments get full-screen slideshows, and Video segments get evenly-spread right-hand side-card slideshows (build instantly; bake optionally on export)!',
      spotlightSelector: 'article.panel-card.active .tv-preview-frame',
      scrollIntoView: true,
    });
    beats.push({ png: p2, narration: 'Second are Colorful On-Screen Display Cards for the hall TV or projector. Audio pieces display full-screen slideshows, while motion Video segments support multi-card right-hand side slideshows spread evenly across the video—building instantaneously for Concert Mode and letting you choose whether to bake them when exporting a movie or USB stick.' });

    // Remove demo display card so Segment 01 stays crisp MP3
    await win.locator('article.panel-card.active button:has-text("Remove Card")').first().click();
    await win.waitForTimeout(350);

    // Beat 3: Program Notes Tab (Word .docx + Folded Booklet)
    await win.getByRole('tab', { name: 'Program Notes' }).click();
    await win.waitForSelector('.rte-area.word-page', { timeout: 8000 });
    await win.waitForTimeout(260);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Core Guide 2', stepLabel: 'Step 3 of 4: Word Notes & Booklet',
      caption: 'In Program Notes, write or upload a Microsoft Word .docx file and print Standard, Large-Print, or Folded Booklet handouts!',
      spotlightSelector: '[data-notes-toolbar="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'In the Program Notes tab, write directly here or upload an existing Microsoft Word document. Choose Standard, Large-Print, or Folded Booklet layout and print exact copies with one click.' });

    // Beat 4: Auto-Synced Order of Program & Segment Explain List
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Core Guide 2', stepLabel: 'Step 4 of 4: Auto-Synced Explain List',
      caption: 'Your Order of Program AND every Per-Segment Booklet Card stay automatically numbered in exact concert order!',
      spotlightSelector: '[data-seg-notes-preview="1"]',
      scrollIntoView: true,
    });
    beats.push({ png: p4, narration: 'Below your notes, the Order of Program and every per-segment booklet card stay automatically numbered in concert order, matching the titles shown on screen during your show.' });

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Core Guide 2 Complete ✓',
      title: 'Crisp Screen Slides + Rich Printed Stories',
      subtitle: 'Two independent tools, zero mix-ups — always synced to your live concert order.',
      footer: 'Up Next: Core Guide 3 — Program Order, Makefile DAG Builds & 01_ Renumbering',
    });
    beats.push({ png: pEnd, narration: 'Editing your printed notes never forces audio or video to rebuild. Next, watch Core Guide 3 to master Program Order and Makefile DAG builds.' });

    manifest.push(await buildLessonMp4('05_two_card_types', 2, 'Program Notes, Concert Cards & Video Side-Card Slideshows', true, beats));
  }

  // =========================================================================
  // CORE GUIDE 3: Program Order, Joining Segments, Makefile DAG Builds & 01_ Renumbering
  // =========================================================================
  {
    const lDir = join(workRoot, 'core_03'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Core Guide 3 of 6 · Order, Join & Smart Builds',
      title: 'Program Order, Joining Segments & Makefile DAG Builds',
      subtitle: 'Insert any segment anywhere, join any 2+ segments right from the left rail, compile only what changed, and keep 01_, 02_ filenames automatic.',
      footer: 'Rail Checkboxes Join · Build Pending · Rebuild All · Super DAG',
    });
    beats.push({ png: p0, narration: 'Core Guide 3: Program Order, Joining Segments right from the left rail, and Smart Makefile DAG Builds.' });

    await win.getByRole('tab', { name: 'Audio & Video' }).click();
    await win.waitForTimeout(260);
    await win.locator('.rail-item').first().click();
    await win.waitForTimeout(220);

    // Beat 1: Left Program Order Rail (All / Needs Build / Ready + Build Pending + Rebuild All)
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Core Guide 3', stepLabel: 'Step 1 of 5: Program Order & Batch Build',
      caption: 'Every segment shows ✓ Ready or … Needs Build. Click Build Pending to compile only modified items, or Rebuild All for a fresh build!',
      spotlightSelector: '[data-rail-actions="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'The left Program Order panel tracks every segment. Whenever you change any input—like voice, pace, trim, or theme—that segment automatically flips to Needs Build. Click Build Pending to compile only what changed, or Rebuild All to rebuild everything cleanly.' });

    // Beat 2: Unified Build Segment + Strict Single-Clip Simplicity!
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Core Guide 3', stepLabel: 'Step 2 of 5: Unified Build Segment',
      caption: 'Every segment creates ONE clean clip and shares one clear Build Segment button that automatically grays out once Ready ✓!',
      spotlightSelector: 'article.panel-card.active [data-build-segment-btn]',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'Every segment produces one clean output clip and shares one consistent Build Segment button that automatically grays out once its file is up to date.' });

    // Beat 3: Join Any 2+ Segments via Left Program Order Rail Checkboxes!
    await win.locator('.rail [data-rail-join-cb]').nth(0).check();
    await win.locator('.rail [data-rail-join-cb]').nth(1).check();
    await win.waitForTimeout(200);
    const pJoin = join(lDir, '02b.png');
    await captureLiveBeat(pJoin, {
      lessonLabel: 'Core Guide 3', stepLabel: 'Step 3 of 5: Join Segments from Rail',
      caption: 'Tick checkboxes beside any 2+ playable segments in Program Order to join them into 1 file — mixed Audio + Video auto-promotes to MP4!',
      spotlightSelector: '[data-rail-join-bar="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: pJoin, narration: 'Want to join two or more segments together? Simply tick the checkboxes beside them in the Program Order rail and click Join Segments. If you mix audio and video, it automatically promotes the output to crisp MP4 video with a clean title slate for audio—and gives you the choice to delete the original segments after joining.' });
    await win.locator('[data-rail-join-clear="1"]').click();
    await win.waitForTimeout(160);

    // Beat 4: + Insert Segment Here & ↑ Move Up / ↓ Move Down
    await addSegmentFromMenu('pause-stage', 'stop');
    await win.locator('article.panel-card.active input[placeholder*="Pause label"]').fill('Pause & Introduce Beethoven');
    await win.waitForTimeout(300);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Core Guide 3', stepLabel: 'Step 4 of 5: Auto-Renumber & Auto-Pause',
      caption: 'Use ↑ Move Up, ↓ Move Down, or + Insert Segment Here anywhere — 01_, 02_, 03_ prefixes update automatically, and Auto-Pauses leave zero gaps!',
      spotlightSelector: 'article.panel-card.active button:has-text("Move Up")',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'Click Move Up, Move Down, or Insert Segment Here at any time. All zero one, zero two filenames rename automatically on disk, while Concert Auto-Pauses and Intermission Slides leave zero numbering gaps.' });

    // Beat 5: Remove + 1-Click Undo Remove
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Core Guide 3', stepLabel: 'Step 5 of 5: Undo Safety Net',
      caption: 'Removed a segment by mistake? A friendly Undo Remove bar brings both the segment and its built file right back in one click!',
      spotlightSelector: 'article.panel-card.active button:has-text("Remove")',
      scrollIntoView: false,
    });
    beats.push({ png: p4, narration: 'And if you ever remove a segment by accident, an Undo Remove button appears right at the top to bring both the card and its file straight back.' });

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Core Guide 3 Complete ✓',
      title: 'Zero Manual Renaming, Zero Outdated Files',
      subtitle: 'Change any input or join segments with confidence — the Super DAG tracks every segment and the entire project automatically.',
      footer: 'Up Next: Core Guide 4 — Attendance Guest List & WhatsApp Invites',
    });
    beats.push({ png: pEnd, narration: 'You never have to guess which files need rebuilding or rename zero one files by hand again. Next, watch Core Guide 4 for Attendance and WhatsApp!' });

    manifest.push(await buildLessonMp4('04_pauses_reordering', 3, 'Program Order, Joining Segments, Makefile DAG Builds & 01_ Renumbering', true, beats));
  }

  // =========================================================================
  // CORE GUIDE 4: Attendance Guest List, Sign-In Sheets & WhatsApp Invites
  // =========================================================================
  {
    const lDir = join(workRoot, 'core_04'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Core Guide 4 of 6 · Guests & WhatsApp',
      title: 'Attendance Guest List, Sign-In Sheets & WhatsApp',
      subtitle: 'Track RSVPs effortlessly, print neat sign-in sheets with signature lines, and share WhatsApp invites in one click.',
      footer: 'Quick-Paste WhatsApp · Reuse Regular Guests · Printable Sign-In Sheet',
    });
    beats.push({ png: p0, narration: 'Core Guide 4: Attendance Guest List, Sign-In Sheets, and WhatsApp Invites.' });

    await win.getByRole('tab', { name: 'Attendance' }).click();
    await win.waitForSelector('.att-table', { timeout: 8000 });
    await win.getByRole('button', { name: 'Quick-Paste from WhatsApp…' }).click();
    await win.locator('textarea[placeholder*="Mr. Mehta"]').fill('Mr. Mehta +1 98200 11223: Coming!\nMrs. Deshmukh +1: Coming!\nDr. Rao: Maybe');
    await win.getByRole('button', { name: 'Add Pasted Guests' }).click();
    await win.waitForTimeout(350);

    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Core Guide 4', stepLabel: 'Step 1 of 3: Quick-Paste RSVPs',
      caption: 'Paste WhatsApp replies directly into Quick-Paste, or import regular guests from any past concert — live seat counts update automatically!',
      spotlightSelector: '.att-table',
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'In the Attendance tab, paste WhatsApp replies directly into Quick-Paste or bring in regular guests from a past show. Tap Coming, Maybe, or Not Coming as replies arrive all week.' });

    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Core Guide 4', stepLabel: 'Step 2 of 3: Print Sign-In Sheet',
      caption: 'Click Print Attendance Sheet for a crisp A4 or Letter door sign-in table with mobile numbers, extra blank walk-in rows, and signatures!',
      spotlightSelector: '[data-att-toolbar="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'Click Print Attendance Sheet or Save Attendance PDF for a neat door sign-in table with names, mobile numbers, signature spaces, and extra blank rows for walk-in guests.' });

    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Core Guide 4', stepLabel: 'Step 3 of 3: 1-Click WhatsApp Messages',
      caption: 'Copy a warm WhatsApp Invitation before the evening — and click Copy YouTube Links for WhatsApp afterwards so guests can replay every piece!',
      spotlightSelector: 'button:has-text("Copy YouTube Links for WhatsApp")',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'One-click buttons also copy a ready WhatsApp invitation, a gentle reminder, or a clean numbered list of YouTube listening links to share with your friends after the evening.' });

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Core Guide 4 Complete ✓',
      title: 'Guests, Sign-In Sheets & WhatsApp Ready',
      subtitle: 'Your confirmed headcount even pre-fills how many Program Notes copies to print!',
      footer: 'Up Next: Core Guide 5 — Rehearsal Mode & Full-Screen Concert Mode',
    });
    beats.push({ png: pEnd, narration: 'Your confirmed seat count even suggests how many Program Notes copies to print. Next, step onto the stage in Core Guide 5!' });

    manifest.push(await buildLessonMp4('06_notes_attendance', 4, 'Attendance Guest List, Sign-In Sheets & WhatsApp Invites', true, beats));
  }

  // =========================================================================
  // CORE GUIDE 5: Rehearsal Mode, Concert Mode, Auto Full-Stage & Big Controls
  // =========================================================================
  {
    const lDir = join(workRoot, 'core_05'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Core Guide 5 of 6 · Show Time',
      title: 'Rehearsal Mode, Concert Mode & Big Controls',
      subtitle: 'Practice calmly at home, run the evening with Big PLAY & PAUSE, adjust Volume & Talk-Over Duck, and broadcast Live Hall Notices.',
      footer: 'Master Volume & Talk Over · Seek & Stage Tools · Side Cards · Cloud Relay Remote',
    });
    beats.push({ png: p0, narration: 'Core Guide 5: Rehearsal Mode and Concert Mode—everything you need for a smooth, joyful concert evening.' });

    await win.getByRole('tab', { name: 'Audio & Video' }).click();
    await win.waitForTimeout(250);

    // Beat 1: Rehearsal Mode (launched cleanly from top Show ▾ menu!)
    await clickTopMenuItem('show', 'rehearse');
    await win.waitForTimeout(220);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('.stage-overlay', { timeout: 6000 });
    await win.waitForTimeout(300);
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Core Guide 5', stepLabel: 'Step 1 of 5: Rehearsal Mode',
      caption: 'At home, open Show ▾ → Rehearse Show to preview every piece with your private notes beside it. Click Edit This Segment anytime!',
      spotlightSelector: 'button:has-text("Edit This Segment")',
      scrollIntoView: false,
      captionBottom: 152,
    });
    beats.push({ png: p1, narration: 'Before concert day, open the Show menu and click Rehearse Show to preview your program at home. If you spot a tweak, click Edit This Segment to jump straight to that exact card.' });
    await win.getByRole('button', { name: 'Exit Rehearsal' }).click();
    await win.waitForTimeout(220);

    // Beat 2: Concert Mode Lobby + Sound Check
    await win.getByRole('button', { name: '▶ Concert Mode' }).click();
    await win.waitForTimeout(220);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('.stage-overlay', { timeout: 6000 });
    await win.waitForTimeout(300);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Core Guide 5', stepLabel: 'Step 2 of 5: Concert Lobby',
      caption: 'Concert Mode opens on a warm Welcome Screen! Run Sound & Screen Check before guests arrive, and play optional Soft Lobby Music.',
      spotlightSelector: 'button:has-text("Sound & Screen Check")',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'On concert evening, Concert Mode opens on this welcoming Lobby Screen. Click Sound and Screen Check to chime left and right hall speakers, and optionally play soft lobby music that fades out smoothly when you begin.' });

    // Beat 3: Master Volume (80% start, 5% steps), Talk-Over Duck (20%), Clickable Seek Bar & Stage Tools ▾ (Live click-to-open!)
    await win.getByRole('button', { name: '▶ Begin Program (Segment 01)' }).click();
    await win.waitForTimeout(450);
    const preCore5Tools = await captureBeforeClick(join(lDir, '03a_pre.png'), {
      selector: '[data-concert-tools-btn="1"]',
      lessonLabel: 'Core Guide 5',
      stepLabel: 'Step 3 of 5: Volume, Talk-Over Duck & Stage Tools',
      caption: 'Use 🔉 − / 🔊 80% / 🔊 + for smooth 5% volume steps, 🎙️ Talk Over (D) to glide music to 20% while speaking, click the seek bar, or open Stage Tools ▾ for +10s, Restart 0:00 & Live Hall Notices!',
      captionBottom: 515,
    });
    await win.locator('[data-concert-tools-btn="1"]').click();
    await win.waitForTimeout(260);
    const p3a = join(lDir, '03a.png');
    await captureLiveBeat(p3a, {
      lessonLabel: 'Core Guide 5', stepLabel: 'Step 3 of 5: Volume, Talk-Over Duck & Stage Tools',
      caption: 'Use 🔉 − / 🔊 80% / 🔊 + for smooth 5% volume steps, 🎙️ Talk Over (D) to glide music to 20% while speaking, click the seek bar, or open Stage Tools ▾ for +10s, Restart 0:00 & Live Hall Notices!',
      spotlightSelector: '[data-concert-volume-group="1"]',
      scrollIntoView: false,
      captionBottom: 515,
      beforeClick: preCore5Tools,
    });
    beats.push({ png: p3a, narration: 'Your console bar starts calmly at eighty percent volume with smooth five-percent up, down, and Mute buttons, plus a one-click Talk Over button that softly glides music down to twenty percent while you speak. Click anywhere on the golden seek bar to jump, or open Stage Tools for Forward ten seconds, Restart at zero, and one-tap Live Hall Notices for the projector and all audience phones.' });
    await win.locator('[data-concert-tools-btn="1"]').click();
    await win.waitForTimeout(200);

    // Beat 4: Tactile Console Buttons, Seamless Full Screen & Pure Black Screen Curtain!
    await win.locator('[data-concert-fullscreen-btn="1"]').click();
    await win.waitForTimeout(350);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Core Guide 5', stepLabel: 'Step 4 of 5: Full Screen, Black Screen & Side Cards',
      caption: 'Toggle ⤢ Full Screen, ■ Black Screen, or Side Card: On / Off (C) cleanly from the bottom bar — zero overlays over the video!',
      spotlightSelector: '[data-concert-blackout-btn="1"]',
      scrollIntoView: false,
      captionBottom: 120,
    });
    beats.push({ png: p3, narration: 'Every concert control sits cleanly in the raised console bar at the bottom, never covering your video. Toggle Full Screen, the pure pitch-black Black Screen curtain, or Side Card On and Off anytime and your music and video keep playing seamlessly without pausing, while Quiet Pauses hold the previous screen cleanly.' });

    if (await win.locator('[data-concert-fullscreen-btn="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-concert-fullscreen-btn="1"]').click();
      await win.waitForTimeout(260);
    }

    // Beat 5: Private Est. Finish Clock, Projector-Safe Audience QR & Shielded Dad Remote
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Core Guide 5', stepLabel: 'Step 5 of 5: Finish Clock, Projector-Safe Audience QR & Dad Remote',
      caption: 'Audience QR is 100% projector-safe! Dad Remote mirrors Volume, Talk Over, Hall Notices, Screen Wake Lock, Countdown Bar & A−/A+ Speaking Notes on your phone.',
      spotlightSelector: '[data-concert-audience-qr-btn="1"]',
      scrollIntoView: false,
      captionBottom: 152,
    });
    beats.push({ png: p4, narration: 'Your private side panel tracks your Estimated Finish Time and speaking notes. Audience QR is completely projector-safe—copy a crisp PNG poster straight to WhatsApp or project it on the Welcome Lobby Screen. Dad Remote stays shielded behind a privacy curtain and gives you full volume, Talk Over, Seek, Hall Notices, Screen Wake Lock, a live piece countdown bar, and resizable speaking notes right in your hand.' });

    await win.keyboard.press('Escape');
    await win.waitForTimeout(260);

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Core Guide 5 Complete ✓',
      title: 'Calm, Reliable Performance in the Hall',
      subtitle: 'Laptop sleep stays disabled automatically during Concert Mode so the screen never dims mid-piece.',
      footer: 'Up Next: Core Guide 6 — Deliver / Export, Mom’s Laptop, One Long Movie & Updates',
    });
    beats.push({ png: pEnd, narration: 'Laptop sleep stays disabled automatically throughout Concert Mode. Next, watch Core Guide 6 to see exporting for another laptop, building one long movie, and Google Drive sync.' });

    manifest.push(await buildLessonMp4('07_rehearsal_concert_mode', 5, 'Rehearsal Mode, Concert Mode, Side Cards & Cloud Relay Remote', true, beats));
  }

  // =========================================================================
  // CORE GUIDE 6: USB Delivery, Mom's Laptop, Cloud Sync, Settings & Auto-Updates
  // =========================================================================
  {
    const lDir = join(workRoot, 'core_06'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Core Guide 6 of 6 · Deliver / Export, Portable Player & Sync',
      title: 'Deliver / Export, Portable Concert Player, Sync & Updates',
      subtitle: 'Export a Zero-Install Portable Concert Player (Windows & Linux), pack a .zip handoff or One Long .mp4, sync to Drive & update in 1 click.',
      footer: 'Portable Player · One-File .zip · One Long .mp4 · USB Disk · Cloud Sync',
    });
    beats.push({ png: p0, narration: 'Core Guide 6: Delivering and exporting your finished show—including the zero-install Portable Concert Player for any Windows or Linux laptop, one-file packages, USB disks, Google Drive sync, and one-click updates.' });

    const preCore6Deliver = await captureBeforeClick(join(lDir, '01_pre.png'), {
      selector: '[data-deliver-btn="1"]',
      lessonLabel: 'Core Guide 6',
      stepLabel: 'Step 1 of 6: Build Project & Deliver / Export',
      caption: 'Deliver / Export ▾ is cleanly grouped for Another Laptop (.zip), Any Laptop or TV (Portable Concert Player, One Long .mp4, USB Disk), and Your Audience!',
    });
    await win.getByRole('button', { name: 'Deliver / Export ▾' }).click();
    await win.waitForTimeout(220);
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Core Guide 6', stepLabel: 'Step 1 of 6: Build Project & Deliver / Export',
      caption: 'Deliver / Export ▾ is cleanly grouped for Another Laptop (.zip), Any Laptop or TV (Portable Concert Player, One Long .mp4, USB Disk), and Your Audience!',
      spotlightSelector: '[data-deliver-menu-pop="1"]',
      scrollIntoView: false,
      beforeClick: preCore6Deliver,
    });
    beats.push({ png: p1, narration: 'Once your project is built and ready, open Deliver and Export at the top right. Everything is neatly grouped: export a One-File Concert Package zip for another laptop running Program Builder, export a zero-install Portable Concert Player, one long MP4 movie, or numbered USB files for any laptop or TV, or save an Audience Take-Home Pack.' });

    const preCore6Portable = await captureBeforeClick(join(lDir, '01b_pre.png'), {
      selector: '[data-deliver-item="portable-player"]',
      lessonLabel: 'Core Guide 6',
      stepLabel: 'Step 2 of 6: Zero-Install Portable Concert Player',
      caption: 'Export a self-contained Concert-Mode-only Electron app for Windows & Linux (USB, Folder, or Streaming ZIP64) — launches straight into RAM-only PBRELAY1 unlock!',
    });
    await win.locator('[data-deliver-item="portable-player"]').click();
    await win.waitForTimeout(220);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('[data-portable-export-modal="1"]', { timeout: 6000 });
    await win.waitForTimeout(240);
    const p1b = join(lDir, '01b.png');
    await captureLiveBeat(p1b, {
      lessonLabel: 'Core Guide 6', stepLabel: 'Step 2 of 6: Zero-Install Portable Concert Player',
      caption: 'Pick Windows, Linux, or Both sharing ONE concert/ folder — export to USB (with smart re-sync), Folder, or >4 GB ZIP64, with zero Settings or Editor at the hall!',
      spotlightSelector: '[data-portable-export-modal="1"]',
      scrollIntoView: false,
      beforeClick: preCore6Portable,
    });
    beats.push({ png: p1b, narration: 'With Export Portable Concert Player, choose Windows, Linux, or both sharing one concert media folder, and deliver directly to a USB stick with fast incremental re-sync, a local folder, or a streaming ZIP64 archive. At the concert hall, just double-click, type the spoken Relay passcode—or start offline—and run full Concert Mode with zero installation and zero passwords left on the laptop.' });
    await win.locator('.modal button:has-text("Close")').first().click();
    await win.waitForTimeout(180);

    await win.getByRole('button', { name: 'Deliver / Export ▾' }).click();
    await win.locator('.menu-item:has-text("Send Numbered Files to USB Disk")').click();
    await win.waitForTimeout(220);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('[data-usb-folder-choice="1"]', { timeout: 5000 });
    await win.waitForTimeout(220);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Core Guide 6', stepLabel: 'Step 3 of 6: Smart USB Options',
      caption: 'Choose a neat dated folder OR USB root, keep or safely erase existing USB files first, and include Notes or Attendance PDFs!',
      spotlightSelector: '[data-usb-folder-choice="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'When copying numbered files to a USB stick, choose a neat dated folder or copy directly to the USB root, decide whether to safely clear old files on the stick first, and optionally include your Program Notes and Attendance PDFs.' });
    await win.locator('.modal button:has-text("Close")').click();
    await win.waitForTimeout(180);

    await win.getByRole('button', { name: 'Deliver / Export ▾' }).click();
    await win.locator('.menu-item:has-text("Receive / Import Ready Show")').click();
    await win.waitForSelector('.modal', { timeout: 5000 });
    await win.waitForTimeout(250);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Core Guide 6', stepLabel: 'Step 4 of 6: Second Laptop Handoff',
      caption: 'On Mom’s concert laptop, click Receive / Import Ready Show to load your One-File Concert Package (.zip), USB stick, folder, or Google Drive — 100% offline!',
      spotlightSelector: '.modal button:has-text("Import One-File Concert Package")',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'On a second laptop running Program Builder, open Receive and Import Ready Show, pick your One-File Concert Package zip or USB drive, and everything copies locally so Concert Mode runs smoothly with zero Wi-Fi.' });
    await win.locator('.modal button:has-text("Close")').click();
    await win.waitForTimeout(180);

    const preCore6Help = await captureBeforeClick(join(lDir, '04_pre.png'), {
      selector: '[data-top-menu-btn="help"]',
      lessonLabel: 'Core Guide 6',
      stepLabel: 'Step 5 of 6: Menus, Fast Cloud Sync & Updates',
      caption: 'Sign in with Google once in Settings to auto-sync all concerts cleanly across Linux & Windows (with automatic retry & resume), or check Help ▾ for Updates!',
    });
    await openTopMenu('help');
    await win.waitForTimeout(160);
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Core Guide 6', stepLabel: 'Step 5 of 6: Menus, Fast Cloud Sync & Updates',
      caption: 'Sign in with Google once in Settings to auto-sync all concerts cleanly across Linux & Windows (with automatic retry & resume), or check Help ▾ for Updates!',
      spotlightSelector: '[data-top-menu-pop="help"] [data-about-btn="1"]',
      scrollIntoView: false,
      beforeClick: preCore6Help,
    });
    beats.push({ png: p4, narration: 'Use the slim top menus anytime: File for My Programs and fast Google Drive Cloud Sync—which starts syncing automatically the moment you sign in on a new computer, resumes cleanly after Wi-Fi drops, and opens your newest concert automatically—Show for Pre-Show Check and Volume Balance, View for text size and dark oak theme, and Help for all thirty-three video tutorials and one-click app updates.' });
    await win.keyboard.press('Escape');
    await win.waitForTimeout(140);

    await win.getByRole('tab', { name: 'Settings' }).click();
    await win.waitForSelector('[data-relay-settings-card="1"]', { timeout: 6000 });
    await win.locator('[data-relay-settings-card="1"]').scrollIntoViewIfNeeded();
    await win.waitForTimeout(200);
    const p5 = join(lDir, '05.png');
    await captureLiveBeat(p5, {
      lessonLabel: 'Core Guide 6', stepLabel: 'Step 6 of 6: Calm Encrypted Cloud Relay Setup',
      caption: 'In Normal Mode, connect Dad’s or Mom’s laptop in 1 click by dropping an encrypted .pbrelay file, QR image, or WhatsApp code + spoken passcode!',
      spotlightSelector: '[data-relay-settings-card="1"]',
      scrollIntoView: true,
    });
    beats.push({ png: p5, narration: 'Finally, in Settings Section 8, Normal Mode keeps cloud setup completely calm. Just click Import Encrypted Relay Setup, choose the file, QR photo, or WhatsApp code from your family admin, and type the spoken passcode once. Developer and Admin Mode sits quietly below whenever needed.' });
    await win.getByRole('tab', { name: 'Audio & Video' }).click();
    await win.waitForTimeout(180);

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'All 6 Core Guides Complete ✓',
      title: 'Explore Any of the 27 Segment Guides Anytime!',
      subtitle: 'Every segment card also has its own ▶ Watch Guide button right inside its INPUT → OUTPUT banner.',
      footer: 'Program Builder — Crafted with Care for Community Music Programs',
    });
    beats.push({ png: pEnd, narration: 'You are all set with the core workflow! Whenever you add any of the twenty-seven segment types, click the Watch Guide button right inside that card for a thirty-second tour. Wishing you many wonderful concerts!' });

    manifest.push(await buildLessonMp4('08_usb_transfer_sync_updates', 6, 'Deliver / Export, Portable Concert Player, Sync & Updates', true, beats));
  }

  // =========================================================================
  // 27 DEDICATED PER-SEGMENT-TYPE MICRO-GUIDES (~26-34s each!)
  // =========================================================================
  // Create a clean demo concert with 2 starter items so even "Combine Existing Segments" has live candidates to show!
  const anySegWanted = CAT.SEGMENT_TYPE_CATALOG.some((s, i) => wantVideo(s.tutorialId, 7 + i, false));
  if (anySegWanted) {
    await clickTopMenuItem('file', 'my-programs');
    await win.waitForSelector('.modal', { timeout: 6000 });
    await win.locator('.modal input[placeholder*="Program Title"]').fill('Segment Showcase');
    await win.locator('.modal button:has-text("+ Create New Program")').click();
    await win.waitForTimeout(350);

    // Seed 2 starter segments so Combine Existing Segments pickers have live options
    await addSegmentFromMenu('audio', 'mp3:tts');
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Opening Greeting');
    await win.locator('article.panel-card.active .rte-area').first().fill('Welcome everyone to tonight’s music program.');
    await addSegmentFromMenu('pause-stage', 'pause');
    await win.waitForTimeout(200);
  }

  for (let idx = 0; idx < CAT.SEGMENT_TYPE_CATALOG.length; idx++) {
    const spec = CAT.SEGMENT_TYPE_CATALOG[idx];
    const lessonNum = 7 + idx;
    if (!wantVideo(spec.tutorialId, lessonNum, false)) {
      manifest.push(await buildLessonMp4(spec.tutorialId, lessonNum, `${spec.name} (${spec.pill})`, false, []));
      continue;
    }

    const grpMeta = CAT.SEGMENT_GROUP_META.find((g) => g.id === spec.group);
    const guideExtra = SEGMENT_GUIDE_SPECS[spec.id] || { how: spec.description, focusSel: 'article.panel-card.active' };
    const dummyItem = { kind: spec.kind, mp3Source: spec.mp3Source, mp4Source: spec.mp4Source };
    const hasScreenCards = CAT.supportsOnScreenDisplayCards(dummyItem);
    const hasBookletNote = CAT.supportsPrintedBookletNote(dummyItem);
    const isPlayable = CAT.isPlayableKind(spec.kind);

    const sDir = join(workRoot, `seg_${String(idx + 1).padStart(2, '0')}`);
    mkdirSync(sDir, { recursive: true });
    const beats = [];

    // Beat 0: Aged Oak Title Card with exact INPUT -> OUTPUT
    const p0 = join(sDir, '00.png');
    await captureTitleCard(p0, {
      kicker: `Segment Guide ${idx + 1} of ${CAT.SEGMENT_TYPE_CATALOG.length} · ${grpMeta?.shortButtonLabel.replace(/[+▾]/g, '').trim() || spec.group}`,
      title: spec.name,
      subtitle: `INPUT: ${spec.inputLabel}   →   OUTPUT: ${spec.outputLabel}`,
      footer: `${spec.pill} · Narrated by Ananya`,
    });
    beats.push({
      png: p0,
      narration: `${spec.name}. Input: ${spec.inputLabel}. Output: ${spec.outputLabel}.`,
    });

    // Beat 1: Live Spotlight on the exact "+ Insert Segment Here" Menu item!
    await win.locator('[data-insert-trigger]').last().click();
    await win.waitForSelector(`[data-insert-group-btn="${spec.group}"]`, { timeout: 5000 });
    await win.locator(`[data-insert-group-btn="${spec.group}"]`).click();
    await win.waitForSelector(`[data-insert-group-pop="${spec.group}"]`, { timeout: 5000 });
    await win.waitForTimeout(160);
    const p1 = join(sDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: spec.name,
      stepLabel: 'Step 1 of 3: Insert Segment',
      caption: `Click + Insert Segment Here, open "${grpMeta?.shortButtonLabel}", and choose "${spec.name}" (${spec.pill}).`,
      spotlightSelector: `[data-insert-group-pop="${spec.group}"] [data-add-seg-type="${spec.id}"]`,
      scrollIntoView: true,
    });
    beats.push({
      png: p1,
      narration: `To add this segment, click Insert Segment Here, open ${grpMeta?.shortButtonLabel.replace(/[+▾]/g, '').trim()}, and choose ${spec.name}.`,
    });

    // Click the menu item to create the real live segment card!
    await win.locator(`[data-insert-group-pop="${spec.group}"] [data-add-seg-type="${spec.id}"]`).click();
    await win.waitForTimeout(260);
    if (guideExtra.demoSetup) {
      await guideExtra.demoSetup();
    }

    // Beat 2: Live Spotlight on the opened Segment Card & INPUT -> OUTPUT banner + focused inputs!
    const p2 = join(sDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: spec.name,
      stepLabel: 'Step 2 of 3: Set Inputs',
      caption: `INPUT: ${spec.inputLabel} → OUTPUT: ${spec.outputLabel}. ${spec.description}`,
      spotlightSelector: guideExtra.focusSel || 'article.panel-card.active [data-seg-io-banner]',
      scrollIntoView: true,
    });
    beats.push({
      png: p2,
      narration: guideExtra.how,
    });

    // Beat 3: Live Spotlight on Build Segment + Card Rules & DAG guarantee!
    const p3 = join(sDir, '03.png');
    const cardSummary = !isPlayable
      ? 'Creates zero MP3 or MP4 file on USB and leaves zero gaps in your 01_, 02_ numbering.'
      : hasScreenCards && hasBookletNote
        ? 'You can optionally add both Live On-Screen TV Cards and a detailed Printed Booklet Note below.'
        : !hasScreenCards && hasBookletNote
          ? 'Since this segment creates its own full-screen visuals, Live On-Screen Cards stay cleanly hidden, while Printed Booklet Notes remain available for your handout.'
          : 'Keeps the screen simple with zero extra card clutter—just set your options and click Build Segment.';
    await captureLiveBeat(p3, {
      lessonLabel: spec.name,
      stepLabel: isPlayable ? 'Step 3 of 3: Build & DAG' : 'Step 3 of 3: Concert Ready',
      caption: isPlayable
        ? `Click Build Segment above to produce your ${spec.kind.toUpperCase()} file! Changing any input automatically flips Ready ✓ back to Needs Rebuild.`
        : `Ready immediately for Concert Mode! ${cardSummary}`,
      spotlightSelector: isPlayable ? 'article.panel-card.active [data-build-segment-btn]' : 'article.panel-card.active [data-seg-io-banner]',
      scrollIntoView: true,
    });
    beats.push({
      png: p3,
      narration: isPlayable
        ? `When ready, click Build Segment at the top. ${cardSummary} Whenever you tweak any input later, it automatically switches to Needs Rebuild so your output file is always fresh.`
        : `This stage cue needs no build step and is ready for Concert Mode right away. ${cardSummary}`,
    });

    manifest.push(await buildLessonMp4(spec.tutorialId, lessonNum, `${spec.name} (${spec.pill})`, false, beats));

    // Remove the temporary showcase card so the rail stays brisk and uncrowded for the next segment!
    await win.locator('article.panel-card.active button:has-text("Remove")').first().click().catch(() => {});
    await win.waitForTimeout(160);
  }

  // Merge with any previously existing manifest entries if selective flags were used
  const manifestPath = join(outDir, 'tutorials.json');
  const fullLessons = CAT.DESKTOP_TUTORIAL_CATALOG.map((entry) => {
    const fresh = manifest.find((m) => m.id === entry.id);
    const mp4Path = join(outDir, entry.fileName);
    const dur = fresh && fresh.durationSec > 0 ? fresh.durationSec : (existsSync(mp4Path) ? Math.round(probeSec(mp4Path)) : 0);
    const bytes = fresh && fresh.sizeBytes > 0 ? fresh.sizeBytes : (existsSync(mp4Path) ? statSync(mp4Path).size : 0);
    return {
      id: entry.id,
      number: entry.number,
      rev: entry.rev,
      category: entry.category,
      ...(entry.segmentTypeId ? { segmentTypeId: entry.segmentTypeId } : {}),
      title: entry.title,
      fileName: entry.fileName,
      durationSec: dur,
      sizeBytes: bytes,
    };
  });
  writeFileSync(manifestPath, JSON.stringify({ generatedAt: new Date().toISOString(), voice: 'Ananya (in_ananya, 0.93x)', count: fullLessons.length, lessons: fullLessons }, null, 2) + '\n', 'utf8');

  // Extract representative verification frames for visual QA!
  const extractFrame = (mp4Name, sec, outName) => {
    const p = join(outDir, mp4Name);
    if (existsSync(p)) {
      execFileSync(ffmpegBin, ['-y', '-ss', String(sec), '-i', p, '-frames:v', '1', join(outDir, outName)], { stdio: 'ignore' });
    }
  };
  extractFrame('01_start_to_finish.mp4', 1.0, 'preview_core_title.png');
  extractFrame('01_start_to_finish.mp4', 28.0, 'preview_core_insert_bar.png');
  extractFrame('04_pauses_reordering.mp4', 32.0, 'preview_core_rail_join.png');
  extractFrame('08_usb_transfer_sync_updates.mp4', 40.0, 'preview_core_help_menu.png');
  extractFrame('seg_06_youtube_audio_clip.mp4', 18.0, 'preview_seg_youtube_audio.png');
  extractFrame('seg_06b_youtube_chapters_mp3.mp4', 18.0, 'preview_seg_youtube_chapters.png');
  extractFrame('seg_07_audio_file_pc.mp4', 14.0, 'preview_seg_local_audio.png');

  const totalMb = (fullLessons.reduce((s, m) => s + (m.sizeBytes || 0), 0) / 1048576).toFixed(2);
  console.log(`\nTutorial generation complete: ${fullLessons.length} videos tracked in ${outDir} (${totalMb} MB total)!\n`);
} finally {
  await app.close();
  rmSync(workRoot, { recursive: true, force: true });
}

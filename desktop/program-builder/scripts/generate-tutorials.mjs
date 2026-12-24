// Automated 8-Video Studio Tutorial Generator for Program Builder Desktop.
// Drives the REAL built Program Builder Desktop app via Playwright + Electron at 1280x720 HD,
// synthesizes warm Ananya (ultra-subtle Indian English, calm 0.93x pace) studio voiceover via
// the app's own real Kokoro ONNX engine, adds glowing antique-gold spotlight highlights & large
// high-contrast captions, and masters 8 crisp H.264/AAC MP4 lessons via native FFmpeg!
//
// Output dir (outside Git): /home/dastoor/.cache/superutils-test-artifacts/program-builder-tutorials/
// Run all 8:      xvfb-run -a --server-args='-screen 0 1440x900x24' node desktop/program-builder/scripts/generate-tutorials.mjs
// Run selective:  xvfb-run -a --server-args='-screen 0 1440x900x24' node desktop/program-builder/scripts/generate-tutorials.mjs --lessons 2,7
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { _electron: electron } = require('playwright');

// Optional `--lessons 2,5` filter so future feature updates only re-encode affected lessons!
const lessonsArgIdx = process.argv.findIndex((a) => a === '--lessons' || a === '--only');
const onlyLessons = lessonsArgIdx >= 0 && process.argv[lessonsArgIdx + 1]
  ? new Set(process.argv[lessonsArgIdx + 1].split(',').map((n) => parseInt(n.trim(), 10)).filter((n) => n >= 1 && n <= 8))
  : null;
const wantLesson = (n) => !onlyLessons || onlyLessons.has(n);

const desktopRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(desktopRoot, '../..');
const electronExe = join(desktopRoot, 'node_modules/electron/dist/electron');
const ffmpegBin = existsSync('/home/dastoor/.local/bin/ffmpeg') ? '/home/dastoor/.local/bin/ffmpeg' : 'ffmpeg';
const ffprobeBin = existsSync('/home/dastoor/.local/bin/ffprobe') ? '/home/dastoor/.local/bin/ffprobe' : 'ffprobe';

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

// Link local Kokoro model files for real Ananya studio narration!
const localKokoro = join(repoRoot, 'public/models/kokoro');
if (!existsSync(localKokoro)) {
  throw new Error(`Missing local Kokoro model directory at ${localKokoro}`);
}
symlinkSync(localKokoro, join(userData, 'models/kokoro'));

// Locate Vite's built program-media ES module inside dist-renderer/assets/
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

console.log('\nProgram Builder Desktop — 8-Video Studio Tutorial Generator (Ananya 0.93x · 1280x720 HD)\n');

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

// Synthesize real Ananya Kokoro studio voiceover MP3 (cached by text hash for super-fast reruns!)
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

// Clear any injected tutorial overlay before interacting with real buttons
async function clearOverlay() {
  await win.evaluate(() => {
    document.getElementById('pb-tut-overlay')?.remove();
    document.getElementById('pb-tut-card')?.remove();
  });
}

// Render a classy full-screen Aged Oak & Brass title or closing card and capture PNG
async function captureTitleCard(outPng, { kicker, title, subtitle, footer }) {
  await clearOverlay();
  await win.evaluate(({ kicker, title, subtitle, footer }) => {
    const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const d = document.createElement('div');
    d.id = 'pb-tut-card';
    d.style.cssText = 'position:fixed;inset:0;z-index:999999;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:64px;gap:18px;background:radial-gradient(circle at 50% 35%,#4d2f1c 0%,#26170e 70%,#150c07 100%);border:14px solid #3c2516;outline:3px solid #d4a652;outline-offset:-24px;color:#fff8ec;font-family:"Literata",Georgia,serif;';
    d.innerHTML = `
      <div style="font-family:'Noto Sans',sans-serif;font-size:20px;font-weight:800;letter-spacing:0.16em;text-transform:uppercase;color:#f3c778">${esc(kicker)}</div>
      <h1 style="margin:0;font-size:48px;line-height:1.18;max-width:980px;color:#fffaf0;text-shadow:0 4px 18px rgba(0,0,0,0.4)">${esc(title)}</h1>
      <p style="margin:0;font-family:'Noto Sans',sans-serif;font-size:24px;line-height:1.45;max-width:860px;color:#e9d8be;font-weight:500">${esc(subtitle)}</p>
      ${footer ? `<div style="margin-top:18px;padding:10px 22px;border-radius:999px;background:rgba(243,199,120,0.16);border:1.5px solid #d4a652;font-family:'Noto Sans',sans-serif;font-size:19px;font-weight:700;color:#f8dfa4">${esc(footer)}</div>` : ''}
    `;
    document.body.append(d);
  }, { kicker, title, subtitle, footer });
  await win.waitForTimeout(80);
  await win.screenshot({ path: outPng });
  await clearOverlay();
}

// Inject glowing antique-gold spotlight + step badge + large readable bottom caption bar and capture live UI PNG!
async function captureLiveBeat(outPng, { lessonLabel, stepLabel, caption, spotlightSelector, spotlightIndex = 0, scrollIntoView = true }) {
  await clearOverlay();
  let box = null;
  if (spotlightSelector) {
    try {
      const loc = win.locator(spotlightSelector).nth(spotlightIndex);
      if (scrollIntoView) {
        await loc.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
        await win.waitForTimeout(120);
      }
      box = await loc.boundingBox({ timeout: 3000 }).catch(() => null);
    } catch {
      box = null;
    }
  }

  await win.evaluate(({ lessonLabel, stepLabel, caption, box }) => {
    const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const wrap = document.createElement('div');
    wrap.id = 'pb-tut-overlay';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:999998;pointer-events:none;font-family:"Noto Sans",sans-serif;';

    let spotHtml = '';
    if (box && box.width > 4 && box.height > 4) {
      const pad = 7;
      const left = Math.max(4, box.x - pad);
      const top = Math.max(4, box.y - pad);
      const w = Math.min(window.innerWidth - left - 4, box.width + pad * 2);
      const h = Math.min(window.innerHeight - top - 4, box.height + pad * 2);
      spotHtml = `<div style="position:fixed;left:${left}px;top:${top}px;width:${w}px;height:${h}px;border:4px solid #f4c152;border-radius:12px;box-shadow:0 0 0 6px rgba(244,193,82,0.30),0 0 28px rgba(244,193,82,0.55);background:rgba(255,232,163,0.06);"></div>`;
    }

    const badgeHtml = `
      <div style="position:fixed;top:12px;right:16px;padding:7px 15px;border-radius:999px;background:rgba(43,25,14,0.94);border:2px solid #d4a652;color:#fae0a2;font-size:15px;font-weight:800;letter-spacing:0.03em;box-shadow:0 6px 18px rgba(0,0,0,0.35);">
        ${esc(lessonLabel)} · ${esc(stepLabel)}
      </div>
    `;

    const captionHtml = `
      <div style="position:fixed;left:36px;right:36px;bottom:16px;padding:14px 22px;border-radius:14px;background:rgba(32,19,11,0.93);border:2px solid #d4a652;color:#fffaf0;font-size:21px;line-height:1.38;font-weight:600;text-align:center;box-shadow:0 10px 28px rgba(0,0,0,0.48);">
        ${esc(caption)}
      </div>
    `;

    wrap.innerHTML = spotHtml + badgeHtml + captionHtml;
    document.body.append(wrap);
  }, { lessonLabel, stepLabel, caption, box });

  await win.waitForTimeout(80);
  await win.screenshot({ path: outPng });
  await clearOverlay();
}

// Assemble beats [{ png, text }] into one crisp mastered 1280x720 H.264/AAC MP4 (or skip if filtered out by --lessons)!
async function buildLessonMp4(lessonId, lessonNum, title, beats) {
  const finalMp4 = join(outDir, `${lessonId}.mp4`);
  if (!wantLesson(lessonNum)) {
    const existingDur = existsSync(finalMp4) ? Math.round(probeSec(finalMp4)) : 0;
    const existingBytes = existsSync(finalMp4) ? statSync(finalMp4).size : 0;
    console.log(`  ↷ Skipped Lesson ${lessonNum} (--lessons filter; keeping existing ${lessonId}.mp4)`);
    return { id: lessonId, number: lessonNum, title, fileName: `${lessonId}.mp4`, durationSec: existingDur, sizeBytes: existingBytes };
  }
  const lessonWork = join(workRoot, lessonId);
  mkdirSync(lessonWork, { recursive: true });
  const segFiles = [];

  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const audio = await synthAnanyaMp3(b.narration);
    const padTail = i === 0 || i === beats.length - 1 ? 0.65 : 0.75;
    const totalDur = Math.max(3.0, Number((audio.durationSec + padTail).toFixed(2)));
    const segMp4 = join(lessonWork, `seg_${String(i).padStart(2, '0')}.mp4`);

    // Pad audio with slight 0.25s lead-in silence + tail silence so narration breathes comfortably!
    execFileSync(ffmpegBin, [
      '-y',
      '-loop', '1', '-framerate', '30', '-t', String(totalDur), '-i', b.png,
      '-i', audio.path,
      '-filter_complex',
      `[0:v]scale=1280:720,format=yuv420p,fade=t=in:st=0:d=0.28,fade=t=out:st=${Math.max(0.3, totalDur - 0.28).toFixed(2)}:d=0.28[v];`
      + `[1:a]adelay=220|220,apad=whole_dur=${totalDur},aresample=44100,aformat=channel_layouts=stereo[a]`,
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-r', '30', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
      '-shortest',
      segMp4,
    ], { stdio: 'ignore' });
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

  const dur = probeSec(finalMp4);
  const mb = (statSync(finalMp4).size / 1048576).toFixed(2);
  console.log(`  ✓ Lesson ${lessonNum}: ${lessonId}.mp4 (${Math.round(dur)}s · ${mb} MB) — ${title}`);
  return { id: lessonId, number: lessonNum, title, fileName: `${lessonId}.mp4`, durationSec: Math.round(dur), sizeBytes: statSync(finalMp4).size };
}

const manifest = [];

try {
  // =========================================================================
  // LESSON 1: Making a Complete Concert (Start to Finish)
  // =========================================================================
  {
    const lDir = join(workRoot, 'f_01'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Lesson 1 of 8 · Program Builder Guide',
      title: 'Making a Complete Concert (Start to Finish)',
      subtitle: 'See how easy it is to create a music evening from beginning to end—saved neatly in one folder.',
      footer: 'Calm Step-by-Step Tour · Narrated by Ananya',
    });
    beats.push({ png: p0, narration: 'Welcome to Program Builder! In this first short lesson, let us walk through making a complete music concert from beginning to end.' });

    // Beat 1: Fresh Welcome Screen
    const p1 = join(lDir, '01.png');
    await win.waitForSelector('[data-welcome-screen="1"]', { timeout: 10000 });
    await captureLiveBeat(p1, {
      lessonLabel: 'Lesson 1', stepLabel: 'Step 1 of 5',
      caption: 'Start by typing your Concert Title, Date, and Venue right on the Welcome Screen, then click Create My First Program.',
      spotlightSelector: '[data-welcome-screen="1"] section:nth-of-type(1)',
      spotlightIndex: 1,
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'When you first open Program Builder, you see this warm Welcome Screen. Simply type your concert name, date, and hall, then click Create My First Program.' });

    // Fill Welcome form and create a real concert!
    await win.locator('input[aria-label="First program title"]').fill('Evening with Beethoven');
    await win.locator('input[aria-label="First program venue"]').fill('Community Music Hall');
    await win.locator('button:has-text("+ Create My First Program")').click();
    await win.waitForSelector('.av-toolbar', { timeout: 10000 });
    await win.waitForTimeout(300);

    // Switch to All Features for full tour richness, add 3 sample segments so the rail looks alive!
    await win.getByRole('button', { name: 'Simple View' }).click();
    await win.waitForTimeout(200);
    await win.getByRole('button', { name: '+ Add Audio (MP3)' }).click();
    await win.waitForTimeout(300);
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Welcome Introduction');
    await win.locator('article.panel-card.active input[placeholder*="Composer"]').fill('Host');
    await win.locator('article.panel-card.active .rte-area').first().fill('Good evening dear friends, and welcome to our Beethoven concert.');
    await win.waitForTimeout(550);

    // Beat 2: Top Toolbar & Adding Segments
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Lesson 1', stepLabel: 'Step 2 of 5',
      caption: 'Build your concert piece by piece using the top buttons: Audio, Video, Quiet Pause, or Concert Auto-Pause.',
      spotlightSelector: '.av-toolbar',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'Inside Audio and Video, add each part of your evening using these top buttons: Audio, Video, Quiet Pause, or Concert Auto-Pause.' });

    // Beat 3: Program Order Rail & Automatic Numbering
    await win.getByRole('button', { name: '+ Add Quiet Pause (MP3)' }).click();
    await win.waitForTimeout(700);
    await win.getByRole('button', { name: '+ Add Video (MP4)' }).click();
    await win.waitForTimeout(300);
    await win.locator('article.panel-card.active input[placeholder*="Name after the number"]').fill('Moonlight Sonata');
    await win.locator('article.panel-card.active input[placeholder*="Composer"]').fill('Ludwig van Beethoven');
    await win.waitForTimeout(550);

    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Lesson 1', stepLabel: 'Step 3 of 5',
      caption: 'Every segment automatically gets a neat serial number on the left: 01, 02, 03 — saved in one folder on your PC.',
      spotlightSelector: '.order-rail',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'Every segment appears in order on the left, automatically numbered zero one, zero two, zero three, and saved inside its own clean concert folder.' });

    // Beat 4: Four Main Tabs (Audio & Video, Program Notes, Attendance, Settings)
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Lesson 1', stepLabel: 'Step 4 of 5',
      caption: 'Use the 4 tabs at the top to prepare your Audio & Video, printable Program Notes, Attendance list, and Settings.',
      spotlightSelector: '.oak-tabs',
      scrollIntoView: false,
    });
    beats.push({ png: p4, narration: 'Across the top, four simple tabs hold your entire evening: Audio and Video, printable Program Notes, your Attendance guest list, and Settings.' });

    // Beat 5: Rehearse, Concert Mode, Deliver / USB, ▶ Tutorials & Helpful Yellow Tooltips!
    const p5 = join(lDir, '05.png');
    await captureLiveBeat(p5, {
      lessonLabel: 'Lesson 1', stepLabel: 'Step 5 of 5',
      caption: 'Rest your mouse on ANY button for a big yellow explanation! Click ▶ Tutorials anytime to rewatch these guides, or launch Concert Mode & Deliver / USB.',
      spotlightSelector: '[data-tutorials-btn="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p5, narration: 'If you ever wonder what any button or menu choice does, simply rest your mouse over it for a large yellow explanation, or click Tutorials at the top anytime to rewatch these guides. When ready, click Build Segment, Rehearse, Concert Mode, or Deliver for USB.' });

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Lesson 1 Complete ✓',
      title: 'Everything Lives Neatly in One Folder',
      subtitle: 'All your changes save automatically, and you can also click Save anytime for extra peace of mind.',
      footer: 'Up Next: Lesson 2 — Audio Segments (Voice, Mic, YouTube & MP3s)',
    });
    beats.push({ png: pEnd, narration: 'Everything saves automatically as you work. Next, watch Lesson 2 to see all four ways to create an Audio segment.' });

    manifest.push(await buildLessonMp4('01_start_to_finish', 1, 'Making a Complete Concert (Start to Finish)', beats));
  }

  // =========================================================================
  // LESSON 2: Audio Segments — Spoken Voice, Mic Recording, YouTube & MP3s
  // =========================================================================
  {
    const lDir = join(workRoot, 'f_02'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Lesson 2 of 8 · Audio Segments',
      title: 'Audio Segments: Voice, Mic, YouTube & MP3s',
      subtitle: 'Choose any of 4 simple ways to build an Audio segment inside your program.',
      footer: 'Spoken Voice · Your Own Mic · YouTube Audio · Ready-Made MP3',
    });
    beats.push({ png: p0, narration: 'Lesson 2: Audio Segments. Every Audio segment gives you four clear ways to create your track.' });

    // Select Segment 01 (Welcome Introduction)
    await win.locator('.rail-item').first().click();
    await win.waitForTimeout(300);

    // Beat 1: Spoken Voice (Read Text Aloud) with the Mini Preview Player + Unified Header Build Segment!
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Lesson 2', stepLabel: 'Option 1: Read Text Aloud',
      caption: 'Option 1 — Read Text Aloud: Pick a voice, add breath pauses (+1s, +2s), preview the whole box with Play / Pause / From Start, then click Build Segment!',
      spotlightSelector: 'article.panel-card.active [data-tts-preview-bar]',
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'First, Read Text Aloud lets you type your script, pick a warm studio voice like Ananya or a British host, adjust accent warmth, fine-tune speaking pace from fifty percent to one hundred twenty-five percent with the dropdown or smooth slider, and add breath pauses. Preview right here with Play, Pause, or From Start—then click the green Build Segment button, or click Build Project at the very top whenever you want to rebuild all pending segments and finalize the whole concert in one go!' });

    // Actually build Spoken Audio 01 via the unified header Build Segment button so later lessons have a real playable track!
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForFunction(
      () => {
        const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
        return Boolean(b && b.disabled && b.textContent?.includes('Build Segment'));
      },
      null,
      { timeout: 60000 },
    );
    await win.waitForTimeout(250);

    // Beat 2: Record My Own Voice Studio
    await win.locator('article.panel-card.active button:has-text("Record My Own Voice")').click();
    await win.waitForTimeout(300);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Lesson 2', stepLabel: 'Option 2: Record My Own Voice',
      caption: 'Option 2 — Record My Own Voice: Click Start Recording, pause to turn a page, listen back, and save with automatic sound polish!',
      spotlightSelector: 'article.panel-card.active button:has-text("Start Recording")',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'Second, click Record My Own Voice to speak in your own warm voice. You can pause while turning a page, listen back, and save—the app gently cleans background hum and balances volume for the hall.' });

    // Beat 3: Sound from YouTube
    await win.locator('article.panel-card.active button:has-text("Sound from YouTube")').click();
    await win.waitForTimeout(300);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Lesson 2', stepLabel: 'Option 3: Sound from YouTube',
      caption: 'Option 3 — Sound from YouTube: Paste any YouTube link to extract crystal-clear music audio automatically — zero command line!',
      spotlightSelector: 'article.panel-card.active button:has-text("Sound from YouTube")',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'Third, choose Sound from YouTube to paste any YouTube music link, pick the whole song or just the exact minutes you want, and download pure MP3 audio in one click.' });

    // Beat 4: Ready-Made Audio File
    await win.locator('article.panel-card.active button:has-text("Ready-Made Audio File")').click();
    await win.waitForTimeout(300);
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Lesson 2', stepLabel: 'Option 4: Ready-Made Audio File',
      caption: 'Option 4 — Ready-Made Audio File: Already have an MP3 or WAV on your computer? Choose it once and it copies safely into your concert.',
      spotlightSelector: 'article.panel-card.active button:has-text("Choose Audio File")',
      scrollIntoView: false,
    });
    beats.push({ png: p4, narration: 'Fourth, if you already have an MP3 on your computer, pick Ready-Made Audio File. It copies safely right into your program folder so it never goes missing.' });

    // Switch Segment 01 back to Read Text Aloud cleanly
    await win.locator('article.panel-card.active button:has-text("Read Text Aloud")').click();
    await win.waitForTimeout(200);

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Lesson 2 Complete ✓',
      title: 'Four Ways to Build Any Audio Segment',
      subtitle: 'Voice synthesis, your own microphone, YouTube audio, or your existing MP3s — all numbered automatically.',
      footer: 'Up Next: Lesson 3 — Video Segments & YouTube Time Picker',
    });
    beats.push({ png: pEnd, narration: 'Whichever option you pick, your finished audio plays right inside the segment so you can hear it immediately. Next up: Video Segments!' });

    manifest.push(await buildLessonMp4('02_audio_segments', 2, 'Audio Segments: Voice, Mic, YouTube & MP3s', beats));
  }

  // =========================================================================
  // LESSON 3: Video Segments — YouTube Time Picker & Multiple Clips
  // =========================================================================
  {
    const lDir = join(workRoot, 'f_03'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Lesson 3 of 8 · Video Segments',
      title: 'YouTube Chapters, Playlists & Splitting Clips',
      subtitle: 'Pick built-in YouTube chapters or playlist tracks, stitch multiple clips into 1 file, OR split them into separate numbered segments below.',
      footer: 'Chapters & Playlists · Visual Time Picker · Stitch or Split Clips',
    });
    beats.push({ png: p0, narration: 'Lesson 3: Video Segments, YouTube Chapters, and Multi-Clip Options. Let us see how easy it is to pull exact moments from YouTube, stitch clips together, or split them into separate numbered segments.' });

    // Select Segment 03 (Moonlight Sonata MP4)
    await win.locator('.rail-item').nth(2).click();
    await win.waitForTimeout(300);

    // Beat 1: Paste YouTube Video OR Playlist Link (Auto-Detects Chapters & Playlists!)
    await win.locator('article.panel-card.active input[placeholder*="YouTube"]').first().fill('https://www.youtube.com/watch?v=ZPdk5GaIDjo');
    await win.waitForTimeout(250);
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Lesson 3', stepLabel: 'Step 1 of 4',
      caption: 'Paste any YouTube video or playlist link here — if the video has built-in Chapters or is a Playlist, a checklist pops up automatically!',
      spotlightSelector: 'article.panel-card.active button:has-text("Check Link & Chapters")',
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'Paste any YouTube video or playlist link right here and click Check Link and Chapters. If a symphony or album already has built-in YouTube chapters or playlist tracks, you can simply check the ones you want and create separate numbered files in one click!' });

    // Beat 2: Open Watch & Pick Times with 3-Step Guide beside video!
    await win.locator('article.panel-card.active button:has-text("Watch & Pick Times")').click();
    await win.waitForSelector('article.panel-card.active .yt-picker-box', { timeout: 6000 });
    await win.waitForTimeout(600);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Lesson 3', stepLabel: 'Step 2 of 4',
      caption: 'Click Watch & Pick Times to preview right here! Play, pause, and click Mark Start Here and Mark End Here using the 3-step guide on the right.',
      spotlightSelector: 'article.panel-card.active .yt-picker-guide',
      scrollIntoView: true,
    });
    beats.push({ png: p2, narration: 'Want to pick custom moments yourself? Click Watch and Pick Times to preview right inside the app, pause where you want, and click Mark Start Here and Mark End Here using the simple guide on the right.' });

    // Close picker so multi-clip button is super clean
    await win.locator('article.panel-card.active button:has-text("Hide Video Time Picker")').click();
    await win.waitForTimeout(250);

    // Beat 3: Multiple Clips — Stitch into ONE File OR Split into Separate Numbered Segments Below!
    await win.locator('article.panel-card.active button:has-text("+ Add Another Clip")').click();
    await win.waitForTimeout(300);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Lesson 3', stepLabel: 'Step 3 of 4',
      caption: 'Added 2+ clips (from the same or different videos)? Click Build Segment above to stitch into ONE file — OR click Split into Separate Segments below!',
      spotlightSelector: 'article.panel-card.active [data-yt-multi-clip-bar="1"]',
      scrollIntoView: true,
    });
    beats.push({ png: p3, narration: 'Whenever you add two or more clips—from the same video or different videos—you get both choices! Click Build Segment at the top to stitch them into one smooth file, or click Split into Separate Segments right here to expand them one after the other below, with optional pauses and one-click Undo Split.' });

    // Remove extra clip cleanly & highlight Ready-Made Video File option
    await win.locator('article.panel-card.active button:has-text("Remove Clip")').first().click();
    await win.waitForTimeout(250);
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Lesson 3', stepLabel: 'Step 4 of 4',
      caption: 'Already have an MP4 video on your PC? Switch to Ready-Made Video File to include it directly with zero waiting.',
      spotlightSelector: 'article.panel-card.active button:has-text("Ready-Made Video File")',
      scrollIntoView: true,
    });
    beats.push({ png: p4, narration: 'And if you already have a finished MP4 file on your computer, simply click Ready-Made Video File to add it straight into your program.' });

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Lesson 3 Complete ✓',
      title: 'One Clean MP4 Output per Video Segment',
      subtitle: 'Full YouTube video, single trimmed clip, stitched multi-clip highlight reel, or uploaded MP4.',
      footer: 'Up Next: Lesson 4 — Pauses, Auto-Pauses & Automatic 01_ Numbering',
    });
    beats.push({ png: pEnd, narration: 'No matter how many clips you join, each segment creates one cleanly numbered MP4 file. Next, let us look at Pauses and Reordering in Lesson 4.' });

    manifest.push(await buildLessonMp4('03_video_youtube_clips', 3, 'Video Segments: YouTube Chapters, Playlists & Splitting Clips', beats));
  }

  // =========================================================================
  // LESSON 4: Pauses, Concert Auto-Pauses & Automatic 01_ Numbering
  // =========================================================================
  {
    const lDir = join(workRoot, 'f_04'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Lesson 4 of 8 · Flow & Numbering',
      title: 'Pauses, Auto-Pauses & Automatic 01_ Numbering',
      subtitle: 'Control breathing room between pieces and reorder your entire concert in one click.',
      footer: 'Quiet Pause (MP3) · Concert Auto-Pause · Move Up/Down · Undo',
    });
    beats.push({ png: p0, narration: 'Lesson 4: Pauses, Concert Auto-Pauses, and Automatic Numbering.' });

    // Beat 1: Quiet Pause (MP3) + Consistent Build Segment!
    await win.locator('.rail-item').nth(1).click();
    await win.waitForTimeout(300);
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Lesson 4', stepLabel: 'Step 1 of 4',
      caption: 'Quiet Pause (MP3) creates a timed silent MP3 file (2s to 20s or custom). Click Build Segment at the top — changing seconds marks Needs Rebuild automatically!',
      spotlightSelector: 'article.panel-card.active [data-build-segment-btn]',
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'A Quiet Pause creates a short, silent MP3 file, like five seconds or ten seconds. Click Build Segment at the top—it grays out once built, and whenever you change any input on any segment, it lights right back up green and switches status to Needs Rebuild so nothing ever goes out of date.' });
    await win.locator('article.panel-card.active [data-build-segment-btn]').click();
    await win.waitForFunction(
      () => {
        const b = document.querySelector('article.panel-card.active [data-build-segment-btn]');
        return Boolean(b && b.disabled && b.textContent?.includes('Build Segment'));
      },
      null,
      { timeout: 20000 },
    );

    // Beat 2: Independent Concert Auto-Pause Segment (Zero MP3!)
    await win.getByRole('button', { name: '+ Add Concert Auto-Pause' }).click();
    await win.waitForTimeout(350);
    await win.locator('article.panel-card.active input[placeholder*="Pause label"]').fill('Pause & Introduce Beethoven');
    await win.waitForTimeout(400);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Lesson 4', stepLabel: 'Step 2 of 4',
      caption: 'Concert Auto-Pause is its own independent segment! It automatically activates Big PAUSE in Concert Mode — and creates ZERO MP3 file on USB!',
      spotlightSelector: 'article.panel-card.active',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'By contrast, Concert Auto-Pause is its own independent segment type. Whenever your show reaches it in Concert Mode, the Big Pause button automatically lights up until you click Play—and it creates no MP3 file at all, so USB copies stay clean.' });

    // Beat 3: Reordering & Automatic Serial Prefix Updates
    await win.locator('.rail-item').nth(1).click();
    await win.waitForTimeout(250);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Lesson 4', stepLabel: 'Step 3 of 4',
      caption: 'Click ↑ Move Up, ↓ Move Down, or + Insert Segment Here anytime — 01_, 02_, 03_ prefixes update automatically while names stay intact!',
      spotlightSelector: 'article.panel-card.active button:has-text("Move Up")',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'Change your mind about the order? Click Move Up, Move Down, or Insert Segment Here. All file numbers update automatically while keeping your exact filenames after the underscore.' });

    // Beat 4: Remove & Undo Safety Net
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Lesson 4', stepLabel: 'Step 4 of 4',
      caption: 'Accidentally remove a segment? Click Undo Remove right away to bring both the segment and its file straight back!',
      spotlightSelector: 'article.panel-card.active button:has-text("Remove")',
      scrollIntoView: false,
    });
    beats.push({ png: p4, narration: 'And if you ever remove a segment by mistake, a friendly Undo Remove bar appears right at the top so you can bring it right back in one click.' });

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Lesson 4 Complete ✓',
      title: 'Effortless Order, Zero Manual Renaming',
      subtitle: 'Use Quiet Pauses for timed gaps and Concert Auto-Pauses whenever you plan to speak live.',
      footer: 'Up Next: Lesson 5 — Two Kinds of Cards (TV Screen vs Printed Booklet)',
    });
    beats.push({ png: pEnd, narration: 'You never have to rename zero one or zero two files by hand again. Next, watch Lesson 5 to see the two kinds of cards you can add to any segment.' });

    manifest.push(await buildLessonMp4('04_pauses_reordering', 4, 'Pauses, Auto-Pauses & Automatic 01_ Numbering', beats));
  }

  // =========================================================================
  // LESSON 5: Two Kinds of Cards — On-Screen TV Cards vs Printed Booklet Notes
  // =========================================================================
  {
    const lDir = join(workRoot, 'f_05'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Lesson 5 of 8 · Visuals & Stories',
      title: 'Two Kinds of Cards: On-Screen TV vs Printed Booklet',
      subtitle: 'Short colorful slides for the hall screen — and detailed stories strictly for your printed paper handout.',
      footer: 'Completely Separate & Independent on Every Audio & Video Segment',
    });
    beats.push({ png: p0, narration: 'Lesson 5: Two Kinds of Cards. On any Audio or Video segment, you can optionally add two completely separate types of cards.' });

    // Select Segment 01 (Welcome Introduction)
    await win.locator('.rail-item').first().click();
    await win.waitForTimeout(300);

    // Beat 1: Card Type 1 — Printed Program Booklet Note
    const segNoteDet = win.locator('article.panel-card.active [data-seg-note-section]');
    await segNoteDet.locator('summary').click();
    await win.waitForTimeout(200);
    await segNoteDet.locator('[data-seg-note-editor]').click();
    await win.keyboard.type('Composed in Vienna in 1801, Beethoven dedicated this beloved work to Countess Giulietta Guicciardi. Listen for the gentle moonlit accompaniment.');
    await win.waitForTimeout(550);
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Lesson 5', stepLabel: 'Type 1: Printed Booklet Note',
      caption: 'Type 1 — Printed Program Booklet Note: Write as long a story with photos as you wish! Printed ONLY in your paper handout — never on TV.',
      spotlightSelector: 'article.panel-card.active [data-seg-note-section]',
      scrollIntoView: true,
    });
    beats.push({ png: p1, narration: 'First is the Printed Program Booklet Note. Write as detailed a biography and insert as many photos as you like. This appears only in your printed handout under the exact segment name, and never changes your MP3 file.' });

    // Fold booklet note & open On-Screen Display Cards
    await segNoteDet.locator('summary').click();
    await win.waitForTimeout(200);
    const cardsSummary = win.locator('article.panel-card.active details summary:has-text("Colorful Audience")');
    await cardsSummary.click();
    await win.waitForTimeout(200);
    await win.locator('article.panel-card.active button:has-text("+ Add First Colorful Card")').click();
    await win.waitForTimeout(450);
    await win.locator('article.panel-card.active input[placeholder*="Card headline"]').first().fill('Ludwig van Beethoven');
    await win.waitForTimeout(350);

    // Beat 2: Card Type 2 — Colorful On-Screen TV / Projector Cards
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Lesson 5', stepLabel: 'Type 2: On-Screen TV Cards',
      caption: 'Type 2 — Colorful On-Screen Display Cards: Short, bold slides shown on the hall TV or projector while the music plays!',
      spotlightSelector: 'article.panel-card.active .theme-swatch',
      scrollIntoView: true,
    });
    beats.push({ png: p2, narration: 'Second are Colorful On-Screen Display Cards. These are brief, eye-catching slides designed for the TV or projector screen while a song plays—with six classy concert hall themes.' });

    // Beat 3: Live 16:9 TV Preview & Universal MP4 Slideshow
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Lesson 5', stepLabel: 'Live 16:9 TV Preview',
      caption: 'Preview exactly how your card looks on a 16:9 TV! Click Rebuild Segment at the top to bake a fast universal MP4 slideshow without re-downloading!',
      spotlightSelector: 'article.panel-card.active .tv-preview-frame',
      scrollIntoView: true,
    });
    beats.push({ png: p3, narration: 'You see a live TV preview right here. For Audio segments, add one or more cards and click Rebuild Segment at the top—the app reuses your existing audio and bakes a crisp universal MP4 slideshow for any TV or USB stick.' });

    // Remove the demo display card cleanly so Segment 01 stays crisp MP3 for Concert Mode lesson
    await win.locator('article.panel-card.active button:has-text("Remove Card")').first().click();
    await win.waitForTimeout(450);

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Lesson 5 Complete ✓',
      title: 'Two Separate Tools — Zero Mix-Ups',
      subtitle: 'Brief colorful slides for the big screen, and detailed articles with photos for your audience’s hands.',
      footer: 'Up Next: Lesson 6 — Overall Program Notes & Attendance / WhatsApp',
    });
    beats.push({ png: pEnd, narration: 'Editing one card never affects the other, so you can keep your screen slides brief while giving your audience rich printed stories. Next: Lesson 6 on Program Notes and Attendance!' });

    manifest.push(await buildLessonMp4('05_two_card_types', 5, 'Two Kinds of Cards: On-Screen TV vs Printed Booklet', beats));
  }

  // =========================================================================
  // LESSON 6: Program Notes Handout & Attendance / WhatsApp
  // =========================================================================
  {
    const lDir = join(workRoot, 'f_06'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Lesson 6 of 8 · Handouts & Guests',
      title: 'Program Notes Handout & Attendance / WhatsApp',
      subtitle: 'Prepare Word .docx notes, Folded Booklets, WhatsApp invites, and sign-in sheets in minutes.',
      footer: 'Word .docx Editor · Wikipedia Bios · Folded Booklet · WhatsApp RSVP',
    });
    beats.push({ png: p0, narration: 'Lesson 6: Program Notes and Attendance. Prepare everything you print and share with your audience right inside Program Builder.' });

    // Tab 2: Program Notes
    await win.getByRole('tab', { name: 'Program Notes' }).click();
    await win.waitForSelector('.rte-area.word-page', { timeout: 8000 });
    await win.waitForTimeout(300);

    // Beat 1: Word .docx Upload / Editor & Print Controls
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Lesson 6', stepLabel: 'Step 1 of 4',
      caption: 'Write directly here (auto-saved as a real Microsoft Word .docx file!), upload an existing Word file, or print Folded Booklets!',
      spotlightSelector: 'button:has-text("Print Handout")',
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'In Program Notes, you can upload an existing Microsoft Word document or write right here. Choose Standard, Large-Print, or Folded Booklet layout and print exact copies with one click.' });

    // Beat 2: Auto-Synced Order & Per-Segment Notes Preview
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Lesson 6', stepLabel: 'Step 2 of 4',
      caption: 'Both your Order of Program AND all Per-Segment Booklet Notes stay 100% synced in concert order — even if you rearrange pieces!',
      spotlightSelector: '[data-seg-notes-preview="1"]',
      scrollIntoView: true,
    });
    beats.push({ png: p2, narration: 'Down below, your per-segment booklet stories appear automatically in exact concert order under Notes on the Program, matching the titles shown on screen during your show.' });

    // Tab 3: Attendance
    await win.getByRole('tab', { name: 'Attendance' }).click();
    await win.waitForSelector('.att-table', { timeout: 8000 });
    await win.getByRole('button', { name: 'Quick-Paste from WhatsApp…' }).click();
    await win.locator('textarea[placeholder*="Mr. Mehta"]').fill('Mr. Mehta +1 98200 11223: Coming!\nMrs. Deshmukh +1: Coming!\nDr. Rao: Maybe');
    await win.getByRole('button', { name: 'Add Pasted Guests' }).click();
    await win.waitForTimeout(450);

    // Beat 3: WhatsApp RSVP Tracker & Quick-Paste
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Lesson 6', stepLabel: 'Step 3 of 4',
      caption: 'Track WhatsApp replies effortlessly! Quick-Paste names, tap Coming / Maybe / Not Coming, and print a clean Name & Signature sheet.',
      spotlightSelector: '.att-table',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'In the Attendance tab, paste WhatsApp replies straight into your guest list, tap Coming or Maybe as replies change all week, and print a neat sign-in sheet with mobile and signature columns.' });

    // Beat 4: Copy WhatsApp Invite, Reminder & YouTube Listening Links
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Lesson 6', stepLabel: 'Step 4 of 4',
      caption: 'One-click buttons copy a ready WhatsApp Invite, Reminder, or a clean numbered list of YouTube Links to share after the show!',
      spotlightSelector: 'button:has-text("Copy YouTube Links for WhatsApp")',
      scrollIntoView: false,
    });
    beats.push({ png: p4, narration: 'Before the concert, copy a ready WhatsApp invite or reminder. After the evening, click Copy YouTube Links for WhatsApp to share the clean list of music links with your group.' });

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Lesson 6 Complete ✓',
      title: 'Handouts, Booklets & WhatsApp Ready in Minutes',
      subtitle: 'Word .docx, Folded Booklet PDFs, 16pt Presenter Cue Sheet, and Attendance Sign-In Sheets.',
      footer: 'Up Next: Lesson 7 — Rehearsal Mode, Concert Mode & Sound Check',
    });
    beats.push({ png: pEnd, narration: 'Your headcount even suggests how many Program Notes copies to print! Next, let us step onto the stage in Lesson 7.' });

    manifest.push(await buildLessonMp4('06_notes_attendance', 6, 'Program Notes Handout & Attendance / WhatsApp', beats));
  }

  // =========================================================================
  // LESSON 7: Rehearsal Mode, Concert Mode, Sound Check & Soft Lobby Music
  // =========================================================================
  {
    const lDir = join(workRoot, 'f_07'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Lesson 7 of 8 · Show Time',
      title: 'Rehearsal Mode, Concert Mode & Sound Check',
      subtitle: 'Rehearse smoothly at home, test hall speakers, play soft lobby music, and run the evening live.',
      footer: 'Sound & Screen Check · Soft Lobby Music · Est. Finish · Phone Remote',
    });
    beats.push({ png: p0, narration: 'Lesson 7: Rehearsal Mode and Concert Mode—everything you need for a calm, joyful evening in the concert hall.' });

    await win.getByRole('tab', { name: 'Audio & Video' }).click();
    await win.waitForTimeout(250);

    // Beat 1: Rehearsal Mode
    await win.getByRole('button', { name: 'Rehearse' }).click();
    await win.waitForTimeout(250);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('.stage-overlay', { timeout: 6000 });
    await win.waitForTimeout(350);
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Lesson 7', stepLabel: 'Step 1 of 4: Rehearsal Mode',
      caption: 'At home, click Rehearse to see how every piece looks and sounds. Spot a tweak? Click Edit This Segment to jump right back!',
      spotlightSelector: 'button:has-text("Edit This Segment")',
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'Before concert day, click Rehearse to test your whole program at home. If anything needs a small change, click Edit This Segment to jump straight to it.' });
    await win.getByRole('button', { name: 'Exit Rehearsal' }).click();
    await win.waitForTimeout(250);

    // Beat 2: Concert Mode Lobby Screen (Sound Check & Soft Lobby Music!)
    await win.getByRole('button', { name: '▶ Concert Mode' }).click();
    await win.waitForTimeout(250);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('.stage-overlay', { timeout: 6000 });
    await win.waitForTimeout(350);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Lesson 7', stepLabel: 'Step 2 of 4: Concert Lobby',
      caption: 'Concert Mode opens on a warm Welcome Screen! Run Sound & Screen Check before guests arrive, and play optional Soft Lobby Music.',
      spotlightSelector: 'button:has-text("Sound & Screen Check")',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'On concert evening, Concert Mode opens on this welcoming Lobby Screen. Click Sound and Screen Check to chime left and right speakers and check projector corners, and optionally play soft lobby music that fades out smoothly when you begin.' });

    // Beat 3: Live Concert Playback — Auto Full-Stage Cinema View + Big PLAY & Big PAUSE!
    await win.getByRole('button', { name: '▶ Begin Program (Segment 01)' }).click();
    await win.waitForTimeout(550);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Lesson 7', stepLabel: 'Step 3 of 4: Full-Stage & Big PLAY / PAUSE',
      caption: 'Segments without on-screen cards go Full Stage automatically! Big PLAY & Big PAUSE stay right below — click ⤡ Exit Full Stage anytime for your notes!',
      spotlightSelector: '[data-concert-pause-btn="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'Segments without an on-screen card expand to full cinema stage automatically. The Big Play and Big Pause buttons stay right at the bottom so you can pause any playing track temporarily and resume right in place—and click Exit Full Stage anytime to see your speaking notes.' });

    // Exit Full Stage to show Est. Finish Clock & Phone Remote QR!
    if (await win.locator('[data-exit-fullstage="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-exit-fullstage="1"]').click();
      await win.waitForTimeout(300);
    }

    // Beat 4: Private Est. Finish Clock & Phone Remote QR Code
    await win.getByRole('button', { name: 'Phone Remote (QR)' }).click();
    await win.waitForTimeout(350);
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Lesson 7', stepLabel: 'Step 4 of 4: Notes, Finish Clock & Phone Remote',
      caption: 'Your private side panel tracks Estimated Finish Time & speaking notes, and scanning Phone Remote QR lets you control the concert from your phone!',
      spotlightSelector: '[data-est-finish="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p4, narration: 'Your private side panel shows speaking notes and a live Estimated Finish Time, visible only to you. You can also scan the Phone Remote QR code on the same Wi-Fi to pause, rewind, and continue from across the room.' });

    await win.keyboard.press('Escape');
    await win.waitForTimeout(300);

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'Lesson 7 Complete ✓',
      title: 'Calm, Reliable Performance in the Hall',
      subtitle: 'Laptop sleep stays disabled automatically during Concert Mode, and MP4 videos display their matching segment title.',
      footer: 'Up Next: Lesson 8 — USB Delivery, Mom’s Laptop, Cloud Sync & Updates',
    });
    beats.push({ png: pEnd, narration: 'Laptop sleep is automatically disabled during Concert Mode so the screen never dims mid-song. Finally, watch Lesson 8 for USB delivery, moving shows to another laptop, and Google Drive sync!' });

    manifest.push(await buildLessonMp4('07_rehearsal_concert_mode', 7, 'Rehearsal Mode, Concert Mode, Sound Check & Lobby Music', beats));
  }

  // =========================================================================
  // LESSON 8: USB Delivery, Mom's Concert Laptop, Cloud Sync & Updates
  // =========================================================================
  {
    const lDir = join(workRoot, 'f_08'); mkdirSync(lDir, { recursive: true });
    const beats = [];

    const p0 = join(lDir, '00.png');
    await captureTitleCard(p0, {
      kicker: 'Lesson 8 of 8 · Sharing, Sync & Updates',
      title: 'USB Delivery, Mom’s Laptop, Sync & Updates',
      subtitle: 'Send numbered files to a USB stick, hand off a complete show to another laptop, back up to Google Drive, and stay updated.',
      footer: 'USB Dated Folder / Wipe · Single .zip Handoff · Save & ☁ Sync',
    });
    beats.push({ png: p0, narration: 'Lesson 8: Delivering your finished concert to a USB stick, transferring to another laptop, syncing with Google Drive, and keeping the app updated.' });

    // Beat 1: Whole-Project Build Status + Deliver / USB Menu (Smart Guard!)
    await win.getByRole('button', { name: 'Deliver / USB ▾' }).click();
    await win.waitForTimeout(250);
    const p1 = join(lDir, '01.png');
    await captureLiveBeat(p1, {
      lessonLabel: 'Lesson 8', stepLabel: 'Step 1 of 4: Build Project & Delivery',
      caption: 'The top bar shows Project Ready ✓ or Project Needs Build! You can leave a show unfinished and switch freely in My Programs — Deliver / USB always reminds you to build first!',
      spotlightSelector: '[data-project-dag-group="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p1, narration: 'Look at the top right of the concert bar: Project Ready or Project Needs Build tracks your entire concert automatically. You can freely leave a concert unfinished and switch to another show in My Programs—and whenever you click Deliver for USB or Concert Mode, the app offers one-click Build Project First so you never copy outdated files!' });

    // Beat 2: Enhanced USB Disk Dialog (pass through Smart Guard -> Dated Folder vs Root + Safe Delete Existing First!)
    await win.locator('.menu-item:has-text("Send Program to USB Disk")').click();
    await win.waitForTimeout(250);
    if (await win.locator('[data-guard-continue-anyway="1"]').isVisible().catch(() => false)) {
      await win.locator('[data-guard-continue-anyway="1"]').click();
    }
    await win.waitForSelector('[data-usb-folder-choice="1"]', { timeout: 5000 });
    await win.waitForTimeout(250);
    const p2 = join(lDir, '02.png');
    await captureLiveBeat(p2, {
      lessonLabel: 'Lesson 8', stepLabel: 'Step 2 of 4: Smart USB Options',
      caption: 'USB Delivery asks clearly: copy into a dated folder or USB root, keep or safely erase existing USB files, and include Notes or Attendance!',
      spotlightSelector: '[data-usb-folder-choice="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p2, narration: 'When copying to USB, you can choose a neat dated folder or copy straight to the USB root, decide whether to clear old files on the stick first, and optionally include Program Notes and the Attendance Sheet.' });
    await win.locator('.modal button:has-text("Close")').click();
    await win.waitForTimeout(200);

    // Beat 3: Receive Ready Show on Mom's Laptop (USB / Folder / .zip / Drive)
    await win.getByRole('button', { name: 'Deliver / USB ▾' }).click();
    await win.locator('.menu-item:has-text("Receive / Import Ready Show")').click();
    await win.waitForSelector('.modal', { timeout: 5000 });
    await win.waitForTimeout(300);
    const p3 = join(lDir, '03.png');
    await captureLiveBeat(p3, {
      lessonLabel: 'Lesson 8', stepLabel: 'Step 3 of 4: Concert Laptop Handoff',
      caption: 'On Mom’s concert laptop, open Receive Ready Show to import from USB, Folder, .zip, or Google Drive — verified 100% offline!',
      spotlightSelector: '.modal button:has-text("Import Single Concert File")',
      scrollIntoView: false,
    });
    beats.push({ png: p3, narration: 'On a second laptop for the hall, simply open Receive Ready Show, pick the USB stick or single zip file, and everything copies locally so you can run Concert Mode with zero Wi-Fi.' });
    await win.locator('.modal button:has-text("Close")').click();
    await win.waitForTimeout(200);

    // Beat 4: Top-Bar Save, ☁ Cloud Sync, ▶ Tutorials Offline Library, 1-Click Updates & About Modal!
    const p4 = join(lDir, '04.png');
    await captureLiveBeat(p4, {
      lessonLabel: 'Lesson 8', stepLabel: 'Step 4 of 4: Save, Sync, Tutorials & About',
      caption: 'Click Save anytime, ☁ Cloud Sync for Google Drive, ▶ Tutorials (or Settings) to rewatch offline, 1-click Updates, or About for all release notes!',
      spotlightSelector: '[data-about-btn="1"]',
      scrollIntoView: false,
    });
    beats.push({ png: p4, narration: 'Finally, click Save anytime for a restore point, connect Cloud Sync for automatic Google Drive backup across both laptops, download all eight tutorials offline inside Settings, update in one click whenever notified, or click About to view your version number and complete release notes.' });

    const pEnd = join(lDir, '99.png');
    await captureTitleCard(pEnd, {
      kicker: 'All 8 Lessons Complete ✓',
      title: 'Wishing You Many Joyful Musical Evenings!',
      subtitle: 'Rewatch any short lesson anytime offline by clicking ▶ Tutorials in the top bar (or inside Settings).',
      footer: 'Program Builder — Crafted with Care for Community Music Programs',
    });
    beats.push({ png: pEnd, narration: 'You are all set! You can rewatch any of these eight short lessons anytime offline by clicking Tutorials at the top right, or using the How-to links right inside each screen. Wishing you many wonderful musical evenings!' });

    manifest.push(await buildLessonMp4('08_usb_transfer_sync_updates', 8, 'USB Delivery, Mom’s Laptop, Cloud Sync, Settings & About', beats));
  }

  writeFileSync(join(outDir, 'tutorials.json'), JSON.stringify({ generatedAt: new Date().toISOString(), voice: 'Ananya (in_ananya, 0.93x)', lessons: manifest }, null, 2) + '\n', 'utf8');

  // Extract 3 sample verification frames (opening title card, spotlighted live UI, Lesson 8 USB modal) for visual QA!
  execFileSync(ffmpegBin, ['-y', '-ss', '1.0', '-i', join(outDir, '01_start_to_finish.mp4'), '-frames:v', '1', join(outDir, 'preview_title.png')], { stdio: 'ignore' });
  execFileSync(ffmpegBin, ['-y', '-ss', '14.0', '-i', join(outDir, '05_two_card_types.mp4'), '-frames:v', '1', join(outDir, 'preview_cards.png')], { stdio: 'ignore' });
  execFileSync(ffmpegBin, ['-y', '-ss', '22.0', '-i', join(outDir, '08_usb_transfer_sync_updates.mp4'), '-frames:v', '1', join(outDir, 'preview_usb.png')], { stdio: 'ignore' });

  const totalMb = (manifest.reduce((s, m) => s + m.sizeBytes, 0) / 1048576).toFixed(2);
  console.log(`\nAll 8 tutorial videos generated cleanly in ${outDir} (${totalMb} MB total)!\n`);
} finally {
  await app.close();
  rmSync(workRoot, { recursive: true, force: true });
}

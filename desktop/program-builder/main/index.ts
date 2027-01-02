// Electron Main Process for Program Builder Desktop (Windows & Linux).
// Security: contextIsolation=true, nodeIntegration=false, sandbox=true, narrow IPC, no shell:true spawns.
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  net,
  powerSaveBlocker,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
} from 'electron';
import { execSync, spawn } from 'node:child_process';
import {
  copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import mammoth from 'mammoth';
import {
  buildM3uPlaylist,
  createItem,
  effectiveOutputExt,
  extractUploadedDocumentToHtml,
  getBuildingBlockSourceIds,
  getEffectiveLocalClips,
  isLocalClipSegment,
  isPlayableKind,
  makeLocalClipRow,
  parseProject,
  safeFileStem,
  serializeProject,
  supportsOnScreenDisplayCards,
  syncLegacyLocalFieldsFromClips,
  type ProgramItem,
  type ProgramProject,
} from '../../../src/lib/program';
import {
  computeProjectFingerprint,
  computeSegmentFingerprints,
  DESKTOP_TUTORIAL_CATALOG,
  filterProgramBuilderReleases,
  seedLegacyBuildHashes,
  todayIsoDate,
  type AboutAppInfo,
  type AboutReleaseEntry,
  type AppUpdateInfo,
  type HandoutLayout,
  type JoinSegmentsStandaloneOpts,
  type PaperSize,
  type PrintOptions,
  type ProgressEvent,
  type RemovableDrive,
  type TutorialVideoStatus,
  type UsbExportOpts,
  type WholeShowMovieOpts,
  type YtVideoMeta,
} from '../../../src/lib/program-desktop';
import {
  buildProgramNotesDocx,
  buildProgramOrderTxt,
  computeCardSlideSchedule,
  computeContiguousSerialPlan,
  FIT_DISPLAY_CARD_SCRIPT_SOURCE,
  renderAttendanceSheetHtml,
  renderDisplayCardDocument,
  renderPresenterCueSheetHtml,
  renderProgramHandoutHtml,
  renderQuickGuideHtml,
  renderRepertoireArchiveHtml,
} from '../../../src/lib/program-notes';
import { imposeBookletPdf } from './booklet-pdf';

declare const __PB_COMMIT_HASH__: string;
declare const __PB_COMMIT_SHORT__: string;
declare const __PB_BUILD_DATE__: string;
import { downloadFile, fetchJson } from './downloader';
import { GDriveSyncService, type SecretCodec } from './gdrive-sync';
import {
  atomicWriteFile,
  buildLoadedState,
  buildRepertoireArchive,
  createNewProject,
  DATA_DIR,
  duplicateProject,
  ensureProgramScaffold,
  exportAudienceTakeHomePack,
  exportConcertPackageZip,
  exportToUsbDisk,
  findAlreadyPlayed,
  importReadyShowFromFolder,
  importReadyShowFromZip,
  importRegularGuestsFromPastShow,
  inspectConcertPackageZip,
  inspectHandoffFolder,
  inspectUsbTarget,
  listProjects,
  loadSettings,
  openExistingProject,
  projectJsonPath,
  reconcileSerialFilesOnDisk,
  registerExtraProjectDir,
  renameProjectFolder,
  restoreCheckpoint,
  restoreStashedItem,
  reuseItemFromPastShow,
  saveBuiltItemBytes,
  saveExistingProject,
  saveSettings,
  scanUsbForHandoffShows,
  searchPastShows,
  stashDeletedItem,
} from './projects';
import {
  detectLinuxDisplaySession,
  LINUX_DESKTOP_FILENAME,
  LINUX_DESKTOP_ID,
  syncLinuxDesktopIntegration,
} from './linux-desktop';
import { ConcertRelayClient, makeQrSvg, renderAudienceDoorFlyerHtml } from './relay-client';
import {
  estimatePortablePlayerExport,
  exportPortableConcertBundle,
  getPortableRuntimeStatus,
  type HandoutExportItem,
} from './portable-export';
import { ALLOWED_UPDATE_PREFIX, checkLatestAppUpdate, DEFAULT_LATEST_JSON_URL, downloadAndStageAppUpdate, selectUpdateDownloadUrl } from './updater';
import {
  ensureNodeRuntimeShim,
  getToolingStatus,
  getToolPaths,
  installFfmpegPair,
  installYtDlp,
  isFfmpegBundleCurrent,
  updateYtDlpNow,
} from './tooling';
import { deleteDesktopVoice, downloadDesktopVoice, ensureCoreKokoro, listVoicesWithStatus } from './voice-store';
import { downloadWikiImageToProject, searchWikipedia } from './wikipedia';
import {
  bakeMp3SlideshowToMp4,
  bakeMp4WithRightSideCard,
  bakeMp4WithRightSideCards,
  balanceVolumeWholeShow,
  buildCombinedSegmentsRawOutput,
  buildCountdownRawOutput,
  buildLocalClipsRawOutput,
  buildMultiUploadRawOutput,
  buildNativeSilenceMp3,
  buildPhotoTributeRawOutput,
  buildTitleCurtainRawOutput,
  buildUploadRawOutput,
  buildVideoSwapAudioRawOutput,
  buildVisualEnhanceRawOutput,
  buildYouTubeRawOutput,
  exportWholeShowMovie,
  fetchYouTubeMeta,
  isBitmapNonBlank,
  mixVoiceWithSoftMusicMp3,
  probeMediaFile,
  processRecordedVoiceToMp3,
  processRecordedWebcamToMp4,
  resolveYouTubeStreamUrl,
  runPreShowCheck,
} from './youtube-ffmpeg';

// Taskbar & Start Menu / Dock pinning identity (MUST match electron-builder.yml `appId` on Windows
// and `program-builder-desktop.desktop` / `StartupWMClass` on Linux so pinned icons persist after closing!)
const APP_USER_MODEL_ID = 'io.github.ddastoor.programbuilder';
app.setName('Program Builder');
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID);
} else if (process.platform === 'linux') {
  try { (app as any).setDesktopName?.(LINUX_DESKTOP_FILENAME); } catch { /* ignore */ }
  app.commandLine.appendSwitch('class', LINUX_DESKTOP_ID);
  // Auto-detect Wayland vs X11 unless already explicitly supplied by the launcher wrapper or user
  const hasOzoneArg = process.argv.some((a) => a.startsWith('--ozone-platform'));
  if (!hasOzoneArg && !process.env.PROGRAM_BUILDER_E2E) {
    const disp = detectLinuxDisplaySession(process.env);
    for (const [sw, val] of disp.switches) {
      if (val !== undefined) app.commandLine.appendSwitch(sw, val);
      else app.commandLine.appendSwitch(sw);
    }
  }
}

// Allow isolated test userData override for automated headless Electron E2E tests
if (process.env.PROGRAM_BUILDER_USER_DATA) {
  app.setPath('userData', resolve(process.env.PROGRAM_BUILDER_USER_DATA));
}

// Register custom scheme BEFORE app.whenReady so fetch() & HTML5 Range video/audio seeking work natively!
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'su-local',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

const gotLock = process.env.PROGRAM_BUILDER_NO_SINGLE_LOCK ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWin: BrowserWindow | null = null;
let stageWin: BrowserWindow | null = null;
let powerBlockerId: number | null = null;
const keepAwakeReasons = new Set<string>();
const activeJobs = new Map<string, AbortController>();
let jobSeq = 0;

function newJob(): { jobId: string; controller: AbortController } {
  const jobId = `job_${++jobSeq}_${Date.now().toString(36)}`;
  const controller = new AbortController();
  activeJobs.set(jobId, controller);
  return { jobId, controller };
}

function finishJob(jobId: string): void {
  activeJobs.delete(jobId);
}

function emitProgress(ev: ProgressEvent): void {
  if (mainWin && !mainWin.isDestroyed()) {
    mainWin.webContents.send('pb:progress', ev);
  }
}

function updateSleepBlocker(): void {
  const need = keepAwakeReasons.size > 0 || activeJobs.size > 0;
  if (need && powerBlockerId === null) {
    powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
  } else if (!need && powerBlockerId !== null) {
    if (powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId);
    powerBlockerId = null;
  }
}

function defaultProjectsRoot(): string {
  if (process.env.PROGRAM_BUILDER_PROJECTS_DIR) return resolve(process.env.PROGRAM_BUILDER_PROJECTS_DIR);
  return join(app.getPath('documents'), 'Program Builder');
}

function userDataDir(): string {
  return app.getPath('userData');
}

function modelsDir(): string {
  return join(userDataDir(), 'models');
}

function tutorialsDir(): string {
  return join(userDataDir(), 'tutorials');
}

function getEffectiveTools() {
  const tools = getToolPaths(userDataDir());
  // Allow E2E tests on Linux/CI to point at pre-provisioned system ffmpeg/ffprobe without 180 MB download
  if (process.env.PROGRAM_BUILDER_FFMPEG && !existsSync(tools.ffmpeg)) tools.ffmpeg = process.env.PROGRAM_BUILDER_FFMPEG;
  if (process.env.PROGRAM_BUILDER_FFPROBE && !existsSync(tools.ffprobe)) tools.ffprobe = process.env.PROGRAM_BUILDER_FFPROBE;
  return tools;
}

/**
 * Self-healing runtime guard: if an existing Linux/Windows install still has the older static-glibc
 * FFmpeg 6.1.1 binary (or missing FFmpeg) when a user starts building, seamlessly upgrades to official
 * yt-dlp/FFmpeg-Builds right before running yt-dlp/FFmpeg so Linux never hits SIGSEGV (code -11)!
 */
async function ensureFfmpegReadyForBuild(jobId: string, signal?: AbortSignal): Promise<void> {
  if (process.env.PROGRAM_BUILDER_E2E === '1' || process.env.PROGRAM_BUILDER_FFMPEG) return;
  if (!isFfmpegBundleCurrent(userDataDir())) {
    await installFfmpegPair(userDataDir(), emitProgress, jobId, signal);
  }
}

function probeSec(absPath: string): number {
  const t = getEffectiveTools();
  if (!existsSync(t.ffprobe)) return 0;
  return probeMediaFile(t.ffprobe, absPath).durationSec;
}

function collectDurationsMap(dir: string, project: ProgramProject): Map<string, number> {
  const map = new Map<string, number>();
  for (const it of project.items) {
    if (it.kind === 'pause') { map.set(it.id, it.pauseSeconds); continue; }
    if (it.diskFile && existsSync(join(dir, it.diskFile))) {
      map.set(it.id, probeSec(join(dir, it.diskFile)));
    }
  }
  return map;
}

function mimeForExt(p: string): string {
  const ext = extname(p).toLowerCase();
  const map: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.wasm': 'application/wasm',
    '.ttf': 'font/ttf',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ico': 'image/x-icon',
    '.mp3': 'audio/mpeg',
    '.mp4': 'video/mp4',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.onnx': 'application/octet-stream',
    '.bin': 'application/octet-stream',
    '.json': 'application/json',
    '.pdf': 'application/pdf',
  };
  return map[ext] || 'application/octet-stream';
}

function serveStaticAppAsset(absPath: string): Response {
  if (!existsSync(absPath)) return new Response('Not found', { status: 404 });
  const data = readFileSync(absPath);
  return new Response(new Uint8Array(data), {
    status: 200,
    headers: {
      'Content-Type': mimeForExt(absPath),
      'Content-Length': String(data.byteLength),
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    },
  });
}

function fromBase64Url(s: string): string {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
}

function serveFileWithRange(req: Request, absPath: string): Response {
  if (!existsSync(absPath)) return new Response('Not found', { status: 404 });
  const st = statSync(absPath);
  const size = st.size;
  const contentType = mimeForExt(absPath);
  const rangeHeader = req.headers.get('range');

  if (rangeHeader) {
    const m = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
      if (start <= end && start < size) {
        const nodeStream = createReadStream(absPath, { start, end });
        return new Response(Readable.toWeb(nodeStream) as ReadableStream, {
          status: 206,
          headers: {
            'Content-Type': contentType,
            'Accept-Ranges': 'bytes',
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Content-Length': String(end - start + 1),
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-cache',
          },
        });
      }
    }
  }

  const nodeStream = createReadStream(absPath);
  return new Response(Readable.toWeb(nodeStream) as ReadableStream, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(size),
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-cache',
    },
  });
}

// ------------------------------------------------------------------ Offscreen Card PNG & PDF / Print Helpers

async function captureHtmlWindowToPng(
  tmpHtml: string,
  width: number,
  height: number,
  useOffscreen: boolean,
): Promise<{ png: Buffer; nonBlank: boolean }> {
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    enableLargerThanScreen: true,
    paintWhenInitiallyHidden: true,
    backgroundColor: '#10203a',
    webPreferences: {
      offscreen: useOffscreen,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  try {
    const paintHolder: { img: Electron.NativeImage | null } = { img: null };
    if (useOffscreen) {
      win.webContents.setFrameRate(60);
      win.webContents.on('paint', (_ev, _dirty, image) => {
        if (image && !image.isEmpty()) paintHolder.img = image;
      });
    }
    await win.loadFile(tmpHtml);

    // Wait explicitly for webfonts, every embedded <img> (including large Wikipedia/camera data URIs)
    // to finish loading & decoding, and two full Chromium compositor animation frames!
    await win.webContents.executeJavaScript(`
      (async () => {
        if (document.fonts && document.fonts.ready) {
          await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
        }
        const imgs = Array.from(document.images || []);
        await Promise.all(imgs.map((im) => {
          if (im.complete && im.naturalWidth > 0) {
            return im.decode ? im.decode().catch(() => {}) : Promise.resolve();
          }
          return new Promise((res) => {
            const finish = () => (im.decode ? im.decode().catch(() => {}).finally(res) : res());
            im.addEventListener('load', finish, { once: true });
            im.addEventListener('error', res, { once: true });
            setTimeout(res, 3000);
          });
        }));
        try { ${FIT_DISPLAY_CARD_SCRIPT_SOURCE}; } catch {}
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()
    `).catch(() => {});

    const checkNonBlank = (im: Electron.NativeImage | null): boolean => {
      if (!im || im.isEmpty()) return false;
      const sz = im.getSize();
      if (sz.width < 16 || sz.height < 16) return false;
      return isBitmapNonBlank(im.toBitmap(), sz.width, sz.height);
    };

    let bestImg: Electron.NativeImage | null = null;
    let bestNonBlank = false;
    for (let attempt = 0; attempt < 6; attempt++) {
      if (useOffscreen) win.webContents.invalidate();
      await new Promise((r) => setTimeout(r, attempt === 0 ? 120 : 180));
      const cap = await win.webContents.capturePage({ x: 0, y: 0, width, height });
      const lp = paintHolder.img;
      const capOk = checkNonBlank(cap);
      const paintOk = checkNonBlank(lp);
      if (capOk) {
        bestImg = cap;
        bestNonBlank = true;
        break;
      }
      if (paintOk && lp) {
        bestImg = lp;
        bestNonBlank = true;
        break;
      }
      if (cap && !cap.isEmpty()) bestImg = cap;
      else if (lp && !lp.isEmpty()) bestImg = lp;
    }

    const png = bestImg && !bestImg.isEmpty() ? bestImg.toPNG() : Buffer.alloc(0);
    return { png, nonBlank: bestNonBlank && png.length >= 256 };
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

async function renderHtmlToPng(html: string, width: number, height: number, outPngPath: string): Promise<void> {
  const safeH = Math.max(100, Math.min(3600, Math.round(height)));
  const tmpHtml = join(tmpdir(), `pb-card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`);
  writeFileSync(tmpHtml, html, 'utf8');
  try {
    let res = await captureHtmlWindowToPng(tmpHtml, width, safeH, true);
    if (!res.nonBlank) {
      // Fallback: retry once on a hidden non-offscreen compositor window if GPU offscreen surface returned blank!
      const retry = await captureHtmlWindowToPng(tmpHtml, width, safeH, false);
      if (retry.nonBlank || retry.png.length > res.png.length) res = retry;
    }
    if (!res.png || res.png.length < 256) {
      throw new Error('Could not capture display card image cleanly. Please retry Build Segment.');
    }
    writeFileSync(outPngPath, res.png);
  } finally {
    rmSync(tmpHtml, { force: true });
  }
}

async function renderHtmlToPdfBytes(html: string, paperSize: PaperSize, isBooklet: boolean): Promise<Uint8Array> {
  const win = new BrowserWindow({
    show: false,
    width: 960,
    height: 1200,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  try {
    const tmpHtml = join(tmpdir(), `pb-doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.html`);
    writeFileSync(tmpHtml, html, 'utf8');
    try {
      await win.loadFile(tmpHtml);
      await new Promise((r) => setTimeout(r, 150));
      const rawPdf = await win.webContents.printToPDF({
        printBackground: true,
        preferCSSPageSize: true,
        pageSize: isBooklet ? (paperSize === 'Letter' ? { width: 5.5, height: 8.5 } : 'A5') : paperSize,
      });
      if (isBooklet) return await imposeBookletPdf(new Uint8Array(rawPdf), paperSize);
      return new Uint8Array(rawPdf);
    } finally {
      rmSync(tmpHtml, { force: true });
    }
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

function buildPrintableHtmlForKind(
  dir: string,
  project: ProgramProject,
  kind: 'handout' | 'attendance' | 'cue-sheet' | 'quick-guide' | 'repertoire',
  opts?: { layout?: HandoutLayout; paperSize?: PaperSize },
): { html: string; isBooklet: boolean; paperSize: PaperSize; defaultPdfName: string } {
  const paperSize: PaperSize = opts?.paperSize || project?.notes?.paperSize || 'A4';
  const layout: HandoutLayout = opts?.layout || project?.notes?.layout || 'standard';
  if (kind === 'repertoire') {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return {
      html: renderRepertoireArchiveHtml(buildRepertoireArchive(settings), paperSize),
      isBooklet: false,
      paperSize,
      defaultPdfName: 'My_Repertoire_Archive.pdf',
    };
  }
  const durations = collectDurationsMap(dir, project);
  const resolveImageUrl = (relFile: string) => {
    const full = join(dir, DATA_DIR, 'notes_images', basename(relFile));
    if (!existsSync(full)) return '';
    const b64 = readFileSync(full).toString('base64');
    return `data:${mimeForExt(full)};base64,${b64}`;
  };

  if (kind === 'attendance') {
    return {
      html: renderAttendanceSheetHtml(project, paperSize),
      isBooklet: false,
      paperSize,
      defaultPdfName: 'Attendance_Sheet.pdf',
    };
  }
  if (kind === 'cue-sheet') {
    return {
      html: renderPresenterCueSheetHtml(project, durations, paperSize),
      isBooklet: false,
      paperSize,
      defaultPdfName: 'Presenter_Cue_Sheet.pdf',
    };
  }
  if (kind === 'quick-guide') {
    return {
      html: renderQuickGuideHtml(),
      isBooklet: false,
      paperSize: 'A4',
      defaultPdfName: 'Program_Builder_Quick_Guide.pdf',
    };
  }
  return {
    html: renderProgramHandoutHtml(project, { layout, paperSize, durations, resolveImageUrl }),
    isBooklet: layout === 'booklet',
    paperSize,
    defaultPdfName: 'Program_Notes.pdf',
  };
}

/** Applies or clears Colorful Display Cards on an item's built output (keeping untouched raw media in `_program_data/raw_outputs/`!). */
function targetOutputRelPath(
  project: ProgramProject,
  itemId: string,
  ext: 'mp3' | 'mp4',
): { relPath: string; serialLabel: string } {
  const hidden = getBuildingBlockSourceIds(project.items);
  if (hidden.has(itemId)) {
    return { relPath: `${DATA_DIR}/sources/${itemId}.${ext}`, serialLabel: 'SRC' };
  }
  const plan = computeContiguousSerialPlan(project.items, true).get(itemId);
  return {
    relPath: plan ? plan.fileName : `${itemId}.${ext}`,
    serialLabel: plan ? plan.serialLabel : '01',
  };
}

async function finalizeBuiltRawItem(
  dir: string,
  project: ProgramProject,
  itemId: string,
  rawPath: string,
  ext: 'mp3' | 'mp4',
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<void> {
  const it = project.items.find((x) => x.id === itemId);
  if (!it) return;
  const allowCards = supportsOnScreenDisplayCards(it);
  const hasCards = allowCards && (it.displayCards?.length || 0) > 0;
  // MP3 segments with Display Cards bake into universal 1080p MP4s; MP4 segments stay fast full-screen
  // video on Build Segment (live sliding multi-card slideshow plays in Concert Mode; Movie & USB export ask whether to bake!).
  const needsComposite = it.kind === 'mp3' && hasCards;
  if (needsComposite) {
    await compositeDisplayCardsForItem(dir, project, itemId, emit, jobId, signal);
  } else {
    const out = targetOutputRelPath(project, itemId, ext);
    const outAbs = join(dir, out.relPath);
    mkdirSync(resolve(outAbs, '..'), { recursive: true });
    if (it.diskFile && it.diskFile !== out.relPath) rmSync(join(dir, it.diskFile), { force: true });
    copyFileSync(rawPath, outAbs);
    it.diskFile = out.relPath;
    reconcileSerialFilesOnDisk(dir, project);
  }
}

async function compositeDisplayCardsForItem(
  dir: string,
  project: ProgramProject,
  itemId: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<void> {
  const it = project.items.find((x) => x.id === itemId);
  if (!it || !isPlayableKind(it.kind)) return;
  const tools = getEffectiveTools();
  const desiredExt = effectiveOutputExt(it, true);
  const target = targetOutputRelPath(project, itemId, desiredExt);
  const finalPath = join(dir, target.relPath);
  mkdirSync(resolve(finalPath, '..'), { recursive: true });

  const allowCards = supportsOnScreenDisplayCards(it);
  const cards = allowCards
    ? (it.displayCards || []).filter((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile))
    : [];
  const rawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${itemId}.mp3`);
  const rawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${itemId}.mp4`);

  const resolveCardImgDataUri = (imgFile?: string): string | undefined => {
    if (!imgFile) return undefined;
    const full = join(dir, DATA_DIR, 'card_images', basename(imgFile));
    if (!existsSync(full)) return undefined;
    return `data:${mimeForExt(full)};base64,${readFileSync(full).toString('base64')}`;
  };

  if (it.kind === 'mp3') {
    if (!existsSync(rawMp3)) {
      if (it.diskFile && extname(it.diskFile).toLowerCase() === '.mp3' && existsSync(join(dir, it.diskFile))) {
        copyFileSync(join(dir, it.diskFile), rawMp3);
      } else {
        throw new Error('Build or create the audio for this panel before applying display cards.');
      }
    }
    if (!cards.length) {
      // Zero cards -> plain .mp3 restored instantaneously from raw_outputs!
      if (it.diskFile && it.diskFile !== target.relPath) rmSync(join(dir, it.diskFile), { force: true });
      copyFileSync(rawMp3, finalPath);
      it.diskFile = target.relPath;
      reconcileSerialFilesOnDisk(dir, project);
      return;
    }

    // 1+ cards on MP3 -> render crisp 1920x1080 PNGs and bake universal MP4 slideshow!
    const audioDur = probeMediaFile(tools.ffprobe, rawMp3).durationSec || 10;
    const schedule = computeCardSlideSchedule(cards, audioDur, it.cardAdvanceMode || 'auto');
    const workDir = mkdtempSync(join(tmpdir(), 'pb-cards-'));
    try {
      const slidePngs: Array<{ pngPath: string; durationSec: number }> = [];
      for (let i = 0; i < schedule.length; i++) {
        emit({
          jobId,
          kind: 'ffmpeg',
          title: `Preparing display cards for "${it.title}"`,
          detail: `Rendering card ${i + 1} of ${schedule.length}…`,
          pct: Math.round(((i + 1) / (schedule.length + 2)) * 35),
          cancellable: true,
        });
        const pngPath = join(workDir, `card_${i}.png`);
        const html = renderDisplayCardDocument(schedule[i].card, {
          mode: 'fullscreen',
          programTitle: project.title,
          itemTitle: it.title,
          artist: it.artist,
          serialLabel: target.serialLabel,
          slideIndex: i,
          slideTotal: schedule.length,
          imageSrc: resolveCardImgDataUri(schedule[i].card.imageFile),
        });
        await renderHtmlToPng(html, 1920, 1080, pngPath);
        slidePngs.push({ pngPath, durationSec: schedule[i].durationSec });
      }

      if (it.diskFile && it.diskFile !== target.relPath) rmSync(join(dir, it.diskFile), { force: true });
      await bakeMp3SlideshowToMp4(tools, rawMp3, slidePngs, finalPath, emit, jobId, it.title, signal);
      it.diskFile = target.relPath;
      reconcileSerialFilesOnDisk(dir, project);
    } finally {
      rmSync(workDir, { recursive: true, force: true });
    }
    return;
  }

  if (it.kind === 'mp4') {
    if (!existsSync(rawMp4)) {
      if (it.diskFile && existsSync(join(dir, it.diskFile))) {
        copyFileSync(join(dir, it.diskFile), rawMp4);
      } else {
        throw new Error('Build or upload the video for this panel before adding a side card.');
      }
    }
    // Keep segment's numbered .mp4 as crisp full-screen video (instant <50ms build; Concert Mode renders
    // the live sliding right-hand slideshow, and Movie/USB export explicitly asks whether to bake side cards!).
    if (it.diskFile && it.diskFile !== target.relPath) rmSync(join(dir, it.diskFile), { force: true });
    copyFileSync(rawMp4, finalPath);
    it.diskFile = target.relPath;
    reconcileSerialFilesOnDisk(dir, project);
    return;
  }
}

/** Renders 1..N evenly-spread right-hand side cards for a video segment and bakes them into `outMp4Path` for Delivery exports. */
async function renderAndBakeVideoSideCardsForExport(
  dir: string,
  project: ProgramProject,
  it: ProgramItem,
  serialLabel: string,
  outMp4Path: string,
  dims: { leftW: number; rightW: number; height: number },
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (it.kind !== 'mp4' || !supportsOnScreenDisplayCards(it)) return false;
  const cards = (it.displayCards || []).filter((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile));
  if (!cards.length) return false;

  const rawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp4`);
  const srcVideo = existsSync(rawMp4) ? rawMp4 : (it.diskFile && existsSync(join(dir, it.diskFile)) ? join(dir, it.diskFile) : '');
  if (!srcVideo) return false;

  const tools = getEffectiveTools();
  const videoDur = Math.max(1, probeMediaFile(tools.ffprobe, srcVideo).durationSec || 10);
  const schedule = computeCardSlideSchedule(cards, videoDur, 'auto');
  const resolveCardImgDataUri = (imgFile?: string): string | undefined => {
    if (!imgFile) return undefined;
    const full = join(dir, DATA_DIR, 'card_images', basename(imgFile));
    if (!existsSync(full)) return undefined;
    return `data:${mimeForExt(full)};base64,${readFileSync(full).toString('base64')}`;
  };

  const workDir = mkdtempSync(join(tmpdir(), 'pb-export-sidecards-'));
  try {
    const slidePngs: Array<{ pngPath: string; durationSec: number }> = [];
    for (let i = 0; i < schedule.length; i++) {
      if (signal?.aborted) throw new Error('Export cancelled.');
      emit({
        jobId,
        kind: 'ffmpeg',
        title: `Preparing side cards for "${it.title}"`,
        detail: `Rendering side card ${i + 1} of ${schedule.length}…`,
        pct: Math.round(((i + 1) / (schedule.length + 2)) * 25),
        cancellable: true,
      });
      const pngPath = join(workDir, `sidecard_${i}.png`);
      const html = renderDisplayCardDocument(schedule[i].card, {
        mode: 'sidepane',
        programTitle: project.title,
        itemTitle: it.title,
        artist: it.artist,
        serialLabel,
        slideIndex: i,
        slideTotal: schedule.length,
        imageSrc: resolveCardImgDataUri(schedule[i].card.imageFile),
      });
      await renderHtmlToPng(html, 576, 1080, pngPath);
      slidePngs.push({ pngPath, durationSec: schedule[i].durationSec });
    }
    await bakeMp4WithRightSideCards(tools, srcVideo, slidePngs, outMp4Path, emit, jobId, it.title, signal, dims);
    return true;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

// ------------------------------------------------------------------ Removable USB Drive Detection

function detectRemovableDrives(): RemovableDrive[] {
  const drives: RemovableDrive[] = [];
  if (process.platform === 'win32') {
    try {
      const out = execSync(
        'powershell -NoProfile -Command "Get-CimInstance Win32_LogicalDisk -Filter \'DriveType=2\' | Select-Object DeviceID,VolumeName,FreeSpace | ConvertTo-Json -Compress"',
        { encoding: 'utf8', timeout: 5000, windowsHide: true },
      ).trim();
      if (out) {
        const arr = JSON.parse(out);
        const list = Array.isArray(arr) ? arr : [arr];
        for (const d of list) {
          if (d?.DeviceID) {
            drives.push({
              path: `${d.DeviceID}\\`,
              label: `${d.VolumeName || 'USB Drive'} (${d.DeviceID})`,
              freeBytes: Number(d.FreeSpace || 0) || undefined,
            });
          }
        }
      }
    } catch { /* fallback to folder picker */ }
  } else {
    const user = process.env.USER || '';
    for (const root of [`/media/${user}`, `/run/media/${user}`, '/media', '/mnt']) {
      if (!existsSync(root)) continue;
      try {
        for (const ent of readdirSync(root, { withFileTypes: true })) {
          if (ent.isDirectory()) {
            const p = join(root, ent.name);
            if (!drives.some((x) => x.path === p)) drives.push({ path: p, label: `USB / Drive: ${ent.name}` });
          }
        }
      } catch { /* ignore */ }
    }
  }
  return drives;
}

// ------------------------------------------------------------------ Google Drive & Phone Remote Singletons

function createOsSecretCodec(): SecretCodec {
  return {
    encrypt(plain: string) {
      if (safeStorage.isEncryptionAvailable()) {
        return 'enc:' + safeStorage.encryptString(plain).toString('base64');
      }
      return 'b64:' + Buffer.from(plain, 'utf8').toString('base64');
    },
    decrypt(cipher: string) {
      if (cipher.startsWith('enc:') && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(cipher.slice(4), 'base64'));
      }
      if (cipher.startsWith('b64:')) return Buffer.from(cipher.slice(4), 'base64').toString('utf8');
      return Buffer.from(cipher, 'base64').toString('utf8');
    },
  };
}

function compressCardImageForRelay(filePath: string): Buffer | null {
  try {
    if (!existsSync(filePath)) return null;
    const img = nativeImage.createFromPath(filePath);
    if (!img.isEmpty()) {
      const sz = img.getSize();
      const maxDim = 960;
      const resized = sz.width > maxDim || sz.height > maxDim
        ? (sz.width >= sz.height ? img.resize({ width: maxDim }) : img.resize({ height: maxDim }))
        : img;
      const q74 = resized.toJPEG(74);
      if (q74.length > 0 && q74.length <= 260 * 1024) return q74;
      const q52 = resized.toJPEG(52);
      if (q52.length > 0 && q52.length <= 280 * 1024) return q52;
      const small = resized.resize({ width: Math.min(640, resized.getSize().width) }).toJPEG(52);
      if (small.length > 0 && small.length <= 280 * 1024) return small;
    }
    const raw = readFileSync(filePath);
    return raw.length >= 12 && raw.length <= 280 * 1024 ? raw : null;
  } catch {
    return null;
  }
}

let gdrive: GDriveSyncService | null = null;
const concertRelay = new ConcertRelayClient({
  userDataDir,
  defaultProjectsRoot,
  secretCodec: createOsSecretCodec(),
  compressImage: compressCardImageForRelay,
  onStatus(status) {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('pb:relayStatus', status);
  },
  onCommand(cmd) {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('pb:relayCmd', cmd);
  },
});

function getGDrive(): GDriveSyncService {
  if (!gdrive) {
    gdrive = new GDriveSyncService({
      userDataDir: userDataDir(),
      secretCodec: createOsSecretCodec(),
      openBrowser: (url) => { void shell.openExternal(url); },
    });
  }
  return gdrive;
}

// ------------------------------------------------------------------ Window Creation & App Lifecycle

function rendererHtmlPath(file: 'index.html' | 'stage.html'): string {
  return join(app.getAppPath(), 'dist-renderer', file);
}

function createMainWindow(): void {
  const preloadPath = join(__dirname, 'preload.cjs');
  const iconFile = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const iconCandidates = [
    join(app.getAppPath(), 'build', iconFile),
    join(process.resourcesPath || '', 'build', iconFile),
    join(resolve(__dirname, '..'), 'build', iconFile),
  ];
  const iconPath = iconCandidates.find((p) => existsSync(p));
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const initWidth = Math.max(820, Math.min(1480, Math.round(workArea.width * 0.92)));
  const initHeight = Math.max(580, Math.min(940, Math.round(workArea.height * 0.92)));
  mainWin = new BrowserWindow({
    width: initWidth,
    height: initHeight,
    minWidth: 800,
    minHeight: 560,
    title: 'Program Builder',
    backgroundColor: '#fbf7ef',
    icon: iconPath,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  // Explicitly bind Windows Taskbar relaunch command, icon & AppUserModelId so pinning from Start Menu
  // or the running Taskbar icon persists permanently after closing the app and across upgrades!
  if (process.platform === 'win32' && typeof (mainWin as any).setAppDetails === 'function') {
    try {
      (mainWin as any).setAppDetails({
        appId: APP_USER_MODEL_ID,
        appIconPath: process.execPath,
        appIconIndex: 0,
        relaunchCommand: `"${process.execPath}"`,
        relaunchDisplayName: 'Program Builder',
      });
    } catch { /* non-fatal on dev electron */ }
  }

  mainWin.setMenuBarVisibility(false);
  mainWin.on('enter-full-screen', () => {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('pb:concertFullScreenChanged', true);
    }
  });
  mainWin.on('leave-full-screen', () => {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('pb:concertFullScreenChanged', false);
    }
  });
  // Auto-maximize cleanly on compact 720p/768p or high-DPI laptops so Dad gets full breathing room
  if (!process.env.PROGRAM_BUILDER_E2E && (workArea.width <= 1280 || workArea.height <= 760)) {
    mainWin.maximize();
  }

  // Confirm gently before closing while a download/encode/sync is still active
  mainWin.on('close', (e) => {
    if (activeJobs.size > 0 && !process.env.PROGRAM_BUILDER_E2E) {
      const choice = dialog.showMessageBoxSync(mainWin!, {
        type: 'question',
        buttons: ['Keep App Open', 'Stop & Close'],
        defaultId: 0,
        cancelId: 0,
        title: 'A task is still finishing',
        message: 'A download or video build is still running.',
        detail: 'Closing right now will stop it. Are you sure you want to close Program Builder?',
      });
      if (choice === 0) {
        e.preventDefault();
        return;
      }
      for (const ac of activeJobs.values()) ac.abort();
    }
    if (stageWin && !stageWin.isDestroyed()) stageWin.close();
    concertRelay.disconnectHost();
  });

  void mainWin.loadURL('su-local://app/index.html');
}

app.on('second-instance', () => {
  if (mainWin && !mainWin.isDestroyed()) {
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.show();
    mainWin.focus();
  }
});

app.whenReady().then(() => {
  // Custom local file protocol with HTTP Range seeking + same-origin renderer asset serving (fixes file:// Worker/WASM!)
  protocol.handle('su-local', (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'app') {
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
      if (rel.startsWith('models/')) {
        const root = resolve(modelsDir());
        const target = resolve(join(root, rel.slice('models/'.length)));
        if (!target.startsWith(root)) return new Response('Forbidden', { status: 403 });
        return serveFileWithRange(req, target);
      }
      const distRoot = resolve(join(app.getAppPath(), 'dist-renderer'));
      const target = resolve(join(distRoot, rel));
      if (!target.startsWith(distRoot)) return new Response('Forbidden', { status: 403 });
      return serveStaticAppAsset(target);
    }
    if (u.hostname === 'tutorials') {
      const file = basename(decodeURIComponent(u.pathname).replace(/^\/+/, ''));
      if (!file || !/^[A-Za-z0-9._-]+\.mp4$/i.test(file)) return new Response('Bad Request', { status: 400 });
      const root = resolve(tutorialsDir());
      const target = resolve(join(root, file));
      if (!target.startsWith(root)) return new Response('Forbidden', { status: 403 });
      return serveFileWithRange(req, target);
    }
    if (u.hostname === 'project') {
      const parts = u.pathname.replace(/^\/+/, '').split('/');
      const dirB64 = parts.shift() || '';
      const rel = parts.map(decodeURIComponent).join('/');
      if (!dirB64 || !rel) return new Response('Bad Request', { status: 400 });
      const projDir = resolve(fromBase64Url(dirB64));
      const target = resolve(join(projDir, rel));
      if (!target.startsWith(projDir)) return new Response('Forbidden', { status: 403 });
      return serveFileWithRange(req, target);
    }
    return new Response('Not found', { status: 404 });
  });

  // Supply clean Referer ONLY on the top-level embedded YouTube IFrame document load (never on YouTube's
  // internal /youtubei/ API XHRs, which reject foreign Origin/Referer with HTTP 403!).
  // Allow microphone recording ONLY from our own same-origin desktop app (never external iframes!)
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL() || '';
    if (permission === 'media' && url.startsWith('su-local://app/')) {
      callback(true);
      return;
    }
    callback(false);
  });

  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube.com/embed/*', 'https://www.youtube-nocookie.com/embed/*'], types: ['subFrame'] },
    (details, callback) => {
      details.requestHeaders['Referer'] = 'https://ddastoor.github.io/';
      callback({ requestHeaders: details.requestHeaders });
    },
  );

  registerIpcHandlers();
  createMainWindow();

  // Keep Linux taskbar pinning reliable across both .AppImage (persistent real path) and .deb (cleans stale overrides)
  if (process.platform === 'linux' && !process.env.PROGRAM_BUILDER_E2E) {
    try {
      const iconSrc = [
        join(app.getAppPath(), 'build', 'icon.png'),
        join(process.resourcesPath || '', 'build', 'icon.png'),
        join(resolve(__dirname, '..'), 'build', 'icon.png'),
      ].find((p) => existsSync(p));
      syncLinuxDesktopIntegration({ iconSourcePath: iconSrc });
    } catch { /* non-fatal */ }
  }

  // Optional quiet background yt-dlp check on startup (skipped in E2E)
  const settings = loadSettings(userDataDir(), defaultProjectsRoot());
  if (settings.autoUpdateYtDlp && !process.env.PROGRAM_BUILDER_E2E) {
    const st = getToolingStatus(userDataDir());
    if (st.ytDlpInstalled) {
      setTimeout(() => {
        const { jobId, controller } = newJob();
        updateYtDlpNow(userDataDir(), emitProgress, jobId, controller.signal)
          .catch(() => {})
          .finally(() => finishJob(jobId));
      }, 6000);
    }
  }
});

app.on('window-all-closed', () => {
  concertRelay.disconnectHost();
  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
    powerSaveBlocker.stop(powerBlockerId);
  }
  app.quit();
});

// ------------------------------------------------------------------ IPC Handlers

function registerIpcHandlers(): void {
  ipcMain.on('pb:appVersionSync', (e) => { e.returnValue = app.getVersion(); });

  ipcMain.handle('pb:cancelJob', (_e, jobId: string) => {
    const ac = activeJobs.get(jobId);
    if (ac) { ac.abort(); activeJobs.delete(jobId); updateSleepBlocker(); }
  });

  // ---- Tooling & First-Run Setup ----
  ipcMain.handle('pb:getToolingStatus', () => {
    const st = getToolingStatus(userDataDir());
    if (process.env.PROGRAM_BUILDER_E2E_READY === '1') {
      return { ...st, ready: true, missing: [], ffmpegInstalled: true, ffprobeInstalled: true, ytDlpInstalled: true, kokoroInstalled: true };
    }
    return st;
  });

  ipcMain.handle('pb:runFirstRunSetup', async () => {
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const st = getToolingStatus(userDataDir());
      if (!st.ytDlpInstalled) await installYtDlp(userDataDir(), emitProgress, jobId, controller.signal);
      if (!st.ffmpegInstalled || !st.ffprobeInstalled) await installFfmpegPair(userDataDir(), emitProgress, jobId, controller.signal);
      if (!st.kokoroInstalled) await ensureCoreKokoro(modelsDir(), emitProgress, jobId, controller.signal);
      ensureNodeRuntimeShim(userDataDir());
      emitProgress({ jobId, kind: 'setup', title: 'Studio is ready!', detail: 'All tools and starter voices are installed on your computer.', pct: 100, done: true });
      return getToolingStatus(userDataDir());
    } catch (err: any) {
      emitProgress({ jobId, kind: 'setup', title: 'Studio setup stopped', detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:updateYtDlp', async () => {
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      return await updateYtDlpNow(userDataDir(), emitProgress, jobId, controller.signal);
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:openToolsFolder', async () => {
    mkdirSync(userDataDir(), { recursive: true });
    await shell.openPath(userDataDir());
  });

  ipcMain.handle('pb:openExternalUrl', async (_e, url: string) => {
    if (/^https?:\/\//i.test(url)) await shell.openExternal(url);
  });

  ipcMain.handle('pb:writeClipboardText', (_e, text: string) => {
    clipboard.writeText(String(text || ''));
  });

  ipcMain.handle('pb:checkAppUpdate', async (): Promise<AppUpdateInfo> => {
    const cur = app.getVersion();
    const latestJsonUrl = String(process.env.PB_DESKTOP_LATEST_URL || DEFAULT_LATEST_JSON_URL).trim();
    return checkLatestAppUpdate({
      currentVersion: cur,
      platform: process.platform,
      execPath: process.execPath,
      env: process.env,
      latestJsonUrl,
      fetchJsonImpl: async (url, headers, signal) => {
        const resp = await net.fetch(url, {
          headers,
          cache: 'no-store',
          redirect: 'follow',
          signal,
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return (await resp.json()) as { version?: string };
      },
      fallbackFetchJsonImpl: (url, headers, signal) => fetchJson<{ version?: string }>(url, headers, signal),
    });
  });

  ipcMain.handle('pb:getAboutInfo', async (_e, forceRefresh = false): Promise<AboutAppInfo> => {
    const commitHash = typeof __PB_COMMIT_HASH__ !== 'undefined' ? __PB_COMMIT_HASH__ : 'dev';
    const commitShort = typeof __PB_COMMIT_SHORT__ !== 'undefined' ? __PB_COMMIT_SHORT__ : commitHash.slice(0, 7);
    const buildDate = typeof __PB_BUILD_DATE__ !== 'undefined' ? __PB_BUILD_DATE__ : new Date().toISOString();
    const tooling = getToolingStatus(userDataDir());
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const cachePath = join(userDataDir(), 'about-releases-cache.json');

    let cachedReleases: AboutReleaseEntry[] = [];
    let cacheFresh = false;
    try {
      if (existsSync(cachePath)) {
        const parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
        if (Array.isArray(parsed?.releases)) {
          cachedReleases = parsed.releases;
          const ageMs = Date.now() - (Number(parsed.fetchedAt) || 0);
          cacheFresh = !forceRefresh && ageMs < 5 * 60 * 1000 && cachedReleases.length > 0;
        }
      }
    } catch { /* ignore corrupted cache */ }

    const baseInfo: Omit<AboutAppInfo, 'releases' | 'releasesSource' | 'releasesError'> = {
      appVersion: app.getVersion(),
      commitHash,
      commitShort,
      buildDate,
      platform: process.platform === 'win32' ? 'windows' : 'linux',
      arch: process.arch,
      electronVersion: process.versions.electron || '',
      chromeVersion: process.versions.chrome || '',
      nodeVersion: process.versions.node || '',
      ytDlpVersion: tooling.ytDlpVersion || (tooling.ytDlpInstalled ? 'Installed' : 'Not installed'),
      ffmpegInstalled: Boolean(tooling.ffmpegInstalled && tooling.ffprobeInstalled),
      projectsDir: settings.projectsDir,
      repoUrl: 'https://github.com/ddastoor/superutils',
      downloadPageUrl: 'https://ddastoor.github.io/superutils/#/program',
    };

    if (cacheFresh) {
      return { ...baseInfo, releases: cachedReleases, releasesSource: 'cache' };
    }

    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 8000);
      try {
        const resp = await fetch('https://api.github.com/repos/ddastoor/superutils/releases?per_page=40', {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `ProgramBuilderDesktop/${app.getVersion()}`,
            'Cache-Control': 'no-cache',
          },
          cache: 'no-store',
          signal: ac.signal,
        });
        if (!resp.ok) throw new Error(`GitHub returned HTTP ${resp.status}`);
        const raw = await resp.json();
        const filtered = filterProgramBuilderReleases(Array.isArray(raw) ? raw : []);
        try {
          mkdirSync(userDataDir(), { recursive: true });
          atomicWriteFile(cachePath, Buffer.from(JSON.stringify({ fetchedAt: Date.now(), releases: filtered }, null, 2), 'utf8'));
        } catch { /* non-fatal */ }
        return { ...baseInfo, releases: filtered, releasesSource: 'live' };
      } finally {
        clearTimeout(timer);
      }
    } catch (err: any) {
      if (cachedReleases.length > 0) {
        return { ...baseInfo, releases: cachedReleases, releasesSource: 'cache', releasesError: err?.message || 'Offline' };
      }
      return { ...baseInfo, releases: [], releasesSource: 'offline', releasesError: err?.message || 'Could not reach GitHub right now.' };
    }
  });

  ipcMain.handle('pb:downloadAndInstallAppUpdate', async (_e, requestedUrl?: string, latestVersion?: string) => {
    const defaultUrl = selectUpdateDownloadUrl(process.platform, process.execPath, process.env);
    const url = (requestedUrl || defaultUrl).trim();
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const plan = await downloadAndStageAppUpdate({
        url,
        latestVersion,
        platform: process.platform,
        appImagePath: process.env.APPIMAGE,
        downloadsDir: app.getPath('downloads'),
        tempDir: app.getPath('temp'),
        emit: emitProgress,
        jobId,
        signal: controller.signal,
        fetchImpl: (u, init) => net.fetch(u, init as any),
      });

      if (plan.platform === 'windows') {
        const openErr = await shell.openPath(plan.destPath);
        if (openErr) {
          shell.showItemInFolder(plan.destPath);
          throw new Error(`Downloaded installer, but Windows blocked auto-launch (${openErr}). Opened folder so you can double-click ${basename(plan.destPath)}.`);
        }
        setTimeout(() => app.quit(), 650);
        return {
          launched: true,
          destPath: plan.destPath,
          message: `Installer for Program Builder ${plan.versionLabel} started — closing app to finish updating!`,
        };
      }

      if (plan.platform === 'linux-appimage' && plan.relaunchSelfPath) {
        const child = spawn(plan.relaunchSelfPath, [], {
          detached: true,
          stdio: 'ignore',
          env: { ...process.env },
        });
        child.unref();
        setTimeout(() => app.quit(), 550);
        return {
          launched: true,
          destPath: plan.destPath,
          message: `Updated to Program Builder ${plan.versionLabel} — restarting now!`,
        };
      }

      if (plan.platform === 'linux-deb') {
        const hasPkexec = existsSync('/usr/bin/pkexec') && existsSync('/usr/bin/apt-get');
        if (hasPkexec) {
          const installCode = await new Promise<number>((resolveP) => {
            const p = spawn('/usr/bin/pkexec', ['/usr/bin/apt-get', 'install', '-y', '--reinstall', plan.destPath], {
              stdio: 'ignore',
              env: { ...process.env, DEBIAN_FRONTEND: 'noninteractive' },
            });
            p.on('error', () => resolveP(-1));
            p.on('close', (code) => resolveP(code ?? -1));
          });
          if (installCode === 0) {
            emitProgress({
              jobId,
              kind: 'setup',
              title: `Updated to Program Builder ${plan.versionLabel}!`,
              detail: 'Restarting straight into the new version…',
              pct: 100,
              done: true,
            });
            const launcher = existsSync('/usr/bin/program-builder-desktop')
              ? '/usr/bin/program-builder-desktop'
              : (plan.relaunchSelfPath || process.execPath);
            const child = spawn(launcher, [], { detached: true, stdio: 'ignore', env: { ...process.env } });
            child.unref();
            setTimeout(() => app.quit(), 550);
            return {
              launched: true,
              destPath: plan.destPath,
              message: `Updated to Program Builder ${plan.versionLabel} — restarting now!`,
            };
          }
          // If user dismissed password dialog (126/127) or apt failed, fall back to GUI Software Center / Downloads folder
        }
        const openErr = await shell.openPath(plan.destPath);
        if (openErr) shell.showItemInFolder(plan.destPath);
        emitProgress({
          jobId,
          kind: 'setup',
          title: `Downloaded Program Builder ${plan.versionLabel}!`,
          detail: openErr ? `Saved to ${plan.destPath}` : 'Opened package installer — click Install to finish updating.',
          pct: 100,
          done: true,
        });
        return {
          launched: !openErr,
          destPath: plan.destPath,
          message: openErr
            ? `Downloaded ${basename(plan.destPath)} to your Downloads folder — install with: sudo apt install ./${basename(plan.destPath)}`
            : `Opened ${basename(plan.destPath)} in your package installer to finish updating!`,
        };
      }

      shell.showItemInFolder(plan.destPath);
      return {
        launched: false,
        destPath: plan.destPath,
        message: `Downloaded Program Builder ${plan.versionLabel} to your Downloads folder!`,
      };
    } catch (err: any) {
      emitProgress({
        jobId,
        kind: 'setup',
        title: 'Update did not finish',
        detail: err?.message || '',
        pct: 100,
        done: true,
        error: err?.message || 'Stopped',
      });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  // ---- English-Only Local Voice Store ----
  ipcMain.handle('pb:listVoices', () => listVoicesWithStatus(modelsDir()));
  ipcMain.handle('pb:downloadVoice', async (_e, voiceId: string) => {
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      return await downloadDesktopVoice(modelsDir(), voiceId, emitProgress, jobId, controller.signal);
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });
  ipcMain.handle('pb:deleteVoice', (_e, voiceId: string) => {
    deleteDesktopVoice(modelsDir(), voiceId);
  });

  // ---- Settings & Named Projects Registry ----
  ipcMain.handle('pb:getSettings', () => loadSettings(userDataDir(), defaultProjectsRoot()));
  ipcMain.handle('pb:saveSettings', (_e, patch) => saveSettings(userDataDir(), defaultProjectsRoot(), patch));

  ipcMain.handle('pb:chooseProjectsFolder', async () => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose where your Music Programs are saved',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    saveSettings(userDataDir(), defaultProjectsRoot(), { projectsDir: res.filePaths[0] });
    return res.filePaths[0];
  });

  ipcMain.handle('pb:listProjects', () => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return listProjects(settings);
  });

  ipcMain.handle('pb:createProject', (_e, opts) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const state = createNewProject(settings, opts);
    saveSettings(userDataDir(), defaultProjectsRoot(), { lastProjectDir: state.dir });
    return state;
  });

  const seedLegacyHashesOnLoad = (state: ReturnType<typeof openExistingProject>) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    if (
      seedLegacyBuildHashes(state.project, state.built, {
        pronunciationEnabled: settings.pronunciationEnabled,
        pronunciationRules: settings.pronunciationRules,
      })
    ) {
      return saveExistingProject(state.dir, state.project, undefined, probeSec);
    }
    return state;
  };

  ipcMain.handle('pb:openProject', (_e, dir: string) => {
    const state = seedLegacyHashesOnLoad(openExistingProject(dir, probeSec));
    registerExtraProjectDir(userDataDir(), defaultProjectsRoot(), state.dir);
    return state;
  });

  ipcMain.handle('pb:browseAndOpenProject', async () => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Open any Program Folder on your computer',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const state = seedLegacyHashesOnLoad(openExistingProject(res.filePaths[0], probeSec));
    registerExtraProjectDir(userDataDir(), defaultProjectsRoot(), state.dir);
    return state;
  });

  ipcMain.handle('pb:saveProject', (_e, dir: string, project: ProgramProject, checkpointLabel?: string) => {
    return saveExistingProject(dir, project, checkpointLabel, probeSec);
  });

  ipcMain.handle('pb:renameProjectFolder', (_e, dir: string, newTitle: string, eventDate?: string) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const state = renameProjectFolder(dir, newTitle, eventDate, settings, probeSec);
    registerExtraProjectDir(userDataDir(), defaultProjectsRoot(), state.dir);
    return state;
  });

  ipcMain.handle('pb:duplicateProject', (_e, dir: string, newTitle: string, eventDate: string) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const state = duplicateProject(dir, newTitle, eventDate, settings, probeSec);
    saveSettings(userDataDir(), defaultProjectsRoot(), { lastProjectDir: state.dir });
    return state;
  });

  ipcMain.handle('pb:deleteProject', (_e, dir: string) => {
    if (existsSync(projectJsonPath(dir))) {
      rmSync(dir, { recursive: true, force: true });
    }
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    if (resolve(settings.lastProjectDir || '') === resolve(dir)) {
      saveSettings(userDataDir(), defaultProjectsRoot(), { lastProjectDir: '' });
    }
  });

  ipcMain.handle('pb:restoreCheckpoint', (_e, dir: string, cpId: string) => restoreCheckpoint(dir, cpId, probeSec));
  ipcMain.handle('pb:openProjectFolderInOs', async (_e, dir: string) => { await shell.openPath(dir); });

  ipcMain.handle('pb:exportSuprogramJson', async (_e, dir: string) => {
    const loaded = openExistingProject(dir, probeSec);
    const res = await dialog.showSaveDialog(mainWin!, {
      title: 'Export Portable Program File',
      defaultPath: `${safeFileStem(loaded.project.title, 'My_Program')}.suprogram.json`,
      filters: [{ name: 'SuperUtils Program', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    writeFileSync(res.filePath, serializeProject(loaded.project), 'utf8');
    return res.filePath;
  });

  ipcMain.handle('pb:importSuprogramJson', async () => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Import Portable .suprogram.json File',
      properties: ['openFile'],
      filters: [{ name: 'Program File', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const { project } = parseProject(readFileSync(res.filePaths[0], 'utf8'));
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const created = createNewProject(settings, {
      title: project.title,
      eventDate: project.eventDate || new Date().toISOString().slice(0, 10),
      eventTime: project.eventTime,
      venue: project.venue,
    });
    const saved = saveExistingProject(created.dir, project, 'Imported from .suprogram.json', probeSec);
    saveSettings(userDataDir(), defaultProjectsRoot(), { lastProjectDir: saved.dir });
    return saved;
  });

  // ---- Built Media, Uploads, Undo Trash & Reconcile ----
  ipcMain.handle('pb:saveBuiltItemBytes', async (_e, dir: string, itemId: string, bytes: Uint8Array, ext: 'mp3' | 'mp4', isRaw = true) => {
    const loaded = openExistingProject(dir, probeSec);
    const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as any);
    let state = saveBuiltItemBytes(dir, loaded.project, itemId, buf, ext, isRaw, probeSec);
    // If this MP3 panel has colorful display cards, automatically bake universal slideshow MP4!
    const it = state.project.items.find((x) => x.id === itemId);
    if (it && it.kind === 'mp3' && (it.displayCards?.length || 0) > 0 && isRaw) {
      const { jobId, controller } = newJob();
      try {
        await compositeDisplayCardsForItem(dir, state.project, itemId, emitProgress, jobId, controller.signal);
        atomicWriteFile(projectJsonPath(dir), serializeProject(state.project));
        state = buildLoadedState(dir, state.project, probeSec);
      } finally {
        finishJob(jobId);
      }
    }
    return state;
  });

  ipcMain.handle('pb:saveRecordedVoiceForItem', async (_e, dir: string, project: ProgramProject, itemId: string, audioBytes: Uint8Array, ext = 'webm') => {
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      ensureProgramScaffold(dir);
      const it = project.items.find((x) => x.id === itemId);
      if (!it) throw new Error('Audio segment not found.');
      const buf = audioBytes instanceof Uint8Array ? audioBytes : new Uint8Array(audioBytes as any);
      const safeExt = String(ext || 'webm').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
      const capFile = `${itemId}_recorded_${Date.now().toString(36)}.${safeExt}`;
      const rawCapPath = join(dir, DATA_DIR, 'uploads', capFile);
      writeFileSync(rawCapPath, buf);
      it.uploadedMediaFile = capFile;
      const destRawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${itemId}.mp3`);
      if (it.mp3Source === 'record-music' && it.bgMusicFile) {
        const cleanVoiceTmp = join(dir, DATA_DIR, 'raw_outputs', `${itemId}_voice_tmp.mp3`);
        await processRecordedVoiceToMp3(getEffectiveTools(), rawCapPath, cleanVoiceTmp, it.title, emitProgress, jobId, controller.signal);
        const musAbs = join(dir, DATA_DIR, 'uploads', it.bgMusicFile);
        if (existsSync(musAbs)) {
          await mixVoiceWithSoftMusicMp3(getEffectiveTools(), cleanVoiceTmp, musAbs, destRawMp3, { title: it.title, musicVolume: it.bgMusicVolume, evenVolume: it.audioPolish.evenVolume }, emitProgress, jobId, controller.signal);
        } else {
          copyFileSync(cleanVoiceTmp, destRawMp3);
        }
        rmSync(cleanVoiceTmp, { force: true });
      } else {
        await processRecordedVoiceToMp3(getEffectiveTools(), rawCapPath, destRawMp3, it.title, emitProgress, jobId, controller.signal);
      }
      await finalizeBuiltRawItem(dir, project, itemId, destRawMp3, 'mp3', emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `Saved voice recording for "${it.title}"!`, detail: '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:saveRecordedWebcamForItem', async (_e, dir: string, project: ProgramProject, itemId: string, videoBytes: Uint8Array, ext = 'webm') => {
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      ensureProgramScaffold(dir);
      const it = project.items.find((x) => x.id === itemId);
      if (!it) throw new Error('Video segment not found.');
      const buf = videoBytes instanceof Uint8Array ? videoBytes : new Uint8Array(videoBytes as any);
      const safeExt = String(ext || 'webm').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
      const capFile = `${itemId}_webcam_${Date.now().toString(36)}.${safeExt}`;
      const rawCapPath = join(dir, DATA_DIR, 'uploads', capFile);
      writeFileSync(rawCapPath, buf);
      it.uploadedMediaFile = capFile;
      const destRawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${itemId}.mp4`);
      await processRecordedWebcamToMp4(getEffectiveTools(), rawCapPath, destRawMp4, it.title, emitProgress, jobId, controller.signal);
      await finalizeBuiltRawItem(dir, project, itemId, destRawMp4, 'mp4', emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `Saved webcam video for "${it.title}"!`, detail: '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:pickLobbyMusicForProject', async (_e, dir: string, project: ProgramProject) => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose Soft Lobby Background Music (.mp3 / .wav)',
      properties: ['openFile'],
      filters: [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'ogg'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    ensureProgramScaffold(dir);
    const src = res.filePaths[0];
    const ext = extname(src).toLowerCase() || '.mp3';
    const destName = `lobby_music${ext}`;
    copyFileSync(src, join(dir, DATA_DIR, destName));
    project.lobbyMusicFile = destName;
    project.lobbyMusicEnabled = true;
    if (project.lobbyMusicVolume === undefined) project.lobbyMusicVolume = 0.25;
    atomicWriteFile(projectJsonPath(dir), serializeProject(project));
    return { state: buildLoadedState(dir, project, probeSec), fileName: basename(src) };
  });

  ipcMain.handle('pb:clearLobbyMusicForProject', (_e, dir: string, project: ProgramProject) => {
    if (project.lobbyMusicFile) {
      const p = join(dir, DATA_DIR, basename(project.lobbyMusicFile));
      if (existsSync(p)) rmSync(p, { force: true });
    }
    delete project.lobbyMusicFile;
    project.lobbyMusicEnabled = false;
    atomicWriteFile(projectJsonPath(dir), serializeProject(project));
    return buildLoadedState(dir, project, probeSec);
  });

  ipcMain.handle('pb:chooseDefaultLobbyMusic', async () => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose Default Lobby Background Music (.mp3 / .wav)',
      properties: ['openFile'],
      filters: [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'ogg'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const src = res.filePaths[0];
    const ext = extname(src).toLowerCase() || '.mp3';
    const dest = join(userDataDir(), `default_lobby_music${ext}`);
    copyFileSync(src, dest);
    saveSettings(userDataDir(), defaultProjectsRoot(), { lobbyMusicPath: dest });
    return { path: dest, name: basename(src) };
  });

  ipcMain.handle('pb:clearDefaultLobbyMusic', () => {
    const cur = loadSettings(userDataDir(), defaultProjectsRoot());
    if (cur.lobbyMusicPath && existsSync(cur.lobbyMusicPath) && cur.lobbyMusicPath.startsWith(userDataDir())) {
      try { rmSync(cur.lobbyMusicPath, { force: true }); } catch { /* ignore */ }
    }
    return saveSettings(userDataDir(), defaultProjectsRoot(), { lobbyMusicPath: '' });
  });

  ipcMain.handle('pb:applyDefaultLobbyMusicToProject', (_e, dir: string, project: ProgramProject) => {
    const cur = loadSettings(userDataDir(), defaultProjectsRoot());
    if (!cur.lobbyMusicPath || !existsSync(cur.lobbyMusicPath)) return null;
    ensureProgramScaffold(dir);
    const ext = extname(cur.lobbyMusicPath).toLowerCase() || '.mp3';
    const destName = `lobby_music${ext}`;
    copyFileSync(cur.lobbyMusicPath, join(dir, DATA_DIR, destName));
    project.lobbyMusicFile = destName;
    project.lobbyMusicEnabled = true;
    if (project.lobbyMusicVolume === undefined) project.lobbyMusicVolume = 0.25;
    atomicWriteFile(projectJsonPath(dir), serializeProject(project));
    return buildLoadedState(dir, project, probeSec);
  });

  ipcMain.handle('pb:importUploadedMediaForItem', async (_e, dir: string, itemId: string, kind: 'mp3' | 'mp4' | 'video-extract') => {
    const isVidPick = kind === 'mp4' || kind === 'video-extract';
    const filters = isVidPick
      ? [{ name: 'Video Files', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v'] }]
      : [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'] }];
    const res = await dialog.showOpenDialog(mainWin!, {
      title: kind === 'video-extract'
        ? 'Choose a Video File to Extract Audio (.mp3) From'
        : kind === 'mp4'
          ? 'Choose a Video File from your computer'
          : 'Choose an Audio File from your computer',
      properties: ['openFile'],
      filters,
    });
    if (res.canceled || !res.filePaths[0]) return null;
    ensureProgramScaffold(dir);
    const src = res.filePaths[0];
    const ext = extname(src).toLowerCase() || (isVidPick ? '.mp4' : '.mp3');
    const copiedFile = `${itemId}_${safeFileStem(basename(src, ext), kind, 36)}_${Date.now().toString(36).slice(-4)}${ext}`;
    const dstUpload = join(dir, DATA_DIR, 'uploads', copiedFile);
    copyFileSync(src, dstUpload);

    const loaded = openExistingProject(dir, probeSec);
    const it = loaded.project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    it.uploadedMediaFile = copiedFile;
    if (kind === 'video-extract') {
      it.mp3Source = 'video-extract';
    } else if (kind === 'mp3' && it.kind === 'mp3') {
      it.mp3Source = 'upload';
    } else if (kind === 'mp4' && it.kind === 'mp4' && it.mp4Source !== 'video-swap-audio' && it.mp4Source !== 'audio-scenery' && it.mp4Source !== 'audio-visualizer' && it.mp4Source !== 'audio-lyrics' && it.mp4Source !== 'audio-portrait') {
      it.mp4Source = 'upload';
    }
    if (isLocalClipSegment(it)) {
      it.localClips = [makeLocalClipRow(`${itemId}_lc1`, { file: copiedFile, mode: 'whole' })];
      syncLegacyLocalFieldsFromClips(it);
    }
    delete it.builtRawHash;
    delete it.builtFinalHash;
    atomicWriteFile(projectJsonPath(dir), serializeProject(loaded.project));
    const durationSec = probeSec(dstUpload);
    const state = buildLoadedState(dir, loaded.project, probeSec);
    return { state, copiedFile, durationSec };
  });

  ipcMain.handle('pb:importMultipleMediaForItem', async (_e, dir: string, itemId: string, kind: 'audio' | 'video') => {
    const filters = kind === 'video'
      ? [{ name: 'Video Files', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v'] }]
      : [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'] }];
    const res = await dialog.showOpenDialog(mainWin!, {
      title: kind === 'video' ? 'Choose Video Files to Join Together' : 'Choose Audio Files to Join Together',
      properties: ['openFile', 'multiSelections'],
      filters,
    });
    if (res.canceled || !res.filePaths.length) return null;
    ensureProgramScaffold(dir);
    const loaded = openExistingProject(dir, probeSec);
    const it = loaded.project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const copiedFiles: string[] = [];
    for (let i = 0; i < res.filePaths.length; i++) {
      const src = res.filePaths[i];
      const ext = extname(src).toLowerCase() || (kind === 'video' ? '.mp4' : '.mp3');
      const rel = `${itemId}_m${i}_${safeFileStem(basename(src, ext), kind, 28)}_${Date.now().toString(36).slice(-4)}${ext}`;
      copyFileSync(src, join(dir, DATA_DIR, 'uploads', rel));
      copiedFiles.push(rel);
    }
    const existingClips = getEffectiveLocalClips(it);
    const newRows = copiedFiles.map((rel, i) =>
      makeLocalClipRow(`${itemId}_lc_${Date.now().toString(36).slice(-4)}_${i}`, { file: rel, mode: 'whole' }),
    );
    it.localClips = [...existingClips, ...newRows].slice(0, 40);
    syncLegacyLocalFieldsFromClips(it);
    delete it.builtRawHash;
    delete it.builtFinalHash;
    atomicWriteFile(projectJsonPath(dir), serializeProject(loaded.project));
    return { state: buildLoadedState(dir, loaded.project, probeSec), copiedFiles };
  });

  ipcMain.handle('pb:importExtraAudioForItem', async (_e, dir: string, itemId: string, purpose: 'bg-music' | 'photo-audio' | 'curtain-audio' | 'countdown-music' | 'swap-audio') => {
    const titleMap = {
      'bg-music': 'Choose Soft Background Music (.mp3 / .wav)',
      'photo-audio': 'Choose Background Music / Voice for Photo Tribute (.mp3 / .wav)',
      'curtain-audio': 'Choose Custom Chime / Music for Curtain Card (.mp3 / .wav)',
      'countdown-music': 'Choose Soft Music for Intermission Countdown (.mp3 / .wav)',
      'swap-audio': 'Choose Clean Replacement Audio Track (.mp3 / .wav)',
    };
    const res = await dialog.showOpenDialog(mainWin!, {
      title: titleMap[purpose] || 'Choose Audio File',
      properties: ['openFile'],
      filters: [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    ensureProgramScaffold(dir);
    const src = res.filePaths[0];
    const ext = extname(src).toLowerCase() || '.mp3';
    const copiedFile = `${itemId}_${purpose.replace(/[^a-z]/g, '')}_${safeFileStem(basename(src, ext), 'audio', 28)}_${Date.now().toString(36).slice(-4)}${ext}`;
    const dst = join(dir, DATA_DIR, 'uploads', copiedFile);
    copyFileSync(src, dst);
    const loaded = openExistingProject(dir, probeSec);
    const it = loaded.project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    if (purpose === 'bg-music' || purpose === 'swap-audio') {
      it.bgMusicFile = copiedFile;
    } else if (purpose === 'photo-audio') {
      it.photoAudioFile = copiedFile;
    } else if (purpose === 'curtain-audio') {
      it.curtainCard = { ...(it.curtainCard || { theme: 'oak', headline: it.title, subtitle: '', durationSec: 7, audioMode: 'upload' }), audioMode: 'upload', audioFile: copiedFile };
    } else if (purpose === 'countdown-music') {
      it.countdownConfig = { ...(it.countdownConfig || { theme: 'oak', headline: 'Intermission', subtitle: '', durationSec: 300, endChime: true }), musicFile: copiedFile };
    }
    delete it.builtRawHash;
    delete it.builtFinalHash;
    atomicWriteFile(projectJsonPath(dir), serializeProject(loaded.project));
    return { state: buildLoadedState(dir, loaded.project, probeSec), copiedFile, durationSec: probeSec(dst) };
  });

  ipcMain.handle('pb:importDocxForTtsItem', async (_e, dir: string, itemId: string) => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose a Word Document (.docx) or Text File (.txt) to Read Aloud',
      properties: ['openFile'],
      filters: [{ name: 'Word & Text Documents', extensions: ['docx', 'txt', 'md'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const src = res.filePaths[0];
    const fileName = basename(src);
    const bytes = new Uint8Array(readFileSync(src));
    const html = extractUploadedDocumentToHtml(bytes, fileName);
    ensureProgramScaffold(dir);
    const loaded = openExistingProject(dir, probeSec);
    const it = loaded.project.items.find((x) => x.id === itemId);
    if (it) {
      it.docxSourceFile = fileName;
      it.ttsHtml = html;
      delete it.builtRawHash;
      delete it.builtFinalHash;
      atomicWriteFile(projectJsonPath(dir), serializeProject(loaded.project));
    }
    return { fileName, html };
  });

  ipcMain.handle('pb:stashDeletedItem', (_e, dir: string, itemId: string) => {
    const loaded = openExistingProject(dir, probeSec);
    stashDeletedItem(dir, loaded.project, itemId);
  });

  ipcMain.handle('pb:restoreStashedItem', (_e, dir: string, itemId: string, project: ProgramProject) => {
    return restoreStashedItem(dir, itemId, project, probeSec);
  });

  ipcMain.handle('pb:reconcileSerialFiles', (_e, dir: string, project: ProgramProject) => {
    return saveExistingProject(dir, project, undefined, probeSec);
  });

  // ---- Native YouTube, FFmpeg, Card Baking, Volume Balance & Pre-Show Check ----
  ipcMain.handle('pb:fetchYouTubeMeta', async (_e, url: string) => {
    const { jobId } = newJob();
    emitProgress({ jobId, kind: 'youtube', title: 'Checking YouTube video…', detail: 'Fetching title, thumbnail, and duration', pct: -1 });
    try {
      // Deterministic offline fixture ONLY when running automated Playwright E2E tests
      if (process.env.PROGRAM_BUILDER_E2E === '1') {
        const uStr = String(url || '');
        if (uStr.includes('PB_E2E_CH01')) {
          const mockMeta: YtVideoMeta = {
            id: 'PB_E2E_CH01',
            title: 'Beethoven Symphony No. 5 (Full Concert)',
            channel: 'Classic Symphony Hall',
            durationSec: 1800,
            thumbnailUrl: '',
            url: 'https://www.youtube.com/watch?v=PB_E2E_CH01',
            chapterSource: 'youtube',
            chapters: [
              { title: 'I. Allegro con brio', startSec: 0, endSec: 440 },
              { title: 'II. Andante con moto', startSec: 440, endSec: 1020 },
              { title: 'III. Finale', startSec: 1020, endSec: 1800 },
            ],
          };
          emitProgress({ jobId, kind: 'youtube', title: 'YouTube details loaded!', detail: mockMeta.title, pct: 100, done: true });
          return mockMeta;
        }
        if (uStr.includes('PB_E2E_CH02')) {
          const mockMeta2: YtVideoMeta = {
            id: 'PB_E2E_CH02',
            title: 'Chopin Nocturne Op. 9 No. 2',
            channel: 'Classic Symphony Hall',
            durationSec: 270,
            thumbnailUrl: '',
            url: 'https://www.youtube.com/watch?v=PB_E2E_CH02',
            chapters: [],
          };
          emitProgress({ jobId, kind: 'youtube', title: 'YouTube details loaded!', detail: mockMeta2.title, pct: 100, done: true });
          return mockMeta2;
        }
        if (uStr.includes('PL_PB_E2E_LIST01')) {
          const mockPl: YtVideoMeta = {
            id: 'PL_PB_E2E_LIST01',
            title: 'Mozart Evening Favorites',
            playlistTitle: 'Mozart Evening Favorites',
            playlistId: 'PL_PB_E2E_LIST01',
            isPlaylist: true,
            channel: 'Vienna Concert Archive',
            durationSec: 720,
            thumbnailUrl: '',
            url: 'https://www.youtube.com/playlist?list=PL_PB_E2E_LIST01',
            playlistEntries: [
              { id: 'PB_E2E_PL01', title: 'Eine kleine Nachtmusik', url: 'https://www.youtube.com/watch?v=PB_E2E_PL01', durationSec: 360, channel: 'Vienna Concert Archive' },
              { id: 'PB_E2E_PL02', title: 'Clarinet Concerto Adagio', url: 'https://www.youtube.com/watch?v=PB_E2E_PL02', durationSec: 360, channel: 'Vienna Concert Archive' },
            ],
          };
          emitProgress({ jobId, kind: 'youtube', title: 'YouTube playlist loaded!', detail: mockPl.title, pct: 100, done: true });
          return mockPl;
        }
      }
      const settings = loadSettings(userDataDir(), defaultProjectsRoot());
      const meta = await fetchYouTubeMeta(getEffectiveTools(), url, settings.ytCookiesBrowser);
      emitProgress({ jobId, kind: 'youtube', title: 'YouTube details loaded!', detail: meta.title, pct: 100, done: true });
      return meta;
    } catch (err: any) {
      emitProgress({ jobId, kind: 'youtube', title: 'Could not read YouTube video', detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Failed' });
      throw err;
    } finally {
      finishJob(jobId);
    }
  });

  ipcMain.handle('pb:resolveYouTubeStreamUrl', async (_e, url: string) => {
    const { jobId } = newJob();
    emitProgress({ jobId, kind: 'youtube', title: 'Opening direct video stream…', detail: 'Preparing built-in time picker playback', pct: -1 });
    try {
      const settings = loadSettings(userDataDir(), defaultProjectsRoot());
      const out = await resolveYouTubeStreamUrl(getEffectiveTools(), url, settings.ytCookiesBrowser);
      emitProgress({ jobId, kind: 'youtube', title: 'Video stream ready!', detail: '', pct: 100, done: true });
      return out;
    } catch (err: any) {
      emitProgress({ jobId, kind: 'youtube', title: 'Could not open video stream', detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
    }
  });

  ipcMain.handle('pb:buildYouTubeItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Panel not found.');
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      await ensureFfmpegReadyForBuild(jobId, controller.signal);
      const raw = await buildYouTubeRawOutput(getEffectiveTools(), dir, it, settings.ytCookiesBrowser, emitProgress, jobId, controller.signal);
      if (it.kind === 'mp4' && (it.mp4Source === 'yt-visual' || it.mp4Source === 'yt-visual-chapters')) {
        const vis = await buildVisualEnhanceRawOutput(getEffectiveTools(), dir, project, it, raw.rawPath, renderHtmlToPng, emitProgress, jobId, controller.signal);
        await finalizeBuiltRawItem(dir, project, itemId, vis.rawPath, 'mp4', emitProgress, jobId, controller.signal);
      } else {
        await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, raw.ext, emitProgress, jobId, controller.signal);
      }
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'youtube', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'youtube', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildAudioOrVideoUploadItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Panel not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      await ensureFfmpegReadyForBuild(jobId, controller.signal);
      if (it.kind === 'mp3' && it.mp3Source === 'record-music' && it.uploadedMediaFile) {
        const capAbs = join(dir, DATA_DIR, 'uploads', it.uploadedMediaFile);
        if (!existsSync(capAbs)) throw new Error('Recorded voice capture could not be found.');
        const cleanVoiceTmp = join(dir, DATA_DIR, 'raw_outputs', `${itemId}_voice_tmp.mp3`);
        const destRawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${itemId}.mp3`);
        await processRecordedVoiceToMp3(getEffectiveTools(), capAbs, cleanVoiceTmp, it.title, emitProgress, jobId, controller.signal);
        const musAbs = it.bgMusicFile ? join(dir, DATA_DIR, 'uploads', it.bgMusicFile) : '';
        if (musAbs && existsSync(musAbs)) {
          await mixVoiceWithSoftMusicMp3(getEffectiveTools(), cleanVoiceTmp, musAbs, destRawMp3, { title: it.title, musicVolume: it.bgMusicVolume, evenVolume: it.audioPolish.evenVolume }, emitProgress, jobId, controller.signal);
        } else {
          copyFileSync(cleanVoiceTmp, destRawMp3);
        }
        rmSync(cleanVoiceTmp, { force: true });
        await finalizeBuiltRawItem(dir, project, itemId, destRawMp3, 'mp3', emitProgress, jobId, controller.signal);
      } else {
        const raw = await buildUploadRawOutput(getEffectiveTools(), dir, it, emitProgress, jobId, controller.signal);
        await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, raw.ext, emitProgress, jobId, controller.signal);
      }
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildMultiUploadItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      await ensureFfmpegReadyForBuild(jobId, controller.signal);
      const raw = await buildMultiUploadRawOutput(getEffectiveTools(), dir, it, emitProgress, jobId, controller.signal);
      await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, raw.ext, emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildTtsWithMusicItem', async (_e, dir: string, project: ProgramProject, itemId: string, speechBytes: Uint8Array) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      ensureProgramScaffold(dir);
      const buf = speechBytes instanceof Uint8Array ? speechBytes : new Uint8Array(speechBytes as any);
      const voiceTmp = join(dir, DATA_DIR, 'raw_outputs', `${itemId}_speech_tmp.mp3`);
      const destRawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${itemId}.mp3`);
      writeFileSync(voiceTmp, buf);
      const musAbs = it.bgMusicFile ? join(dir, DATA_DIR, 'uploads', it.bgMusicFile) : '';
      if (musAbs && existsSync(musAbs)) {
        await mixVoiceWithSoftMusicMp3(getEffectiveTools(), voiceTmp, musAbs, destRawMp3, { title: it.title, musicVolume: it.bgMusicVolume, evenVolume: it.audioPolish.evenVolume }, emitProgress, jobId, controller.signal);
      } else {
        copyFileSync(voiceTmp, destRawMp3);
      }
      rmSync(voiceTmp, { force: true });
      await finalizeBuiltRawItem(dir, project, itemId, destRawMp3, 'mp3', emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildTtsPortraitItem', async (_e, dir: string, project: ProgramProject, itemId: string, speechBytes: Uint8Array) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      ensureProgramScaffold(dir);
      const buf = speechBytes instanceof Uint8Array ? speechBytes : new Uint8Array(speechBytes as any);
      const voiceTmp = join(dir, DATA_DIR, 'raw_outputs', `${itemId}_story_speech.mp3`);
      writeFileSync(voiceTmp, buf);
      try {
        const raw = await buildVisualEnhanceRawOutput(getEffectiveTools(), dir, project, it, voiceTmp, renderHtmlToPng, emitProgress, jobId, controller.signal);
        await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, 'mp4', emitProgress, jobId, controller.signal);
      } finally {
        rmSync(voiceTmp, { force: true });
      }
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildPhotoTributeItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const raw = await buildPhotoTributeRawOutput(getEffectiveTools(), dir, project, it, renderHtmlToPng, emitProgress, jobId, controller.signal);
      await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, 'mp4', emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildTitleCurtainItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const raw = await buildTitleCurtainRawOutput(getEffectiveTools(), dir, project, it, renderHtmlToPng, emitProgress, jobId, controller.signal);
      await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, 'mp4', emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildCountdownItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const raw = await buildCountdownRawOutput(getEffectiveTools(), dir, project, it, renderHtmlToPng, emitProgress, jobId, controller.signal);
      await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, 'mp4', emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildVisualEnhanceItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    let tmpAudioMp3 = '';
    try {
      await ensureFfmpegReadyForBuild(jobId, controller.signal);
      const lClips = getEffectiveLocalClips(it).filter((c) => Boolean(c.file));
      if (!lClips.length) {
        throw new Error('Please choose an audio file from your computer first before building.');
      }
      let audioAbs = join(dir, DATA_DIR, 'uploads', lClips[0].file);
      if (lClips.length > 1 || lClips[0].mode !== 'whole') {
        ensureProgramScaffold(dir);
        tmpAudioMp3 = join(dir, DATA_DIR, 'raw_outputs', `${itemId}_vis_audio_tmp.mp3`);
        await buildLocalClipsRawOutput(getEffectiveTools(), dir, it, 'mp3', tmpAudioMp3, emitProgress, jobId, controller.signal);
        audioAbs = tmpAudioMp3;
      }
      const raw = await buildVisualEnhanceRawOutput(getEffectiveTools(), dir, project, it, audioAbs, renderHtmlToPng, emitProgress, jobId, controller.signal);
      await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, 'mp4', emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      if (tmpAudioMp3) rmSync(tmpAudioMp3, { force: true });
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildVideoSwapAudioItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const raw = await buildVideoSwapAudioRawOutput(getEffectiveTools(), dir, it, emitProgress, jobId, controller.signal);
      await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, 'mp4', emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildCombinedSegmentsItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Segment not found.');
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      await ensureFfmpegReadyForBuild(jobId, controller.signal);
      const raw = await buildCombinedSegmentsRawOutput(getEffectiveTools(), dir, project, it, renderHtmlToPng, emitProgress, jobId, controller.signal);
      await finalizeBuiltRawItem(dir, project, itemId, raw.rawPath, raw.ext, emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `"${it.title}" is ready!`, detail: it.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:joinSegmentsStandalone', async (_e, dir: string, project: ProgramProject, opts: JoinSegmentsStandaloneOpts) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const srcIds = (opts?.sourceIds || []).filter((id) => project.items.some((x) => x.id === id));
    if (srcIds.length < 2) throw new Error('Select at least 2 playable segments to join.');
    const srcSet = new Set(srcIds);
    const firstIdx = Math.max(0, project.items.findIndex((x) => srcSet.has(x.id)));
    const orderedSources = srcIds.map((id) => project.items.find((x) => x.id === id)!);
    const ext: 'mp3' | 'mp4' = opts.outputKind === 'mp4' ? 'mp4' : 'mp3';
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      await ensureFfmpegReadyForBuild(jobId, controller.signal);
      const newItem = createItem(ext, project.nextPanelNum++, {
        voiceId: settings.defaultVoiceId,
        speed: settings.defaultSpeed,
        accentWarmth: settings.defaultAccentWarmth,
      });
      newItem.title = (opts.title || (ext === 'mp4' ? 'Joined Video' : 'Joined Audio')).trim().slice(0, 80);
      if (ext === 'mp3') {
        newItem.audioPolish.crossfadeSeconds = Math.max(0, Math.min(3, Number(opts.audioCrossfadeSec) || 0));
        newItem.audioPolish.gapSeconds = Math.max(0, Math.min(10, Number(opts.audioGapSec) || 0));
      } else {
        newItem.videoPolish.transition = opts.videoTransition || 'crossfade';
        newItem.videoPolish.transitionSec = Math.max(0, Math.min(2, Number(opts.videoTransitionSec) ?? 0.5));
      }

      if (!opts.deleteOriginals) {
        // Live-linked DAG mode: keep originals visible & editable, insert live-linked joined segment right at firstIdx!
        if (ext === 'mp3') newItem.mp3Source = 'combine-segments';
        else newItem.mp4Source = 'combine-segments';
        newItem.sourceSegmentIds = [...srcIds];
        newItem.combineHideSources = false;
        project.items.splice(firstIdx, 0, newItem);
        const raw = await buildCombinedSegmentsRawOutput(getEffectiveTools(), dir, project, newItem, renderHtmlToPng, emitProgress, jobId, controller.signal);
        await finalizeBuiltRawItem(dir, project, newItem.id, raw.rawPath, raw.ext, emitProgress, jobId, controller.signal);
        const fp = computeSegmentFingerprints(newItem, { pronunciationEnabled: settings.pronunciationEnabled, pronunciationRules: settings.pronunciationRules }, project.items);
        newItem.builtRawHash = fp.rawHash;
        newItem.builtFinalHash = fp.finalHash;
        const state = saveExistingProject(dir, project, `Joined ${srcIds.length} segments (live-linked)`, probeSec);
        emitProgress({ jobId, kind: 'ffmpeg', title: `Joined "${newItem.title}" ✓`, detail: newItem.diskFile || '', pct: 100, done: true });
        return { state, newItemId: newItem.id };
      }

      // Standalone Delete-Originals mode: stitch via FFmpeg -> save self-contained upload -> delete originals & renumber!
      const tempCombiner = {
        ...newItem,
        mp3Source: 'combine-segments' as const,
        mp4Source: 'combine-segments' as const,
        sourceSegmentIds: [...srcIds],
      };
      const raw = await buildCombinedSegmentsRawOutput(getEffectiveTools(), dir, project, tempCombiner, renderHtmlToPng, emitProgress, jobId, controller.signal);
      ensureProgramScaffold(dir);
      const uploadFile = `${newItem.id}_joined_${safeFileStem(newItem.title, 'Joined', 28)}_${Date.now().toString(36).slice(-4)}.${ext}`;
      copyFileSync(raw.rawPath, join(dir, DATA_DIR, 'uploads', uploadFile));
      if (ext === 'mp3') newItem.mp3Source = 'upload';
      else newItem.mp4Source = 'upload';
      newItem.uploadedMediaFile = uploadFile;
      newItem.localClips = [makeLocalClipRow(`${newItem.id}_lc1`, { file: uploadFile, mode: 'whole' })];
      newItem.joinedFromLabels = orderedSources.map((s) => s.title || s.id);
      syncLegacyLocalFieldsFromClips(newItem);

      // Remove original segments' root disk files cleanly, then replace with standalone newItem at firstIdx!
      for (const orig of orderedSources) {
        if (orig.diskFile) {
          const oldAbs = join(dir, orig.diskFile);
          if (existsSync(oldAbs)) rmSync(oldAbs, { force: true });
        }
      }
      const nextItems = project.items.filter((x) => !srcSet.has(x.id));
      nextItems.splice(Math.min(firstIdx, nextItems.length), 0, newItem);
      project.items = nextItems;

      await finalizeBuiltRawItem(dir, project, newItem.id, raw.rawPath, ext, emitProgress, jobId, controller.signal);
      const fp = computeSegmentFingerprints(newItem, { pronunciationEnabled: settings.pronunciationEnabled, pronunciationRules: settings.pronunciationRules }, project.items);
      newItem.builtRawHash = fp.rawHash;
      newItem.builtFinalHash = fp.finalHash;
      const state = saveExistingProject(dir, project, `Joined ${srcIds.length} segments (replaced originals)`, probeSec);
      emitProgress({ jobId, kind: 'ffmpeg', title: `Joined "${newItem.title}" ✓`, detail: newItem.diskFile || '', pct: 100, done: true });
      return { state, newItemId: newItem.id };
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: 'Could not join selected segments', detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:buildSilenceItem', async (_e, dir: string, project: ProgramProject, itemId: string, seconds: number) => {
    const it = project.items.find((x) => x.id === itemId);
    if (!it) throw new Error('Pause panel not found.');
    const { jobId } = newJob();
    emitProgress({ jobId, kind: 'ffmpeg', title: `Creating ${seconds}s quiet pause…`, detail: it.title, pct: 35 });
    try {
      it.pauseSeconds = seconds;
      ensureProgramScaffold(dir);
      const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${itemId}.mp3`);
      await buildNativeSilenceMp3(getEffectiveTools().ffmpeg, rawPath, seconds);
      const out = targetOutputRelPath(project, itemId, 'mp3');
      const outAbs = join(dir, out.relPath);
      mkdirSync(resolve(outAbs, '..'), { recursive: true });
      emitProgress({ jobId, kind: 'ffmpeg', title: `Saving ${basename(out.relPath)}…`, detail: `${seconds}s silence ready`, pct: 90 });
      copyFileSync(rawPath, outAbs);
      it.diskFile = out.relPath;
      reconcileSerialFilesOnDisk(dir, project);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'ffmpeg', title: `Pause ready (${basename(out.relPath)})`, detail: `${seconds}s silence`, pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped "${it.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
    }
  });

  ipcMain.handle('pb:bakeDisplayCardsForItem', async (_e, dir: string, project: ProgramProject, itemId: string) => {
    saveExistingProject(dir, project, undefined, probeSec);
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      await ensureFfmpegReadyForBuild(jobId, controller.signal);
      await compositeDisplayCardsForItem(dir, project, itemId, emitProgress, jobId, controller.signal);
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      const it = project.items.find((x) => x.id === itemId);
      emitProgress({ jobId, kind: 'ffmpeg', title: `Display cards updated for "${it?.title || 'item'}"`, detail: it?.diskFile || '', pct: 100, done: true });
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: 'Display card update stopped', detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:balanceVolumeWholeShow', async (_e, dir: string, project: ProgramProject) => {
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      await ensureFfmpegReadyForBuild(jobId, controller.signal);
      await balanceVolumeWholeShow(getEffectiveTools(), dir, project, emitProgress, jobId, controller.signal);
      return buildLoadedState(dir, project, probeSec);
    } catch (err: any) {
      emitProgress({ jobId, kind: 'balance', title: 'Volume balancing stopped', detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:runPreShowCheck', (_e, dir: string, project: ProgramProject) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return runPreShowCheck(getEffectiveTools(), dir, project, {
      pronunciationEnabled: settings.pronunciationEnabled,
      pronunciationRules: settings.pronunciationRules,
    });
  });

  ipcMain.handle('pb:finalizeProjectBuild', (_e, dir: string, project: ProgramProject) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const dagOpts = {
      pronunciationEnabled: settings.pronunciationEnabled,
      pronunciationRules: settings.pronunciationRules,
    };
    const { jobId } = newJob();
    emitProgress({ jobId, kind: 'ffmpeg', title: `Finalizing "${project.title}"…`, detail: 'Reconciling numbered files & verifying show readiness', pct: 35 });
    try {
      ensureProgramScaffold(dir);
      reconcileSerialFilesOnDisk(dir, project);
      const report = runPreShowCheck(getEffectiveTools(), dir, project, dagOpts);
      const durations = collectDurationsMap(dir, project);

      // Refresh whole-project derived outputs (Program_Notes.docx + internal playlist & order manifest)
      emitProgress({ jobId, kind: 'ffmpeg', title: `Finalizing "${project.title}"…`, detail: 'Syncing Program_Notes.docx with exact durations', pct: 72 });
      const imgs = new Map<string, Uint8Array>();
      const imgDir = join(dir, DATA_DIR, 'notes_images');
      if (existsSync(imgDir)) {
        for (const f of readdirSync(imgDir)) {
          try { imgs.set(f, new Uint8Array(readFileSync(join(imgDir, f)))); } catch { /* ignore */ }
        }
      }
      atomicWriteFile(join(dir, 'Program_Notes.docx'), buildProgramNotesDocx(project, { durations, images: imgs }));
      atomicWriteFile(join(dir, DATA_DIR, 'Program_Playlist.m3u'), buildM3uPlaylist(project.items, durations, true));
      atomicWriteFile(join(dir, DATA_DIR, 'Program_Order.txt'), buildProgramOrderTxt(project, durations));

      if (report.ok) {
        project.builtProjectHash = computeProjectFingerprint(project, dagOpts);
        project.builtProjectAt = new Date().toISOString();
      }
      const state = saveExistingProject(dir, project, report.ok ? 'Built complete project' : undefined, probeSec);
      emitProgress({
        jobId,
        kind: 'ffmpeg',
        title: report.ok ? `Project "${project.title}" is built and ready!` : `Project build finished with ${report.totalPlayable - report.readyCount} pending item(s)`,
        detail: `${report.readyCount}/${report.totalPlayable} segments verified`,
        pct: 100,
        done: true,
      });
      return { state, report };
    } catch (err: any) {
      emitProgress({ jobId, kind: 'ffmpeg', title: `Stopped finalizing "${project.title}"`, detail: err?.message || '', pct: 100, done: true, error: err?.message || 'Stopped' });
      throw err;
    } finally {
      finishJob(jobId);
    }
  });

  // ---- Cross-Program History & Reuse ----
  ipcMain.handle('pb:findAlreadyPlayed', (_e, currentDir: string, query) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return findAlreadyPlayed(settings, currentDir, query);
  });

  ipcMain.handle('pb:searchPastShows', (_e, currentDir: string, query: string) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return searchPastShows(settings, currentDir, query);
  });

  ipcMain.handle('pb:getRepertoireArchive', () => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return buildRepertoireArchive(settings);
  });

  ipcMain.handle('pb:reuseItemFromPastShow', (_e, targetDir: string, targetProject: ProgramProject, sourceDir: string, sourceItemId: string, insertAtIndex?: number) => {
    return seedLegacyHashesOnLoad(reuseItemFromPastShow(targetDir, targetProject, sourceDir, sourceItemId, probeSec, insertAtIndex));
  });

  ipcMain.handle('pb:importRegularGuestsFromPastShow', (_e, _targetDir: string, sourceDir: string) => {
    return importRegularGuestsFromPastShow(sourceDir);
  });

  // ---- Program Notes (Overall Word .docx Editor, Assets, Wikipedia, Multi-Copy Print & PDF) ----
  ipcMain.handle('pb:saveProgramNotesDocx', (_e, dir: string, project: ProgramProject) => {
    ensureProgramScaffold(dir);
    const imgs = new Map<string, Uint8Array>();
    const imgDir = join(dir, DATA_DIR, 'notes_images');
    if (existsSync(imgDir)) {
      for (const f of readdirSync(imgDir)) {
        try { imgs.set(f, new Uint8Array(readFileSync(join(imgDir, f)))); } catch { /* ignore */ }
      }
    }
    const docxBytes = buildProgramNotesDocx(project, { durations: collectDurationsMap(dir, project), images: imgs });
    const docxPath = join(dir, 'Program_Notes.docx');
    atomicWriteFile(docxPath, docxBytes);
    atomicWriteFile(projectJsonPath(dir), serializeProject(project));
    return { docxPath };
  });

  ipcMain.handle('pb:uploadExistingWordHandout', async (_e, dir: string, project: ProgramProject) => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Upload Your Microsoft Word Handout (.docx)',
      properties: ['openFile'],
      filters: [{ name: 'Word Document', extensions: ['docx'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const { jobId } = newJob();
    emitProgress({ jobId, kind: 'print', title: 'Importing Word Handout…', detail: basename(res.filePaths[0]), pct: 35 });
    try {
      ensureProgramScaffold(dir);
      const src = res.filePaths[0];
      const originalName = basename(src);
      copyFileSync(src, join(dir, DATA_DIR, 'uploads', `original_handout_${safeFileStem(basename(src, '.docx'), 'handout')}.docx`));
      copyFileSync(src, join(dir, 'Program_Notes.docx'));

      let imgCount = 0;
      const converted = await mammoth.convertToHtml(
        { path: src },
        {
          convertImage: mammoth.images.imgElement(async (image: any) => {
            const buf = await image.read();
            const ext = String(image.contentType || '').includes('png') ? 'png' : 'jpg';
            const relFile = `word_img_${Date.now().toString(36)}_${++imgCount}.${ext}`;
            writeFileSync(join(dir, DATA_DIR, 'notes_images', relFile), buf);
            return { src: `notes-img://${encodeURIComponent(relFile)}` };
          }),
        },
      );

      const importedHtml = converted.value || '<p></p>';
      project.notes = {
        ...(project.notes || {
          subtitle: '',
          presenterName: '',
          bodyHtml: '',
          includeOrderOfProgram: true,
          paperSize: 'A4',
          layout: 'standard',
        }),
        bodyHtml: importedHtml,
        originalUploadedDocx: originalName,
        updatedAt: new Date().toISOString(),
      };
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      emitProgress({ jobId, kind: 'print', title: `Imported "${originalName}"!`, detail: `${imgCount} embedded photo(s) preserved`, pct: 100, done: true });
      return { project, importedHtml, originalName };
    } finally {
      finishJob(jobId);
    }
  });

  ipcMain.handle('pb:openProgramNotesInWord', async (_e, dir: string) => {
    const p = join(dir, 'Program_Notes.docx');
    if (!existsSync(p)) {
      const loaded = openExistingProject(dir, probeSec);
      const docxBytes = buildProgramNotesDocx(loaded.project);
      atomicWriteFile(p, docxBytes);
    }
    await shell.openPath(p);
  });

  ipcMain.handle('pb:pickAndStoreImage', async (_e, dir: string, bucket: 'card_images' | 'notes_images') => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose a Photo from your computer',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    ensureProgramScaffold(dir);
    const src = res.filePaths[0];
    const ext = extname(src).toLowerCase() || '.jpg';
    const relFile = `${safeFileStem(basename(src, ext), 'photo', 32)}_${Date.now().toString(36)}${ext}`;
    copyFileSync(src, join(dir, DATA_DIR, bucket, relFile));
    const dirB64 = Buffer.from(dir, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return { relFile, url: `su-local://project/${dirB64}/${DATA_DIR}/${bucket}/${encodeURIComponent(relFile)}` };
  });

  ipcMain.handle('pb:pickAndStoreImages', async (_e, dir: string, bucket: 'card_images' | 'notes_images') => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose Photos from your computer',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (res.canceled || !res.filePaths.length) return [];
    ensureProgramScaffold(dir);
    const dirB64 = Buffer.from(dir, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return res.filePaths.map((src, idx) => {
      const ext = extname(src).toLowerCase() || '.jpg';
      const relFile = `${safeFileStem(basename(src, ext), 'photo', 28)}_${Date.now().toString(36)}_${idx}${ext}`;
      copyFileSync(src, join(dir, DATA_DIR, bucket, relFile));
      return { relFile, url: `su-local://project/${dirB64}/${DATA_DIR}/${bucket}/${encodeURIComponent(relFile)}` };
    });
  });

  ipcMain.handle('pb:searchWikipedia', (_e, query: string) => searchWikipedia(query));

  ipcMain.handle('pb:downloadWikiImage', async (_e, dir: string, bucket: 'card_images' | 'notes_images', imageUrl: string, suggestedStem: string) => {
    const { relFile } = await downloadWikiImageToProject(dir, bucket, imageUrl, suggestedStem);
    const dirB64 = Buffer.from(dir, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return { relFile, url: `su-local://project/${dirB64}/${DATA_DIR}/${bucket}/${encodeURIComponent(relFile)}` };
  });

  ipcMain.handle('pb:listPrinters', async () => {
    if (!mainWin || mainWin.isDestroyed()) return [];
    const list = await mainWin.webContents.getPrintersAsync();
    return list.map((p) => ({ name: p.name, displayName: p.displayName || p.name, isDefault: Boolean(p.isDefault) }));
  });

  ipcMain.handle('pb:savePdfDocument', async (_e, dir: string, project: ProgramProject, kind: 'handout' | 'attendance' | 'cue-sheet' | 'quick-guide' | 'repertoire', opts) => {
    const { jobId } = newJob();
    const labelMap = { handout: 'Program Notes PDF', attendance: 'Attendance Sheet PDF', 'cue-sheet': 'Presenter Cue Sheet PDF', 'quick-guide': 'Quick Guide PDF', repertoire: 'My Repertoire Archive PDF' };
    emitProgress({ jobId, kind: 'print', title: `Generating ${labelMap[kind]}…`, detail: 'Laying out pages', pct: 35 });
    try {
      ensureProgramScaffold(dir);
      const built = buildPrintableHtmlForKind(dir, project, kind, opts);
      emitProgress({ jobId, kind: 'print', title: `Rendering ${built.defaultPdfName}…`, detail: built.isBooklet ? 'Imposing Folded Booklet pages' : `${built.paperSize} format`, pct: 70 });
      const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
      const pdfPath = join(dir, built.defaultPdfName);
      atomicWriteFile(pdfPath, pdfBytes);
      emitProgress({ jobId, kind: 'print', title: `Saved ${built.defaultPdfName}!`, detail: pdfPath, pct: 100, done: true });
      return { pdfPath };
    } finally {
      finishJob(jobId);
    }
  });

  ipcMain.handle('pb:printDocument', async (_e, dir: string, project: ProgramProject, opts: PrintOptions) => {
    const { jobId } = newJob();
    emitProgress({ jobId, kind: 'print', title: `Preparing ${opts.copies || 1} cop${(opts.copies || 1) === 1 ? 'y' : 'ies'} for printing…`, detail: 'Building print-ready PDF', pct: 30 });
    const built = buildPrintableHtmlForKind(dir, project, opts.kind, { layout: opts.layout, paperSize: opts.paperSize });
    const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
    if (opts.kind !== 'quick-guide' && opts.kind !== 'repertoire' && dir) atomicWriteFile(join(dir, built.defaultPdfName), pdfBytes);
    emitProgress({ jobId, kind: 'print', title: 'Sending to printer…', detail: opts.deviceName || 'System print dialog', pct: 75 });

    const printWin = new BrowserWindow({
      show: false,
      width: 960,
      height: 1200,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const tmpFile = join(tmpdir(), `pb-print-${Date.now()}.${built.isBooklet ? 'pdf' : 'html'}`);
    try {
      if (built.isBooklet) writeFileSync(tmpFile, pdfBytes);
      else writeFileSync(tmpFile, built.html, 'utf8');
      await printWin.loadFile(tmpFile);
      await new Promise((r) => setTimeout(r, 180));
      const printed = await new Promise<boolean>((resolveP) => {
        printWin.webContents.print(
          {
            silent: !opts.useSystemDialog && Boolean(opts.deviceName),
            printBackground: true,
            deviceName: opts.deviceName || '',
            copies: Math.max(1, Math.min(200, Math.round(opts.copies || 1))),
            collate: true,
            duplexMode: opts.duplex || 'simplex',
            pageSize: opts.paperSize,
          },
          (ok) => resolveP(ok),
        );
      });
      emitProgress({ jobId, kind: 'print', title: printed ? 'Sent to printer!' : 'Printing cancelled', detail: '', pct: 100, done: true });
      return { printed };
    } finally {
      finishJob(jobId);
      if (!printWin.isDestroyed()) printWin.destroy();
      rmSync(tmpFile, { force: true });
    }
  });

  // ---- Delivery (USB Disk, Whole-Show Movie, Take-Home Pack) ----
  const getProtectedUserDirs = (): string[] => {
    const keys = ['home', 'desktop', 'documents', 'downloads', 'music', 'pictures', 'videos', 'appData', 'userData'] as const;
    const out: string[] = [];
    for (const k of keys) {
      try { out.push(app.getPath(k)); } catch { /* skip unavailable path */ }
    }
    return out;
  };

  ipcMain.handle('pb:listRemovableDrives', () => detectRemovableDrives());

  ipcMain.handle('pb:inspectUsbTarget', (_e, targetDir: string, sourceProjectDir?: string) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return inspectUsbTarget(targetDir, settings, sourceProjectDir, getProtectedUserDirs());
  });

  ipcMain.handle('pb:chooseExportFolder', async () => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose USB Stick or Destination Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled || !res.filePaths[0] ? null : res.filePaths[0];
  });

  ipcMain.handle('pb:exportToUsb', async (_e, dir: string, project: ProgramProject, opts: UsbExportOpts) => {
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const durations = collectDurationsMap(dir, project);
      if (opts.includeHandoutPdf) {
        emitProgress({ jobId, kind: 'usb', title: 'Preparing Program Notes…', detail: 'Generating fresh Program_Notes.pdf & Program_Notes.docx', pct: 8, cancellable: true });
        ensureProgramScaffold(dir);
        const imgs = new Map<string, Uint8Array>();
        const imgDir = join(dir, DATA_DIR, 'notes_images');
        if (existsSync(imgDir)) {
          for (const f of readdirSync(imgDir)) {
            try { imgs.set(f, new Uint8Array(readFileSync(join(imgDir, f)))); } catch { /* ignore */ }
          }
        }
        atomicWriteFile(join(dir, 'Program_Notes.docx'), buildProgramNotesDocx(project, { durations, images: imgs }));
        const built = buildPrintableHtmlForKind(dir, project, 'handout');
        const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
        atomicWriteFile(join(dir, 'Program_Notes.pdf'), pdfBytes);
      }
      if (opts.includeAttendancePdf) {
        emitProgress({ jobId, kind: 'usb', title: 'Preparing Attendance Sheet…', detail: 'Generating fresh Attendance_Sheet.pdf', pct: 16, cancellable: true });
        const built = buildPrintableHtmlForKind(dir, project, 'attendance');
        const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
        atomicWriteFile(join(dir, 'Attendance_Sheet.pdf'), pdfBytes);
      }
      if (opts.includeCuePdf) {
        emitProgress({ jobId, kind: 'usb', title: 'Preparing Presenter Cue Sheet…', detail: 'Generating fresh Presenter_Cue_Sheet.pdf', pct: 22, cancellable: true });
        const built = buildPrintableHtmlForKind(dir, project, 'cue-sheet');
        const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
        atomicWriteFile(join(dir, 'Presenter_Cue_Sheet.pdf'), pdfBytes);
      }
      const settings = loadSettings(userDataDir(), defaultProjectsRoot());
      const out = exportToUsbDisk(dir, project, opts, durations, emitProgress, jobId, controller.signal, {
        settings,
        extraBlockedDirs: getProtectedUserDirs(),
      });
      if (opts.bakeVideoSideCards) {
        const plan = computeContiguousSerialPlan(project.items, true);
        const hiddenSources = getBuildingBlockSourceIds(project.items);
        for (const it of project.items) {
          if (controller.signal.aborted) throw new Error('USB export cancelled.');
          if (hiddenSources.has(it.id) || it.kind !== 'mp4' || !supportsOnScreenDisplayCards(it)) continue;
          const cards = (it.displayCards || []).filter((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile));
          if (!cards.length) continue;
          const spec = plan.get(it.id);
          if (!spec) continue;
          const destMp4 = join(out.destDir, spec.fileName);
          if (!existsSync(destMp4)) continue;
          const tmpOut = join(out.destDir, `__su_usb_side_${it.id}.mp4`);
          try {
            const baked = await renderAndBakeVideoSideCardsForExport(
              dir,
              project,
              it,
              spec.serialLabel,
              tmpOut,
              { leftW: 1344, rightW: 576, height: 1080 },
              emitProgress,
              jobId,
              controller.signal,
            );
            if (baked && existsSync(tmpOut)) {
              rmSync(destMp4, { force: true });
              renameSync(tmpOut, destMp4);
            }
          } finally {
            rmSync(tmpOut, { force: true });
          }
        }
      }
      project.lastDeliveredHash = computeProjectFingerprint(project, {
        pronunciationEnabled: settings.pronunciationEnabled,
        pronunciationRules: settings.pronunciationRules,
      });
      project.lastDeliveredAt = new Date().toISOString();
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      return out;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:scanUsbForHandoffShows', () => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return scanUsbForHandoffShows(settings, detectRemovableDrives());
  });

  ipcMain.handle('pb:inspectHandoffFolder', (_e, sourceDir: string) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return inspectHandoffFolder(settings, sourceDir);
  });

  ipcMain.handle('pb:importReadyShowFromFolder', async (_e, sourceDir: string, mode: 'update' | 'copy' = 'update') => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const res = importReadyShowFromFolder(settings, sourceDir, mode, emitProgress, jobId, probeSec, controller.signal);
      res.state = seedLegacyHashesOnLoad(res.state);
      saveSettings(userDataDir(), defaultProjectsRoot(), { lastProjectDir: res.state.dir });
      return res;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:exportConcertZip', async (_e, dir: string, project: ProgramProject, opts?: { includeHandoutPdf?: boolean; includeCuePdf?: boolean; includeAttendancePdf?: boolean }) => {
    const stem = `${project.eventDate || todayIsoDate()}_${safeFileStem(project.title, 'Music_Program', 48)}`;
    const res = await dialog.showSaveDialog(mainWin!, {
      title: 'Export Single Concert Package (.zip) for Another Computer or WhatsApp',
      defaultPath: join(app.getPath('desktop') || dir, `${stem}.zip`),
      filters: [{ name: 'Concert Package (.zip)', extensions: ['zip'] }],
    });
    if (res.canceled || !res.filePath) return null;
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const durations = collectDurationsMap(dir, project);
      const wantHandout = opts?.includeHandoutPdf !== false;
      const wantAttendance = opts?.includeAttendancePdf !== false;
      const wantCue = opts?.includeCuePdf !== false;
      if (wantHandout) {
        emitProgress({ jobId, kind: 'usb', title: 'Preparing Program Notes…', detail: 'Generating fresh Program_Notes.pdf & Program_Notes.docx', pct: 4, cancellable: true });
        ensureProgramScaffold(dir);
        const imgs = new Map<string, Uint8Array>();
        const imgDir = join(dir, DATA_DIR, 'notes_images');
        if (existsSync(imgDir)) {
          for (const f of readdirSync(imgDir)) {
            try { imgs.set(f, new Uint8Array(readFileSync(join(imgDir, f)))); } catch { /* ignore */ }
          }
        }
        atomicWriteFile(join(dir, 'Program_Notes.docx'), buildProgramNotesDocx(project, { durations, images: imgs }));
        const built = buildPrintableHtmlForKind(dir, project, 'handout');
        const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
        atomicWriteFile(join(dir, 'Program_Notes.pdf'), pdfBytes);
      }
      if (wantAttendance) {
        emitProgress({ jobId, kind: 'usb', title: 'Preparing Attendance Sheet…', detail: 'Generating fresh Attendance_Sheet.pdf', pct: 8, cancellable: true });
        const built = buildPrintableHtmlForKind(dir, project, 'attendance');
        const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
        atomicWriteFile(join(dir, 'Attendance_Sheet.pdf'), pdfBytes);
      }
      if (wantCue) {
        emitProgress({ jobId, kind: 'usb', title: 'Preparing Presenter Cue Sheet…', detail: 'Generating fresh Presenter_Cue_Sheet.pdf', pct: 12, cancellable: true });
        const built = buildPrintableHtmlForKind(dir, project, 'cue-sheet');
        const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
        atomicWriteFile(join(dir, 'Presenter_Cue_Sheet.pdf'), pdfBytes);
      }
      const out = await exportConcertPackageZip(
        dir,
        project,
        res.filePath,
        { includeHandoutPdf: wantHandout, includeCuePdf: wantCue, includeAttendancePdf: wantAttendance },
        durations,
        emitProgress,
        jobId,
        controller.signal,
      );
      const settings = loadSettings(userDataDir(), defaultProjectsRoot());
      project.lastDeliveredHash = computeProjectFingerprint(project, {
        pronunciationEnabled: settings.pronunciationEnabled,
        pronunciationRules: settings.pronunciationRules,
      });
      project.lastDeliveredAt = new Date().toISOString();
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      return out;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:pickConcertZipFile', async () => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose Single Concert Package (.zip) File',
      properties: ['openFile'],
      filters: [{ name: 'Concert Package (.zip)', extensions: ['zip'] }],
    });
    return res.canceled || !res.filePaths[0] ? null : res.filePaths[0];
  });

  ipcMain.handle('pb:inspectConcertZip', (_e, zipPath: string) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    return inspectConcertPackageZip(settings, zipPath);
  });

  ipcMain.handle('pb:importReadyShowFromZip', async (_e, zipPath: string, mode: 'update' | 'copy' = 'update') => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const res = await importReadyShowFromZip(settings, zipPath, mode, emitProgress, jobId, probeSec, controller.signal);
      res.state = seedLegacyHashesOnLoad(res.state);
      saveSettings(userDataDir(), defaultProjectsRoot(), { lastProjectDir: res.state.dir });
      return res;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:exportWholeShowMovie', async (_e, dir: string, project: ProgramProject, opts?: WholeShowMovieOpts) => {
    const defaultName = `${safeFileStem(project.title, 'Music_Program')}_Full_Show.mp4`;
    const res = await dialog.showSaveDialog(mainWin!, {
      title: 'Save Whole Show as One Continuous Movie (.mp4)',
      defaultPath: join(dir, defaultName),
      filters: [{ name: 'MP4 Movie', extensions: ['mp4'] }],
    });
    if (res.canceled || !res.filePath) return null;
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    const sideCardWorkDir = mkdtempSync(join(tmpdir(), 'pb-movie-sidecards-'));
    try {
      const videoSourceOverrides = new Map<string, string>();
      const plan = computeContiguousSerialPlan(project.items, true);
      const hiddenSources = getBuildingBlockSourceIds(project.items);
      for (const it of project.items) {
        if (controller.signal.aborted) throw new Error('Movie export cancelled.');
        if (hiddenSources.has(it.id) || it.kind !== 'mp4' || !supportsOnScreenDisplayCards(it)) continue;
        const cards = (it.displayCards || []).filter((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile));
        if (opts?.bakeVideoSideCards && cards.length > 0) {
          const spec = plan.get(it.id);
          const bakedPart = join(sideCardWorkDir, `${it.id}_side.mp4`);
          const okBaked = await renderAndBakeVideoSideCardsForExport(
            dir,
            project,
            it,
            spec?.serialLabel || '',
            bakedPart,
            { leftW: 896, rightW: 384, height: 720 },
            emitProgress,
            jobId,
            controller.signal,
          );
          if (okBaked && existsSync(bakedPart)) videoSourceOverrides.set(it.id, bakedPart);
        } else {
          // Explicit full-screen video only: always prefer crisp un-composited raw_outputs video!
          const rawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp4`);
          if (existsSync(rawMp4)) videoSourceOverrides.set(it.id, rawMp4);
        }
      }
      const out = await exportWholeShowMovie(
        getEffectiveTools(),
        dir,
        project,
        res.filePath,
        emitProgress,
        jobId,
        controller.signal,
        { videoSourceOverrides },
      );
      const settings = loadSettings(userDataDir(), defaultProjectsRoot());
      project.lastDeliveredHash = computeProjectFingerprint(project, {
        pronunciationEnabled: settings.pronunciationEnabled,
        pronunciationRules: settings.pronunciationRules,
      });
      project.lastDeliveredAt = new Date().toISOString();
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      return out;
    } finally {
      rmSync(sideCardWorkDir, { recursive: true, force: true });
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:exportAudienceTakeHomePack', async (_e, dir: string, project: ProgramProject) => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose where to save the Audience Take-Home Pack',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const { jobId } = newJob();
    emitProgress({ jobId, kind: 'export', title: 'Creating Audience Take-Home Pack…', detail: 'Generating fresh Program_Notes.pdf', pct: 35 });
    try {
      const built = buildPrintableHtmlForKind(dir, project, 'handout');
      const pdfBytes = await renderHtmlToPdfBytes(built.html, built.paperSize, built.isBooklet);
      atomicWriteFile(join(dir, 'Program_Notes.pdf'), pdfBytes);
      emitProgress({ jobId, kind: 'export', title: 'Packaging Audience Take-Home Pack…', detail: 'Writing clickable listening list & handout', pct: 80 });
      const out = exportAudienceTakeHomePack(dir, project, res.filePaths[0]);
      emitProgress({ jobId, kind: 'export', title: 'Audience Take-Home Pack ready!', detail: out.destDir, pct: 100, done: true });
      return out;
    } finally {
      finishJob(jobId);
    }
  });

  ipcMain.handle('pb:getPortablePlayerRuntimeStatus', () => {
    return getPortableRuntimeStatus(
      userDataDir(),
      app.getVersion(),
      Boolean(concertRelay.getCachedEncryptedSetupPack()),
    );
  });

  ipcMain.handle('pb:estimatePortablePlayerExport', (_e, dir: string, project: ProgramProject, opts: { targetOs: any; targetPath?: string }) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const durations = collectDurationsMap(dir, project);
    return estimatePortablePlayerExport(
      dir,
      project,
      settings,
      durations,
      userDataDir(),
      app.getVersion(),
      { targetOs: opts?.targetOs || 'win', targetPath: opts?.targetPath },
    );
  });

  ipcMain.handle('pb:choosePortableZipSavePath', async (_e, suggestedFileName: string) => {
    const cleanName = `${safeFileStem(String(suggestedFileName || 'Portable_Concert_Player').replace(/\.zip$/i, ''), 'Portable_Concert_Player', 64)}.zip`;
    const res = await dialog.showSaveDialog(mainWin!, {
      title: 'Save Portable Concert Player Archive (.zip)',
      defaultPath: join(app.getPath('desktop') || defaultProjectsRoot(), cleanName),
      filters: [{ name: 'Portable Concert Player (.zip)', extensions: ['zip'] }],
    });
    return res.canceled || !res.filePath ? null : res.filePath;
  });

  ipcMain.handle('pb:exportPortableConcertPlayer', async (_e, dir: string, project: ProgramProject, opts: any) => {
    const settings = loadSettings(userDataDir(), defaultProjectsRoot());
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const durations = collectDurationsMap(dir, project);
      const handouts: HandoutExportItem[] = [];
      if (opts?.includePrintableHandouts) {
        emitProgress({ jobId, kind: 'usb', title: 'Preparing Printable Handouts…', detail: 'Generating Program Notes, Cue Sheet & Attendance PDFs', pct: 3, cancellable: true });
        try {
          const imgs = new Map<string, Uint8Array>();
          const imgDir = join(dir, DATA_DIR, 'notes_images');
          if (existsSync(imgDir)) {
            for (const f of readdirSync(imgDir)) {
              try { imgs.set(f, new Uint8Array(readFileSync(join(imgDir, f)))); } catch { /* ignore */ }
            }
          }
          const docxBytes = buildProgramNotesDocx(project, { durations, images: imgs });
          handouts.push({ fileName: 'Program_Notes.docx', bytes: docxBytes });
          const handoutDoc = buildPrintableHtmlForKind(dir, project, 'handout');
          handouts.push({ fileName: 'Program_Notes.pdf', bytes: await renderHtmlToPdfBytes(handoutDoc.html, handoutDoc.paperSize, handoutDoc.isBooklet) });
          const cueDoc = buildPrintableHtmlForKind(dir, project, 'cue-sheet');
          handouts.push({ fileName: 'Presenter_Cue_Sheet.pdf', bytes: await renderHtmlToPdfBytes(cueDoc.html, cueDoc.paperSize, cueDoc.isBooklet) });
          const attDoc = buildPrintableHtmlForKind(dir, project, 'attendance');
          handouts.push({ fileName: 'Attendance_Sheet.pdf', bytes: await renderHtmlToPdfBytes(attDoc.html, attDoc.paperSize, attDoc.isBooklet) });
          if (project.relayRoom?.roomId && project.relayRoom.relayOrigin) {
            const audienceUrl = `${project.relayRoom.relayOrigin}/a/${project.relayRoom.roomId}`;
            const flyerHtml = renderAudienceDoorFlyerHtml(project, {
              audienceUrl,
              audienceQrSvg: makeQrSvg(audienceUrl),
              guestCode: project.relayRoom.guestCode,
              maxAudience: project.relayRoom.maxAudience,
            });
            handouts.push({ fileName: 'Audience_Live_Cards_QR_Flyer.pdf', bytes: await renderHtmlToPdfBytes(flyerHtml, 'A4', false) });
          }
        } catch { /* non-fatal handout generation fallback */ }
      }

      const out = await exportPortableConcertBundle({
        dir,
        project,
        settings,
        durations,
        userDataDir: userDataDir(),
        appVersion: app.getVersion(),
        opts,
        cachedRelayPackToken: concertRelay.getCachedEncryptedSetupPack(),
        handouts,
        emit: emitProgress,
        jobId,
        signal: controller.signal,
        fetchImpl: (url, init) => net.fetch(url, init as any) as any,
        extraBlockedDirs: [app.getPath('home'), app.getPath('desktop'), app.getPath('documents'), app.getPath('downloads'), userDataDir()],
        _testLatestJsonUrl: (process.env.PB_DESKTOP_LATEST_URL || '').trim() || undefined,
      });

      project.lastDeliveredHash = computeProjectFingerprint(project, {
        pronunciationEnabled: settings.pronunciationEnabled,
        pronunciationRules: settings.pronunciationRules,
      });
      project.lastDeliveredAt = new Date().toISOString();
      atomicWriteFile(projectJsonPath(dir), serializeProject(project));
      return out;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  // ---- Concert Mode: Keep Awake, Native Full Screen, Dual-Screen Audience Stage & Phone Wi-Fi Remote ----
  ipcMain.handle('pb:setKeepAwake', (_e, active: boolean, reason = 'concert') => {
    if (active) keepAwakeReasons.add(reason);
    else keepAwakeReasons.delete(reason);
    updateSleepBlocker();
  });

  ipcMain.handle('pb:setConcertFullScreen', (_e, active: boolean) => {
    const want = Boolean(active);
    if (!mainWin || mainWin.isDestroyed()) return { fullScreen: false };
    // Under headless E2E xvfb (no window manager), skip OS window geometry resize while reporting state cleanly
    if (process.env.PROGRAM_BUILDER_E2E) return { fullScreen: want };
    try {
      if (mainWin.isFullScreen() !== want) mainWin.setFullScreen(want);
      return { fullScreen: mainWin.isFullScreen() };
    } catch {
      return { fullScreen: want };
    }
  });

  ipcMain.handle('pb:getDisplayCount', () => screen.getAllDisplays().length);

  ipcMain.handle('pb:openAudienceStageWindow', async () => {
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    const external = displays.find((d) => d.id !== primary.id);
    if (!external) return { dualScreen: false };

    if (stageWin && !stageWin.isDestroyed()) {
      stageWin.focus();
      return { dualScreen: true };
    }
    stageWin = new BrowserWindow({
      x: external.bounds.x,
      y: external.bounds.y,
      width: external.bounds.width,
      height: external.bounds.height,
      fullscreen: true,
      frame: false,
      backgroundColor: '#0e0a08',
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    stageWin.setMenuBarVisibility(false);
    stageWin.on('closed', () => { stageWin = null; });
    await stageWin.loadURL('su-local://app/stage.html');
    return { dualScreen: true };
  });

  ipcMain.handle('pb:sendStageState', (_e, payload: any) => {
    if (stageWin && !stageWin.isDestroyed()) {
      stageWin.webContents.send('pb:stageState', payload);
    }
  });

  ipcMain.handle('pb:closeAudienceStageWindow', () => {
    if (stageWin && !stageWin.isDestroyed()) stageWin.close();
    stageWin = null;
  });

  ipcMain.handle('pb:getRelayConfig', () => concertRelay.getConfig());
  ipcMain.handle('pb:saveRelayConfig', (_e, patch) => concertRelay.saveConfig(patch || {}));
  ipcMain.handle('pb:testRelayConnection', (_e, override) => concertRelay.testConnection(override));
  ipcMain.handle('pb:exportRelaySetupPack', (_e, opts) => concertRelay.exportSetupPack(opts || {}));
  ipcMain.handle('pb:importRelaySetupPack', (_e, rawInput: string, passphrase: string) =>
    concertRelay.importSetupPack(String(rawInput || ''), String(passphrase || '')),
  );
  ipcMain.handle('pb:saveRelaySetupPackFile', async (_e, fileJson: string, suggestedFileName: string) => {
    const res = await dialog.showSaveDialog(mainWin!, {
      title: 'Save Encrypted Concert Relay Setup File',
      defaultPath: join(app.getPath('documents'), suggestedFileName || 'Program_Builder_Relay_Setup.pbrelay'),
      filters: [{ name: 'Program Builder Relay Setup (*.pbrelay)', extensions: ['pbrelay'] }],
    });
    if (res.canceled || !res.filePath) return {};
    const outPath = res.filePath.toLowerCase().endsWith('.pbrelay') ? res.filePath : `${res.filePath}.pbrelay`;
    writeFileSync(outPath, String(fileJson || ''), { encoding: 'utf8', mode: 0o600 });
    return { savedPath: outPath };
  });
  ipcMain.handle('pb:clearSavedSetupPassphrase', () => concertRelay.clearSavedSetupPassphrase());
  ipcMain.handle('pb:generateSpokenPassphrase', () => ConcertRelayClient.generateSpokenPassphrase());
  ipcMain.handle('pb:prepareRelayRoom', async (_e, dir: string, project: ProgramProject, opts?: any) => {
    const prepared = await concertRelay.prepareRoom(dir, project, opts);
    const state = saveExistingProject(dir, project, 'Reserved Live Concert Relay QRs');
    return { prepared, state };
  });
  ipcMain.handle('pb:concludeRelayRoom', async (_e, dir: string, project: ProgramProject) => {
    const concluded = await concertRelay.concludeRoom(project);
    const state = saveExistingProject(dir, project, 'Marked Live Concert Relay Room Concluded');
    return { concluded, state };
  });
  ipcMain.handle('pb:setRelayJoinLock', async (_e, dir: string, project: ProgramProject, lockedNewJoins: boolean) => {
    const locked = await concertRelay.setJoinLock(project, Boolean(lockedNewJoins));
    const state = saveExistingProject(dir, project, locked ? 'Locked New Guest Joins' : 'Unlocked New Guest Joins');
    return { lockedNewJoins: locked, state };
  });
  ipcMain.handle('pb:endRelayRoom', async (_e, dir: string, project: ProgramProject) => {
    const deleted = await concertRelay.endRoom(project);
    const state = saveExistingProject(dir, project, 'Ended Live Concert Relay Room');
    return { deleted, state };
  });
  ipcMain.handle('pb:connectRelayHost', async (_e, dir: string, project: ProgramProject) => {
    const status = await concertRelay.connectHost(dir, project);
    if (project.relayRoom) {
      try { saveExistingProject(dir, project); } catch { /* non-fatal */ }
    }
    return status;
  });
  ipcMain.handle('pb:disconnectRelayHost', () => { concertRelay.disconnectHost(); });
  ipcMain.handle('pb:pushRelayLiveState', (_e, payload: any) => { concertRelay.pushLiveState(payload); });
  ipcMain.handle('pb:ackRelayCommand', (_e, cmdId: string, ok: boolean, error?: string) => {
    concertRelay.ackCommand(cmdId, ok, error);
  });
  ipcMain.handle('pb:copyPngDataUrlToClipboard', (_e, pngDataUrl: string) => {
    const raw = String(pngDataUrl || '');
    if (!raw.startsWith('data:image/png;base64,')) throw new Error('Invalid PNG image payload.');
    const img = nativeImage.createFromDataURL(raw);
    if (img.isEmpty()) throw new Error('Could not build PNG image for clipboard.');
    clipboard.writeImage(img);
    const sz = img.getSize();
    return { ok: true, width: sz.width, height: sz.height };
  });
  ipcMain.handle('pb:savePngDataUrlImage', async (_e, pngDataUrl: string, suggestedName: string) => {
    const raw = String(pngDataUrl || '');
    const prefix = 'data:image/png;base64,';
    if (!raw.startsWith(prefix)) throw new Error('Invalid PNG image payload.');
    const safeName = `${safeFileStem(suggestedName || 'Audience_Concert_QR')}.png`;
    const picked = await dialog.showSaveDialog(mainWin!, {
      title: 'Save Audience QR Poster Image (.png)',
      defaultPath: safeName,
      filters: [{ name: 'PNG Image (WhatsApp / Email Ready)', extensions: ['png'] }],
    });
    if (picked.canceled || !picked.filePath) return null;
    atomicWriteFile(picked.filePath, Buffer.from(raw.slice(prefix.length), 'base64'));
    return picked.filePath;
  });
  ipcMain.handle('pb:saveQrSvgImage', async (_e, svgMarkup: string, suggestedName: string) => {
    const safeName = `${safeFileStem(suggestedName || 'Audience_Concert_QR')}.svg`;
    const picked = await dialog.showSaveDialog(mainWin!, {
      title: 'Save Audience QR Code Image',
      defaultPath: safeName,
      filters: [{ name: 'SVG Vector QR Image', extensions: ['svg'] }],
    });
    if (picked.canceled || !picked.filePath) return null;
    atomicWriteFile(picked.filePath, Buffer.from(String(svgMarkup || ''), 'utf8'));
    return picked.filePath;
  });
  ipcMain.handle('pb:printAudienceRelayFlyer', async (_e, dir: string, project: ProgramProject, prepared: any) => {
    const html = renderAudienceDoorFlyerHtml(project, prepared);
    if (dir) {
      try {
        const pdfBytes = await renderHtmlToPdfBytes(html, 'A4', false);
        atomicWriteFile(join(dir, 'Audience_Live_Cards_QR_Flyer.pdf'), pdfBytes);
      } catch { /* non-fatal */ }
    }
    const printWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const tmpFile = join(tmpdir(), `pb-relay-flyer-${Date.now()}.html`);
    try {
      writeFileSync(tmpFile, html, 'utf8');
      await printWin.loadFile(tmpFile);
      await new Promise((r) => setTimeout(r, 180));
      const printed = await new Promise<boolean>((resolveP) => {
        printWin.webContents.print({ silent: false, printBackground: true, pageSize: 'A4' }, (ok) => resolveP(ok));
      });
      return { printed };
    } finally {
      if (!printWin.isDestroyed()) printWin.destroy();
      rmSync(tmpFile, { force: true });
    }
  });

  // ---- Narrated Video Tutorial Guides (GitHub Releases CDN + Local Offline Cache w/ Revision Refresh) ----
  const tutorialVersionsPath = () => join(tutorialsDir(), 'versions.json');
  const readTutorialVersions = (): Record<string, number> => {
    try {
      const p = tutorialVersionsPath();
      if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8')) || {};
    } catch { /* ignore */ }
    return {};
  };
  const writeTutorialVersions = (map: Record<string, number>) => {
    const tDir = tutorialsDir();
    mkdirSync(tDir, { recursive: true });
    atomicWriteFile(tutorialVersionsPath(), Buffer.from(JSON.stringify(map, null, 2), 'utf8'));
  };

  const buildTutorialStatuses = (): TutorialVideoStatus[] => {
    const tDir = tutorialsDir();
    const vers = readTutorialVersions();
    return DESKTOP_TUTORIAL_CATALOG.map((entry) => {
      const localPath = join(tDir, entry.fileName);
      const cached = existsSync(localPath) && statSync(localPath).size > 4096;
      const cachedRev = cached ? (Number(vers[entry.id]) || 1) : undefined;
      const updateAvailable = Boolean(cached && (cachedRev || 0) < entry.rev);
      return {
        ...entry,
        cached,
        cachedRev,
        updateAvailable,
        localUrl: cached ? `su-local://tutorials/${encodeURIComponent(entry.fileName)}?v=${cachedRev || 1}` : undefined,
        sizeBytes: cached ? statSync(localPath).size : 0,
      };
    });
  };

  ipcMain.handle('pb:listTutorials', () => buildTutorialStatuses());

  ipcMain.handle('pb:downloadTutorialVideo', async (_e, tutorialId: string, forceRefresh = false) => {
    const entry = DESKTOP_TUTORIAL_CATALOG.find((t) => t.id === tutorialId);
    if (!entry) throw new Error('That video lesson could not be found.');
    const tDir = tutorialsDir();
    mkdirSync(tDir, { recursive: true });
    const destPath = join(tDir, entry.fileName);
    const vers = readTutorialVersions();
    const hasFile = existsSync(destPath) && statSync(destPath).size > 4096;
    const cachedRev = hasFile ? (Number(vers[entry.id]) || 1) : 0;
    if (hasFile && cachedRev >= entry.rev && !forceRefresh) {
      return buildTutorialStatuses().find((t) => t.id === tutorialId)!;
    }
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    // Download to a temporary file first so an existing offline copy is NEVER lost if offline or cancelled!
    const tmpPath = `${destPath}.refresh.mp4`;
    try {
      await downloadFile({
        url: entry.downloadUrl,
        destPath: tmpPath,
        signal: controller.signal,
        onProgress: (p) => {
          const mbDone = (p.loadedBytes / 1048576).toFixed(1);
          const mbTot = p.totalBytes > 0 ? `${(p.totalBytes / 1048576).toFixed(1)} MB` : '…';
          emitProgress({
            jobId,
            kind: 'setup',
            title: `${hasFile ? 'Updating' : 'Downloading'} Lesson ${entry.number}: ${entry.title}…`,
            detail: p.totalBytes > 0 ? `${mbDone} / ${mbTot}` : `${mbDone} MB`,
            pct: p.pct,
            loadedBytes: p.loadedBytes,
            totalBytes: p.totalBytes,
            cancellable: true,
          });
        },
      });
      // Basic MP4 signature verification (`ftyp` box near start of file)
      const head = readFileSync(tmpPath).subarray(0, 32).toString('latin1');
      if (!head.includes('ftyp')) {
        rmSync(tmpPath, { force: true });
        throw new Error('Tutorial video download did not return a valid MP4 video yet.');
      }
      renameSync(tmpPath, destPath);
      vers[entry.id] = entry.rev;
      writeTutorialVersions(vers);
      emitProgress({
        jobId,
        kind: 'setup',
        title: `Lesson ${entry.number} ready offline!`,
        detail: entry.title,
        pct: 100,
        done: true,
      });
      return buildTutorialStatuses().find((t) => t.id === tutorialId)!;
    } catch (err) {
      rmSync(tmpPath, { force: true });
      throw err;
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });

  ipcMain.handle('pb:clearTutorialCache', () => {
    const tDir = tutorialsDir();
    if (existsSync(tDir)) rmSync(tDir, { recursive: true, force: true });
  });

  // ---- Google Drive Two-Way Sync ----
  ipcMain.handle('pb:getGDriveStatus', () => getGDrive().getStatus());
  ipcMain.handle('pb:importGDriveCredentialsJson', async () => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Select your Google Cloud OAuth Desktop JSON (client_secret_*.json)',
      properties: ['openFile'],
      filters: [{ name: 'JSON File', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return getGDrive().importCredentialsFile(res.filePaths[0]);
  });
  ipcMain.handle('pb:saveGDriveCredentials', (_e, cid: string, secret: string) => getGDrive().saveCredentials(cid, secret));
  ipcMain.handle('pb:signInGDrive', () => getGDrive().signIn());
  ipcMain.handle('pb:signOutGDrive', () => getGDrive().signOut());
  ipcMain.handle('pb:syncGDriveNow', async () => {
    const { jobId, controller } = newJob();
    updateSleepBlocker();
    try {
      const settings = loadSettings(userDataDir(), defaultProjectsRoot());
      return await getGDrive().syncAll(settings, emitProgress, jobId, controller.signal);
    } finally {
      finishJob(jobId);
      updateSleepBlocker();
    }
  });
  ipcMain.handle('pb:resolveGDriveConflict', async (_e, folderName: string, choice: 'keep-local' | 'keep-remote' | 'keep-both') => {
    const { jobId } = newJob();
    try {
      const settings = loadSettings(userDataDir(), defaultProjectsRoot());
      await getGDrive().resolveConflict(folderName, choice, settings, emitProgress, jobId);
    } finally {
      finishJob(jobId);
    }
  });
}

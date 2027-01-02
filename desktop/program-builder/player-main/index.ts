// Slimmed-Down Concert-Only Portable Electron Player — Main Process.
// 100% 1:1 Concert Mode + Dual-Screen HDMI + Cloud Concert Relay parity with full Program Builder Desktop,
// with ZERO Editor, ZERO Settings UI, ZERO Google Drive, ZERO Auto-Updater, ZERO ffmpeg/yt-dlp/TTS,
// and strictly RAM-only Relay credentials (zero secret files written to disk or OS keychain!).
import {
  accessSync,
  constants,
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  powerSaveBlocker,
  protocol,
  screen,
  session,
} from 'electron';
import {
  parseProject,
  safeFileStem,
  serializeProject,
  type ProgramProject,
} from '../../../src/lib/program';
import {
  type LoadedProjectState,
  type PortablePlayerConfig,
  type PortablePlayerInitState,
} from '../../../src/lib/program-desktop';
import { PLAYER_CONFIG_JSON } from '../main/portable-export';
import { atomicWriteFile, DATA_DIR, PROJECT_JSON } from '../main/projects';
import { ConcertRelayClient, renderAudienceDoorFlyerHtml } from '../main/relay-client';

// Optional isolated userData override (used by automated E2E tests to assert zero secret files written!)
if (process.env.PB_PORTABLE_USER_DATA) {
  try {
    mkdirSync(process.env.PB_PORTABLE_USER_DATA, { recursive: true });
    app.setPath('userData', resolve(process.env.PB_PORTABLE_USER_DATA));
  } catch { /* ignore */ }
}

// Allow Dad's Phone Remote PLAY immediately without requiring a prior local click on the laptop
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}

// Register custom scheme BEFORE app.whenReady so HTML5 Range video/audio seeking works natively!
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
let activeConcertDir: string | null = null;
let activeProject: ProgramProject | null = null;
let activeConfig: PortablePlayerConfig | null = null;

// Strictly RAM-only Cloud Relay client (ZERO files written to userData!)
const noopSecretCodec = {
  encrypt: (s: string) => s,
  decrypt: (s: string) => s,
};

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

const concertRelay = new ConcertRelayClient({
  userDataDir: () => app.getPath('userData'),
  defaultProjectsRoot: () => tmpdir(),
  secretCodec: noopSecretCodec,
  compressImage: compressCardImageForRelay,
  ephemeralMemoryOnly: true,
  onStatus(status) {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('pb:relayStatus', status);
  },
  onCommand(cmd) {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('pb:relayCmd', cmd);
  },
});

// ------------------------------------------------------------------ MIME & HTTP 206 Range Protocol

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
    '.ogg': 'audio/ogg',
    '.webm': 'video/webm',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.pdf': 'application/pdf',
  };
  return map[ext] || 'application/octet-stream';
}

function fromBase64Url(s: string): string {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64').toString('utf8');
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

// ------------------------------------------------------------------ Sibling `concert/` Discovery & Loading

function resolveConcertDirCandidate(baseDir: string): string | null {
  if (!baseDir || !baseDir.trim()) return null;
  const abs = resolve(baseDir.trim());
  if (existsSync(join(abs, DATA_DIR, PROJECT_JSON))) return abs;
  const sub = join(abs, 'concert');
  if (existsSync(join(sub, DATA_DIR, PROJECT_JSON))) return sub;
  return null;
}

function discoverPortableConcertDir(): { concertDir: string | null; searchHint: string } {
  const candidates: string[] = [];

  // 1. Explicit CLI flag `--concert=<path>` or env `PB_PORTABLE_CONCERT_DIR`
  for (let i = 0; i < process.argv.length; i++) {
    const arg = process.argv[i] || '';
    if (arg.startsWith('--concert=')) candidates.push(arg.slice('--concert='.length));
    else if (arg === '--concert' && process.argv[i + 1]) candidates.push(process.argv[i + 1]);
  }
  if (process.env.PB_PORTABLE_CONCERT_DIR) candidates.push(process.env.PB_PORTABLE_CONCERT_DIR);

  // 2. Windows electron-builder portable launcher directory
  if (process.env.PORTABLE_EXECUTABLE_DIR) candidates.push(process.env.PORTABLE_EXECUTABLE_DIR);

  // 3. Linux AppImage launcher directory
  if (process.env.APPIMAGE) candidates.push(dirname(process.env.APPIMAGE));

  // 4. Unpacked executable directory & original working directory
  if (process.execPath) candidates.push(dirname(process.execPath));
  if (process.env.OWD) candidates.push(process.env.OWD);
  try { candidates.push(process.cwd()); } catch { /* ignore */ }

  for (const c of candidates) {
    const found = resolveConcertDirCandidate(c);
    if (found) return { concertDir: found, searchHint: c };
  }
  return {
    concertDir: null,
    searchHint: process.env.PORTABLE_EXECUTABLE_DIR || (process.env.APPIMAGE ? dirname(process.env.APPIMAGE) : process.cwd()),
  };
}

function isDirWritable(dir: string): boolean {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function buildLoadedState(dir: string, project: ProgramProject, config: PortablePlayerConfig | null): LoadedProjectState {
  const built: LoadedProjectState['built'] = {};
  const rawBuilt: NonNullable<LoadedProjectState['rawBuilt']> = {};

  for (const it of project.items) {
    const cfgDur = Number(config?.durations?.[it.id]) || 0;
    const rawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp4`);
    const rawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp3`);
    const rawAbs = existsSync(rawMp4) ? rawMp4 : existsSync(rawMp3) ? rawMp3 : undefined;
    const rawFile = rawAbs ? basename(rawAbs) : undefined;
    if (rawAbs && rawFile) {
      rawBuilt[it.id] = {
        rawFile,
        durationSec: it.kind === 'pause' ? it.pauseSeconds : cfgDur,
        sizeBytes: statSync(rawAbs).size,
      };
    }
    if (it.diskFile && existsSync(join(dir, it.diskFile))) {
      const full = join(dir, it.diskFile);
      built[it.id] = {
        diskFile: it.diskFile,
        rawFile,
        durationSec: it.kind === 'pause' ? it.pauseSeconds : cfgDur,
        sizeBytes: statSync(full).size,
      };
    }
  }

  return {
    dir: resolve(dir),
    folderName: basename(dir),
    project,
    built,
    rawBuilt,
    clipsOnDisk: {},
    builtClipFiles: {},
    history: [],
  };
}

function loadPortableConcertFromDir(candidate: string): PortablePlayerInitState {
  const resolved = resolveConcertDirCandidate(candidate);
  if (!resolved) {
    return {
      concertDir: null,
      loaded: null,
      config: null,
      missingMediaFiles: [],
      totalMediaFiles: 0,
      writable: false,
      relayConfig: concertRelay.getConfig(),
      searchHint: candidate,
    };
  }

  const rawProj = readFileSync(join(resolved, DATA_DIR, PROJECT_JSON), 'utf8');
  const { project } = parseProject(rawProj);

  let config: PortablePlayerConfig | null = null;
  const cfgPath = join(resolved, DATA_DIR, PLAYER_CONFIG_JSON);
  if (existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(readFileSync(cfgPath, 'utf8'));
      if (parsed && typeof parsed === 'object') config = parsed as PortablePlayerConfig;
    } catch { /* ignore corrupt config */ }
  }

  const missingMediaFiles: string[] = [];
  let totalMediaFiles = 0;
  for (const it of project.items) {
    if (it.kind === 'stop' || it.kind === 'slide' || it.kind === 'pause') continue;
    if (!it.diskFile) continue;
    totalMediaFiles++;
    if (!existsSync(join(resolved, it.diskFile))) {
      missingMediaFiles.push(it.diskFile);
    }
  }

  activeConcertDir = resolved;
  activeProject = project;
  activeConfig = config;

  return {
    concertDir: resolved,
    loaded: buildLoadedState(resolved, project, config),
    config,
    missingMediaFiles,
    totalMediaFiles,
    writable: isDirWritable(join(resolved, DATA_DIR)),
    relayConfig: concertRelay.getConfig(),
  };
}

function persistProjectIfWritable(dir: string, project: ProgramProject): LoadedProjectState {
  activeProject = project;
  try {
    const dataDir = join(dir, DATA_DIR);
    if (isDirWritable(dataDir)) {
      atomicWriteFile(join(dataDir, PROJECT_JSON), serializeProject(project));
    }
  } catch {
    // Read-only USB stick: keep updated relayRoom / lobby settings cleanly in RAM!
  }
  return buildLoadedState(dir, project, activeConfig);
}

// ------------------------------------------------------------------ Window Lifecycle

function resolvePlayerRendererRoot(): string {
  const candidates = [
    join(app.getAppPath(), 'dist-player-renderer'),
    resolve(__dirname, '../dist-player-renderer'),
  ];
  for (const c of candidates) {
    if (existsSync(join(c, 'index.html'))) return resolve(c);
  }
  return resolve(candidates[0]);
}

function createMainWindow(): void {
  const iconCandidates = [
    join(app.getAppPath(), 'build', 'icon.png'),
    resolve(__dirname, '../build/icon.png'),
  ];
  const iconPath = iconCandidates.find((p) => existsSync(p)) || iconCandidates[0];
  mainWin = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'Concert Player — Program Builder',
    backgroundColor: '#1a120b',
    ...(existsSync(iconPath) ? { icon: iconPath } : {}),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWin.setMenuBarVisibility(false);

  mainWin.on('enter-full-screen', () => {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('pb:concertFullScreenChanged', true);
  });
  mainWin.on('leave-full-screen', () => {
    if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('pb:concertFullScreenChanged', false);
  });
  mainWin.on('closed', () => {
    mainWin = null;
    if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
      powerSaveBlocker.stop(powerBlockerId);
      powerBlockerId = null;
    }
    if (stageWin && !stageWin.isDestroyed()) stageWin.close();
    concertRelay.clearMemorySecrets();
  });

  void mainWin.loadURL('su-local://app/index.html');
}

app.on('second-instance', () => {
  if (mainWin && !mainWin.isDestroyed()) {
    if (mainWin.isMinimized()) mainWin.restore();
    mainWin.focus();
    mainWin.webContents.send('pb:secondInstance');
  }
});

app.on('before-quit', () => {
  concertRelay.clearMemorySecrets();
  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
    powerSaveBlocker.stop(powerBlockerId);
    powerBlockerId = null;
  }
  if (stageWin && !stageWin.isDestroyed()) stageWin.close();
});

app.on('window-all-closed', () => {
  concertRelay.clearMemorySecrets();
  app.quit();
});

app.whenReady().then(() => {
  protocol.handle('su-local', (req) => {
    const u = new URL(req.url);
    if (u.hostname === 'app') {
      const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
      const distRoot = resolvePlayerRendererRoot();
      const target = resolve(join(distRoot, rel));
      if (!target.startsWith(distRoot)) return new Response('Forbidden', { status: 403 });
      return serveStaticAppAsset(target);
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

  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  // ---- Core Portable Player IPC ----
  ipcMain.on('pb:appVersionSync', (ev) => {
    ev.returnValue = app.getVersion();
  });

  ipcMain.handle('pb:playerInit', () => {
    if (activeConcertDir) {
      return loadPortableConcertFromDir(activeConcertDir);
    }
    const found = discoverPortableConcertDir();
    if (!found.concertDir) {
      return {
        concertDir: null,
        loaded: null,
        config: null,
        missingMediaFiles: [],
        totalMediaFiles: 0,
        writable: false,
        relayConfig: concertRelay.getConfig(),
        searchHint: found.searchHint,
      } satisfies PortablePlayerInitState;
    }
    return loadPortableConcertFromDir(found.concertDir);
  });

  ipcMain.handle('pb:playerPickConcertFolder', async () => {
    const picked = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose Exported Concert Folder (or Portable Concert Folder)',
      properties: ['openDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const state = loadPortableConcertFromDir(picked.filePaths[0]);
    if (!state.concertDir) {
      throw new Error('That folder does not contain a valid concert (_program_data/program.suprogram.json). Pick the portable folder or its concert/ subfolder.');
    }
    return state;
  });

  ipcMain.handle('pb:playerClearMemoryRelay', () => {
    concertRelay.clearMemorySecrets();
    return concertRelay.getConfig();
  });

  ipcMain.handle('pb:playerQuit', () => {
    concertRelay.clearMemorySecrets();
    if (stageWin && !stageWin.isDestroyed()) stageWin.close();
    app.quit();
  });

  ipcMain.handle('pb:saveProject', (_e, dir: string, project: ProgramProject) => {
    return persistProjectIfWritable(dir, project);
  });

  ipcMain.handle('pb:pickLobbyMusicForProject', async (_e, dir: string, project: ProgramProject) => {
    const res = await dialog.showOpenDialog(mainWin!, {
      title: 'Choose Calm Soft Lobby Background Music (.mp3 / .wav / .m4a)',
      properties: ['openFile'],
      filters: [{ name: 'Audio Files', extensions: ['mp3', 'wav', 'm4a', 'ogg', 'aac'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const src = res.filePaths[0];
    const ext = extname(src).toLowerCase() || '.mp3';
    const destName = `lobby_music_${Date.now().toString(36)}${ext}`;
    const dataDir = join(dir, DATA_DIR);
    if (!isDirWritable(dataDir)) {
      throw new Error('This USB drive is read-only — copy the concert folder to the laptop first to change lobby music.');
    }
    copyFileSync(src, join(dataDir, destName));
    project.lobbyMusicFile = destName;
    project.lobbyMusicEnabled = true;
    const state = persistProjectIfWritable(dir, project);
    return { state, fileName: basename(src) };
  });

  // ---- Screen Keep-Awake, Full Screen & Dual-Screen HDMI Stage ----
  ipcMain.handle('pb:setKeepAwake', (_e, active: boolean) => {
    if (active) {
      if (powerBlockerId === null || !powerSaveBlocker.isStarted(powerBlockerId)) {
        powerBlockerId = powerSaveBlocker.start('prevent-display-sleep');
      }
      return { active: true };
    }
    if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
      powerSaveBlocker.stop(powerBlockerId);
    }
    powerBlockerId = null;
    return { active: false };
  });

  ipcMain.handle('pb:setConcertFullScreen', (_e, active: boolean) => {
    if (!mainWin || mainWin.isDestroyed()) return false;
    const want = Boolean(active);
    if (mainWin.isFullScreen() !== want) mainWin.setFullScreen(want);
    return mainWin.isFullScreen();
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

  // ---- RAM-Only Cloud Concert Relay IPC (100% 1:1 with Full Desktop!) ----
  ipcMain.handle('pb:getRelayConfig', () => concertRelay.getConfig());
  ipcMain.handle('pb:testRelayConnection', (_e, override) => concertRelay.testConnection(override));
  ipcMain.handle('pb:importRelaySetupPack', (_e, rawInput: string, passphrase: string) =>
    concertRelay.importSetupPack(rawInput, passphrase),
  );
  ipcMain.handle('pb:prepareRelayRoom', async (_e, dir: string, project: ProgramProject, opts?: any) => {
    const prepared = await concertRelay.prepareRoom(dir, project, opts || {});
    const state = persistProjectIfWritable(dir, project);
    return { prepared, state };
  });
  ipcMain.handle('pb:concludeRelayRoom', async (_e, dir: string, project: ProgramProject) => {
    const concluded = await concertRelay.concludeRoom(project);
    const state = persistProjectIfWritable(dir, project);
    return { concluded, state };
  });
  ipcMain.handle('pb:setRelayJoinLock', async (_e, dir: string, project: ProgramProject, lockedNewJoins: boolean) => {
    const locked = await concertRelay.setJoinLock(project, Boolean(lockedNewJoins));
    const state = persistProjectIfWritable(dir, project);
    return { lockedNewJoins: locked, state };
  });
  ipcMain.handle('pb:endRelayRoom', async (_e, dir: string, project: ProgramProject) => {
    const deleted = await concertRelay.endRoom(project);
    const state = persistProjectIfWritable(dir, project);
    return { deleted, state };
  });
  ipcMain.handle('pb:connectRelayHost', (_e, dir: string, project: ProgramProject) =>
    concertRelay.connectHost(dir, project),
  );
  ipcMain.handle('pb:disconnectRelayHost', () => concertRelay.disconnectHost());
  ipcMain.handle('pb:pushRelayLiveState', (_e, payload: any) => concertRelay.pushLiveState(payload));
  ipcMain.handle('pb:ackRelayCommand', (_e, cmdId: string, ok: boolean, error?: string) => {
    concertRelay.ackCommand(cmdId, ok, error);
  });

  // ---- QR Poster Clipboard, Save & Door Flyer Print Helpers ----
  ipcMain.handle('pb:writeClipboardText', (_e, text: string) => {
    clipboard.writeText(String(text || ''));
    return true;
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
  ipcMain.handle('pb:printAudienceRelayFlyer', async (_e, _dir: string, project: ProgramProject, prepared: any) => {
    const html = renderAudienceDoorFlyerHtml(project, prepared);
    const printWin = new BrowserWindow({
      show: false,
      width: 900,
      height: 1200,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const tmpFile = join(tmpdir(), `pb-player-flyer-${Date.now()}.html`);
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

  createMainWindow();
});

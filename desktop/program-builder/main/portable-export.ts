// Zero-Install Portable Concert Player Runtime Cache, SHA-256 Verifier, Smart Incremental USB/Folder Sync,
// Free-Space Guard & Streaming ZIP64 (>4 GiB) Exporter for Program Builder Desktop.
import { createHash } from 'node:crypto';
import {
  chmodSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import {
  serializeProject,
  type ProgramProject,
} from '../../../src/lib/program';
import {
  type DesktopSettings,
  type PortablePlayerConfig,
  type PortablePlayerExportEstimate,
  type PortablePlayerExportOpts,
  type PortablePlayerExportResult,
  type PortablePlayerRuntimeAssetInfo,
  type PortablePlayerRuntimeSlotStatus,
  type PortablePlayerRuntimeStatus,
  type PortablePlayerTargetOs,
  type ProgressEvent,
} from '../../../src/lib/program-desktop';
import { computeContiguousSerialPlan } from '../../../src/lib/program-notes';
import { downloadFile, fetchJson, type FetchLike } from './downloader';
import { sanitizeSyncRelPath } from './gdrive-sync';
import {
  atomicWriteFile,
  checkSafeToWipeTarget,
  DATA_DIR,
  PROJECT_JSON,
  reconcileSerialFilesOnDisk,
} from './projects';
import { extractRelaySetupToken } from './relay-setup-pack';
import { ALLOWED_UPDATE_PREFIX, appendCacheBuster, DEFAULT_LATEST_JSON_URL, isNewerSemver } from './updater';
import { writeZip64StoreStream, type Zip64Entry } from './zip64-stream';

export const PLAYER_CONFIG_JSON = 'player-config.json';
export const PORTABLE_WIN_ASSET_NAME = 'Concert-Player-Portable-Windows.exe';
export const PORTABLE_LINUX_ASSET_NAME = 'Concert-Player-Portable-Linux.AppImage';
export const PORTABLE_WIN_LAUNCHER_NAME = 'Play_Concert_Windows.exe';
export const PORTABLE_LINUX_LAUNCHER_NAME = 'Play_Concert_Linux.AppImage';
export const PORTABLE_LINUX_HELPER_NAME = 'Launch_Linux.sh';
export const PORTABLE_README_NAME = 'README_HOW_TO_START.txt';

const ESTIMATED_SINGLE_RUNTIME_BYTES = 110 * 1024 * 1024;
const USB_PROTECTED_NAMES = new Set([
  'system volume information',
  '$recycle.bin',
  '.trash-1000',
  '.trashes',
  '.spotlight-v100',
  '.fseventsd',
  'lost+found',
]);
const MEDIA_PRUNE_EXT_RE = /\.(mp3|mp4|wav|m4a|webm|mkv|ogg|aac|flac|mov)$/i;

export function getPortableRuntimeCacheDir(userDataDir: string): string {
  const envOverride = (process.env.PB_PORTABLE_RUNTIME_CACHE_DIR || '').trim();
  if (envOverride) return resolve(envOverride);
  return join(userDataDir, 'portable-player-cache');
}

export function sanitizeFolderNameForExport(raw: string, fallback = 'Portable_Concert'): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .slice(0, 72)
    .trim();
  return clean || fallback;
}

export function defaultPortableFolderName(project: ProgramProject): string {
  const datePart = (project.eventDate || '').trim();
  const titlePart = sanitizeFolderNameForExport(project.title || 'Concert_Program', 'Concert_Program');
  return sanitizeFolderNameForExport(`${datePart ? `${datePart} - ` : ''}${titlePart} (Portable Player)`);
}

export async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  const rs = createReadStream(filePath, { highWaterMark: 512 * 1024 });
  for await (const chunk of rs) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex').toLowerCase();
}

export function hasValidPortableMagic(filePath: string, kind: 'win' | 'linux', minBytes = 64): boolean {
  try {
    if (!existsSync(filePath)) return false;
    const st = statSync(filePath);
    if (!st.isFile() || st.size < minBytes) return false;
    const head = readFileSync(filePath).subarray(0, 4);
    if (head.length < 4) return false;
    if (kind === 'win') return head[0] === 0x4d && head[1] === 0x5a; // MZ
    return head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46; // ELF
  } catch {
    return false;
  }
}

function readCachedSlot(
  cacheRoot: string,
  appVersion: string,
  kind: 'win' | 'linux',
): PortablePlayerRuntimeSlotStatus {
  const envStub = kind === 'win'
    ? (process.env.PB_PORTABLE_WIN_STUB || '').trim()
    : (process.env.PB_PORTABLE_LINUX_STUB || '').trim();
  if (envStub && existsSync(envStub)) {
    const st = statSync(envStub);
    return {
      cached: true,
      cachedVersion: appVersion,
      sizeBytes: st.size,
      path: resolve(envStub),
      isCurrentVersion: true,
    };
  }

  const fileName = kind === 'win' ? PORTABLE_WIN_ASSET_NAME : PORTABLE_LINUX_ASSET_NAME;
  const curPath = join(cacheRoot, appVersion, fileName);
  if (existsSync(curPath) && hasValidPortableMagic(curPath, kind, 64)) {
    const st = statSync(curPath);
    return {
      cached: true,
      cachedVersion: appVersion,
      sizeBytes: st.size,
      path: curPath,
      isCurrentVersion: true,
    };
  }

  // Fallback scan: find newest cached valid version in cacheRoot
  if (existsSync(cacheRoot)) {
    let bestVer = '';
    let bestPath = '';
    let bestSize = 0;
    try {
      for (const ent of readdirSync(cacheRoot, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const candidate = join(cacheRoot, ent.name, fileName);
        if (!existsSync(candidate) || !hasValidPortableMagic(candidate, kind, 64)) continue;
        if (!bestVer || isNewerSemver(ent.name, bestVer)) {
          bestVer = ent.name;
          bestPath = candidate;
          bestSize = statSync(candidate).size;
        }
      }
    } catch { /* ignore unreadable cache */ }
    if (bestPath) {
      return {
        cached: true,
        cachedVersion: bestVer,
        sizeBytes: bestSize,
        path: bestPath,
        isCurrentVersion: bestVer === appVersion,
      };
    }
  }

  return { cached: false, isCurrentVersion: false };
}

export function getPortableRuntimeStatus(
  userDataDir: string,
  appVersion: string,
  hasCachedRelaySetupPack = false,
): PortablePlayerRuntimeStatus {
  const cacheRoot = getPortableRuntimeCacheDir(userDataDir);
  return {
    appVersion,
    win: readCachedSlot(cacheRoot, appVersion, 'win'),
    linux: readCachedSlot(cacheRoot, appVersion, 'linux'),
    hasCachedRelaySetupPack,
  };
}

export interface EnsurePortableRuntimesOpts {
  userDataDir: string;
  appVersion: string;
  targetOs: PortablePlayerTargetOs;
  emit: (ev: ProgressEvent) => void;
  jobId: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  latestJsonUrl?: string;
  releaseBaseUrl?: string;
  _testMinBytes?: number;
}

export interface ResolvedPortableRuntimes {
  winPath?: string;
  linuxPath?: string;
  usedFallbackVersion?: string;
}

interface LatestManifestWithPlayer {
  version?: string;
  playerAssets?: {
    win?: PortablePlayerRuntimeAssetInfo;
    linux?: PortablePlayerRuntimeAssetInfo;
  };
}

function parseSha256Sums(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const m = rawLine.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/i);
    if (m) map.set(basename(m[2].trim()), m[1].toLowerCase());
  }
  return map;
}

async function fetchTextFresh(url: string, signal?: AbortSignal, fetchImpl?: FetchLike): Promise<string> {
  const headers = {
    'User-Agent': 'ProgramBuilderDesktop/1.0',
    'Cache-Control': 'no-cache, no-store, max-age=0',
    Pragma: 'no-cache',
  };
  if (fetchImpl) {
    const resp = await fetchImpl(url, { headers, signal, redirect: 'follow', cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const reader = resp.body?.getReader();
    if (!reader) return '';
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  const resp = await fetch(url, { headers, signal, redirect: 'follow', cache: 'no-store' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return await resp.text();
}

export async function ensurePortableRuntimes(opts: EnsurePortableRuntimesOpts): Promise<ResolvedPortableRuntimes> {
  const needWin = opts.targetOs === 'win' || opts.targetOs === 'both';
  const needLinux = opts.targetOs === 'linux' || opts.targetOs === 'both';
  const cacheRoot = getPortableRuntimeCacheDir(opts.userDataDir);
  mkdirSync(cacheRoot, { recursive: true });

  const winSlot = readCachedSlot(cacheRoot, opts.appVersion, 'win');
  const linuxSlot = readCachedSlot(cacheRoot, opts.appVersion, 'linux');
  const winReady = !needWin || (winSlot.cached && winSlot.isCurrentVersion);
  const linuxReady = !needLinux || (linuxSlot.cached && linuxSlot.isCurrentVersion);

  if (winReady && linuxReady) {
    return {
      ...(needWin ? { winPath: winSlot.path } : {}),
      ...(needLinux ? { linuxPath: linuxSlot.path } : {}),
    };
  }

  // Need to download missing/outdated runtime(s) from GitHub Release `program-builder-desktop`
  const baseUrl = (opts.releaseBaseUrl || ALLOWED_UPDATE_PREFIX).replace(/\/+$/, '') + '/';
  const latestUrl = opts.latestJsonUrl || DEFAULT_LATEST_JSON_URL;
  const minBytes = opts._testMinBytes ?? 1_000_000;

  let manifest: LatestManifestWithPlayer | null = null;
  let shaMap = new Map<string, string>();
  try {
    opts.emit({
      jobId: opts.jobId,
      kind: 'usb',
      title: 'Checking Portable Concert Player Runtime…',
      detail: 'Fetching release manifest & SHA-256 checksums',
      pct: 2,
      cancellable: true,
    });
    const freshLatest = appendCacheBuster(latestUrl, opts.appVersion);
    try {
      const txt = await fetchTextFresh(freshLatest, opts.signal, opts.fetchImpl);
      manifest = JSON.parse(txt) as LatestManifestWithPlayer;
    } catch {
      manifest = await fetchJson<LatestManifestWithPlayer>(freshLatest, { 'Cache-Control': 'no-cache' }, opts.signal);
    }
    if (manifest?.playerAssets?.win?.sha256) {
      shaMap.set(PORTABLE_WIN_ASSET_NAME, manifest.playerAssets.win.sha256.toLowerCase());
    }
    if (manifest?.playerAssets?.linux?.sha256) {
      shaMap.set(PORTABLE_LINUX_ASSET_NAME, manifest.playerAssets.linux.sha256.toLowerCase());
    }
    if ((!shaMap.has(PORTABLE_WIN_ASSET_NAME) && needWin) || (!shaMap.has(PORTABLE_LINUX_ASSET_NAME) && needLinux)) {
      try {
        const sumsTxt = await fetchTextFresh(appendCacheBuster(`${baseUrl}SHA256SUMS.txt`), opts.signal, opts.fetchImpl);
        for (const [k, v] of parseSha256Sums(sumsTxt)) {
          if (!shaMap.has(k)) shaMap.set(k, v);
        }
      } catch { /* fallback below if checksum absent */ }
    }
  } catch (err: any) {
    if (opts.signal?.aborted) throw new Error('Portable player export cancelled.');
    // Offline graceful fallback: if valid older cached runtimes exist for ALL requested OSes, use them!
    if ((!needWin || winSlot.cached) && (!needLinux || linuxSlot.cached)) {
      return {
        ...(needWin ? { winPath: winSlot.path } : {}),
        ...(needLinux ? { linuxPath: linuxSlot.path } : {}),
        usedFallbackVersion: winSlot.cachedVersion || linuxSlot.cachedVersion || 'cached',
      };
    }
    throw new Error(
      `Could not download the Portable Concert Player runtime (internet required once to cache it): ${err?.message || 'network unavailable'}`,
    );
  }

  const downloadVersion = (manifest?.version || opts.appVersion).trim() || opts.appVersion;
  const targets: Array<{ kind: 'win' | 'linux'; assetName: string; label: string; slot: PortablePlayerRuntimeSlotStatus }> = [];
  if (needWin && !(winSlot.cached && winSlot.cachedVersion === downloadVersion)) {
    targets.push({ kind: 'win', assetName: PORTABLE_WIN_ASSET_NAME, label: 'Windows Portable Player (.exe)', slot: winSlot });
  }
  if (needLinux && !(linuxSlot.cached && linuxSlot.cachedVersion === downloadVersion)) {
    targets.push({ kind: 'linux', assetName: PORTABLE_LINUX_ASSET_NAME, label: 'Linux Portable Player (.AppImage)', slot: linuxSlot });
  }

  const resolvedPaths: { win?: string; linux?: string } = {
    ...(needWin && winSlot.cached && winSlot.cachedVersion === downloadVersion ? { win: winSlot.path } : {}),
    ...(needLinux && linuxSlot.cached && linuxSlot.cachedVersion === downloadVersion ? { linux: linuxSlot.path } : {}),
  };

  for (let i = 0; i < targets.length; i++) {
    if (opts.signal?.aborted) throw new Error('Portable player export cancelled.');
    const t = targets[i];
    const destDir = join(cacheRoot, downloadVersion);
    mkdirSync(destDir, { recursive: true });
    const destPath = join(destDir, t.assetName);
    const expectedSha = shaMap.get(t.assetName);
    const downloadUrl = appendCacheBuster(`${baseUrl}${t.assetName}`, downloadVersion);
    const basePct = 4 + Math.round((i / Math.max(1, targets.length)) * 34);
    const spanPct = Math.round(34 / Math.max(1, targets.length));

    try {
      await downloadFile({
        url: downloadUrl,
        destPath,
        expectedSha256: expectedSha,
        executable: t.kind === 'linux',
        signal: opts.signal,
        fetchImpl: opts.fetchImpl,
        onProgress: (p) => {
          const mbDone = (p.loadedBytes / (1024 * 1024)).toFixed(1);
          const mbTot = p.totalBytes > 0 ? `${(p.totalBytes / (1024 * 1024)).toFixed(1)} MB` : '…';
          opts.emit({
            jobId: opts.jobId,
            kind: 'usb',
            title: `Downloading ${t.label} (cached once)…`,
            detail: `${mbDone} / ${mbTot} (${p.pct}%)`,
            pct: Math.min(39, basePct + Math.round((p.pct / 100) * spanPct)),
            cancellable: true,
          });
        },
      });
      if (!hasValidPortableMagic(destPath, t.kind, minBytes)) {
        rmSync(destPath, { force: true });
        throw new Error(`Downloaded ${t.assetName} failed executable integrity check.`);
      }
      const actualSha = expectedSha || await sha256File(destPath);
      atomicWriteFile(`${destPath}.sha256`, `${actualSha}  ${t.assetName}\n`);
      resolvedPaths[t.kind] = destPath;
    } catch (err: any) {
      if (opts.signal?.aborted) throw new Error('Portable player export cancelled.');
      if (t.slot.cached && t.slot.path && existsSync(t.slot.path)) {
        resolvedPaths[t.kind] = t.slot.path;
        return {
          ...(needWin ? { winPath: resolvedPaths.win || winSlot.path } : {}),
          ...(needLinux ? { linuxPath: resolvedPaths.linux || linuxSlot.path } : {}),
          usedFallbackVersion: t.slot.cachedVersion || 'cached',
        };
      }
      throw new Error(`Failed to download ${t.label}: ${err?.message || err}`);
    }
  }

  return {
    ...(needWin ? { winPath: resolvedPaths.win } : {}),
    ...(needLinux ? { linuxPath: resolvedPaths.linux } : {}),
  };
}

export interface PortableConcertFileSpec {
  /** Forward-slash relative path inside `<dest>/concert/` (e.g. `01_Opening.mp4` or `_program_data/card_images/a.jpg`). */
  relPath: string;
  absPath?: string;
  bytes?: Uint8Array;
  sizeBytes: number;
  mtimeMs?: number;
}

export interface PortableConcertManifest {
  exportedProject: ProgramProject;
  playerConfig: PortablePlayerConfig;
  files: PortableConcertFileSpec[];
  totalMediaBytes: number;
  prebundledRelayPack: boolean;
}

export function collectPortableConcertManifest(
  dir: string,
  project: ProgramProject,
  settings: DesktopSettings,
  durations: ReadonlyMap<string, number>,
  opts: {
    appVersion: string;
    prebundleRelayPack?: boolean;
    customRelayPackRaw?: string;
    cachedRelayPackToken?: string | null;
  },
): PortableConcertManifest {
  reconcileSerialFilesOnDisk(dir, project);
  const plan = computeContiguousSerialPlan(project.items, true);
  const exportedProject: ProgramProject = JSON.parse(JSON.stringify(project));

  // Optional encrypted PBRELAY1 ciphertext (strictly validated; NEVER plaintext secrets or passcodes!)
  let prebundledToken: string | undefined;
  if (opts.prebundleRelayPack) {
    const rawCandidate = (opts.customRelayPackRaw || '').trim() || (opts.cachedRelayPackToken || '').trim();
    const extracted = extractRelaySetupToken(rawCandidate);
    if (!extracted) {
      throw new Error(
        'Pre-bundle Encrypted Cloud Relay Setup is checked, but no valid PBRELAY1 setup pack was found. Import or paste a PBRELAY1 setup pack, or uncheck Pre-bundle to enter it at the hall.',
      );
    }
    prebundledToken = extracted;
  }

  const files: PortableConcertFileSpec[] = [];
  const seenRel = new Set<string>();
  const addDiskFile = (relPath: string, absPath: string) => {
    const norm = sanitizeSyncRelPath(relPath);
    if (!norm || seenRel.has(norm) || !existsSync(absPath)) return;
    const st = statSync(absPath);
    if (!st.isFile()) return;
    seenRel.add(norm);
    files.push({ relPath: norm, absPath, sizeBytes: st.size, mtimeMs: st.mtimeMs });
  };

  // 1. Built playable segment files (01_..., 02_...) + raw_outputs for live video side-card switching + card images
  const durationRecord: Record<string, number> = {};
  for (const it of exportedProject.items) {
    const dSec = durations.get(it.id);
    if (typeof dSec === 'number' && Number.isFinite(dSec) && dSec > 0) {
      durationRecord[it.id] = Math.round(dSec * 100) / 100;
    }
    if (it.diskFile) {
      const srcDisk = join(dir, it.diskFile);
      const targetName = basename(it.diskFile);
      if (existsSync(srcDisk)) {
        it.diskFile = targetName;
        addDiskFile(targetName, srcDisk);
      }
    }
    for (const rawExt of ['.mp4', '.mp3'] as const) {
      const rawBase = `${it.id}${rawExt}`;
      const srcRaw = join(dir, DATA_DIR, 'raw_outputs', rawBase);
      if (existsSync(srcRaw)) {
        addDiskFile(`${DATA_DIR}/raw_outputs/${rawBase}`, srcRaw);
      }
    }
    for (const card of it.displayCards || []) {
      if (card?.imageFile) {
        const imgBase = basename(card.imageFile);
        const srcImg = join(dir, DATA_DIR, 'card_images', imgBase);
        if (existsSync(srcImg)) {
          addDiskFile(`${DATA_DIR}/card_images/${imgBase}`, srcImg);
        }
      }
    }
  }

  // 2. Program Notes Cover Image (shown on Concert Lobby screen & Audience phones!)
  if (exportedProject.notes?.coverImageFile) {
    const covBase = basename(exportedProject.notes.coverImageFile);
    const srcCov = join(dir, DATA_DIR, 'notes_images', covBase);
    if (existsSync(srcCov)) {
      addDiskFile(`${DATA_DIR}/notes_images/${covBase}`, srcCov);
    }
  }

  // 3. Soft Lobby Music (project-specific OR snapshot Dad's global default lobby music so zero Settings needed!)
  if (exportedProject.lobbyMusicFile) {
    const lbBase = basename(exportedProject.lobbyMusicFile);
    const srcLb = join(dir, DATA_DIR, lbBase);
    if (existsSync(srcLb)) {
      addDiskFile(`${DATA_DIR}/${lbBase}`, srcLb);
    }
  } else if (settings.lobbyMusicPath && existsSync(settings.lobbyMusicPath)) {
    const ext = extname(settings.lobbyMusicPath).toLowerCase() || '.mp3';
    const bundledName = `lobby_music_default${ext}`;
    exportedProject.lobbyMusicFile = bundledName;
    addDiskFile(`${DATA_DIR}/${bundledName}`, settings.lobbyMusicPath);
  }

  // 4. Snapshot Portable Player config (pre-probed durations + show defaults + optional encrypted PBRELAY1 ciphertext)
  const playerConfig: PortablePlayerConfig = {
    format: 'program-builder-portable-concert',
    version: 1,
    exportedAt: new Date().toISOString(),
    exportedByAppVersion: opts.appVersion,
    durations: durationRecord,
    defaultConcertWaitBetween: Boolean(settings.defaultConcertWaitBetween),
    nextProgramTeaser: (settings.nextProgramTeaser || '').trim(),
    defaultMaxAudience: Math.max(5, Math.min(200, Math.round(Number(settings.relayDefaultMaxAudience) || 50))),
    ...(prebundledToken ? { prebundledRelayPack: prebundledToken } : {}),
  };

  const projectBytes = Buffer.from(serializeProject(exportedProject), 'utf8');
  const configBytes = Buffer.from(JSON.stringify(playerConfig, null, 2) + '\n', 'utf8');
  files.push({ relPath: `${DATA_DIR}/${PROJECT_JSON}`, bytes: projectBytes, sizeBytes: projectBytes.byteLength });
  files.push({ relPath: `${DATA_DIR}/${PLAYER_CONFIG_JSON}`, bytes: configBytes, sizeBytes: configBytes.byteLength });

  const totalMediaBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);
  return {
    exportedProject,
    playerConfig,
    files,
    totalMediaBytes,
    prebundledRelayPack: Boolean(prebundledToken),
  };
}

export function tryGetFreeSpaceBytes(targetPath?: string): number | undefined {
  if (!targetPath || !targetPath.trim()) return undefined;
  let cur = resolve(targetPath);
  for (let i = 0; i < 16; i++) {
    if (existsSync(cur)) {
      try {
        const st = statfsSync(cur);
        const free = Number(st.bavail) * Number(st.bsize);
        return Number.isFinite(free) && free >= 0 ? free : undefined;
      } catch {
        return undefined;
      }
    }
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return undefined;
}

export function estimatePortablePlayerExport(
  dir: string,
  project: ProgramProject,
  settings: DesktopSettings,
  durations: ReadonlyMap<string, number>,
  userDataDir: string,
  appVersion: string,
  opts: { targetOs: PortablePlayerTargetOs; targetPath?: string },
): PortablePlayerExportEstimate {
  const manifest = collectPortableConcertManifest(dir, project, settings, durations, { appVersion });
  const rtStatus = getPortableRuntimeStatus(userDataDir, appVersion);
  const needWin = opts.targetOs === 'win' || opts.targetOs === 'both';
  const needLinux = opts.targetOs === 'linux' || opts.targetOs === 'both';
  const runtimeBytes =
    (needWin ? (rtStatus.win.sizeBytes || ESTIMATED_SINGLE_RUNTIME_BYTES) : 0)
    + (needLinux ? (rtStatus.linux.sizeBytes || ESTIMATED_SINGLE_RUNTIME_BYTES) : 0);
  const estimatedTotalBytes = manifest.totalMediaBytes + runtimeBytes + 2 * 1024 * 1024;
  const freeBytes = tryGetFreeSpaceBytes(opts.targetPath);
  return {
    concertMediaBytes: manifest.totalMediaBytes,
    concertFileCount: manifest.files.length,
    runtimeBytes,
    estimatedTotalBytes,
    ...(freeBytes !== undefined ? { freeBytes, hasEnoughSpace: freeBytes >= estimatedTotalBytes } : {}),
  };
}

export function buildPortableReadmeText(
  project: ProgramProject,
  targetOs: PortablePlayerTargetOs,
  prebundledRelayPack: boolean,
): string {
  const lines = [
    `CONCERT PLAYER — ${project.title}`,
    project.eventDate ? `Date: ${project.eventDate}${project.eventTime ? ` at ${project.eventTime}` : ''}` : '',
    project.venue ? `Venue: ${project.venue}` : '',
    '',
    'ZERO-INSTALL CONCERT MODE (100% OFFLINE MEDIA + LIVE CLOUD RELAY)',
    '=================================================================',
    '',
  ].filter((l, idx) => idx < 3 ? Boolean(l) : true);

  if (targetOs === 'win' || targetOs === 'both') {
    lines.push(
      'ON WINDOWS:',
      `  1. Double-click ${PORTABLE_WIN_LAUNCHER_NAME}`,
      '  2. First time on a new Windows laptop: if Windows Defender shows',
      '     "Windows protected your PC", click "More info" -> "Run anyway".',
      '',
    );
  }
  if (targetOs === 'linux' || targetOs === 'both') {
    lines.push(
      'ON LINUX (Ubuntu / Kubuntu / Debian):',
      `  - From local disk: mark ${PORTABLE_LINUX_LAUNCHER_NAME} executable (chmod +x) and double-click it.`,
      `  - Straight off a FAT32/exFAT USB stick: run  sh ${PORTABLE_LINUX_HELPER_NAME}`,
      '    (automatically handles USB noexec without copying the large concert/ videos!).',
      '',
    );
  }
  lines.push(
    'AT THE CONCERT HALL:',
    prebundledRelayPack
      ? '  - Encrypted Cloud Relay setup is pre-bundled safely inside concert/.'
      : '  - Have your .pbrelay file, QR image, or WhatsApp PBRELAY1 code ready.',
    '  - Type the spoken family passcode to connect Dad’s Phone Remote & Audience Live Cards.',
    '  - No hall Wi-Fi? Click "Start Offline (Without Cloud Relay)" to run Concert Mode offline.',
    '  - Security: Your Relay key stays strictly in memory and disappears completely on Quit.',
    '',
    'IMPORTANT: Keep the concert/ folder right next to the Play_Concert launcher.',
  );
  return lines.join('\r\n') + '\r\n';
}

export function buildLinuxUsbLauncherScript(): string {
  return [
    '#!/usr/bin/env sh',
    '# Helper for launching Play_Concert_Linux.AppImage even from FAT32/exFAT/noexec USB drives.',
    'set -eu',
    'SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)',
    `APPIMG="$SCRIPT_DIR/${PORTABLE_LINUX_LAUNCHER_NAME}"`,
    'CONCERT_DIR="$SCRIPT_DIR/concert"',
    'if [ ! -f "$APPIMG" ]; then',
    `  echo "ERROR: ${PORTABLE_LINUX_LAUNCHER_NAME} not found in $SCRIPT_DIR" >&2`,
    '  exit 1',
    'fi',
    '# Try running directly if filesystem permits execution',
    'if [ -x "$APPIMG" ] && "$APPIMG" --concert="$CONCERT_DIR" "$@"; then',
    '  exit 0',
    'fi',
    '# Fallback for FAT32/exFAT or noexec USB mounts: stage ONLY the AppImage in /tmp (never copies concert/ videos!)',
    'TMP_BIN="/tmp/pb-concert-player-$(id -u).AppImage"',
    'if [ ! -f "$TMP_BIN" ] || [ "$(wc -c < "$APPIMG")" != "$(wc -c < "$TMP_BIN" 2>/dev/null || echo 0)" ]; then',
    '  echo "Staging Concert Player runtime into /tmp (keeps concert/ videos on USB)..."',
    '  cp -f "$APPIMG" "$TMP_BIN.tmp" && chmod 755 "$TMP_BIN.tmp" && mv -f "$TMP_BIN.tmp" "$TMP_BIN"',
    'fi',
    'chmod 755 "$TMP_BIN" 2>/dev/null || true',
    'exec "$TMP_BIN" --concert="$CONCERT_DIR" "$@"',
    '',
  ].join('\n');
}

function filesLookIdenticalFat32Safe(srcPath: string, dstPath: string): boolean {
  try {
    if (!existsSync(dstPath)) return false;
    const s = statSync(srcPath);
    const d = statSync(dstPath);
    if (!s.isFile() || !d.isFile()) return false;
    if (s.size !== d.size) return false;
    // FAT32 stores modification timestamps with 2-second granularity!
    return Math.abs(s.mtimeMs - d.mtimeMs) <= 2500;
  } catch {
    return false;
  }
}

async function copyFileChunked(
  srcPath: string,
  dstPath: string,
  signal?: AbortSignal,
  onBytes?: (delta: number) => void,
): Promise<void> {
  mkdirSync(dirname(dstPath), { recursive: true });
  const tmp = `${dstPath}.tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const rs = createReadStream(srcPath, { highWaterMark: 512 * 1024 });
  const ws = createWriteStream(tmp, { highWaterMark: 512 * 1024 });
  try {
    for await (const chunk of rs) {
      if (signal?.aborted) {
        rs.destroy();
        ws.destroy();
        throw new Error('Portable concert export cancelled.');
      }
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (!ws.write(buf)) {
        await new Promise<void>((res, rej) => {
          ws.once('drain', res);
          ws.once('error', rej);
        });
      }
      onBytes?.(buf.byteLength);
    }
    await new Promise<void>((res, rej) => {
      ws.end(() => res());
      ws.once('error', rej);
    });
    renameSync(tmp, dstPath);
    // Preserve mtime for instant future incremental USB re-syncs
    try {
      const st = statSync(srcPath);
      utimesSync(dstPath, st.atime, st.mtime);
    } catch { /* ignore FAT32/permission utimes quirks */ }
  } catch (err) {
    try { if (existsSync(tmp)) rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

export interface HandoutExportItem {
  fileName: string;
  absPath?: string;
  bytes?: Uint8Array;
}

export interface ExportPortableBundleParams {
  dir: string;
  project: ProgramProject;
  settings: DesktopSettings;
  durations: ReadonlyMap<string, number>;
  userDataDir: string;
  appVersion: string;
  opts: PortablePlayerExportOpts;
  cachedRelayPackToken?: string | null;
  handouts?: HandoutExportItem[];
  emit: (ev: ProgressEvent) => void;
  jobId: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  extraBlockedDirs?: string[];
  _testLatestJsonUrl?: string;
  _testReleaseBaseUrl?: string;
  _testMinRuntimeBytes?: number;
  _testZip64Threshold?: number;
}

export async function exportPortableConcertBundle(
  params: ExportPortableBundleParams,
): Promise<PortablePlayerExportResult> {
  const { dir, project, settings, durations, userDataDir, appVersion, opts, emit, jobId, signal } = params;

  if (!opts.targetPath || !opts.targetPath.trim()) {
    throw new Error('Choose a destination USB drive, folder, or .zip file first.');
  }

  // 1. Collect concert playback manifest & validate prebundled PBRELAY1 if requested
  const manifest = collectPortableConcertManifest(dir, project, settings, durations, {
    appVersion,
    prebundleRelayPack: opts.prebundleRelayPack,
    customRelayPackRaw: opts.customRelayPackRaw,
    cachedRelayPackToken: params.cachedRelayPackToken,
  });

  // 2. Ensure requested Windows / Linux portable runtimes are cached & SHA-256 verified
  const runtimes = await ensurePortableRuntimes({
    userDataDir,
    appVersion,
    targetOs: opts.targetOs,
    emit,
    jobId,
    signal,
    fetchImpl: params.fetchImpl,
    latestJsonUrl: params._testLatestJsonUrl,
    releaseBaseUrl: params._testReleaseBaseUrl,
    _testMinBytes: params._testMinRuntimeBytes,
  });

  if (signal?.aborted) throw new Error('Portable concert export cancelled.');

  // 3. Build complete output file list (launchers + helpers + concert/ + optional Printable_Handouts/)
  interface BundleOutputEntry {
    relPath: string;
    absPath?: string;
    bytes?: Uint8Array;
    sizeBytes: number;
    unixMode?: number;
    alwaysOverwrite?: boolean;
  }
  const bundleEntries: BundleOutputEntry[] = [];
  const needWin = opts.targetOs === 'win' || opts.targetOs === 'both';
  const needLinux = opts.targetOs === 'linux' || opts.targetOs === 'both';

  if (needWin && runtimes.winPath) {
    bundleEntries.push({
      relPath: PORTABLE_WIN_LAUNCHER_NAME,
      absPath: runtimes.winPath,
      sizeBytes: statSync(runtimes.winPath).size,
      unixMode: 0o755,
    });
  }
  if (needLinux && runtimes.linuxPath) {
    bundleEntries.push({
      relPath: PORTABLE_LINUX_LAUNCHER_NAME,
      absPath: runtimes.linuxPath,
      sizeBytes: statSync(runtimes.linuxPath).size,
      unixMode: 0o755,
    });
    const shBytes = Buffer.from(buildLinuxUsbLauncherScript(), 'utf8');
    bundleEntries.push({
      relPath: PORTABLE_LINUX_HELPER_NAME,
      bytes: shBytes,
      sizeBytes: shBytes.byteLength,
      unixMode: 0o755,
      alwaysOverwrite: true,
    });
  }
  const readmeBytes = Buffer.from(
    buildPortableReadmeText(project, opts.targetOs, manifest.prebundledRelayPack),
    'utf8',
  );
  bundleEntries.push({
    relPath: PORTABLE_README_NAME,
    bytes: readmeBytes,
    sizeBytes: readmeBytes.byteLength,
    unixMode: 0o644,
    alwaysOverwrite: true,
  });

  for (const f of manifest.files) {
    bundleEntries.push({
      relPath: `concert/${f.relPath}`,
      absPath: f.absPath,
      bytes: f.bytes,
      sizeBytes: f.sizeBytes,
      unixMode: 0o644,
      alwaysOverwrite: Boolean(f.bytes),
    });
  }

  let includedHandoutsCount = 0;
  if (opts.includePrintableHandouts && params.handouts?.length) {
    for (const h of params.handouts) {
      if (h.bytes) {
        bundleEntries.push({
          relPath: `Printable_Handouts/${h.fileName}`,
          bytes: h.bytes,
          sizeBytes: h.bytes.byteLength,
          unixMode: 0o644,
          alwaysOverwrite: true,
        });
        includedHandoutsCount++;
      } else if (h.absPath && existsSync(h.absPath)) {
        bundleEntries.push({
          relPath: `Printable_Handouts/${h.fileName}`,
          absPath: h.absPath,
          sizeBytes: statSync(h.absPath).size,
          unixMode: 0o644,
          alwaysOverwrite: true,
        });
        includedHandoutsCount++;
      }
    }
  }

  const totalBytes = bundleEntries.reduce((acc, e) => acc + e.sizeBytes, 0);

  // 4. Destination Mode A: Streaming ZIP64 (.zip)
  if (opts.destination === 'zip') {
    const absZip = resolve(opts.targetPath);
    const freeBytes = tryGetFreeSpaceBytes(dirname(absZip));
    if (freeBytes !== undefined && freeBytes < totalBytes + 16 * 1024 * 1024) {
      const needGb = (totalBytes / (1024 ** 3)).toFixed(2);
      const freeGb = (freeBytes / (1024 ** 3)).toFixed(2);
      throw new Error(`Not enough free disk space for Portable ZIP (needs ~${needGb} GB, only ${freeGb} GB free).`);
    }

    const rootFolder = sanitizeFolderNameForExport(opts.subfolderName || defaultPortableFolderName(project));
    const zipEntries: Zip64Entry[] = bundleEntries.map((e) => ({
      zipPath: `${rootFolder}/${e.relPath}`,
      absPath: e.absPath,
      bytes: e.bytes,
      unixMode: e.unixMode,
    }));

    const zipRes = await writeZip64StoreStream({
      destZipPath: absZip,
      entries: zipEntries,
      signal,
      _zip64Threshold: params._testZip64Threshold,
      onProgress: (p) => {
        const pct = 42 + Math.round((p.bytesWritten / Math.max(1, p.totalBytes)) * 56);
        emit({
          jobId,
          kind: 'usb',
          title: 'Creating Portable Concert Player (.zip)…',
          detail: `${p.entryIndex + 1}/${p.entryCount}: ${basename(p.entryName)}`,
          pct: Math.min(98, pct),
          cancellable: true,
        });
      },
    });

    emit({
      jobId,
      kind: 'usb',
      title: 'Portable Concert Player (.zip) ready!',
      detail: absZip,
      pct: 100,
      done: true,
    });

    return {
      destination: 'zip',
      destPath: zipRes.zipPath,
      targetOs: opts.targetOs,
      copiedFiles: zipRes.entryCount,
      skippedUnchangedFiles: 0,
      prunedStaleFiles: 0,
      totalBytes: zipRes.totalBytes,
      usedFallbackRuntimeVersion: runtimes.usedFallbackVersion,
      prebundledRelayPack: manifest.prebundledRelayPack,
      includedHandoutsCount,
    };
  }

  // 5. Destination Mode B & C: USB Drive or Folder on This PC (with Safe Wipe Guard + Smart Incremental Re-Sync)
  const absTarget = resolve(opts.targetPath);
  mkdirSync(absTarget, { recursive: true });

  if (opts.destination === 'usb' && opts.wipeTargetFirst) {
    const safety = checkSafeToWipeTarget(absTarget, settings, dir, params.extraBlockedDirs);
    if (!safety.canWipe) {
      throw new Error(safety.reason || 'For safety, erasing this destination folder is blocked.');
    }
    const existing = readdirSync(absTarget).filter((n) => !USB_PROTECTED_NAMES.has(n.toLowerCase()));
    for (let i = 0; i < existing.length; i++) {
      if (signal?.aborted) throw new Error('Portable concert export cancelled.');
      emit({
        jobId,
        kind: 'usb',
        title: 'Clearing existing files on USB drive…',
        detail: `Removing ${i + 1}/${existing.length}: ${existing[i]}`,
        pct: 40 + Math.round(((i + 1) / Math.max(1, existing.length)) * 6),
        cancellable: true,
      });
      rmSync(join(absTarget, existing[i]), { recursive: true, force: true });
    }
  }

  const cleanSub = opts.subfolderName ? sanitizeFolderNameForExport(opts.subfolderName, '') : '';
  const destRoot = cleanSub ? join(absTarget, cleanSub) : absTarget;
  mkdirSync(destRoot, { recursive: true });

  // Compute exact delta bytes needed (accounting for incremental skips!) for free-space verification
  let deltaBytesNeeded = 0;
  for (const e of bundleEntries) {
    const dst = join(destRoot, ...e.relPath.split('/'));
    if (!e.alwaysOverwrite && e.absPath && filesLookIdenticalFat32Safe(e.absPath, dst)) continue;
    deltaBytesNeeded += e.sizeBytes;
  }
  const freeBytes = tryGetFreeSpaceBytes(destRoot);
  if (freeBytes !== undefined && freeBytes < deltaBytesNeeded + 8 * 1024 * 1024) {
    const needMb = (deltaBytesNeeded / (1024 * 1024)).toFixed(0);
    const freeMb = (freeBytes / (1024 * 1024)).toFixed(0);
    throw new Error(`Not enough free space at destination (needs ~${needMb} MB more, only ${freeMb} MB free).`);
  }

  let copiedFiles = 0;
  let skippedUnchangedFiles = 0;
  let writtenBytes = 0;
  const totalDelta = Math.max(1, deltaBytesNeeded);

  for (let i = 0; i < bundleEntries.length; i++) {
    if (signal?.aborted) throw new Error('Portable concert export cancelled.');
    const e = bundleEntries[i];
    const dst = join(destRoot, ...e.relPath.split('/'));

    if (!e.alwaysOverwrite && e.absPath && filesLookIdenticalFat32Safe(e.absPath, dst)) {
      skippedUnchangedFiles++;
      emit({
        jobId,
        kind: 'usb',
        title: 'Syncing Portable Concert Player…',
        detail: `Unchanged (${i + 1}/${bundleEntries.length}): ${basename(e.relPath)}`,
        pct: Math.min(96, 46 + Math.round((writtenBytes / totalDelta) * 50)),
        cancellable: true,
      });
      continue;
    }

    emit({
      jobId,
      kind: 'usb',
      title: opts.destination === 'usb' ? 'Copying Portable Concert Player to USB…' : 'Exporting Portable Concert Player…',
      detail: `${i + 1}/${bundleEntries.length}: ${basename(e.relPath)}`,
      pct: Math.min(96, 46 + Math.round((writtenBytes / totalDelta) * 50)),
      cancellable: true,
    });

    if (e.bytes) {
      mkdirSync(dirname(dst), { recursive: true });
      atomicWriteFile(dst, e.bytes);
      writtenBytes += e.bytes.byteLength;
    } else if (e.absPath) {
      let lastPctEmit = writtenBytes;
      await copyFileChunked(e.absPath, dst, signal, (delta) => {
        writtenBytes += delta;
        if (writtenBytes - lastPctEmit >= 2 * 1024 * 1024) {
          lastPctEmit = writtenBytes;
          emit({
            jobId,
            kind: 'usb',
            title: opts.destination === 'usb' ? 'Copying Portable Concert Player to USB…' : 'Exporting Portable Concert Player…',
            detail: `${i + 1}/${bundleEntries.length}: ${basename(e.relPath)} (${(writtenBytes / (1024 * 1024)).toFixed(0)} MB)`,
            pct: Math.min(96, 46 + Math.round((writtenBytes / totalDelta) * 50)),
            cancellable: true,
          });
        }
      });
    }
    if (e.unixMode && process.platform !== 'win32') {
      try { chmodSync(dst, e.unixMode); } catch { /* ignore FAT32/exFAT chmod restrictions */ }
    }
    copiedFiles++;
  }

  // Prune stale deleted concert media files inside `<destRoot>/concert/` during incremental sync
  let prunedStaleFiles = 0;
  const expectedConcertRel = new Set(manifest.files.map((f) => f.relPath));
  const concertDir = join(destRoot, 'concert');
  if (existsSync(concertDir)) {
    try {
      for (const name of readdirSync(concertDir)) {
        const full = join(concertDir, name);
        if (!MEDIA_PRUNE_EXT_RE.test(name)) continue;
        if (!expectedConcertRel.has(name) && statSync(full).isFile()) {
          rmSync(full, { force: true });
          prunedStaleFiles++;
        }
      }
    } catch { /* ignore */ }
    for (const sub of ['raw_outputs', 'card_images', 'notes_images'] as const) {
      const subDir = join(concertDir, DATA_DIR, sub);
      if (!existsSync(subDir)) continue;
      try {
        for (const name of readdirSync(subDir)) {
          const rel = `${DATA_DIR}/${sub}/${name}`;
          const full = join(subDir, name);
          if (!expectedConcertRel.has(rel) && statSync(full).isFile()) {
            rmSync(full, { force: true });
            prunedStaleFiles++;
          }
        }
      } catch { /* ignore */ }
    }
  }

  emit({
    jobId,
    kind: 'usb',
    title: 'Portable Concert Player ready!',
    detail: destRoot,
    pct: 100,
    done: true,
  });

  return {
    destination: opts.destination,
    destPath: destRoot,
    targetOs: opts.targetOs,
    copiedFiles,
    skippedUnchangedFiles,
    prunedStaleFiles,
    totalBytes,
    usedFallbackRuntimeVersion: runtimes.usedFallbackVersion,
    prebundledRelayPack: manifest.prebundledRelayPack,
    includedHandoutsCount,
  };
}

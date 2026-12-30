// Auto-downloads, verifies, and updates yt-dlp, official yt-dlp/FFmpeg-Builds (Linux + Windows),
// and the bundled Node JS runtime shim inside <userData>/bin/ so the user never touches a terminal.
//
// Why official yt-dlp/FFmpeg-Builds instead of static-glibc ffmpeg-static b6.1.1:
// - Static-glibc Linux builds crash with SIGSEGV (exit code -11) inside getaddrinfo()/libnss when
//   FFmpeg fetches HTTPS HLS streams on modern Linux distros (Ubuntu 22/24/26, Debian, Fedora, Arch).
// - yt-dlp/FFmpeg-Builds links dynamically against base system libc/libresolv on Linux (zero NSS
//   segfaults) and includes yt-dlp's own HLS/DASH/AAC patches on both Linux and Windows!
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';
import { downloadFile, fetchJson, fetchText } from './downloader';
import type { ProgressEvent, ToolingStatus } from '../../../src/lib/program-desktop';

const isWin = () => process.platform === 'win32';

export const FFMPEG_BUNDLE_ID = 'yt-dlp-ffmpeg-gpl-v1';
export const FFMPEG_LINUX_URL = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-linux64-gpl.tar.xz';
export const FFMPEG_WIN_URL = 'https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl-shared.zip';

export interface ToolPaths {
  binDir: string;
  ytDlp: string;
  ffmpeg: string;
  ffprobe: string;
  nodeShim: string;
}

export function getToolPaths(userDataDir: string): ToolPaths {
  const binDir = join(userDataDir, 'bin');
  const ext = isWin() ? '.exe' : '';
  return {
    binDir,
    ytDlp: join(binDir, `yt-dlp${ext}`),
    ffmpeg: join(binDir, `ffmpeg${ext}`),
    ffprobe: join(binDir, `ffprobe${ext}`),
    nodeShim: join(binDir, isWin() ? 'node-runtime.cmd' : 'node-runtime.sh'),
  };
}

export function ffmpegBundleMarkerPath(userDataDir: string): string {
  return join(getToolPaths(userDataDir).binDir, 'ffmpeg-bundle.json');
}

/**
 * Returns true ONLY when the modern official yt-dlp/FFmpeg-Builds bundle (`FFMPEG_BUNDLE_ID`)
 * is cleanly installed — automatically triggering a seamless self-healing upgrade on existing
 * Linux & Windows machines that still have the older static-glibc `b6.1.1` binary!
 */
export function isFfmpegBundleCurrent(userDataDir: string, platform: NodeJS.Platform = process.platform): boolean {
  const binDir = join(userDataDir, 'bin');
  const ext = platform === 'win32' ? '.exe' : '';
  const ffmpegPath = join(binDir, `ffmpeg${ext}`);
  const ffprobePath = join(binDir, `ffprobe${ext}`);
  const markerPath = join(binDir, 'ffmpeg-bundle.json');
  if (!existsSync(ffmpegPath) || !existsSync(ffprobePath) || !existsSync(markerPath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(markerPath, 'utf8'));
    if (parsed?.id !== FFMPEG_BUNDLE_ID) return false;
    if (platform === 'win32') {
      const files = readdirSync(binDir);
      if (!files.some((f) => /^avcodec-\d+\.dll$/i.test(f))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function replaceFileSafe(srcPath: string, destPath: string, executable = false): void {
  try {
    if (existsSync(destPath)) rmSync(destPath, { force: true });
    renameSync(srcPath, destPath);
  } catch {
    // Cross-device rename (EXDEV when tmpdir is on a different mount than ~/.config) -> copy + delete
    copyFileSync(srcPath, destPath);
    rmSync(srcPath, { force: true });
  }
  if (executable && process.platform !== 'win32') {
    chmodSync(destPath, 0o755);
  }
}

/**
 * Streams a Windows `yt-dlp/FFmpeg-Builds` shared `.zip` archive via `fflate` and extracts ONLY
 * `bin/ffmpeg.exe`, `bin/ffprobe.exe`, and `bin/*.dll` (skipping `ffplay.exe` & docs) atomically
 * into `destBinDir` — zero PowerShell/external unzip dependency and tiny memory footprint!
 */
export async function extractWindowsFfmpegZip(zipPath: string, destBinDir: string): Promise<string[]> {
  mkdirSync(destBinDir, { recursive: true });
  const stageDir = mkdtempSync(join(tmpdir(), 'pb-ffwin-'));
  const extractedNames: string[] = [];
  try {
    await new Promise<void>((resolveP, rejectP) => {
      let failed: Error | null = null;
      const fail = (err: unknown) => {
        if (failed) return;
        failed = err instanceof Error ? err : new Error(String(err));
        rejectP(failed);
      };
      const uz = new Unzip((file) => {
        const norm = String(file.name || '').replace(/\\/g, '/');
        if (!/\/bin\/(ffmpeg\.exe|ffprobe\.exe|[^/]+\.dll)$/i.test(norm)) return;
        const base = basename(norm);
        if (!base || base.includes('..') || base.includes('/') || base.includes('\\')) return;
        const outPath = join(stageDir, base);
        let fd: number | null = null;
        try {
          fd = openSync(outPath, 'w');
        } catch (e) {
          fail(e);
          return;
        }
        file.ondata = (err, data, final) => {
          if (err) {
            if (fd !== null) { try { closeSync(fd); } catch { /* ignore */ } fd = null; }
            fail(err);
            return;
          }
          if (fd !== null && data.length > 0) {
            try {
              writeSync(fd, data);
            } catch (e) {
              try { closeSync(fd); } catch { /* ignore */ }
              fd = null;
              fail(e);
              return;
            }
          }
          if (final) {
            if (fd !== null) { try { closeSync(fd); } catch { /* ignore */ } fd = null; }
            extractedNames.push(base);
          }
        };
        file.start();
      });
      uz.register(UnzipInflate);
      uz.register(UnzipPassThrough);

      const rs = createReadStream(zipPath, { highWaterMark: 256 * 1024 });
      rs.on('data', (chunk) => {
        if (failed) { rs.destroy(); return; }
        try {
          uz.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk as any), false);
        } catch (e) {
          rs.destroy();
          fail(e);
        }
      });
      rs.on('end', () => {
        if (failed) return;
        try {
          uz.push(new Uint8Array(0), true);
          if (!failed) resolveP();
        } catch (e) {
          fail(e);
        }
      });
      rs.on('error', fail);
    });

    const lowerSet = new Set(extractedNames.map((n) => n.toLowerCase()));
    if (!lowerSet.has('ffmpeg.exe') || !lowerSet.has('ffprobe.exe')) {
      throw new Error('FFmpeg Windows archive did not contain ffmpeg.exe and ffprobe.exe.');
    }

    // Remove any stale old DLLs from a prior version before moving the matched set in
    try {
      for (const f of readdirSync(destBinDir)) {
        if (/^(avcodec|avdevice|avfilter|avformat|avutil|postproc|swresample|swscale)-\d+\.dll$/i.test(f)) {
          rmSync(join(destBinDir, f), { force: true });
        }
      }
    } catch { /* ignore */ }

    for (const name of extractedNames) {
      replaceFileSafe(join(stageDir, name), join(destBinDir, name), false);
    }
    return extractedNames;
  } finally {
    rmSync(stageDir, { recursive: true, force: true });
  }
}

function findExtractedBinary(rootDir: string, targetName: string): string | null {
  const stack = [rootDir];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, ent.name);
      if (ent.isDirectory()) stack.push(full);
      else if (ent.isFile() && ent.name === targetName) return full;
    }
  }
  return null;
}

/**
 * Extracts `bin/ffmpeg` and `bin/ffprobe` from a Linux `yt-dlp/FFmpeg-Builds` `.tar.xz` archive
 * cleanly into `destBinDir` (works on GNU tar, BSD tar, and BusyBox tar).
 */
export function extractLinuxFfmpegTarXz(tarXzPath: string, destBinDir: string): string[] {
  mkdirSync(destBinDir, { recursive: true });
  const stageDir = mkdtempSync(join(tmpdir(), 'pb-fflin-'));
  try {
    // Fast selective GNU tar extraction first
    let res = spawnSync(
      'tar',
      ['-xJf', tarXzPath, '-C', stageDir, '--wildcards', '--strip-components=2', '*/bin/ffmpeg', '*/bin/ffprobe'],
      { encoding: 'utf8', timeout: 120_000 },
    );
    if (res.status !== 0 || !existsSync(join(stageDir, 'ffmpeg')) || !existsSync(join(stageDir, 'ffprobe'))) {
      // Fallback for non-GNU tar implementations without --wildcards
      res = spawnSync('tar', ['-xJf', tarXzPath, '-C', stageDir], { encoding: 'utf8', timeout: 120_000 });
      if (res.status !== 0) {
        throw new Error(`Could not extract FFmpeg archive: ${(res.stderr || `tar exited with code ${res.status}`).trim().slice(-200)}`);
      }
    }
    const foundFfmpeg = existsSync(join(stageDir, 'ffmpeg'))
      ? join(stageDir, 'ffmpeg')
      : findExtractedBinary(stageDir, 'ffmpeg');
    const foundFfprobe = existsSync(join(stageDir, 'ffprobe'))
      ? join(stageDir, 'ffprobe')
      : findExtractedBinary(stageDir, 'ffprobe');
    if (!foundFfmpeg || !foundFfprobe) {
      throw new Error('FFmpeg Linux archive did not contain ffmpeg and ffprobe.');
    }
    replaceFileSafe(foundFfmpeg, join(destBinDir, 'ffmpeg'), true);
    replaceFileSafe(foundFfprobe, join(destBinDir, 'ffprobe'), true);
    return ['ffmpeg', 'ffprobe'];
  } finally {
    rmSync(stageDir, { recursive: true, force: true });
  }
}

/**
 * Writes a tiny executable shim that invokes Electron's built-in Node runtime (`ELECTRON_RUN_AS_NODE=1`)
 * so yt-dlp always has a modern JS runtime for YouTube signature challenges with zero extra installs.
 */
export function ensureNodeRuntimeShim(userDataDir: string): string {
  const p = getToolPaths(userDataDir);
  mkdirSync(p.binDir, { recursive: true });
  const exe = process.execPath;
  if (isWin()) {
    const bat = `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${exe}" %*\r\n`;
    writeFileSync(p.nodeShim, bat, 'utf8');
  } else {
    const sh = `#!/bin/sh\nexport ELECTRON_RUN_AS_NODE=1\nexec "${exe.replace(/"/g, '\\"')}" "$@"\n`;
    writeFileSync(p.nodeShim, sh, 'utf8');
    chmodSync(p.nodeShim, 0o755);
  }
  return p.nodeShim;
}

export function readYtDlpVersion(ytDlpPath: string): string {
  if (!existsSync(ytDlpPath)) return '';
  try {
    return execFileSync(ytDlpPath, ['--version'], { encoding: 'utf8', timeout: 8000, windowsHide: true }).trim();
  } catch {
    return '';
  }
}

export function getToolingStatus(userDataDir: string): ToolingStatus {
  const p = getToolPaths(userDataDir);
  const modelsDir = join(userDataDir, 'models');
  const ytDlpInstalled = existsSync(p.ytDlp);
  const bundleCurrent = isFfmpegBundleCurrent(userDataDir);
  const ffmpegInstalled = bundleCurrent && existsSync(p.ffmpeg);
  const ffprobeInstalled = bundleCurrent && existsSync(p.ffprobe);
  const kokoroInstalled = existsSync(join(modelsDir, 'kokoro', 'model_quantized.onnx'))
    && existsSync(join(modelsDir, 'kokoro', 'voices', 'bf_emma.bin'))
    && existsSync(join(modelsDir, 'kokoro', 'voices', 'hf_alpha.bin'));

  const missing: ToolingStatus['missing'] = [];
  if (!ytDlpInstalled) missing.push('yt-dlp');
  if (!ffmpegInstalled) missing.push('ffmpeg');
  if (!ffprobeInstalled) missing.push('ffprobe');
  if (!kokoroInstalled) missing.push('kokoro');

  return {
    ready: missing.length === 0,
    ytDlpInstalled,
    ytDlpVersion: ytDlpInstalled ? readYtDlpVersion(p.ytDlp) : '',
    ffmpegInstalled,
    ffprobeInstalled,
    kokoroInstalled,
    missing,
    binDir: p.binDir,
    modelsDir,
  };
}

/** Resolves official yt-dlp binary URL & SHA-256 directly from yt-dlp's latest GitHub Release. */
async function resolveLatestYtDlp(signal?: AbortSignal): Promise<{ url: string; sha256?: string; tag: string }> {
  const assetName = isWin() ? 'yt-dlp.exe' : 'yt-dlp_linux';
  try {
    const rel = await fetchJson<any>('https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest', {}, signal);
    const tag = String(rel.tag_name || 'latest');
    const asset = (rel.assets || []).find((a: any) => a.name === assetName);
    const sumsAsset = (rel.assets || []).find((a: any) => a.name === 'SHA2-256SUMS');
    let sha256: string | undefined;
    if (sumsAsset?.browser_download_url) {
      try {
        const sums = await fetchText(sumsAsset.browser_download_url, {}, signal);
        const line = sums.split(/\r?\n/).find((l) => l.trim().endsWith(` ${assetName}`) || l.trim().endsWith(` *${assetName}`));
        if (line) sha256 = line.trim().split(/\s+/)[0];
      } catch { /* fallback to URL without hash if rate-limited */ }
    }
    if (asset?.browser_download_url) return { url: asset.browser_download_url, sha256, tag };
  } catch { /* fallback to stable latest/download redirect */ }
  return {
    url: `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName}`,
    tag: 'latest',
  };
}

export async function installYtDlp(
  userDataDir: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<string> {
  const p = getToolPaths(userDataDir);
  mkdirSync(p.binDir, { recursive: true });
  emit({ jobId, kind: 'setup', title: 'Downloading YouTube helper', detail: 'Checking latest release…', pct: 2, cancellable: true });
  const info = await resolveLatestYtDlp(signal);
  await downloadFile({
    url: info.url,
    destPath: p.ytDlp,
    expectedSha256: info.sha256,
    executable: true,
    signal,
    onProgress: (pr) => {
      emit({
        jobId,
        kind: 'setup',
        title: 'Downloading YouTube helper',
        detail: pr.totalBytes > 0
          ? `${(pr.loadedBytes / 1048576).toFixed(1)} MB of ${(pr.totalBytes / 1048576).toFixed(1)} MB`
          : `${(pr.loadedBytes / 1048576).toFixed(1)} MB downloaded`,
        pct: pr.pct,
        loadedBytes: pr.loadedBytes,
        totalBytes: pr.totalBytes,
        speedBps: pr.speedBps,
        cancellable: true,
      });
    },
  });
  ensureNodeRuntimeShim(userDataDir);
  return readYtDlpVersion(p.ytDlp) || info.tag;
}

export async function installFfmpegPair(
  userDataDir: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<void> {
  if (isFfmpegBundleCurrent(userDataDir)) return;
  const p = getToolPaths(userDataDir);
  mkdirSync(p.binDir, { recursive: true });

  const win = isWin();
  const url = win ? FFMPEG_WIN_URL : FFMPEG_LINUX_URL;
  const archiveTmp = join(tmpdir(), `pb-ffmpeg-${process.pid}-${Date.now()}.${win ? 'zip' : 'tar.xz'}`);

  try {
    emit({
      jobId,
      kind: 'setup',
      title: 'Downloading audio & video studio',
      detail: 'Connecting to official FFmpeg release…',
      pct: 2,
      cancellable: true,
    });
    await downloadFile({
      url,
      destPath: archiveTmp,
      signal,
      onProgress: (pr) => {
        const dlPct = pr.pct >= 0 ? Math.min(88, Math.round(pr.pct * 0.88)) : -1;
        emit({
          jobId,
          kind: 'setup',
          title: 'Downloading audio & video studio',
          detail: pr.totalBytes > 0
            ? `${(pr.loadedBytes / 1048576).toFixed(1)} MB of ${(pr.totalBytes / 1048576).toFixed(1)} MB`
            : `${(pr.loadedBytes / 1048576).toFixed(1)} MB downloaded`,
          pct: dlPct,
          loadedBytes: pr.loadedBytes,
          totalBytes: pr.totalBytes,
          speedBps: pr.speedBps,
          cancellable: true,
        });
      },
    });

    if (signal?.aborted) throw new Error('Download cancelled.');
    emit({
      jobId,
      kind: 'setup',
      title: 'Installing audio & video studio',
      detail: 'Extracting FFmpeg tools…',
      pct: 92,
      cancellable: false,
    });

    if (win) {
      await extractWindowsFfmpegZip(archiveTmp, p.binDir);
    } else {
      extractLinuxFfmpegTarXz(archiveTmp, p.binDir);
    }

    // Smoke-verify both binaries run cleanly on this host OS before stamping the bundle marker!
    const chkFf = spawnSync(p.ffmpeg, ['-version'], { encoding: 'utf8', timeout: 12_000, windowsHide: true });
    const chkFp = spawnSync(p.ffprobe, ['-version'], { encoding: 'utf8', timeout: 12_000, windowsHide: true });
    if (chkFf.status !== 0 || chkFp.status !== 0) {
      throw new Error('Installed FFmpeg binaries failed startup verification on this computer.');
    }

    writeFileSync(
      ffmpegBundleMarkerPath(userDataDir),
      JSON.stringify({ id: FFMPEG_BUNDLE_ID, platform: process.platform, installedAt: new Date().toISOString() }, null, 2) + '\n',
      'utf8',
    );
    emit({
      jobId,
      kind: 'setup',
      title: 'Audio & video studio installed ✓',
      detail: 'Ready for fast YouTube clips and HD concert videos',
      pct: 100,
    });
  } finally {
    rmSync(archiveTmp, { force: true });
  }
}

export async function updateYtDlpNow(
  userDataDir: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ updated: boolean; version: string; message: string }> {
  const p = getToolPaths(userDataDir);
  const before = readYtDlpVersion(p.ytDlp);
  if (!existsSync(p.ytDlp)) {
    const v = await installYtDlp(userDataDir, emit, jobId, signal);
    emit({ jobId, kind: 'yt-update', title: 'YouTube helper installed', detail: `Version ${v}`, pct: 100, done: true });
    return { updated: true, version: v, message: `Installed version ${v}` };
  }

  emit({ jobId, kind: 'yt-update', title: 'Checking for YouTube helper update', detail: `Current version ${before || 'installed'}…`, pct: -1, cancellable: true });
  // Check latest GitHub tag first so we skip re-downloading when already up to date
  try {
    const info = await resolveLatestYtDlp(signal);
    if (info.tag !== 'latest' && before && info.tag === before) {
      emit({ jobId, kind: 'yt-update', title: 'YouTube helper is up to date', detail: `Version ${before}`, pct: 100, done: true });
      return { updated: false, version: before, message: `Already up to date (${before}).` };
    }
    const after = await installYtDlp(userDataDir, (e) => emit({ ...e, kind: 'yt-update' }), jobId, signal);
    emit({ jobId, kind: 'yt-update', title: 'YouTube helper updated', detail: `Version ${after}`, pct: 100, done: true });
    return { updated: after !== before, version: after, message: `Updated to ${after}.` };
  } catch (err: any) {
    // Fallback to yt-dlp -U self-update
    const res = spawnSync(p.ytDlp, ['-U'], { encoding: 'utf8', timeout: 60000, windowsHide: true });
    const after = readYtDlpVersion(p.ytDlp);
    if (res.status === 0) {
      emit({ jobId, kind: 'yt-update', title: 'YouTube helper checked', detail: `Version ${after}`, pct: 100, done: true });
      return { updated: after !== before, version: after, message: after !== before ? `Updated to ${after}.` : `Up to date (${after}).` };
    }
    emit({ jobId, kind: 'yt-update', title: 'Update check skipped', detail: err?.message || 'Offline', pct: 100, done: true, error: err?.message });
    return { updated: false, version: before, message: err?.message || 'Could not reach update server.' };
  }
}

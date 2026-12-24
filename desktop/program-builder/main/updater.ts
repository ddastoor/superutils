// 1-Click In-App Auto-Updater for Program Builder Desktop (Windows NSIS .exe & Linux .AppImage / .deb).
// Uses our battle-tested atomic downloader (302 redirects, stall retry, live MB progress, Cancel cleanup),
// enforces strict official GitHub Release URL allowlist + executable magic-byte verification (MZ / ELF),
// and atomically swaps Linux AppImages in-place or launches the Windows NSIS installer cleanly.
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { ProgressEvent } from '../../../src/lib/program-desktop';
import { downloadFile, type FetchLike } from './downloader';

export const ALLOWED_UPDATE_PREFIX = 'https://github.com/ddastoor/superutils/releases/download/program-builder-desktop/';

export interface UpdateInstallPlan {
  platform: 'windows' | 'linux-appimage' | 'linux-download';
  url: string;
  destPath: string;
  versionLabel: string;
  shouldQuitAndLaunch: boolean;
  relaunchSelfPath?: string;
}

export interface PerformUpdateOpts {
  url: string;
  latestVersion?: string;
  platform: NodeJS.Platform;
  appImagePath?: string;
  downloadsDir: string;
  tempDir?: string;
  emit: (ev: ProgressEvent) => void;
  jobId: string;
  signal?: AbortSignal;
  /** Optional Electron native `net.fetch` transport for OS proxy & cert-store reliability on Windows/Linux. */
  fetchImpl?: FetchLike;
  /** Internal test hook: allow local loopback URL & lower min size during unit tests only. */
  _testAllowLocalUrl?: boolean;
}

function isOfficialUpdateUrl(url: string, allowLocal = false): boolean {
  if (allowLocal && /^http:\/\/127\.0\.0\.1:\d+\//.test(url)) return true;
  return url.startsWith(ALLOWED_UPDATE_PREFIX) && !url.includes('..');
}

function safeVersionTag(v?: string): string {
  const clean = String(v || 'latest').replace(/[^0-9A-Za-z._-]+/g, '').slice(0, 24);
  return clean || 'latest';
}

function hasValidExecutableHeader(filePath: string, expected: 'pe' | 'elf', minBytes: number): boolean {
  if (!existsSync(filePath)) return false;
  const st = statSync(filePath);
  if (st.size < minBytes) return false;
  const head = readFileSync(filePath).subarray(0, 4);
  if (head.length < 4) return false;
  if (expected === 'pe') return head[0] === 0x4d && head[1] === 0x5a; // 'M','Z'
  return head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46; // 0x7F,'E','L','F'
}

function canWriteDir(dir: string): boolean {
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export async function downloadAndStageAppUpdate(opts: PerformUpdateOpts): Promise<UpdateInstallPlan> {
  const allowLocal = Boolean(opts._testAllowLocalUrl);
  const url = String(opts.url || '').trim();
  if (!isOfficialUpdateUrl(url, allowLocal)) {
    throw new Error('Blocked update download from an unrecognized URL.');
  }
  const ver = safeVersionTag(opts.latestVersion);
  const minBytes = allowLocal ? 64 : 5 * 1024 * 1024;
  const baseTmp = opts.tempDir || tmpdir();

  const emitProgress = (loadedBytes: number, totalBytes: number, pct: number) => {
    const mbDone = (loadedBytes / 1048576).toFixed(1);
    const mbTot = totalBytes > 0 ? `${(totalBytes / 1048576).toFixed(1)} MB` : '…';
    opts.emit({
      jobId: opts.jobId,
      kind: 'setup',
      title: `Downloading Program Builder ${ver}…`,
      detail: totalBytes > 0 ? `${mbDone} / ${mbTot}` : `${mbDone} MB downloaded`,
      pct,
      loadedBytes,
      totalBytes,
      cancellable: true,
    });
  };

  // Emit an immediate connecting event BEFORE DNS/TLS/302 handshake so the top strip responds on millisecond 0!
  opts.emit({
    jobId: opts.jobId,
    kind: 'setup',
    title: `Downloading Program Builder ${ver}…`,
    detail: 'Connecting to GitHub…',
    pct: -1,
    cancellable: true,
  });

  // ---- Windows NSIS Installer (.exe) ----
  if (opts.platform === 'win32') {
    const destPath = join(baseTmp, `Program-Builder-Windows-Setup-${ver}-${Date.now().toString(36)}.exe`);
    await downloadFile({
      url,
      destPath,
      signal: opts.signal,
      fetchImpl: opts.fetchImpl,
      onProgress: (p) => emitProgress(p.loadedBytes, p.totalBytes, p.pct),
    });
    if (!hasValidExecutableHeader(destPath, 'pe', minBytes)) {
      rmSync(destPath, { force: true });
      throw new Error('Downloaded Windows installer was incomplete or corrupted. Please try again.');
    }
    opts.emit({
      jobId: opts.jobId,
      kind: 'setup',
      title: `Program Builder ${ver} ready!`,
      detail: 'Launching installer and closing app to update…',
      pct: 100,
      done: true,
    });
    return {
      platform: 'windows',
      url,
      destPath,
      versionLabel: ver,
      shouldQuitAndLaunch: true,
    };
  }

  // ---- Linux AppImage (in-place atomic swap + automatic relaunch!) ----
  const rawAppImage = opts.appImagePath ? resolve(opts.appImagePath) : '';
  if (rawAppImage && existsSync(rawAppImage) && canWriteDir(dirname(rawAppImage))) {
    const parent = dirname(rawAppImage);
    const stagedPath = join(parent, `.${basename(rawAppImage)}.update-${Date.now()}.tmp`);
    try {
      await downloadFile({
        url,
        destPath: stagedPath,
        signal: opts.signal,
        fetchImpl: opts.fetchImpl,
        onProgress: (p) => emitProgress(p.loadedBytes, p.totalBytes, p.pct),
      });
      if (!hasValidExecutableHeader(stagedPath, 'elf', minBytes)) {
        throw new Error('Downloaded Linux AppImage was incomplete or corrupted. Please try again.');
      }
      chmodSync(stagedPath, 0o755);
      renameSync(stagedPath, rawAppImage);
      opts.emit({
        jobId: opts.jobId,
        kind: 'setup',
        title: `Updated to Program Builder ${ver}!`,
        detail: 'Restarting straight into the new version…',
        pct: 100,
        done: true,
      });
      return {
        platform: 'linux-appimage',
        url,
        destPath: rawAppImage,
        versionLabel: ver,
        shouldQuitAndLaunch: true,
        relaunchSelfPath: rawAppImage,
      };
    } catch (err) {
      rmSync(stagedPath, { force: true });
      throw err;
    }
  }

  // ---- Linux fallback (read-only AppImage location or .deb / dev install): save cleanly to Downloads ----
  mkdirSync(opts.downloadsDir, { recursive: true });
  const fileName = url.toLowerCase().endsWith('.deb')
    ? `Program-Builder-Linux-${ver}.deb`
    : `Program-Builder-Linux-${ver}.AppImage`;
  const destPath = join(opts.downloadsDir, fileName);
  await downloadFile({
    url,
    destPath,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
    onProgress: (p) => emitProgress(p.loadedBytes, p.totalBytes, p.pct),
  });
  if (fileName.endsWith('.AppImage')) {
    if (!hasValidExecutableHeader(destPath, 'elf', minBytes)) {
      rmSync(destPath, { force: true });
      throw new Error('Downloaded Linux AppImage was incomplete or corrupted. Please try again.');
    }
    chmodSync(destPath, 0o755);
  }
  opts.emit({
    jobId: opts.jobId,
    kind: 'setup',
    title: `Downloaded Program Builder ${ver}!`,
    detail: `Saved to ${destPath}`,
    pct: 100,
    done: true,
  });
  return {
    platform: 'linux-download',
    url,
    destPath,
    versionLabel: ver,
    shouldQuitAndLaunch: false,
  };
}

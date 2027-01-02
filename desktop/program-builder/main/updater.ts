// 1-Click In-App Auto-Updater for Program Builder Desktop (Windows NSIS .exe & Linux .AppImage / .deb).
// Uses our battle-tested atomic downloader (302 redirects, stall retry, live MB progress, Cancel cleanup),
// enforces strict official GitHub Release URL allowlist + executable magic-byte verification (MZ / ELF),
// and atomically swaps Linux AppImages in-place or launches the Windows NSIS installer cleanly.
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { AppUpdateInfo, ProgressEvent } from '../../../src/lib/program-desktop';
import { downloadFile, fetchJson, type FetchLike } from './downloader';

export const ALLOWED_UPDATE_PREFIX = 'https://github.com/ddastoor/superutils/releases/download/program-builder-desktop/';
export const DEFAULT_LATEST_JSON_URL = `${ALLOWED_UPDATE_PREFIX}latest.json`;

export function isNewerSemver(a: string, b: string): boolean {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return true;
    if ((pa[i] || 0) < (pb[i] || 0)) return false;
  }
  return false;
}

/** Appends a unique cache-busting query string so neither Chromium's disk cache nor GitHub's CDN serves a stale manifest/installer. */
export function appendCacheBuster(url: string, tag?: string): string {
  try {
    const u = new URL(url);
    if (tag) u.searchParams.set('v', tag);
    u.searchParams.set('t', `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    return u.toString();
  } catch {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}t=${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }
}

export interface CheckAppUpdateOpts {
  currentVersion: string;
  platform?: NodeJS.Platform;
  execPath?: string;
  env?: NodeJS.ProcessEnv;
  latestJsonUrl?: string;
  /** Primary fetch transport (Electron `net.fetch` in production, or mock in unit tests). */
  fetchJsonImpl?: (url: string, headers: Record<string, string>, signal: AbortSignal) => Promise<{ version?: string }>;
  /** Fallback transport (Node `https.get` via `fetchJson` when `net.fetch` fails). */
  fallbackFetchJsonImpl?: (url: string, headers: Record<string, string>, signal: AbortSignal) => Promise<{ version?: string }>;
  maxAttempts?: number;
  retryDelayMs?: number;
  timeoutMs?: number;
}

/**
 * Checks for a newer Program Builder Desktop version with strict cache bypass (`cache: 'no-store'`,
 * `Cache-Control: no-cache`, unique `?t=` query), per-attempt timeout, net.fetch -> Node https fallback,
 * and automatic exponential backoff retries so launch #1 NEVER misses a newly published release!
 */
export async function checkLatestAppUpdate(opts: CheckAppUpdateOpts): Promise<AppUpdateInfo> {
  const cur = String(opts.currentVersion || '0.0.0');
  const downloadUrl = selectUpdateDownloadUrl(opts.platform ?? process.platform, opts.execPath ?? process.execPath, opts.env ?? process.env);
  const baseUrl = String(opts.latestJsonUrl || DEFAULT_LATEST_JSON_URL).trim();
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 3);
  const baseDelayMs = Math.max(0, opts.retryDelayMs ?? 900);
  const timeoutMs = Math.max(500, opts.timeoutMs ?? 8000);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': `ProgramBuilderDesktop/${cur}`,
    'Cache-Control': 'no-cache, no-store, max-age=0',
    Pragma: 'no-cache',
  };

  const primary = opts.fetchJsonImpl || (async (url, hdrs, signal) => {
    const resp = await fetch(url, { headers: hdrs, cache: 'no-store', redirect: 'follow', signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return (await resp.json()) as { version?: string };
  });
  const fallback = opts.fallbackFetchJsonImpl || ((url, hdrs, signal) => fetchJson<{ version?: string }>(url, hdrs, signal));

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const freshUrl = appendCacheBuster(baseUrl);
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      let meta: { version?: string } | null = null;
      try {
        meta = await primary(freshUrl, headers, ac.signal);
      } catch {
        // Fallback to direct Node HTTPS transport (bypasses Chromium disk cache completely!)
        meta = await fallback(freshUrl, headers, ac.signal);
      }
      if (meta && typeof meta.version === 'string' && meta.version.trim()) {
        const latest = meta.version.trim();
        return {
          currentVersion: cur,
          latestVersion: latest,
          updateAvailable: isNewerSemver(latest, cur),
          downloadUrl,
          checkedOk: true,
        };
      }
    } catch {
      // retry transient startup/DNS/TLS/CDN error below
    } finally {
      clearTimeout(timer);
    }
    if (attempt < maxAttempts - 1 && baseDelayMs > 0) {
      await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
    }
  }
  return { currentVersion: cur, latestVersion: cur, updateAvailable: false, downloadUrl, checkedOk: false };
}

export interface UpdateInstallPlan {
  platform: 'windows' | 'linux-appimage' | 'linux-deb' | 'linux-download';
  url: string;
  destPath: string;
  versionLabel: string;
  shouldQuitAndLaunch: boolean;
  relaunchSelfPath?: string;
}

/** Detects whether the currently running Linux app was installed via our system `.deb` package (vs portable `.AppImage`). */
export function isLinuxDebInstall(
  platform: NodeJS.Platform = process.platform,
  execPath: string = process.execPath,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (platform !== 'linux') return false;
  if (String(env.APPIMAGE || '').trim()) return false;
  const norm = String(execPath || '').replace(/\\/g, '/');
  return norm.startsWith('/opt/program-builder-desktop/') || norm.startsWith('/opt/Program Builder/');
}

/** Selects the right official download URL for the running OS & Linux packaging format (.exe / .deb / .AppImage). */
export function selectUpdateDownloadUrl(
  platform: NodeJS.Platform = process.platform,
  execPath: string = process.execPath,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (platform === 'win32') return `${ALLOWED_UPDATE_PREFIX}Program-Builder-Windows-Setup.exe`;
  if (isLinuxDebInstall(platform, execPath, env)) return `${ALLOWED_UPDATE_PREFIX}Program-Builder-Linux.deb`;
  return `${ALLOWED_UPDATE_PREFIX}Program-Builder-Linux.AppImage`;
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

function hasValidExecutableHeader(filePath: string, expected: 'pe' | 'elf' | 'deb', minBytes: number): boolean {
  if (!existsSync(filePath)) return false;
  const st = statSync(filePath);
  if (st.size < minBytes) return false;
  const head = readFileSync(filePath).subarray(0, 8);
  if (expected === 'deb') {
    // Debian .deb files are standard `ar` archives beginning with ASCII "!<arch>\n"
    return head.length >= 8 && head.toString('ascii', 0, 8) === '!<arch>\n';
  }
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
  const fetchUrl = allowLocal ? url : appendCacheBuster(url, ver);
  const pathnameLower = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return url.toLowerCase(); } })();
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
      url: fetchUrl,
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
        url: fetchUrl,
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

  // ---- Linux Debian Package (.deb) — validate archive header & hand off to pkexec apt-get / Software Center ----
  if (pathnameLower.endsWith('.deb')) {
    mkdirSync(opts.downloadsDir, { recursive: true });
    const destPath = join(opts.downloadsDir, `Program-Builder-Linux-${ver}.deb`);
    await downloadFile({
      url: fetchUrl,
      destPath,
      signal: opts.signal,
      fetchImpl: opts.fetchImpl,
      onProgress: (p) => emitProgress(p.loadedBytes, p.totalBytes, p.pct),
    });
    if (!hasValidExecutableHeader(destPath, 'deb', minBytes)) {
      rmSync(destPath, { force: true });
      throw new Error('Downloaded Linux .deb package was incomplete or corrupted. Please try again.');
    }
    opts.emit({
      jobId: opts.jobId,
      kind: 'setup',
      title: `Program Builder ${ver} ready to install!`,
      detail: 'Enter your Ubuntu password in the system prompt to finish updating…',
      pct: 96,
      cancellable: false,
    });
    return {
      platform: 'linux-deb',
      url,
      destPath,
      versionLabel: ver,
      shouldQuitAndLaunch: true,
      relaunchSelfPath: '/usr/bin/program-builder-desktop',
    };
  }

  // ---- Linux fallback (read-only AppImage location or dev install): save cleanly to Downloads ----
  mkdirSync(opts.downloadsDir, { recursive: true });
  const fileName = `Program-Builder-Linux-${ver}.AppImage`;
  const destPath = join(opts.downloadsDir, fileName);
  await downloadFile({
    url: fetchUrl,
    destPath,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
    onProgress: (p) => emitProgress(p.loadedBytes, p.totalBytes, p.pct),
  });
  if (!hasValidExecutableHeader(destPath, 'elf', minBytes)) {
    rmSync(destPath, { force: true });
    throw new Error('Downloaded Linux AppImage was incomplete or corrupted. Please try again.');
  }
  chmodSync(destPath, 0o755);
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

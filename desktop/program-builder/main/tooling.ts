// Auto-downloads, verifies, and updates yt-dlp, ffmpeg, ffprobe, and the bundled Node JS runtime shim
// inside <userData>/bin/ so the user never touches a terminal.
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { downloadFile, fetchJson, fetchText } from './downloader';
import type { ProgressEvent, ToolingStatus } from '../../../src/lib/program-desktop';

const isWin = () => process.platform === 'win32';

const FFMPEG_STATIC_TAG = 'b6.1.1';
const FFMPEG_STATIC_BASE = `https://github.com/eugeneware/ffmpeg-static/releases/download/${FFMPEG_STATIC_TAG}`;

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
  const ffmpegInstalled = existsSync(p.ffmpeg);
  const ffprobeInstalled = existsSync(p.ffprobe);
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
  const p = getToolPaths(userDataDir);
  mkdirSync(p.binDir, { recursive: true });
  const plat = isWin() ? 'win32-x64' : 'linux-x64';

  const targets: Array<{ name: string; url: string; dest: string }> = [];
  if (!existsSync(p.ffmpeg)) {
    targets.push({ name: 'audio & video studio (part 1 of 2)', url: `${FFMPEG_STATIC_BASE}/ffmpeg-${plat}.gz`, dest: p.ffmpeg });
  }
  if (!existsSync(p.ffprobe)) {
    targets.push({ name: 'audio & video studio (part 2 of 2)', url: `${FFMPEG_STATIC_BASE}/ffprobe-${plat}.gz`, dest: p.ffprobe });
  }

  for (const t of targets) {
    await downloadFile({
      url: t.url,
      destPath: t.dest,
      gunzip: true,
      executable: true,
      signal,
      onProgress: (pr) => {
        emit({
          jobId,
          kind: 'setup',
          title: `Downloading ${t.name}`,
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

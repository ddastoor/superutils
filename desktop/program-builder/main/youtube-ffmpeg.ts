// Native yt-dlp & FFmpeg execution engine for Program Builder Desktop:
// - YouTube metadata auto-preview (--dump-json) & direct stream URL fallback (-g)
// - Live byte/percentage progress parsing for yt-dlp & FFmpeg (-progress pipe:1) with Cancel
// - Automatic MP3 + Colorful Card Slideshow -> 1080p MP4 baking & MP4 + Right-Side Card 70/30 compositing
// - 1-click Balance Volume Across Whole Show (EBU R128) & Pre-Show Readiness Check
// - Delivery Option 3: Export Whole Show as One Single Movie (.mp4 with FFMETADATA1 chapters)
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseLink, parseTime, hms } from '../../../src/lib/ytclip';
import {
  defaultCountdownConfig,
  defaultCurtainCard,
  defaultVisualEnhance,
  effectiveClipUrl,
  getBuildingBlockSourceIds,
  getEffectiveLocalClips,
  isPlayableKind,
  needsAudioProcessing,
  needsVideoProcessing,
  stableClipFilename,
  validateYouTubeClip,
  type ProgramItem,
  type ProgramProject,
} from '../../../src/lib/program';
import { buildAudioStitchArgs, buildVideoStitchArgs } from '../../../src/lib/program-scripts';
import { computeCardSlideSchedule, computeContiguousSerialPlan } from '../../../src/lib/program-notes';
import {
  computeYouTubeClipFilename,
  evaluateProjectBuildStatus,
  evaluateSegmentBuildStatus,
  extractYouTubeChapters,
  type ProgressEvent,
  type SegmentDagOpts,
  type ShowCheckIssue,
  type ShowCheckReport,
  type YtBrowserCookies,
  type YtPlaylistEntry,
  type YtVideoMeta,
} from '../../../src/lib/program-desktop';
import { DATA_DIR, ensureProgramScaffold, reconcileSerialFilesOnDisk } from './projects';
import type { ToolPaths } from './tooling';
import {
  generateCountdownAss,
  renderCombineAudioSlateHtml,
  renderCountdownBackdropHtml,
  renderCurtainCardHtml,
  renderLyricsGuideHtml,
  renderPortraitFrameHtml,
  renderSceneryBackdropHtml,
  renderVisualizerFrameHtml,
} from './visual-render';

export type OffscreenPngRenderer = (html: string, width: number, height: number, outPngPath: string) => Promise<void>;

export interface MediaProbe {
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width: number;
  height: number;
  sizeBytes: number;
}

export function probeMediaFile(ffprobePath: string, absPath: string): MediaProbe {
  const empty: MediaProbe = { durationSec: 0, hasVideo: false, hasAudio: false, width: 0, height: 0, sizeBytes: 0 };
  if (!existsSync(absPath)) return empty;
  const sizeBytes = statSync(absPath).size;
  if (sizeBytes < 64) return { ...empty, sizeBytes };
  try {
    const out = execFileSync(
      ffprobePath,
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', absPath],
      { encoding: 'utf8', timeout: 12000, windowsHide: true },
    );
    const parsed = JSON.parse(out);
    const streams: any[] = Array.isArray(parsed.streams) ? parsed.streams : [];
    const vStream = streams.find((s) => s.codec_type === 'video');
    const aStream = streams.find((s) => s.codec_type === 'audio');
    const durationSec = Math.max(0, Number(parsed.format?.duration || 0) || 0);
    return {
      durationSec,
      hasVideo: Boolean(vStream),
      hasAudio: Boolean(aStream),
      width: Number(vStream?.width || 0),
      height: Number(vStream?.height || 0),
      sizeBytes,
    };
  } catch {
    return { ...empty, sizeBytes };
  }
}

function killProcessTree(child: ChildProcess, force = false): void {
  const pid = child.pid;
  if (!pid) {
    try { child.kill(force ? 'SIGKILL' : 'SIGTERM'); } catch { /* ignore */ }
    return;
  }
  if (process.platform === 'win32') {
    // Kill BOTH yt-dlp.exe AND its child ffmpeg.exe cleanly on Windows (prevents stuck file locks!)
    try {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' });
    } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
    return;
  }
  // On Linux/macOS, children spawned with `detached: true` lead their own process group (-pid)
  try { process.kill(-pid, force ? 'SIGKILL' : 'SIGTERM'); } catch {
    try { child.kill(force ? 'SIGKILL' : 'SIGTERM'); } catch { /* ignore */ }
  }
}

function attachAbort(child: ChildProcess, signal?: AbortSignal): () => void {
  if (!signal) return () => {};
  const onAbort = () => {
    killProcessTree(child, false);
    setTimeout(() => {
      try { if (child.exitCode === null) killProcessTree(child, true); } catch { /* ignore */ }
    }, 1500);
  };
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
}

const POSIX_DETACHED = process.platform !== 'win32';

function ytDlpEnv(): NodeJS.ProcessEnv {
  // Lets yt-dlp invoke Electron's own executable (`process.execPath`) directly as Node 22
  // on both Windows (.exe) and Linux — zero .cmd shim quoting issues!
  return { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
}

export function buildYtDlpBaseArgs(tools: ToolPaths, cookiesBrowser: YtBrowserCookies = 'none'): string[] {
  const args: string[] = [
    '--no-playlist',
    '--remote-components', 'ejs:github',
    '--ffmpeg-location', tools.binDir,
    '--js-runtimes', `node:${process.execPath}`,
  ];
  if (cookiesBrowser === 'edge' || cookiesBrowser === 'chrome') {
    args.push('--cookies-from-browser', cookiesBrowser);
  }
  return args;
}

export function parseYtDlpProgressLine(line: string): { pct: number; loadedBytes?: number; totalBytes?: number; speedBps?: number } | null {
  if (!line.startsWith('PROG:')) return null;
  const parts = line.slice(5).split('|');
  if (parts.length < 4) return null;
  const loaded = Number(parts[0]) || 0;
  const total = Number(parts[1]) || Number(parts[2]) || 0;
  const pctStr = (parts[3] || '').replace(/[^0-9.]/g, '');
  const pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : (pctStr ? Math.min(100, Math.round(Number(pctStr))) : -1);
  const speedBps = Number(parts[4]) || 0;
  return { pct, loadedBytes: loaded || undefined, totalBytes: total || undefined, speedBps: speedBps || undefined };
}

/**
 * Parses FFmpeg's stderr progress lines emitted while `yt-dlp --download-sections` runs FFmpeg:
 * e.g. `size= 15872kB time=00:17:10.99 bitrate= 126.1kbits/s speed= 291x`
 */
export function parseFfmpegStderrProgress(line: string): { timeSec: number; speedText?: string; sizeText?: string } | null {
  const tm = line.match(/\btime=(\d{1,3}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!tm) return null;
  const timeSec = Number(tm[1]) * 3600 + Number(tm[2]) * 60 + Number(tm[3]);
  if (!Number.isFinite(timeSec) || timeSec < 0) return null;
  const sp = line.match(/\bspeed=\s*([0-9]+(?:\.[0-9]+)?x)/i);
  const sz = line.match(/\bsize=\s*([0-9]+(?:\.[0-9]+)?\s*[kMG]?i?B)/i);
  return {
    timeSec,
    ...(sp ? { speedText: sp[1] } : {}),
    ...(sz ? { sizeText: sz[1].replace(/\s+/g, '') } : {}),
  };
}

export interface BuildYtClipArgsOpts {
  tools: ToolPaths;
  cookiesBrowser: YtBrowserCookies;
  isAudio: boolean;
  resolution: string;
  sectionSpec: string | null; // e.g. "*252-2069" or null for whole video
  outTemplate: string;
  watchUrl: string;
}

/**
 * Builds fast, un-throttled `yt-dlp` arguments for a single clip:
 * - For sectioned downloads (`--download-sections`), prefers HLS `m3u8` (AAC audio `bestaudio[protocol^=m3u8]`
 *   at 150x–300x realtime and H.264 `avc1` HLS video at 25x+ realtime) instead of DASH HTTPS which YouTube
 *   throttles to ~1.3x realtime when downloaded via FFmpeg!
 * - Never passes `--force-keyframes-at-cuts` (eliminates double lossy audio re-encoding and multi-minute H.264
 *   CPU re-encodes on long clips).
 * - Adds FFmpeg network reconnect + 30s read timeout (`-rw_timeout 30000000`) so drops never hang forever.
 */
export function buildYouTubeClipYtDlpArgs(opts: BuildYtClipArgsOpts): string[] {
  const args: string[] = [
    ...buildYtDlpBaseArgs(opts.tools, opts.cookiesBrowser),
    '--newline',
    '--progress-template',
    'PROG:%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress._percent_str)s|%(progress.speed)s',
  ];

  const hasSection = Boolean(opts.sectionSpec);
  if (hasSection) {
    args.push(
      '--download-sections', opts.sectionSpec!,
      '--downloader-args', 'ffmpeg_i:-reconnect 1 -reconnect_streamed 1 -reconnect_delay_max 5 -rw_timeout 30000000',
    );
  }

  if (opts.isAudio) {
    args.push(
      '-f', hasSection ? 'bestaudio[protocol^=m3u8]/bestaudio' : 'bestaudio[ext=m4a]/bestaudio',
      '-x', '--audio-format', 'mp3', '--audio-quality', '192K',
    );
  } else {
    const resNum = Number(opts.resolution);
    const resFilter = Number.isFinite(resNum) && resNum > 0 ? `[height<=${resNum}]` : '';
    const videoFmt = hasSection
      ? `bestvideo${resFilter}[vcodec^=avc1][protocol^=m3u8]+bestaudio[protocol^=m3u8]/bestvideo${resFilter}[vcodec^=avc1]+bestaudio[acodec^=mp4a]/bestvideo${resFilter}+bestaudio/best${resFilter}/best`
      : `bestvideo${resFilter}[vcodec^=avc1]+bestaudio[acodec^=mp4a]/bestvideo${resFilter}+bestaudio/best${resFilter}/best`;
    args.push('-f', videoFmt, '--merge-output-format', 'mp4');
  }

  args.push('--force-overwrites', '-o', opts.outTemplate, opts.watchUrl);
  return args;
}

export async function fetchYouTubeMeta(
  tools: ToolPaths,
  rawUrl: string,
  cookiesBrowser: YtBrowserCookies = 'none',
  signal?: AbortSignal,
): Promise<YtVideoMeta> {
  const link = parseLink(rawUrl);
  if (!link || (link.kind !== 'video' && link.kind !== 'playlist')) {
    throw new Error('That does not look like a valid YouTube video or playlist link.');
  }

  // Handle pure YouTube Playlist URLs (`youtube.com/playlist?list=...`)
  if (link.kind === 'playlist') {
    const plUrl = `https://www.youtube.com/playlist?list=${link.list}`;
    const baseNoPl = buildYtDlpBaseArgs(tools, cookiesBrowser).filter((a) => a !== '--no-playlist');
    const args = [...baseNoPl, '--flat-playlist', '--dump-single-json', '--playlist-end', '50', plUrl];
    const stdout = await new Promise<string>((resolveP, rejectP) => {
      const child = spawn(tools.ytDlp, args, { shell: false, windowsHide: true, detached: POSIX_DETACHED, env: ytDlpEnv() });
      const detach = attachAbort(child, signal);
      let out = '', err = '';
      child.stdout.on('data', (d) => { out += d.toString(); });
      child.stderr.on('data', (d) => { err += d.toString(); });
      child.on('error', (e) => { detach(); rejectP(e); });
      child.on('close', (code) => {
        detach();
        if (signal?.aborted) return rejectP(new Error('Cancelled.'));
        if (code !== 0) return rejectP(new Error(friendlyYtError(err || `Could not read YouTube playlist (code ${code}).`)));
        resolveP(out);
      });
    });
    const info = JSON.parse(stdout);
    const rawEntries = Array.isArray(info.entries) ? info.entries : [];
    const playlistEntries: YtPlaylistEntry[] = [];
    for (const e of rawEntries) {
      const id = String(e?.id || '').trim();
      const title = String(e?.title || '').trim();
      if (!id || !/^[\w-]{11}$/.test(id) || /^\[(Deleted|Private) video\]$/i.test(title)) continue;
      playlistEntries.push({
        id,
        title: title || `Video ${playlistEntries.length + 1}`,
        channel: String(e?.channel || e?.uploader || info.channel || info.uploader || ''),
        durationSec: Math.max(0, Math.round(Number(e?.duration || 0))),
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      });
    }
    const firstThumb = playlistEntries[0]?.thumbnailUrl || '';
    const totalDur = playlistEntries.reduce((s, e) => s + (e.durationSec || 0), 0);
    return {
      id: link.list,
      title: String(info.title || 'YouTube Playlist'),
      channel: String(info.channel || info.uploader || ''),
      durationSec: totalDur,
      thumbnailUrl: firstThumb,
      url: plUrl,
      isPlaylist: true,
      playlistTitle: String(info.title || 'YouTube Playlist'),
      playlistId: link.list,
      playlistEntries,
    };
  }

  const url = `https://www.youtube.com/watch?v=${link.id}`;
  const args = [...buildYtDlpBaseArgs(tools, cookiesBrowser), '--dump-single-json', '--skip-download', url];

  const stdout = await new Promise<string>((resolveP, rejectP) => {
    const child = spawn(tools.ytDlp, args, { shell: false, windowsHide: true, env: ytDlpEnv() });
    const detach = attachAbort(child, signal);
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => { detach(); rejectP(e); });
    child.on('close', (code) => {
      detach();
      if (signal?.aborted) return rejectP(new Error('Cancelled.'));
      if (code !== 0) return rejectP(new Error(friendlyYtError(err || `Could not read YouTube link (code ${code}).`)));
      resolveP(out);
    });
  });

  const info = JSON.parse(stdout);
  const durationSec = Math.max(0, Math.round(Number(info.duration || 0)));
  const extracted = extractYouTubeChapters(info.chapters, info.description, durationSec);
  const realPlaylistId = link.list && !/^RD/i.test(link.list) ? link.list : undefined;
  return {
    id: String(info.id || link.id),
    title: String(info.title || 'YouTube Video'),
    channel: String(info.channel || info.uploader || ''),
    durationSec,
    thumbnailUrl: String(info.thumbnail || `https://i.ytimg.com/vi/${link.id}/hqdefault.jpg`),
    url,
    ...(extracted.chapters.length >= 2 ? { chapters: extracted.chapters, chapterSource: extracted.source } : {}),
    ...(realPlaylistId ? { playlistId: realPlaylistId } : {}),
  };
}

/** Resolves a temporary direct MP4 stream URL via yt-dlp -g for videos that block iframe embedding. */
export async function resolveYouTubeStreamUrl(
  tools: ToolPaths,
  rawUrl: string,
  cookiesBrowser: YtBrowserCookies = 'none',
  signal?: AbortSignal,
): Promise<{ streamUrl: string; durationSec: number }> {
  const link = parseLink(rawUrl);
  if (!link || link.kind !== 'video') throw new Error('Please paste a valid YouTube link first.');
  const url = `https://www.youtube.com/watch?v=${link.id}`;
  const args = [
    ...buildYtDlpBaseArgs(tools, cookiesBrowser),
    '-f', 'best[ext=mp4][acodec!=none][vcodec!=none]/best[ext=mp4]/best',
    '--print', '%(duration)s\n%(url)s',
    '--skip-download',
    url,
  ];
  const stdout = await new Promise<string>((resolveP, rejectP) => {
    const child = spawn(tools.ytDlp, args, { shell: false, windowsHide: true, env: ytDlpEnv() });
    const detach = attachAbort(child, signal);
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => { detach(); rejectP(e); });
    child.on('close', (code) => {
      detach();
      if (signal?.aborted) return rejectP(new Error('Cancelled.'));
      if (code !== 0) return rejectP(new Error(friendlyYtError(err || 'Could not stream preview.')));
      resolveP(out);
    });
  });
  const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
  const streamUrl = lines.find((l) => /^https?:\/\//i.test(l));
  if (!streamUrl) throw new Error('Could not find a directly playable stream for this link.');
  const durationSec = Number(lines[0]) || 0;
  return { streamUrl, durationSec };
}

export function friendlyYtError(stderr: string): string {
  const s = String(stderr || '');
  if (/sign in to confirm|not a bot|cookies|age-restricted|confirm your age/i.test(s)) {
    return 'YOUTUBE_LOGIN_NEEDED: YouTube asked to verify sign-in for this video. Turn on "Use my Edge / Chrome YouTube login" and try again.';
  }
  if (/Private video|Video unavailable|been removed/i.test(s)) {
    return 'This YouTube video is private or unavailable. Please check the link.';
  }
  if (/ffmpeg exited with code/i.test(s)) {
    return 'The audio/video helper stopped unexpectedly while processing this clip. Please try Build Segment again (or restart the app to refresh studio tools).';
  }
  const errLine = s.split(/\r?\n/).find((l) => /ERROR:/i.test(l));
  return errLine ? errLine.replace(/^.*ERROR:\s*/i, '').trim() : (s.trim().slice(-240) || 'Download failed.');
}

/** Runs native FFmpeg with `-progress pipe:1`, reporting live percentage against `expectedDurSec`. */
export async function runFfmpegWithProgress(
  ffmpegPath: string,
  args: string[],
  expectedDurSec: number,
  onPct: (pct: number, elapsedSec: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const fullArgs = ['-y', '-nostdin', '-progress', 'pipe:1', '-nostats', ...args];
  await new Promise<void>((resolveP, rejectP) => {
    const child = spawn(ffmpegPath, fullArgs, { shell: false, windowsHide: true, detached: POSIX_DETACHED });
    const detach = attachAbort(child, signal);
    let stderrTail = '';
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || '';
      for (const l of lines) {
        const m = l.match(/^out_time_us=(\d+)$/);
        if (m) {
          const sec = Number(m[1]) / 1_000_000;
          const pct = expectedDurSec > 0 ? Math.min(99, Math.round((sec / expectedDurSec) * 100)) : -1;
          onPct(pct, sec);
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-1200);
    });
    child.on('error', (e) => { detach(); rejectP(e); });
    child.on('close', (code) => {
      detach();
      if (signal?.aborted) return rejectP(new Error('Cancelled.'));
      if (code !== 0) return rejectP(new Error(`Audio/video processing stopped (code ${code}): ${stderrTail.slice(-260)}`));
      onPct(100, expectedDurSec);
      resolveP();
    });
  });
}

/** Generates a universal stereo 44.1 kHz 128 kbps silent MP3 natively in < 0.15s. */
export async function buildNativeSilenceMp3(ffmpegPath: string, destPath: string, seconds: number, signal?: AbortSignal): Promise<void> {
  const dur = Math.max(0.5, Math.min(600, Number.isFinite(seconds) ? seconds : 5));
  await runFfmpegWithProgress(
    ffmpegPath,
    ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-t', String(dur), '-c:a', 'libmp3lame', '-b:a', '128k', destPath],
    dur,
    () => {},
    signal,
  );
}

/** Downloads all YouTube clip rows for an item and stitches/polishes into `_program_data/raw_outputs/<id>.<ext>`. */
export async function buildYouTubeRawOutput(
  tools: ToolPaths,
  dir: string,
  item: ProgramItem,
  cookiesBrowser: YtBrowserCookies,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp3' | 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  const isAudio = item.kind === 'mp3' || (item.kind === 'mp4' && (item.mp4Source === 'yt-visual' || item.mp4Source === 'yt-visual-chapters'));
  const ext: 'mp3' | 'mp4' = isAudio ? 'mp3' : 'mp4';
  const clipsDir = join(dir, DATA_DIR, 'clips');
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.${ext}`);
  const downloadedPaths: string[] = [];
  if (
    ((item.kind === 'mp3' && item.mp3Source === 'youtube-chapters')
      || (item.kind === 'mp4' && (item.mp4Source === 'youtube-chapters' || item.mp4Source === 'yt-visual-chapters')))
    && !item.youtubeChaptersExploded
  ) {
    throw new Error('Please choose your chapter(s) from the checkbox list first before building.');
  }
  const activeClips = (item.mp3Source === 'youtube-stitch' || item.mp4Source === 'youtube-stitch')
    ? (item.clips || [])
    : (item.clips || []).slice(0, 1);
  if (activeClips.length === 0) {
    throw new Error('Please paste a valid YouTube video link first before building.');
  }
  const totalClips = activeClips.length;

  for (let idx = 0; idx < activeClips.length; idx++) {
    if (signal?.aborted) throw new Error('Cancelled.');
    const row = activeClips[idx];
    const rawUrl = effectiveClipUrl(activeClips, idx) || (item.youtubeUrl || '').trim();
    const link = parseLink(rawUrl);
    if (!link || link.kind !== 'video') {
      throw new Error(`Clip ${idx + 1}: Please paste a valid YouTube link first.`);
    }
    const watchUrl = `https://www.youtube.com/watch?v=${link.id}`;

    let sectionSpec: string | null = null;
    let expectedClipDurSec: number | null = null;
    if (row.mode === 'from-start') {
      const dur = Math.max(1, Number(row.firstSeconds) || 60);
      sectionSpec = `*0-${dur}`;
      expectedClipDurSec = dur;
    } else if (row.mode === 'range') {
      const chk = validateYouTubeClip(row);
      if (!chk.valid) {
        throw new Error(`Clip ${idx + 1}: ${chk.error || 'Enter valid Start and End times (like 0:30 to 2:15).'}`);
      }
      if (chk.startSec !== null || chk.endSec !== null) {
        const sVal = chk.startSec ?? 0;
        const eVal = chk.endSec !== null ? String(chk.endSec) : 'inf';
        sectionSpec = `*${sVal}-${eVal}`;
        if (chk.endSec !== null && chk.endSec > sVal) expectedClipDurSec = chk.endSec - sVal;
      }
    }

    const baseClipName = computeYouTubeClipFilename(item, idx)
      || (isAudio ? stableClipFilename(item, idx).replace(/\.mp4$/i, '.mp3') : stableClipFilename(item, idx));
    const clipFile = join(clipsDir, baseClipName);
    const clipStem = clipFile.replace(/\.(mp3|mp4)$/i, '');

    // Instant 0-second per-clip Merkle cache hit: if this exact clip (videoId + Start/End + ext/res)
    // is already built cleanly on disk, skip re-downloading completely!
    if (existsSync(clipFile) && statSync(clipFile).size > 256) {
      const cachedProbe = probeMediaFile(tools.ffprobe, clipFile);
      if (cachedProbe.durationSec > 0.1 && (isAudio ? cachedProbe.hasAudio : cachedProbe.hasVideo)) {
        emit({
          jobId,
          kind: 'youtube',
          title: `Building "${item.title}"`,
          detail: `Clip ${idx + 1}/${totalClips} · Already cached (${hms(Math.round(cachedProbe.durationSec))}) ✓`,
          pct: Math.round(((idx + 1) / totalClips) * 70),
          cancellable: true,
        });
        downloadedPaths.push(clipFile);
        continue;
      }
    }

    // Deterministic offline fixture ONLY when running automated Playwright E2E tests (`PB_E2E_*`)
    if (process.env.PROGRAM_BUILDER_E2E === '1' && link.id.startsWith('PB_E2E_')) {
      const synthDur = Math.max(1, Math.min(8, expectedClipDurSec ?? 4));
      if (isAudio) {
        await runFfmpegWithProgress(
          tools.ffmpeg,
          ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=44100:duration=${synthDur}`, '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k', clipFile],
          synthDur,
          () => {},
          signal,
        );
      } else {
        await runFfmpegWithProgress(
          tools.ffmpeg,
          [
            '-f', 'lavfi', '-i', `color=c=0x2a1810:s=640x360:r=25:d=${synthDur}`,
            '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=44100:duration=${synthDur}`,
            '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', clipFile,
          ],
          synthDur,
          () => {},
          signal,
        );
      }
      downloadedPaths.push(clipFile);
      continue;
    }

    // Clean any stale leftover `.part` / intermediate files for this clip stem before starting
    try {
      const stemBase = `${baseClipName.replace(/\.(mp3|mp4)$/i, '')}.`;
      for (const f of readdirSync(clipsDir)) {
        if (f.startsWith(stemBase) && (f.endsWith('.part') || f.endsWith('.ytdl') || f.endsWith('.temp'))) {
          rmSync(join(clipsDir, f), { force: true });
        }
      }
    } catch { /* ignore */ }

    // CRITICAL: Use `.%(ext)s` template instead of literal `.mp3`/`.mp4` so yt-dlp's
    // FFmpegExtractAudioPP / FFmpegMergerPP writes exact `<stem>.mp3` / `<stem>.mp4` (NEVER `.mp3.mp3`!)
    const outTemplate = `${clipStem}.%(ext)s`;
    const args = buildYouTubeClipYtDlpArgs({
      tools,
      cookiesBrowser,
      isAudio,
      resolution: item.videoPolish.resolution || '720',
      sectionSpec,
      outTemplate,
      watchUrl,
    });

    const basePct = (idx / totalClips) * 70;
    const spanPct = 70 / totalClips;
    const durLabel = expectedClipDurSec ? ` (${hms(Math.round(expectedClipDurSec))})` : '';
    emit({
      jobId,
      kind: 'youtube',
      title: `Downloading "${item.title}"`,
      detail: `Clip ${idx + 1}/${totalClips}${durLabel} · Connecting…`,
      pct: Math.round(basePct),
      cancellable: true,
    });

    await new Promise<void>((resolveP, rejectP) => {
      const child = spawn(tools.ytDlp, args, {
        shell: false,
        windowsHide: true,
        detached: POSIX_DETACHED,
        env: ytDlpEnv(),
      });
      const detach = attachAbort(child, signal);
      let stderr = '';
      let outBuf = '';
      let errBuf = '';
      let lastEmitAt = 0;
      let lastActivityAt = Date.now();
      let lastDiskBytes = 0;
      let inPostProcess = false;
      let stalledError: Error | null = null;
      const STALL_TIMEOUT_MS = 120_000;

      const emitClipProgress = (detail: string, clipFraction: number, extra?: Partial<ProgressEvent>, force = false) => {
        const now = Date.now();
        if (!force && now - lastEmitAt < 320) return;
        lastEmitAt = now;
        const clampedFrac = Math.max(0, Math.min(1, clipFraction));
        emit({
          jobId,
          kind: 'youtube',
          title: `Downloading "${item.title}"`,
          detail,
          pct: Math.round(basePct + clampedFrac * spanPct),
          cancellable: true,
          ...extra,
        });
      };

      const scanLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) return;

        // 1. yt-dlp native PROG: template (whole video or post-section summary)
        const p = parseYtDlpProgressLine(line);
        if (p) {
          const frac = p.pct >= 0 ? Math.min(0.92, (p.pct / 100) * 0.92) : 0.25;
          const mbDetail = p.loadedBytes && p.totalBytes
            ? `Clip ${idx + 1}/${totalClips} · ${(p.loadedBytes / 1048576).toFixed(1)} / ${(p.totalBytes / 1048576).toFixed(1)} MB${p.pct >= 0 ? ` (${p.pct}%)` : ''}`
            : `Clip ${idx + 1}/${totalClips} · ${p.pct >= 0 ? `${p.pct}%` : 'downloading…'}`;
          emitClipProgress(mbDetail, frac, { loadedBytes: p.loadedBytes, totalBytes: p.totalBytes, speedBps: p.speedBps });
          return;
        }

        // 2. FFmpeg stderr live progress during `--download-sections` (HLS/DASH)
        const ff = parseFfmpegStderrProgress(line);
        if (ff) {
          const speedSuffix = ff.speedText ? ` · ${ff.speedText}` : '';
          if (expectedClipDurSec && expectedClipDurSec > 0) {
            const pct = Math.min(99, Math.round((ff.timeSec / expectedClipDurSec) * 100));
            const frac = Math.min(0.90, (ff.timeSec / expectedClipDurSec) * 0.90);
            emitClipProgress(
              `Clip ${idx + 1}/${totalClips} · ${hms(Math.round(ff.timeSec))} / ${hms(Math.round(expectedClipDurSec))} (${pct}%${speedSuffix})`,
              frac,
            );
          } else {
            const sizePart = ff.sizeText ? ` · ${ff.sizeText}` : '';
            emitClipProgress(
              `Clip ${idx + 1}/${totalClips} · ${hms(Math.round(ff.timeSec))}${sizePart}${speedSuffix}`,
              0.45,
            );
          }
          return;
        }

        // 3. Stage transitions so user sees conversion immediately (e.g. 15s MP3 encode on a 30m clip!)
        if (/^\[ExtractAudio\]/i.test(line)) {
          inPostProcess = true;
          emitClipProgress(`Clip ${idx + 1}/${totalClips} · Converting to MP3…`, 0.93, undefined, true);
        } else if (/^\[Merger\]/i.test(line)) {
          inPostProcess = true;
          emitClipProgress(`Clip ${idx + 1}/${totalClips} · Merging video & audio…`, 0.94, undefined, true);
        }
      };

      const feed = (chunk: Buffer, isErr: boolean) => {
        lastActivityAt = Date.now();
        const txt = chunk.toString();
        if (isErr) stderr = (stderr + txt).slice(-2400);
        const combined = (isErr ? errBuf : outBuf) + txt;
        const lines = combined.split(/[\r\n]+/);
        const tail = lines.pop() || '';
        if (isErr) errBuf = tail; else outBuf = tail;
        for (const l of lines) scanLine(l);
      };

      // Stall watchdog: also polls disk growth in clipsDir during silent FFmpeg MP3 conversion
      const watchdog = setInterval(() => {
        try {
          const stemBase = `${baseClipName.replace(/\.(mp3|mp4)$/i, '')}.`;
          let totalBytes = 0;
          for (const f of readdirSync(clipsDir)) {
            if (f.startsWith(stemBase)) {
              try { totalBytes += statSync(join(clipsDir, f)).size; } catch { /* ignore */ }
            }
          }
          if (totalBytes !== lastDiskBytes) {
            lastDiskBytes = totalBytes;
            lastActivityAt = Date.now();
            if (inPostProcess) {
              emitClipProgress(
                `Clip ${idx + 1}/${totalClips} · Converting to ${ext.toUpperCase()} (${(totalBytes / 1048576).toFixed(1)} MB)…`,
                0.96,
              );
            }
          }
        } catch { /* ignore */ }
        if (Date.now() - lastActivityAt > STALL_TIMEOUT_MS) {
          stalledError = new Error(
            `Clip ${idx + 1} stalled for 2 minutes with no data from YouTube. Check your internet connection and click Build Segment to try again.`,
          );
          clearInterval(watchdog);
          killProcessTree(child, true);
        }
      }, 5000);

      child.stdout.on('data', (d) => feed(d, false));
      child.stderr.on('data', (d) => feed(d, true));
      child.on('error', (e) => { clearInterval(watchdog); detach(); rejectP(e); });
      child.on('close', (code) => {
        clearInterval(watchdog);
        detach();
        if (outBuf) scanLine(outBuf);
        if (errBuf) scanLine(errBuf);
        if (stalledError) return rejectP(stalledError);
        if (signal?.aborted) return rejectP(new Error('Download cancelled.'));
        if (code !== 0) return rejectP(new Error(friendlyYtError(stderr || `Download stopped (code ${code}).`)));
        resolveP();
      });
    });

    // Defensive recovery if a double-extension file was ever written by an external postprocessor
    if (!existsSync(clipFile) && existsSync(`${clipFile}.${ext}`)) {
      renameSync(`${clipFile}.${ext}`, clipFile);
    }
    if (!existsSync(clipFile)) throw new Error(`Clip ${idx + 1} finished but output file was not found.`);
    downloadedPaths.push(clipFile);
  }

  // Stitch / polish into raw_outputs/<id>.<ext>
  const clipDurs = downloadedPaths.map((p) => probeMediaFile(tools.ffprobe, p).durationSec);
  const sumDur = clipDurs.reduce((a, b) => a + b, 0);
  const needsProcess = isAudio
    ? needsAudioProcessing(item, downloadedPaths.length)
    : needsVideoProcessing(item, downloadedPaths.length);

  if (downloadedPaths.length === 1 && !needsProcess) {
    copyFileSync(downloadedPaths[0], rawPath);
  } else {
    const ffArgs = isAudio
      ? buildAudioStitchArgs(downloadedPaths, rawPath, item.audioPolish)
      : buildVideoStitchArgs(downloadedPaths, rawPath, item.videoPolish, { clipDurations: clipDurs });
    await runFfmpegWithProgress(
      tools.ffmpeg,
      ffArgs,
      sumDur,
      (pct) => {
        emit({
          jobId,
          kind: 'ffmpeg',
          title: `Finishing "${item.title}"`,
          detail: pct >= 0 ? `Polishing & joining… ${pct}%` : 'Polishing & joining…',
          pct: 70 + Math.round((Math.max(0, pct) / 100) * 28),
          cancellable: true,
        });
      },
      signal,
    );
  }

  const finalDur = probeMediaFile(tools.ffprobe, rawPath).durationSec;
  return { rawPath, ext, durationSec: finalDur };
}

/**
 * Unified Native FFmpeg Local PC-File Clip Slicer & Stitcher across all 10 local PC-file segment types:
 * - Instant 0ms pass-through copy when 1 whole matching file has no polish/conversion needed.
 * - Multi-clip or trimmed slices (`mode === 'range'` / `'from-start'`, including open-ended `0:30 → EOF`):
 *   extracts each clip cleanly via FFmpeg `-ss`/`-t` in exact Clip List order and joins with `buildAudioStitchArgs`
 *   (crossfade/gap/loudnorm) or `buildVideoStitchArgs` (resolution/transition/fade/loudnorm)!
 */
export async function buildLocalClipsRawOutput(
  tools: ToolPaths,
  dir: string,
  item: ProgramItem,
  targetExt: 'mp3' | 'mp4',
  outRawPath: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp3' | 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  const clips = getEffectiveLocalClips(item).filter((c) => Boolean(c.file));
  if (!clips.length) {
    throw new Error(
      item.uploadedMediaFile
        ? 'Your Clip List is empty — click "+ Add Clip" or "+ Use Whole File" before building.'
        : 'Please choose an audio or video file from your computer first.',
    );
  }

  // Validate every clip's Start/End range & verify every file exists on disk before running FFmpeg!
  const resolved: Array<{ clip: (typeof clips)[number]; absPath: string; probe: MediaProbe; check: ReturnType<typeof validateYouTubeClip> }> = [];
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const check = validateYouTubeClip(c);
    if (!check.valid) {
      throw new Error(`Clip ${i + 1}: ${check.error || 'Enter valid Start and End times (like 0:15 to 1:30).'}`);
    }
    const absPath = join(dir, DATA_DIR, 'uploads', c.file);
    if (!existsSync(absPath)) {
      throw new Error(`Clip ${i + 1}: Source file "${c.file}" could not be found inside this concert folder.`);
    }
    const probe = probeMediaFile(tools.ffprobe, absPath);
    resolved.push({ clip: c, absPath, probe, check });
  }

  const isAudioTarget = targetExt === 'mp3';
  const single = resolved.length === 1 ? resolved[0] : null;
  if (single && single.clip.mode === 'whole') {
    const srcExt = extname(single.absPath).slice(1).toLowerCase();
    const needsProc = isAudioTarget
      ? (item.mp3Source === 'video-extract' || item.audioPolishEnabled || srcExt !== 'mp3')
      : (item.videoPolishEnabled || srcExt !== 'mp4');
    if (!needsProc) {
      copyFileSync(single.absPath, outRawPath);
      return { rawPath: outRawPath, ext: targetExt, durationSec: single.probe.durationSec };
    }
  }

  const workDir = mkdtempSync(join(tmpdir(), 'pb-localclips-'));
  try {
    const partPaths: string[] = [];
    const partDurs: number[] = [];
    const total = resolved.length;

    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new Error('Cancelled.');
      const { clip, absPath, probe, check } = resolved[i];
      const needsSlice = clip.mode === 'from-start'
        || (clip.mode === 'range' && (check.startSec !== null || check.endSec !== null));

      if (!needsSlice && (isAudioTarget || probe.hasAudio)) {
        partPaths.push(absPath);
        partDurs.push(Math.max(0.2, probe.durationSec || 1));
        continue;
      }

      const startSec = clip.mode === 'range' ? (check.startSec ?? 0) : 0;
      const endSec = clip.mode === 'range' ? check.endSec : (clip.mode === 'from-start' ? check.endSec : null);
      if (probe.durationSec > 0 && startSec >= probe.durationSec) {
        throw new Error(`Clip ${i + 1}: Start time (${clip.startText || '0:00'}) is past the end of "${clip.file}" (${hms(Math.round(probe.durationSec))}).`);
      }
      const sliceDur = endSec !== null
        ? Math.max(0.1, endSec - startSec)
        : Math.max(0.1, (probe.durationSec || 10) - startSec);
      const sliceOut = join(workDir, `slice_${String(i).padStart(2, '0')}.${targetExt}`);

      emit({
        jobId,
        kind: 'ffmpeg',
        title: `Preparing "${item.title}"`,
        detail: `Slicing clip ${i + 1} of ${total}…`,
        pct: Math.max(5, Math.round((i / total) * 55)),
        cancellable: true,
      });

      const sliceArgs: string[] = isAudioTarget
        ? [
            ...(startSec > 0 ? ['-ss', startSec.toFixed(3)] : []),
            '-i', absPath,
            ...(endSec !== null ? ['-t', sliceDur.toFixed(3)] : []),
            '-vn', '-ar', '44100', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '192k',
            sliceOut,
          ]
        : [
            ...(startSec > 0 ? ['-ss', startSec.toFixed(3)] : []),
            '-i', absPath,
            ...(endSec !== null ? ['-t', sliceDur.toFixed(3)] : []),
            ...(!probe.hasAudio ? ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'] : []),
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
            ...(probe.hasAudio
              ? ['-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '192k']
              : ['-map', '0:v:0', '-map', '1:a:0', '-shortest', '-c:a', 'aac', '-b:a', '192k']),
            '-movflags', '+faststart',
            sliceOut,
          ];

      await runFfmpegWithProgress(tools.ffmpeg, sliceArgs, sliceDur, () => {}, signal);
      partPaths.push(sliceOut);
      partDurs.push(probeMediaFile(tools.ffprobe, sliceOut).durationSec || sliceDur);
    }

    const sumDur = partDurs.reduce((a, b) => a + b, 0);
    const hasPostPolish = isAudioTarget
      ? (partPaths.length > 1 || item.audioPolishEnabled)
      : (partPaths.length > 1 || item.videoPolishEnabled);

    if (partPaths.length === 1 && partPaths[0].startsWith(workDir) && !hasPostPolish) {
      copyFileSync(partPaths[0], outRawPath);
    } else {
      const cleanAudioPolish = { ...item.audioPolish, trimStartSec: 0, trimEndSec: 0 };
      const cleanVideoPolish = { ...item.videoPolish, trimStartSec: 0, trimEndSec: 0 };
      const ffArgs = isAudioTarget
        ? buildAudioStitchArgs(partPaths, outRawPath, cleanAudioPolish)
        : buildVideoStitchArgs(partPaths, outRawPath, cleanVideoPolish, { clipDurations: partDurs });

      await runFfmpegWithProgress(
        tools.ffmpeg,
        ffArgs,
        sumDur,
        (pct) => {
          emit({
            jobId,
            kind: 'ffmpeg',
            title: partPaths.length > 1
              ? `Joining ${partPaths.length} clips for "${item.title}"`
              : (item.mp3Source === 'video-extract' ? `Extracting MP3 audio from "${item.title}"` : `Finishing "${item.title}"`),
            detail: pct >= 0 ? `Processing… ${pct}%` : 'Processing…',
            pct: Math.min(96, 55 + Math.round((Math.max(0, pct) / 100) * 41)),
            cancellable: true,
          });
        },
        signal,
      );
    }

    return { rawPath: outRawPath, ext: targetExt, durationSec: probeMediaFile(tools.ffprobe, outRawPath).durationSec };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** Processes 1..N local PC audio/video clips into `_program_data/raw_outputs/<id>.<ext>` (instant copy if 1 whole unpolished file). */
export async function buildUploadRawOutput(
  tools: ToolPaths,
  dir: string,
  item: ProgramItem,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp3' | 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  const ext: 'mp3' | 'mp4' = item.kind === 'mp3' ? 'mp3' : 'mp4';
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.${ext}`);
  return buildLocalClipsRawOutput(tools, dir, item, ext, rawPath, emit, jobId, signal);
}

/**
 * Radio-broadcast voice + soft background music mixer (`tts-music` & `record-music`):
 * Gently fades background music in (1.2s) before speech starts, lowers music to `musicGain` under speech,
 * and smoothly fades out (1.8s) after speech ends, normalized cleanly to -16 LUFS stereo MP3!
 */
export async function mixVoiceWithSoftMusicMp3(
  tools: ToolPaths,
  voicePath: string,
  musicPath: string,
  destMp3Path: string,
  opts: { title: string; musicVolume?: number; evenVolume?: boolean },
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ durationSec: number }> {
  const voiceDur = Math.max(0.8, probeMediaFile(tools.ffprobe, voicePath).durationSec || 4);
  const leadIn = 1.2;
  const tailOut = 1.8;
  const totalDur = voiceDur + leadIn + tailOut;
  const gain = Math.max(0.04, Math.min(0.45, Number(opts.musicVolume ?? 0.16)));
  const fadeOutStart = Math.max(0.4, totalDur - tailOut);
  const delayMs = Math.round(leadIn * 1000);
  const loud = opts.evenVolume !== false ? ',loudnorm=I=-16:TP=-1.5:LRA=11' : '';

  const filter = [
    `[0:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,adelay=${delayMs}|${delayMs},apad=whole_dur=${totalDur.toFixed(3)}[v]`,
    `[1:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS,volume=${gain.toFixed(3)},afade=t=in:st=0:d=${leadIn.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${tailOut.toFixed(2)}[m]`,
    `[v][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0${loud}[out]`,
  ].join(';');

  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-i', voicePath,
      '-stream_loop', '-1', '-i', musicPath,
      '-filter_complex', filter,
      '-map', '[out]',
      '-t', totalDur.toFixed(3),
      '-vn', '-c:a', 'libmp3lame', '-b:a', '192k',
      destMp3Path,
    ],
    totalDur,
    (pct) => {
      emit({
        jobId,
        kind: 'ffmpeg',
        title: `Mixing voice over soft music ("${opts.title}")`,
        detail: pct >= 0 ? `Blending voice & music bed… ${pct}%` : 'Blending voice & music bed…',
        pct: Math.max(10, Math.min(96, pct)),
        cancellable: true,
      });
    },
    signal,
  );
  return { durationSec: probeMediaFile(tools.ffprobe, destMp3Path).durationSec };
}

/** Joins 1..N local PC audio or video clips (`mp3:multi-upload`, `mp3:multi-video-extract`, `mp4:multi-upload`). */
export async function buildMultiUploadRawOutput(
  tools: ToolPaths,
  dir: string,
  item: ProgramItem,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp3' | 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  const clips = getEffectiveLocalClips(item).filter((c) => Boolean(c.file));
  if (clips.length < 1) throw new Error('Please add at least 1 audio or video file from your computer before building.');
  const ext: 'mp3' | 'mp4' = item.kind === 'mp3' ? 'mp3' : 'mp4';
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.${ext}`);
  return buildLocalClipsRawOutput(tools, dir, item, ext, rawPath, emit, jobId, signal);
}

/** Generates a warm harmonic 2.2-second concert hall chime WAV/MP3 (C5 + E5 + G5 soft bell decay) completely offline! */
async function buildSoftConcertChime(tools: ToolPaths, outWavPath: string, totalDurSec: number, atEnd = false, signal?: AbortSignal): Promise<void> {
  const dur = Math.max(2, totalDurSec);
  const chimeLen = Math.min(2.4, dur);
  const delaySec = atEnd ? Math.max(0, dur - chimeLen) : 0.25;
  const dMs = Math.round(delaySec * 1000);
  const expr = `0.24*sin(2*PI*523.25*t)*exp(-2.1*t)+0.18*sin(2*PI*659.25*t)*exp(-2.3*t)+0.15*sin(2*PI*783.99*t)*exp(-2.5*t)`;
  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-f', 'lavfi', '-i', `aevalsrc=${expr}:s=44100:c=stereo:d=${chimeLen.toFixed(2)}`,
      '-af', `adelay=${dMs}|${dMs},apad=whole_dur=${dur.toFixed(3)},afade=t=in:st=${delaySec.toFixed(2)}:d=0.04,afade=t=out:st=${Math.max(0, delaySec + chimeLen - 0.5).toFixed(2)}:d=0.45`,
      '-t', dur.toFixed(3),
      '-ar', '44100', '-ac', '2',
      outWavPath,
    ],
    dur,
    () => {},
    signal,
  );
}

function imgDataUrl(absPath: string): string {
  const ext = extname(absPath).slice(1).toLowerCase();
  const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
  return `data:${mime};base64,${readFileSync(absPath).toString('base64')}`;
}

/** Builds `Photo Tribute Video` (`mp4 · photos`): 1..20 photos with optional captions + optional music -> 1080p crossfading MP4. */
export async function buildPhotoTributeRawOutput(
  tools: ToolPaths,
  dir: string,
  project: ProgramProject,
  item: ProgramItem,
  renderPng: OffscreenPngRenderer,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  const slides = item.photoSlides || [];
  if (!slides.length) throw new Error('Please add at least 1 photo before building this Photo Tribute Video.');

  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.mp4`);
  const workDir = mkdtempSync(join(tmpdir(), 'pb-photos-'));
  try {
    const audioAbs = item.photoAudioFile ? join(dir, DATA_DIR, 'uploads', item.photoAudioFile) : '';
    const hasAudio = Boolean(audioAbs && existsSync(audioAbs));
    const audioDur = hasAudio ? Math.max(2, probeMediaFile(tools.ffprobe, audioAbs).durationSec || 10) : 0;
    const defSec = Math.max(1.5, Math.min(60, Number(item.photoSlideDefaultSec) || 5));
    const fitToAudio = hasAudio && (item.photoTimingMode || 'fit-audio') === 'fit-audio';

    const renderedSlides: Array<{ pngPath: string; durationSec: number }> = [];
    for (let i = 0; i < slides.length; i++) {
      if (signal?.aborted) throw new Error('Cancelled.');
      const sl = slides[i];
      const imgAbs = join(dir, DATA_DIR, 'card_images', sl.imageFile);
      if (!existsSync(imgAbs)) throw new Error(`Photo "${sl.imageFile}" could not be found inside this concert folder.`);
      const pngPath = join(workDir, `slide_${i}.png`);
      const html = renderPortraitFrameHtml(item.visualEnhance?.theme || 'oak', {
        title: sl.caption?.trim() ? sl.caption : item.title,
        artist: item.artist,
        programTitle: project.title,
        imageSrc: imgDataUrl(imgAbs),
      });
      emit({
        jobId,
        kind: 'ffmpeg',
        title: `Preparing Photo Tribute "${item.title}"`,
        detail: `Framing photo ${i + 1} of ${slides.length}…`,
        pct: Math.round(((i + 1) / (slides.length + 1)) * 30),
        cancellable: true,
      });
      await renderPng(html, 1920, 1080, pngPath);
      const dur = fitToAudio
        ? Math.max(1.5, audioDur / slides.length)
        : Math.max(1.5, Number(sl.durationSec) || defSec);
      renderedSlides.push({ pngPath, durationSec: dur });
    }

    const totalDur = renderedSlides.reduce((s, x) => s + x.durationSec, 0);
    let soundPath = audioAbs;
    if (!hasAudio) {
      soundPath = join(workDir, 'silence.mp3');
      await buildNativeSilenceMp3(tools.ffmpeg, soundPath, totalDur, signal);
    }

    await bakeMp3SlideshowToMp4(tools, soundPath, renderedSlides, rawPath, emit, jobId, item.title, signal);
    return { rawPath, ext: 'mp4', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** Builds `Title / Curtain Card Video` (`mp4 · title-card`): 1080p concert curtain PNG + fade in/out + chime/silence/custom audio. */
export async function buildTitleCurtainRawOutput(
  tools: ToolPaths,
  dir: string,
  project: ProgramProject,
  item: ProgramItem,
  renderPng: OffscreenPngRenderer,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  const cfg = item.curtainCard || defaultCurtainCard(item.title, '');
  const dur = Math.max(2, Math.min(30, Number(cfg.durationSec) || 7));
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.mp4`);
  const workDir = mkdtempSync(join(tmpdir(), 'pb-curtain-'));
  try {
    emit({ jobId, kind: 'ffmpeg', title: `Building Curtain Card "${item.title}"`, detail: 'Rendering 1080p concert card…', pct: 18, cancellable: true });
    let imgSrc: string | undefined;
    if (cfg.imageFile) {
      const imgAbs = join(dir, DATA_DIR, 'card_images', cfg.imageFile);
      if (existsSync(imgAbs)) imgSrc = imgDataUrl(imgAbs);
    }
    const pngPath = join(workDir, 'curtain.png');
    await renderPng(renderCurtainCardHtml(cfg, { programTitle: project.title, imageSrc: imgSrc }), 1920, 1080, pngPath);

    let audioPath = join(workDir, 'audio.wav');
    if (cfg.audioMode === 'upload' && cfg.audioFile) {
      const upAbs = join(dir, DATA_DIR, 'uploads', cfg.audioFile);
      if (existsSync(upAbs)) audioPath = upAbs;
      else await buildSoftConcertChime(tools, audioPath, dur, false, signal);
    } else if (cfg.audioMode === 'silence') {
      audioPath = join(workDir, 'silence.mp3');
      await buildNativeSilenceMp3(tools.ffmpeg, audioPath, dur, signal);
    } else {
      await buildSoftConcertChime(tools, audioPath, dur, false, signal);
    }

    const fadeOutSt = Math.max(0.5, dur - 0.8);
    await runFfmpegWithProgress(
      tools.ffmpeg,
      [
        '-loop', '1', '-framerate', '24', '-t', dur.toFixed(2), '-i', pngPath,
        '-i', audioPath,
        '-vf', `format=yuv420p,fade=t=in:st=0:d=0.6,fade=t=out:st=${fadeOutSt.toFixed(2)}:d=0.8`,
        '-af', `apad=whole_dur=${dur.toFixed(2)},atrim=0:${dur.toFixed(2)}`,
        '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'veryfast', '-crf', '22', '-r', '24',
        '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
        '-t', dur.toFixed(2), '-movflags', '+faststart',
        rawPath,
      ],
      dur,
      (pct) => {
        emit({ jobId, kind: 'ffmpeg', title: `Building Curtain Card "${item.title}"`, detail: `Encoding 1080p MP4… ${Math.max(0, pct)}%`, pct: 25 + Math.round(Math.max(0, pct) * 0.72), cancellable: true });
      },
      signal,
    );
    return { rawPath, ext: 'mp4', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** Builds `Intermission Countdown Video` (`mp4 · countdown`): crisp 1080p backdrop + live ticking ASS clock + optional music & ending chime. */
export async function buildCountdownRawOutput(
  tools: ToolPaths,
  dir: string,
  project: ProgramProject,
  item: ProgramItem,
  renderPng: OffscreenPngRenderer,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  const cfg = item.countdownConfig || defaultCountdownConfig();
  const dur = Math.max(3, Math.min(3600, Math.round(Number(cfg.durationSec) || 300)));
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.mp4`);
  const workDir = mkdtempSync(join(tmpdir(), 'pb-countdown-'));
  try {
    emit({ jobId, kind: 'ffmpeg', title: `Building Countdown "${item.title}"`, detail: 'Rendering backdrop & ticking clock…', pct: 15, cancellable: true });
    const pngPath = join(workDir, 'bg.png');
    await renderPng(renderCountdownBackdropHtml(cfg, { programTitle: project.title }), 1920, 1080, pngPath);
    const assPath = join(workDir, 'clock.ass');
    writeFileSync(assPath, generateCountdownAss(dur, cfg.theme), 'utf8');
    // Escape Windows drive colon & backslashes for FFmpeg libass filter syntax
    const assFilterPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');

    const musAbs = cfg.musicFile ? join(dir, DATA_DIR, 'uploads', cfg.musicFile) : '';
    const hasMusic = Boolean(musAbs && existsSync(musAbs));
    let audioPath = join(workDir, 'audio.wav');
    if (hasMusic) {
      if (cfg.endChime) {
        const chimePath = join(workDir, 'chime.wav');
        await buildSoftConcertChime(tools, chimePath, dur, true, signal);
        const fadeOutSt = Math.max(0.5, dur - 2.0);
        await runFfmpegWithProgress(
          tools.ffmpeg,
          [
            '-stream_loop', '-1', '-i', musAbs,
            '-i', chimePath,
            '-filter_complex', `[0:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,atrim=0:${dur},asetpts=PTS-STARTPTS,volume=0.35,afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutSt.toFixed(2)}:d=1.8[m];[m][1:a]amix=inputs=2:duration=first:normalize=0[a]`,
            '-map', '[a]', '-t', String(dur), '-ar', '44100', '-ac', '2', audioPath,
          ],
          dur,
          () => {},
          signal,
        );
      } else {
        const fadeOutSt = Math.max(0.5, dur - 2.0);
        await runFfmpegWithProgress(
          tools.ffmpeg,
          [
            '-stream_loop', '-1', '-i', musAbs,
            '-af', `atrim=0:${dur},asetpts=PTS-STARTPTS,volume=0.38,afade=t=in:st=0:d=1.2,afade=t=out:st=${fadeOutSt.toFixed(2)}:d=1.8`,
            '-t', String(dur), '-ar', '44100', '-ac', '2', audioPath,
          ],
          dur,
          () => {},
          signal,
        );
      }
    } else if (cfg.endChime) {
      await buildSoftConcertChime(tools, audioPath, dur, true, signal);
    } else {
      audioPath = join(workDir, 'silence.mp3');
      await buildNativeSilenceMp3(tools.ffmpeg, audioPath, dur, signal);
    }

    await runFfmpegWithProgress(
      tools.ffmpeg,
      [
        '-loop', '1', '-framerate', '2', '-t', String(dur), '-i', pngPath,
        '-i', audioPath,
        '-vf', `ass='${assFilterPath}',format=yuv420p`,
        '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-r', '2',
        '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2',
        '-t', String(dur), '-movflags', '+faststart',
        rawPath,
      ],
      dur,
      (pct) => {
        emit({ jobId, kind: 'ffmpeg', title: `Building Countdown "${item.title}"`, detail: `Encoding live clock MP4… ${Math.max(0, pct)}%`, pct: 25 + Math.round(Math.max(0, pct) * 0.72), cancellable: true });
      },
      signal,
    );
    return { rawPath, ext: 'mp4', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Unified builder for the 6 `Audio → Visual` video types:
 * `audio-scenery`, `audio-visualizer`, `audio-lyrics`, `audio-portrait`, `tts-portrait`, and `yt-visual`!
 */
export async function buildVisualEnhanceRawOutput(
  tools: ToolPaths,
  dir: string,
  project: ProgramProject,
  item: ProgramItem,
  audioPath: string,
  renderPng: OffscreenPngRenderer,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  if (!audioPath || !existsSync(audioPath)) {
    throw new Error('Please choose an audio file (or enter narration / YouTube link) first before building.');
  }
  const ve = item.visualEnhance || defaultVisualEnhance();
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.mp4`);
  const dur = Math.max(1, probeMediaFile(tools.ffprobe, audioPath).durationSec || 5);
  const workDir = mkdtempSync(join(tmpdir(), 'pb-visual-'));
  const loud = item.videoPolish.evenVolume ? ',loudnorm=I=-16:TP=-1.5:LRA=11' : '';
  const aFade = item.videoPolish.fadeInOut ? ',afade=t=in:st=0:d=0.4' : '';

  try {
    const src = item.mp4Source;
    const effectiveMode = (src === 'yt-visual' || src === 'yt-visual-chapters')
      ? (ve.ytVisualKind === 'visualizer' ? 'audio-visualizer' : ve.ytVisualKind === 'portrait' ? 'audio-portrait' : 'audio-scenery')
      : src;

    if (effectiveMode === 'audio-visualizer') {
      emit({ jobId, kind: 'ffmpeg', title: `Building Visualizer "${item.title}"`, detail: 'Rendering concert stage frame…', pct: 15, cancellable: true });
      const framePng = join(workDir, 'frame.png');
      await renderPng(
        renderVisualizerFrameHtml(ve.theme, ve.visualizerStyle, { title: item.title, artist: item.artist, programTitle: project.title }),
        1920, 1080, framePng,
      );
      const visFilter = ve.visualizerStyle === 'brass-bars'
        ? `[1:a]showfreqs=s=1640x380:mode=bar:fscale=log:ascale=sqrt:colors=#f0c46c|#c97a3d,format=rgba[vis]`
        : ve.visualizerStyle === 'dual-ribbon'
          ? `[1:a]showwaves=s=1640x380:mode=cline:rate=24:colors=#f5d284|#d99b52:split_channels=1,format=rgba[vis]`
          : `[1:a]showwaves=s=1640x380:mode=cline:rate=24:colors=#f5cf7b,format=rgba[vis]`;

      await runFfmpegWithProgress(
        tools.ffmpeg,
        [
          '-loop', '1', '-framerate', '24', '-t', dur.toFixed(3), '-i', framePng,
          '-i', audioPath,
          '-filter_complex', `${visFilter};[0:v][vis]overlay=140:420:shortest=1,format=yuv420p[vout];[1:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${loud}${aFade}[aout]`,
          '-map', '[vout]', '-map', '[aout]',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-r', '24',
          '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
          rawPath,
        ],
        dur,
        (pct) => {
          emit({ jobId, kind: 'ffmpeg', title: `Building Visualizer "${item.title}"`, detail: `Animating music waves… ${Math.max(0, pct)}%`, pct: 20 + Math.round(Math.max(0, pct) * 0.76), cancellable: true });
        },
        signal,
      );
      return { rawPath, ext: 'mp4', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
    }

    if (effectiveMode === 'audio-lyrics') {
      emit({ jobId, kind: 'ffmpeg', title: `Building Lyrics Video "${item.title}"`, detail: 'Formatting lyrics & listening guide…', pct: 15, cancellable: true });
      const { html, height } = renderLyricsGuideHtml(ve.theme, {
        title: item.title,
        artist: item.artist,
        programTitle: project.title,
        text: ve.lyricsText || item.title,
        mode: ve.lyricsMode,
      });
      const lyricsPng = join(workDir, 'lyrics.png');
      await renderPng(html, 1920, height, lyricsPng);

      if (ve.lyricsMode === 'scroll' && height > 1080) {
        const travel = height - 1080;
        await runFfmpegWithProgress(
          tools.ffmpeg,
          [
            '-loop', '1', '-framerate', '24', '-t', dur.toFixed(3), '-i', lyricsPng,
            '-i', audioPath,
            '-filter_complex', `[0:v]crop=1920:1080:0:'min(${travel},max(0,${travel}*t/${dur.toFixed(3)}))',format=yuv420p[vout];[1:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${loud}${aFade}[aout]`,
            '-map', '[vout]', '-map', '[aout]',
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-r', '24',
            '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
            rawPath,
          ],
          dur,
          (pct) => {
            emit({ jobId, kind: 'ffmpeg', title: `Building Lyrics Video "${item.title}"`, detail: `Rendering smooth scrolling lyrics… ${Math.max(0, pct)}%`, pct: 20 + Math.round(Math.max(0, pct) * 0.76), cancellable: true });
          },
          signal,
        );
      } else {
        const holdMp4 = join(workDir, 'lyrics_hold.mp4');
        await encodeStaticHoldClip(tools, lyricsPng, dur + 1.5, holdMp4, workDir, 'lyr', signal);
        await runFfmpegWithProgress(
          tools.ffmpeg,
          [
            '-i', holdMp4,
            '-i', audioPath,
            '-map', '0:v:0', '-map', '1:a:0',
            '-c:v', 'copy',
            '-af', `aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${loud}${aFade}`,
            '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
            rawPath,
          ],
          dur,
          (pct) => {
            emit({ jobId, kind: 'ffmpeg', title: `Building Lyrics Video "${item.title}"`, detail: `Encoding lyrics MP4… ${Math.max(1, pct)}%`, pct: 25 + Math.round(Math.max(0, pct) * 0.72), cancellable: true });
          },
          signal,
        );
      }
      return { rawPath, ext: 'mp4', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
    }

    // `audio-scenery`, `audio-portrait`, or `tts-portrait`
    emit({ jobId, kind: 'ffmpeg', title: `Building Visual Video "${item.title}"`, detail: 'Rendering 1080p backdrop…', pct: 18, cancellable: true });
    const bgPng = join(workDir, 'backdrop.png');
    if (effectiveMode === 'audio-scenery') {
      await renderPng(
        renderSceneryBackdropHtml(ve.sceneryPreset, {
          title: item.title,
          artist: item.artist,
          programTitle: project.title,
          showTitleOverlay: ve.showTitleOverlay,
        }),
        1920, 1080, bgPng,
      );
    } else {
      let imgSrc: string | undefined;
      if (ve.portraitImageFile) {
        const imgAbs = join(dir, DATA_DIR, 'card_images', ve.portraitImageFile);
        if (existsSync(imgAbs)) imgSrc = imgDataUrl(imgAbs);
      }
      const storyPlain = src === 'tts-portrait'
        ? (item.ttsHtml || '').replace(/<span[^>]*data-pause=[^>]*>[\s\S]*?<\/span>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        : undefined;
      await renderPng(
        renderPortraitFrameHtml(ve.theme, {
          title: item.title,
          artist: item.artist,
          programTitle: project.title,
          caption: ve.portraitCaption,
          imageSrc: imgSrc,
          storyText: storyPlain,
        }),
        1920, 1080, bgPng,
      );
    }

    const useMotion = Boolean(ve.gentleMotion && effectiveMode === 'audio-scenery' && dur <= 120);
    if (!useMotion) {
      const holdMp4 = join(workDir, 'bg_hold.mp4');
      await encodeStaticHoldClip(tools, bgPng, dur + 1.5, holdMp4, workDir, 'vis', signal);
      await runFfmpegWithProgress(
        tools.ffmpeg,
        [
          '-i', holdMp4,
          '-i', audioPath,
          '-map', '0:v:0', '-map', '1:a:0',
          '-c:v', 'copy',
          '-af', `aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${loud}${aFade}`,
          '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
          rawPath,
        ],
        dur,
        (pct) => {
          emit({ jobId, kind: 'ffmpeg', title: `Building Visual Video "${item.title}"`, detail: `Encoding 1080p MP4… ${Math.max(1, pct)}%`, pct: 28 + Math.round(Math.max(0, pct) * 0.70), cancellable: true });
        },
        signal,
      );
    } else {
      const totalFrames = Math.max(24, Math.round(dur * 24));
      const vf = `scale=2112:1188,zoompan=z='min(zoom+0.0003,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${totalFrames}:s=1920x1080:fps=24,format=yuv420p`;
      await runFfmpegWithProgress(
        tools.ffmpeg,
        [
          '-i', bgPng,
          '-i', audioPath,
          '-vf', vf,
          '-af', `aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${loud}${aFade}`,
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-r', '24',
          '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
          rawPath,
        ],
        dur,
        (pct) => {
          emit({ jobId, kind: 'ffmpeg', title: `Building Visual Video "${item.title}"`, detail: `Encoding 1080p MP4… ${Math.max(1, pct)}%`, pct: 25 + Math.round(Math.max(0, pct) * 0.72), cancellable: true });
        },
        signal,
      );
    }
    return { rawPath, ext: 'mp4', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** Swaps a PC video's sound track with a cleaner studio audio file (`mp4 · video-swap-audio`). */
export async function buildVideoSwapAudioRawOutput(
  tools: ToolPaths,
  dir: string,
  item: ProgramItem,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  if (!item.uploadedMediaFile) throw new Error('Please choose the Video file (picture) first.');
  if (!item.bgMusicFile) throw new Error('Please choose the Replacement Audio file (sound) first.');
  const vidAbs = join(dir, DATA_DIR, 'uploads', item.uploadedMediaFile);
  const audAbs = join(dir, DATA_DIR, 'uploads', item.bgMusicFile);
  if (!existsSync(vidAbs)) throw new Error('The chosen video file could not be found.');
  if (!existsSync(audAbs)) throw new Error('The chosen replacement audio file could not be found.');

  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.mp4`);
  const vDur = probeMediaFile(tools.ffprobe, vidAbs).durationSec;
  const aDur = probeMediaFile(tools.ffprobe, audAbs).durationSec;
  const dur = Math.max(1, Math.min(vDur || aDur || 5, aDur || vDur || 5));
  const loud = item.videoPolish.evenVolume ? 'loudnorm=I=-16:TP=-1.5:LRA=11' : 'anull';

  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-i', vidAbs,
      '-i', audAbs,
      '-map', '0:v:0', '-map', '1:a:0',
      '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:black,format=yuv420p',
      '-af', loud,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
      '-shortest', '-movflags', '+faststart',
      rawPath,
    ],
    dur,
    (pct) => {
      emit({ jobId, kind: 'ffmpeg', title: `Swapping audio for "${item.title}"`, detail: `Muxing crisp audio onto video… ${Math.max(0, pct)}%`, pct: Math.max(10, Math.min(96, pct)), cancellable: true });
    },
    signal,
  );
  return { rawPath, ext: 'mp4', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
}

/** Processes a recorded webcam WebM capture into universal H.264/AAC hall-leveled MP4 (`mp4 · webcam`). */
export async function processRecordedWebcamToMp4(
  tools: ToolPaths,
  rawInputPath: string,
  destMp4Path: string,
  title: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ durationSec: number }> {
  const srcDur = Math.max(0.5, probeMediaFile(tools.ffprobe, rawInputPath).durationSec || 5);
  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-i', rawInputPath,
      '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:black,fps=30,format=yuv420p',
      '-af', 'highpass=f=75,loudnorm=I=-16:TP=-1.5:LRA=11',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
      '-movflags', '+faststart',
      destMp4Path,
    ],
    srcDur,
    (pct) => {
      emit({ jobId, kind: 'ffmpeg', title: `Polishing webcam message "${title}"`, detail: `Encoding clean MP4… ${Math.max(0, pct)}%`, pct: Math.max(10, Math.min(96, pct)), cancellable: true });
    },
    signal,
  );
  return { durationSec: probeMediaFile(tools.ffprobe, destMp4Path).durationSec };
}

/**
 * Combines 2+ existing concert segments (`mp3:combine-segments` or `mp4:combine-segments`) into ONE unified MP3 or MP4!
 * - For `→ MP3`: extracts audio seamlessly from MP3, MP4, and Quiet Pause source segments via `buildAudioStitchArgs`.
 * - For `→ MP4`: pairs any audio-only or Quiet Pause source segment with a classy 1080p Aged Oak concert title slate,
 *   then joins every part cleanly via `buildVideoStitchArgs`!
 */
export async function buildCombinedSegmentsRawOutput(
  tools: ToolPaths,
  dir: string,
  project: ProgramProject,
  item: ProgramItem,
  renderPng: OffscreenPngRenderer,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp3' | 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  const srcIds = (item.sourceSegmentIds || []).filter((id) => id && id !== item.id);
  if (srcIds.length < 2) {
    throw new Error('Please choose at least 2 source segments from this show before building.');
  }

  const byId = new Map(project.items.map((x) => [x.id, x]));
  const resolved: Array<{ src: ProgramItem; absPath: string; probe: MediaProbe }> = [];
  for (const sid of srcIds) {
    const src = byId.get(sid);
    if (!src) throw new Error(`Source segment "${sid}" no longer exists in this show.`);
    const candPaths = [
      src.diskFile ? join(dir, src.diskFile) : '',
      join(dir, DATA_DIR, 'sources', `${sid}.mp4`),
      join(dir, DATA_DIR, 'sources', `${sid}.mp3`),
      join(dir, DATA_DIR, 'raw_outputs', `${sid}.mp4`),
      join(dir, DATA_DIR, 'raw_outputs', `${sid}.mp3`),
    ].filter(Boolean);
    const absPath = candPaths.find((p) => existsSync(p));
    if (!absPath) {
      throw new Error(`Source segment "${src.title}" is not built yet — build it first (or click Build Pending).`);
    }
    resolved.push({ src, absPath, probe: probeMediaFile(tools.ffprobe, absPath) });
  }

  const isAudio = item.kind === 'mp3';
  const ext: 'mp3' | 'mp4' = isAudio ? 'mp3' : 'mp4';
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.${ext}`);

  if (isAudio) {
    const inputs = resolved.map((r) => r.absPath);
    const sumDur = resolved.reduce((s, r) => s + (r.probe.durationSec || 1), 0);
    const ffArgs = buildAudioStitchArgs(inputs, rawPath, item.audioPolish);
    await runFfmpegWithProgress(
      tools.ffmpeg,
      ffArgs,
      sumDur,
      (pct) => {
        emit({ jobId, kind: 'ffmpeg', title: `Combining ${inputs.length} segments into MP3`, detail: `Stitching audio… ${Math.max(0, pct)}%`, pct: Math.max(10, Math.min(96, pct)), cancellable: true });
      },
      signal,
    );
    return { rawPath, ext: 'mp3', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
  }

  // Combine -> MP4: convert any audio-only / pause sources into crisp 1080p title slates, then stitch all video parts!
  const workDir = mkdtempSync(join(tmpdir(), 'pb-combine-mp4-'));
  try {
    const videoParts: string[] = [];
    const partDurs: number[] = [];
    for (let i = 0; i < resolved.length; i++) {
      if (signal?.aborted) throw new Error('Cancelled.');
      const { src, absPath, probe } = resolved[i];
      if (probe.hasVideo) {
        videoParts.push(absPath);
        partDurs.push(Math.max(0.5, probe.durationSec || 1));
      } else {
        const dur = Math.max(0.5, probe.durationSec || src.pauseSeconds || 2);
        const slatePng = join(workDir, `slate_${i}.png`);
        await renderPng(
          renderCombineAudioSlateHtml({ title: src.title, artist: src.artist, isPause: src.kind === 'pause', programTitle: project.title }),
          1920, 1080, slatePng,
        );
        const partHold = join(workDir, `slate_hold_${i}.mp4`);
        await encodeStaticHoldClip(tools, slatePng, dur + 1.0, partHold, workDir, `comb_${i}`, signal);
        const partMp4 = join(workDir, `part_${i}.mp4`);
        await runFfmpegWithProgress(
          tools.ffmpeg,
          [
            '-i', partHold,
            '-i', absPath,
            '-map', '0:v:0', '-map', '1:a:0',
            '-c:v', 'copy',
            '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k', '-ar', '44100', '-ac', '2', '-shortest',
            partMp4,
          ],
          dur,
          () => {},
          signal,
        );
        videoParts.push(partMp4);
        partDurs.push(probeMediaFile(tools.ffprobe, partMp4).durationSec || dur);
      }
    }

    const sumDur = partDurs.reduce((a, b) => a + b, 0);
    const ffArgs = buildVideoStitchArgs(videoParts, rawPath, item.videoPolish, { clipDurations: partDurs });
    await runFfmpegWithProgress(
      tools.ffmpeg,
      ffArgs,
      sumDur,
      (pct) => {
        emit({ jobId, kind: 'ffmpeg', title: `Combining ${videoParts.length} segments into MP4`, detail: `Joining into 1080p MP4… ${Math.max(0, pct)}%`, pct: Math.max(15, Math.min(96, pct)), cancellable: true });
      },
      signal,
    );
    return { rawPath, ext: 'mp4', durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Cleans and normalizes a microphone voice recording (WebM/Opus or WAV) into a crisp, universal
 * stereo 44.1 kHz 128 kbps MP3 (`highpass=f=75` gentle rumble cut + `loudnorm` hall loudness).
 */
export async function processRecordedVoiceToMp3(
  tools: ToolPaths,
  rawInputPath: string,
  destMp3Path: string,
  title: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ durationSec: number }> {
  const srcDur = Math.max(0.5, probeMediaFile(tools.ffprobe, rawInputPath).durationSec || 5);
  const args = [
    '-i', rawInputPath,
    '-vn',
    '-af', 'highpass=f=75,loudnorm=I=-16:TP=-1.5:LRA=11',
    '-ar', '44100',
    '-ac', '2',
    '-c:a', 'libmp3lame',
    '-b:a', '128k',
    destMp3Path,
  ];
  await runFfmpegWithProgress(
    tools.ffmpeg,
    args,
    srcDur,
    (pct) => {
      emit({
        jobId,
        kind: 'ffmpeg',
        title: `Polishing voice recording "${title}"…`,
        detail: pct >= 0 ? `Cleaning room hum & balancing hall volume… ${pct}%` : 'Balancing hall volume…',
        pct: Math.max(10, Math.min(96, pct)),
        cancellable: true,
      });
    },
    signal,
  );
  return { durationSec: probeMediaFile(tools.ffprobe, destMp3Path).durationSec };
}

// ------------------------------------------------------------------ Universal Display Card Baking (USB/VLC + Stage)

/**
 * Verifies that a captured BGRA bitmap (e.g. from Electron `NativeImage.toBitmap()`) actually
 * contains rendered visual content rather than an empty 0×0 buffer or a solid unpainted background
 * (such as `#10203a` dark blue when an offscreen BrowserWindow captures before painting completes).
 */
export function isBitmapNonBlank(bgraBytes: Uint8Array, width: number, height: number): boolean {
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (w <= 0 || h <= 0 || !bgraBytes || bgraBytes.length < w * h * 4) return false;
  const totalPixels = w * h;
  const stridePx = Math.max(1, Math.floor(totalPixels / 4000));
  const b0 = bgraBytes[0];
  const g0 = bgraBytes[1];
  const r0 = bgraBytes[2];
  let diffSamples = 0;
  for (let px = 0; px < totalPixels; px += stridePx) {
    const off = px * 4;
    const dist = Math.abs(bgraBytes[off] - b0) + Math.abs(bgraBytes[off + 1] - g0) + Math.abs(bgraBytes[off + 2] - r0);
    if (dist > 12) {
      diffSamples++;
      if (diffSamples >= 20) return true;
    }
  }
  return false;
}

const SLIDE_1080_VF = 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p';

/**
 * Encodes a crisp 1920×1080 24fps H.264 hold clip for a single static PNG of ANY duration
 * (from 1 second to 2+ hours) in ~0.35s total by encoding at most one 10-second unit clip
 * (IDR keyframe every 0.5s) and repeating it via zero-encode `-stream_loop` + `-c:v copy`!
 */
async function encodeStaticHoldClip(
  tools: ToolPaths,
  pngPath: string,
  durationSec: number,
  outMp4Path: string,
  workDir: string,
  tag: string,
  signal?: AbortSignal,
): Promise<void> {
  const dur = Math.max(0.5, durationSec);
  if (dur <= 10.5) {
    await runFfmpegWithProgress(
      tools.ffmpeg,
      [
        '-loop', '1', '-framerate', '24', '-t', dur.toFixed(3), '-i', pngPath,
        '-vf', SLIDE_1080_VF,
        '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
        '-r', '24', '-g', '12', '-video_track_timescale', '24000', '-an',
        outMp4Path,
      ],
      dur,
      () => {},
      signal,
    );
    return;
  }

  const unitSec = 10;
  const unitPath = join(workDir, `unit_${tag}.mp4`);
  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-loop', '1', '-framerate', '24', '-t', String(unitSec), '-i', pngPath,
      '-vf', SLIDE_1080_VF,
      '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
      '-r', '24', '-g', '12', '-video_track_timescale', '24000', '-an',
      unitPath,
    ],
    unitSec,
    () => {},
    signal,
  );
  const loops = Math.max(1, Math.ceil(dur / unitSec));
  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-stream_loop', String(loops), '-i', unitPath,
      '-t', dur.toFixed(3),
      '-c:v', 'copy',
      '-video_track_timescale', '24000', '-an',
      outMp4Path,
    ],
    dur,
    () => {},
    signal,
  );
}

/** Encodes a silky 1.0-second 24fps crossfade (0.6s fade centered at 0.5s; just 24 frames!) between two 1080p PNG cards. */
async function encodeSlideCrossfadeClip(
  tools: ToolPaths,
  pngA: string,
  pngB: string,
  outMp4Path: string,
  signal?: AbortSignal,
): Promise<void> {
  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-loop', '1', '-framerate', '24', '-t', '0.800', '-i', pngA,
      '-loop', '1', '-framerate', '24', '-t', '0.800', '-i', pngB,
      '-filter_complex', `[0:v]${SLIDE_1080_VF}[a];[1:v]${SLIDE_1080_VF}[b];[a][b]xfade=transition=fade:duration=0.6:offset=0.2[v]`,
      '-map', '[v]',
      '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
      '-r', '24', '-g', '12', '-video_track_timescale', '24000', '-an',
      outMp4Path,
    ],
    1.0,
    () => {},
    signal,
  );
}

/**
 * Bakes an MP3 audio file + 1..N rendered 1920×1080 PNG card images into a tiny, universally playable
 * Full-HD 1080p `.mp4` slideshow video (`-tune stillimage`, smooth crossfades, H.264 `yuv420p` + AAC).
 */
export async function bakeMp3SlideshowToMp4(
  tools: ToolPaths,
  audioPath: string,
  slidePngs: Array<{ pngPath: string; durationSec: number }>,
  outMp4Path: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  title: string,
  signal?: AbortSignal,
): Promise<{ durationSec: number }> {
  if (!slidePngs.length) throw new Error('No display cards to render.');
  const audioDur = Math.max(1, probeMediaFile(tools.ffprobe, audioPath).durationSec || slidePngs.reduce((s, x) => s + x.durationSec, 0));

  for (let i = 0; i < slidePngs.length; i++) {
    const p = slidePngs[i].pngPath;
    if (!existsSync(p) || statSync(p).size < 256) {
      throw new Error(`Display card #${i + 1} failed to render cleanly. Please click Build Segment to try again.`);
    }
  }

  const workDir = mkdtempSync(join(tmpdir(), 'pb-slideshow-'));
  try {
    if (slidePngs.length === 1) {
      emit({ jobId, kind: 'ffmpeg', title: `Creating display card video for "${title}"`, detail: 'Preparing 1080p card stream…', pct: 12, cancellable: true });
      const holdPath = join(workDir, 'hold_0.mp4');
      await encodeStaticHoldClip(tools, slidePngs[0].pngPath, audioDur + 2.0, holdPath, workDir, 's0', signal);
      const args = [
        '-i', holdPath,
        '-i', audioPath,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k',
        '-shortest', '-movflags', '+faststart',
        outMp4Path,
      ];
      await runFfmpegWithProgress(tools.ffmpeg, args, audioDur, (pct) => {
        const uiPct = Math.min(99, 15 + Math.round(Math.max(0, pct) * 0.84));
        emit({ jobId, kind: 'ffmpeg', title: `Creating display card video for "${title}"`, detail: `Muxing audio & card… ${Math.max(1, pct)}%`, pct: uiPct, cancellable: true });
      }, signal);
      return { durationSec: probeMediaFile(tools.ffprobe, outMp4Path).durationSec };
    }

    // Multi-card slideshow:
    // - Long tracks (>= 12s & every slide >= 1.8s): ultra-fast Hybrid Stream-Copy + 1.0s 24fps Crossfade
    // - Very short tracks (< 12s or tiny slides < 1.8s): direct ultrafast xfade (~1s)
    const minSlideDur = Math.min(...slidePngs.map((s) => Math.max(0, s.durationSec)));
    if (audioDur >= 12 && minSlideDur >= 1.8) {
      const n = slidePngs.length;
      const concatParts: string[] = [];

      for (let i = 0; i < n; i++) {
        if (signal?.aborted) throw new Error('Cancelled.');
        const prepPct = Math.min(28, 8 + Math.round(((i + 0.5) / n) * 20));
        emit({
          jobId,
          kind: 'ffmpeg',
          title: `Creating slideshow video for "${title}"`,
          detail: `Preparing card ${i + 1} of ${n}…`,
          pct: prepPct,
          cancellable: true,
        });
        const trimLeft = i > 0 ? 0.5 : 0;
        const trimRight = i < n - 1 ? 0.5 : 0;
        const tailPad = i === n - 1 ? 2.0 : 0;
        const holdDur = Math.max(0.5, slidePngs[i].durationSec - trimLeft - trimRight + tailPad);
        const holdPath = join(workDir, `hold_${i}.mp4`);
        await encodeStaticHoldClip(tools, slidePngs[i].pngPath, holdDur, holdPath, workDir, `s${i}`, signal);
        concatParts.push(holdPath);

        if (i < n - 1) {
          const xfPath = join(workDir, `xfade_${i}.mp4`);
          await encodeSlideCrossfadeClip(tools, slidePngs[i].pngPath, slidePngs[i + 1].pngPath, xfPath, signal);
          concatParts.push(xfPath);
        }
      }

      const listPath = join(workDir, 'concat.txt');
      writeFileSync(
        listPath,
        concatParts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
        'utf8',
      );

      const args = [
        '-f', 'concat', '-safe', '0', '-i', listPath,
        '-i', audioPath,
        '-map', '0:v:0', '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k',
        '-shortest', '-movflags', '+faststart',
        outMp4Path,
      ];
      await runFfmpegWithProgress(tools.ffmpeg, args, audioDur, (pct) => {
        const uiPct = Math.min(99, 30 + Math.round(Math.max(0, pct) * 0.69));
        emit({ jobId, kind: 'ffmpeg', title: `Creating slideshow video for "${title}"`, detail: `Joining ${n} colorful cards… ${Math.max(1, pct)}%`, pct: uiPct, cancellable: true });
      }, signal);
      return { durationSec: probeMediaFile(tools.ffprobe, outMp4Path).durationSec };
    }

    // Short track (< 12s or brief slides): direct ultrafast 24fps xfade (finishes in ~1s)
    const fadeSec = Math.min(0.6, Math.max(0.2, minSlideDur * 0.35));
    const inputs: string[] = [];
    const filters: string[] = [];

    for (let i = 0; i < slidePngs.length; i++) {
      const segDur = Math.max(1.0, slidePngs[i].durationSec + (i < slidePngs.length - 1 ? fadeSec : 0.5));
      inputs.push('-loop', '1', '-framerate', '24', '-t', segDur.toFixed(3), '-i', slidePngs[i].pngPath);
      filters.push(`[${i}:v]${SLIDE_1080_VF}[v${i}]`);
    }
    inputs.push('-i', audioPath);
    const audioInputIdx = slidePngs.length;

    let prevLabel = '[v0]';
    let accOffset = 0;
    for (let i = 1; i < slidePngs.length; i++) {
      accOffset += Math.max(0.6, slidePngs[i - 1].durationSec);
      const outLabel = i === slidePngs.length - 1 ? '[vout]' : `[vx${i}]`;
      filters.push(`${prevLabel}[v${i}]xfade=transition=fade:duration=${fadeSec.toFixed(3)}:offset=${Math.max(0.15, accOffset - fadeSec).toFixed(3)}${outLabel}`);
      prevLabel = outLabel;
    }

    const args = [
      ...inputs,
      '-filter_complex', filters.join(';'),
      '-map', '[vout]',
      '-map', `${audioInputIdx}:a`,
      '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
      outMp4Path,
    ];

    await runFfmpegWithProgress(tools.ffmpeg, args, audioDur, (pct) => {
      emit({ jobId, kind: 'ffmpeg', title: `Creating slideshow video for "${title}"`, detail: `Joining ${slidePngs.length} colorful cards… ${Math.max(1, pct)}%`, pct: Math.max(1, pct), cancellable: true });
    }, signal);
    return { durationSec: probeMediaFile(tools.ffprobe, outMp4Path).durationSec };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** Encodes a static hold clip of arbitrary width×height at 24fps (stream-copied loop for long holds). */
async function encodeDimensionedHoldClip(
  tools: ToolPaths,
  pngPath: string,
  durationSec: number,
  outMp4Path: string,
  workDir: string,
  tag: string,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<void> {
  const dur = Math.max(0.4, durationSec);
  const vf = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#0e0b09,setsar=1,format=yuv420p`;
  if (dur <= 12) {
    await runFfmpegWithProgress(
      tools.ffmpeg,
      [
        '-loop', '1', '-framerate', '24', '-t', dur.toFixed(3), '-i', pngPath,
        '-vf', vf,
        '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
        '-r', '24', '-g', '12', '-video_track_timescale', '24000', '-an',
        outMp4Path,
      ],
      dur,
      () => {},
      signal,
    );
    return;
  }
  const unitSec = 10;
  const unitPath = join(workDir, `unit_${tag}.mp4`);
  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-loop', '1', '-framerate', '24', '-t', String(unitSec), '-i', pngPath,
      '-vf', vf,
      '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
      '-r', '24', '-g', '12', '-video_track_timescale', '24000', '-an',
      unitPath,
    ],
    unitSec,
    () => {},
    signal,
  );
  const loops = Math.max(1, Math.ceil(dur / unitSec));
  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-stream_loop', String(loops), '-i', unitPath,
      '-t', dur.toFixed(3),
      '-c:v', 'copy',
      '-video_track_timescale', '24000', '-an',
      outMp4Path,
    ],
    dur,
    () => {},
    signal,
  );
}

/** Encodes a silky 1.0-second 24fps crossfade (0.6s fade centered at 0.5s) at arbitrary width×height. */
async function encodeDimensionedCrossfadeClip(
  tools: ToolPaths,
  pngA: string,
  pngB: string,
  outMp4Path: string,
  width: number,
  height: number,
  signal?: AbortSignal,
): Promise<void> {
  const vf = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#0e0b09,setsar=1,format=yuv420p`;
  await runFfmpegWithProgress(
    tools.ffmpeg,
    [
      '-loop', '1', '-framerate', '24', '-t', '0.800', '-i', pngA,
      '-loop', '1', '-framerate', '24', '-t', '0.800', '-i', pngB,
      '-filter_complex', `[0:v]${vf}[a];[1:v]${vf}[b];[a][b]xfade=transition=fade:duration=0.6:offset=0.2[v]`,
      '-map', '[v]',
      '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
      '-r', '24', '-g', '12', '-video_track_timescale', '24000', '-an',
      outMp4Path,
    ],
    1.0,
    () => {},
    signal,
  );
}

/**
 * Composites an MP4 video (left 70%) beside 1..N evenly-spread right-hand colorful card PNGs (right 30%)
 * with smooth 0.6s crossfades on a 16:9 canvas (default 1920×1080 = 1344+576, or 1280×720 = 896+384 for movie export).
 */
export async function bakeMp4WithRightSideCards(
  tools: ToolPaths,
  rawVideoPath: string,
  slidePngs: Array<{ pngPath: string; durationSec: number }>,
  outMp4Path: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  title: string,
  signal?: AbortSignal,
  dims: { leftW: number; rightW: number; height: number } = { leftW: 1344, rightW: 576, height: 1080 },
): Promise<{ durationSec: number }> {
  if (!slidePngs.length) throw new Error('No video side cards to render.');
  for (let i = 0; i < slidePngs.length; i++) {
    const p = slidePngs[i].pngPath;
    if (!existsSync(p) || statSync(p).size < 256) {
      throw new Error(`Video side card #${i + 1} failed to render cleanly.`);
    }
  }
  const probe = probeMediaFile(tools.ffprobe, rawVideoPath);
  const videoDur = Math.max(1, probe.durationSec || slidePngs.reduce((s, x) => s + x.durationSec, 0));
  const { leftW, rightW, height } = dims;

  if (slidePngs.length === 1) {
    const filter = [
      `[0:v]scale=${leftW}:${height}:force_original_aspect_ratio=decrease,pad=${leftW}:${height}:(ow-iw)/2:(oh-ih)/2:color=#0e0b09,setsar=1[leftv]`,
      `[1:v]scale=${rightW}:${height}:force_original_aspect_ratio=decrease,pad=${rightW}:${height}:(ow-iw)/2:(oh-ih)/2:color=#0e0b09,setsar=1[rightc]`,
      '[leftv][rightc]hstack=inputs=2,format=yuv420p[vout]',
    ].join(';');
    const args = [
      '-i', rawVideoPath,
      '-i', slidePngs[0].pngPath,
      '-filter_complex', filter,
      '-map', '[vout]',
      ...(probe.hasAudio ? ['-map', '0:a:0'] : []),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
      ...(probe.hasAudio ? ['-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k'] : []),
      '-movflags', '+faststart',
      outMp4Path,
    ];
    await runFfmpegWithProgress(tools.ffmpeg, args, videoDur, (pct) => {
      emit({ jobId, kind: 'ffmpeg', title: `Baking side card into "${title}"`, detail: `Compositing video & side card… ${Math.max(1, pct)}%`, pct: Math.max(10, pct), cancellable: true });
    }, signal);
    return { durationSec: probeMediaFile(tools.ffprobe, outMp4Path).durationSec };
  }

  // Multi-card side slideshow: build crisp right-pane strip fast, then hstack beside the left video!
  const workDir = mkdtempSync(join(tmpdir(), 'pb-sidecards-'));
  try {
    const sideStripPath = join(workDir, 'side_strip.mp4');
    const minSlideDur = Math.min(...slidePngs.map((s) => Math.max(0, s.durationSec)));
    const n = slidePngs.length;

    if (videoDur >= 12 && minSlideDur >= 1.8) {
      const concatParts: string[] = [];
      for (let i = 0; i < n; i++) {
        if (signal?.aborted) throw new Error('Cancelled.');
        emit({
          jobId,
          kind: 'ffmpeg',
          title: `Baking ${n} side cards into "${title}"`,
          detail: `Preparing side card ${i + 1} of ${n}…`,
          pct: Math.min(26, 6 + Math.round(((i + 0.5) / n) * 20)),
          cancellable: true,
        });
        const trimLeft = i > 0 ? 0.5 : 0;
        const trimRight = i < n - 1 ? 0.5 : 0;
        const tailPad = i === n - 1 ? 2.5 : 0;
        const holdDur = Math.max(0.5, slidePngs[i].durationSec - trimLeft - trimRight + tailPad);
        const holdPath = join(workDir, `shold_${i}.mp4`);
        await encodeDimensionedHoldClip(tools, slidePngs[i].pngPath, holdDur, holdPath, workDir, `sc${i}`, rightW, height, signal);
        concatParts.push(holdPath);
        if (i < n - 1) {
          const xfPath = join(workDir, `sxfade_${i}.mp4`);
          await encodeDimensionedCrossfadeClip(tools, slidePngs[i].pngPath, slidePngs[i + 1].pngPath, xfPath, rightW, height, signal);
          concatParts.push(xfPath);
        }
      }
      const listPath = join(workDir, 'side_concat.txt');
      writeFileSync(listPath, concatParts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n', 'utf8');
      await runFfmpegWithProgress(
        tools.ffmpeg,
        ['-f', 'concat', '-safe', '0', '-i', listPath, '-c:v', 'copy', '-an', sideStripPath],
        videoDur,
        () => {},
        signal,
      );
    } else {
      const fadeSec = Math.min(0.6, Math.max(0.2, minSlideDur * 0.35));
      const vf = `scale=${rightW}:${height}:force_original_aspect_ratio=decrease,pad=${rightW}:${height}:(ow-iw)/2:(oh-ih)/2:color=#0e0b09,setsar=1,format=yuv420p`;
      const inputs: string[] = [];
      const filters: string[] = [];
      for (let i = 0; i < n; i++) {
        const segDur = Math.max(1.0, slidePngs[i].durationSec + (i < n - 1 ? fadeSec : 1.5));
        inputs.push('-loop', '1', '-framerate', '24', '-t', segDur.toFixed(3), '-i', slidePngs[i].pngPath);
        filters.push(`[${i}:v]${vf}[v${i}]`);
      }
      let prevLabel = '[v0]';
      let accOffset = 0;
      for (let i = 1; i < n; i++) {
        accOffset += Math.max(0.6, slidePngs[i - 1].durationSec);
        const outLabel = i === n - 1 ? '[vout]' : `[vx${i}]`;
        filters.push(`${prevLabel}[v${i}]xfade=transition=fade:duration=${fadeSec.toFixed(3)}:offset=${Math.max(0.15, accOffset - fadeSec).toFixed(3)}${outLabel}`);
        prevLabel = outLabel;
      }
      await runFfmpegWithProgress(
        tools.ffmpeg,
        [
          ...inputs,
          '-filter_complex', filters.join(';'),
          '-map', '[vout]',
          '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'ultrafast', '-crf', '24', '-pix_fmt', 'yuv420p',
          '-r', '24', '-an',
          sideStripPath,
        ],
        videoDur,
        () => {},
        signal,
      );
    }

    const filter = [
      `[0:v]scale=${leftW}:${height}:force_original_aspect_ratio=decrease,pad=${leftW}:${height}:(ow-iw)/2:(oh-ih)/2:color=#0e0b09,setsar=1[leftv]`,
      `[1:v]scale=${rightW}:${height},setsar=1[rightc]`,
      '[leftv][rightc]hstack=inputs=2:shortest=1,format=yuv420p[vout]',
    ].join(';');
    const args = [
      '-i', rawVideoPath,
      '-i', sideStripPath,
      '-filter_complex', filter,
      '-map', '[vout]',
      ...(probe.hasAudio ? ['-map', '0:a:0'] : []),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
      ...(probe.hasAudio ? ['-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '192k'] : []),
      '-shortest', '-movflags', '+faststart',
      outMp4Path,
    ];
    await runFfmpegWithProgress(tools.ffmpeg, args, videoDur, (pct) => {
      const uiPct = Math.min(99, 28 + Math.round(Math.max(0, pct) * 0.71));
      emit({ jobId, kind: 'ffmpeg', title: `Baking ${n} side cards into "${title}"`, detail: `Compositing video & ${n} side cards… ${Math.max(1, pct)}%`, pct: uiPct, cancellable: true });
    }, signal);
    return { durationSec: probeMediaFile(tools.ffprobe, outMp4Path).durationSec };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/**
 * Composites an MP4 video (left 70% = 1344×1080) beside a crisp rendered right-hand colorful card PNG
 * (right 30% = 576×1080) on a 1920×1080 stage canvas so ANY USB stick / VLC concert laptop displays both!
 */
export async function bakeMp4WithRightSideCard(
  tools: ToolPaths,
  rawVideoPath: string,
  sideCardPngPath: string,
  outMp4Path: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  title: string,
  signal?: AbortSignal,
): Promise<{ durationSec: number }> {
  const probe = probeMediaFile(tools.ffprobe, rawVideoPath);
  return bakeMp4WithRightSideCards(
    tools,
    rawVideoPath,
    [{ pngPath: sideCardPngPath, durationSec: probe.durationSec || 10 }],
    outMp4Path,
    emit,
    jobId,
    title,
    signal,
  );
}

// ------------------------------------------------------------------ Balance Volume Across Whole Show & Pre-Show Check

export async function balanceVolumeWholeShow(
  tools: ToolPaths,
  dir: string,
  project: ProgramProject,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<number> {
  const targets = project.items.filter(
    (it) => it.kind !== 'pause' && it.kind !== 'slide' && it.kind !== 'stop' && it.diskFile && existsSync(join(dir, it.diskFile)),
  );
  if (!targets.length) return 0;

  let done = 0;
  for (let i = 0; i < targets.length; i++) {
    if (signal?.aborted) throw new Error('Volume balance cancelled.');
    const it = targets[i];
    const filePath = join(dir, it.diskFile!);
    const ext = extname(filePath).slice(1).toLowerCase();
    const probe = probeMediaFile(tools.ffprobe, filePath);
    if (!probe.hasAudio) continue;

    const tmpOut = join(dir, `__su_bal_${it.id}.${ext}`);
    const args = ext === 'mp4'
      ? ['-i', filePath, '-c:v', 'copy', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmpOut]
      : ['-i', filePath, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'libmp3lame', '-b:a', '192k', tmpOut];

    emit({
      jobId,
      kind: 'balance',
      title: 'Balancing volume across whole show',
      detail: `Leveling ${i + 1} of ${targets.length}: ${it.title}`,
      pct: Math.round(((i + 0.2) / targets.length) * 100),
      cancellable: true,
    });

    await runFfmpegWithProgress(tools.ffmpeg, args, probe.durationSec, () => {}, signal);
    copyFileSync(tmpOut, filePath);
    rmSync(tmpOut, { force: true });
    done++;
  }

  emit({
    jobId,
    kind: 'balance',
    title: 'Show volume balanced',
    detail: `Leveled ${done} item${done === 1 ? '' : 's'} to matching hall loudness.`,
    pct: 100,
    done: true,
  });
  return done;
}

export function runPreShowCheck(
  tools: ToolPaths,
  dir: string,
  project: ProgramProject,
  dagOpts?: SegmentDagOpts,
): ShowCheckReport {
  reconcileSerialFilesOnDisk(dir, project);
  const plan = computeContiguousSerialPlan(project.items, true);
  const hiddenSources = getBuildingBlockSourceIds(project.items);
  const issues: ShowCheckIssue[] = [];
  let totalPlayable = 0;
  let readyCount = 0;
  let totalDurationSec = 0;
  const builtMap: Record<string, { diskFile: string; rawFile?: string }> = {};
  const rawMap: Record<string, { rawFile: string }> = {};

  // Populate builtMap/rawMap across ALL playable items first so Combine Existing Segments can evaluate upstream dependencies accurately!
  for (const it of project.items) {
    if (!isPlayableKind(it.kind)) continue;
    const rawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp4`);
    const rawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp3`);
    const rawFile = existsSync(rawMp4) ? `${it.id}.mp4` : existsSync(rawMp3) ? `${it.id}.mp3` : undefined;
    if (rawFile) rawMap[it.id] = { rawFile };
    if (it.diskFile && existsSync(join(dir, it.diskFile))) {
      builtMap[it.id] = { diskFile: it.diskFile, rawFile };
    }
  }

  for (const it of project.items) {
    if (!isPlayableKind(it.kind)) continue;
    totalPlayable++;
    const spec = plan.get(it.id);
    const serial = hiddenSources.has(it.id) ? 'SRC' : (spec?.serialLabel || '?');

    if (!builtMap[it.id]) {
      issues.push({
        level: 'error',
        itemId: it.id,
        serial,
        title: it.title,
        message: 'Not built yet. Open this segment and click Build Segment (or Build Project) before the show.',
      });
      continue;
    }

    const segEval = evaluateSegmentBuildStatus(it, builtMap[it.id], rawMap[it.id], dagOpts || {}, project.items, builtMap, rawMap);
    if (segEval.status === 'needs-build') {
      issues.push({
        level: 'error',
        itemId: it.id,
        serial,
        title: it.title,
        message: `Needs Rebuild: ${segEval.reason}`,
      });
      continue;
    }

    const probe = probeMediaFile(tools.ffprobe, join(dir, it.diskFile!));
    if (probe.sizeBytes < 256 || probe.durationSec <= 0.1) {
      issues.push({
        level: 'error',
        itemId: it.id,
        serial,
        title: it.title,
        message: 'File appears empty or damaged. Please rebuild this segment.',
      });
      continue;
    }

    if (!probe.hasAudio && it.kind !== 'pause') {
      issues.push({
        level: 'warn',
        itemId: it.id,
        serial,
        title: it.title,
        message: 'No audio track detected in this file—please preview to be sure.',
      });
    } else {
      issues.push({
        level: 'ok',
        itemId: it.id,
        serial,
        title: it.title,
        message: `Ready (${it.diskFile}, ${hms(Math.round(probe.durationSec))})`,
      });
    }
    readyCount++;
    totalDurationSec += probe.durationSec;
  }

  if (totalPlayable === 0) {
    issues.push({ level: 'warn', title: 'Empty program', message: 'Add at least one audio, video, or pause segment first.' });
  } else if (readyCount === totalPlayable) {
    const projEval = evaluateProjectBuildStatus(project, builtMap, rawMap, dagOpts || {});
    if (projEval.needsProjectFinalizeOnly) {
      issues.push({
        level: 'warn',
        title: 'Whole-Project Refresh Needed',
        message: projEval.reason,
      });
    }
  }

  const hasErrors = issues.some((x) => x.level === 'error');
  return {
    checkedAt: new Date().toISOString(),
    totalPlayable,
    readyCount,
    totalDurationSec: Math.round(totalDurationSec),
    ok: !hasErrors && totalPlayable > 0,
    issues,
  };
}

// ------------------------------------------------------------------ Delivery Option 3: Export Whole Show as One Movie (.mp4)

/**
 * Stitches every ready playable item (`01_`..`NN_`) into ONE single seamless 1280×720 H.264+AAC `.mp4`
 * movie with embedded `FFMETADATA1` chapter markers so any TV or VLC can skip piece-by-piece!
 */
export async function exportWholeShowMovie(
  tools: ToolPaths,
  dir: string,
  project: ProgramProject,
  outMoviePath: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
  opts?: { videoSourceOverrides?: ReadonlyMap<string, string> },
): Promise<{ moviePath: string; durationSec: number }> {
  reconcileSerialFilesOnDisk(dir, project);
  const hiddenSources = getBuildingBlockSourceIds(project.items);
  const readyItems = project.items.filter(
    (it) => isPlayableKind(it.kind) && !hiddenSources.has(it.id) && it.diskFile && existsSync(join(dir, it.diskFile)),
  );
  if (!readyItems.length) throw new Error('Build at least one item before exporting a full-show movie.');

  const workDir = mkdtempSync(join(tmpdir(), 'pb-movie-'));
  try {
    const normalizedParts: string[] = [];
    const chapters: Array<{ title: string; startMs: number; endMs: number }> = [];
    let cursorMs = 0;

    for (let i = 0; i < readyItems.length; i++) {
      if (signal?.aborted) throw new Error('Movie export cancelled.');
      const it = readyItems[i];
      const overridePath = opts?.videoSourceOverrides?.get(it.id);
      const srcPath = (overridePath && existsSync(overridePath)) ? overridePath : join(dir, it.diskFile!);
      const probe = probeMediaFile(tools.ffprobe, srcPath);
      const dur = Math.max(0.5, probe.durationSec || it.pauseSeconds || 1);
      const partOut = join(workDir, `part_${String(i).padStart(3, '0')}.mp4`);

      emit({
        jobId,
        kind: 'movie',
        title: 'Exporting whole show as one movie',
        detail: `Preparing part ${i + 1} of ${readyItems.length}: ${it.title}`,
        pct: Math.round(((i + 0.3) / (readyItems.length + 1)) * 90),
        cancellable: true,
      });

      const args = probe.hasVideo
        ? [
            '-i', srcPath,
            '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=#140e0a,fps=30,format=yuv420p',
            '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
            ...(probe.hasAudio ? ['-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '192k'] : ['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', '-c:a', 'aac', '-b:a', '192k']),
            partOut,
          ]
        : [
            '-f', 'lavfi', '-i', `color=c=#1b1410:s=1280x720:r=30:d=${dur.toFixed(3)}`,
            '-i', srcPath,
            '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '192k', '-shortest',
            partOut,
          ];

      await runFfmpegWithProgress(tools.ffmpeg, args, dur, () => {}, signal);
      const actualMs = Math.round((probeMediaFile(tools.ffprobe, partOut).durationSec || dur) * 1000);
      chapters.push({ title: it.title || `Item ${i + 1}`, startMs: cursorMs, endMs: cursorMs + actualMs });
      cursorMs += actualMs;
      normalizedParts.push(partOut);
    }

    // Write concat list + FFMETADATA1 chapter file
    const listFile = join(workDir, 'concat.txt');
    writeFileSync(listFile, normalizedParts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n', 'utf8');

    const metaLines = [';FFMETADATA1', `title=${(project.title || 'Music Program').replace(/[=;#\\\n]/g, ' ')}`];
    for (const ch of chapters) {
      metaLines.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${ch.startMs}`, `END=${ch.endMs}`, `title=${ch.title.replace(/[=;#\\\n]/g, ' ')}`);
    }
    const metaFile = join(workDir, 'chapters.txt');
    writeFileSync(metaFile, metaLines.join('\n') + '\n', 'utf8');

    emit({
      jobId,
      kind: 'movie',
      title: 'Exporting whole show as one movie',
      detail: 'Adding chapter markers & finalizing MP4…',
      pct: 94,
      cancellable: true,
    });

    await runFfmpegWithProgress(
      tools.ffmpeg,
      ['-f', 'concat', '-safe', '0', '-i', listFile, '-i', metaFile, '-map_metadata', '1', '-c', 'copy', '-movflags', '+faststart', outMoviePath],
      cursorMs / 1000,
      () => {},
      signal,
    );

    const finalDur = probeMediaFile(tools.ffprobe, outMoviePath).durationSec;
    emit({
      jobId,
      kind: 'movie',
      title: 'Whole-show movie saved',
      detail: `${readyItems.length} chapters · ${hms(Math.round(finalDur))}`,
      pct: 100,
      done: true,
    });
    return { moviePath: resolve(outMoviePath), durationSec: Math.round(finalDur) };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

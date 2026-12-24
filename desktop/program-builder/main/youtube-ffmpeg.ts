// Native yt-dlp & FFmpeg execution engine for Program Builder Desktop:
// - YouTube metadata auto-preview (--dump-json) & direct stream URL fallback (-g)
// - Live byte/percentage progress parsing for yt-dlp & FFmpeg (-progress pipe:1) with Cancel
// - Automatic MP3 + Colorful Card Slideshow -> 1080p MP4 baking & MP4 + Right-Side Card 70/30 compositing
// - 1-click Balance Volume Across Whole Show (EBU R128) & Pre-Show Readiness Check
// - Delivery Option 3: Export Whole Show as One Single Movie (.mp4 with FFMETADATA1 chapters)
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseLink, parseTime, hms } from '../../../src/lib/ytclip';
import {
  effectiveClipUrl,
  isPlayableKind,
  needsAudioProcessing,
  needsVideoProcessing,
  stableClipFilename,
  type ProgramItem,
  type ProgramProject,
} from '../../../src/lib/program';
import { buildAudioStitchArgs, buildVideoStitchArgs } from '../../../src/lib/program-scripts';
import { computeCardSlideSchedule, computeContiguousSerialPlan } from '../../../src/lib/program-notes';
import {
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

function attachAbort(child: ChildProcess, signal?: AbortSignal): () => void {
  if (!signal) return () => {};
  const onAbort = () => {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
    setTimeout(() => { try { if (!child.killed) child.kill('SIGKILL'); } catch { /* ignore */ } }, 1500);
  };
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
}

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
      const child = spawn(tools.ytDlp, args, { shell: false, windowsHide: true, env: ytDlpEnv() });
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
    const child = spawn(ffmpegPath, fullArgs, { shell: false, windowsHide: true });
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
  const isAudio = item.kind === 'mp3';
  const ext: 'mp3' | 'mp4' = isAudio ? 'mp3' : 'mp4';
  const clipsDir = join(dir, DATA_DIR, 'clips');
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.${ext}`);
  const downloadedPaths: string[] = [];
  const totalClips = Math.max(1, item.clips.length);

  for (let idx = 0; idx < item.clips.length; idx++) {
    if (signal?.aborted) throw new Error('Cancelled.');
    const row = item.clips[idx];
    const rawUrl = effectiveClipUrl(item.clips, idx);
    const link = parseLink(rawUrl);
    if (!link || link.kind !== 'video') {
      throw new Error(`Clip ${idx + 1}: Please paste a valid YouTube link first.`);
    }
    const watchUrl = `https://www.youtube.com/watch?v=${link.id}`;
    const clipFile = join(clipsDir, stableClipFilename(item, idx));
    const args: string[] = [
      ...buildYtDlpBaseArgs(tools, cookiesBrowser),
      '--newline',
      '--progress-template',
      'PROG:%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress._percent_str)s|%(progress.speed)s',
    ];

    if (row.mode === 'from-start') {
      const dur = Math.max(1, Number(row.firstSeconds) || 60);
      args.push('--download-sections', `*0-${dur}`, '--force-keyframes-at-cuts');
    } else if (row.mode === 'range') {
      const s = parseTime(row.startText);
      const e = parseTime(row.endText);
      if (s === null || e === null || e <= s) {
        throw new Error(`Clip ${idx + 1}: Enter valid Start and End times (like 0:30 to 2:15).`);
      }
      args.push('--download-sections', `*${s}-${e}`, '--force-keyframes-at-cuts');
    }

    if (isAudio) {
      args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0');
    } else {
      const resCap = item.videoPolish.resolution === 'keep' ? '' : `:${item.videoPolish.resolution}`;
      args.push('-S', `vcodec:h264,res${resCap},acodec:aac`, '--merge-output-format', 'mp4');
    }
    args.push('--force-overwrites', '-o', clipFile, watchUrl);

    emit({
      jobId,
      kind: 'youtube',
      title: `Downloading "${item.title}"`,
      detail: `Clip ${idx + 1} of ${totalClips}…`,
      pct: Math.round((idx / totalClips) * 70),
      cancellable: true,
    });

    await new Promise<void>((resolveP, rejectP) => {
      const child = spawn(tools.ytDlp, args, { shell: false, windowsHide: true, env: ytDlpEnv() });
      const detach = attachAbort(child, signal);
      let stderr = '';
      let buf = '';
      const feed = (chunk: Buffer) => {
        buf += chunk.toString();
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        for (const l of lines) {
          const p = parseYtDlpProgressLine(l.trim());
          if (p) {
            const base = (idx / totalClips) * 70;
            const span = 70 / totalClips;
            const overall = p.pct >= 0 ? Math.round(base + (p.pct / 100) * span) : Math.round(base + span * 0.3);
            const mbDetail = p.loadedBytes && p.totalBytes
              ? `Clip ${idx + 1}/${totalClips} — ${(p.loadedBytes / 1048576).toFixed(1)} of ${(p.totalBytes / 1048576).toFixed(1)} MB`
              : `Clip ${idx + 1}/${totalClips} — ${p.pct >= 0 ? `${p.pct}%` : 'downloading…'}`;
            emit({
              jobId,
              kind: 'youtube',
              title: `Downloading "${item.title}"`,
              detail: mbDetail,
              pct: overall,
              loadedBytes: p.loadedBytes,
              totalBytes: p.totalBytes,
              speedBps: p.speedBps,
              cancellable: true,
            });
          }
        }
      };
      child.stdout.on('data', feed);
      child.stderr.on('data', (d) => { stderr = (stderr + d.toString()).slice(-1600); });
      child.on('error', (e) => { detach(); rejectP(e); });
      child.on('close', (code) => {
        detach();
        if (signal?.aborted) return rejectP(new Error('Download cancelled.'));
        if (code !== 0) return rejectP(new Error(friendlyYtError(stderr || `Download stopped (code ${code}).`)));
        resolveP();
      });
    });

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

/** Processes an uploaded ready-made MP3/MP4 into `_program_data/raw_outputs/<id>.<ext>` (instant copy if no polish). */
export async function buildUploadRawOutput(
  tools: ToolPaths,
  dir: string,
  item: ProgramItem,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<{ rawPath: string; ext: 'mp3' | 'mp4'; durationSec: number }> {
  ensureProgramScaffold(dir);
  if (!item.uploadedMediaFile) throw new Error('Please choose an audio or video file from your computer first.');
  const srcPath = join(dir, DATA_DIR, 'uploads', item.uploadedMediaFile);
  if (!existsSync(srcPath)) throw new Error('The uploaded source file could not be found inside this program folder.');

  const isAudio = item.kind === 'mp3';
  const ext: 'mp3' | 'mp4' = isAudio ? 'mp3' : 'mp4';
  const rawPath = join(dir, DATA_DIR, 'raw_outputs', `${item.id}.${ext}`);
  const srcExt = extname(srcPath).slice(1).toLowerCase();
  const needsProcess = isAudio ? (item.audioPolishEnabled || srcExt !== 'mp3') : (item.videoPolishEnabled || srcExt !== 'mp4');
  const srcDur = probeMediaFile(tools.ffprobe, srcPath).durationSec;

  if (!needsProcess) {
    copyFileSync(srcPath, rawPath);
    return { rawPath, ext, durationSec: srcDur };
  }

  const ffArgs = isAudio
    ? buildAudioStitchArgs([srcPath], rawPath, item.audioPolish)
    : buildVideoStitchArgs([srcPath], rawPath, item.videoPolish, { clipDurations: [srcDur] });

  await runFfmpegWithProgress(
    tools.ffmpeg,
    ffArgs,
    srcDur,
    (pct) => {
      emit({
        jobId,
        kind: 'ffmpeg',
        title: `Polishing "${item.title}"`,
        detail: pct >= 0 ? `Processing… ${pct}%` : 'Processing…',
        pct: Math.max(5, Math.min(95, pct)),
        cancellable: true,
      });
    },
    signal,
  );
  return { rawPath, ext, durationSec: probeMediaFile(tools.ffprobe, rawPath).durationSec };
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

  if (slidePngs.length === 1) {
    const args = [
      '-loop', '1', '-framerate', '2', '-i', slidePngs[0].pngPath,
      '-i', audioPath,
      '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
      '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'veryfast', '-crf', '24', '-r', '24',
      '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
      outMp4Path,
    ];
    await runFfmpegWithProgress(tools.ffmpeg, args, audioDur, (pct) => {
      emit({ jobId, kind: 'ffmpeg', title: `Creating display card video for "${title}"`, detail: `Building slideshow… ${Math.max(0, pct)}%`, pct: Math.max(10, pct), cancellable: true });
    }, signal);
    return { durationSec: probeMediaFile(tools.ffprobe, outMp4Path).durationSec };
  }

  // Multi-card slideshow with smooth 0.6s xfade transitions between cards
  const fadeSec = 0.6;
  const inputs: string[] = [];
  const filters: string[] = [];

  for (let i = 0; i < slidePngs.length; i++) {
    const segDur = Math.max(1.5, slidePngs[i].durationSec + (i < slidePngs.length - 1 ? fadeSec : 0));
    inputs.push('-loop', '1', '-framerate', '24', '-t', segDur.toFixed(3), '-i', slidePngs[i].pngPath);
    filters.push(`[${i}:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[v${i}]`);
  }
  inputs.push('-i', audioPath);
  const audioInputIdx = slidePngs.length;

  let prevLabel = '[v0]';
  let accOffset = 0;
  for (let i = 1; i < slidePngs.length; i++) {
    accOffset += Math.max(0.9, slidePngs[i - 1].durationSec);
    const outLabel = i === slidePngs.length - 1 ? '[vout]' : `[vx${i}]`;
    filters.push(`${prevLabel}[v${i}]xfade=transition=fade:duration=${fadeSec}:offset=${Math.max(0.2, accOffset - fadeSec).toFixed(3)}${outLabel}`);
    prevLabel = outLabel;
  }

  const args = [
    ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '[vout]',
    '-map', `${audioInputIdx}:a`,
    '-c:v', 'libx264', '-tune', 'stillimage', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
    outMp4Path,
  ];

  await runFfmpegWithProgress(tools.ffmpeg, args, audioDur, (pct) => {
    emit({ jobId, kind: 'ffmpeg', title: `Creating slideshow video for "${title}"`, detail: `Joining ${slidePngs.length} colorful cards… ${Math.max(0, pct)}%`, pct: Math.max(10, pct), cancellable: true });
  }, signal);
  return { durationSec: probeMediaFile(tools.ffprobe, outMp4Path).durationSec };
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
  const filter = [
    '[0:v]scale=1344:1080:force_original_aspect_ratio=decrease,pad=1344:1080:(ow-iw)/2:(oh-ih)/2:color=#0e0b09,setsar=1[leftv]',
    '[1:v]scale=576:1080,setsar=1[rightc]',
    '[leftv][rightc]hstack=inputs=2,format=yuv420p[vout]',
  ].join(';');

  const args = [
    '-i', rawVideoPath,
    '-i', sideCardPngPath,
    '-filter_complex', filter,
    '-map', '[vout]',
    ...(probe.hasAudio ? ['-map', '0:a:0'] : []),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
    ...(probe.hasAudio ? ['-c:a', 'aac', '-b:a', '192k'] : []),
    '-movflags', '+faststart',
    outMp4Path,
  ];
  await runFfmpegWithProgress(tools.ffmpeg, args, probe.durationSec, (pct) => {
    emit({ jobId, kind: 'ffmpeg', title: `Adding side card to "${title}"`, detail: `Compositing video & side card… ${Math.max(0, pct)}%`, pct: Math.max(10, pct), cancellable: true });
  }, signal);
  return { durationSec: probeMediaFile(tools.ffprobe, outMp4Path).durationSec };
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
  const issues: ShowCheckIssue[] = [];
  let totalPlayable = 0;
  let readyCount = 0;
  let totalDurationSec = 0;
  const builtMap: Record<string, { diskFile: string; rawFile?: string }> = {};
  const rawMap: Record<string, { rawFile: string }> = {};

  for (const it of project.items) {
    if (!isPlayableKind(it.kind)) continue;
    totalPlayable++;
    const spec = plan.get(it.id);
    const serial = spec?.serialLabel || '?';

    const rawMp4 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp4`);
    const rawMp3 = join(dir, DATA_DIR, 'raw_outputs', `${it.id}.mp3`);
    const rawFile = existsSync(rawMp4) ? `${it.id}.mp4` : existsSync(rawMp3) ? `${it.id}.mp3` : undefined;
    if (rawFile) rawMap[it.id] = { rawFile };

    if (!it.diskFile || !existsSync(join(dir, it.diskFile))) {
      issues.push({
        level: 'error',
        itemId: it.id,
        serial,
        title: it.title,
        message: 'Not built yet. Open this segment and click Build Segment (or Build Project) before the show.',
      });
      continue;
    }

    builtMap[it.id] = { diskFile: it.diskFile, rawFile };

    const segEval = evaluateSegmentBuildStatus(it, builtMap[it.id], rawMap[it.id], dagOpts || {});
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

    const probe = probeMediaFile(tools.ffprobe, join(dir, it.diskFile));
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
): Promise<{ moviePath: string; durationSec: number }> {
  reconcileSerialFilesOnDisk(dir, project);
  const readyItems = project.items.filter(
    (it) => isPlayableKind(it.kind) && it.diskFile && existsSync(join(dir, it.diskFile)),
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
      const srcPath = join(dir, it.diskFile!);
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

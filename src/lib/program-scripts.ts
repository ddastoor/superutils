// Pure zero-DOM Windows (.bat) & Linux (.sh) helper script + FFmpeg stitch-plan generator for Program Builder (#/program).
// Reuses src/lib/ytcmds.ts safe quoting and src/lib/ytclip.ts link/time parsing so every generated yt-dlp command
// passes real yt-dlp CLI verification and every FFmpeg filtergraph runs cleanly both in-browser and on Windows/Linux PCs.
import { parseLink, parseTime, hms } from './ytclip';
import { quote, line, type Cmd } from './ytcmds';
import {
  effectiveClipUrl,
  stableClipFilename,
  stableStitchedFilename,
  itemExt,
  safeFileStem,
  type ProgramItem,
  type ProgramProject,
  type VideoPolish,
  type AudioPolish,
  type BundledScriptsSnapshot,
} from './program';

export const CLIPS_FOLDER = 'Program_Clips';

export interface ItemScriptPlan {
  itemId: string;
  cmds: Cmd[];
  expectedFiles: string[];
  stitchedOutput?: string;
  problems: string[];
}

function normalizedWatchUrl(rawUrl: string): string | null {
  const link = parseLink(rawUrl);
  if (!link || link.kind !== 'video') return null;
  return `https://www.youtube.com/watch?v=${link.id}`;
}

/**
 * Builds the exact yt-dlp commands for one YouTube MP4 or MP3 panel (and optionally the local PC
 * ffmpeg stitch command when item.stitchOnPc is enabled).
 */
export function buildItemScriptPlan(item: ProgramItem): ItemScriptPlan {
  const isYt =
    (item.kind === 'mp4' && (item.mp4Source === 'youtube' || item.mp4Source === 'youtube-stitch' || item.mp4Source === 'yt-visual'))
    || (item.kind === 'mp3' && (item.mp3Source === 'youtube' || item.mp3Source === 'youtube-stitch'));
  if (!isYt) return { itemId: item.id, cmds: [], expectedFiles: [], problems: [] };

  const cmds: Cmd[] = [];
  const expectedFiles: string[] = [];
  const problems: string[] = [];
  const isAudio = item.kind === 'mp3' || (item.kind === 'mp4' && item.mp4Source === 'yt-visual');

  item.clips.forEach((row, idx) => {
    const rawUrl = effectiveClipUrl(item.clips, idx);
    if (!rawUrl) {
      problems.push(`Clip ${idx + 1}: Paste a YouTube link first.`);
      return;
    }
    const url = normalizedWatchUrl(rawUrl);
    if (!url) {
      problems.push(`Clip ${idx + 1}: That does not look like a valid YouTube video link.`);
      return;
    }

    const expectedClipName = isAudio
      ? stableClipFilename(item, idx).replace(/\.mp4$/i, '.mp3')
      : stableClipFilename(item, idx);
    // Use `.%(ext)s` so yt-dlp's FFmpegExtractAudioPP / FFmpegMergerPP NEVER produces double extensions (.mp3.mp3 / .mp4.mp4)!
    const outTemplate = `${CLIPS_FOLDER}/${expectedClipName.replace(/\.(mp3|mp4)$/i, '')}.%(ext)s`;
    const args: string[] = [];

    if (row.mode === 'from-start') {
      const dur = Math.max(1, Number(row.firstSeconds) || 0);
      args.push('--download-sections', `*0-${dur}`, '--force-keyframes-at-cuts');
    } else if (row.mode === 'range') {
      const s = parseTime(row.startText);
      const e = parseTime(row.endText);
      if (s === null || e === null) {
        problems.push(`Clip ${idx + 1}: Enter times like 0:30 and 2:15.`);
        return;
      }
      if (e <= s) {
        problems.push(`Clip ${idx + 1}: End time (${hms(e)}) must be after Start time (${hms(s)}).`);
        return;
      }
      args.push('--download-sections', `*${s}-${e}`, '--force-keyframes-at-cuts');
    }

    if (isAudio) {
      args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0');
    } else {
      const resCap = item.videoPolish.resolution === 'keep' ? '' : `:${item.videoPolish.resolution}`;
      // H.264 + AAC MP4 plays cleanly on every TV, USB player, Windows Media Player, and VLC
      args.push('-S', `vcodec:h264,res${resCap},acodec:aac`, '--merge-output-format', 'mp4');
    }

    args.push('--no-playlist', '-o', outTemplate, url);
    const desc =
      row.mode === 'whole'
        ? `Download full ${isAudio ? 'audio' : 'video'} for "${item.title}" (Clip ${idx + 1})`
        : row.mode === 'from-start'
          ? `Download first ${row.firstSeconds}s for "${item.title}" (Clip ${idx + 1})`
          : `Download ${row.startText} to ${row.endText} for "${item.title}" (Clip ${idx + 1})`;

    cmds.push({ tool: 'yt-dlp', args, label: desc });
    expectedFiles.push(expectedClipName);
  });

  let stitchedOutput: string | undefined;
  if (item.stitchOnPc && expectedFiles.length > 0 && problems.length === 0) {
    const outName = stableStitchedFilename(item);
    stitchedOutput = outName;
    const inPaths = expectedFiles.map((f) => `${CLIPS_FOLDER}/${f}`);
    const outPath = `${CLIPS_FOLDER}/${outName}`;
    const ffArgs = isAudio
      ? buildAudioStitchArgs(inPaths, outPath, item.audioPolish)
      : buildVideoStitchArgs(inPaths, outPath, item.videoPolish);
    cmds.push({
      tool: 'ffmpeg',
      args: ffArgs,
      label: `Join & polish "${item.title}" directly on this computer -> ${outName}`,
    });
  }

  return { itemId: item.id, cmds, expectedFiles, stitchedOutput, problems };
}

// ------------------------------------------------------------------ Shared FFmpeg Filtergraphs (Browser WASM + Local PC)

function clampSpeed(s: number): number {
  return Math.max(0.5, Math.min(2, Number.isFinite(s) ? s : 1));
}

function atempoExpr(speed: number): string {
  const s = clampSpeed(speed);
  if (Math.abs(s - 1) < 0.01) return '';
  return `atempo=${s.toFixed(3)}`;
}

function soundPresetFilter(preset: AudioPolish['soundPreset']): string {
  switch (preset) {
    case 'voice': return 'highpass=f=85,equalizer=f=2800:t=q:w=1.2:g=3.0';
    case 'warm':  return 'equalizer=f=180:t=q:w=1.0:g=2.5,equalizer=f=4500:t=q:w=1.2:g=-1.5';
    case 'music': return 'equalizer=f=90:t=q:w=1.0:g=2.0,equalizer=f=6000:t=q:w=1.2:g=2.0';
    default: return '';
  }
}

/**
 * Pure FFmpeg argument builder for joining & polishing 1..N audio files into one clean MP3.
 * Works identically in browser ffmpeg.wasm and native Windows/Linux ffmpeg 6.1+.
 */
export function buildAudioStitchArgs(inputs: readonly string[], outPath: string, p: AudioPolish): string[] {
  const args: string[] = ['-y'];
  const trimStart = Math.max(0, Number(p.trimStartSec) || 0);
  const trimEnd = Math.max(0, Number(p.trimEndSec) || 0);
  for (let i = 0; i < inputs.length; i++) {
    if (inputs.length === 1 && trimStart > 0) args.push('-ss', String(trimStart));
    if (inputs.length === 1 && trimEnd > trimStart) args.push('-to', String(trimEnd));
    args.push('-i', inputs[i]);
  }

  const filters: string[] = [];
  const n = inputs.length;
  for (let i = 0; i < n; i++) {
    filters.push(`[${i}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[a${i}]`);
  }

  let cur = 'a0';
  if (n > 1) {
    if (p.crossfadeSeconds > 0) {
      const d = Math.max(0.2, Math.min(3, p.crossfadeSeconds)).toFixed(2);
      for (let i = 1; i < n; i++) {
        const nxt = i === n - 1 ? 'ajoin' : `acf${i}`;
        filters.push(`[${cur}][a${i}]acrossfade=d=${d}:c1=tri:c2=tri[${nxt}]`);
        cur = nxt;
      }
    } else if (p.gapSeconds > 0) {
      const gapDur = Math.max(0.2, Math.min(10, p.gapSeconds)).toFixed(2);
      const concatIn: string[] = [];
      for (let i = 0; i < n; i++) {
        concatIn.push(`[a${i}]`);
        if (i < n - 1) {
          filters.push(`aevalsrc=0:s=44100:c=stereo:d=${gapDur}[agap${i}]`);
          concatIn.push(`[agap${i}]`);
        }
      }
      filters.push(`${concatIn.join('')}concat=n=${n * 2 - 1}:v=0:a=1[ajoin]`);
      cur = 'ajoin';
    } else {
      const concatIn = Array.from({ length: n }, (_, i) => `[a${i}]`).join('');
      filters.push(`${concatIn}concat=n=${n}:v=0:a=1[ajoin]`);
      cur = 'ajoin';
    }
  }

  const post: string[] = [];
  if (p.trimSilence) post.push('silenceremove=start_periods=1:start_threshold=-45dB:detection=peak');
  const eq = soundPresetFilter(p.soundPreset);
  if (eq) post.push(eq);
  const spd = atempoExpr(p.speed);
  if (spd) post.push(spd);
  if (p.evenVolume) post.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  if (p.fadeInOut) post.push('afade=t=in:st=0:d=0.6');

  if (post.length) {
    filters.push(`[${cur}]${post.join(',')}[aout]`);
    cur = 'aout';
  }

  args.push('-filter_complex', filters.join(';'), '-map', `[${cur}]`, '-vn', '-c:a', 'libmp3lame', '-b:a', '192k', outPath);
  return args;
}

function videoLookFilter(look: VideoPolish['look']): string {
  switch (look) {
    case 'bright': return 'eq=brightness=0.06:contrast=1.06:saturation=1.08';
    case 'warm':   return 'colorbalance=rs=0.06:gs=0.02:bs=-0.05';
    case 'cinema': return 'eq=contrast=1.10:saturation=0.92';
    default: return '';
  }
}

/**
 * Pure FFmpeg argument builder for joining & polishing 1..N MP4 video clips into one TV-friendly H.264+AAC MP4.
 * Supports resolution unifying, intro title card (optional via solid-color intro), volume balance, fades,
 * speed, color look, and trim — works cleanly on both browser ffmpeg.wasm and native PC ffmpeg 6.1+.
 */
export function buildVideoStitchArgs(
  inputs: readonly string[],
  outPath: string,
  p: VideoPolish,
  opts: { clipDurations?: readonly number[]; fontFile?: string; titleAssPath?: string; watermarkAssPath?: string; fontsDir?: string } = {},
): string[] {
  const args: string[] = ['-y'];
  const w = p.resolution === '1080' ? 1920 : 1280;
  const h = p.resolution === '1080' ? 1080 : 720;
  const filters: string[] = [];

  // Optional intro title screen generated via color + anullsrc (no extra input file needed)
  let segCount = 0;
  const vSegs: string[] = [];
  const aSegs: string[] = [];

  if (p.titleCard.enabled && (p.titleCard.title.trim() || p.titleCard.subtitle.trim())) {
    const dur = Math.max(2, Math.min(12, Number(p.titleCard.durationSec) || 4));
    const bg = p.titleCard.theme === 'light' ? '0xf8fafc' : p.titleCard.theme === 'warm' ? '0x2c1d12' : '0x0f172a';
    let vf = `color=c=${bg}:s=${w}x${h}:d=${dur}:r=30,format=yuv420p`;
    if (opts.titleAssPath) {
      const fdir = opts.fontsDir ? `:fontsdir=${opts.fontsDir}` : '';
      vf += `,ass=filename=${opts.titleAssPath}${fdir}`;
    } else {
      const fg = p.titleCard.theme === 'light' ? '0x0f172a' : '0xf8fafc';
      const subFg = p.titleCard.theme === 'light' ? '0x475569' : '0xcbd5e1';
      const esc = (t: string) => t.replace(/[\\':%]/g, (ch) => (ch === '%' ? '%%' : `\\${ch}`)).slice(0, 80);
      const fontArg = opts.fontFile ? `:fontfile='${opts.fontFile}'` : '';
      const titleStr = esc(p.titleCard.title.trim() || 'Presentation');
      const subStr = esc(p.titleCard.subtitle.trim());
      vf += `,drawtext=text='${titleStr}'${fontArg}:fontcolor=${fg}:fontsize=${Math.round(h * 0.075)}:x=(w-text_w)/2:y=(h-text_h)/2${subStr ? '-34' : ''}`;
      if (subStr) {
        vf += `,drawtext=text='${subStr}'${fontArg}:fontcolor=${subFg}:fontsize=${Math.round(h * 0.04)}:x=(w-text_w)/2:y=(h-text_h)/2+42`;
      }
    }
    vf += `,fade=t=in:st=0:d=0.5,fade=t=out:st=${Math.max(0.5, dur - 0.5).toFixed(2)}:d=0.5`;
    filters.push(`${vf}[vt0]`);
    filters.push(`aevalsrc=0:s=44100:c=stereo:d=${dur}[at0]`);
    vSegs.push('[vt0]');
    aSegs.push('[at0]');
    segCount++;
  }

  for (let i = 0; i < inputs.length; i++) {
    if (inputs.length === 1 && p.trimStartSec > 0) args.push('-ss', String(p.trimStartSec));
    if (inputs.length === 1 && p.trimEndSec > p.trimStartSec) args.push('-to', String(p.trimEndSec));
    args.push('-i', inputs[i]);

    const scaleStep = p.resolution === 'keep' && inputs.length === 1 && segCount === 0
      ? 'format=yuv420p,setsar=1'
      : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,fps=30,format=yuv420p,setsar=1`;

    const vChain = [scaleStep];
    if (p.fadeInOut && p.transition === 'fadeblack' && (inputs.length > 1 || segCount > 0)) {
      vChain.push('fade=t=in:st=0:d=0.4');
    }
    filters.push(`[${i}:v]${vChain.join(',')}[v${i}]`);
    filters.push(`[${i}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[a${i}]`);
    vSegs.push(`[v${i}]`);
    aSegs.push(`[a${i}]`);
    segCount++;
  }

  let vCur = vSegs[0].slice(1, -1);
  let aCur = aSegs[0].slice(1, -1);

  if (segCount > 1) {
    const canXfade =
      p.transition !== 'cut' &&
      opts.clipDurations &&
      opts.clipDurations.length === inputs.length &&
      opts.clipDurations.every((d) => Number.isFinite(d) && d > 1.5);

    if (canXfade) {
      const td = Math.max(0.25, Math.min(1.5, p.transitionSec || 0.5));
      const mode = p.transition === 'fadeblack' ? 'fadeblack' : 'fade';
      const allDurs: number[] = [];
      if (p.titleCard.enabled && (p.titleCard.title.trim() || p.titleCard.subtitle.trim())) {
        allDurs.push(Math.max(2, Math.min(12, Number(p.titleCard.durationSec) || 4)));
      }
      allDurs.push(...opts.clipDurations!);

      let offset = Math.max(0.2, allDurs[0] - td);
      for (let k = 1; k < segCount; k++) {
        const vNext = k === segCount - 1 ? 'vjoin' : `vx${k}`;
        const aNext = k === segCount - 1 ? 'ajoin' : `ax${k}`;
        filters.push(`[${vCur}]${vSegs[k]}xfade=transition=${mode}:duration=${td.toFixed(2)}:offset=${offset.toFixed(2)}[${vNext}]`);
        filters.push(`[${aCur}]${aSegs[k]}acrossfade=d=${td.toFixed(2)}:c1=tri:c2=tri[${aNext}]`);
        vCur = vNext;
        aCur = aNext;
        offset += Math.max(0.2, allDurs[k] - td);
      }
    } else {
      const pairs = vSegs.map((vs, k) => `${vs}${aSegs[k]}`).join('');
      filters.push(`${pairs}concat=n=${segCount}:v=1:a=1[vjoin][ajoin]`);
      vCur = 'vjoin';
      aCur = 'ajoin';
    }
  }

  // Post video polish
  const vPost: string[] = [];
  const look = videoLookFilter(p.look);
  if (look) vPost.push(look);
  const sp = clampSpeed(p.speed);
  if (Math.abs(sp - 1) > 0.01) vPost.push(`setpts=${(1 / sp).toFixed(4)}*PTS`);
  if (p.fadeInOut) vPost.push('fade=t=in:st=0:d=0.5');
  if (p.watermarkText.trim()) {
    if (opts.watermarkAssPath) {
      const fdir = opts.fontsDir ? `:fontsdir=${opts.fontsDir}` : '';
      vPost.push(`ass=filename=${opts.watermarkAssPath}${fdir}`);
    } else {
      const escWm = p.watermarkText.trim().slice(0, 48).replace(/[\\':%]/g, (c) => (c === '%' ? '%%' : `\\${c}`));
      const fontArg = opts.fontFile ? `:fontfile='${opts.fontFile}'` : '';
      vPost.push(`drawtext=text='${escWm}'${fontArg}:fontcolor=white@0.8:fontsize=24:box=1:boxcolor=black@0.4:boxborderw=8:x=w-tw-24:y=h-th-24`);
    }
  }
  if (vPost.length) {
    filters.push(`[${vCur}]${vPost.join(',')}[vout]`);
    vCur = 'vout';
  }

  // Post audio polish
  const aPost: string[] = [];
  if (p.removeSilence) aPost.push('silenceremove=start_periods=1:start_threshold=-45dB:detection=peak');
  const aSpd = atempoExpr(p.speed);
  if (aSpd) aPost.push(aSpd);
  if (p.evenVolume) aPost.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  if (p.fadeInOut) aPost.push('afade=t=in:st=0:d=0.5');
  if (aPost.length) {
    filters.push(`[${aCur}]${aPost.join(',')}[aout]`);
    aCur = 'aout';
  }

  args.push(
    '-filter_complex', filters.join(';'),
    '-map', `[${vCur}]`,
    '-map', `[${aCur}]`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k',
    '-movflags', '+faststart',
    outPath,
  );
  return args;
}

// ------------------------------------------------------------------ Windows .bat & Linux .sh Renderers

const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
const batEcho = (s: string) => `echo ${s.replace(/%/g, '%%').replace(/[&|<>^]/g, (c) => `^${c}`)}`;

/** Renders a senior-friendly Windows .bat helper script (CRLF, UTF-8, doubled %, clean Program_Clips folder). */
export function renderWindowsBat(cmds: readonly Cmd[], title: string): string {
  const out = [
    '@echo off',
    'chcp 65001 >nul',
    `rem ${title.replace(/[\r\n%&|<>^]/g, ' ')}`,
    'rem Made by SuperUtils Program Builder (Windows).',
    'rem Double-click this file. It saves your clips into the "Program_Clips" folder right next to this file.',
    'cd /d "%~dp0"',
    `if not exist "${CLIPS_FOLDER}" mkdir "${CLIPS_FOLDER}"`,
    'set "Y=yt-dlp"',
    'if exist "%~dp0yt-dlp.exe" set "Y=%~dp0yt-dlp.exe"',
    'if exist "%~dp0yt-dlp.exe" goto haveY',
    'where yt-dlp >nul 2>nul',
    'if errorlevel 1 goto noY',
    ':haveY',
    'set "F=ffmpeg"',
    'if exist "%~dp0ffmpeg.exe" set "F=%~dp0ffmpeg.exe"',
    'if exist "%~dp0ffmpeg.exe" goto haveF',
    'where ffmpeg >nul 2>nul',
    'if errorlevel 1 goto noF',
    ':haveF',
    'echo.',
    batEcho(`Starting: ${title}`),
    'echo Please wait until you see "ALL DONE!" below.',
    'echo.',
  ];
  cmds.forEach((c, i) => {
    out.push(batEcho(`[${i + 1} of ${cmds.length}] ${c.label}`));
    const bin = c.tool === 'yt-dlp' ? '"%Y%"' : '"%F%"';
    out.push([bin, ...c.args.map((a) => quote(a).replace(/%/g, '%%'))].join(' '));
    out.push('if errorlevel 1 goto failed');
    out.push('echo.');
  });
  out.push(
    'echo ======================================================',
    'echo ALL DONE! Your clips are saved in the "Program_Clips" folder.',
    'echo Go back to SuperUtils and click "Load Downloaded Clips Folder".',
    'echo ======================================================',
    'pause',
    'exit /b 0',
    ':noY',
    'echo The YouTube download helper (yt-dlp) is not installed yet.',
    'echo Run the "First-time setup" script from SuperUtils once, or run: winget install yt-dlp.yt-dlp',
    'pause',
    'exit /b 1',
    ':noF',
    'echo The media helper (ffmpeg) is not installed yet.',
    'echo Run the "First-time setup" script from SuperUtils once, or run: winget install Gyan.FFmpeg',
    'pause',
    'exit /b 1',
    ':failed',
    'echo.',
    'echo One step did not finish - see the message above.',
    'echo You can double-click this file again to retry; finished clips will be skipped.',
    'pause',
    'exit /b 1',
    '',
  );
  return out.join('\r\n');
}

/** Renders a senior-friendly Linux .sh helper script (LF, bash strict mode, clean Program_Clips folder). */
export function renderLinuxSh(cmds: readonly Cmd[], title: string): string {
  const out = [
    '#!/usr/bin/env bash',
    `# ${title.replace(/[\r\n]/g, ' ')}`,
    '# Made by SuperUtils Program Builder (Linux).',
    '# Run this file in Terminal:  bash "this-file.sh"',
    'set -euo pipefail',
    'cd "$(dirname "$0")"',
    `mkdir -p "${CLIPS_FOLDER}"`,
    'Y=yt-dlp',
    'if ! command -v yt-dlp >/dev/null 2>&1; then',
    '  if [ -x ./yt-dlp_linux ]; then Y=./yt-dlp_linux',
    '  elif [ -x ./yt-dlp_linux_aarch64 ]; then Y=./yt-dlp_linux_aarch64',
    '  else echo "yt-dlp is not installed yet. Run the First-time setup script from SuperUtils once."; exit 1; fi',
    'fi',
    'if ! command -v ffmpeg >/dev/null 2>&1; then',
    '  echo "ffmpeg is not installed yet. Run: sudo apt install ffmpeg"; exit 1',
    'fi',
    `printf '%s\\n\\n' ${sq(`Starting: ${title}`)}`,
  ];
  cmds.forEach((c, i) => {
    out.push(`printf '%s\\n' ${sq(`[${i + 1} of ${cmds.length}] ${c.label}`)}`);
    const bin = c.tool === 'yt-dlp' ? '"$Y"' : 'ffmpeg';
    out.push([bin, ...c.args.map(quote)].join(' '));
  });
  out.push(
    'echo ""',
    'echo "======================================================"',
    'echo "ALL DONE! Your clips are saved in the Program_Clips folder."',
    'echo "Go back to SuperUtils and click Load Downloaded Clips Folder."',
    'echo "======================================================"',
    '',
  );
  return out.join('\n');
}

/** One-time plain-English Windows setup helper (installs yt-dlp, ffmpeg & Deno via winget, or falls back to direct yt-dlp.exe). */
export function renderSetupWindowsBat(): string {
  return [
    '@echo off',
    'chcp 65001 >nul',
    'rem SuperUtils Program Builder - One-Time Windows Setup Helper',
    'echo This one-time helper installs the free YouTube clip tools on your Windows PC.',
    'echo.',
    'where winget >nul 2>nul',
    'if errorlevel 1 goto direct',
    'echo Installing YouTube helper (yt-dlp)...',
    'winget install -e --id yt-dlp.yt-dlp --accept-source-agreements --accept-package-agreements',
    'echo Installing media helper (FFmpeg)...',
    'winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements',
    'echo Installing Deno helper...',
    'winget install -e --id DenoLand.Deno --accept-source-agreements --accept-package-agreements',
    'echo.',
    'echo Setup finished! Close this window and open a fresh helper script when ready.',
    'pause',
    'exit /b 0',
    ':direct',
    'echo Downloading yt-dlp.exe into this folder...',
    'curl -L -o "%~dp0yt-dlp.exe" https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
    'echo Done! Keep yt-dlp.exe in the same folder as your helper scripts.',
    'pause',
    '',
  ].join('\r\n');
}

/** One-time plain-English Linux setup helper. */
export function renderSetupLinuxSh(): string {
  return [
    '#!/usr/bin/env bash',
    '# SuperUtils Program Builder - One-Time Linux Setup Helper',
    'set -euo pipefail',
    'cd "$(dirname "$0")"',
    'echo "Checking YouTube & media helpers on this Linux computer..."',
    'if ! command -v ffmpeg >/dev/null 2>&1; then',
    '  echo "Installing ffmpeg (may ask for your Linux password)..."',
    '  if command -v apt-get >/dev/null 2>&1; then sudo apt-get update && sudo apt-get install -y ffmpeg',
    '  elif command -v dnf >/dev/null 2>&1; then sudo dnf install -y ffmpeg',
    '  else echo "Please install ffmpeg using your Linux package manager."; fi',
    'fi',
    'if ! command -v yt-dlp >/dev/null 2>&1 && [ ! -x ./yt-dlp_linux ]; then',
    '  echo "Downloading latest yt-dlp binary into this folder..."',
    '  curl -fsSL -o ./yt-dlp_linux https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux',
    '  chmod +x ./yt-dlp_linux',
    'fi',
    'echo "All set! You can now run your Program Builder .sh helper scripts."',
    '',
  ].join('\n');
}

/** Collects every YouTube command across the whole program for the master 1-click helper script. */
export function buildMasterScriptPlan(project: ProgramProject): {
  cmds: Cmd[];
  problems: Array<{ itemId: string; title: string; problem: string }>;
  totalYoutubePanels: number;
} {
  const cmds: Cmd[] = [];
  const problems: Array<{ itemId: string; title: string; problem: string }> = [];
  let totalYoutubePanels = 0;

  for (const item of project.items) {
    const plan = buildItemScriptPlan(item);
    if (plan.cmds.length || plan.problems.length) totalYoutubePanels++;
    for (const c of plan.cmds) cmds.push(c);
    for (const pr of plan.problems) problems.push({ itemId: item.id, title: item.title, problem: pr });
  }
  return { cmds, problems, totalYoutubePanels };
}

/** Generates the complete snapshot of Windows & Linux scripts bundled inside stateless .suprogram.json exports. */
export function buildBundledScriptsSnapshot(project: ProgramProject): BundledScriptsSnapshot {
  const master = buildMasterScriptPlan(project);
  const perPanel: Record<string, { windowsBat?: string; linuxSh?: string }> = {};
  for (const item of project.items) {
    const p = buildItemScriptPlan(item);
    if (p.cmds.length) {
      perPanel[item.id] = {
        windowsBat: renderWindowsBat(p.cmds, `${project.title} — ${item.title}`),
        linuxSh: renderLinuxSh(p.cmds, `${project.title} — ${item.title}`),
      };
    }
  }
  return {
    ...(master.cmds.length
      ? {
          masterWindowsBat: renderWindowsBat(master.cmds, `${project.title} (All YouTube Clips)`),
          masterLinuxSh: renderLinuxSh(master.cmds, `${project.title} (All YouTube Clips)`),
        }
      : {}),
    setupWindowsBat: renderSetupWindowsBat(),
    setupLinuxSh: renderSetupLinuxSh(),
    perPanel,
  };
}

export function scriptFilenameForItem(item: ProgramItem, os: 'windows' | 'linux'): string {
  const stem = safeFileStem(item.title, itemExt(item), 24);
  return `${item.id}_${stem}_clips.${os === 'windows' ? 'bat' : 'sh'}`;
}

export function formatReadableCommands(cmds: readonly Cmd[]): string {
  return cmds.map((c, i) => `# ${i + 1}. ${c.label}\n${line(c)}`).join('\n\n');
}

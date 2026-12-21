// FFmpeg tab: PC scripts (.sh / .bat for native FFmpeg 6/7+) and multi-step Recipe definitions (pure, no DOM).
// Reuses `quote` from src/lib/ytcmds.ts and doubles every % in .bat files (same conventions as YouTube Clip).
import { quote } from './ytcmds';
import { DEFAULTS, JOBS, secondFor, type Job, type Built } from './ffjobs';

export const JOB_TITLE: Record<Job, string> = Object.fromEntries(JOBS) as Record<Job, string>;

export interface RecipeStep { job: Job; opts: Record<string, any> }
export interface RecipePreset { id: string; label: string; steps: RecipeStep[] }

/** Jobs that cannot be chained in a single-file recipe (multi-clip inputs, reports, multi-file zips, or mandatory 2nd file). */
const NO_RECIPE = new Set<Job>(['join', 'transitions', 'stack', 'analyse', 'frames', 'scenes', 'split', 'scenesplit', 'obstracks', 'gapsplit', 'micsync', 'countdown', 'tiktokcaps', 'audiobook', 'photolapse', 'webbundle', 'explain', 'raw']);
export function canChain(job: Job, o: Record<string, any>): string | null {
  if (NO_RECIPE.has(job)) return `“${JOB_TITLE[job]}” cannot be chained inside a recipe — run it on its own.`;
  const sec = secondFor(job, o);
  if (sec && !sec.optional) return `“${JOB_TITLE[job]}” needs a second file, so it cannot be chained in a recipe.`;
  return null;
}

/** One-line human summary of a recipe step for the step list UI. */
export function describeStep(s: RecipeStep): string {
  const o = s.opts, t = JOB_TITLE[s.job] || s.job;
  switch (s.job) {
    case 'trim': return `Trim (${o.start || '0'} → ${o.end || 'end'}${o.exact ? ', exact' : ''})`;
    case 'fit': return `Fit to ${o.fitShape} (${o.fitBg})`;
    case 'resize': return `Resize (${o.height}p)`;
    case 'crop': return `Crop (${o.crop})`;
    case 'rotate': return `Rotate / flip (${o.rot})`;
    case 'fps': return `Frame rate (${o.fps} fps)`;
    case 'speed': return `Speed (${o.speed}×)`;
    case 'fade': return `Fade (${o.fadeWhich}, ${o.fadeLen} s)`;
    case 'loudnorm': return `Normalise loudness (${o.lnTarget} LUFS, ${o.lnPeak} dBTP)`;
    case 'voicepolish': return `Voice polish (${o.vpTarget === 'none' ? 'keep level' : `${o.vpTarget} LUFS`})`;
    case 'repair': return `Audio repair (${[o.rpDeclip && 'de-clip', o.rpDeclick && 'de-click', o.rpDenoise !== 'off' && `denoise ${o.rpDenoise}`, o.rpDialogue && 'dialogue'].filter(Boolean).join(', ')})`;
    case 'karaoke': return `Karaoke centre removal${o.krBass ? ` (keep bass <${o.krCutoff} Hz)` : ''}`;
    case 'jumpcut': return `Jump cuts (${o.jcLevel} dB, >${o.jcMin} s)`;
    case 'deadtime': return `Dead-time (${o.dtMode === 'cut' ? 'cut frozen' : `${o.dtSpeed}× frozen`})`;
    case 'screenpolish': return `Polished screen (${o.spRes === 'keep' ? 'keep size' : `${o.spRes}p`}, ${o.spFrame})`;
    case 'platform': return `Platform preset (${o.plTarget}, ${o.plFit})`;
    case 'intermediate': return `Editing intermediate (${o.edCodec})`;
    case 'convert': return `Convert to ${String(o.fmt || 'mp4').toUpperCase()}`;
    case 'audio': return `Extract audio (${o.aud})`;
    case 'titlecard': return o.tcKind === 'card' ? `Title card (${o.tcCardDur} s: ${o.tcName})` : `Lower third (${o.tcName})`;
    case 'autofix': return `Auto clean-up (${[o.afWb && 'WB', o.afLevels && 'levels', o.afSharpen !== 'off' && `sharpen ${o.afSharpen}`, o.afNlmeans !== 'off' && `NLMeans ${o.afNlmeans}`].filter(Boolean).join(', ')})`;
    case 'looks': return `Film look (${[o.lkPreset !== 'none' && o.lkPreset, o.lkGrain !== 'off' && `${o.lkGrain} grain`, o.lkVignette !== 'off' && `${o.lkVignette} vignette`, o.lkBars && '2.39:1 bars'].filter(Boolean).join(', ')})`;
    case 'progressbar': return `Progress bar (${o.pbPos}, ${o.pbHeight} px)`;
    case 'timecode': return `Timecode (${o.tcMode})`;
    case 'blurbox': return `Blur box (${o.blW || '?'}×${o.blH || '?'})`;
    case 'endscreen': return `YouTube end screen (${o.esMode}, ${o.esDur} s)`;
    case 'vfr2cfr': return `VFR → CFR (${o.cfrFps} fps)`;
    case 'drift': return `Fix audio drift (${o.drMode === 'async' ? 'async' : `${o.drErr} ms/${o.drSpan}s`})`;
    case 'ringtone': return `Ringtone (${o.rtKind}, ${o.rtLen} s)`;
    case 'longloop': return `Loop to ${o.llAmt} ${o.llUnit}`;
    default: return t;
  }
}

export const RECIPE_PRESETS: RecipePreset[] = [
  {
    id: 'shorts', label: 'Shorts / Reels (9:16 + −14 LUFS)',
    steps: [
      { job: 'fit', opts: { ...DEFAULTS, fitShape: '9:16', fitBg: 'blur' } },
      { job: 'loudnorm', opts: { ...DEFAULTS, lnTarget: '-14', lnPeak: '-1' } },
      { job: 'platform', opts: { ...DEFAULTS, plTarget: 'reels', plFit: 'pad' } },
    ],
  },
  {
    id: 'podcast-yt', label: 'Talking-head → YouTube (jump cuts + voice + 1080p)',
    steps: [
      { job: 'jumpcut', opts: { ...DEFAULTS, jcLevel: '-40', jcMin: '0.6', jcPad: '0.15' } },
      { job: 'voicepolish', opts: { ...DEFAULTS, vpTarget: '-14' } },
      { job: 'platform', opts: { ...DEFAULTS, plTarget: 'yt1080', plFit: 'pad' } },
    ],
  },
  {
    id: 'tutorial', label: 'Clean screen tutorial (dead time + frame + privacy)',
    steps: [
      { job: 'deadtime', opts: { ...DEFAULTS, dtMode: 'speed', dtSpeed: '8' } },
      { job: 'screenpolish', opts: { ...DEFAULTS, spRes: '720', spFrame: 'rounded', spVoice: true } },
      { job: 'meta', opts: { ...DEFAULTS } },
    ],
  },
  {
    id: 'shareable', label: 'Quick share clip (fade + WhatsApp)',
    steps: [
      { job: 'fade', opts: { ...DEFAULTS, fadeWhich: 'both', fadeLen: '0.5' } },
      { job: 'platform', opts: { ...DEFAULTS, plTarget: 'whatsapp', plMaxMb: '16' } },
    ],
  },
];

// ------------------------------------------------------------------ native PC scripts (.sh & .bat)
export interface NativeCmd {
  label: string;
  args: string[];
  writes?: Array<[string, string]>;
  twoPass?: { measureArgs: string[]; applyArgs: string[] };
  notes: string[];
}

/** Rewrite browser-wasm FFmpeg args to native FFmpeg 6/7 args and list version-difference notes. */
export function adaptNative(b: Built, opts: { job: Job; realName: (n: string) => string; outName: (n: string) => string }): NativeCmd {
  const notes: string[] = [];
  const rewrite = (raw: string[], allowJpeg: boolean) => {
    const out: string[] = [];
    for (let i = 0; i < raw.length; i++) {
      let a = raw[i];
      if (/^in\d+\.\w+$/.test(a)) a = opts.realName(a);
      else if (i === raw.length - 1 && !a.startsWith('-') && a !== '-') a = opts.outName(a);
      else a = a.replace(/\/in\/(in\d+\.\w+)/g, (_, n) => opts.realName(n)).replace(/\/work\//g, '').replace(/:fontsdir=\/fonts/g, '').replace(/fontfile=\/fonts\/[^:]+:/g, '');
      out.push(a);
    }
    // Native FFmpeg writes JPEG directly with -q:v 2 (browser FFmpeg 5.1 writes PNG + MozJPEG to avoid 5.1 mjpeg crash)
    if (allowJpeg && b.jpeg && out.length && /\.png$/i.test(out[out.length - 1])) {
      out[out.length - 1] = out[out.length - 1].replace(/\.png$/i, '.jpg');
      out.splice(out.length - 1, 0, '-q:v', '2');
      notes.push('JPEG step adapted for native FFmpeg (-q:v 2 directly, instead of PNG → MozJPEG used to work around FFmpeg 5.1 wasm).');
    }
    return out;
  };
  const allJoined = [...b.args, ...(b.preview || [])].join(' ');
  if (opts.job === 'silence' && /stop_duration=/.test(allJoined))
    notes.push('FFmpeg 6.1+ changed silenceremove stop_duration: pauses are trimmed DOWN to stop_duration instead of removed completely (use stop_duration=0.25 on FFmpeg 6/7).');
  if (/-compression_level:a 4\b/.test(allJoined))
    notes.push('Native FFmpeg 6/7 does not need -compression_level:a 4 for stereo Opus (workaround for FFmpeg 5.1 wasm libopus; safe to keep or remove).');
  if (b.fonts)
    notes.push('Subtitles / titles use Noto Sans on your system (install fonts-noto-core or swap Fontname in the .ass file if missing).');
  if (opts.job === 'micsync')
    notes.push('Separate-mic auto-sync measures the exact offset with FFT cross-correlation in WebAssembly inside the browser — replace OFFSET_SEC with the measured offset (or use adelay if the external mic started later).');

  const writes = b.writes?.map(([p, text]) => [p.replace(/^\/work\//, ''), text.replace(/\/in\/(in\d+\.\w+)/g, (_, n) => opts.realName(n))] as [string, string]);
  if (b.then) {
    notes.push('Two-pass task: step 1 prints measured values to the terminal; substitute the placeholder (MEASURED / W:H:X:Y / SIDE / F / GAIN) in step 2.');
    return {
      label: JOB_TITLE[opts.job] || opts.job,
      args: rewrite(b.args, false),
      twoPass: { measureArgs: rewrite(b.args, false), applyArgs: rewrite(b.preview ?? [], true) },
      writes,
      notes,
    };
  }
  return { label: JOB_TITLE[opts.job] || opts.job, args: rewrite(b.args, true), writes, notes };
}

/** Bash-safe quoting: reuses `ytcmds.quote` when free of bash expansions (`"`, `$`, `` ` ``, `\`), else single-quotes. */
export function quoteSh(a: string): string {
  if (!/["$`\\]/.test(a)) return quote(a);
  return `'${a.replace(/'/g, `'\\''`)}'`;
}
/** Windows cmd.exe-safe quoting: reuses `ytcmds.quote` (escaping any `"`), then doubles every `%`. */
export function quoteBat(a: string): string {
  const safe = a.includes('"') ? `"${a.replace(/"/g, '""')}"` : quote(a);
  return safe.replace(/%/g, '%%');
}

/** Self-contained bash script (.sh) for Linux / macOS native FFmpeg. */
export function ffShScript(cmds: NativeCmd[], title: string, cleanup: string[] = []): string {
  const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  const allNotes = [...new Set(cmds.flatMap((c) => c.notes))];
  const out = [
    '#!/usr/bin/env bash',
    `# ${title.replace(/[\r\n]/g, ' ')}`,
    '# Made by SuperUtils — FFmpeg (https://ddastoor.github.io/utils/#/ffmpeg).',
    '# Put this script next to your input file(s), then run:  bash "this file.sh"',
    ...allNotes.map((n) => `# Note: ${n.replace(/[\r\n]/g, ' ')}`),
    'set -euo pipefail',
    'cd "$(dirname "$0")"',
    'if ! command -v ffmpeg >/dev/null 2>&1; then',
    '  echo "ffmpeg was not found: install it (Ubuntu: sudo apt install ffmpeg; macOS: brew install ffmpeg)."',
    '  exit 1',
    'fi',
  ];
  cmds.forEach((c, i) => {
    out.push(`printf '%s\\n' ${sq(`[${i + 1}/${cmds.length}] ${c.label}`)}`);
    for (const [name, content] of c.writes || []) {
      const clean = content.endsWith('\n') ? content : `${content}\n`;
      out.push(`cat <<'SUPERUTILS_EOF' > ${quoteSh(name)}`, clean.slice(0, -1), 'SUPERUTILS_EOF');
    }
    if (c.twoPass) {
      out.push('# Pass 1 — measure:', ['ffmpeg', '-hide_banner', '-y', ...c.twoPass.measureArgs.map(quoteSh)].join(' '));
      out.push('# Pass 2 — edit the placeholder with the measured value(s) from Pass 1, then uncomment and run:');
      out.push(`# ${['ffmpeg', '-hide_banner', '-y', ...c.twoPass.applyArgs.map(quoteSh)].join(' ')}`);
    } else {
      out.push(['ffmpeg', '-hide_banner', '-y', ...c.args.map(quoteSh)].join(' '));
    }
  });
  if (cleanup.length) out.push(`rm -f ${cleanup.map(quoteSh).join(' ')}`);
  out.push("echo 'Done.'", '');
  return out.join('\n');
}

/** Windows batch script (.bat, CRLF, UTF-8 chcp 65001, % doubled) for native FFmpeg on Windows. */
export function ffBatScript(cmds: NativeCmd[], title: string, cleanup: string[] = []): string {
  const echo = (s: string) => `echo ${s.replace(/%/g, '%%').replace(/[&|<>^]/g, (ch) => `^${ch}`)}`;
  const allNotes = [...new Set(cmds.flatMap((c) => c.notes))];
  const out = [
    '@echo off',
    'chcp 65001 >nul',
    `rem ${title.replace(/[\r\n%&|<>^]/g, ' ')}`,
    'rem Made by SuperUtils - FFmpeg (https://ddastoor.github.io/utils/#/ffmpeg).',
    'rem Put this file next to your input file(s) (with ffmpeg.exe or ffmpeg on PATH), then double-click it.',
    ...allNotes.map((n) => `rem Note: ${n.replace(/[\r\n%&|<>^]/g, ' ')}`),
    'cd /d "%~dp0"',
    'set "F=ffmpeg"',
    'if exist "%~dp0ffmpeg.exe" set "F=%~dp0ffmpeg.exe"',
    'if exist "%~dp0ffmpeg.exe" goto haveF',
    'where ffmpeg >nul 2>nul',
    'if errorlevel 1 goto noF',
    ':haveF',
  ];
  cmds.forEach((c, i) => {
    out.push(echo(`[${i + 1}/${cmds.length}] ${c.label}`));
    for (const [name, content] of c.writes || []) {
      out.push(`rem Writing helper file ${name}`);
      out.push(`> ${quoteBat(name)} (`);
      for (const ln of content.replace(/\r\n?/g, '\n').split('\n')) {
        out.push(ln ? `  echo ${ln.replace(/%/g, '%%').replace(/[&|<>^()]/g, (ch) => `^${ch}`)}` : '  echo.');
      }
      out.push(')');
    }
    if (c.twoPass) {
      out.push('rem Pass 1 - measure:', ['"%F%"', '-hide_banner', '-y', ...c.twoPass.measureArgs.map(quoteBat)].join(' '));
      out.push('if errorlevel 1 goto failed');
      out.push('rem Pass 2 - substitute the measured value(s) from Pass 1, remove "rem " and run:');
      out.push(`rem ${['"%F%"', '-hide_banner', '-y', ...c.twoPass.applyArgs.map(quoteBat)].join(' ')}`);
    } else {
      out.push(['"%F%"', '-hide_banner', '-y', ...c.args.map(quoteBat)].join(' '));
      out.push('if errorlevel 1 goto failed');
    }
  });
  for (const tmp of cleanup) out.push(`if exist ${quoteBat(tmp)} del /q ${quoteBat(tmp)}`);
  out.push('echo.', 'echo Done.', 'pause', 'exit /b 0',
    ':noF', 'echo ffmpeg was not found. Put ffmpeg.exe next to this file, or install it: winget install Gyan.FFmpeg', 'pause', 'exit /b 1',
    ':failed', 'echo.', 'echo A step failed - see the message above.', 'pause', 'exit /b 1', '');
  return out.join('\r\n');
}

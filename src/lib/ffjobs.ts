// FFmpeg tab: the jobs as FFmpeg arguments. Pure functions (no DOM), so the unit suite checks every job's command and
// every refusal; the tab (src/tools/ffmpeg.ts) runs them on ffmpeg.wasm and the e2e suite checks the files they make.
// Inputs are named in1.<ext>, in2.<ext> … (the tab mounts them at /in/ and maps those names); a filter that names a
// file itself writes the /in/ path. Text files a job needs (a concat list, a subtitle script) are in `writes`.

export type Job =
  | 'convert' | 'remux' | 'platform' | 'intermediate' | 'ringtone' | 'audiobook' | 'photolapse' | 'webbundle' | 'audio' | 'mute' | 'thumb' | 'frames' | 'sheet' | 'scenes' | 'gif' | 'sticker' | 'audio2mp4'
  | 'trim' | 'cutout' | 'jumpcut' | 'freezeframe' | 'join' | 'transitions' | 'split' | 'scenesplit' | 'teaser' | 'loop' | 'longloop' | 'reverse'
  | 'compress' | 'resize' | 'crop' | 'bars' | 'fit' | 'rotate' | 'fps' | 'v360'
  | 'colours' | 'autofix' | 'looks' | 'lut' | 'hdr' | 'stabilise' | 'denoise' | 'deinterlace' | 'delogo' | 'blurbox' | 'fade' | 'text' | 'titlecard' | 'progressbar' | 'countdown' | 'timecode' | 'endscreen' | 'logo' | 'pip' | 'bubble' | 'screenpolish'
  | 'chroma' | 'stack' | 'trails' | 'punchin' | 'canvas' | 'visualiser' | 'soundpic'
  | 'speed' | 'speedramp' | 'slowmo' | 'timelapse' | 'deadtime' | 'vfr2cfr'
  | 'volume' | 'loudnorm' | 'voicepolish' | 'repair' | 'obstracks' | 'gapsplit' | 'karaoke' | 'micsync' | 'drift' | 'evenout' | 'silence' | 'sync' | 'side' | 'hum' | 'bleep' | 'sfx' | 'merge' | 'duck' | 'sound'
  | 'subBurn' | 'tiktokcaps' | 'subAdd' | 'subExtract'
  | 'analyse' | 'meta' | 'editmeta' | 'chapters'
  | 'raw' | 'explain';

export const JOB_GROUPS: Array<[string, Array<[Job, string]>]> = [
  ['Convert and extract', [['convert', 'Convert format'], ['remux', 'MKV → MP4 at once (no re-encoding)'], ['platform', 'Platform preset (YouTube, Reels/TikTok, WhatsApp, X …)'], ['intermediate', 'Editing intermediate (ProRes / DNxHR .mov)'], ['ringtone', 'Ringtone (iPhone .m4r ≤ 40 s or Android MP3/OGG)'], ['audiobook', 'Audiobook M4B (audio files → .m4b chapters + cover)'], ['photolapse', 'Photos → timelapse (image sequence, deflicker, 16:9)'], ['webbundle', 'Web video bundle (MP4 + WebM + poster + HTML)'], ['audio', 'Extract audio'], ['mute', 'Remove audio'], ['thumb', 'Picture at a moment (thumbnail)'], ['frames', 'Extract frames'], ['sheet', 'Contact sheet (grid of frames)'], ['scenes', 'Scene finder (a picture per scene)'], ['gif', 'Video → GIF'], ['sticker', 'Animated WhatsApp sticker'], ['audio2mp4', 'Audio → MP4 video']]],
  ['Cut and join', [['trim', 'Trim / cut'], ['cutout', 'Cut a part out'], ['jumpcut', 'Jump cuts (cut silent pauses from video)'], ['freezeframe', 'Freeze frame (pause on a moment)'], ['join', 'Join clips'], ['transitions', 'Join clips with transitions'], ['split', 'Split into equal parts'], ['scenesplit', 'Split at every scene cut (clips)'], ['teaser', 'Teaser / highlight reel (N short clips)'], ['loop', 'Loop / boomerang'], ['longloop', 'Loop to N minutes / hours (ambient / rain)'], ['reverse', 'Reverse']]],
  ['Size and shape', [['compress', 'Compress video'], ['resize', 'Resize'], ['crop', 'Crop'], ['bars', 'Remove black bars'], ['fit', 'Fit to a shape (blurred background or bars)'], ['rotate', 'Rotate / flip'], ['fps', 'Frame rate'], ['v360', '360° or wide-lens video → a normal view']]],
  ['Picture', [['colours', 'Colours (brightness, contrast, black and white)'], ['autofix', 'Auto picture clean-up (white balance, levels, sharpen, NLMeans)'], ['looks', 'Film looks & colour presets (vintage, B&W film, colour pop, VHS, bars)'], ['lut', 'Apply a colour LUT (.cube, .3dl, .csp)'], ['hdr', 'HDR (iPhone, Android) → normal colours'], ['stabilise', 'Stabilise a shaky video'], ['denoise', 'Clean up a grainy video'], ['deinterlace', 'Deinterlace (old camcorder / TV)'], ['delogo', 'Remove a logo or date stamp'], ['blurbox', 'Blur a box for a time range (privacy / censor)'], ['fade', 'Fade in / fade out'], ['text', 'Text on the video'], ['titlecard', 'Lower third / animated title card'], ['progressbar', 'Shorts / Reel progress bar'], ['countdown', 'Countdown / Starting soon / BRB screen'], ['timecode', 'Burned-in timecode or dashcam date/clock'], ['endscreen', 'YouTube end screen (shrunk corner or appended card)'], ['logo', 'Logo on the video'], ['pip', 'Picture-in-picture'], ['bubble', 'Round webcam bubble (circle in a corner)'], ['screenpolish', 'Polished screen recording (1080p, frame, clean voice)']]],
  ['Effects', [['chroma', 'Green screen'], ['stack', 'Split screen, grid, before / after'], ['trails', 'Light trails / motion blur'], ['punchin', 'Punch-in zoom (zoom in on a moment)'], ['canvas', 'Seamless loop / Spotify Canvas (9:16)'], ['visualiser', 'Music visualiser video'], ['soundpic', 'The sound as a picture (waveform, spectrogram)']]],
  ['Speed', [['speed', 'Speed up / slow down'], ['speedramp', 'Speed ramp (fast/slow middle section)'], ['slowmo', 'Smooth slow motion'], ['timelapse', 'Timelapse (8× – 60×)'], ['deadtime', 'Dead-time speed-up (speed up or cut frozen parts)'], ['vfr2cfr', 'Fix variable frame rate (VFR → CFR for editors)']]],
  ['Sound', [['volume', 'Volume'], ['loudnorm', 'Normalise loudness'], ['voicepolish', 'Voice polish (clean speech, video copied)'], ['repair', 'Audio repair (de-clip, de-click, denoise, dialogue boost)'], ['obstracks', 'OBS multi-track audio (extract or mix tracks)'], ['gapsplit', 'Split at silent gaps (songs / talks)'], ['karaoke', 'Karaoke (remove centred vocals — phase cancel)'], ['micsync', 'Auto-sync separate microphone (FFT match)'], ['drift', 'Fix slow audio drift (sync points or async)'], ['evenout', 'Even out a lecture or meeting'], ['silence', 'Remove silence'], ['sync', 'Sound out of step with the picture'], ['side', 'Voice on one side only (left / right)'], ['hum', 'Remove mains hum (50 / 60 Hz)'], ['bleep', 'Bleep a word'], ['sfx', 'Sound effects (8D, slowed + reverb, bass, phone …)'], ['merge', 'Add audio / background music'], ['duck', 'Auto-ducking (music lowers under voice)'], ['sound', 'Sound settings (mono, stereo, sample rate)']]],
  ['Subtitles', [['subBurn', 'Burn in subtitles'], ['tiktokcaps', 'TikTok / Shorts word-by-word captions (.srt → animated)'], ['subAdd', 'Add subtitles as a track'], ['subExtract', 'Extract subtitles']]],
  ['Information and privacy', [['analyse', 'Analyse a file (loudness, black, silence, frozen)'], ['meta', 'Remove location and metadata'], ['editmeta', 'Edit metadata & embed cover art'], ['chapters', 'Add chapters (timestamps → MP4 / M4A / MKV)']]],
  ['Expert', [['raw', 'Your own arguments'], ['explain', 'Explain an FFmpeg command (plain English)']]],
];
export const JOBS: Array<[Job, string]> = JOB_GROUPS.flatMap(([, j]) => j);

/** One stream of a file as `ffmpeg -i` lists it (kind, codec, its tag — "hvc1", "tmcd" —, a cover picture, language,
 *  the channels of a sound, its title). */
export interface Stream { kind: 'video' | 'audio' | 'subtitle' | 'data' | 'attachment'; codec: string; tag: string; pic: boolean; lang: string; ch: number; layout: string; title: string }
/** What FFmpeg says about a file (`ffmpeg -i`): the first picture's and the first sound's details, every stream, the
 *  metadata as [where — '' for the file, "stream 2", "chapter 1" —, key, value], the chapters; the picture's colours
 *  (pix: its pixel format; trc / prim / matrix: transfer, primaries, matrix — HDR is trc arib-std-b67 (HLG) or smpte2084
 *  (PQ)), the Dolby Vision profile (0: none) and the display rotation. */
export interface Probe {
  dur: number; w: number; h: number; fps: number; video: boolean; vcodec: string; audio: boolean; acodec: string; rate: number; channels: number; layout: string; subs: number; scodec: string;
  pix: string; trc: string; prim: string; matrix: string; dovi: number; rot: number; streams: Stream[]; meta: Array<[string, string, string]>; chapters: number;
}
export const EMPTY_PROBE: Probe = { dur: 0, w: 0, h: 0, fps: 0, video: false, vcodec: '', audio: false, acodec: '', rate: 0, channels: 0, layout: '', subs: 0, scodec: '', pix: '', trc: '', prim: '', matrix: '', dovi: 0, rot: 0, streams: [], meta: [], chapters: 0 };
/** The channels of FFmpeg's layout names (`ffmpeg -layouts`). */
const LAYOUT_CH: Record<string, number> = {
  mono: 1, stereo: 2, '2.1': 3, '3.0': 3, '3.0(back)': 3, '4.0': 4, quad: 4, 'quad(side)': 4, '3.1': 4, '5.0': 5, '5.0(side)': 5, '4.1': 5,
  '5.1': 6, '5.1(side)': 6, '6.0': 6, '6.0(front)': 6, hexagonal: 6, '6.1': 7, '6.1(back)': 7, '6.1(front)': 7, '7.0': 7, '7.0(front)': 7,
  '7.1': 8, '7.1(wide)': 8, '7.1(wide-side)': 8, octagonal: 8, downmix: 2,
};
/** "a (b, c), d(e, f), g" → ["a (b, c)", "d(e, f)", "g"]: commas inside brackets do not split. */
function splitTop(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
/** The names of colour spaces that FFmpeg prints alone when matrix, primaries and transfer share it ("yuv420p(tv, bt709)"). */
const ONE_COLOUR = /^(bt709|smpte170m|smpte240m|bt470bg|bt2020nc|bt2020c|fcc|ycgco|gbr|unknown)$/;
export function parseProbe(log: string): Probe {
  const p: Probe = { ...EMPTY_PROBE, streams: [], meta: [] };
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  if (d) p.dur = +d[1] * 3600 + +d[2] * 60 + +d[3];
  let where = '', metaIndent = -1, last = -1;
  for (const line of log.split('\n')) {
    const ind = line.length - line.trimStart().length;
    // the entries of a "Metadata:" block are indented under it; "                  : more" continues the value before
    if (metaIndent >= 0) {
      if (ind > metaIndent && line.trim()) {
        const cont = /^\s+: (.*)$/.exec(line);
        if (cont && last >= 0) { p.meta[last][2] += `\n${cont[1].trim()}`; continue; }
        const kv = /^\s+(\S.*?)\s*: (.*)$/.exec(line);
        if (kv) { p.meta.push([where, kv[1], kv[2].trim()]); last = p.meta.length - 1; continue; }
      }
      metaIndent = -1; last = -1;
    }
    if (/^\s*Metadata:\s*$/.test(line)) { metaIndent = ind; continue; }
    if (/^Input #/.test(line)) { where = ''; continue; }
    const chap = /^\s*Chapter #\d+:(\d+)/.exec(line);
    if (chap) { p.chapters++; where = `chapter ${+chap[1] + 1}`; continue; }
    const rot = /displaymatrix: rotation of (-?[\d.]+) degrees/.exec(line);
    if (rot) { if (where === `stream ${p.streams.findIndex((x) => x.kind === 'video' && !x.pic)}`) p.rot = +rot[1]; continue; }
    const dv = /DOVI configuration record:.*?profile: (\d+)/.exec(line);
    if (dv) { p.dovi = +dv[1]; continue; }
    const s = /Stream #\d+:(\d+)(\S*?): (Video|Audio|Subtitle|Data|Attachment): (\w+)(.*)$/.exec(line);
    if (!s) continue;
    const kind = s[3].toLowerCase() as Stream['kind'], rest = s[5], st: Stream = { kind, codec: s[4], tag: /\((\w{4}) \/ 0x/.exec(rest)?.[1] ?? '', pic: /attached pic/.test(line), lang: /\(([a-z]{2,3})\)$/.exec(s[2])?.[1] ?? '', ch: 0, layout: '', title: '' };
    where = `stream ${p.streams.length}`;
    p.streams.push(st);
    if (kind === 'video' && !st.pic && !p.video) {
      p.video = true; p.vcodec = s[4];
      const wh = /, (\d{2,5})x(\d{2,5})[ ,]/.exec(line); if (wh) { p.w = +wh[1]; p.h = +wh[2]; }
      const f = /, ([\d.]+) (fps|tbr)/.exec(line); if (f) p.fps = +f[1];
      // "hevc (Main 10) (hvc1 / 0x…), yuv420p10le(tv, bt2020nc/bt2020/arib-std-b67, progressive), 640x360 …"
      const pf = /^(\w+)(?:\((.*)\))?$/.exec(splitTop(rest.replace(/^[^,]*?(?=,|$)/, '')).find((x) => /^\w+(\(|$)/.test(x) && !/^\d/.test(x)) ?? '');
      if (pf) {
        p.pix = pf[1];
        for (const item of (pf[2] ?? '').split(',').map((x) => x.trim())) {
          if (item.includes('/')) { [p.matrix, p.prim, p.trc] = item.split('/'); break; }
          if (ONE_COLOUR.test(item)) { p.matrix = p.prim = p.trc = item; break; }
        }
      }
    } else if (kind === 'audio') {
      st.layout = /, \d+ Hz, ([^,]+)/.exec(line)?.[1].trim() ?? '';
      st.ch = LAYOUT_CH[st.layout] ?? (/^(\d+) channels/.test(st.layout) ? +/^(\d+)/.exec(st.layout)![1] : 0);
      if (!p.audio) {
        p.audio = true; p.acodec = s[4];
        const r = /, (\d+) Hz/.exec(line); if (r) p.rate = +r[1];
        // "…, 48000 Hz, 5.1(side), fltp, …": the layout as FFmpeg names it ("6 channels" when it knows none)
        p.layout = st.layout; p.channels = st.ch;
      }
    } else if (kind === 'subtitle') { if (!p.subs) p.scodec = s[4]; p.subs++; }
  }
  // a stream's title (an OBS track named "Mic") from its metadata
  for (const [w, k, v] of p.meta) { const m = /^stream (\d+)$/.exec(w); if (m && /^title$/i.test(k)) p.streams[+m[1]].title = v; }
  return p;
}

export interface JobCtx {
  in1: string; in2?: string; ins?: string[];  // file names inside FFmpeg (ins: the clips of a join, in order)
  p: Probe; p2?: Probe; ps?: Probe[];           // what FFmpeg said about them
  ext: string; ext2?: string;                    // extensions of the two files (lower case)
  text2?: string;                                // text of a small second file (.cube LUT, .srt captions, etc.)
  clipNames?: string[];                          // original display names of multi-clip inputs (audiobook chapters)
  seqExt?: string;                               // mounted image sequence extension for photolapse (png/jpg)
}
/** jpeg: the PNG outputs are to be made JPEG by MozJPEG (this core's own JPEG encoder overflows a buffer at high
 *  quality — `-q:v 3` and below on a 640 × 360 frame crash the page — so FFmpeg writes PNG here). */
export interface Built {
  args: string[]; outputs: string[]; pattern?: RegExp; writes?: Array<[string, string]>; fonts?: boolean; zip?: string; jpeg?: boolean;
  /** `args` only measure (its output is FFmpeg's null muxer): the job is what then(log) gives — or a refusal, a sentence */
  then?: (log: string) => Built;
  /** the command `then` will give, for the command box — what the first command finds in capitals (W:H:X:Y) */
  preview?: string[];
  /** the outputs' names from the log: the scene finder names each picture by its time */
  names?: (made: string[], log: string) => string[];
  /** a report made from the log, shown in the page and saved as .txt (Analyse a file); the job has no output file */
  report?: (log: string) => string;
  /** after a run, by the size of what it made: the next try (the sticker: lower quality, fewer pictures a second), or a
   *  sentence to show with the result (no try left), or null — done */
  next?: (bytes: number) => Built | string | null;
  /** said under the result ("the mains hum at 50.05 Hz", "the loudness matched: −2.1 dB") */
  note?: string;
}
/** The output names a job lists end in .png when `jpeg` is set; these are the names the user gets. */
export const asJpegName = (n: string) => n.replace(/\.png$/, '.jpg');

/** "90", "1:30", "00:01:30.5", "1.5" → seconds; NaN when it is not a time. */
export function secs(t: string): number {
  const parts = String(t).trim().split(':');
  if (!parts.length || parts.length > 3 || parts.some((x) => !/^\d+(\.\d+)?$/.test(x.trim()))) return NaN;
  return parts.reduce((a, x) => a * 60 + +x, 0);
}
const fmtS = (s: number) => String(+s.toFixed(3));
const X264 = (crf = 20) => ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p'];
// ---------------------------------------------------------------- sound kept at its level (to-do #23)
/** The layouts the AAC and Opus encoders take as they are, by number of channels. FFmpeg's AAC encoder writes any other
 *  layout with a PCE, which ffprobe and players read as "unknown" (the "5.1(side)" of an AC-3 or a DTS); libopus refuses
 *  it ("Invalid channel layout 5.1(side) for specified mapping family -1"). Asked for the standard one, FFmpeg moves the
 *  side channels to the back as they are (gain 1). */
const AAC_LAYOUT: Record<number, string> = { 3: '3.0', 4: '4.0', 5: '5.0', 6: '5.1', 8: '7.1' };
const OPUS_LAYOUT: Record<number, string> = { 3: '3.0', 4: 'quad', 5: '5.0', 6: '5.1', 7: '6.1', 8: '7.1' };
const layoutFix = (std: Record<number, string>, ch: number, layout: string) => (std[ch] && layout && layout !== std[ch] ? ['-ch_layout', std[ch]] : []);
/** A bitrate given for two channels, as much a channel for more: 5.1 at the stereo rate lost detail (Opus 2 dB of its
 *  loudness — the upper bands went). One channel keeps the rate given. */
const kbpsFor = (kbps: number, ch: number) => `${ch > 2 ? Math.round((kbps * ch) / 2) : kbps}k`;
/** AAC at `kbps` (for two channels) for a sound of `ch` channels in `layout`. */
export const aacArgs = (kbps: number, ch = 2, layout = '') => ['-c:a', 'aac', '-b:a', kbpsFor(kbps, ch), ...layoutFix(AAC_LAYOUT, ch, layout)];
/** Opus, likewise. **The Opus encoder of this build (libopus 1.3.1 in ffmpeg.wasm 0.12) crashes on two channels and
 *  more** — "memory access out of bounds" at the first frame, with 20 ms frames (and 40, 60) and complexity 5 and above,
 *  which turn on its pitch pre-filter and its late transient check — so they are made at complexity 4, which a
 *  noise-to-mask measure put level with the default at these bitrates (docs/BUGHUNT.md); one channel keeps the default. */
export const OPUS_SAFE = ['-compression_level:a', '4'];
export const opusArgs = (kbps: number, ch = 2, layout = '') => ['-c:a', 'libopus', '-b:a', kbpsFor(kbps, ch), ...(ch === 1 ? [] : OPUS_SAFE), ...layoutFix(OPUS_LAYOUT, ch, layout)];
/** The start of a filter chain that takes a sound of `from` channels to `layout`: a mono sound goes on both sides at full
 *  level, as players play it — FFmpeg's own upmix puts it 3 dB lower on each side, and a mono phone video came out
 *  quieter; anything else is left to FFmpeg (a downmix of more channels as players make it). */
const upmix = (from: number, layout: string) => (from === 1 && layout === 'stereo' ? 'pan=stereo|c0=c0|c1=c0,' : '');
/** Two sides made one: their average, as Audacity's "Mix Stereo Down to Mono" — the same sound on both sides keeps its
 *  level (FFmpeg's -ac 1 adds them at 0.71 each: 3 dB louder, and clipping at full scale). More channels are mixed to
 *  two first, as players do. */
const toMono = (from: number) => `${from > 2 ? 'aformat=channel_layouts=stereo,' : ''}pan=mono|c0=0.5*c0+0.5*c1`;
/** Sound into an MP4: copied when MP4 can hold it, else AAC. */
const ACOPY = (p: Probe) => (!p.audio ? [] : /^(aac|mp3|ac3|eac3|alac|opus)$/.test(p.acodec) ? ['-c:a', 'copy'] : aacArgs(160, p.channels, p.layout));
/** The sound file a job on sound makes: the input's own kind where that is a plain sound format, else M4A (AAC);
 *  `ch` / `layout`: the sound it holds. */
function audioOut(ext: string, ch = 2, layout = ''): [string, string[]] {
  if (ext === 'mp3') return ['mp3', ['-c:a', 'libmp3lame', '-q:a', '2']];
  if (ext === 'wav') return ['wav', ['-c:a', 'pcm_s16le']];
  if (ext === 'flac') return ['flac', ['-c:a', 'flac']];
  if (ext === 'ogg' || ext === 'opus') return ['ogg', opusArgs(128, ch, layout)];
  return ['m4a', aacArgs(192, ch, layout)];
}
/** A video whose picture is copied and whose sound is re-encoded: the input's container where that is a common one. */
const videoOutExt = (ext: string) => (/^(mp4|mov|m4v|mkv|webm)$/.test(ext) ? ext : 'mkv');
const reAudioFor = (ext: string, ch = 2, layout = '') => (ext === 'webm' ? opusArgs(128, ch, layout) : aacArgs(192, ch, layout));
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const CORNER: Record<string, (m: number) => string> = {
  tl: (m) => `${m}:${m}`, tr: (m) => `W-w-${m}:${m}`, bl: (m) => `${m}:H-h-${m}`, br: (m) => `W-w-${m}:H-h-${m}`, c: () => '(W-w)/2:(H-h)/2',
};
const AUDIO_EXT: Record<string, string> = { aac: 'm4a', mp3: 'mp3', opus: 'ogg', vorbis: 'ogg', flac: 'flac', pcm_s16le: 'wav', alac: 'm4a' };
/** The file a sound is kept in as it is (no re-encoding): AAC in .m4a, Opus and Vorbis in .ogg …, else Matroska audio. */
export const keptAudioExt = (p: Probe) => AUDIO_EXT[p.acodec] || 'mka';
/** MP3 by LAME at `q`: "v2" — LAME's VBR -V 2, its recommended setting (≈ 190 kb/s) — or a constant 128 / 192 / 320 kb/s. */
export const mp3Args = (q = 'v2') => ['-c:a', 'libmp3lame', ...(/^(128|192|320)$/.test(q) ? ['-b:a', `${q}k`] : ['-q:a', '2'])];
/** "Download as MP3" on an extracted sound (to-do #22): that file made MP3, at the quality chosen for MP3. */
export const mp3Of = (input: string, q = 'v2'): Built => ({ args: ['-i', input, '-vn', ...mp3Args(q), 'mp3.mp3'], outputs: ['mp3.mp3'] });
const SUB_EXT = /^(srt|vtt|ass|ssa)$/;
const BITMAP_SUBS = /^(dvd_subtitle|hdmv_pgs_subtitle|dvb_subtitle|xsub)$/;
/** Reversing keeps every decoded frame in memory; the limit leaves room in the browser's 2 GB. */
export const REVERSE_BYTES = 700e6;
export function maxReverseSeconds(p: Probe) { return p.w && p.h ? Math.floor(REVERSE_BYTES / (p.w * p.h * 1.5 * (p.fps || 30))) : Infinity; }

/** An ASS script that shows `text` for the whole video (libass shapes every script: Hindi, Arabic, emoji fonts …). */
export function assFor(text: string, o: { pos: string; size: string; colour: string; box: boolean }, w: number, h: number) {
  const W = w || 1280, H = h || 720;
  const fs = Math.round(H * ({ small: 0.045, medium: 0.065, large: 0.09 }[o.size] ?? 0.065));
  const align = { top: 8, middle: 5, bottom: 2 }[o.pos] ?? 2;
  const col = { white: '&H00FFFFFF', yellow: '&H0000FFFF', black: '&H00000000' }[o.colour] ?? '&H00FFFFFF';
  const outline = o.box ? '&H80000000' : o.colour === 'black' ? '&H00FFFFFF' : '&H00000000';
  // ASS reads {…} as style codes and \N, \n, \h as breaks: those characters are shown as their full-width forms
  const t = text.replace(/\r\n?/g, '\n').trim().replace(/\\/g, '＼').replace(/\{/g, '｛').replace(/\}/g, '｝').replace(/\n/g, '\\N');
  return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: T,Noto Sans,${fs},${col},${col},${outline},&H80000000,-1,0,0,0,100,100,0,0,${o.box ? 3 : 1},${o.box ? Math.round(fs * 0.25) : Math.max(2, Math.round(fs * 0.07))},0,${align},${Math.round(W * 0.04)},${Math.round(W * 0.04)},${Math.round(H * 0.05)},1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,0:00:00.00,9:59:59.99,T,,0,0,0,,${t}`, ''].join('\n');
}

export const DEFAULTS: Record<string, any> = {
  fmt: 'mp4', aud: 'copy', start: '0', end: '', exact: false, crf: 28, speedPreset: 'veryfast', height: '720', fps: '30', rot: 'cw', crop: '16:9',
  gifW: '480', gifFps: '12', speed: '2', frameFps: '1', frameFmt: 'png', a2m: 'still', raw: '-i in1.mp4 -vf hflip -c:a copy out.mp4',
  thumbAt: '1', thumbFmt: 'jpg', sheetGrid: '4x4', cutFrom: '1', cutTo: '2', joinFast: false, splitBy: 'time', splitSec: '60', splitParts: '2',
  loopKind: '2', fitShape: '9:16', fitBg: 'blur', bright: 0, contrast: 100, sat: 100, bw: false, denoise: 'medium', fadeLen: '1', fadeWhich: 'both',
  text: 'Hello!', textPos: 'bottom', textSize: 'medium', textColour: 'white', textBox: false, logoSize: '15', logoPos: 'br', logoOpacity: '100',
  pipSize: '33', pipPos: 'br', tlx: '8', vol: '1.5', silWhere: 'ends', silMin: '1', silLevel: '-50', mergeMode: 'replace', musicVol: '30',
  channels: 'keep', rate: 'keep', subLang: 'eng', subFmt: 'srt', mp3q: 'v2',
  // to-do #32
  scSens: 'medium', stStart: '0', stLen: '3', stFill: 'crop', xfType: 'fade', xfLen: '1', v360In: 'equirect', v360Out: 'flat', yaw: '0', pitch: '0', fov: '90',
  lens: 'medium', lgX: '', lgY: '', lgW: '', lgH: '', lgAt: '1', keyColour: 'green', keyCustom: '#00ff00', keySim: 15, keyBlend: 8, stackLayout: 'side', stackSound: '1',
  trailKind: 'trails', trailLen: 'medium', visStyle: 'bars', picKind: 'wave', smX: '2', smSound: 'slow', evenHow: 'moment', syncDir: 'earlier', syncAmt: '200',
  syncUnit: 'ms', sideWhich: 'auto', humHz: '50', bleepAt: '', bleepKind: 'beep', sfx: '8d', anWhat: 'all',
  // creator set A (task #25)
  jcLevel: '-40', jcMin: '0.6', jcPad: '0.15',
  dtMin: '2', dtNoise: '-60', dtMode: 'speed', dtSpeed: '8', dtSound: 'speed',
  bbSize: '24', bbPos: 'bl', bbOffset: '4', bbDelay: '0', bbRing: 'white', bbSound: 'main',
  spFrame: 'rounded', spBg: 'indigo', spPad: '6', spRes: '1080', spTune: 'stillimage', spVoice: true,
  // creator set B (task #26)
  lnTarget: '-16', lnPeak: '-1.5',
  dkMusic: '45', dkDepth: 'medium', dkRelease: '400',
  vpDenoise: 'medium', vpDeess: true, vpComp: 'medium', vpTarget: '-16',
  // creator set C (task #27)
  lutStrength: 100,
  tcKind: 'lower', tcName: 'Alex Rivera', tcRole: 'Product Designer', tcPos: 'bl', tcAccent: 'indigo', tcAt: '0.5', tcDur: '4', tcCardDur: '3', tcBg: 'indigo',
  plTarget: 'yt1080', plFit: 'pad', plMaxMb: '16',
  edCodec: 'prores_lt', edAudio: 's16le',
  // creator set E (task #29)
  splitExact: false,
  piAt: '0.5', piDur: '1.5', piZoom: '1.5', piStyle: 'smooth', piFocus: 'c',
  ffAt: '1', ffHold: '2',
  srFrom: '1', srTo: '2', srSpeed: '2', srOutside: '1',
  cvStart: '0', cvDur: '4', cvFade: '0.75', cvShape: '9:16', cvFit: 'crop',
  tsCount: '3', tsClipLen: '1.5', tsMode: 'scenes',
  ssSens: 'medium', ssMin: '0.5',
  // creator set F (task #30)
  rpDeclip: true, rpDeclick: true, rpDenoise: 'light', rpDialogue: false,
  obsMode: 'extract', obsFmt: 'm4a', obsTracks: '',
  gsLevel: '-40', gsGap: '1.5', gsMinTrack: '3',
  krBass: true, krCutoff: '120',
  msMode: 'replace', msMax: '15',
  // creator set G (task #31)
  afWb: true, afLevels: false, afSharpen: 'light', afNlmeans: 'off',
  lkPreset: 'vintage', lkGrain: 'light', lkVignette: 'off', lkBars: false, lkPopColour: '#e53935', lkPopSim: 18, lkAt: '1',
  // creator set H (task #32)
  pbPos: 'bottom', pbHeight: '10', pbColour: '#ef4444', pbTrack: true,
  cdPreset: 'starting', cdText: 'Starting soon', cdSub: 'Stream begins shortly', cdSec: '10', cdBg: 'indigo', cdRes: '1280x720',
  tcMode: 'hms', tcDate: '', tcPos2: 'bl', tcSize: 'medium',
  ttPos: 'middle', ttSize: 'large', ttHighlight: 'yellow', ttWords: '4',
  blX: '', blY: '', blW: '', blH: '', blAt: '1', blFrom: '0', blTo: '', blStrength: '14',
  esMode: 'corner', esDur: '10', esPos: 'tl', esBg: 'blur', esText: 'Thanks for watching!',
  // creator set I (task #33)
  cfrFps: '30', cfrCrf: '18',
  drMode: 'points', drSpan: '600', drErr: '250', drDir: 'late',
  emTitle: '', emArtist: '', emAlbum: '', emYear: '', emComment: '',
  chList: '0:00 Intro\n0:01 Main part\n0:02 Outro',
  rtKind: 'iphone', rtStart: '0', rtLen: '30', rtFade: true,
  abTitle: '', abAuthor: '', abBitrate: '64',
  ptFps: '24', ptDeflicker: true, ptShape: '16:9',
  wbHeight: '720', wbPosterAt: '1',
  llUnit: 'min', llAmt: '10',
  exCmd: 'ffmpeg -i input.mp4 -vf "scale=1280:-2,eq=contrast=1.1" -c:v libx264 -crf 20 -c:a aac -b:a 192k -movflags +faststart out.mp4',
};

/** Compute the atempo correction ratio for gradual audio drift measured over `spanSec` seconds. */
export function driftRatio(spanSec: number, errMs: number, dir: 'late' | 'early'): number {
  if (!(spanSec > 0)) throw new Error('The span between sync points must be greater than 0 seconds.');
  if (!(errMs > 0)) throw new Error('Enter the measured drift in milliseconds (greater than 0).');
  const ratio = dir === 'late' ? (spanSec + errMs / 1000) / spanSec : (spanSec - errMs / 1000) / spanSec;
  if (!(ratio >= 0.8 && ratio <= 1.25)) throw new Error(`A ${errMs} ms drift over ${fmtS(spanSec)} s implies a ${ratio.toFixed(3)}× speed change — check the span and drift units.`);
  return +ratio.toFixed(6);
}

export interface ChapterItem { start: number; end: number; title: string }
/** Parse human chapter lines (`0:00 Intro`, `1:30 - Main topic`) into sorted non-overlapping chapters. */
export function parseChapterLines(text: string, dur: number): ChapterItem[] {
  const rows: Array<{ start: number; title: string }> = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(\d+(?::\d{1,2}){0,2}(?:\.\d+)?)\s*(?:[-–—:|]\s*|\s+)(.+)$/.exec(line);
    if (!m) throw new Error(`Could not read chapter line “${line}” — write a timestamp followed by a title, e.g. “1:30 Setup”.`);
    const t = secs(m[1]);
    if (!Number.isFinite(t) || t < 0) throw new Error(`Invalid timestamp “${m[1]}” in chapter line “${line}”.`);
    if (dur > 0 && t >= dur) throw new Error(`Chapter “${m[2].trim()}” starts at ${m[1]}, past the file’s end (${fmtS(dur)} s).`);
    rows.push({ start: t, title: m[2].trim() });
  }
  if (!rows.length) throw new Error('Enter at least one chapter line, e.g. “0:00 Intro”.');
  rows.sort((a, b) => a.start - b.start);
  return rows.map((r, i) => ({
    start: r.start,
    end: i + 1 < rows.length ? Math.max(r.start + 0.01, rows[i + 1].start) : Math.max(r.start + 0.01, dur || r.start + 1),
    title: r.title,
  }));
}

const ffmetaEsc = (s: string) => s.replace(/([=;#\\])/g, '\\$1').replace(/\r?\n/g, '\\\n');
/** Build an FFmpeg `;FFMETADATA1` text file holding optional global tags and `[CHAPTER]` blocks (1/1000 s timebase). */
export function buildFfmetadata(chapters: ChapterItem[], tags: Record<string, string> = {}): string {
  const out = [';FFMETADATA1'];
  for (const [k, v] of Object.entries(tags)) if (v.trim()) out.push(`${k}=${ffmetaEsc(v.trim())}`);
  for (const ch of chapters) {
    out.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${Math.round(ch.start * 1000)}`, `END=${Math.round(ch.end * 1000)}`, `title=${ffmetaEsc(ch.title)}`);
  }
  out.push('');
  return out.join('\n');
}

/** Build chapter markers for an M4B audiobook from ordered input filenames and probed durations. */
export function audiobookChapters(names: string[], durs: number[]): ChapterItem[] {
  let t = 0;
  return names.map((nm, i) => {
    const start = t, len = Math.max(0.1, durs[i] || 1);
    t += len;
    const title = nm.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim() || `Chapter ${i + 1}`;
    return { start, end: t, title };
  });
}

/** Extract Unix epoch seconds from a video's `creation_time` / QuickTime `creationdate` metadata, or null. */
export function creationEpochOf(p: Probe): number | null {
  for (const [, k, v] of p.meta) {
    if (/^(creation_time|com\.apple\.quicktime\.creationdate)$/i.test(k)) {
      const ms = Date.parse(v.trim());
      if (Number.isFinite(ms)) return Math.floor(ms / 1000);
    }
  }
  return null;
}

export interface SrtCue { start: number; end: number; text: string }
/** Parse SRT or WebVTT subtitle text into timed cues (handles BOM, CRLF, inline HTML tags). */
export function parseSrt(raw: string): SrtCue[] {
  const clean = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues: SrtCue[] = [];
  const toS = (h: string, m: string, s: string, ms: string) => (+h || 0) * 3600 + +m * 60 + +s + +ms.padEnd(3, '0').slice(0, 3) / 1000;
  for (const block of clean.split(/\n{2,}/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const ti = lines.findIndex((l) => /-->/.test(l));
    if (ti < 0) continue;
    const m = /(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{1,3})/.exec(lines[ti]);
    if (!m) continue;
    const start = toS(m[1], m[2], m[3], m[4]), end = toS(m[5], m[6], m[7], m[8]);
    const text = lines.slice(ti + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues;
}

/** Generate TikTok / Shorts word-by-word animated ASS script using `\k` karaoke tags (words timed evenly per cue). */
export function tiktokAss(cues: SrtCue[], o: { pos: string; size: string; highlight: string; wordsPerLine: number }, w: number, h: number): string {
  const W = w || 1080, H = h || 1920;
  const fs = Math.max(22, Math.round(H * ({ medium: 0.055, large: 0.072, xlarge: 0.09 }[o.size] ?? 0.072)));
  const align = { bottom: 2, middle: 5, top: 8 }[o.pos] ?? 5;
  const HI: Record<string, string> = { yellow: '&H0000FFFF', cyan: '&H00FFFF00', green: '&H0055FF55', pink: '&H00B469FF' };
  const pri = HI[o.highlight] ?? HI.yellow;
  const outline = Math.max(3, Math.round(fs * 0.095));
  const wpl = Math.max(1, Math.min(10, Math.round(o.wordsPerLine) || 4));
  const dialogues: string[] = [];
  for (const cue of cues) {
    const words = cue.text.split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const chunks: string[][] = [];
    for (let i = 0; i < words.length; i += wpl) chunks.push(words.slice(i, i + wpl));
    const totalWords = words.length, totalDur = Math.max(0.2, cue.end - cue.start);
    let t = cue.start;
    for (const ch of chunks) {
      const chDur = Math.max(0.15, (totalDur * ch.length) / totalWords);
      const tEnd = Math.min(cue.end, t + chDur);
      const totalCs = Math.max(ch.length, Math.round((tEnd - t) * 100));
      let used = 0;
      const tagged = ch.map((wd, idx) => {
        const cs = idx === ch.length - 1 ? Math.max(1, totalCs - used) : Math.max(1, Math.round(totalCs / ch.length));
        used += cs;
        return `{\\k${cs}}${assEsc(wd)}`;
      }).join(' ');
      dialogues.push(`Dialogue: 0,${assTs(t)},${assTs(Math.max(t + 0.1, tEnd))},TikTok,,0,0,0,,${tagged}`);
      t = tEnd;
    }
  }
  // PrimaryColour = highlighted colour after \k fires; SecondaryColour = crisp white before \k fires
  return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: TikTok,Noto Sans,${fs},${pri},&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${outline},2,${align},${Math.round(W * 0.06)},${Math.round(W * 0.06)},${Math.round(H * 0.12)},1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...dialogues, ''].join('\n');
}

/** Pure filter chain for Auto picture clean-up (`grayworld`, `normalize`, `cas`, `nlmeans`). */
export function autofixFilter(o: Record<string, any>): { vf: string; labels: string[] } {
  const parts: string[] = [], labels: string[] = [];
  if (o.afWb) { parts.push('grayworld'); labels.push('auto white balance'); }
  if (o.afLevels) { parts.push('normalize=blackpt=black:whitept=white:smoothing=30:independence=0'); labels.push('auto levels'); }
  const cas = ({ light: 'cas=strength=0.35', medium: 'cas=strength=0.6', strong: 'cas=strength=0.9' } as Record<string, string>)[o.afSharpen];
  if (cas) { parts.push(cas); labels.push(`sharpen (${o.afSharpen})`); }
  const nl = ({ light: 'nlmeans=s=2:p=5:r=9', medium: 'nlmeans=s=4:p=7:r=11' } as Record<string, string>)[o.afNlmeans];
  if (nl) { parts.push(nl); labels.push(`NLMeans denoise (${o.afNlmeans})`); }
  if (!parts.length) throw new Error('Turn on at least one clean-up step — nothing is selected.');
  return { vf: `${parts.join(',')},format=yuv420p`, labels };
}

/** Pure filter chain for Film looks & colour presets (`curves`, `noise`, `vignette`, 2.39:1 bars, B&W film, `chromahold`, VHS). */
export function looksFilter(o: Record<string, any>, p: Probe): { vf: string; labels: string[] } {
  const W = even(p.w || 1280), H = even(p.h || 720);
  const preset = String(o.lkPreset || 'none'), grain = String(o.lkGrain || 'off'), vig = String(o.lkVignette || 'off'), bars = !!o.lkBars;
  const parts: string[] = [], labels: string[] = [];
  const CURVES: Record<string, [string, string]> = {
    vintage: ['curves=preset=vintage', 'vintage'],
    cross: ['curves=preset=cross_process', 'cross-process'],
    contrast: ['curves=preset=increase_contrast', 'punchy contrast'],
    strong: ['curves=preset=strong_contrast', 'high contrast'],
    lighter: ['curves=preset=lighter', 'brighter lift'],
    darker: ['curves=preset=darker', 'moody dark'],
  };
  if (CURVES[preset]) {
    parts.push(CURVES[preset][0]); labels.push(CURVES[preset][1]);
  } else if (preset === 'bwfilm') {
    parts.push('hue=s=0', 'curves=preset=strong_contrast'); labels.push('B&W film');
    if (grain === 'off') { parts.push('noise=alls=12:allf=t+u'); labels.push('film grain'); }
  } else if (preset === 'colorpop') {
    const raw = String(o.lkPopColour || '').trim();
    if (!/^#?[0-9a-f]{6}$/i.test(raw)) throw new Error('Colour pop target must be a hex colour like #e53935.');
    const hex = raw.replace('#', '').toUpperCase();
    const sim = Math.max(3, Math.min(50, num(o.lkPopSim ?? 18))) / 100;
    parts.push(`chromahold=color=0x${hex}:similarity=${fmtS(sim)}:blend=0.05`);
    labels.push(`colour pop (#${hex})`);
  } else if (preset === 'vhs') {
    const lw = even(Math.max(80, Math.round(W / 2))), lh = even(Math.max(60, Math.round(H / 2)));
    parts.push(`scale=${lw}:${lh}:flags=bilinear`, `scale=${W}:${H}:flags=bilinear`, 'chromashift=cbh=-4:crh=4', 'curves=preset=vintage');
    labels.push('retro VHS');
    if (grain === 'off') { parts.push('noise=alls=20:allf=t+u'); labels.push('tape noise'); }
  } else if (preset !== 'none') {
    throw new Error(`Unknown look preset "${preset}".`);
  }
  const gr = ({ light: 'noise=alls=8:allf=t+u', medium: 'noise=alls=16:allf=t+u', heavy: 'noise=alls=26:allf=t+u' } as Record<string, string>)[grain];
  if (gr) { parts.push(gr); labels.push(`${grain} grain`); }
  const vg = ({ soft: 'vignette=angle=PI/5', strong: 'vignette=angle=PI/3.2' } as Record<string, string>)[vig];
  if (vg) { parts.push(vg); labels.push(`${vig} vignette`); }
  if (bars) {
    const targetH = Math.round(W / 2.39);
    const bh = Math.floor((H - targetH) / 2);
    if (bh >= 2) {
      parts.push(`drawbox=x=0:y=0:w=iw:h=${bh}:color=black:t=fill`, `drawbox=x=0:y=ih-${bh}:w=iw:h=${bh}:color=black:t=fill`);
      labels.push('2.39:1 cinemascope bars');
    } else {
      const pw = even(Math.max(W, Math.round(H * 2.39)));
      parts.push(`pad=${pw}:${H}:(ow-iw)/2:0:color=black`);
      labels.push('2.39:1 widescreen pad');
    }
  }
  if (!parts.length) throw new Error('Choose a look, film grain, vignette or 2.39:1 bars first — nothing would change.');
  return { vf: `${parts.join(',')},format=yuv420p`, labels };
}

/** 1-frame side-by-side Before / After PNG extraction command for previewing Picture filters in < 0.3 s. */
export function stillPreviewArgs(inFile: string, atSec: number, vf: string, pw: number, ph: number): string[] {
  const t = Math.max(0, atSec);
  const fc = `[0:V:0]scale=${even(pw)}:${even(ph)},split=2[b][g];[g]${vf}[a]`;
  return ['-ss', fmtS(t), '-i', inFile, '-filter_complex', fc, '-map', '[b]', '-frames:v', '1', '-update', '1', 'before.png', '-map', '[a]', '-frames:v', '1', '-update', '1', 'after.png'];
}

/** Audio tracks of a file (0-based audio stream index `0:a:<idx>`) with human-readable labels for OBS multi-track UI. */
export interface AudioTrackInfo { idx: number; codec: string; ch: number; layout: string; title: string; lang: string; label: string }
export function audioTracksOf(p: Probe): AudioTrackInfo[] {
  const out: AudioTrackInfo[] = [];
  for (const s of p.streams) {
    if (s.kind !== 'audio') continue;
    const idx = out.length;
    const name = s.title ? ` — ${s.title}` : s.lang ? ` (${s.lang})` : '';
    const detail = [s.codec, s.layout || (s.ch ? `${s.ch} ch` : '')].filter(Boolean).join(', ');
    out.push({ idx, codec: s.codec, ch: s.ch, layout: s.layout, title: s.title, lang: s.lang, label: `Track ${idx + 1}${name}${detail ? ` [${detail}]` : ''}` });
  }
  return out;
}
/** Midpoints of internal silent gaps spaced at least `minTrack` seconds from the file's ends and from each other. */
export function gapCutPoints(silences: Array<[number, number]>, dur: number, minTrack: number): number[] {
  const cuts: number[] = [];
  let prev = 0;
  for (const [a, b] of silences) {
    if (a <= 0.15 || b >= dur - 0.15) continue; // ignore leading/trailing silence
    const mid = +((a + b) / 2).toFixed(4);
    if (mid >= prev + minTrack && mid <= dur - minTrack) { cuts.push(mid); prev = mid; }
  }
  return cuts;
}
/** Separate-mic FFT cross-correlation settings (audio.wasm `a_xcorr_lag` runs at 8 kHz mono float32). */
export const MICSYNC_SR = 8000;
export const MICSYNC_MIN_SNR = 7.5;
export function buildMicSyncExtract(c: JobCtx, o: Record<string, any>) {
  const { p } = c;
  if (!p.audio) throw new Error('This file has no sound to match against.');
  if (!c.in2) throw new Error('Choose the separate microphone recording.');
  if (c.p2 && !c.p2.audio) throw new Error('The separate microphone file has no sound.');
  const maxLag = num(o.msMax ?? '15');
  if (!(maxLag >= 1 && maxLag <= 60)) throw new Error('Maximum search offset must be between 1 and 60 seconds.');
  const baseDur = Math.min(p.dur || 60, c.p2?.dur || 60);
  const windowSec = Math.min(60, Math.max(4, baseDur + maxLag));
  return {
    refArgs: ['-t', fmtS(windowSec), '-i', c.in1, '-map', '0:a:0', '-ac', '1', '-ar', String(MICSYNC_SR), '-f', 'f32le', 'ref.f32'],
    micArgs: ['-t', fmtS(windowSec), '-i', c.in2, '-map', '0:a:0', '-ac', '1', '-ar', String(MICSYNC_SR), '-f', 'f32le', 'mic.f32'],
    windowSec,
    maxLagSamples: Math.round(maxLag * MICSYNC_SR),
  };
}
/** Build the final FFmpeg sync command from the measured lag in seconds (`sig[t + lag] ≈ ref[t]`) and SNR confidence. */
export function buildMicSyncApply(c: JobCtx, o: Record<string, any>, lagSec: number, snr: number): Built {
  const { p } = c, base = c.ext || 'mp4', isAudio = !p.video && p.audio, I = ['-i', c.in1];
  if (!p.audio) throw new Error('This file has no sound to match against.');
  if (!c.in2) throw new Error('Choose the separate microphone recording.');
  if (c.p2 && !c.p2.audio) throw new Error('The separate microphone file has no sound.');
  const maxLag = num(o.msMax ?? '15');
  if (!(snr >= MICSYNC_MIN_SNR)) {
    throw new Error(`Could not match the two recordings reliably (FFT confidence ${snr.toFixed(1)}×, need ≥ ${MICSYNC_MIN_SNR}×). Check that both recorded the same event within ±${fmtS(maxLag)} s.`);
  }
  const mRate = c.p2?.rate || p.rate || 48000;
  const mCh = c.p2?.channels || 2, mLy = c.p2?.layout || '';
  const alignStep = lagSec > 0.0005
    ? `atrim=start=${fmtS(lagSec)},asetpts=PTS-STARTPTS`
    : lagSec < -0.0005
      ? `adelay=delays=${Math.round(-lagSec * mRate)}S:all=1`
      : 'anull';
  const fitDur = p.dur > 0 ? `,apad,atrim=end=${fmtS(p.dur)},asetpts=PTS-STARTPTS` : '';
  const lagMs = lagSec * 1000;
  const offsetDesc = Math.abs(lagMs) < 0.5 ? 'already aligned (0 ms)'
    : lagMs > 0 ? `external mic trimmed by ${lagMs.toFixed(1)} ms at start`
      : `external mic delayed by ${(-lagMs).toFixed(1)} ms`;
  const note = `Synced separate mic (${offsetDesc}; FFT match confidence ${snr.toFixed(1)}×)`;
  if (o.msMode === 'mix') {
    const outCh = p.channels === 1 && mCh === 1 ? 1 : p.channels > 2 && [6, 8].includes(p.channels) ? p.channels : 2;
    const ly = ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[outCh];
    const fc = [
      `[0:a:0]${upmix(p.channels, ly)}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${ly}[cam]`,
      `[1:a:0]${alignStep}${fitDur},${upmix(mCh, ly)}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${ly}[mic]`,
      '[cam][mic]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.97:level=false:latency=true[a]',
    ].join(';');
    if (isAudio) { const [ext, enc] = audioOut(base, outCh); return { args: [...I, '-i', c.in2, '-filter_complex', fc, '-map', '[a]', ...enc, `out.${ext}`], outputs: [`out.${ext}`], note }; }
    const ext = videoOutExt(base);
    return { args: [...I, '-i', c.in2, '-filter_complex', fc, '-map', '0:V:0', '-map', '[a]', '-c:v', 'copy', ...reAudioFor(ext, outCh, ly), `out.${ext}`], outputs: [`out.${ext}`], note };
  }
  const fc = `[1:a:0]${alignStep}${fitDur}[a]`;
  if (isAudio) { const [ext, enc] = audioOut(base, mCh, mLy); return { args: [...I, '-i', c.in2, '-filter_complex', fc, '-map', '[a]', ...enc, `out.${ext}`], outputs: [`out.${ext}`], note }; }
  const ext = videoOutExt(base);
  return { args: [...I, '-i', c.in2, '-filter_complex', fc, '-map', '0:V:0', '-map', '[a]', '-c:v', 'copy', ...reAudioFor(ext, mCh, mLy), `out.${ext}`], outputs: [`out.${ext}`], note };
}

/** Parse scene-cut timestamps from FFmpeg's `scdet` stderr log (`lavfi.scd.time: <sec>`). */
export function parseSceneTimes(log: string): number[] {
  const out: number[] = [];
  for (const m of log.matchAll(/lavfi\.scd\.time:\s*([\d.]+)/g)) {
    const t = +m[1];
    if (Number.isFinite(t) && t > 0) out.push(+t.toFixed(4));
  }
  return [...new Set(out)].sort((a, b) => a - b);
}
/** Keep scene cuts strictly inside `[minLen, dur - minLen]` spaced at least `minLen` seconds apart. */
export function filterSceneCuts(scenes: number[], dur: number, minLen: number): number[] {
  const cuts: number[] = [];
  let prev = 0;
  for (const t of scenes) {
    if (t >= prev + minLen && t <= dur - minLen) { cuts.push(+t.toFixed(4)); prev = t; }
  }
  return cuts;
}
/** Pick `count` non-overlapping teaser clips of length `len` across `[0, dur]`, preferring detected scene starts. */
export function pickTeaserClips(scenes: number[], dur: number, count: number, len: number): Array<[number, number]> {
  const maxStart = Math.max(0, dur - len);
  const chosen: number[] = [];
  const fits = (s: number) => s >= 0 && s <= maxStart + 0.001 && chosen.every((c) => Math.abs(c - s) >= len + 0.05);
  // 1. Pick evenly spaced candidates from detected scene starts
  const valid = scenes.filter((t) => t <= maxStart);
  if (valid.length) {
    const stride = valid.length / count;
    for (let i = 0; i < count && chosen.length < count; i++) {
      const cand = valid[Math.min(valid.length - 1, Math.floor(i * stride))];
      if (fits(cand)) chosen.push(cand);
    }
    for (const cand of valid) { if (chosen.length >= count) break; if (fits(cand)) chosen.push(cand); }
  }
  // 2. Fill any remaining slots evenly across the video
  if (chosen.length < count) {
    const step = count > 1 ? maxStart / (count - 1) : 0;
    for (let i = 0; i < count && chosen.length < count; i++) {
      const s = +(i * step).toFixed(4);
      if (fits(s)) chosen.push(s);
    }
  }
  return chosen.sort((a, b) => a - b).map((s) => [+s.toFixed(4), +Math.min(dur, s + len).toFixed(4)]);
}

const LUT_EXT = /^(cube|3dl|dat|m3d|csp)$/;
/** Validate a 3D LUT file's extension and header (checks `LUT_3D_SIZE` for `.cube`, catches 1D LUTs and empty files). */
export function validateLut(text: string | undefined, ext: string): { size?: number } {
  if (!LUT_EXT.test(ext)) throw new Error('The LUT file must be .cube, .3dl, .dat, .m3d or .csp.');
  if (text === undefined) return {};
  if (!text.trim()) throw new Error('The LUT file is empty.');
  if (ext === 'cube') {
    const m3 = /^\s*LUT_3D_SIZE\s+(\d+)/m.exec(text);
    const m1 = /^\s*LUT_1D_SIZE\s+(\d+)/m.exec(text);
    if (!m3) {
      if (m1) throw new Error('This .cube file is a 1D LUT (LUT_1D_SIZE), not a 3D colour cube — choose a 3D .cube file with LUT_3D_SIZE.');
      throw new Error('This .cube file has no LUT_3D_SIZE header — check that it is a valid 3D .cube LUT.');
    }
    const sz = +m3[1];
    if (!(sz >= 2 && sz <= 128)) throw new Error(`Unsupported LUT_3D_SIZE (${sz}) — expected 2 to 128.`);
    const rows = text.split('\n').filter((l) => /^\s*-?\d+(?:\.\d+)?(?:e[+-]?\d+)?\s+-?\d+(?:\.\d+)?(?:e[+-]?\d+)?\s+-?\d+(?:\.\d+)?(?:e[+-]?\d+)?\s*$/i.test(l)).length;
    if (rows < 8) throw new Error(`This .cube file has only ${rows} colour entries — expected ${sz * sz * sz} for a ${sz}³ LUT.`);
    return { size: sz };
  }
  return {};
}
const assEsc = (s: string) => s.replace(/\r\n?/g, '\n').trim().replace(/\\/g, '＼').replace(/\{/g, '｛').replace(/\}/g, '｝').replace(/\n/g, '\\N');
const assTs = (t: number) => {
  const cs = Math.max(0, Math.round(t * 100)), h = Math.floor(cs / 360000), m = Math.floor((cs % 360000) / 6000), s = Math.floor((cs % 6000) / 100), c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
};
const ASS_ACCENT: Record<string, string> = { indigo: '&H00F16663', teal: '&H00A6B814', amber: '&H000B9EF5', red: '&H004444EF', white: '&H00FFFFFF' };
/** Animated lower-third ASS script (name + optional role on a sliding dark bar with an accent stripe, in Noto Sans). */
export function lowerThirdAss(name: string, role: string, o: { pos: string; accent: string; at: number; dur: number }, w: number, h: number): string {
  const W = w || 1280, H = h || 720, t0 = assTs(o.at), t1 = assTs(o.at + o.dur);
  const fs1 = Math.max(18, Math.round(H * 0.052)), fs2 = Math.max(13, Math.round(H * 0.032));
  const barW = Math.max(4, Math.round(W * 0.006)), padX = Math.round(fs1 * 0.55), padY = Math.round(fs1 * 0.32);
  const ph = Math.round(padY * 2 + fs1 * 1.15 + (role.trim() ? fs2 * 1.25 : 0));
  const estW = Math.max(name.trim().length * fs1 * 0.58, role.trim().length * fs2 * 0.56);
  const pw = Math.min(Math.round(W * 0.75), Math.max(Math.round(W * 0.28), Math.round(estW + barW + padX * 2.4)));
  const right = o.pos === 'br', mx = Math.round(W * 0.045), y = Math.round(H * 0.88 - ph);
  const xEnd = right ? W - mx - pw : mx, xStart = right ? W + 20 : -pw - 20;
  const acc = ASS_ACCENT[o.accent] ?? ASS_ACCENT.indigo;
  const barX0 = right ? xStart + pw - barW : xStart, barX1 = right ? xEnd + pw - barW : xEnd;
  const txOff = right ? padX : barW + padX;
  const n1 = assEsc(name), n2 = assEsc(role);
  return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Shape,Noto Sans,20,&H201C1210,&H00000000,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`,
    `Style: Name,Noto Sans,${fs1},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`,
    `Style: Role,Noto Sans,${fs2},&H00DCDCE0,&H00DCDCE0,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,${t0},${t1},Shape,,0,0,0,,{\\an7\\move(${xStart},${y},${xEnd},${y},0,350)\\fad(250,300)\\p1}m 0 0 l ${pw} 0 l ${pw} ${ph} l 0 ${ph}{\\p0}`,
    `Dialogue: 1,${t0},${t1},Shape,,0,0,0,,{\\an7\\1c${acc}\\1a&H00&\\move(${barX0},${y},${barX1},${y},0,350)\\fad(250,300)\\p1}m 0 0 l ${barW} 0 l ${barW} ${ph} l 0 ${ph}{\\p0}`,
    `Dialogue: 2,${t0},${t1},Name,,0,0,0,,{\\an7\\move(${xStart + txOff},${y + padY},${xEnd + txOff},${y + padY},0,350)\\fad(250,300)}${n1}`,
    ...(n2 ? [`Dialogue: 2,${t0},${t1},Role,,0,0,0,,{\\an7\\move(${xStart + txOff},${y + padY + Math.round(fs1 * 1.15)},${xEnd + txOff},${y + padY + Math.round(fs1 * 1.15)},0,350)\\fad(250,300)}${n2}`] : []),
    ''].join('\n');
}
/** Animated full-screen title card ASS script (title + accent bar + optional subtitle, sliding gently up & fading). */
export function titleCardAss(title: string, subtitle: string, o: { dur: number; light: boolean; accent: string }, w: number, h: number): string {
  const W = w || 1280, H = h || 720, t1 = assTs(o.dur), cx = Math.round(W / 2), cy = Math.round(H * 0.46);
  const fs1 = Math.max(22, Math.round(H * 0.085)), fs2 = Math.max(14, Math.round(H * 0.042));
  const fg = o.light ? '&H002A170F' : '&H00FFFFFF', subFg = o.light ? '&H00645547' : '&H00DCDCE0';
  const acc = ASS_ACCENT[o.accent] ?? ASS_ACCENT.indigo, ruleW = Math.round(W * 0.14), ruleH = Math.max(3, Math.round(H * 0.007));
  const n1 = assEsc(title), n2 = assEsc(subtitle);
  return ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Title,Noto Sans,${fs1},${fg},${fg},&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,5,40,40,0,1`,
    `Style: Sub,Noto Sans,${fs2},${subFg},${subFg},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,5,60,60,0,1`,
    `Style: Rule,Noto Sans,20,${acc},${acc},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 1,0:00:00.00,${t1},Title,,0,0,0,,{\\an5\\move(${cx},${cy + 22},${cx},${cy},0,450)\\fad(350,350)}${n1}`,
    `Dialogue: 1,0:00:00.00,${t1},Rule,,0,0,0,,{\\an7\\move(${Math.round(cx - ruleW / 2)},${cy + Math.round(fs1 * 0.72)},${Math.round(cx - ruleW / 2)},${cy + Math.round(fs1 * 0.65)},0,450)\\fad(350,350)\\p1}m 0 0 l ${ruleW} 0 l ${ruleW} ${ruleH} l 0 ${ruleH}{\\p0}`,
    ...(n2 ? [`Dialogue: 1,0:00:00.00,${t1},Sub,,0,0,0,,{\\an5\\move(${cx},${cy + Math.round(fs1 * 1.15) + 18},${cx},${cy + Math.round(fs1 * 1.15)},100,550)\\fad(400,350)}${n2}`] : []),
    ''].join('\n');
}
/** Estimated size in MB of a ProRes or DNxHR editing intermediate (scaled from 1080p30 reference bitrates). */
export function estimateIntermediateMB(p: Probe, codec: string): number {
  const mbps1080: Record<string, number> = { prores_proxy: 45, prores_lt: 102, prores_hq: 220, dnxhr_sq: 145, dnxhr_hq: 220 };
  const area = ((p.w || 1920) * (p.h || 1080)) / (1920 * 1080), fpsRatio = (p.fps || 30) / 30;
  const vMbps = (mbps1080[codec] ?? 102) * Math.max(0.15, area * fpsRatio), aMbps = p.audio ? 2.3 : 0;
  return Math.round(((vMbps + aMbps) * (p.dur || 10)) / 8);
}

/** Chained atempo filters for any positive speed factor (FFmpeg's atempo takes 0.5 – 2.0 per stage). */
export function atempoChain(x: number): string {
  const at: string[] = []; let r = x;
  while (r > 2) { at.push('atempo=2'); r /= 2; }
  while (r < 0.5) { at.push('atempo=0.5'); r /= 0.5; }
  at.push(`atempo=${+r.toFixed(4)}`);
  return at.join(',');
}
/** Two-pass loudnorm measurement parsed from FFmpeg's `print_format=json` stderr block (last block wins). */
export interface LoudnormMeas { i: number; tp: number; lra: number; thresh: number; offset: number }
export function parseLoudnorm(log: string): LoudnormMeas | null {
  const blocks = [...log.matchAll(/\{[^{}]*"input_i"\s*:[^{}]*\}/g)];
  if (!blocks.length) return null;
  try {
    const j = JSON.parse(blocks[blocks.length - 1][0]);
    const v = (k: string) => { const s = String(j[k] ?? '').trim(); return /^-inf$/i.test(s) ? -Infinity : /^inf$/i.test(s) ? Infinity : +s; };
    return { i: v('input_i'), tp: v('input_tp'), lra: v('input_lra'), thresh: v('input_thresh'), offset: v('target_offset') };
  } catch { return null; }
}
export function loudnormPass2(m: LoudnormMeas, targetI: number, targetTP: number, lra = 11): string {
  const cl = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v)).toFixed(2);
  return `loudnorm=I=${targetI}:TP=${targetTP}:LRA=${lra}:measured_I=${cl(m.i, -99, 0)}:measured_TP=${cl(m.tp, -99, 99)}:measured_LRA=${cl(m.lra, 0, 99)}:measured_thresh=${cl(m.thresh, -99, 0)}:offset=${cl(m.offset, -99, 99)}:linear=true`;
}
/** Jump-cut keep-list from silencedetect stretches: leaves `pad` seconds around speech, merges overlapping cuts, and caps
 *  filtergraph branch count at `maxSegs` by dropping the shortest cuts first so single-threaded wasm stays safe. */
export function keepSegments(silences: Array<[number, number]>, dur: number, pad: number, maxSegs = 80) {
  let cuts: Array<[number, number]> = [];
  for (const [raw0, raw1] of silences) {
    const s0 = Math.max(0, Math.min(dur, raw0)), s1 = Math.max(0, Math.min(dur, raw1));
    const c0 = s0 <= 0.05 ? 0 : s0 + pad;
    const c1 = s1 >= dur - 0.05 ? dur : s1 - pad;
    if (c1 - c0 >= 0.05) cuts.push([c0, c1]);
  }
  cuts.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const c of cuts) {
    const last = merged[merged.length - 1];
    if (last && c[0] <= last[1] + 0.04) last[1] = Math.max(last[1], c[1]);
    else merged.push([c[0], c[1]]);
  }
  let capped = false;
  if (merged.length > maxSegs - 1) {
    capped = true;
    const keepIdx = new Set(merged.map((c, i) => [c[1] - c[0], i] as const).sort((a, b) => b[0] - a[0]).slice(0, maxSegs - 1).map(([, i]) => i));
    cuts = merged.filter((_, i) => keepIdx.has(i));
  } else cuts = merged;
  const r4 = (x: number) => +x.toFixed(4);
  const keeps: Array<[number, number]> = [];
  let cur = 0;
  for (const [c0, c1] of cuts) {
    if (c0 - cur >= 0.02) keeps.push([r4(cur), r4(c0)]);
    cur = Math.max(cur, c1);
  }
  if (dur - cur >= 0.02) keeps.push([r4(cur), r4(dur)]);
  const keptSec = keeps.reduce((s, [a, b]) => s + (b - a), 0);
  return { keeps, cutCount: cuts.length, cutSec: r4(Math.max(0, dur - keptSec)), capped };
}
/** Dead-time segment plan from freezedetect stretches: alternating normal and frozen segments covering `[0, dur]`, or
 *  normal segments only when `mode === 'cut'`. */
export function freezePlan(freezes: Array<[number, number]>, dur: number, mode: 'speed' | 'cut', maxSegs = 80) {
  const r4 = (x: number) => +x.toFixed(4);
  const clean: Array<[number, number]> = [];
  for (const [raw0, raw1] of freezes) {
    const a = Math.max(0, Math.min(dur, raw0)), b = Math.max(0, Math.min(dur, raw1));
    if (b - a >= 0.05) clean.push([a, b]);
  }
  clean.sort((a, b) => a[0] - b[0]);
  let merged: Array<[number, number]> = [];
  for (const f of clean) {
    const last = merged[merged.length - 1];
    if (last && f[0] <= last[1] + 0.05) last[1] = Math.max(last[1], f[1]);
    else merged.push([f[0], f[1]]);
  }
  let capped = false;
  const maxFreezes = Math.floor(maxSegs / 2);
  if (merged.length > maxFreezes) {
    capped = true;
    const keepIdx = new Set(merged.map((f, i) => [f[1] - f[0], i] as const).sort((a, b) => b[0] - a[0]).slice(0, maxFreezes).map(([, i]) => i));
    merged = merged.filter((_, i) => keepIdx.has(i));
  }
  const all: Array<{ start: number; end: number; fast: boolean }> = [];
  let cur = 0;
  for (const [a, b] of merged) {
    if (a - cur >= 0.04) all.push({ start: r4(cur), end: r4(a), fast: false });
    if (b - Math.max(cur, a) >= 0.04) all.push({ start: r4(Math.max(cur, a)), end: r4(b), fast: true });
    cur = Math.max(cur, b);
  }
  if (dur - cur >= 0.04) all.push({ start: r4(cur), end: r4(dur), fast: false });
  const freezeSec = r4(merged.reduce((s, [a, b]) => s + (b - a), 0));
  const segs = mode === 'cut' ? all.filter((s) => !s.fast) : all;
  return { segs, freezeCount: merged.length, freezeSec, capped };
}

const needVideo = (p: Probe) => { if (!p.video) throw new Error('This task needs a video — this file has no picture.'); };
const needAudio = (p: Probe) => { if (!p.audio) throw new Error('This task needs sound — this file has none.'); };
const needDur = (p: Probe) => { if (!(p.dur > 0)) throw new Error('FFmpeg could not tell how long this file is.'); };

// ---------------------------------------------------------------- to-do #32: what the 22 jobs share
const minus = (x: number, d = 1) => (x === -Infinity ? '−∞' : `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`);
/** m:ss.ss — the times of reports and names */
export function clock(t: number) { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; }
const num = (v: string) => +String(v ?? '').trim().replace(',', '.');
/** The integrated loudness (LUFS), loudness range (LU) and true peak (dBTP) of every ebur128 of a log, in the order of
 *  the filters in the graph — the last summary of each (FFmpeg 5.1 configures a graph twice: the first prints −70). */
export function loudnessOf(log: string): Array<{ i: number; lra: number; peak: number }> {
  const by = new Map<number, { i: number; lra: number; peak: number }>();
  let cur: { i: number; lra: number; peak: number } | null = null;
  const val = (s: string) => (/^-inf$/.test(s) ? -Infinity : +s);
  for (const line of log.split('\n')) {
    const h = /\[Parsed_ebur128_(\d+) @ [^\]]*\] Summary:/.exec(line);
    if (h) { cur = { i: NaN, lra: NaN, peak: NaN }; by.set(+h[1], cur); continue; }
    if (!cur) continue;
    if (/^\[/.test(line)) { cur = null; continue; }
    const i = /^\s+I:\s+(-?[\d.]+|-inf) LUFS/.exec(line); if (i) cur.i = val(i[1]);
    const r = /^\s+LRA:\s+([\d.]+) LU\b/.exec(line); if (r) cur.lra = +r[1];
    const k = /^\s+Peak:\s+(-?[\d.]+|-inf) dBFS/.exec(line); if (k) cur.peak = val(k[1]);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}
/** astats' RMS levels (dB) of a log by filter, in graph order: per channel and overall (the last report of each). */
export function rmsOf(log: string): Array<{ ch: number[]; overall: number }> {
  const by = new Map<number, { ch: number[]; overall: number; at: number }>();
  for (const line of log.split('\n')) {
    const m = /\[Parsed_astats_(\d+) @ [^\]]*\] (Channel: (\d+)|Overall|RMS level dB: (-?[\d.]+|-inf))/.exec(line);
    if (!m) continue;
    const e = by.get(+m[1]) ?? { ch: [], overall: NaN, at: 0 }; by.set(+m[1], e);
    if (m[3]) e.at = +m[3]; else if (m[2] === 'Overall') e.at = 0;
    else if (m[4]) { const v = m[4] === '-inf' ? -Infinity : +m[4]; if (e.at) e.ch[e.at - 1] = v; else e.overall = v; }
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => ({ ch: v.ch, overall: v.overall }));
}
/** The black, silent and frozen stretches a log reports ([start, end]; Infinity: to the end of the file). */
export function stretchesOf(log: string) {
  const black: Array<[number, number]> = [], silence: Array<[number, number]> = [], freeze: Array<[number, number]> = [];
  let s0 = NaN, f0 = NaN;
  for (const line of log.split('\n')) {
    const b = /black_start:\s*(-?[\d.]+)\s+black_end:\s*(-?[\d.]+)/.exec(line); if (b) black.push([+b[1], +b[2]]);
    const ss = /silence_start: (-?[\d.]+)/.exec(line); if (ss) s0 = Math.max(0, +ss[1]);
    const se = /silence_end: (-?[\d.]+)/.exec(line); if (se && Number.isFinite(s0)) { silence.push([s0, +se[1]]); s0 = NaN; }
    const fs = /freeze_start: (-?[\d.]+)/.exec(line); if (fs) f0 = +fs[1];
    const fe = /freeze_end: (-?[\d.]+)/.exec(line); if (fe && Number.isFinite(f0)) { freeze.push([f0, +fe[1]]); f0 = NaN; }
  }
  if (Number.isFinite(s0)) silence.push([s0, Infinity]);
  if (Number.isFinite(f0)) freeze.push([f0, Infinity]);
  return { black, silence, freeze };
}
/** "Analyse a file": what the log found, as text to read and copy. */
export function analyseReport(log: string, p: Probe): string {
  const L = loudnessOf(log).pop(), { black, silence, freeze } = stretchesOf(log), out: string[] = [];
  out.push(`Length ${clock(p.dur)}${p.video ? ` · picture ${p.w} × ${p.h}${p.fps ? ` at ${p.fps} frames a second` : ''}` : ''}${p.audio ? ` · sound ${p.layout || `${p.channels} channels`} at ${p.rate} Hz` : ''}`);
  if (p.audio) {
    out.push('', 'Loudness (EBU R128; a mono sound as heard on two speakers)');
    if (!L || !Number.isFinite(L.i) || L.i <= -70) out.push('  The sound is silent — nothing to measure.');
    else {
      out.push(`  Integrated loudness: ${minus(L.i)} LUFS — streaming services play at about −14 to −16 LUFS, broadcast at −23`);
      out.push(`  Loudness range: ${L.lra.toFixed(1)} LU — how much the level moves (speech about 5 – 10, a film up to 20)`);
      out.push(`  True peak: ${minus(L.peak)} dBTP${L.peak > -1 ? ' — above −1 dBTP: it can distort when it is made MP3 or AAC' : ''}`);
    }
  }
  const list = (title: string, st: Array<[number, number]>) => {
    out.push('', title);
    if (!st.length) out.push('  none');
    for (const [a, b] of st) out.push(`  ${clock(a)} – ${b === Infinity ? `${clock(p.dur)} (the end)` : clock(b)}   ${((b === Infinity ? p.dur : b) - a).toFixed(2)} s`);
  };
  if (p.video) { list('Black picture (nearly black, 0.5 s and longer)', black); list('Frozen picture (2 s and longer)', freeze); }
  if (p.audio) list('Silence (below −50 dB, 0.5 s and longer)', silence);
  return out.join('\n');
}
/** The metadata a file carries that says where, when, with what or by whom — not the container's own technical entries.
 *  [group, what it is, where it is ('' — the file, "stream 1" …)] */
const GENERIC_HANDLER = /^((Video|Sound|Subtitle|Data|Text|TimeCode|Hint)Handler|)$/;
export function personalMeta(p: Probe): Array<[string, string, string]> {
  const out: Array<[string, string, string]> = [];
  for (const [w, k, v] of p.meta) {
    if (/^(major_brand|minor_version|compatible_brands|duration|mimetype|filename|language)$/i.test(k)) continue;
    if (/^handler_name$/i.test(k) && GENERIC_HANDLER.test(v)) continue;
    if (/^vendor_id$/i.test(k) && /^(\[0\]){4}$|^FFMP$/.test(v)) continue;
    const iso = /([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?\/?$/.exec(v);
    const group = /location|iso6709|xyz|gps|latitude|longitude/i.test(k) ? 'Place'
      : /creation|date|^time|timecode|year/i.test(k) ? 'Date and time'
      : /make|model|manufacturer|software|version|encoder|vendor|handler|device|firmware|com\.(apple|android|samsung)/i.test(k) ? 'Device and software'
      : 'Names and notes';
    const shown = group === 'Place' && iso ? `${Math.abs(+iso[1]).toFixed(4)}° ${+iso[1] < 0 ? 'S' : 'N'}, ${Math.abs(+iso[2]).toFixed(4)}° ${+iso[2] < 0 ? 'W' : 'E'}${iso[3] ? `, ${Math.round(+iso[3])} m` : ''}` : v.replace(/\n/g, ' ');
    out.push([group, `${k}: ${shown}`, w]);
  }
  return out;
}
/** What else a file holds that is not picture, sound or subtitles: data tracks (a phone's or a camera's sensors and GPS, a
 *  timecode) and attachments. */
const DATA_TAGS: Record<string, string> = { gpmd: 'GoPro\'s sensor and GPS track', mebx: 'Apple\'s frame-by-frame metadata', djmd: 'DJI\'s flight data (GPS)', dbgi: 'DJI\'s debug data', tmcd: 'a timecode (the time of day it was filmed)', text: 'a text track (chapters)', rtmd: 'Sony\'s real-time metadata', camm: 'camera motion data' };
export function otherTracks(p: Probe): string[] {
  return p.streams.filter((s) => s.kind === 'data' || s.kind === 'attachment' || s.pic).map((s) => (s.pic ? 'a cover picture' : s.kind === 'attachment' ? `an attachment (${s.codec})` : `a data track: ${DATA_TAGS[s.tag] ?? s.tag ?? s.codec}`));
}

const CODEC_NAME: Record<string, string> = { h264: 'H.264', hevc: 'H.265 (HEVC)', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', mpeg1video: 'MPEG-1', theora: 'Theora', prores: 'ProRes', mjpeg: 'Motion JPEG',
  aac: 'AAC', mp3: 'MP3', ac3: 'AC-3 (Dolby Digital)', eac3: 'E-AC-3 (Dolby Digital Plus)', opus: 'Opus', vorbis: 'Vorbis', flac: 'FLAC', alac: 'ALAC', dts: 'DTS', truehd: 'TrueHD', mp2: 'MP2',
  subrip: 'SRT', ass: 'ASS', ssa: 'SSA', webvtt: 'WebVTT', mov_text: 'MP4 text', hdmv_pgs_subtitle: 'PGS (Blu-ray pictures)', dvd_subtitle: 'DVD (pictures)', dvb_subtitle: 'DVB (pictures)' };
const codecName = (c: string) => CODEC_NAME[c] ?? (/^pcm_/.test(c) ? 'PCM (uncompressed)' : c);
const MP4_VIDEO = /^(h264|hevc|av1|vp9|mpeg4|mpeg2video|mpeg1video)$/, MP4_AUDIO = /^(aac|mp3|ac3|eac3|alac)$/, TEXT_SUBS = /^(subrip|srt|ass|ssa|webvtt|mov_text|text)$/;
/** "MKV → MP4 at once": what is copied, what is made AAC or mov_text, what an MP4 cannot hold — and the arguments. */
export function remuxPlan(p: Probe): { args: string[]; lines: string[] } {
  const v = p.streams.filter((s) => s.kind === 'video' && !s.pic);
  if (!v.length) throw new Error('This file has no picture — "Convert format → M4A" makes its sound an M4A.');
  if (!MP4_VIDEO.test(v[0].codec)) throw new Error(`The picture (${codecName(v[0].codec)}) cannot go into an MP4 as it is — "Convert format → MP4" re-encodes it.`);
  const args = ['-map', '0:V:0', '-c:v', 'copy', ...(v[0].codec === 'hevc' ? ['-tag:v', 'hvc1'] : [])];
  const lines = [`Picture: ${codecName(v[0].codec)}${p.w ? ` ${p.w} × ${p.h}` : ''} — copied`];
  if (v.length > 1) lines.push(`${v.length - 1} more picture track${v.length > 2 ? 's' : ''} — left out (an MP4 player shows one)`);
  p.streams.filter((s) => s.kind === 'audio').forEach((s, k) => {
    const name = `Sound ${k + 1}${s.title ? ` “${s.title}”` : ''}${s.lang && s.lang !== 'und' ? ` (${s.lang})` : ''}: ${codecName(s.codec)}${s.layout ? ` ${s.layout}` : ''}`;
    args.push('-map', `0:a:${k}`);
    if (MP4_AUDIO.test(s.codec)) { args.push(`-c:a:${k}`, 'copy'); lines.push(`${name} — copied`); return; }
    const ch = s.ch || 2, lay = AAC_LAYOUT[ch];
    args.push(`-c:a:${k}`, 'aac', `-b:a:${k}`, kbpsFor(160, ch), ...(lay && s.layout && s.layout !== lay ? [`-ch_layout:a:${k}`, lay] : []));
    lines.push(`${name} — made AAC ${kbpsFor(160, ch).replace('k', ' kb/s')} (an MP4 that plays everywhere cannot hold ${codecName(s.codec)} as it is)`);
  });
  let j = 0;
  p.streams.filter((s) => s.kind === 'subtitle').forEach((s, k) => {
    const name = `Subtitles ${k + 1}${s.lang && s.lang !== 'und' ? ` (${s.lang})` : ''}: ${codecName(s.codec)}`;
    if (!TEXT_SUBS.test(s.codec)) { lines.push(`${name} — left out (an MP4 cannot hold subtitles that are pictures)`); return; }
    args.push('-map', `0:s:${k}`, `-c:s:${j++}`, 'mov_text');
    lines.push(`${name} — made MP4 text subtitles${/^(ass|ssa)$/.test(s.codec) ? ' (their styling is lost)' : ''}`);
  });
  for (const t of otherTracks(p).filter((x) => !/cover picture/.test(x))) lines.push(`${t[0].toUpperCase()}${t.slice(1)} — left out (an MP4 has no place for it)`);
  if (p.chapters) lines.push(`${p.chapters} chapter${p.chapters > 1 ? 's' : ''} — kept`);
  return { args: [...args, '-movflags', '+faststart'], lines };
}
/** "1.2-1.8, 3:05-3:06.5" → the stretches in seconds, sorted, overlapping ones merged; a sentence for what is wrong. */
export function parseStretches(text: string, dur: number): Array<[number, number]> {
  const parts = String(text ?? '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) throw new Error('Type the stretches to bleep — from and to, e.g. 1.2-1.8, 3:05-3:06.5');
  if (parts.length > 50) throw new Error('At most 50 stretches at a time.');
  const st = parts.map((x) => {
    const m = /^(.+?)\s*(?:-|–|—|to)\s*(.+)$/.exec(x);
    const a = m ? secs(m[1]) : NaN, b = m ? secs(m[2]) : NaN;
    if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error(`“${x}” is not a stretch of time — write it as from-to, e.g. 1.2-1.8 or 3:05-3:06.5.`);
    if (!(b > a)) throw new Error(`“${x}”: the end must be after the start.`);
    if (dur && a >= dur) throw new Error(`“${x}” starts after the end of the file (${fmtS(dur)} s).`);
    return [a, dur ? Math.min(b, dur) : b] as [number, number];
  }).sort((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  for (const s of st) { const l = out[out.length - 1]; if (l && s[0] <= l[1]) l[1] = Math.max(l[1], s[1]); else out.push([...s]); }
  return out;
}
/** The loudness weights of BS.1770 for the channels of a layout (the LFE counts nothing, surrounds 1.41) — for a beep that
 *  is as loud as the file. */
function channelWeight(p: Probe) {
  const ch = p.channels || 1;
  if (ch === 1) return 2; // as heard on two speakers (dual mono)
  if (ch === 2) return 2;
  const surr = /^(5\.1|5\.0|6\.1|7\.1)/.test(p.layout) || ch >= 5 ? (ch >= 8 ? 4 : 2) : 0, lfe = /\.1/.test(p.layout) ? 1 : 0;
  return ch - lfe - surr + surr * 1.41;
}
/** A job on the first sound: a video's picture copied (its container kept where common), a sound file in its own kind. */
function soundJob(c: JobCtx, base: string, af: string, ch: number, ly = '', note?: string, extra: string[] = []): Built {
  if (!c.p.video) { const [ext, enc] = audioOut(base, ch, ly); return { args: ['-i', c.in1, '-map', '0:a:0', '-af', af, ...enc, ...extra, `out.${ext}`], outputs: [`out.${ext}`], note }; }
  const ext = videoOutExt(base);
  return { args: ['-i', c.in1, '-map', '0:V:0', '-map', '0:a:0', '-c:v', 'copy', '-af', af, ...reAudioFor(ext, ch, ly), ...extra, `out.${ext}`], outputs: [`out.${ext}`], note };
}
/** Ten notches at the mains frequency (as found) and its overtones, 3 + 0.3·k Hz wide: the hum 50 dB down once they
 *  have settled (half a second), speech within 0.4 dB of its level (docs/BUGHUNT.md, "Mains hum"). */
export const humNotches = (f0: number) => Array.from({ length: 10 }, (_, i) => `bandreject=f=${fmtS(f0 * (i + 1))}:width_type=h:width=${fmtS(3 + 0.3 * (i + 1))}`).join(',');
/** The sound effects (the chain, and what the picture does: 'slowed' slows it with the sound). */
const SFX: Record<string, { af: (rate: number) => string; stereo?: boolean; slow?: number; name: string }> = {
  '8d': { name: '8D (the sound circling the head)', stereo: true, af: () => 'apulsator=hz=0.125:amount=0.85' },
  slowed: { name: 'Slowed + reverb', slow: 0.85, af: (r) => `asetrate=${Math.round(r * 0.85)},aresample=${r},aecho=0.8:0.85:43|71|113:0.35|0.25|0.15` },
  bass: { name: 'Bass boost', af: () => 'bass=g=9:f=100:width_type=q:width=0.7' },
  phone: { name: 'Telephone voice', af: () => 'highpass=f=300,highpass=f=300,lowpass=f=3400,lowpass=f=3400,acrusher=bits=10:mode=log:aa=1:mix=0.25' },
  radio: { name: 'Old radio', af: () => 'highpass=f=250,highpass=f=250,lowpass=f=4500,lowpass=f=4500,acrusher=bits=12:mode=log:aa=1:mix=0.4' },
  echo: { name: 'Echo', af: () => 'aecho=0.8:0.8:350|700:0.35|0.18' },
};
/** The sticker's tries, best first: [pictures a second, WebP quality]. WhatsApp takes an animated sticker of 512 × 512 up to
 *  500 KB and 10 s (its sticker guidelines). */
const STICKER_TRIES: Array<[number, number]> = [[15, 75], [15, 55], [12, 45], [10, 35], [8, 25]];
export const STICKER_BYTES = 500_000;
/** Smooth slow motion's work here, in seconds: minterpolate made about 2.6 million output pixels a second in ffmpeg.wasm
 *  (Node, one core; 3 s of 640 × 360 at 25 fps, twice as slow, in 13 s) — 2 million counted for a browser. */
export const slowmoSeconds = (p: Probe, x: number) => Math.round(((p.w || 1280) * (p.h || 720) * (p.fps || 30) * x * (p.dur || 0)) / 2.0e6);

/** The FFmpeg arguments for a job. Throws a sentence when the job cannot be done with these files or settings. */
export function buildJob(job: Job, o: Record<string, any>, c: JobCtx): Built {
  const p = c.p, I = ['-i', c.in1], isAudio = !p.video;
  const base = c.ext || 'mp4';
  switch (job) {
    // ---------------------------------------------------------------- convert and extract
    case 'convert': {
      const f = o.fmt, out = `out.${f}`, ch = p.channels, ly = p.layout;
      const enc: Record<string, string[]> = {
        mp4: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', ...aacArgs(160, ch, ly), '-movflags', '+faststart'],
        mov: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', ...aacArgs(160, ch, ly)],
        // VP8: libvpx-vp9 and libx265 wait forever for worker threads in this single-threaded core
        webm: ['-c:v', 'libvpx', '-b:v', '1M', '-crf', '10', '-deadline', 'realtime', '-cpu-used', '8', ...opusArgs(128, ch, ly)],
        mkv: ['-c', 'copy'], mp3: ['-vn', '-c:a', 'libmp3lame', '-q:a', '2'], m4a: ['-vn', ...aacArgs(192, ch, ly)], wav: ['-vn', '-c:a', 'pcm_s16le'],
        flac: ['-vn', '-c:a', 'flac'], ogg: ['-vn', ...opusArgs(128, ch, ly)],
        gif: ['-vf', 'fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0'],
      };
      return { args: [...I, ...enc[f], out], outputs: [out] };
    }
    case 'audio': {
      needAudio(p);
      if (o.aud === 'copy') { const out = `audio.${keptAudioExt(p)}`; return { args: [...I, '-vn', '-c:a', 'copy', out], outputs: [out] }; }
      // to-do #22: MP3 (with its quality), WAV, FLAC, OGG (Opus) — the sound at its own level (to-do #23)
      const enc: Record<string, string[]> = { mp3: mp3Args(o.mp3q), wav: ['-c:a', 'pcm_s16le'], flac: ['-c:a', 'flac'], ogg: opusArgs(128, p.channels, p.layout) };
      if (!enc[o.aud]) throw new Error(`"${o.aud}" is not a sound format here — choose MP3, WAV, FLAC or OGG.`);
      const out = `audio.${o.aud}`;
      return { args: [...I, '-vn', ...enc[o.aud], out], outputs: [out] };
    }
    case 'mute': { needVideo(p); const out = `out.${base}`; return { args: [...I, '-c:v', 'copy', '-an', out], outputs: [out] }; }
    case 'thumb': {
      needVideo(p);
      const t = secs(o.thumbAt);
      if (!Number.isFinite(t)) throw new Error('The moment is a time — seconds (12.5) or minutes:seconds (1:30).');
      if (p.dur && t >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long.`);
      return { args: ['-ss', fmtS(t), ...I, '-frames:v', '1', 'thumb.png'], outputs: ['thumb.png'], jpeg: o.thumbFmt === 'jpg' };
    }
    case 'frames': needVideo(p); return { args: [...I, '-vf', `fps=${o.frameFps}`, 'frame-%04d.png'], outputs: [], pattern: /^frame-\d{4}\.png$/, zip: 'frames', jpeg: o.frameFmt === 'jpg' };
    case 'sheet': {
      needVideo(p); needDur(p);
      const [cols, rows] = String(o.sheetGrid).split('x').map(Number), n = cols * rows;
      // n frames evenly over the video (fps = n / length), each 320 px wide, on a white sheet
      return { args: [...I, '-vf', `fps=${n}/${fmtS(p.dur)},scale=320:-2,tile=${cols}x${rows}:padding=6:margin=6:color=white`, '-frames:v', '1', 'sheet.png'], outputs: ['sheet.png'], jpeg: true };
    }
    case 'gif': needVideo(p); return { args: [...I, '-vf', `fps=${o.gifFps},scale=${o.gifW}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`, '-loop', '0', 'out.gif'], outputs: ['out.gif'] };
    case 'audio2mp4': {
      needAudio(p);
      const aac = aacArgs(192, p.channels, p.layout);
      if (o.a2m === 'm4a') return { args: [...I, '-vn', ...aac, 'out.m4a'], outputs: ['out.m4a'] };
      if (o.a2m === 'still') {
        if (!c.in2) return { args: [...I, '-f', 'lavfi', '-i', 'color=c=0x1e1b4b:s=1280x720:r=2', '-map', '1:v', '-map', '0:a', '-c:v', 'libx264', '-tune', 'stillimage', '-pix_fmt', 'yuv420p', ...aac, ...(p.dur ? ['-t', String(p.dur)] : ['-shortest']), 'out.mp4'], outputs: ['out.mp4'] };
        // -t (not -shortest): FFmpeg 5.1 keeps a looped picture going past the end of the sound with -shortest
        return { args: ['-loop', '1', '-framerate', '2', '-i', c.in2, ...I, '-map', '0:v', '-map', '1:a', '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p', '-c:v', 'libx264', '-tune', 'stillimage', ...aac, ...(p.dur ? ['-t', String(p.dur)] : ['-shortest']), 'out.mp4'], outputs: ['out.mp4'] };
      }
      return { args: [...I, '-filter_complex', '[0:a]showwaves=s=1280x720:mode=cline:rate=25:colors=0x818cf8,format=yuv420p[v]', '-map', '[v]', '-map', '0:a', '-c:v', 'libx264', '-preset', 'veryfast', ...aac, 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- cut and join
    case 'trim': {
      const out = `out.${base}`, s0 = o.start === '' ? 0 : secs(o.start), s1 = o.end ? secs(o.end) : NaN;
      if (!Number.isFinite(s0)) throw new Error('The start is a time — seconds (12.5) or minutes:seconds (1:30).');
      if (o.end && !Number.isFinite(s1)) throw new Error('The end is a time — seconds (12.5) or minutes:seconds (1:30).');
      if (o.end && !(s1 > s0)) throw new Error('The end must be after the start.');
      if (p.dur && s0 >= p.dur) throw new Error(`The file is only ${fmtS(p.dur)} s long.`);
      const ss = ['-ss', fmtS(s0)], dur = o.end ? ['-t', fmtS(s1 - s0)] : [];
      if (!o.exact) return { args: [...ss, ...I, ...dur, '-c', 'copy', out], outputs: [out] }; // the MP4 edit list starts playback at the cut
      // exact: re-encoded — the sound with its own encoder (the container's default was AAC at 128 kb/s for any number
      // of channels, or libopus, which this build cannot run in stereo); a WebM's picture as H.264 into an MP4
      if (isAudio) { const [ext, enc] = audioOut(base, p.channels, p.layout); return { args: [...I, ...ss, ...dur, ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      const vout = /^(mp4|mov|m4v|mkv)$/.test(base) ? out : 'out.mp4';
      return { args: [...I, ...ss, ...dur, ...X264(20), ...(p.audio ? aacArgs(160, p.channels, p.layout) : []), vout], outputs: [vout] };
    }
    case 'cutout': {
      needDur(p);
      const a = secs(o.cutFrom), b = secs(o.cutTo);
      if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error('"From" and "to" are times — seconds (12.5) or minutes:seconds (1:30).');
      if (!(b > a)) throw new Error('"To" must be after "from".');
      if (a >= p.dur) throw new Error(`The file is only ${fmtS(p.dur)} s long.`);
      if (a <= 0 && b >= p.dur) throw new Error('That is the whole file — nothing would be left.');
      const parts: Array<[string, string]> = [];
      if (a > 0) parts.push([`trim=end=${fmtS(a)}`, `atrim=end=${fmtS(a)}`]);
      if (b < p.dur) parts.push([`trim=start=${fmtS(b)}`, `atrim=start=${fmtS(b)}`]);
      const f: string[] = [];
      parts.forEach(([vt, at], i) => {
        if (p.video) f.push(`[0:v]${vt},setpts=PTS-STARTPTS[v${i}]`);
        if (p.audio) f.push(`[0:a]${at},asetpts=PTS-STARTPTS[a${i}]`);
      });
      const pads = parts.map((_, i) => `${p.video ? `[v${i}]` : ''}${p.audio ? `[a${i}]` : ''}`).join('');
      f.push(`${pads}concat=n=${parts.length}:v=${p.video ? 1 : 0}:a=${p.audio ? 1 : 0}${p.video ? '[v]' : ''}${p.audio ? '[a]' : ''}`);
      const maps = [...(p.video ? ['-map', '[v]'] : []), ...(p.audio ? ['-map', '[a]'] : [])];
      if (isAudio) { const [ext, enc] = audioOut(base, p.channels, p.layout); return { args: [...I, '-filter_complex', f.join(';'), ...maps, ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      return { args: [...I, '-filter_complex', f.join(';'), ...maps, ...X264(20), ...(p.audio ? aacArgs(160, p.channels, p.layout) : []), 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'join': {
      const ins = c.ins || [c.in1], ps = c.ps || [p];
      if (ins.length < 2) throw new Error('Add at least one more clip to join.');
      const videos = ps.filter((x) => x.video).length;
      if (videos && videos < ps.length) throw new Error('Join videos with videos, or sound files with sound files — not both.');
      if (o.joinFast) {
        const a = ps[0];
        const same = ps.every((x) => x.vcodec === a.vcodec && x.w === a.w && x.h === a.h && x.acodec === a.acodec && x.audio === a.audio);
        if (!same) throw new Error('The clips differ in size or format, so they cannot be joined without re-encoding — turn off "Fast".');
        const out = `out.${base}`;
        return { args: ['-f', 'concat', '-safe', '0', '-i', '/work/list.txt', '-c', 'copy', out], outputs: [out], writes: [['/work/list.txt', ins.map((n) => `file '/in/${n}'`).join('\n') + '\n']] };
      }
      const anyAudio = ps.some((x) => x.audio);
      // the sound of the joined file: mono when every clip with sound is mono, 5.1 or 7.1 when all are, else stereo —
      // a mono clip on both sides at full level (FFmpeg's own upmix put it 3 dB lower: the "quieter" joins)
      const counts = [...new Set(ps.filter((x) => x.audio).map((x) => x.channels || 2))];
      const outCh = counts.length === 1 && [1, 2, 6, 8].includes(counts[0]) ? counts[0] : 2;
      const outLy = ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[outCh];
      const args: string[] = ins.flatMap((n) => ['-i', n]);
      const f: string[] = [];
      let extra = ins.length;
      const audioSrc = ps.map((x) => {
        if (!anyAudio || x.audio) return null;
        if (!(x.dur > 0)) throw new Error('A clip without sound must have a known length to be joined with clips that have sound.');
        args.push('-f', 'lavfi', '-t', fmtS(x.dur), '-i', `anullsrc=r=48000:cl=${outLy}`); // silence where a clip has no sound
        return extra++;
      });
      if (videos) {
        const W = even(ps[0].w || 1280), H = even(ps[0].h || 720);
        ps.forEach((_, i) => f.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p[v${i}]`));
      }
      if (anyAudio) ps.forEach((x, i) => f.push(`[${audioSrc[i] ?? i}:a]${x.audio ? upmix(x.channels, outLy) : ''}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${outLy}[a${i}]`));
      f.push(`${ps.map((_, i) => `${videos ? `[v${i}]` : ''}${anyAudio ? `[a${i}]` : ''}`).join('')}concat=n=${ps.length}:v=${videos ? 1 : 0}:a=${anyAudio ? 1 : 0}${videos ? '[v]' : ''}${anyAudio ? '[a]' : ''}`);
      const maps = [...(videos ? ['-map', '[v]'] : []), ...(anyAudio ? ['-map', '[a]'] : [])];
      if (!videos) { const [ext, enc] = audioOut(base, outCh); return { args: [...args, '-filter_complex', f.join(';'), ...maps, ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      return { args: [...args, '-filter_complex', f.join(';'), ...maps, ...X264(21), ...(anyAudio ? aacArgs(160, outCh) : []), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'split': {
      let t: number;
      if (o.splitBy === 'parts') { needDur(p); t = p.dur / +o.splitParts; }
      else { t = +o.splitSec; if (p.dur && t >= p.dur) throw new Error(`The file is only ${fmtS(p.dur)} s long — choose shorter parts.`); }
      if (o.splitExact && p.video) {
        return {
          args: [...I, '-map', '0:V:0', ...(p.audio ? ['-map', '0:a:0'] : ['-an']), ...X264(20), '-sc_threshold', '0', '-force_key_frames', `expr:gte(t,n_forced*${fmtS(t)})`, ...(p.audio ? aacArgs(160, p.channels, p.layout) : []), '-f', 'segment', '-segment_time', fmtS(t), '-reset_timestamps', '1', 'part-%03d.mp4'],
          outputs: [], pattern: /^part-\d{3}\.mp4$/, zip: 'parts', note: `Exact ${fmtS(t)} s parts (re-encoded with forced keyframes)`,
        };
      }
      return { args: [...I, '-map', '0:v?', '-map', '0:a?', '-c', 'copy', '-f', 'segment', '-segment_time', fmtS(t), '-reset_timestamps', '1', `part-%03d.${base}`], outputs: [], pattern: new RegExp(`^part-\\d{3}\\.${base}$`), zip: 'parts' };
    }
    case 'loop': {
      if (o.loopKind === 'boomerang') {
        needVideo(p);
        const max = maxReverseSeconds(p);
        if (p.dur > max / 2) throw new Error(`A boomerang keeps every frame in memory: a ${p.w}×${p.h} video can be up to about ${Math.floor(max / 2)} s here — trim it first (this one is ${fmtS(p.dur)} s).`);
        return { args: [...I, '-filter_complex', '[0:v]split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0,format=yuv420p[v]', '-map', '[v]', '-an', ...X264(20), 'out.mp4'], outputs: ['out.mp4'] };
      }
      const n = +o.loopKind, out = `out.${base}`;
      return { args: ['-stream_loop', String(n - 1), ...I, '-c', 'copy', out], outputs: [out] };
    }
    case 'reverse': {
      if (isAudio) { needAudio(p); const [ext, enc] = audioOut(base, p.channels, p.layout); return { args: [...I, '-af', 'areverse', ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      const max = maxReverseSeconds(p);
      if (p.dur > max) throw new Error(`Reversing keeps every frame in memory: a ${p.w}×${p.h} video can be reversed up to about ${max} s here — trim it first (this one is ${fmtS(p.dur)} s).`);
      return { args: [...I, '-vf', 'reverse', ...(p.audio ? ['-af', 'areverse'] : []), ...X264(20), ...(p.audio ? aacArgs(160, p.channels, p.layout) : []), 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- size and shape
    case 'compress': needVideo(p); return { args: [...I, '-c:v', 'libx264', '-preset', o.speedPreset, '-crf', String(o.crf), '-pix_fmt', 'yuv420p', ...aacArgs(128, p.channels, p.layout), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    case 'resize': needVideo(p); return { args: [...I, '-vf', `scale=-2:${o.height}:flags=lanczos,setsar=1`, ...X264(23), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    case 'fps': needVideo(p); return { args: [...I, '-vf', `fps=${o.fps}`, ...X264(23), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    case 'rotate': {
      needVideo(p);
      const vf: Record<string, string> = { cw: 'transpose=1', ccw: 'transpose=2', '180': 'transpose=1,transpose=1', h: 'hflip', v: 'vflip' };
      return { args: [...I, '-vf', vf[o.rot], ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'crop': {
      needVideo(p);
      const [a, b] = String(o.crop).split(':').map(Number);
      return { args: [...I, '-vf', `crop='min(iw,ih*${a}/${b})':'min(ih,iw*${b}/${a})'`, ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'fit': {
      needVideo(p);
      const [tw, th] = ({ '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [720, 720], '4:5': [720, 900] } as Record<string, number[]>)[o.fitShape];
      const fc = o.fitBg === 'blur'
        ? `[0:v]split=2[a][b];[a]scale=${tw}:${th}:force_original_aspect_ratio=increase,crop=${tw}:${th},boxblur=20:2[bg];[b]scale=${tw}:${th}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p[v]`
        : `[0:v]scale=${tw}:${th}:force_original_aspect_ratio=decrease,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2:color=${o.fitBg},setsar=1,format=yuv420p[v]`;
      return { args: [...I, '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', ...X264(21), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- picture
    case 'colours': {
      needVideo(p);
      const b = +o.bright, ct = +o.contrast, s = o.bw ? 0 : +o.sat;
      if (!o.bw && b === 0 && ct === 100 && s === 100) throw new Error('Move a slider or choose black and white first — this would change nothing.');
      return { args: [...I, '-vf', `eq=brightness=${fmtS(b / 100)}:contrast=${fmtS(ct / 100)}:saturation=${fmtS(s / 100)}`, ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'stabilise': needVideo(p); return { args: [...I, '-vf', 'deshake', ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    case 'denoise': {
      needVideo(p);
      const v = ({ light: '2:1.5:3:2.25', medium: '4:3:6:4.5', strong: '8:6:12:9' } as Record<string, string>)[o.denoise];
      return { args: [...I, '-vf', `hqdn3d=${v}`, ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'deinterlace': needVideo(p); return { args: [...I, '-vf', 'bwdif=mode=send_frame:parity=auto:deint=all', ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    case 'fade': {
      needDur(p);
      const d = +o.fadeLen, inn = o.fadeWhich !== 'out', out = o.fadeWhich !== 'in';
      if ((inn && out ? 2 * d : d) > p.dur) throw new Error(`The file is only ${fmtS(p.dur)} s long — choose shorter fades.`);
      const st = fmtS(p.dur - d);
      const vf = [inn && `fade=t=in:st=0:d=${d}`, out && `fade=t=out:st=${st}:d=${d}`].filter(Boolean).join(',');
      const af = [inn && `afade=t=in:st=0:d=${d}`, out && `afade=t=out:st=${st}:d=${d}`].filter(Boolean).join(',');
      if (isAudio) { needAudio(p); const [ext, enc] = audioOut(base, p.channels, p.layout); return { args: [...I, '-af', af, ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      return { args: [...I, '-vf', vf, ...(p.audio ? ['-af', af, ...aacArgs(160, p.channels, p.layout)] : []), ...X264(20), 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'text': {
      needVideo(p);
      if (!String(o.text).trim()) throw new Error('Type the text to put on the video.');
      const ass = assFor(o.text, { pos: o.textPos, size: o.textSize, colour: o.textColour, box: !!o.textBox }, p.w, p.h);
      return { args: [...I, '-vf', 'ass=filename=/work/text.ass:fontsdir=/fonts', ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'], writes: [['/work/text.ass', ass]], fonts: true };
    }
    case 'logo': {
      needVideo(p);
      if (!c.in2) throw new Error('Choose the logo picture.');
      const lw = even(((p.w || 1280) * +o.logoSize) / 100), m = Math.round((p.w || 1280) * 0.03);
      const fc = `[1:v]scale=${lw}:-1,format=rgba,colorchannelmixer=aa=${fmtS(+o.logoOpacity / 100)}[l];[0:v][l]overlay=${CORNER[o.logoPos](m)}:format=auto,format=yuv420p[v]`;
      return { args: [...I, '-i', c.in2, '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'pip': {
      needVideo(p);
      if (!c.in2) throw new Error('Choose the small video (or a picture).');
      const pw = even(((p.w || 1280) * +o.pipSize) / 100), m = Math.round((p.w || 1280) * 0.03);
      const fc = `[1:v]scale=${pw}:-2[p];[0:v][p]overlay=${CORNER[o.pipPos](m)}:eof_action=pass,format=yuv420p[v]`;
      return { args: [...I, '-i', c.in2, '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', ...X264(21), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- speed
    case 'speed': {
      const x = +o.speed, at: string[] = []; let r = x;
      while (r > 2) { at.push('atempo=2'); r /= 2; } while (r < 0.5) { at.push('atempo=0.5'); r /= 0.5; } at.push(`atempo=${+r.toFixed(4)}`);
      if (isAudio) { needAudio(p); const [ext, enc] = audioOut(base === 'mp3' ? 'mp3' : 'm4a', p.channels, p.layout); return { args: [...I, '-af', at.join(','), ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      if (!p.audio) return { args: [...I, '-vf', `setpts=PTS/${x}`, ...X264(21), 'out.mp4'], outputs: ['out.mp4'] };
      return { args: [...I, '-filter_complex', `[0:v]setpts=PTS/${x}[v];[0:a]${at.join(',')}[a]`, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', ...aacArgs(160, p.channels, p.layout), 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'timelapse': {
      needVideo(p);
      const x = +o.tlx;
      if (p.dur && p.dur / x < 0.5) throw new Error(`At ${x}× this ${fmtS(p.dur)} s video would last under half a second — choose a slower speed.`);
      return { args: [...I, '-vf', `setpts=PTS/${x},fps=30`, '-an', ...X264(21), 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- sound
    case 'volume': {
      needAudio(p);
      const af = `volume=${o.vol}`;
      if (isAudio) { const [ext, enc] = audioOut(base, p.channels, p.layout); return { args: [...I, '-af', af, ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      const ext = videoOutExt(base);
      return { args: [...I, '-af', af, '-c:v', 'copy', ...reAudioFor(ext, p.channels, p.layout), `out.${ext}`], outputs: [`out.${ext}`] };
    }
    case 'loudnorm': {
      needAudio(p);
      const targetI = num(o.lnTarget ?? '-16'), targetTP = num(o.lnPeak ?? '-1.5');
      if (!(targetI >= -36 && targetI <= -5)) throw new Error('Loudness target must be between −36 and −5 LUFS.');
      if (!(targetTP >= -9 && targetTP <= 0)) throw new Error('True peak limit must be between −9 and 0 dBTP.');
      return {
        args: [...I, '-map', '0:a:0', '-af', `loudnorm=I=${fmtS(targetI)}:TP=${fmtS(targetTP)}:LRA=11:print_format=json`, '-f', 'null', '-'], outputs: [],
        preview: soundJob(c, base, `loudnorm=I=${fmtS(targetI)}:TP=${fmtS(targetTP)}:LRA=11:measured_I=MEASURED:linear=true`, p.channels, p.layout, undefined, ['-ar', '48000']).args,
        then: (log) => {
          const m = parseLoudnorm(log), okM = !!(m && Number.isFinite(m.i) && m.i > -70 && Number.isFinite(m.tp) && Number.isFinite(m.thresh) && Number.isFinite(m.offset));
          if (!okM) throw new Error('The sound is silent — nothing to normalise.');
          return soundJob(c, base, loudnormPass2(m!, targetI, targetTP, 11), p.channels, p.layout,
            `Normalised to ${minus(targetI, 0)} LUFS (true peak ${minus(targetTP)} dBTP; was ${minus(m!.i)} LUFS, peak ${minus(m!.tp)} dBTP)`, ['-ar', '48000']);
        },
      };
    }
    case 'voicepolish': {
      needAudio(p);
      const parts = ['highpass=f=80'];
      const dn = ({ light: 'afftdn=nf=-30', medium: 'afftdn=nf=-25', strong: 'afftdn=nf=-20' } as Record<string, string>)[o.vpDenoise];
      if (dn) parts.push(dn);
      if (o.vpDeess) parts.push('deesser=i=0.4:m=0.5:f=0.5:s=o');
      const cp = ({ light: 'acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180:makeup=2', medium: 'acompressor=threshold=-18dB:ratio=4:attack=10:release=150:makeup=3', strong: 'acompressor=threshold=-16dB:ratio=6:attack=8:release=120:makeup=4' } as Record<string, string>)[o.vpComp];
      if (cp) parts.push(cp);
      const chain = parts.join(',');
      if (o.vpTarget === 'none') return soundJob(c, base, chain, p.channels, p.layout, `Voice polished${p.video ? ' (video copied untouched)' : ''}`);
      const targetI = num(o.vpTarget ?? '-16'), targetTP = -1.5;
      if (!(targetI >= -36 && targetI <= -5)) throw new Error('Loudness target must be between −36 and −5 LUFS.');
      return {
        args: [...I, '-map', '0:a:0', '-af', `${chain},loudnorm=I=${fmtS(targetI)}:TP=${fmtS(targetTP)}:LRA=11:print_format=json`, '-f', 'null', '-'], outputs: [],
        preview: soundJob(c, base, `${chain},loudnorm=I=${fmtS(targetI)}:TP=${fmtS(targetTP)}:LRA=11:measured_I=MEASURED:linear=true`, p.channels, p.layout, undefined, ['-ar', '48000']).args,
        then: (log) => {
          const m = parseLoudnorm(log), okM = !!(m && Number.isFinite(m.i) && m.i > -70 && Number.isFinite(m.tp) && Number.isFinite(m.thresh) && Number.isFinite(m.offset));
          if (!okM) return soundJob(c, base, chain, p.channels, p.layout, `Voice cleaned${p.video ? ' (video copied)' : ''}; sound was silent — loudness left unchanged`);
          return soundJob(c, base, `${chain},${loudnormPass2(m!, targetI, targetTP, 11)}`, p.channels, p.layout,
            `Voice polished${p.video ? ' (video copied)' : ''} and normalised to ${minus(targetI, 0)} LUFS (was ${minus(m!.i)} LUFS)`, ['-ar', '48000']);
        },
      };
    }
    case 'duck': {
      needAudio(p);
      if (!c.in2) throw new Error('Choose the background music to duck under the voice.');
      if (c.p2 && !c.p2.audio) throw new Error('The background music file has no sound.');
      const musicPct = num(o.dkMusic), rel = num(o.dkRelease);
      if (!(musicPct >= 5 && musicPct <= 100)) throw new Error('Music level must be between 5 % and 100 %.');
      if (!(rel >= 50 && rel <= 2000)) throw new Error('Release time must be between 50 ms and 2000 ms.');
      const dp = ({ light: { th: 0.03, ratio: 4, att: 25 }, medium: { th: 0.02, ratio: 8, att: 20 }, strong: { th: 0.015, ratio: 16, att: 15 } } as Record<string, { th: number; ratio: number; att: number }>)[o.dkDepth] ?? { th: 0.02, ratio: 8, att: 20 };
      const m = c.p2?.channels || 2, outCh = p.channels === 1 && m === 1 ? 1 : p.channels > 2 && [6, 8].includes(p.channels) ? p.channels : 2;
      const ly = ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[outCh];
      // Trim looped music to voice duration before sidechaincompress so it terminates cleanly even when music loops infinitely
      const fc = [
        `[0:a:0]${upmix(p.channels, ly)}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${ly},asplit=2[v1][v2]`,
        `[1:a:0]${p.dur ? `atrim=end=${fmtS(p.dur)},asetpts=PTS-STARTPTS,` : ''}volume=${fmtS(musicPct / 100)},${upmix(m, ly)}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${ly}[m]`,
        `[m][v2]sidechaincompress=threshold=${dp.th}:ratio=${dp.ratio}:attack=${dp.att}:release=${fmtS(rel)}:makeup=1[d]`,
        '[v1][d]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.97:level=false:latency=true[a]',
      ].join(';');
      const note = `Music at ${Math.round(musicPct)} % auto-ducked (${o.dkDepth}, ${Math.round(rel)} ms release) under voice`;
      if (isAudio) { const [ext, enc] = audioOut(base, outCh); return { args: [...I, '-stream_loop', '-1', '-i', c.in2, '-filter_complex', fc, '-map', '[a]', ...enc, `out.${ext}`], outputs: [`out.${ext}`], note }; }
      const ext = videoOutExt(base);
      return { args: [...I, '-stream_loop', '-1', '-i', c.in2, '-filter_complex', fc, '-map', '0:V:0', '-map', '[a]', '-c:v', 'copy', ...reAudioFor(ext, outCh, ly), `out.${ext}`], outputs: [`out.${ext}`], note };
    }
    case 'silence': {
      needAudio(p);
      const L = `${o.silLevel}dB`;
      const af = o.silWhere === 'ends'
        ? `silenceremove=start_periods=1:start_threshold=${L}:start_silence=0.1,areverse,silenceremove=start_periods=1:start_threshold=${L}:start_silence=0.1,areverse`
        : `silenceremove=start_periods=1:start_threshold=${L}:start_silence=0.1:stop_periods=-1:stop_duration=${o.silMin}:stop_threshold=${L}:stop_silence=0.25`;
      const [ext, enc] = audioOut(isAudio ? base : 'm4a', p.channels, p.layout);
      return { args: [...I, '-vn', '-af', af, ...enc, `out.${ext}`], outputs: [`out.${ext}`] };
    }
    case 'merge': {
      if (!c.in2) throw new Error('Choose the audio file to add.');
      if (c.p2 && !c.p2.audio) throw new Error('The second file has no sound.');
      if (o.mergeMode === 'mix') {
        if (!p.audio) throw new Error('This file has no sound to put the music under — choose "Replace the sound".');
        // both brought to one layout before they are mixed — the file's own (mono when both are mono), a mono one on both
        // sides at full level (amix took FFmpeg's upmix: a mono voice under stereo music came out 3 dB lower)
        const m = c.p2?.channels || 2, outCh = p.channels === 1 && m === 1 ? 1 : p.channels > 2 && [6, 8].includes(p.channels) ? p.channels : 2;
        const ly = ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[outCh];
        const fc = `[0:a]${upmix(p.channels, ly)}aformat=channel_layouts=${ly}[s];[1:a]volume=${fmtS(+o.musicVol / 100)},${upmix(m, ly)}aformat=channel_layouts=${ly}[m];[s][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`;
        if (isAudio) { const [ext, enc] = audioOut(base, outCh); return { args: [...I, '-stream_loop', '-1', '-i', c.in2, '-filter_complex', fc, '-map', '[a]', ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
        return { args: [...I, '-stream_loop', '-1', '-i', c.in2, '-filter_complex', fc, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', ...aacArgs(192, outCh), 'out.mp4'], outputs: ['out.mp4'] };
      }
      needVideo(p);
      return { args: [...I, '-i', c.in2, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', ...aacArgs(192, c.p2?.channels || 2, c.p2?.layout || ''), '-shortest', 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'sound': {
      needAudio(p);
      const want = o.channels === 'keep' ? 0 : +o.channels, from = p.channels, ar = o.rate === 'keep' ? [] : ['-ar', o.rate];
      // stereo: a mono sound on both sides at full level (FFmpeg's -ac 2 put it 3 dB lower on each), more channels mixed
      // down as players do (-ac 2); mono: the average of the two sides
      const ch = !want || want === from ? [] : want === 1 ? ['-af', toMono(from)] : from === 1 ? ['-af', 'pan=stereo|c0=c0|c1=c0'] : ['-ac', '2'];
      if (!ch.length && !ar.length) throw new Error(want ? `The sound is already ${want === 1 ? 'mono' : 'stereo'} — choose the other, or a sample rate.` : 'Choose mono or stereo, or a sample rate — this would change nothing.');
      const outCh = want || from, ly = want ? '' : p.layout;
      if (isAudio) { const [ext, enc] = audioOut(base, outCh, ly); return { args: [...I, ...ch, ...ar, ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      const ext = videoOutExt(base);
      return { args: [...I, '-c:v', 'copy', ...ch, ...ar, ...reAudioFor(ext, outCh, ly), `out.${ext}`], outputs: [`out.${ext}`] };
    }
    // ---------------------------------------------------------------- subtitles
    case 'subBurn': {
      needVideo(p);
      let vf: string;
      if (c.in2) {
        if (!SUB_EXT.test(c.ext2 || '')) throw new Error('The subtitle file must be .srt, .vtt, .ass or .ssa.');
        // this FFmpeg has no system fonts: subtitles that name another font (Arial, an .ass file's own) would draw nothing
        vf = `subtitles=filename=/in/${c.in2}:fontsdir=/fonts:force_style='${/^(srt|vtt)$/.test(c.ext2!) ? 'FontName=Noto Sans,FontSize=20,Outline=2' : 'FontName=Noto Sans'}'`;
      } else {
        if (!p.subs) throw new Error('Choose a subtitle file (.srt, .vtt, .ass) — this video has no subtitle track of its own.');
        if (BITMAP_SUBS.test(p.scodec)) throw new Error('This video\'s subtitles are pictures (DVD / Blu-ray), which this build cannot burn in — choose a subtitle file.');
        vf = `subtitles=filename=/in/${c.in1}:si=0:fontsdir=/fonts:force_style='${/^(ass|ssa)$/.test(p.scodec) ? 'FontName=Noto Sans' : 'FontName=Noto Sans,FontSize=20,Outline=2'}'`;
      }
      return { args: [...I, '-vf', vf, ...X264(20), ...ACOPY(p), 'out.mp4'], outputs: ['out.mp4'], fonts: true };
    }
    case 'subAdd': {
      needVideo(p);
      if (!c.in2) throw new Error('Choose the subtitle file (.srt, .vtt, .ass).');
      if (!SUB_EXT.test(c.ext2 || '')) throw new Error('The subtitle file must be .srt, .vtt, .ass or .ssa.');
      const mkv = base === 'mkv', out = mkv ? 'out.mkv' : 'out.mp4';
      return { args: [...I, '-i', c.in2, '-map', '0:v', '-map', '0:a?', '-map', '1:0', '-c:v', 'copy', ...(mkv ? ['-c:a', 'copy'] : ACOPY(p)), '-c:s', mkv ? (/^(ass|ssa)$/.test(c.ext2!) ? 'ass' : 'srt') : 'mov_text', '-metadata:s:s:0', `language=${o.subLang}`, out], outputs: [out] };
    }
    case 'subExtract': {
      if (!p.subs) throw new Error('This file has no subtitle track.');
      if (BITMAP_SUBS.test(p.scodec)) throw new Error('These subtitles are pictures (DVD / Blu-ray) — they cannot be saved as text.');
      const codec = ({ srt: 'srt', vtt: 'webvtt', ass: 'ass' } as Record<string, string>)[o.subFmt];
      return { args: [...I, '-map', '0:s:0', '-c:s', codec, `subtitles.${o.subFmt}`], outputs: [`subtitles.${o.subFmt}`] };
    }
    // ================================================================ to-do #32: 22 jobs on the same FFmpeg
    // ---------------------------------------------------------------- convert and extract
    case 'remux': {
      if (/^(mp4|m4v)$/.test(base)) throw new Error('This file is an MP4 already.');
      const plan = remuxPlan(p);
      return { args: [...I, ...plan.args, 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'scenes': {
      needVideo(p);
      const th = ({ low: 0.4, medium: 0.3, high: 0.2 } as Record<string, number>)[o.scSens] ?? 0.3;
      // the first picture, then one at every change of scene (a score of 0 – 1 for how different a frame is); showinfo
      // writes each picture's time in the log, which names the files
      return {
        args: [...I, '-map', '0:V:0', '-vf', `select='eq(n\\,0)+gt(scene\\,${th})',showinfo`, '-fps_mode', 'vfr', 'scene-%04d.png'],
        outputs: [], pattern: /^scene-\d{4}\.png$/, zip: 'scenes', jpeg: true,
        names: (made, log) => {
          const t = [...log.matchAll(/\[Parsed_showinfo_\d+ @ [^\]]*\] n:\s*\d+ pts:\s*-?\d+ pts_time:(-?[\d.]+)/g)].map((m) => +m[1]);
          return made.map((n, k) => (Number.isFinite(t[k]) ? `scene-${String(k + 1).padStart(3, '0')} (${clock(t[k]).replace(':', 'm')}s).png` : n));
        },
      };
    }
    case 'sticker': {
      needVideo(p);
      const s0 = o.stStart === '' ? 0 : secs(o.stStart), L = num(o.stLen);
      if (!Number.isFinite(s0)) throw new Error('The start is a time — seconds (12.5) or minutes:seconds (1:30).');
      if (!(L >= 0.5 && L <= 10)) throw new Error('A sticker lasts up to 10 seconds (WhatsApp\'s limit) — choose 0.5 to 10.');
      if (p.dur && s0 >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long.`);
      const len = p.dur ? Math.min(L, p.dur - s0) : L;
      const tryAt = (k: number): Built => {
        const [fps, q] = STICKER_TRIES[k];
        const fit = o.stFill === 'fit'
          ? `fps=${fps},scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`
          : `fps=${fps},scale=512:512:force_original_aspect_ratio=increase,crop=512:512,setsar=1`;
        return {
          args: ['-ss', fmtS(s0), '-t', fmtS(len), ...I, '-map', '0:V:0', '-vf', fit, '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', String(q), '-compression_level', '4', '-loop', '0', '-an', 'sticker.webp'],
          outputs: ['sticker.webp'], note: `${fmtS(len)} s, ${fps} pictures a second, quality ${q} of 100`,
          next: (bytes) => (bytes <= STICKER_BYTES ? null : k + 1 < STICKER_TRIES.length ? tryAt(k + 1)
            : `Even at the lowest quality the sticker is ${Math.round(bytes / 1000)} KB — WhatsApp takes up to 500 KB: make it shorter, or choose a calmer part.`),
        };
      };
      return tryAt(0);
    }
    // ---------------------------------------------------------------- cut and join
    case 'transitions': {
      const ins = c.ins || [c.in1], ps = c.ps || [p], T = num(o.xfLen);
      if (ins.length < 2) throw new Error('Add at least one more clip — a transition goes between two.');
      const videos = ps.filter((x) => x.video).length;
      if (videos && videos < ps.length) throw new Error('Join videos with videos, or sound files with sound files — not both.');
      ps.forEach((x, i) => {
        if (!(x.dur > 0)) throw new Error(`FFmpeg could not tell how long clip ${i + 1} is.`);
        if (x.dur <= T + 0.1) throw new Error(`The transition (${fmtS(T)} s) must be shorter than every clip — clip ${i + 1} is ${fmtS(x.dur)} s.`);
      });
      const anyAudio = ps.some((x) => x.audio);
      const counts = [...new Set(ps.filter((x) => x.audio).map((x) => x.channels || 2))];
      const outCh = counts.length === 1 && [1, 2, 6, 8].includes(counts[0]) ? counts[0] : 2;
      const outLy = ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[outCh];
      const args: string[] = ins.flatMap((n) => ['-i', n]), f: string[] = [];
      let extra = ins.length;
      const aSrc = ps.map((x) => { if (!anyAudio || x.audio) return null; args.push('-f', 'lavfi', '-t', fmtS(x.dur), '-i', `anullsrc=r=48000:cl=${outLy}`); return extra++; });
      // every clip exactly as long as FFmpeg says (the last picture held, silence after a shorter sound), so that each
      // transition starts where it should and picture and sound stay together
      if (videos) {
        const W = even(ps[0].w || 1280), H = even(ps[0].h || 720);
        ps.forEach((x, i) => f.push(`[${i}:V:0]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p,tpad=stop_mode=clone:stop_duration=${fmtS(T + 1)},trim=duration=${fmtS(x.dur)},setpts=PTS-STARTPTS[v${i}]`));
      }
      if (anyAudio) ps.forEach((x, i) => f.push(`[${aSrc[i] ?? i}:a:0]${x.audio ? upmix(x.channels, outLy) : ''}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${outLy},apad,atrim=duration=${fmtS(x.dur)},asetpts=PTS-STARTPTS[a${i}]`));
      let L = ps[0].dur, vl = 'v0', al = 'a0';
      for (let i = 1; i < ps.length; i++) {
        const last = i === ps.length - 1;
        if (videos) { f.push(`[${vl}][v${i}]xfade=transition=${o.xfType}:duration=${fmtS(T)}:offset=${fmtS(L - T)}[${last ? 'v' : `x${i}`}]`); vl = `x${i}`; }
        // equal power (quarter sines): two different sounds keep their loudness through the crossfade
        if (anyAudio) { f.push(`[${al}][a${i}]acrossfade=d=${fmtS(T)}:c1=qsin:c2=qsin[${last ? 'a' : `y${i}`}]`); al = `y${i}`; }
        L += ps[i].dur - T;
      }
      const maps = [...(videos ? ['-map', '[v]'] : []), ...(anyAudio ? ['-map', '[a]'] : [])];
      if (!videos) { const [ext, enc] = audioOut(base, outCh); return { args: [...args, '-filter_complex', f.join(';'), ...maps, ...enc, `out.${ext}`], outputs: [`out.${ext}`] }; }
      return { args: [...args, '-filter_complex', f.join(';'), ...maps, ...X264(21), ...(anyAudio ? aacArgs(160, outCh) : []), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- size and shape
    case 'bars': {
      needVideo(p);
      // the largest picture area of every frame (reset=0) — of the key frames only in a long video (seconds instead of
      // minutes; the bars are the same all through)
      const out = ['-vf', 'crop=W:H:X:Y', ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'];
      return {
        args: [...(p.dur > 60 ? ['-skip_frame', 'nokey'] : []), ...I, '-map', '0:V:0', '-vf', 'cropdetect=limit=24:round=2:reset=0:skip=0', '-an', '-f', 'null', '-'], outputs: [],
        preview: [...I, ...out],
        then: (log) => {
          const m = [...log.matchAll(/crop=(\d+):(\d+):(\d+):(\d+)/g)].pop();
          if (!m) throw new Error('FFmpeg read no picture of this video to measure.');
          const [W, H, X, Y] = m.slice(1).map(Number), fw = p.w || W, fh = p.h || H;
          if (W >= fw - 2 && H >= fh - 2) throw new Error('No black bars were found — the picture fills the frame.');
          if (W < 16 || H < 16 || W * H < 0.2 * fw * fh) throw new Error('The picture is almost all black — the bars cannot be told apart from it.');
          return { args: [...I, '-vf', `crop=${W}:${H}:${X}:${Y}`, ...out.slice(2)], outputs: ['out.mp4'], note: `The bars cut off: ${W} × ${H} kept of ${fw} × ${fh}` };
        },
      };
    }
    case 'v360': {
      needVideo(p);
      if (o.v360In === 'wide') {
        const k = ({ light: [-0.12, -0.012], medium: [-0.227, -0.022], strong: [-0.32, -0.035] } as Record<string, number[]>)[o.lens] ?? [-0.227, -0.022];
        return { args: [...I, '-vf', `lenscorrection=k1=${k[0]}:k2=${k[1]}:i=bilinear`, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
      }
      if (p.w && p.h && Math.abs(p.w / p.h - 2) > 0.06) throw new Error(`A 360° video is twice as wide as it is high — this one is ${p.w} × ${p.h}. For a GoPro or another wide lens choose “Wide lens”.`);
      if (o.v360Out === 'planet') return { args: [...I, '-vf', 'v360=input=e:output=sg:pitch=-90:h_fov=200:v_fov=200:w=1080:h=1080,setsar=1', ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
      const yaw = num(o.yaw), pitch = num(o.pitch), F = num(o.fov);
      if (!(yaw >= -180 && yaw <= 180)) throw new Error('Left / right is −180° to 180°.');
      if (!(pitch >= -90 && pitch <= 90)) throw new Error('Up / down is −90° to 90°.');
      if (!(F >= 30 && F <= 150)) throw new Error('The field of view is 30° to 150°.');
      const VF = (2 * Math.atan(Math.tan((F * Math.PI) / 360) * (9 / 16)) * 180) / Math.PI;
      return { args: [...I, '-vf', `v360=input=e:output=flat:yaw=${fmtS(yaw)}:pitch=${fmtS(pitch)}:h_fov=${fmtS(F)}:v_fov=${fmtS(VF)}:w=1280:h=720,setsar=1`, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- picture
    case 'hdr': {
      needVideo(p);
      const kind = p.trc === 'arib-std-b67' ? 'HLG' : p.trc === 'smpte2084' ? 'PQ (HDR10)' : '';
      if (!kind) throw new Error(p.trc && p.trc !== 'unknown' ? `This video is not HDR (its colours are ${p.trc}) — nothing to convert.` : 'FFmpeg finds no HDR colours in this video (HLG or PQ) — nothing to convert.');
      if (p.dovi === 5) throw new Error('This is Dolby Vision profile 5: its colours need Dolby\'s own processing, which FFmpeg does not have.');
      // BT.2408: HDR's reference white (203 cd/m²) becomes SDR white; above it a soft knee (mobius) up to 1000 cd/m², what
      // phones record — chosen by measurement on an HLG and a PQ picture made by BT.2100's formulas (docs/BUGHUNT.md). zimg
      // applies HLG's system gamma to each colour (BT.2100: to the luminance) — saturated colours come out a little richer
      const vf = 'zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:param=0.6:desat=0:peak=4.926,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
      return { args: [...I, '-vf', vf, ...X264(20), '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'], note: `${kind} made SDR (BT.709)` };
    }
    case 'delogo': {
      needVideo(p);
      let [x, y, w, hh] = [o.lgX, o.lgY, o.lgW, o.lgH].map((v) => Math.round(num(v)));
      if (![x, y, w, hh].every(Number.isFinite) || w < 2 || hh < 2) throw new Error('Draw a box around the logo on the picture (or type where it is).');
      const W = p.w || 1e9, H = p.h || 1e9;
      if (x >= W - 2 || y >= H - 2 || x + w <= 1 || y + hh <= 1) throw new Error('The box is outside the picture.');
      // delogo fills the box from the pixels around it: the box must stay a pixel inside the frame
      if (x < 1) { w -= 1 - x; x = 1; } if (y < 1) { hh -= 1 - y; y = 1; }
      w = Math.min(w, W - 1 - x); hh = Math.min(hh, H - 1 - y);
      return { args: [...I, '-vf', `delogo=x=${x}:y=${y}:w=${w}:h=${hh}`, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- effects
    case 'chroma': {
      needVideo(p);
      if (!c.in2) throw new Error('Choose the background — a photo or a video.');
      const hex = o.keyColour === 'green' ? '00FF00' : o.keyColour === 'blue' ? '0000FF' : /^#?[0-9a-f]{6}$/i.test(String(o.keyCustom)) ? String(o.keyCustom).replace('#', '').toUpperCase() : '';
      if (!hex) throw new Error('The colour is written as #RRGGBB, e.g. #00ff00.');
      const W = even(p.w || 1280), H = even(p.h || 720), fps = p.fps || 30, photo = /^(png|jpe?g|webp|bmp|gif|tiff?|heic)$/.test(c.ext2 || '') || (c.p2 ? !c.p2.video || c.p2.dur === 0 : false);
      const sim = Math.max(1, Math.min(60, num(o.keySim))) / 100, blend = Math.max(0, Math.min(40, num(o.keyBlend))) / 100;
      const despill = o.keyColour === 'green' ? ',despill=type=green' : o.keyColour === 'blue' ? ',despill=type=blue' : '';
      const fc = `[1:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=${fps}[bg];[0:V:0]scale=${W}:${H},setsar=1,chromakey=color=0x${hex}:similarity=${fmtS(sim)}:blend=${fmtS(blend)}${despill}[fg];[bg][fg]overlay=shortest=1:format=auto,format=yuv420p[v]`;
      return { args: [...I, ...(photo ? ['-loop', '1', '-framerate', String(fps)] : ['-stream_loop', '-1']), '-i', c.in2, '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'stack': {
      const ins = c.ins || [c.in1], ps = c.ps || [p], n = ins.length, lay = o.stackLayout;
      if (ps.some((x) => !x.video)) throw new Error('A split screen is made of videos — one of these files has no picture.');
      if (lay !== 'grid' && n !== 2) throw new Error(n < 2 ? 'Add the second video.' : 'Side by side and one above the other take two videos — remove the others, or choose the 2 × 2 grid.');
      if (lay === 'grid' && (n < 3 || n > 4)) throw new Error(n < 3 ? 'A 2 × 2 grid takes 3 or 4 videos — add more.' : 'A 2 × 2 grid takes at most 4 videos.');
      const cols = lay === 'above' ? 1 : 2, rows = lay === 'side' ? 1 : 2, p0 = ps[0], w0 = p0.w || 640, h0 = p0.h || 360;
      // tiles of the first video's shape, the whole at most 1920 × 1080 (1080 × 1920 one above the other)
      const s = Math.min(1, (lay === 'above' ? 1080 : 1920) / cols / w0, (lay === 'above' ? 1920 : 1080) / rows / h0), tw = even(w0 * s), th = even(h0 * s);
      const f = ps.map((_, i) => `[${i}:V:0]scale=${tw}:${th}:force_original_aspect_ratio=decrease,pad=${tw}:${th}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p[v${i}]`);
      if (lay === 'grid' && n === 3) f.push(`color=c=black:s=${tw}x${th}:r=30,trim=duration=${fmtS(Math.max(...ps.map((x) => x.dur || 0)) || 1)}[v3]`);
      f.push(lay === 'side' ? '[v0][v1]hstack=inputs=2[v]' : lay === 'above' ? '[v0][v1]vstack=inputs=2[v]' : '[v0][v1][v2][v3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[v]');
      let amap: string[] = [], aenc: string[] = [];
      if (o.stackSound === 'mix') {
        const withA = ps.map((x, i) => [x, i] as const).filter(([x]) => x.audio);
        if (withA.length) {
          const outCh = withA.every(([x]) => x.channels === 1) ? 1 : 2, ly = outCh === 1 ? 'mono' : 'stereo';
          withA.forEach(([x, i]) => f.push(`[${i}:a:0]${upmix(x.channels, ly)}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${ly}[a${i}]`));
          // each at its own level, added — the limiter only touches peaks above −0.3 dBFS
          f.push(`${withA.map(([, i]) => `[a${i}]`).join('')}amix=inputs=${withA.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.97:level=false:latency=true[a]`);
          amap = ['-map', '[a]']; aenc = aacArgs(160, outCh);
        }
      } else {
        const k = Math.max(1, Math.min(n, Math.round(num(o.stackSound)) || 1)) - 1;
        if (ps[k].audio) { amap = ['-map', `${k}:a:0`]; aenc = ACOPY(ps[k]); }
      }
      return { args: [...ins.flatMap((x) => ['-i', x]), '-filter_complex', f.join(';'), '-map', '[v]', ...amap, ...X264(21), ...aenc, '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'trails': {
      needVideo(p);
      const len = o.trailLen === 'short' ? 0 : o.trailLen === 'long' ? 2 : 1;
      // light trails in RGB (a red light leaves a red trail); motion blur: the average of the last frames
      const vf = o.trailKind === 'blur' ? `tmix=frames=${[3, 5, 9][len]},format=yuv420p` : `format=gbrp,lagfun=decay=${[0.9, 0.96, 0.985][len]},format=yuv420p`;
      return { args: [...I, '-vf', vf, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'visualiser': {
      needAudio(p); needDur(p);
      if (o.visStyle === 'scope' && p.channels < 2) throw new Error('The stereo scope shows the two sides of a stereo sound — this one is mono. Choose the bars or the spectrum.');
      // the spectrum's heights are powers of two: FFmpeg 5.1's transform is fast only for those (a spectrogram 800 rows high
      // took 100 s for 2 s of sound here, 1024 rows 0.2 s). Over a picture: the bars or the spectrum along the bottom, the
      // scope in the middle, their black made transparent
      const pic = !!c.in2, st = o.visStyle;
      // the spectrum scrolls a column every 256 samples (overlap 0.875; the default moved 23 columns a second), frequencies
      // and levels on log scales; the bars at twice their default volume (speech left them flat)
      const vis = st === 'spectrum' ? `showspectrum=s=1280x${pic ? 256 : 512}:mode=combined:slide=scroll:color=rainbow:scale=log:fscale=log:overlap=0.875:fps=25${pic ? '' : ',scale=1280:720'}`
        : st === 'scope' ? `avectorscope=s=720x720:zoom=1.5:draw=line:rate=25${pic ? '' : ',pad=1280:720:280:0:black'}`
          : `showcqt=s=1280x${pic ? '360:sono_h=0:axis_h=0' : 720}:fps=25:bar_v=48:sono_v=32`;
      const fc = pic
        ? `[0:a:0]${vis},colorkey=0x000000:0.1:0.1[s];[1:v]scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1[b];[b][s]overlay=${st === 'scope' ? '(W-w)/2:0' : '0:H-h'}:shortest=1:format=auto,format=yuv420p[v]`
        : `[0:a:0]${vis},format=yuv420p[v]`;
      // x264's fastest preset: the drawing takes a tenth of the time, the encoding the rest (2.6 times quicker than veryfast)
      return { args: [...I, ...(pic ? ['-loop', '1', '-framerate', '25', '-i', c.in2!] : []), '-filter_complex', fc, '-map', '[v]', '-map', '0:a:0', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-pix_fmt', 'yuv420p', ...aacArgs(192, p.channels, p.layout), '-t', fmtS(p.dur), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    case 'soundpic': {
      needAudio(p);
      if (p.dur > 1800) throw new Error(`The picture is drawn from the whole sound, held in memory here: up to 30 minutes — trim it first (this one is ${Math.round(p.dur / 60)} min).`);
      if (o.picKind === 'spectrogram') {
        needDur(p);
        // FFmpeg 5.1's showspectrumpic is wrong: it never sets its hop (6.1 does — `hop_size = spf`), so each analysis
        // window held one column's samples and zeros: the picture came out dim with the frequencies wrong, and black at 1024
        // rows. The scrolling showspectrum is right in both FFmpegs: the whole sound is laid across one frame of 1600 columns
        // (fullframe), each column the 1024-point spectrum at its place (512 rows: a power of two — 800 rows took 100 s in
        // 5.1); a sound longer than 1600 windows keeps 1600 blocks of 1024 samples spread evenly over it. Its legend has the
        // frequencies; the time it writes under the picture (where the frame filled up) is covered — the note gives the span
        const W = 1600, win = 1024, rate = p.rate || 48000, N = Math.max(1, Math.round(p.dur * rate)), B = Math.floor(N / win);
        const pick = B > W ? `asetnsamples=n=${win}:p=0,aselect='gt(floor((n+1)*${W}/${B})\\,floor(n*${W}/${B}))',` : '';
        const hop = pick ? win : Math.max(1, Math.ceil(N / W));
        const vf = `[0:a:0]${pick}apad=pad_len=${(W + 2) * hop},showspectrum=s=${W}x512:slide=fullframe:mode=combined:color=intensity:scale=log:overlap=${1 - hop / win}:legend=1,format=rgb24,drawbox=x=iw/2-120:y=ih-52:w=240:h=12:color=black:t=fill[v]`;
        return { args: [...I, '-filter_complex', vf, '-map', '[v]', '-frames:v', '1', 'spectrogram.png'], outputs: ['spectrogram.png'], note: `Time from the start (left) to ${clock(p.dur)} (right); frequencies from 0 (bottom) to ${fmtS(rate / 2000)} kHz (top)` };
      }
      const ch = Math.max(1, Math.min(p.channels || 1, 8)), cols = ['0x6366f1', '0x0ea5e9', '0x10b981', '0xf59e0b', '0xef4444', '0x8b5cf6', '0x14b8a6', '0xf97316'];
      return { args: [...I, '-filter_complex', `[0:a:0]${p.dur > 300 ? 'aresample=8000,' : ''}showwavespic=s=1920x${Math.min(1200, 240 * ch)}:split_channels=1:colors=${cols.slice(0, ch).join('|')}[v]`, '-map', '[v]', '-frames:v', '1', 'waveform.png'], outputs: ['waveform.png'] };
    }
    // ---------------------------------------------------------------- speed
    case 'slowmo': {
      needVideo(p); needDur(p);
      const x = num(o.smX), fps = Math.min(p.fps || 30, 60), work = slowmoSeconds(p, x);
      if (work > 1200) throw new Error(`Smooth slow motion makes every new picture by following the motion — about ${Math.round(work / 60)} minutes of work here for this video. Trim it to about ${Math.max(1, Math.floor((p.dur * 1200) / work))} s first.`);
      const vf = `minterpolate=fps=${fmtS(fps * x)}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1,setpts=${x}*PTS`;
      const at = x === 2 ? 'atempo=0.5' : x === 4 ? 'atempo=0.5,atempo=0.5' : 'atempo=0.5,atempo=0.5,atempo=0.5';
      const sound = p.audio && o.smSound === 'slow';
      return { args: [...I, '-map', '0:V:0', ...(sound ? ['-map', '0:a:0', '-af', at, ...aacArgs(160, p.channels, p.layout)] : ['-an']), '-vf', vf, '-r', fmtS(fps), ...X264(20), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'] };
    }
    // ---------------------------------------------------------------- sound
    case 'evenout': {
      needAudio(p);
      const [f, g] = ({ gentle: [500, 15], moment: [250, 9], fast: [150, 7] } as Record<string, number[]>)[o.evenHow] ?? [250, 9];
      // dynaudnorm: the gain of every moment (f ms) follows a window of g of them — quiet speakers raised up to 26 dB, the
      // peaks at −0.9 dBFS. (speechnorm evened nothing out in FFmpeg 5.1, this FFmpeg: docs/BUGHUNT.md.)
      return soundJob(c, base, `dynaudnorm=f=${f}:g=${g}:p=0.9:m=20`, p.channels, p.layout);
    }
    case 'sync': {
      needVideo(p); needAudio(p);
      const v = num(o.syncAmt), sec = o.syncUnit === 's' ? v : v / 1000;
      if (!(sec > 0)) throw new Error('Type how far to move the sound — e.g. 200 ms or 1.5 s.');
      if (p.dur && sec >= p.dur) throw new Error(`The file is only ${fmtS(p.dur)} s long.`);
      // the sound moved by whole samples; the file keeps its length (the end cut, or silence added)
      const later = o.syncDir === 'later', n = Math.round(sec * (p.rate || 48000));
      const af = later ? `adelay=delays=${n}S:all=1${p.dur ? `,atrim=end=${fmtS(p.dur)}` : ''}` : `atrim=start=${fmtS(sec)},asetpts=PTS-${fmtS(sec)}/TB,apad=pad_dur=${fmtS(sec)}`;
      return soundJob(c, base, af, p.channels, p.layout, `The sound moved ${fmtS(sec * 1000)} ms ${later ? 'later' : 'earlier'}`);
    }
    case 'side': {
      needAudio(p);
      if (p.channels === 1) throw new Error('This sound is mono — it is the same on both sides already.');
      if (p.channels > 2) throw new Error(`This works on stereo sound — this file has ${p.layout || `${p.channels} channels`}.`);
      const pans: Record<string, string> = { left: 'pan=stereo|c0=c0|c1=c0', right: 'pan=stereo|c0=c1|c1=c1', swap: 'pan=stereo|c0=c1|c1=c0' };
      const said: Record<string, string> = { left: 'The left side put on both sides', right: 'The right side put on both sides', swap: 'Left and right swapped' };
      if (o.sideWhich !== 'auto') return soundJob(c, base, pans[o.sideWhich] ?? pans.left, 2, 'stereo', said[o.sideWhich]);
      return {
        args: [...I, '-map', '0:a:0', '-af', 'astats=measure_overall=none:measure_perchannel=RMS_level', '-f', 'null', '-'], outputs: [],
        preview: soundJob(c, base, 'pan=stereo|c0=SIDE|c1=SIDE', 2, 'stereo').args,
        then: (log) => {
          const [l, r] = rmsOf(log).pop()?.ch ?? [];
          if (!Number.isFinite(l) && !Number.isFinite(r)) throw new Error('This sound is silent on both sides.');
          if (Math.abs((l ?? -Infinity) - (r ?? -Infinity)) < 6) throw new Error(`Both sides hold the sound (left ${minus(l)} dB, right ${minus(r)} dB) — choose a side yourself, or Swap.`);
          const side = l > r ? 'left' : 'right';
          return soundJob(c, base, pans[side], 2, 'stereo', `The sound is on the ${side} (left ${minus(l)} dB, right ${minus(r)} dB): put on both sides`);
        },
      };
    }
    case 'hum': {
      needAudio(p);
      const f0 = num(o.humHz) === 60 ? 60 : 50, cand = Array.from({ length: 9 }, (_, i) => +(f0 - 0.2 + i * 0.05).toFixed(2));
      // the mains frequency drifts (49.9 – 50.1 Hz), and the 10th overtone 10 times as much — narrow notches 0.1 Hz off
      // took out a third of the hum. So it is found first: the band around the fundamental (speech has little there), a
      // notch at each candidate, measured once the notch has settled (0.5 s) — the quietest is the hum's frequency
      const band = f0 === 60 ? 'highpass=f=38,lowpass=f=95,lowpass=f=95' : 'highpass=f=30,lowpass=f=80,lowpass=f=80', settle = p.dur > 1.5 ? 'atrim=start=0.5,' : '';
      const fc = `[0:a:0]${band},asplit=${cand.length}${cand.map((_, i) => `[c${i}]`).join('')};${cand.map((f, i) => `[c${i}]bandreject=f=${f}:width_type=h:width=3.3,${settle}astats=measure_perchannel=none:measure_overall=RMS_level[o${i}]`).join(';')}`;
      return {
        args: ['-t', '60', ...I, '-filter_complex', fc, ...cand.flatMap((_, i) => ['-map', `[o${i}]`]), '-f', 'null', '-'], outputs: [],
        preview: soundJob(c, base, humNotches(f0).replace(/f=[\d.]+/g, 'f=F'), p.channels, p.layout).args,
        then: (log) => {
          const r = rmsOf(log).map((x) => x.overall);
          if (r.length !== cand.length || !r.every(Number.isFinite)) throw new Error('FFmpeg could not measure the sound.');
          // a hum makes a valley: the quietest candidate inside the range, the others rising on both sides (a hum 50 dB
          // down, 0.01 dB deep); without one the band is empty (below −75 dB) or the levels only drift one way
          const k = r.indexOf(Math.min(...r)), atEnd = k === 0 || k === r.length - 1;
          if (Math.max(...r) < -75 || (atEnd && Math.max(...r) - Math.min(...r) < 0.05)) return soundJob(c, base, humNotches(f0), p.channels, p.layout, `No clear mains hum was found, so the notches are at ${f0} Hz and its overtones exactly`);
          const best = cand[k];
          return soundJob(c, base, humNotches(best), p.channels, p.layout, `Mains hum found at ${fmtS(best)} Hz: it and its overtones up to ${fmtS(best * 10)} Hz taken out`);
        },
      };
    }
    case 'bleep': {
      needAudio(p);
      const st = parseStretches(o.bleepAt, p.dur), g = st.map(([a, b]) => `between(t,${fmtS(a)},${fmtS(b)})`).join('+');
      const said = `${st.length} stretch${st.length > 1 ? 'es' : ''} (${fmtS(st.reduce((s, [a, b]) => s + b - a, 0))} s)`;
      if (o.bleepKind === 'silence') return soundJob(c, base, `aeval=exprs='val(ch)*(1-(${g}))':c=same`, p.channels, p.layout, `${said} made silent`);
      // a 1 kHz beep as loud as the file (BS.1770: a 1 kHz sine's K-weighting is 0 dB; the LFE counts nothing)
      const beep = (A: number) => `aeval=exprs='val(ch)*(1-(${g}))+(${g})*${A.toFixed(5)}*sin(2*PI*1000*t)':c=same`;
      return {
        args: [...I, '-map', '0:a:0', '-af', 'ebur128=framelog=verbose:dualmono=true', '-f', 'null', '-'], outputs: [],
        preview: soundJob(c, base, beep(0.1).replace(/\*0\.10000\*/, '*LEVEL*'), p.channels, p.layout).args,
        then: (log) => {
          const L = loudnessOf(log).pop()?.i ?? NaN, ok = Number.isFinite(L) && L > -70;
          const A = ok ? Math.min(0.5, Math.sqrt((2 * 10 ** (L / 10)) / channelWeight(p))) : 0.1;
          return soundJob(c, base, beep(A), p.channels, p.layout, `${said} bleeped with a 1 kHz beep${ok ? ` as loud as the file (${minus(L)} LUFS)` : ''}`);
        },
      };
    }
    case 'sfx': {
      needAudio(p);
      const e = SFX[o.sfx] ?? SFX['8d'], rate = p.rate || 48000;
      const pre = e.stereo ? (p.channels === 1 ? 'pan=stereo|c0=c0|c1=c0,' : p.channels > 2 ? 'aformat=channel_layouts=stereo,' : '') : '';
      const ch = e.stereo ? 2 : p.channels, ly = e.stereo ? 'stereo' : p.layout, fx = `${pre}${e.af(rate)}`;
      // the effect's own loudness is measured with the file's, and the result brought back to the file's loudness (the
      // telephone took out 4 dB, the bass boost added 3) — the limiter only touches peaks above −1 dBFS
      const build = (gain: number, note?: string): Built => {
        const af = `${fx},volume=${gain.toFixed(2)}dB,alimiter=limit=0.891:level=false:latency=true`;
        if (!(e.slow && p.video)) return soundJob(c, base, af, ch, ly, note);
        return { args: [...I, '-filter_complex', `[0:V:0]setpts=PTS/${e.slow}[v];[0:a:0]${af}[a]`, '-map', '[v]', '-map', '[a]', ...X264(20), ...aacArgs(160, ch, ly), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'], note };
      };
      return {
        args: [...I, '-filter_complex', `[0:a:0]asplit=2[a][b];[a]ebur128=framelog=verbose:dualmono=true[x];[b]${fx},ebur128=framelog=verbose:dualmono=true[y]`, '-map', '[x]', '-map', '[y]', '-f', 'null', '-'], outputs: [],
        preview: build(0).args.map((a) => a.replace('volume=0.00dB', 'volume=GAIN')),
        then: (log) => {
          const [a, b] = loudnessOf(log).map((x) => x.i);
          const ok = Number.isFinite(a) && Number.isFinite(b) && a > -70 && b > -70;
          return build(ok ? a - b : 0, `${e.name}${ok ? `, at the file's loudness (${minus(a)} LUFS; the effect alone ${minus(b)})` : ''}`);
        },
      };
    }
    // ---------------------------------------------------------------- information and privacy
    case 'analyse': {
      if (!p.video && !p.audio) throw new Error('FFmpeg finds no picture or sound in this file.');
      const v = p.video && o.anWhat !== 'sound', a = p.audio;
      const fc = [v ? '[0:V:0]blackdetect=d=0.5:pix_th=0.10,freezedetect=n=-60dB:d=2[v]' : '', a ? '[0:a:0]ebur128=peak=true:framelog=verbose:dualmono=true,silencedetect=n=-50dB:d=0.5[a]' : ''].filter(Boolean).join(';');
      const q: Probe = { ...p, video: v };
      return { args: [...I, '-filter_complex', fc, ...(v ? ['-map', '[v]'] : []), ...(a ? ['-map', '[a]'] : []), '-f', 'null', '-'], outputs: [], report: (log) => analyseReport(log, q) };
    }
    case 'meta': {
      if (!p.video && !p.audio) throw new Error('FFmpeg finds no picture or sound in this file.');
      const ext = /^(mp4|mov|m4v|mkv|webm|3gp|mp3|m4a|flac|ogg|opus|wav)$/.test(base) ? base : p.video ? 'mkv' : 'mka';
      // copied as it is, without the file's, the streams' and the chapters' metadata; data tracks (GPS, timecode) and a
      // cover picture are not mapped; bitexact: FFmpeg writes no "encoder" of its own
      return { args: [...I, '-map', '0:V?', '-map', '0:a?', '-map', '0:s?', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1', '-c', 'copy', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact', `out.${ext}`], outputs: [`out.${ext}`] };
    }
    // ================================================================ creator set A (task #25)
    case 'jumpcut': {
      if (!p.video) throw new Error('Jump cuts are for videos — for a sound file, use “Remove silence”.');
      needAudio(p); needDur(p);
      const level = num(o.jcLevel), min = num(o.jcMin), pad = num(o.jcPad);
      if (!(level >= -80 && level <= -5)) throw new Error('Silence level must be between −80 dB and −5 dB.');
      if (!(min >= 0.1)) throw new Error('Minimum pause length must be at least 0.1 seconds.');
      if (min >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long — choose a shorter minimum pause.`);
      if (!(pad >= 0 && pad <= 2)) throw new Error('Padding around speech must be between 0 and 2 seconds.');
      return {
        args: [...I, '-map', '0:a:0', '-af', `silencedetect=n=${fmtS(level)}dB:d=${fmtS(min)}`, '-f', 'null', '-'], outputs: [],
        preview: [...I, '-filter_complex', '[0:V:0]trim=start=A:end=B,setpts=PTS-STARTPTS[v0];[0:a:0]atrim=start=A:end=B,asetpts=PTS-STARTPTS[a0];…concat=n=N:v=1:a=1[vc][a];[vc]format=yuv420p[v]', '-map', '[v]', '-map', '[a]', ...X264(20), ...aacArgs(160, p.channels, p.layout), '-movflags', '+faststart', 'out.mp4'],
        then: (log) => {
          const { keeps, cutCount, cutSec, capped } = keepSegments(stretchesOf(log).silence, p.dur, pad);
          if (!cutCount) throw new Error(`No silent pauses longer than ${fmtS(min)} s below ${fmtS(level)} dB were found (nothing to cut) — try a higher level (e.g. −35 dB) or shorter pauses.`);
          if (!keeps.length) throw new Error(`The whole video is silent below ${fmtS(level)} dB — nothing would be left. Lower the silence level.`);
          const f: string[] = [];
          if (keeps.length === 1) {
            const [a, b] = keeps[0];
            f.push(`[0:V:0]trim=start=${fmtS(a)}:end=${fmtS(b)},setpts=PTS-STARTPTS,format=yuv420p[v]`, `[0:a:0]atrim=start=${fmtS(a)}:end=${fmtS(b)},asetpts=PTS-STARTPTS[a]`);
          } else {
            keeps.forEach(([a, b], i) => {
              f.push(`[0:V:0]trim=start=${fmtS(a)}:end=${fmtS(b)},setpts=PTS-STARTPTS[v${i}]`, `[0:a:0]atrim=start=${fmtS(a)}:end=${fmtS(b)},asetpts=PTS-STARTPTS[a${i}]`);
            });
            f.push(`${keeps.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${keeps.length}:v=1:a=1[vc][a]`, '[vc]format=yuv420p[v]');
          }
          const kept = Math.max(0, p.dur - cutSec), pct = Math.round((cutSec / p.dur) * 100);
          return {
            args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', ...X264(20), ...aacArgs(160, p.channels, p.layout), '-movflags', '+faststart', 'out.mp4'],
            outputs: ['out.mp4'],
            note: `Cut ${cutCount} silent pause${cutCount > 1 ? 's' : ''}: ${cutSec.toFixed(2)} s removed of ${p.dur.toFixed(2)} s (${pct} % shorter; ${kept.toFixed(2)} s kept)${capped ? ' — longest 79 pauses cut' : ''}`,
          };
        },
      };
    }
    case 'deadtime': {
      needVideo(p); needDur(p);
      const min = num(o.dtMin), noise = num(o.dtNoise), mode = o.dtMode === 'cut' ? 'cut' : 'speed', speed = num(o.dtSpeed);
      if (!(min >= 0.2)) throw new Error('Minimum frozen length must be at least 0.2 seconds.');
      if (min >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long — choose a shorter minimum frozen length.`);
      if (!(noise >= -80 && noise <= -20)) throw new Error('Freeze sensitivity must be between −80 dB and −20 dB.');
      if (mode === 'speed' && !(speed >= 2 && speed <= 16)) throw new Error('Speed-up must be between 2× and 16×.');
      const fps = Math.min(60, Math.max(10, Math.round(p.fps || 30)));
      return {
        args: [...I, '-map', '0:V:0', '-vf', `freezedetect=n=${fmtS(noise)}dB:d=${fmtS(min)}`, '-an', '-f', 'null', '-'], outputs: [],
        preview: [...I, '-filter_complex', mode === 'cut' ? '[0:V:0]trim=start=A:end=B,setpts=PTS-STARTPTS[v0];…concat=n=N:v=1:a=A[vc][a]' : `[0:V:0]trim=start=A:end=B,setpts=(PTS-STARTPTS)/${fmtS(speed)}[v1];…concat=n=N:v=1:a=A[vc][a]`, '-map', '[v]', ...(p.audio ? ['-map', '[a]'] : []), ...X264(20), ...(p.audio ? aacArgs(160, p.channels, p.layout) : []), '-movflags', '+faststart', 'out.mp4'],
        then: (log) => {
          const { segs, freezeCount, freezeSec, capped } = freezePlan(stretchesOf(log).freeze, p.dur, mode);
          if (!freezeCount) throw new Error(`No frozen stretches of ${fmtS(min)} s or longer were found — nothing to ${mode === 'cut' ? 'cut' : 'speed up'}.`);
          if (!segs.length) throw new Error('The whole video is frozen — cutting frozen parts would leave nothing. Choose “Speed up frozen parts” instead.');
          const at = atempoChain(speed), muteFast = o.dtSound === 'mute';
          const f: string[] = [];
          segs.forEach((s, i) => {
            f.push(`[0:V:0]trim=start=${fmtS(s.start)}:end=${fmtS(s.end)},setpts=${s.fast ? `(PTS-STARTPTS)/${fmtS(speed)}` : 'PTS-STARTPTS'}[v${i}]`);
            if (p.audio) {
              const af = s.fast ? (muteFast ? `asetpts=PTS-STARTPTS,volume=0,${at}` : `asetpts=PTS-STARTPTS,${at}`) : 'asetpts=PTS-STARTPTS';
              f.push(`[0:a:0]atrim=start=${fmtS(s.start)}:end=${fmtS(s.end)},${af}[a${i}]`);
            }
          });
          if (segs.length === 1) {
            f.push(`[v0]fps=${fps},format=yuv420p[v]`);
            if (p.audio) f.push('[a0]anull[a]');
          } else {
            f.push(`${segs.map((_, i) => `[v${i}]${p.audio ? `[a${i}]` : ''}`).join('')}concat=n=${segs.length}:v=1:a=${p.audio ? 1 : 0}[vc]${p.audio ? '[a]' : ''}`, `[vc]fps=${fps},format=yuv420p[v]`);
          }
          const saved = mode === 'cut' ? freezeSec : freezeSec * (1 - 1 / speed), outDur = Math.max(0, p.dur - saved);
          return {
            args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', ...(p.audio ? ['-map', '[a]'] : ['-an']), ...X264(20), ...(p.audio ? aacArgs(160, p.channels, p.layout) : []), '-movflags', '+faststart', 'out.mp4'],
            outputs: ['out.mp4'],
            note: `${freezeCount} frozen stretch${freezeCount > 1 ? 'es' : ''} (${freezeSec.toFixed(2)} s) ${mode === 'cut' ? 'cut' : `sped up ${fmtS(speed)}×${p.audio && muteFast ? ' (muted)' : ''}`}: ${p.dur.toFixed(2)} s → ${outDur.toFixed(2)} s (${saved.toFixed(2)} s saved)${capped ? ' — longest 40 stretches handled' : ''}`,
          };
        },
      };
    }
    case 'bubble': {
      needVideo(p);
      if (!c.in2) throw new Error('Choose the webcam video (or a photo) for the circle.');
      const delay = String(o.bbDelay ?? '').trim() === '' ? 0 : secs(o.bbDelay);
      if (!Number.isFinite(delay) || delay < 0) throw new Error('The start delay is a time — seconds (5) or minutes:seconds (0:05).');
      if (p.dur && delay >= p.dur) throw new Error(`The start delay (${fmtS(delay)} s) must be shorter than the video (${fmtS(p.dur)} s).`);
      const pct = Math.max(10, Math.min(50, num(o.bbSize) || 24)), offPct = Math.max(0, Math.min(20, num(o.bbOffset) || 4));
      const W = even(p.w || 1280), H = even(p.h || 720), fps = Math.min(60, Math.max(10, Math.round(p.fps || 30)));
      const D = even(Math.max(32, Math.min(Math.floor(Math.min(W, H) * 0.8), Math.round((W * pct) / 100)))), R = D / 2;
      const m = Math.round((W * offPct) / 100);
      const photo = /^(png|jpe?g|webp|bmp|gif|tiff?|heic)$/.test(c.ext2 || '') || (c.p2 ? !c.p2.video || c.p2.dur === 0 : false);
      const ringCol = ({ white: '0xffffff', accent: '0x6366f1', dark: '0x0f172a' } as Record<string, string>)[o.bbRing] ?? '';
      const f: string[] = [];
      // 1-frame antialiased circular alpha mask computed once via geq, reused for every frame via alphamerge=eof_action=repeat
      f.push(`[1:v:0]scale=${D}:${D}:force_original_aspect_ratio=increase,crop=${D}:${D},setsar=1,fps=${fps},format=rgba[cam]`);
      f.push(`color=c=black:s=${D}x${D}:r=${fps},trim=end_frame=1,format=gray,geq=lum='255*clip(${fmtS(R)}-hypot(X-${fmtS(R - 0.5)},Y-${fmtS(R - 0.5)})+0.5,0,1)'[cm]`);
      f.push(`[cam][cm]alphamerge=eof_action=repeat${!ringCol && delay > 0 ? `,setpts=PTS-STARTPTS+${fmtS(delay)}/TB` : ''}[${ringCol ? 'circ' : 'bub'}]`);
      if (ringCol) {
        const rw = Math.max(2, Math.round(D * 0.025)), OD = even(D + 2 * rw), OR = OD / 2, pad = Math.round((OD - D) / 2);
        f.push(`color=c=${ringCol}:s=${OD}x${OD}:r=${fps},trim=end_frame=1,format=rgba[rc]`);
        f.push(`color=c=black:s=${OD}x${OD}:r=${fps},trim=end_frame=1,format=gray,geq=lum='255*clip(${fmtS(OR)}-hypot(X-${fmtS(OR - 0.5)},Y-${fmtS(OR - 0.5)})+0.5,0,1)'[rm]`);
        f.push('[rc][rm]alphamerge,loop=-1:size=1:start=0[ring]');
        f.push(`[ring][circ]overlay=${pad}:${pad}:shortest=1:format=auto${delay > 0 ? `,setpts=PTS-STARTPTS+${fmtS(delay)}/TB` : ''}[bub]`);
      }
      const pos = (CORNER[o.bbPos] ?? CORNER.bl)(m);
      f.push(`[0:V:0][bub]overlay=${pos}:${delay > 0 ? `enable='gte(t,${fmtS(delay)})':` : ''}eof_action=pass:format=auto,format=yuv420p[v]`);
      const sound = o.bbSound || 'main', a2 = !photo && (c.p2 ? c.p2.audio : true);
      let amap: string[] = [], aenc: string[] = [];
      if (sound === 'bubble') {
        if (!a2) throw new Error('The webcam file has no sound — choose “Main video’s sound”.');
        const ch = c.p2?.channels || 2, ly = c.p2?.layout || '';
        const dms = Math.round(delay * 1000);
        f.push(`[1:a:0]${dms > 0 ? `adelay=${dms}:all=1,` : ''}${p.dur ? `atrim=end=${fmtS(p.dur)},` : ''}asetpts=PTS-STARTPTS[a]`);
        amap = ['-map', '[a]']; aenc = aacArgs(160, ch, ly);
      } else if (sound === 'mix') {
        if (p.audio && a2) {
          const ch2 = c.p2?.channels || 2, outCh = p.channels === 1 && ch2 === 1 ? 1 : 2, ly = outCh === 1 ? 'mono' : 'stereo', dms = Math.round(delay * 1000);
          f.push(`[0:a:0]${upmix(p.channels, ly)}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${ly}[a0]`);
          f.push(`[1:a:0]${upmix(ch2, ly)}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${ly}${dms > 0 ? `,adelay=${dms}:all=1` : ''}[a1]`);
          f.push('[a0][a1]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.97:level=false:latency=true[a]');
          amap = ['-map', '[a]']; aenc = aacArgs(160, outCh);
        } else if (p.audio) { amap = ['-map', '0:a:0']; aenc = ACOPY(p); }
        else if (a2) {
          const ch = c.p2?.channels || 2, ly = c.p2?.layout || '', dms = Math.round(delay * 1000);
          f.push(`[1:a:0]${dms > 0 ? `adelay=${dms}:all=1,` : ''}${p.dur ? `atrim=end=${fmtS(p.dur)},` : ''}asetpts=PTS-STARTPTS[a]`);
          amap = ['-map', '[a]']; aenc = aacArgs(160, ch, ly);
        }
      } else if (p.audio) { amap = ['-map', '0:a:0']; aenc = ACOPY(p); }
      const posName = ({ tl: 'top left', tr: 'top right', bl: 'bottom left', br: 'bottom right', c: 'centre' } as Record<string, string>)[o.bbPos] ?? 'bottom left';
      return {
        args: [...I, ...(photo ? ['-loop', '1', '-framerate', String(fps)] : []), '-i', c.in2, '-filter_complex', f.join(';'), '-map', '[v]', ...amap, ...X264(20), ...aenc, '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Round bubble (${D} px, ${posName}${ringCol ? `, ${o.bbRing} ring` : ''}${delay > 0 ? `, starts at ${fmtS(delay)} s` : ''})`,
      };
    }
    case 'screenpolish': {
      needVideo(p);
      const res = o.spRes === '720' ? [1280, 720] : o.spRes === 'keep' ? [even(Math.max(160, p.w || 1280)), even(Math.max(120, p.h || 720))] : [1920, 1080];
      const [CW, CH] = res, tune = o.spTune === 'animation' ? 'animation' : 'stillimage', rounded = o.spFrame !== 'none';
      const vEnc = ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', tune, '-crf', '20', '-pix_fmt', 'yuv420p'];
      let vfc: string;
      if (!rounded) {
        vfc = `[0:V:0]scale=${CW}:${CH}:force_original_aspect_ratio=decrease,pad=${CW}:${CH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p[v]`;
      } else {
        const padPct = Math.max(2, Math.min(15, num(o.spPad) || 6));
        const padX = Math.max(8, Math.round((CW * padPct) / 100)), padY = Math.max(8, Math.round((CH * padPct) / 100));
        const srcW = p.w || CW, srcH = p.h || CH, sc = Math.min((CW - 2 * padX) / srcW, (CH - 2 * padY) / srcH);
        const SW = even(Math.max(32, Math.floor(srcW * sc))), SH = even(Math.max(32, Math.floor(srcH * sc)));
        const OX = Math.round((CW - SW) / 2), OY = Math.round((CH - SH) / 2);
        const RR = Math.max(4, Math.min(36, Math.round(Math.min(SW, SH) * 0.035)));
        const SY = Math.max(2, Math.min(CH - OY - SH, Math.round(RR * 0.5)));
        const blur = Math.max(2, Math.min(20, Math.round(Math.min(OX, OY) * 0.35)));
        const GRADS: Record<string, [number[], number[]]> = { indigo: [[30, 27, 75], [49, 46, 129]], slate: [[15, 23, 42], [51, 65, 85]], ocean: [[12, 74, 110], [30, 58, 138]] };
        const SOLID: Record<string, string> = { light: '0xf1f5f9', black: '0x09090b' };
        const bgSrc = GRADS[o.spBg]
          ? (() => { const [[r0, g0, b0], [r1, g1, b1]] = GRADS[o.spBg]; return `color=c=black:s=64x36:r=30,trim=end_frame=1,format=rgb24,geq=r='${r0}+(${r1 - r0})*(X/W+Y/H)/2':g='${g0}+(${g1 - g0})*(X/W+Y/H)/2':b='${b0}+(${b1 - b0})*(X/W+Y/H)/2',scale=${CW}:${CH}:flags=bilinear,format=rgba[bg0]`; })()
          : `color=c=${SOLID[o.spBg] ?? '0x09090b'}:s=${CW}x${CH}:r=30,trim=end_frame=1,format=rgba[bg0]`;
        vfc = [
          bgSrc,
          `color=c=black:s=${SW}x${SH}:r=30,trim=end_frame=1,format=gray,geq=lum='255*clip(${RR}-hypot(max(0,max(${RR}-X,X-${SW - 1 - RR})),max(0,max(${RR}-Y,Y-${SH - 1 - RR})))+0.5,0,1)',split=2[rm1][rm2]`,
          `color=c=black:s=${SW}x${SH}:r=30,trim=end_frame=1,format=rgba[sh0]`,
          `[sh0][rm1]alphamerge,pad=${CW}:${CH}:${OX}:${OY + SY}:color=0x00000000,boxblur=${blur}:2,colorchannelmixer=aa=0.45[sh]`,
          '[bg0][sh]overlay=0:0:format=auto,loop=-1:size=1:start=0[bg]',
          `[0:V:0]scale=${SW}:${SH}:flags=lanczos,setsar=1,fps=30,format=rgba[sc]`,
          '[sc][rm2]alphamerge=eof_action=repeat[rc]',
          `[bg][rc]overlay=${OX}:${OY}:shortest=1:format=auto,format=yuv420p[v]`,
        ].join(';');
      }
      const label = `${CW} × ${CH} at 30 fps (${rounded ? `rounded frame on ${o.spBg}` : 'full screen'}, -tune ${tune})`;
      if (!o.spVoice || !p.audio) {
        return {
          args: [...I, '-filter_complex', vfc, '-map', '[v]', ...(p.audio ? ['-map', '0:a:0', ...ACOPY(p)] : ['-an']), ...vEnc, '-movflags', '+faststart', 'out.mp4'],
          outputs: ['out.mp4'], note: label,
        };
      }
      const preVoice = 'highpass=f=80,afftdn=nf=-25';
      return {
        args: [...I, '-map', '0:a:0', '-af', `${preVoice},loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-'], outputs: [],
        preview: [...I, '-filter_complex', `${vfc};[0:a:0]${preVoice},loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=MEASURED:linear=true[a]`, '-map', '[v]', '-map', '[a]', ...vEnc, ...aacArgs(160, p.channels, p.layout), '-ar', '48000', '-movflags', '+faststart', 'out.mp4'],
        then: (log) => {
          const m = parseLoudnorm(log), okM = !!(m && Number.isFinite(m.i) && m.i > -70 && Number.isFinite(m.tp) && Number.isFinite(m.thresh) && Number.isFinite(m.offset));
          // FFmpeg 5.1 loudnorm clears channel layout when piped into aresample inside filter_complex; use output -ar 48000
          const af = okM ? `${preVoice},${loudnormPass2(m!, -16, -1.5, 11)}` : preVoice;
          return {
            args: [...I, '-filter_complex', `${vfc};[0:a:0]${af}[a]`, '-map', '[v]', '-map', '[a]', ...vEnc, ...aacArgs(160, p.channels, p.layout), '-ar', '48000', '-movflags', '+faststart', 'out.mp4'],
            outputs: ['out.mp4'],
            note: `${label}; ${okM ? `voice cleaned and normalised to −16 LUFS (was ${minus(m!.i)} LUFS)` : 'sound was silent — loudness left unchanged'}`,
          };
        },
      };
    }
    // ================================================================ creator set C (task #27)
    case 'lut': {
      needVideo(p);
      if (!c.in2) throw new Error('Choose a 3D LUT file (.cube, .3dl, .dat, .m3d, .csp).');
      const ext2 = (c.ext2 || '').toLowerCase();
      const { size } = validateLut(c.text2, ext2);
      const strength = Math.max(0, Math.min(100, Math.round(num(o.lutStrength))));
      if (!(strength > 0)) throw new Error('Move the LUT intensity above 0 % — at 0 % nothing changes.');
      const lutPath = c.text2 !== undefined ? `/work/grade.${ext2}` : `/in/${c.in2}`;
      const writes: Array<[string, string]> | undefined = c.text2 !== undefined ? [[lutPath, c.text2]] : undefined;
      if (strength >= 100) {
        return {
          args: [...I, '-vf', `lut3d=file='${lutPath}':interp=tetrahedral,format=yuv420p`, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'],
          outputs: ['out.mp4'], writes, note: `LUT applied at 100 %${size ? ` (${size}³ cube)` : ''}`,
        };
      }
      const alpha = (strength / 100).toFixed(2);
      const fc = `[0:V:0]format=rgb24,split=2[orig][g];[g]lut3d=file='${lutPath}':interp=tetrahedral[lut];[orig][lut]blend=all_mode=normal:all_opacity=${alpha},format=yuv420p[v]`;
      return {
        args: [...I, '-filter_complex', fc, '-map', '[v]', ...(p.audio ? ['-map', '0:a:0', ...ACOPY(p)] : ['-an']), ...X264(20), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'], writes, note: `LUT blended at ${strength} %${size ? ` (${size}³ cube)` : ''}`,
      };
    }
    case 'titlecard': {
      needVideo(p);
      const name = String(o.tcName ?? '').trim(), role = String(o.tcRole ?? '').trim();
      if (!name) throw new Error(o.tcKind === 'card' ? 'Type the title for the title card.' : 'Type the name to show on the lower third.');
      const W = even(p.w || 1280), H = even(p.h || 720), fps = Math.min(60, Math.max(15, Math.round(p.fps || 30)));
      if (o.tcKind === 'card') {
        const dur = num(o.tcCardDur);
        if (!(dur >= 0.5 && dur <= 15)) throw new Error('Title card length must be between 0.5 and 15 seconds.');
        const BGS: Record<string, string> = { indigo: '0x1e1b4b', slate: '0x0f172a', black: '0x09090b', white: '0xf8fafc' };
        const bgHex = BGS[o.tcBg] ?? BGS.indigo;
        const ass = titleCardAss(name, role, { dur, light: o.tcBg === 'white', accent: o.tcAccent || 'indigo' }, W, H);
        const f = [
          `color=c=${bgHex}:s=${W}x${H}:r=${fps}:d=${fmtS(dur)},ass=filename=/work/title.ass:fontsdir=/fonts,setsar=1,format=yuv420p[tc]`,
          `[0:V:0]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p[mv]`,
        ];
        if (p.audio) {
          const rate = p.rate || 48000, ch = [1, 2, 6, 8].includes(p.channels) ? p.channels : 2;
          const ly = ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[ch];
          f.push(`anullsrc=r=${rate}:cl=${ly},atrim=duration=${fmtS(dur)},asetpts=PTS-STARTPTS[ta]`);
          f.push(`[0:a:0]${upmix(p.channels, ly)}aresample=${rate},aformat=sample_fmts=fltp:channel_layouts=${ly},asetpts=PTS-STARTPTS[ma]`);
          f.push('[tc][ta][mv][ma]concat=n=2:v=1:a=1[v][a]');
          return {
            args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', ...X264(20), ...aacArgs(160, ch, ly), '-movflags', '+faststart', 'out.mp4'],
            outputs: ['out.mp4'], writes: [['/work/title.ass', ass]], fonts: true,
            note: `${fmtS(dur)} s animated title card prepended (${W} × ${H})`,
          };
        }
        f.push('[tc][mv]concat=n=2:v=1:a=0[v]');
        return {
          args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', '-an', ...X264(20), '-movflags', '+faststart', 'out.mp4'],
          outputs: ['out.mp4'], writes: [['/work/title.ass', ass]], fonts: true,
          note: `${fmtS(dur)} s animated title card prepended (${W} × ${H})`,
        };
      }
      const at = String(o.tcAt ?? '').trim() === '' ? 0 : secs(o.tcAt), dur = num(o.tcDur);
      if (!Number.isFinite(at) || at < 0) throw new Error('Start time must be seconds (0.5) or minutes:seconds (0:05).');
      if (!(dur >= 0.5 && dur <= 30)) throw new Error('Lower third duration must be between 0.5 and 30 seconds.');
      if (p.dur && at >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long — start the lower third earlier.`);
      const effDur = p.dur ? Math.min(dur, Math.max(0.5, p.dur - at)) : dur;
      const ass = lowerThirdAss(name, role, { pos: o.tcPos || 'bl', accent: o.tcAccent || 'indigo', at, dur: effDur }, W, H);
      return {
        args: [...I, '-vf', 'ass=filename=/work/lower.ass:fontsdir=/fonts,format=yuv420p', ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'], writes: [['/work/lower.ass', ass]], fonts: true,
        note: `Animated lower third shown from ${fmtS(at)} s for ${fmtS(effDur)} s`,
      };
    }
    case 'platform': {
      needVideo(p);
      const PRESETS: Record<string, { name: string; w: number; h: number; maxFps: number; crf: number; akbps: number; high?: boolean; gop2s?: boolean; wa?: boolean }> = {
        yt1080: { name: 'YouTube 1080p', w: 1920, h: 1080, maxFps: 60, crf: 18, akbps: 320, high: true, gop2s: true },
        yt4k: { name: 'YouTube 4K', w: 3840, h: 2160, maxFps: 60, crf: 18, akbps: 320, high: true, gop2s: true },
        reels: { name: 'Instagram Reel / TikTok (9:16)', w: 1080, h: 1920, maxFps: 30, crf: 20, akbps: 192 },
        whatsapp: { name: 'WhatsApp', w: 1280, h: 720, maxFps: 30, crf: 24, akbps: 96, wa: true },
        x: { name: 'X / Twitter', w: 1280, h: 720, maxFps: 40, crf: 21, akbps: 128 },
        linkedin: { name: 'LinkedIn', w: 1920, h: 1080, maxFps: 30, crf: 20, akbps: 192 },
        facebook: { name: 'Facebook', w: 1280, h: 720, maxFps: 30, crf: 20, akbps: 192 },
      };
      const pr = PRESETS[o.plTarget] ?? PRESETS.yt1080;
      const fps = Math.min(pr.maxFps, Math.max(15, Math.round(p.fps || 30)));
      const fit = o.plFit || 'pad';
      const shapeFc = fit === 'crop'
        ? `[0:V:0]scale=${pr.w}:${pr.h}:force_original_aspect_ratio=increase,crop=${pr.w}:${pr.h},setsar=1,fps=${fps},format=yuv420p[v]`
        : fit === 'blur'
          ? `[0:V:0]split=2[a][b];[a]scale=${pr.w}:${pr.h}:force_original_aspect_ratio=increase,crop=${pr.w}:${pr.h},boxblur=20:2[bg];[b]scale=${pr.w}:${pr.h}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=${fps},format=yuv420p[v]`
          : `[0:V:0]scale=${pr.w}:${pr.h}:force_original_aspect_ratio=decrease,pad=${pr.w}:${pr.h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p[v]`;
      if (pr.wa) {
        const maxMb = num(o.plMaxMb ?? '16');
        if (!(maxMb >= 1 && maxMb <= 100)) throw new Error('WhatsApp size limit must be between 1 and 100 MB.');
        const capBytes = Math.round(maxMb * 1_000_000), dur = p.dur || 10;
        const aKbps = dur > 600 ? 64 : 96;
        const baseKbps = Math.max(180, Math.min(3500, Math.floor((capBytes * 8 * 0.9) / dur / 1000 - (p.audio ? aKbps : 0))));
        const tryBitrate = (kbps: number, attempt: number): Built => ({
          args: [...I, '-filter_complex', shapeFc, '-map', '[v]', ...(p.audio ? ['-map', '0:a:0', ...aacArgs(aKbps, p.channels, p.layout)] : ['-an']),
            '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.25)}k`, '-bufsize', `${kbps * 2}k`, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', 'out.mp4'],
          outputs: ['out.mp4'],
          note: `WhatsApp ${pr.w} × ${pr.h} (≤ ${fmtS(maxMb)} MB target, ${kbps} kb/s video)`,
          next: (bytes) => {
            if (bytes <= capBytes) return null;
            if (attempt >= 3 || kbps <= 160) return `Result is ${(bytes / 1e6).toFixed(1)} MB (above ${fmtS(maxMb)} MB) — trim the video shorter or raise the limit.`;
            return tryBitrate(Math.max(150, Math.floor(kbps * (capBytes / bytes) * 0.88)), attempt + 1);
          },
        });
        return tryBitrate(baseKbps, 1);
      }
      const vEnc = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(pr.crf), ...(pr.high ? ['-profile:v', 'high'] : []), ...(pr.gop2s ? ['-g', String(fps * 2)] : []), '-pix_fmt', 'yuv420p'];
      return {
        args: [...I, '-filter_complex', shapeFc, '-map', '[v]', ...(p.audio ? ['-map', '0:a:0', ...aacArgs(pr.akbps, p.channels, p.layout)] : ['-an']), ...vEnc, '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `${pr.name}: ${pr.w} × ${pr.h} at ${fps} fps, CRF ${pr.crf}${p.audio ? `, AAC ${pr.akbps} kb/s` : ''}`,
      };
    }
    case 'intermediate': {
      needVideo(p);
      const codec = String(o.edCodec || 'prores_lt'), isDnx = codec.startsWith('dnxhr');
      if (isDnx && p.w && p.h && (p.w < 256 || p.h < 120)) throw new Error(`DNxHR requires at least 256 × 120 pixels — this video is ${p.w} × ${p.h}. Choose ProRes instead.`);
      const est = estimateIntermediateMB(p, codec);
      if (est > 450) throw new Error(`This editing intermediate would be about ${est} MB — too large for browser memory. Trim the clip shorter, choose ProRes Proxy, or copy the command for your computer.`);
      const prof: Record<string, { v: string[]; label: string }> = {
        prores_proxy: { label: 'ProRes 422 Proxy (10-bit)', v: ['-c:v', 'prores_ks', '-profile:v', '0', '-pix_fmt', 'yuv422p10le', '-vendor', 'apl0'] },
        prores_lt: { label: 'ProRes 422 LT (10-bit)', v: ['-c:v', 'prores_ks', '-profile:v', '1', '-pix_fmt', 'yuv422p10le', '-vendor', 'apl0'] },
        prores_hq: { label: 'ProRes 422 HQ (10-bit)', v: ['-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le', '-vendor', 'apl0'] },
        dnxhr_sq: { label: 'DNxHR SQ (8-bit 4:2:2)', v: ['-c:v', 'dnxhd', '-profile:v', 'dnxhr_sq', '-pix_fmt', 'yuv422p'] },
        dnxhr_hq: { label: 'DNxHR HQ (8-bit 4:2:2)', v: ['-c:v', 'dnxhd', '-profile:v', 'dnxhr_hq', '-pix_fmt', 'yuv422p'] },
      };
      const pr = prof[codec] ?? prof.prores_lt, pcmCodec = o.edAudio === 's24le' ? 'pcm_s24le' : 'pcm_s16le';
      return {
        args: [...I, '-map', '0:V:0', ...(p.audio ? ['-map', '0:a:0', '-c:a', pcmCodec] : ['-an']), ...pr.v, 'out.mov'],
        outputs: ['out.mov'],
        note: `${pr.label}${p.audio ? ` + ${o.edAudio === 's24le' ? '24-bit' : '16-bit'} PCM` : ''} in .mov (ready for DaVinci Resolve, Premiere, Final Cut)`,
      };
    }
    // ================================================================ creator set E (task #29)
    case 'punchin': {
      needVideo(p);
      const at = secs(o.piAt), dur = num(o.piDur), z = num(o.piZoom);
      if (!Number.isFinite(at) || at < 0) throw new Error('Start time must be seconds (1.5) or minutes:seconds (0:05).');
      if (!(dur >= 0.2 && dur <= 30)) throw new Error('Zoom duration must be between 0.2 and 30 seconds.');
      if (!(z >= 1.1 && z <= 3)) throw new Error('Zoom factor must be between 1.1× and 3×.');
      if (p.dur && at >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long — start the zoom earlier.`);
      const W = even(p.w || 1280), H = even(p.h || 720), end = p.dur ? Math.min(p.dur, at + dur) : at + dur;
      const ramp = Math.min(0.3, (end - at) / 3);
      const zExpr = o.piStyle === 'snap'
        ? `if(between(t,${fmtS(at)},${fmtS(end)}),${fmtS(z)},1)`
        : `if(between(t,${fmtS(at)},${fmtS(end)}),1+${fmtS(z - 1)}*min(1,min((t-${fmtS(at)})/${fmtS(ramp)},(${fmtS(end)}-t)/${fmtS(ramp)})),1)`;
      const FOCUS: Record<string, [number, number]> = { c: [0.5, 0.5], tl: [0.2, 0.2], tr: [0.8, 0.2], bl: [0.2, 0.8], br: [0.8, 0.8] };
      const [fx, fy] = FOCUS[o.piFocus] ?? FOCUS.c;
      const vf = `scale=${W}:${H},scale=w='max(${W},trunc(${W}*(${zExpr})/2)*2)':h='max(${H},trunc(${H}*(${zExpr})/2)*2)':eval=frame,crop=${W}:${H}:(iw-${W})*${fx}:(ih-${H})*${fy},setsar=1,format=yuv420p`;
      return {
        args: [...I, '-vf', vf, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `${o.piStyle === 'snap' ? 'Instant' : 'Smooth'} ${fmtS(z)}× punch-in zoom from ${fmtS(at)} s to ${fmtS(end)} s`,
      };
    }
    case 'freezeframe': {
      needVideo(p); needDur(p);
      const at = secs(o.ffAt), hold = num(o.ffHold);
      if (!Number.isFinite(at) || at < 0) throw new Error('Freeze moment must be seconds (1.5) or minutes:seconds (0:05).');
      if (at >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long — choose an earlier moment.`);
      if (!(hold >= 0.5 && hold <= 15)) throw new Error('Freeze length must be between 0.5 and 15 seconds.');
      const fps = Math.min(60, Math.max(10, Math.round(p.fps || 30))), rate = p.rate || 48000;
      const ch = [1, 2, 6, 8].includes(p.channels) ? p.channels : 2;
      const ly = ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[ch];
      const f: string[] = [];
      let segs = 0;
      const pads: string[] = [];
      if (at > 0.04) {
        f.push(`[0:V:0]trim=start=0:end=${fmtS(at)},setpts=PTS-STARTPTS,fps=${fps}[v0]`);
        if (p.audio) f.push(`[0:a:0]atrim=start=0:end=${fmtS(at)},asetpts=PTS-STARTPTS,${upmix(p.channels, ly)}aresample=${rate},aformat=sample_fmts=fltp:channel_layouts=${ly}[a0]`);
        pads.push(p.audio ? '[v0][a0]' : '[v0]'); segs++;
      }
      f.push(`[0:V:0]trim=start=${fmtS(at)}:end=${fmtS(Math.min(p.dur, at + 0.2))},trim=end_frame=1,tpad=stop_mode=clone:stop_duration=${fmtS(hold)},trim=duration=${fmtS(hold)},setpts=PTS-STARTPTS,fps=${fps}[vf]`);
      if (p.audio) f.push(`anullsrc=r=${rate}:cl=${ly},atrim=duration=${fmtS(hold)},asetpts=PTS-STARTPTS[af]`);
      pads.push(p.audio ? '[vf][af]' : '[vf]'); segs++;
      if (p.dur - at > 0.04) {
        f.push(`[0:V:0]trim=start=${fmtS(at)}:end=${fmtS(p.dur)},setpts=PTS-STARTPTS,fps=${fps}[v2]`);
        if (p.audio) f.push(`[0:a:0]atrim=start=${fmtS(at)}:end=${fmtS(p.dur)},asetpts=PTS-STARTPTS,${upmix(p.channels, ly)}aresample=${rate},aformat=sample_fmts=fltp:channel_layouts=${ly}[a2]`);
        pads.push(p.audio ? '[v2][a2]' : '[v2]'); segs++;
      }
      f.push(`${pads.join('')}concat=n=${segs}:v=1:a=${p.audio ? 1 : 0}[vc]${p.audio ? '[a]' : ''}`, '[vc]format=yuv420p[v]');
      return {
        args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', ...(p.audio ? ['-map', '[a]', ...aacArgs(160, ch, ly)] : ['-an']), ...X264(20), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Frozen at ${fmtS(at)} s for ${fmtS(hold)} s (${p.dur.toFixed(2)} s → ${(p.dur + hold).toFixed(2)} s)`,
      };
    }
    case 'speedramp': {
      needVideo(p); needDur(p);
      const a = secs(o.srFrom), b = secs(o.srTo), sp = num(o.srSpeed), outSp = num(o.srOutside ?? '1');
      if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error('Start and end must be times — seconds (1.5) or minutes:seconds (0:05).');
      if (!(b > a)) throw new Error('End time must be after start time.');
      if (a >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long.`);
      if (!(sp >= 0.25 && sp <= 8) || !(outSp >= 0.25 && outSp <= 8)) throw new Error('Speed must be between 0.25× and 8×.');
      if (sp === outSp) throw new Error('Choose a different speed for the middle section — both speeds are identical.');
      const end = Math.min(b, p.dur), fps = Math.min(60, Math.max(10, Math.round(p.fps || 30)));
      const parts: Array<{ s: number; e: number; x: number }> = [];
      if (a > 0.04) parts.push({ s: 0, e: a, x: outSp });
      parts.push({ s: a, e: end, x: sp });
      if (p.dur - end > 0.04) parts.push({ s: end, e: p.dur, x: outSp });
      const f: string[] = [];
      parts.forEach((pt, i) => {
        f.push(`[0:V:0]trim=start=${fmtS(pt.s)}:end=${fmtS(pt.e)},setpts=(PTS-STARTPTS)/${fmtS(pt.x)}[v${i}]`);
        if (p.audio) f.push(`[0:a:0]atrim=start=${fmtS(pt.s)}:end=${fmtS(pt.e)},asetpts=PTS-STARTPTS,${atempoChain(pt.x)}[a${i}]`);
      });
      if (parts.length === 1) {
        f.push(`[v0]fps=${fps},format=yuv420p[v]`);
        if (p.audio) f.push('[a0]anull[a]');
      } else {
        f.push(`${parts.map((_, i) => `[v${i}]${p.audio ? `[a${i}]` : ''}`).join('')}concat=n=${parts.length}:v=1:a=${p.audio ? 1 : 0}[vc]${p.audio ? '[a]' : ''}`, `[vc]fps=${fps},format=yuv420p[v]`);
      }
      const newDur = parts.reduce((sum, pt) => sum + (pt.e - pt.s) / pt.x, 0);
      return {
        args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', ...(p.audio ? ['-map', '[a]', ...aacArgs(160, p.channels, p.layout)] : ['-an']), ...X264(20), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Speed ramp: ${fmtS(a)}–${fmtS(end)} s at ${fmtS(sp)}× (rest ${fmtS(outSp)}×) → ${newDur.toFixed(2)} s`,
      };
    }
    case 'canvas': {
      needVideo(p); needDur(p);
      const start = String(o.cvStart ?? '').trim() === '' ? 0 : secs(o.cvStart), L = num(o.cvDur), F = num(o.cvFade);
      if (!Number.isFinite(start) || start < 0) throw new Error('Start time must be seconds (0) or minutes:seconds (0:05).');
      if (!(L >= 2 && L <= 15)) throw new Error('Loop length must be between 2 and 15 seconds (Spotify Canvas is 3–8 s).');
      if (!(F >= 0.25 && F <= L / 2)) throw new Error(`Crossfade must be between 0.25 s and half the loop length (${fmtS(L / 2)} s).`);
      if (start + L + F > p.dur + 0.05) throw new Error(`Need at least ${fmtS(L + F)} s after start (${fmtS(start)} s) for a ${fmtS(L)} s loop with ${fmtS(F)} s crossfade — this video is ${fmtS(p.dur)} s.`);
      const fps = Math.min(30, Math.max(15, Math.round(p.fps || 30))), vertical = o.cvShape !== 'keep';
      const W = vertical ? 720 : even(p.w || 1280), H = vertical ? 1280 : even(p.h || 720);
      const prep = vertical && o.cvFit === 'blur'
        ? `[0:V:0]trim=start=${fmtS(start)}:end=${fmtS(start + L + F)},setpts=PTS-STARTPTS,fps=${fps},split=2[p1][p2];[p1]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:2[bg];[p2]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1,format=yuv420p`
        : `[0:V:0]trim=start=${fmtS(start)}:end=${fmtS(start + L + F)},setpts=PTS-STARTPTS,fps=${fps},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,format=yuv420p`;
      const fc = [
        `${prep},split=2[s1][s2]`,
        `[s1]trim=start=${fmtS(F)}:end=${fmtS(L + F)},setpts=PTS-STARTPTS[a]`,
        `[s2]trim=start=0:end=${fmtS(F)},setpts=PTS-STARTPTS[b]`,
        `[a][b]xfade=transition=fade:duration=${fmtS(F)}:offset=${fmtS(L - F)},format=yuv420p[v]`,
      ].join(';');
      return {
        args: [...I, '-filter_complex', fc, '-map', '[v]', '-an', ...X264(20), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Seamless ${fmtS(L)} s loop (${W} × ${H}, ${fmtS(F)} s crossfade seam, silent for Spotify Canvas / social loops)`,
      };
    }
    case 'teaser': {
      needVideo(p); needDur(p);
      const count = Math.round(num(o.tsCount)), len = num(o.tsClipLen);
      if (!(count >= 2 && count <= 10)) throw new Error('Choose between 2 and 10 teaser clips.');
      if (!(len >= 0.5 && len <= 10)) throw new Error('Each teaser clip must be between 0.5 and 10 seconds.');
      if (count * len >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long — ${count} clips of ${fmtS(len)} s would exceed its length.`);
      const fps = Math.min(30, Math.max(15, Math.round(p.fps || 30)));
      const buildTeaser = (clips: Array<[number, number]>, fromScenes: boolean): Built => {
        const f: string[] = [];
        clips.forEach(([a, b], i) => {
          f.push(`[0:V:0]trim=start=${fmtS(a)}:end=${fmtS(b)},setpts=PTS-STARTPTS,fps=${fps}[v${i}]`);
          if (p.audio) f.push(`[0:a:0]atrim=start=${fmtS(a)}:end=${fmtS(b)},asetpts=PTS-STARTPTS[a${i}]`);
        });
        f.push(`${clips.map((_, i) => `[v${i}]${p.audio ? `[a${i}]` : ''}`).join('')}concat=n=${clips.length}:v=1:a=${p.audio ? 1 : 0}[vc]${p.audio ? '[a]' : ''}`, '[vc]format=yuv420p[v]');
        return {
          args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', ...(p.audio ? ['-map', '[a]', ...aacArgs(160, p.channels, p.layout)] : ['-an']), ...X264(20), '-movflags', '+faststart', 'out.mp4'],
          outputs: ['out.mp4'],
          note: `Teaser of ${clips.length} clips (${fmtS(len)} s each, ${fromScenes ? 'picked at scene changes' : 'evenly spaced'}): ${clips.map(([a]) => clock(a)).join(', ')}`,
        };
      };
      if (o.tsMode === 'even') return buildTeaser(pickTeaserClips([], p.dur, count, len), false);
      return {
        args: [...I, '-map', '0:V:0', '-vf', 'scdet=t=10', '-an', '-f', 'null', '-'], outputs: [],
        preview: buildTeaser(pickTeaserClips([], p.dur, count, len), true).args,
        then: (log) => {
          const sc = parseSceneTimes(log);
          return buildTeaser(pickTeaserClips(sc, p.dur, count, len), sc.length > 0);
        },
      };
    }
    case 'scenesplit': {
      needVideo(p); needDur(p);
      const th = ({ low: 18, medium: 12, high: 8 } as Record<string, number>)[o.ssSens] ?? 12;
      const minLen = num(o.ssMin ?? '0.5');
      if (!(minLen >= 0.2 && minLen <= 30)) throw new Error('Minimum clip length must be between 0.2 and 30 seconds.');
      return {
        args: [...I, '-map', '0:V:0', '-vf', `scdet=t=${th}`, '-an', '-f', 'null', '-'], outputs: [],
        preview: [...I, '-map', '0:V:0', ...(p.audio ? ['-map', '0:a:0'] : ['-an']), ...X264(20), '-sc_threshold', '0', '-force_key_frames', 'CUT_TIMES', ...(p.audio ? aacArgs(160, p.channels, p.layout) : []), '-f', 'segment', '-segment_times', 'CUT_TIMES', '-reset_timestamps', '1', 'scene-%03d.mp4'],
        then: (log) => {
          const cuts = filterSceneCuts(parseSceneTimes(log), p.dur, minLen);
          if (!cuts.length) throw new Error('No scene cuts were found — try higher sensitivity (or shorter minimum clip length).');
          const list = cuts.map(fmtS).join(',');
          return {
            args: [...I, '-map', '0:V:0', ...(p.audio ? ['-map', '0:a:0'] : ['-an']), ...X264(20), '-sc_threshold', '0', '-force_key_frames', list, ...(p.audio ? aacArgs(160, p.channels, p.layout) : []), '-f', 'segment', '-segment_times', list, '-reset_timestamps', '1', 'scene-%03d.mp4'],
            outputs: [], pattern: /^scene-\d{3}\.mp4$/, zip: 'scene-clips',
            note: `Split at ${cuts.length} scene cut${cuts.length > 1 ? 's' : ''} (${cuts.map(clock).join(', ')}) into ${cuts.length + 1} clips`,
          };
        },
      };
    }
    // ================================================================ creator set F (task #30)
    case 'repair': {
      needAudio(p);
      const parts: string[] = [];
      const labels: string[] = [];
      if (o.rpDeclip) { parts.push('adeclip'); labels.push('de-clip'); }
      if (o.rpDeclick) { parts.push('adeclick'); labels.push('de-click'); }
      const dn = ({ light: 'afftdn=nf=-30', medium: 'afftdn=nf=-25', strong: 'afftdn=nf=-20' } as Record<string, string>)[o.rpDenoise];
      if (dn) { parts.push(dn); labels.push(`denoise (${o.rpDenoise})`); }
      if (o.rpDialogue) {
        if (p.channels !== 2) throw new Error('Dialogue boost requires stereo sound (it extracts and lifts the centre voice) — turn it off for mono or surround files.');
        // dialoguenhance takes stereo and outputs 3.0 (FL, FR, FC); mix the enhanced centre back into stereo with limiter
        parts.push('dialoguenhance=original=1:enhance=1.5', 'pan=stereo|c0=c0+0.9*c2|c1=c1+0.9*c2', 'alimiter=limit=0.97:level=false:latency=true');
        labels.push('dialogue boost');
      }
      if (!parts.length) throw new Error('Turn on at least one repair step — nothing is selected.');
      return soundJob(c, base, parts.join(','), p.channels, p.layout, `Audio repaired (${labels.join(', ')})${p.video ? ' — video copied untouched' : ''}`);
    }
    case 'obstracks': {
      const tracks = audioTracksOf(p);
      if (tracks.length < 2) throw new Error('This file has fewer than 2 audio tracks — OBS multi-track works on files with 2 or more audio streams.');
      const mode = o.obsMode === 'mix' ? 'mix' : o.obsMode === 'keep' ? 'keep' : 'extract';
      const rawSel = String(o.obsTracks ?? '').trim();
      const picked = rawSel
        ? [...new Set(rawSel.split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n < tracks.length))]
        : mode === 'keep' ? [0] : tracks.map((t) => t.idx);
      if (!picked.length) throw new Error('Select at least one audio track.');
      if (mode === 'extract') {
        const fmt = o.obsFmt === 'mp3' ? 'mp3' : o.obsFmt === 'wav' ? 'wav' : 'm4a';
        const args: string[] = [...I], outputs: string[] = [], used = new Set<string>();
        for (const k of picked) {
          const tr = tracks[k];
          const slug = tr.title.replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
          let out = `track-${k + 1}${slug ? `-${slug}` : ''}.${fmt}`;
          if (used.has(out)) out = `track-${k + 1}.${fmt}`;
          used.add(out);
          const enc = fmt === 'mp3' ? mp3Args('v2') : fmt === 'wav' ? ['-c:a', 'pcm_s16le'] : aacArgs(192, tr.ch || 2, tr.layout);
          args.push('-map', `0:a:${k}`, '-vn', ...enc, out);
          outputs.push(out);
        }
        return { args, outputs, zip: 'tracks', note: `Extracted ${outputs.length} of ${tracks.length} audio tracks as ${fmt.toUpperCase()}` };
      }
      if (mode === 'keep') {
        if (picked.length !== 1) throw new Error('Choose a single audio track to keep.');
        const k = picked[0], tr = tracks[k];
        if (isAudio) {
          const ext = AUDIO_EXT[tr.codec] || 'mka';
          return { args: [...I, '-map', `0:a:${k}`, '-c:a', 'copy', `out.${ext}`], outputs: [`out.${ext}`], note: `Kept ${tr.label} (stream copied)` };
        }
        const ext = videoOutExt(base);
        const canCopy = ext === 'mkv' || (ext === 'webm' ? /^(opus|vorbis)$/.test(tr.codec) : /^(aac|mp3|ac3|eac3|alac|opus)$/.test(tr.codec));
        const aEnc = canCopy ? ['-c:a', 'copy'] : reAudioFor(ext, tr.ch || 2, tr.layout);
        return { args: [...I, '-map', '0:V:0', '-map', `0:a:${k}`, '-c:v', 'copy', ...aEnc, `out.${ext}`], outputs: [`out.${ext}`], note: `Kept ${tr.label} (video copied untouched)` };
      }
      if (picked.length < 2) throw new Error('Choose at least 2 tracks to mix together.');
      const selTracks = picked.map((k) => tracks[k]);
      const outCh = selTracks.every((t) => t.ch === 1) ? 1 : 2, ly = outCh === 1 ? 'mono' : 'stereo';
      const f = selTracks.map((t, i) => `[0:a:${t.idx}]${upmix(t.ch || 2, ly)}aresample=48000,aformat=sample_fmts=fltp:channel_layouts=${ly}[t${i}]`);
      f.push(`${selTracks.map((_, i) => `[t${i}]`).join('')}amix=inputs=${selTracks.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.97:level=false:latency=true[a]`);
      const note = `Mixed ${selTracks.length} tracks (${selTracks.map((t) => t.title || `Track ${t.idx + 1}`).join(' + ')})${p.video ? ' — video copied untouched' : ''}`;
      if (isAudio) { const [ext, enc] = audioOut(base, outCh); return { args: [...I, '-filter_complex', f.join(';'), '-map', '[a]', ...enc, `out.${ext}`], outputs: [`out.${ext}`], note }; }
      const ext = videoOutExt(base);
      return { args: [...I, '-filter_complex', f.join(';'), '-map', '0:V:0', '-map', '[a]', '-c:v', 'copy', ...reAudioFor(ext, outCh, ly), `out.${ext}`], outputs: [`out.${ext}`], note };
    }
    case 'gapsplit': {
      needAudio(p); needDur(p);
      const lvl = num(o.gsLevel ?? '-40'), gap = num(o.gsGap ?? '1.5'), minTrack = num(o.gsMinTrack ?? '3');
      if (!(lvl >= -80 && lvl <= -10)) throw new Error('Silence threshold must be between −80 dB and −10 dB.');
      if (!(gap >= 0.2 && gap <= 30)) throw new Error('Minimum gap length must be between 0.2 and 30 seconds.');
      if (!(minTrack >= 0.5)) throw new Error('Minimum track length must be at least 0.5 seconds.');
      if (minTrack * 2 >= p.dur) throw new Error(`The file is only ${fmtS(p.dur)} s long — lower the minimum track length so at least two parts can fit.`);
      const [aExt, aEnc] = audioOut(isAudio ? base : 'm4a', p.channels, p.layout);
      const outPattern = isAudio ? `track-%03d.${aExt}` : 'track-%03d.mp4';
      const buildSeg = (list: string) => isAudio
        ? [...I, '-vn', ...aEnc, '-f', 'segment', '-segment_times', list, '-reset_timestamps', '1', '-segment_start_number', '1', outPattern]
        : [...I, '-map', '0:V:0', '-map', '0:a:0', ...X264(20), '-sc_threshold', '0', '-force_key_frames', list, ...aacArgs(160, p.channels, p.layout), '-f', 'segment', '-segment_times', list, '-reset_timestamps', '1', '-segment_start_number', '1', outPattern];
      return {
        args: [...I, '-map', '0:a:0', '-af', `silencedetect=noise=${fmtS(lvl)}dB:d=${fmtS(gap)}`, '-f', 'null', '-'], outputs: [],
        preview: buildSeg('GAP_TIMES'),
        then: (log) => {
          const cuts = gapCutPoints(stretchesOf(log).silence, p.dur, minTrack);
          if (!cuts.length) throw new Error('No internal silent gaps were found — try a louder silence threshold or a shorter gap length.');
          const list = cuts.map(fmtS).join(',');
          return {
            args: buildSeg(list),
            outputs: [], pattern: isAudio ? new RegExp(`^track-\\d{3}\\.${aExt}$`) : /^track-\d{3}\.mp4$/, zip: 'tracks',
            note: `Split at ${cuts.length} silent gap${cuts.length > 1 ? 's' : ''} (${cuts.map(clock).join(', ')}) into ${cuts.length + 1} tracks`,
          };
        },
      };
    }
    case 'karaoke': {
      needAudio(p);
      if (p.channels !== 2) throw new Error(`Karaoke centre removal requires stereo audio (left − right phase cancellation) — this file is ${p.channels === 1 ? 'mono' : p.layout || `${p.channels} channels`}.`);
      const cutoff = num(o.krCutoff ?? '120');
      if (o.krBass && !(cutoff >= 60 && cutoff <= 300)) throw new Error('Bass-keep cutoff must be between 60 Hz and 300 Hz.');
      const honesty = 'Phase-cancellation centre removal (L − R), not an AI vocal remover: works only on stereo tracks where vocals are panned dead centre.';
      if (!o.krBass) {
        return soundJob(c, base, 'pan=stereo|c0=c0-c1|c1=c1-c0', 2, 'stereo', honesty);
      }
      const fc = `[0:a:0]asplit=2[hi][lo];[hi]highpass=f=${fmtS(cutoff)},pan=stereo|c0=c0-c1|c1=c1-c0[side];[lo]lowpass=f=${fmtS(cutoff)}[bass];[side][bass]amix=inputs=2:normalize=0,alimiter=limit=0.97:level=false:latency=true[a]`;
      const note = `Centred vocals cancelled (keeping bass below ${Math.round(cutoff)} Hz). ${honesty}`;
      if (isAudio) { const [ext, enc] = audioOut(base, 2, 'stereo'); return { args: [...I, '-filter_complex', fc, '-map', '[a]', ...enc, `out.${ext}`], outputs: [`out.${ext}`], note }; }
      const ext = videoOutExt(base);
      return { args: [...I, '-filter_complex', fc, '-map', '0:V:0', '-map', '[a]', '-c:v', 'copy', ...reAudioFor(ext, 2, 'stereo'), `out.${ext}`], outputs: [`out.${ext}`], note };
    }
    case 'micsync': {
      buildMicSyncExtract(c, o);
      // Preview / native command template (in the browser, runOne extracts 8 kHz PCM and finds exact lag via audio.wasm FFT)
      const ext = isAudio ? audioOut(base, c.p2?.channels || 2, c.p2?.layout || '')[0] : videoOutExt(base);
      const enc = isAudio ? audioOut(base, c.p2?.channels || 2, c.p2?.layout || '')[1] : reAudioFor(ext, c.p2?.channels || 2, c.p2?.layout || '');
      const fc = o.msMode === 'mix'
        ? '[1:a:0]atrim=start=OFFSET_SEC,asetpts=PTS-STARTPTS[mic];[0:a:0][mic]amix=inputs=2:duration=first:normalize=0[a]'
        : '[1:a:0]atrim=start=OFFSET_SEC,asetpts=PTS-STARTPTS[a]';
      return {
        args: [...I, '-i', c.in2!, '-filter_complex', fc, ...(isAudio ? ['-map', '[a]'] : ['-map', '0:V:0', '-map', '[a]', '-c:v', 'copy']), ...enc, `out.${ext}`],
        outputs: [`out.${ext}`],
        note: 'Offset is measured automatically by FFT cross-correlation in WebAssembly when you click Run.',
      };
    }
    // ================================================================ creator set G (task #31)
    case 'autofix': {
      needVideo(p);
      const { vf, labels } = autofixFilter(o);
      return {
        args: [...I, '-vf', vf, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Auto picture clean-up (${labels.join(', ')})`,
      };
    }
    case 'looks': {
      needVideo(p);
      const { vf, labels } = looksFilter(o, p);
      return {
        args: [...I, '-vf', vf, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Look applied: ${labels.join(', ')}`,
      };
    }
    // ================================================================ creator set H (task #32)
    case 'progressbar': {
      needVideo(p); needDur(p);
      const rawCol = String(o.pbColour || '#ef4444').trim();
      if (!/^#?[0-9a-f]{6}$/i.test(rawCol)) throw new Error('Progress bar colour must be a hex colour like #ef4444.');
      const hex = rawCol.replace('#', '').toUpperCase();
      const bh = Math.round(num(o.pbHeight ?? '10'));
      if (!(bh >= 2 && bh <= 80)) throw new Error('Bar height must be between 2 and 80 pixels.');
      const W = even(p.w || 1280), H = even(p.h || 720), fps = Math.min(60, Math.max(15, Math.round(p.fps || 30)));
      const clampedH = Math.min(Math.floor(H / 4), bh), y = o.pbPos === 'top' ? '0' : 'H-h';
      const f = [
        ...(o.pbTrack ? [`color=c=black@0.35:s=${W}x${clampedH}:r=${fps},format=rgba[trk]`, `[0:V:0][trk]overlay=x=0:y=${y}:shortest=1[v0]`] : []),
        `color=c=0x${hex}:s=${W}x${clampedH}:r=${fps}[bar]`,
        `[${o.pbTrack ? 'v0' : '0:V:0'}][bar]overlay=x='-W+W*t/${fmtS(p.dur)}':y=${y}:shortest=1,format=yuv420p[v]`,
      ];
      return {
        args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', ...(p.audio ? ['-map', '0:a:0', ...ACOPY(p)] : ['-an']), ...X264(20), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Progress bar along ${o.pbPos === 'top' ? 'top' : 'bottom'} (${clampedH} px, #${hex})`,
      };
    }
    case 'countdown': {
      const dur = Math.round(num(o.cdSec ?? '10'));
      if (!(dur >= 2 && dur <= 600)) throw new Error('Countdown duration must be between 2 and 600 seconds.');
      const PRESET_HEAD: Record<string, string> = { starting: 'Starting soon', brb: 'Be right back', countdown: 'Starting in' };
      const head = (o.cdPreset === 'custom' ? String(o.cdText ?? '') : PRESET_HEAD[o.cdPreset] ?? String(o.cdText ?? '')).trim();
      if (!head) throw new Error('Type a heading for the countdown screen.');
      const sub = String(o.cdSub ?? '').trim();
      const [W, H] = ({ '1920x1080': [1920, 1080], '1080x1920': [1080, 1920] } as Record<string, number[]>)[o.cdRes] ?? [1280, 720];
      const BG: Record<string, string> = { indigo: '0x1e1b4b', slate: '0x0f172a', black: '0x09090b', ocean: '0x0c4a6e' };
      const bgHex = BG[o.cdBg] ?? BG.indigo;
      const fsHead = Math.round(H * 0.075), fsClock = Math.round(H * 0.16), fsSub = Math.round(H * 0.042);
      const writes: Array<[string, string]> = [['/work/cd-head.txt', head]];
      const vfParts = [
        `drawtext=fontfile=/fonts/NotoSans_700Bold.ttf:textfile=/work/cd-head.txt:fontcolor=white:fontsize=${fsHead}:x=(w-text_w)/2:y=h*0.28`,
        `drawtext=fontfile=/fonts/NotoSans_700Bold.ttf:text='%{eif\\:trunc(max(0,${dur}-t)/60)\\:d\\:2}\\:%{eif\\:mod(trunc(max(0,${dur}-t)),60)\\:d\\:2}':fontcolor=white:fontsize=${fsClock}:x=(w-text_w)/2:y=h*0.46`,
      ];
      if (sub) {
        writes.push(['/work/cd-sub.txt', sub]);
        vfParts.push(`drawtext=fontfile=/fonts/NotoSans_400Regular.ttf:textfile=/work/cd-sub.txt:fontcolor=0xcbd5e1:fontsize=${fsSub}:x=(w-text_w)/2:y=h*0.72`);
      }
      vfParts.push('format=yuv420p');
      // Music: optional 2nd file if provided, else the main file when the user picked an audio file
      const musicIn = c.in2 && (!c.p2 || c.p2.audio) ? c.in2 : (isAudio ? c.in1 : '');
      const musicProbe = c.in2 ? c.p2 : p;
      const args: string[] = ['-f', 'lavfi', '-i', `color=c=${bgHex}:s=${W}x${H}:r=25:d=${dur}`];
      if (musicIn) {
        const fadeOut = Math.min(1, dur / 3);
        args.push('-stream_loop', '-1', '-i', musicIn, '-map', '0:v:0', '-map', '1:a:0', '-vf', vfParts.join(','), '-af', `atrim=end=${dur},afade=t=out:st=${fmtS(Math.max(0, dur - fadeOut))}:d=${fmtS(fadeOut)}`, ...X264(20), ...aacArgs(160, musicProbe?.channels || 2, musicProbe?.layout || ''), '-t', String(dur), '-movflags', '+faststart', 'out.mp4');
      } else {
        args.push('-vf', vfParts.join(','), '-an', ...X264(20), '-t', String(dur), '-movflags', '+faststart', 'out.mp4');
      }
      return { args, outputs: ['out.mp4'], writes, fonts: true, note: `${dur} s countdown screen (${W} × ${H}, “${head}”${musicIn ? ', with looped music' : ''})` };
    }
    case 'timecode': {
      needVideo(p);
      const H = even(p.h || 720), fps = Math.min(60, Math.max(10, Math.round(p.fps || 25)));
      const fs = Math.max(16, Math.round(H * ({ small: 0.036, medium: 0.052, large: 0.072 }[o.tcSize] ?? 0.052)));
      const pad = Math.max(8, Math.round(H * 0.03));
      const POS: Record<string, string> = { tl: `x=${pad}:y=${pad}`, tr: `x=w-tw-${pad}:y=${pad}`, bl: `x=${pad}:y=h-th-${pad}`, br: `x=w-tw-${pad}:y=h-th-${pad}` };
      const pos = POS[o.tcPos2] ?? POS.bl;
      let dt: string, note: string;
      if (o.tcMode === 'smpte') {
        dt = `drawtext=fontfile=/fonts/NotoSans_700Bold.ttf:timecode='00\\:00\\:00\\:00':r=${fps}:fontcolor=white:fontsize=${fs}:box=1:boxcolor=black@0.55:boxborderw=6:${pos},format=yuv420p`;
        note = `Burned-in SMPTE timecode (${fps} fps)`;
      } else if (o.tcMode === 'dashcam') {
        const typed = String(o.tcDate ?? '').trim();
        const epoch = typed ? (Number.isFinite(Date.parse(typed.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(typed) ? '' : 'Z'))) ? Math.floor(Date.parse(typed.replace(' ', 'T') + (/[zZ]|[+-]\d{2}:?\d{2}$/.test(typed) ? '' : 'Z')) / 1000) : NaN) : (creationEpochOf(p) ?? NaN);
        if (!Number.isFinite(epoch)) throw new Error('This file has no creation_time metadata — type a start date and time (e.g. 2026-12-21 14:30:00) for the dashcam clock.');
        dt = `drawtext=fontfile=/fonts/NotoSans_700Bold.ttf:text='%{pts\\:gmtime\\:${epoch}}':fontcolor=white:fontsize=${fs}:box=1:boxcolor=black@0.55:boxborderw=6:${pos},format=yuv420p`;
        note = `Burned-in dashcam date/clock (from ${new Date(epoch * 1000).toISOString().replace('T', ' ').slice(0, 19)} UTC)`;
      } else {
        dt = `drawtext=fontfile=/fonts/NotoSans_700Bold.ttf:text='%{pts\\:hms}':fontcolor=white:fontsize=${fs}:box=1:boxcolor=black@0.55:boxborderw=6:${pos},format=yuv420p`;
        note = 'Burned-in elapsed timecode (HH:MM:SS.mmm)';
      }
      return { args: [...I, '-vf', dt, ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'], outputs: ['out.mp4'], fonts: true, note };
    }
    case 'tiktokcaps': {
      needVideo(p);
      if (!c.in2) throw new Error('Choose a subtitle file (.srt or .vtt) for the captions.');
      if (!/^(srt|vtt)$/i.test(c.ext2 || '')) throw new Error('TikTok captions read .srt or .vtt subtitle files.');
      const cues = parseSrt(c.text2 || '');
      if (!cues.length) throw new Error('No timed subtitle cues were found in this file — check that it is a valid .srt or .vtt file.');
      const W = even(p.w || 1080), H = even(p.h || 1920);
      const ass = tiktokAss(cues, { pos: o.ttPos || 'middle', size: o.ttSize || 'large', highlight: o.ttHighlight || 'yellow', wordsPerLine: Number(o.ttWords) || 4 }, W, H);
      return {
        args: [...I, '-vf', 'ass=filename=/work/tiktok.ass:fontsdir=/fonts,format=yuv420p', ...X264(20), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'], writes: [['/work/tiktok.ass', ass]], fonts: true,
        note: `Word-by-word captions burned in (${cues.length} cues, ${o.ttHighlight} highlight)`,
      };
    }
    case 'blurbox': {
      needVideo(p);
      let [x, y, w, hh] = [o.blX, o.blY, o.blW, o.blH].map((v) => Math.round(num(v)));
      if (![x, y, w, hh].every(Number.isFinite) || w < 4 || hh < 4) throw new Error('Draw a box over the area to blur on the picture (or type its pixels).');
      const W = p.w || 1e9, H = p.h || 1e9;
      if (x >= W - 2 || y >= H - 2 || x + w <= 2 || y + hh <= 2) throw new Error('The blur box is outside the picture.');
      if (x < 0) { w += x; x = 0; } if (y < 0) { hh += y; y = 0; }
      w = even(Math.min(w, W - x)); hh = even(Math.min(hh, H - y));
      const from = String(o.blFrom ?? '').trim() === '' ? 0 : secs(o.blFrom);
      const toRaw = String(o.blTo ?? '').trim();
      const to = toRaw === '' ? (p.dur || Infinity) : secs(toRaw);
      if (!Number.isFinite(from) || from < 0) throw new Error('Start time must be seconds (0.5) or minutes:seconds (0:05).');
      if (!Number.isFinite(to) || to <= from) throw new Error('End time must be after start time.');
      if (p.dur && from >= p.dur) throw new Error(`The video is only ${fmtS(p.dur)} s long — start the blur earlier.`);
      const req = Math.max(2, Math.min(40, Math.round(num(o.blStrength ?? '14'))));
      // boxblur chroma plane radius must be <= min(w,h)/4 in yuv420p
      const r = Math.max(1, Math.min(req, Math.floor(Math.min(w, hh) / 4)));
      const whole = from <= 0.001 && (!Number.isFinite(to) || (p.dur > 0 && to >= p.dur - 0.01));
      const en = whole ? '' : `:enable='between(t,${fmtS(from)},${fmtS(Math.min(to, p.dur || to))})'`;
      const fc = `[0:V:0]split=2[bg][fg];[fg]crop=${w}:${hh}:${x}:${y},boxblur=${r}:2[bl];[bg][bl]overlay=${x}:${y}${en},format=yuv420p[v]`;
      return {
        args: [...I, '-filter_complex', fc, '-map', '[v]', ...(p.audio ? ['-map', '0:a:0', ...ACOPY(p)] : ['-an']), ...X264(20), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Blurred ${w} × ${hh} box at (${x}, ${y})${whole ? ' for the whole video' : ` from ${fmtS(from)} s to ${fmtS(Math.min(to, p.dur || to))} s`}`,
      };
    }
    case 'endscreen': {
      needVideo(p); needDur(p);
      const dur = num(o.esDur ?? '10');
      if (!(dur >= 2 && dur <= 20)) throw new Error('End screen length must be between 2 and 20 seconds (YouTube allows 5–20 s).');
      const W = even(p.w || 1280), H = even(p.h || 720), fps = Math.min(60, Math.max(15, Math.round(p.fps || 30)));
      const cta = String(o.esText ?? 'Thanks for watching!').trim() || 'Thanks for watching!';
      const BG: Record<string, string> = { indigo: '0x1e1b4b', black: '0x09090b' };
      if (o.esMode === 'append') {
        const bgHex = BG[o.esBg] ?? '0x1e1b4b';
        const ass = titleCardAss(cta, 'Subscribe & watch next', { dur, light: false, accent: 'indigo' }, W, H);
        const f = [
          `[0:V:0]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p[mv]`,
          `color=c=${bgHex}:s=${W}x${H}:r=${fps}:d=${fmtS(dur)},ass=filename=/work/endcard.ass:fontsdir=/fonts,setsar=1,format=yuv420p[ec]`,
        ];
        if (p.audio) {
          const rate = p.rate || 48000, ch = [1, 2, 6, 8].includes(p.channels) ? p.channels : 2;
          const ly = ({ 1: 'mono', 2: 'stereo', 6: '5.1', 8: '7.1' } as Record<number, string>)[ch];
          f.push(`[0:a:0]${upmix(p.channels, ly)}aresample=${rate},aformat=sample_fmts=fltp:channel_layouts=${ly},asetpts=PTS-STARTPTS[ma]`);
          f.push(`anullsrc=r=${rate}:cl=${ly},atrim=duration=${fmtS(dur)},asetpts=PTS-STARTPTS[ea]`);
          f.push('[mv][ma][ec][ea]concat=n=2:v=1:a=1[v][a]');
          return {
            args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', '-map', '[a]', ...X264(20), ...aacArgs(160, ch, ly), '-movflags', '+faststart', 'out.mp4'],
            outputs: ['out.mp4'], writes: [['/work/endcard.ass', ass]], fonts: true,
            note: `Appended ${fmtS(dur)} s YouTube end card (${p.dur.toFixed(1)} s → ${(p.dur + dur).toFixed(1)} s)`,
          };
        }
        f.push('[mv][ec]concat=n=2:v=1:a=0[v]');
        return {
          args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', '-an', ...X264(20), '-movflags', '+faststart', 'out.mp4'],
          outputs: ['out.mp4'], writes: [['/work/endcard.ass', ass]], fonts: true,
          note: `Appended ${fmtS(dur)} s YouTube end card (${p.dur.toFixed(1)} s → ${(p.dur + dur).toFixed(1)} s)`,
        };
      }
      // Corner mode: last `dur` seconds shrunk into a corner leaving room for YouTube end-screen cards
      if (dur >= p.dur - 0.1) throw new Error(`The video is only ${fmtS(p.dur)} s long — choose a shorter end screen, or switch to “Append an end card”.`);
      const cut = p.dur - dur, sw = even(W * 0.44), sh = even(H * 0.44), m = Math.round(W * 0.045);
      const pos = (CORNER[o.esPos] ?? CORNER.tl)(m);
      const ass = assFor(cta, { pos: o.esPos?.startsWith('b') ? 'top' : 'bottom', size: 'small', colour: 'white', box: true }, W, H);
      const tailBg = o.esBg === 'blur'
        ? `[t1]boxblur=20:2,eq=brightness=-0.18[ebg]`
        : `color=c=${BG[o.esBg] ?? '0x1e1b4b'}:s=${W}x${H}:r=${fps}:d=${fmtS(dur)}[ebg]`;
      const f = [
        `[0:V:0]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p,split=2[s0][s1]`,
        `[s0]trim=start=0:end=${fmtS(cut)},setpts=PTS-STARTPTS[pre]`,
        `[s1]trim=start=${fmtS(cut)}:end=${fmtS(p.dur)},setpts=PTS-STARTPTS${o.esBg === 'blur' ? ',split=2[t1][t2]' : '[t2]'}`,
        tailBg,
        `[t2]scale=${sw}:${sh}[small]`,
        `[ebg][small]overlay=${pos}:shortest=1,ass=filename=/work/endcta.ass:fontsdir=/fonts,format=yuv420p[end]`,
        '[pre][end]concat=n=2:v=1:a=0,format=yuv420p[v]',
      ];
      return {
        args: [...I, '-filter_complex', f.join(';'), '-map', '[v]', ...(p.audio ? ['-map', '0:a:0', ...ACOPY(p)] : ['-an']), ...X264(20), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'], writes: [['/work/endcta.ass', ass]], fonts: true,
        note: `Last ${fmtS(dur)} s shrunk into corner for YouTube end-screen cards (audio copied untouched)`,
      };
    }
    // ================================================================ creator set I (task #33)
    case 'vfr2cfr': {
      needVideo(p);
      const fps = String(o.cfrFps || '30');
      if (!/^\d+(?:\.\d+)?$/.test(fps) || !(+fps >= 10 && +fps <= 120)) throw new Error('Choose a frame rate between 10 and 120 fps.');
      const crf = Math.max(14, Math.min(28, Math.round(num(o.cfrCrf ?? '18'))));
      return {
        args: [...I, '-map', '0:V:0', ...(p.audio ? ['-map', '0:a:0'] : ['-an']), '-fps_mode', 'cfr', '-r', fps, ...X264(crf), ...ACOPY(p), '-movflags', '+faststart', 'out.mp4'],
        outputs: ['out.mp4'],
        note: `Converted to constant ${fps} fps (CFR, CRF ${crf}, audio copied untouched) — ready for video editors`,
      };
    }
    case 'drift': {
      needAudio(p);
      if (o.drMode === 'async') {
        return soundJob(c, base, 'aresample=async=1000:first_pts=0', p.channels, p.layout, `Resampled audio timestamps (aresample=async=1000)${p.video ? ' — video copied untouched' : ''}`);
      }
      const span = secs(String(o.drSpan ?? ''));
      const errMs = num(o.drErr);
      const dir = o.drDir === 'early' ? 'early' : 'late';
      const ratio = driftRatio(span, errMs, dir);
      const ppm = Math.round((ratio - 1) * 1e6);
      return soundJob(c, base, atempoChain(ratio), p.channels, p.layout,
        `Audio speed adjusted by ${ratio.toFixed(6)}× (${ppm >= 0 ? '+' : ''}${ppm} ppm to fix ${fmtS(errMs)} ms ${dir} drift over ${fmtS(span)} s)${p.video ? ' — video copied untouched' : ''}`);
    }
    case 'editmeta': {
      const tags: Array<[string, string]> = [
        ['title', String(o.emTitle ?? '').trim()],
        ['artist', String(o.emArtist ?? '').trim()],
        ['album', String(o.emAlbum ?? '').trim()],
        ['date', String(o.emYear ?? '').trim()],
        ['comment', String(o.emComment ?? '').trim()],
      ].filter(([, v]) => !!v) as Array<[string, string]>;
      if (!tags.length && !c.in2) throw new Error('Type at least one metadata field (title, artist, album…) or choose a cover picture.');
      const metaArgs = tags.flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
      if (c.in2) {
        if (/^(wav|ogg|opus|webm)$/i.test(base)) throw new Error(`${base.toUpperCase()} does not support embedded cover art here — convert to MP4, M4A, MP3 or MKV first, or edit text tags only.`);
        if (base === 'mp3') {
          return {
            args: [...I, '-i', c.in2, '-map', '0:a:0', '-map', '1:v:0', '-c:a', 'copy', '-c:v', 'png', '-id3v2_version', '3', '-metadata:s:v', 'title=Album cover', '-metadata:s:v', 'comment=Cover (front)', ...metaArgs, 'out.mp3'],
            outputs: ['out.mp3'], note: `Updated ID3 tags & embedded cover art (audio stream copied)`,
          };
        }
        if (isAudio) {
          const outExt = /^(m4a|m4b|flac|mka)$/.test(base) ? base : 'm4a';
          const enc = outExt === 'm4a' || outExt === 'm4b' ? (p.acodec === 'aac' ? ['-c:a', 'copy'] : aacArgs(192, p.channels, p.layout)) : ['-c:a', 'copy'];
          return {
            args: [...I, '-i', c.in2, '-map', '0:a:0', '-map', '1:v:0', ...enc, '-c:v', 'png', '-disposition:v:0', 'attached_pic', ...metaArgs, ...(outExt === 'm4b' ? ['-f', 'mp4'] : []), `out.${outExt}`],
            outputs: [`out.${outExt}`], note: `Updated metadata & embedded cover picture`,
          };
        }
        const outExt = videoOutExt(base);
        return {
          args: [...I, '-i', c.in2, '-map', '0:V:0', '-map', '0:a?', '-map', '1:v:0', '-c:v:0', 'copy', '-c:a', 'copy', '-c:v:1', 'png', '-disposition:v:1', 'attached_pic', ...metaArgs, ...(outExt === 'mp4' ? ['-movflags', '+faststart'] : []), `out.${outExt}`],
          outputs: [`out.${outExt}`], note: `Updated metadata & embedded cover art (video & audio copied untouched)`,
        };
      }
      const outExt = isAudio ? (AUDIO_EXT[p.acodec] || base || 'm4a') : videoOutExt(base);
      return {
        args: [...I, '-map', '0', '-c', 'copy', ...metaArgs, ...(outExt === 'mp4' ? ['-movflags', '+faststart'] : []), `out.${outExt}`],
        outputs: [`out.${outExt}`], note: `Updated ${tags.length} metadata tag${tags.length > 1 ? 's' : ''} (streams copied untouched)`,
      };
    }
    case 'chapters': {
      const chs = parseChapterLines(String(o.chList ?? ''), p.dur);
      const ffmeta = buildFfmetadata(chs);
      if (/^(wav|mp3|gif)$/i.test(base)) throw new Error(`Chapter markers work best in MP4, M4A, M4B, MOV or MKV — convert this .${base} file first.`);
      const outExt = isAudio ? (base === 'm4b' ? 'm4b' : 'm4a') : videoOutExt(base);
      const canCopy = !isAudio || p.acodec === 'aac' || p.acodec === 'alac';
      return {
        args: [...I, '-i', '/work/chapters.txt', '-map', '0', '-map_metadata', '0', '-map_chapters', '1', ...(canCopy ? ['-c', 'copy'] : aacArgs(192, p.channels, p.layout)), ...(outExt === 'm4b' ? ['-f', 'mp4'] : []), ...(outExt === 'mp4' ? ['-movflags', '+faststart'] : []), `out.${outExt}`],
        outputs: [`out.${outExt}`], writes: [['/work/chapters.txt', ffmeta]],
        note: `Embedded ${chs.length} chapter${chs.length > 1 ? 's' : ''} (${chs.map((x) => x.title).slice(0, 4).join(', ')}${chs.length > 4 ? ' …' : ''})`,
      };
    }
    case 'ringtone': {
      needAudio(p);
      const kind = o.rtKind === 'android_mp3' ? 'android_mp3' : o.rtKind === 'android_ogg' ? 'android_ogg' : 'iphone';
      const start = String(o.rtStart ?? '').trim() === '' ? 0 : secs(o.rtStart);
      const reqLen = num(o.rtLen ?? '30');
      const maxLen = kind === 'iphone' ? 40 : 60;
      if (!Number.isFinite(start) || start < 0) throw new Error('Start time must be seconds (12) or minutes:seconds (0:12).');
      if (p.dur && start >= p.dur) throw new Error(`The file is only ${fmtS(p.dur)} s long.`);
      if (!(reqLen >= 1 && reqLen <= maxLen)) throw new Error(kind === 'iphone' ? 'iPhone .m4r ringtones must be between 1 and 40 seconds.' : 'Ringtone length must be between 1 and 60 seconds.');
      const len = p.dur ? Math.min(reqLen, Math.max(0.5, p.dur - start)) : reqLen;
      const fin = Math.min(0.3, len / 4), fout = Math.min(0.8, len / 3);
      const af = o.rtFade ? ['-af', `afade=t=in:st=0:d=${fmtS(fin)},afade=t=out:st=${fmtS(Math.max(0, len - fout))}:d=${fmtS(fout)}`] : [];
      if (kind === 'iphone') {
        return {
          args: ['-ss', fmtS(start), '-t', fmtS(len), ...I, '-vn', ...af, ...aacArgs(192, Math.min(2, p.channels || 2)), '-f', 'mp4', '-movflags', '+faststart', 'ringtone.m4r'],
          outputs: ['ringtone.m4r'], note: `iPhone ringtone (.m4r, ${fmtS(len)} s AAC${o.rtFade ? ' with fade-in/out' : ''})`,
        };
      }
      if (kind === 'android_ogg') {
        return {
          args: ['-ss', fmtS(start), '-t', fmtS(len), ...I, '-vn', ...af, ...opusArgs(128, Math.min(2, p.channels || 2)), 'ringtone.ogg'],
          outputs: ['ringtone.ogg'], note: `Android ringtone (.ogg Opus, ${fmtS(len)} s${o.rtFade ? ' with fade-in/out' : ''})`,
        };
      }
      return {
        args: ['-ss', fmtS(start), '-t', fmtS(len), ...I, '-vn', ...af, ...mp3Args('192'), 'ringtone.mp3'],
        outputs: ['ringtone.mp3'], note: `Android ringtone (.mp3, ${fmtS(len)} s${o.rtFade ? ' with fade-in/out' : ''})`,
      };
    }
    case 'audiobook': {
      const ins = c.ins || [c.in1], ps = c.ps || [p];
      if (ps.some((x) => !x.audio)) throw new Error('Every chapter file in an audiobook must contain audio.');
      if (ps.some((x) => !(x.dur > 0))) throw new Error('FFmpeg could not read the duration of one of the audio files.');
      const kbps = Math.max(32, Math.min(192, Math.round(num(o.abBitrate ?? '64'))));
      const names = c.clipNames?.length === ins.length ? c.clipNames : ins;
      const chs = audiobookChapters(names, ps.map((x) => x.dur));
      const ffmeta = buildFfmetadata(chs, { title: String(o.abTitle ?? ''), artist: String(o.abAuthor ?? ''), album: String(o.abTitle ?? '') });
      const outCh = ps.every((x) => x.channels === 1) ? 1 : 2, ly = outCh === 1 ? 'mono' : 'stereo';
      const args: string[] = ins.flatMap((n) => ['-i', n]);
      const metaIdx = ins.length;
      args.push('-i', '/work/ab-chapters.txt');
      const covIdx = c.in2 ? metaIdx + 1 : -1;
      if (c.in2) args.push('-i', c.in2);
      const f = ps.map((x, i) => `[${i}:a:0]${upmix(x.channels || 2, ly)}aresample=44100,aformat=sample_fmts=fltp:channel_layouts=${ly}[a${i}]`);
      if (ins.length === 1) f.push('[a0]anull[a]');
      else f.push(`${ins.map((_, i) => `[a${i}]`).join('')}concat=n=${ins.length}:v=0:a=1[a]`);
      args.push('-filter_complex', f.join(';'), '-map', '[a]', ...(covIdx >= 0 ? ['-map', `${covIdx}:v:0`, '-c:v', 'png', '-disposition:v:0', 'attached_pic'] : ['-vn']),
        '-map_metadata', String(metaIdx), '-map_chapters', String(metaIdx), ...aacArgs(kbps, outCh, ly), '-f', 'mp4', '-movflags', '+faststart', 'audiobook.m4b');
      return {
        args, outputs: ['audiobook.m4b'], writes: [['/work/ab-chapters.txt', ffmeta]],
        note: `Audiobook .m4b: ${chs.length} chapter${chs.length > 1 ? 's' : ''} (${fmtS(chs[chs.length - 1].end)} s, ${kbps} kb/s AAC${c.in2 ? ' + cover art' : ''})`,
      };
    }
    case 'photolapse': {
      const ins = c.ins || [c.in1];
      if (ins.length < 2) throw new Error('Add at least 2 photos in order to make a timelapse.');
      const fps = Math.round(num(o.ptFps ?? '24'));
      if (!(fps >= 1 && fps <= 60)) throw new Error('Timelapse frame rate must be between 1 and 60 fps.');
      const seqExt = c.seqExt || (/^(jpe?g)$/i.test(c.ext) ? 'jpg' : 'png');
      const SHAPES: Record<string, [number, number]> = { '16:9': [1280, 720], '1080p': [1920, 1080], '9:16': [720, 1280] };
      const dim = SHAPES[o.ptShape];
      const vfParts: string[] = [];
      if (dim) vfParts.push(`scale=${dim[0]}:${dim[1]}:force_original_aspect_ratio=increase,crop=${dim[0]}:${dim[1]},setsar=1`);
      else vfParts.push('scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1');
      if (o.ptDeflicker && ins.length >= 3) vfParts.push(`deflicker=size=${Math.min(5, ins.length)}:mode=am`);
      vfParts.push('format=yuv420p');
      return {
        args: ['-framerate', String(fps), '-i', `/seq/img%04d.${seqExt}`, '-vf', vfParts.join(','), '-an', ...X264(20), '-movflags', '+faststart', 'timelapse.mp4'],
        outputs: ['timelapse.mp4'],
        note: `Timelapse from ${ins.length} photos at ${fps} fps (${(ins.length / fps).toFixed(2)} s${o.ptDeflicker && ins.length >= 3 ? ', deflickered' : ''})`,
      };
    }
    case 'webbundle': {
      needVideo(p);
      const at = String(o.wbPosterAt ?? '').trim() === '' ? 0 : secs(o.wbPosterAt);
      if (!Number.isFinite(at) || at < 0) throw new Error('Poster time must be seconds (1) or minutes:seconds (0:05).');
      const posterAt = p.dur ? Math.min(at, Math.max(0, p.dur - 0.05)) : at;
      const th = o.wbHeight === 'keep' ? 0 : Math.round(num(o.wbHeight ?? '720'));
      const sc = th > 0 ? ['-vf', `scale=-2:'min(${th},ih)':flags=lanczos,setsar=1`] : [];
      const outH = th > 0 && p.h ? Math.min(th, p.h) : (p.h || 720);
      const outW = p.w && p.h ? even((p.w * outH) / p.h) : 1280;
      return {
        args: [...I,
          '-map', '0:V:0', ...(p.audio ? ['-map', '0:a:0'] : ['-an']), ...sc, ...X264(23), ...(p.audio ? aacArgs(128, p.channels, p.layout) : []), '-movflags', '+faststart', 'video.mp4',
          '-map', '0:V:0', ...(p.audio ? ['-map', '0:a:0'] : ['-an']), ...sc, '-c:v', 'libvpx', '-b:v', '1M', '-crf', '30', '-deadline', 'realtime', '-cpu-used', '4', ...(p.audio ? opusArgs(96, p.channels, p.layout) : []), 'video.webm',
          '-ss', fmtS(posterAt), '-map', '0:V:0', ...sc, '-frames:v', '1', '-update', '1', 'poster.png'],
        outputs: ['video.mp4', 'video.webm', 'poster.png'],
        jpeg: true, zip: 'web-bundle',
        note: `Web bundle: H.264 MP4 (+faststart) + VP8 WebM + MozJPEG poster (${outW} × ${outH})`,
        report: () => [
          `<video controls playsinline preload="metadata" poster="poster.jpg" width="${outW}" height="${outH}">`,
          '  <source src="video.webm" type="video/webm">',
          '  <source src="video.mp4" type="video/mp4">',
          '</video>',
        ].join('\n'),
      };
    }
    case 'longloop': {
      needDur(p);
      const amt = num(o.llAmt ?? '10');
      const targetSec = o.llUnit === 'hr' ? amt * 3600 : amt * 60;
      if (!(amt > 0) || !(targetSec <= 12 * 3600)) throw new Error('Choose a target length between 1 minute and 12 hours.');
      if (targetSec <= p.dur) throw new Error(`The file is already ${fmtS(p.dur)} s long — choose a longer target length.`);
      const loops = Math.max(1, Math.ceil(targetSec / p.dur) - 1);
      const out = `out.${base}`;
      return {
        args: ['-stream_loop', String(loops), ...I, '-t', fmtS(targetSec), '-c', 'copy', ...(base === 'mp4' ? ['-movflags', '+faststart'] : []), out],
        outputs: [out],
        note: `Looped to ${o.llUnit === 'hr' ? `${fmtS(amt)} hour${amt === 1 ? '' : 's'}` : `${fmtS(amt)} min`} (${loops + 1}×, stream copied)`,
      };
    }
    case 'explain': {
      return { args: [], outputs: [] };
    }
    case 'raw': {
      const args = (String(o.raw).match(/"[^"]*"|'[^']*'|\S+/g) || []).map((a) => a.replace(/^["']|["']$/g, ''));
      if (args[0] === 'ffmpeg') args.shift();
      const out = args[args.length - 1];
      // this core's JPEG encoder (mjpeg) overflows a buffer when it spends many bits on a block — -q:v 3 on a 640 × 360
      // frame, -q:v 4 on a detailed one — and takes the whole page down with it: no JPEG from FFmpeg here
      const mjpeg = args.some((a, i) => /^-(c|codec|vcodec)(:v)?$/.test(a) && /^mjpeg$/i.test(args[i + 1] || ''));
      if (mjpeg || args.some((a, i) => i > 0 && !/^-/.test(args[i - 1] || '-') && /\.(jpe?g|mjpe?g)$/i.test(a)) || /\.(jpe?g|mjpe?g)$/i.test(out || ''))
        throw new Error('This FFmpeg build can crash the page while writing JPEG — write .png instead, or use "Picture at a moment" or "Extract frames", which make their JPEGs with MozJPEG.');
      // its Opus encoder crashes on two channels and more at the default complexity (OPUS_SAFE): a command that makes
      // Opus — named, or a .webm / .opus output without an audio codec of its own — and sets no complexity gets 4
      const codec = (i: number) => /^-(c|codec|acodec)(:a)?(:\d+)?$/.test(args[i]) && i + 1 < args.length;
      const opus = args.some((a, i) => codec(i) && /^libopus$/i.test(args[i + 1]))
        || (/\.(webm|opus)$/i.test(out || '') && !args.includes('-an') && !args.some((a, i) => codec(i)));
      if (opus && out && !args.some((a) => /^-compression_level(:a)?(:\d+)?$/.test(a))) args.splice(args.length - 1, 0, ...OPUS_SAFE);
      return { args, outputs: out && !out.startsWith('-') && !/^in\d+\./.test(out) ? [out] : [] };
    }
  }
}

/** The second file each job asks for (null: none). */
export function secondFor(job: Job, o: Record<string, any>): { label: string; accept: string; optional?: boolean } | null {
  if (job === 'merge') return { label: o.mergeMode === 'mix' ? 'Choose the music' : 'Choose the audio file', accept: 'audio/*,video/*' };
  if (job === 'duck') return { label: 'Choose the background music', accept: 'audio/*,video/*' };
  if (job === 'micsync') return { label: 'Choose the separate microphone recording', accept: 'audio/*,video/*' };
  if (job === 'audio2mp4' && o.a2m === 'still') return { label: 'Choose a picture (optional)', accept: 'image/*', optional: true };
  if (job === 'logo') return { label: 'Choose the logo picture', accept: 'image/*' };
  if (job === 'pip') return { label: 'Choose the small video (or a picture)', accept: 'video/*,image/*' };
  if (job === 'bubble') return { label: 'Choose the webcam video (or a photo)', accept: 'video/*,image/*' };
  if (job === 'subBurn') return { label: 'Choose the subtitle file (.srt, .vtt, .ass) — or none to use the video\'s own', accept: '.srt,.vtt,.ass,.ssa', optional: true };
  if (job === 'subAdd') return { label: 'Choose the subtitle file (.srt, .vtt, .ass)', accept: '.srt,.vtt,.ass,.ssa' };
  if (job === 'tiktokcaps') return { label: 'Choose the subtitle file (.srt or .vtt)', accept: '.srt,.vtt' };
  if (job === 'countdown') return { label: 'Choose background music (optional — loops automatically)', accept: 'audio/*,video/*', optional: true };
  if (job === 'editmeta' || job === 'audiobook') return { label: 'Choose cover picture (optional — PNG or JPEG)', accept: 'image/*', optional: true };
  if (job === 'chroma') return { label: 'Choose the background (a photo or a video)', accept: 'image/*,video/*' };
  if (job === 'lut') return { label: 'Choose the 3D LUT file (.cube, .3dl, .dat, .m3d, .csp)', accept: '.cube,.3dl,.dat,.m3d,.csp' };
  if (job === 'visualiser') return { label: 'Choose a picture to show behind it (optional)', accept: 'image/*', optional: true };
  return null;
}

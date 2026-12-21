// Pure plain-English explainer for FFmpeg CLI commands (no DOM, no execution).
// Tokenizes shell-quoted FFmpeg commands and translates flags, codecs, containers, and filter chains into words.

export interface ExplainedItem { token: string; meaning: string }
export interface ExplainedFilter { name: string; args: string; meaning: string }
export interface CommandExplanation {
  summary: string;
  items: ExplainedItem[];
  filters: ExplainedFilter[];
  warnings: string[];
}

/** Split an FFmpeg command line into tokens, respecting single/double quotes and backslash line continuations. */
export function tokenizeCommand(cmd: string): string[] {
  const s = cmd.replace(/\\\r?\n/g, ' ').trim();
  const out: string[] = [];
  let cur = '', quote: '' | "'" | '"' = '', inTok = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) quote = '';
      else if (quote === '"' && ch === '\\' && i + 1 < s.length) cur += s[++i];
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; inTok = true; continue; }
    if (ch === '\\' && i + 1 < s.length) { cur += s[++i]; inTok = true; continue; }
    if (/\s/.test(ch)) { if (inTok) { out.push(cur); cur = ''; inTok = false; } continue; }
    cur += ch; inTok = true;
  }
  if (inTok) out.push(cur);
  return out;
}

const CODECS: Record<string, string> = {
  copy: 'copy stream untouched (no re-encoding, lossless and fast)',
  libx264: 'H.264 video (universal compatibility)',
  libx265: 'H.265 / HEVC video (smaller files, slower to encode)',
  libvpx: 'VP8 video (WebM)',
  'libvpx-vp9': 'VP9 video (WebM)',
  libaom: 'AV1 video',
  prores_ks: 'Apple ProRes editing intermediate',
  dnxhd: 'Avid DNxHD / DNxHR editing intermediate',
  libwebp_anim: 'animated WebP',
  png: 'lossless PNG image',
  mjpeg: 'Motion JPEG',
  aac: 'AAC audio',
  libmp3lame: 'MP3 audio (LAME)',
  libopus: 'Opus audio (high quality at low bitrates)',
  flac: 'FLAC lossless audio',
  pcm_s16le: 'uncompressed 16-bit WAV/PCM audio',
  pcm_s24le: 'uncompressed 24-bit WAV/PCM audio',
  mov_text: 'MP4 soft text subtitles',
  srt: 'SubRip (.srt) text subtitles',
  webvtt: 'WebVTT (.vtt) subtitles',
  ass: 'Advanced SubStation Alpha (.ass) styled subtitles',
};

const FILTERS: Record<string, string> = {
  scale: 'Resize video resolution',
  crop: 'Cut out a rectangular area of the picture',
  pad: 'Add solid-colour margins / letterbox bars around the frame',
  overlay: 'Place one video or graphic on top of another',
  hstack: 'Place two videos side by side',
  vstack: 'Stack two videos vertically',
  xstack: 'Arrange videos into a grid',
  concat: 'Join multiple clips end-to-end',
  trim: 'Keep only a time range of video frames',
  atrim: 'Keep only a time range of audio',
  setpts: 'Adjust video frame timestamps (speed or reset to 0)',
  asetpts: 'Adjust audio timestamps (reset to 0)',
  atempo: 'Change audio speed without changing pitch',
  fps: 'Convert frame rate (drop or duplicate frames)',
  boxblur: 'Soften / blur pixels inside a box',
  delogo: 'Interpolate over a corner logo or watermark',
  eq: 'Adjust brightness, contrast, gamma and saturation',
  curves: 'Apply colour tone curves (film look / contrast)',
  lut3d: 'Apply a 3D colour LUT (.cube, .3dl, .csp)',
  blend: 'Blend two video streams together (e.g. LUT intensity)',
  grayworld: 'Auto white balance using the grey-world assumption',
  normalize: 'Stretch dark and bright levels automatically',
  cas: 'Contrast-adaptive sharpening without harsh halos',
  nlmeans: 'Non-local-means high-quality video denoising',
  hqdn3d: 'Fast 3D video denoiser',
  noise: 'Add film grain or video noise',
  vignette: 'Darken the corners of the frame',
  hue: 'Adjust colour hue or saturation (s=0 makes black & white)',
  chromakey: 'Make a green/blue screen colour transparent',
  despill: 'Remove green/blue colour spill from keyed edges',
  chromahold: 'Keep one colour and turn everything else black & white',
  chromashift: 'Shift colour channels horizontally/vertically (VHS effect)',
  rgbashift: 'Shift RGB colour channels independently',
  drawtext: 'Draw text, timecode or a countdown using a font',
  drawbox: 'Draw a solid or outlined rectangle (e.g. cinemascope bars)',
  ass: 'Render styled ASS subtitles or lower thirds (libass)',
  subtitles: 'Burn subtitles into the video frames',
  fade: 'Fade video in from or out to black',
  afade: 'Fade audio in or out smoothly',
  volume: 'Multiply or adjust audio volume',
  loudnorm: 'Normalise integrated loudness to EBU R128 LUFS target',
  dynaudnorm: 'Dynamic audio normaliser (evens quiet & loud speakers)',
  ebur128: 'Measure EBU R128 loudness (LUFS) and true peak',
  highpass: 'Cut low-frequency rumble below cutoff Hz',
  lowpass: 'Cut high frequencies above cutoff Hz',
  bandreject: 'Notch out a narrow frequency (e.g. 50/60 Hz hum)',
  afftdn: 'FFT spectral background noise reduction',
  adeclip: 'Repair digitally clipped audio peaks',
  adeclick: 'Remove sharp clicks and pops from audio',
  deesser: 'Tame harsh sibilant “s” sounds in speech',
  acompressor: 'Dynamic range compressor (evens speech volume)',
  sidechaincompress: 'Auto-ducking: lower one audio track whenever another speaks',
  dialoguenhance: 'Extract and boost centre dialogue from stereo audio',
  alimiter: 'Brickwall limiter preventing audio peaks from clipping',
  amix: 'Mix multiple audio streams together',
  pan: 'Remap or combine individual audio channels (mono, stereo, phase cancel)',
  aresample: 'Resample audio rate or stretch timestamps to fix drift',
  aformat: 'Convert audio sample format and channel layout',
  adelay: 'Delay audio by a given time or number of samples',
  apad: 'Pad audio end with silence',
  silencedetect: 'Detect silent stretches and print their timestamps',
  silenceremove: 'Cut silence out of an audio stream',
  freezedetect: 'Detect frozen / static video stretches',
  cropdetect: 'Measure black letterbox / pillarbox bars',
  scdet: 'Detect scene cuts and print timestamps',
  select: 'Keep only video frames matching an expression',
  aselect: 'Keep only audio frames matching an expression',
  xfade: 'Crossfade or transition between two video clips',
  acrossfade: 'Crossfade smoothly between two audio tracks',
  tpad: 'Extend video start or end by cloning frames or adding colour',
  geq: 'Evaluate a per-pixel math expression (masks, gradients)',
  alphamerge: 'Apply a greyscale video as the alpha transparency channel',
  deflicker: 'Smooth exposure flicker across timelapse frames',
  deshake: 'Stabilise shaky hand-held footage',
  bwdif: 'Deinterlace interlaced TV / camcorder video',
  minterpolate: 'Motion-compensated frame interpolation (smooth slow-mo)',
  v360: 'Reproject 360° equirectangular video to flat view or tiny planet',
  lenscorrection: 'Straighten wide-angle / fisheye lens distortion',
  zscale: 'High-precision colour space and resolution converter',
  tonemap: 'Tone-map HDR highlights into standard SDR range',
  format: 'Convert pixel format (e.g. yuv420p for broad playback)',
  setsar: 'Set pixel aspect ratio (1 = square pixels)',
  transpose: 'Rotate video 90° clockwise or anticlockwise',
  hflip: 'Mirror video horizontally (left ↔ right)',
  vflip: 'Flip video vertically (upside down)',
  reverse: 'Play video frames backwards',
  areverse: 'Play audio backwards',
  split: 'Duplicate a video stream into multiple filter branches',
  asplit: 'Duplicate an audio stream into multiple filter branches',
  color: 'Generate a solid-colour video source',
  anullsrc: 'Generate silent audio',
  loop: 'Repeat buffered frames',
  showinfo: 'Print per-frame timestamp metadata to the log',
  astats: 'Measure audio RMS / peak statistics',
};

/** Parse filter names and arguments out of a `-vf`, `-af`, or `-filter_complex` string. */
function parseFilters(graph: string): ExplainedFilter[] {
  const found: ExplainedFilter[] = [];
  // Split filtergraph on `;` and top-level `,` (outside quotes or parentheses)
  const parts: string[] = [];
  let cur = '', depth = 0, q: '' | "'" | '"' = '';
  for (let i = 0; i < graph.length; i++) {
    const ch = graph[i];
    if (q) { if (ch === q) q = ''; cur += ch; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue; }
    if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === ';' || ch === ',') && depth === 0) { if (cur.trim()) parts.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  for (const raw of parts) {
    // Strip leading/trailing [pad] labels
    const stripped = raw.replace(/^(?:\[[^\]]+\]\s*)+/, '').replace(/(?:\s*\[[^\]]+\])+$/, '').trim();
    if (!stripped) continue;
    const eq = stripped.indexOf('=');
    const name = (eq >= 0 ? stripped.slice(0, eq) : stripped).trim().toLowerCase();
    const args = eq >= 0 ? stripped.slice(eq + 1).trim() : '';
    if (!/^[a-z0-9_]+$/.test(name)) continue;
    found.push({ name, args, meaning: FILTERS[name] ?? `FFmpeg filter “${name}”` });
  }
  return found;
}

const VALUE_FLAGS = new Set([
  '-i', '-ss', '-to', '-t', '-f', '-c', '-c:v', '-c:a', '-c:s', '-c:v:0', '-c:v:1', '-vcodec', '-acodec', '-scodec',
  '-vf', '-filter:v', '-af', '-filter:a', '-filter_complex', '-map', '-map_metadata', '-map_chapters',
  '-crf', '-preset', '-tune', '-profile:v', '-level', '-b:v', '-b:a', '-maxrate', '-bufsize', '-q:v', '-q:a',
  '-r', '-framerate', '-fps_mode', '-vsync', '-ar', '-ac', '-ch_layout', '-pix_fmt', '-movflags', '-g',
  '-stream_loop', '-loop', '-frames:v', '-vframes', '-aframes', '-metadata', '-metadata:s:v', '-metadata:s:a',
  '-metadata:s:s:0', '-disposition:v:0', '-disposition:v:1', '-force_key_frames', '-sc_threshold',
  '-segment_time', '-segment_times', '-segment_start_number', '-reset_timestamps', '-id3v2_version',
  '-compression_level', '-compression_level:a', '-lossless', '-quality', '-deadline', '-cpu-used',
  '-color_primaries', '-color_trc', '-colorspace', '-skip_frame', '-update', '-vendor', '-itsoffset',
]);

/** Explain any FFmpeg command line in plain English (flags, inputs, codecs, filters, and outputs). */
export function explainCommand(raw: string): CommandExplanation {
  const toks = tokenizeCommand(raw);
  if (!toks.length) throw new Error('Paste an FFmpeg command to explain.');
  let i = 0;
  if (/^(?:ffmpeg(?:\.exe)?|"\$F"|"%F%")$/i.test(toks[0])) i = 1;
  const items: ExplainedItem[] = [];
  const filters: ExplainedFilter[] = [];
  const warnings: string[] = [];
  const inputs: string[] = [], outputs: string[] = [];

  for (; i < toks.length; i++) {
    const t = toks[i];
    if (!t.startsWith('-') || t === '-') {
      outputs.push(t);
      items.push({ token: t, meaning: t === '-' ? 'Discard output / write to stdout (measuring pass)' : `Output file: ${t}` });
      continue;
    }
    const needVal = VALUE_FLAGS.has(t) || /^-(?:c|codec|b|q|metadata|disposition|filter|compression_level):/.test(t);
    const v = needVal && i + 1 < toks.length ? toks[++i] : '';
    const tok = v ? `${t} ${v}` : t;

    switch (t) {
      case '-y': items.push({ token: tok, meaning: 'Overwrite output files without asking' }); break;
      case '-n': items.push({ token: tok, meaning: 'Never overwrite existing output files' }); break;
      case '-hide_banner': items.push({ token: tok, meaning: 'Hide FFmpeg version/build banner' }); break;
      case '-nostats': items.push({ token: tok, meaning: 'Suppress live encoding progress stats' }); break;
      case '-an': items.push({ token: tok, meaning: 'Drop all audio (output is silent)' }); break;
      case '-vn': items.push({ token: tok, meaning: 'Drop all video (audio-only output)' }); break;
      case '-sn': items.push({ token: tok, meaning: 'Drop all subtitle tracks' }); break;
      case '-dn': items.push({ token: tok, meaning: 'Drop data tracks (GPS, timecode)' }); break;
      case '-shortest': items.push({ token: tok, meaning: 'Stop encoding as soon as the shortest input ends' }); break;
      case '-i': inputs.push(v); items.push({ token: tok, meaning: `Input #${inputs.length - 1}: ${v}` }); break;
      case '-ss': items.push({ token: tok, meaning: inputs.length ? `Seek output to start at ${v}` : `Fast input seek to ${v} before decoding` }); break;
      case '-to': items.push({ token: tok, meaning: `Stop reading/writing at timestamp ${v}` }); break;
      case '-t': items.push({ token: tok, meaning: `Limit duration to ${v} seconds` }); break;
      case '-f': items.push({ token: tok, meaning: v === 'null' ? 'Null muxer (discard output — measure/analyse only)' : v === 'segment' ? 'Segment muxer (split output into numbered chunks)' : v === 'lavfi' ? 'Read from FFmpeg virtual filter generator' : `Force container/format: ${v}` }); break;
      case '-c': items.push({ token: tok, meaning: `All streams codec: ${CODECS[v] ?? v}` }); break;
      case '-c:v': case '-vcodec': items.push({ token: tok, meaning: `Video codec: ${CODECS[v] ?? v}` }); break;
      case '-c:a': case '-acodec': items.push({ token: tok, meaning: `Audio codec: ${CODECS[v] ?? v}` }); break;
      case '-c:s': case '-scodec': items.push({ token: tok, meaning: `Subtitle codec: ${CODECS[v] ?? v}` }); break;
      case '-crf': items.push({ token: tok, meaning: `Constant quality factor ${v} (lower = higher quality & larger file; 18–23 is typical for H.264)` }); break;
      case '-preset': items.push({ token: tok, meaning: `Encoder speed/compression trade-off: ${v} (faster = bigger file, slower = better compression)` }); break;
      case '-tune': items.push({ token: tok, meaning: `Encoder tuning for ${v} content` }); break;
      case '-b:v': items.push({ token: tok, meaning: `Target video bitrate: ${v}` }); break;
      case '-b:a': items.push({ token: tok, meaning: `Target audio bitrate: ${v}` }); break;
      case '-r': items.push({ token: tok, meaning: `Set output frame rate to ${v} fps` }); break;
      case '-framerate': items.push({ token: tok, meaning: `Interpret input image/source sequence at ${v} fps` }); break;
      case '-fps_mode': case '-vsync': items.push({ token: tok, meaning: v === 'cfr' ? 'Force constant frame rate (CFR — fixes variable-frame-rate editor drift)' : v === 'vfr' ? 'Keep variable frame rate (VFR)' : `Frame timing mode: ${v}` }); break;
      case '-ar': items.push({ token: tok, meaning: `Set audio sample rate to ${v} Hz` }); break;
      case '-ac': items.push({ token: tok, meaning: `Set audio channel count to ${v} (${v === '1' ? 'mono' : v === '2' ? 'stereo' : `${v} channels`})` }); break;
      case '-ch_layout': items.push({ token: tok, meaning: `Set audio channel layout to ${v}` }); break;
      case '-pix_fmt': items.push({ token: tok, meaning: v === 'yuv420p' ? 'Pixel format yuv420p (8-bit 4:2:0 — required for widest player & browser compatibility)' : `Pixel format: ${v}` }); break;
      case '-movflags': items.push({ token: tok, meaning: /\+faststart/.test(v) ? 'Move MP4 index (moov atom) to the start so web playback starts immediately' : `MP4 muxer flags: ${v}` }); break;
      case '-map': items.push({ token: tok, meaning: `Include stream ${v} in the output` }); break;
      case '-map_metadata': items.push({ token: tok, meaning: v === '-1' ? 'Strip all container metadata tags' : `Copy metadata from input ${v}` }); break;
      case '-map_chapters': items.push({ token: tok, meaning: v === '-1' ? 'Strip all chapters' : `Copy chapter markers from input ${v}` }); break;
      case '-stream_loop': items.push({ token: tok, meaning: v === '-1' ? 'Loop the following input indefinitely (until -t or -shortest)' : `Repeat the following input ${Number(v) + 1} times` }); break;
      case '-loop': items.push({ token: tok, meaning: v === '1' ? 'Loop a single input image as a continuous video stream' : `Loop count: ${v}` }); break;
      case '-frames:v': case '-vframes': items.push({ token: tok, meaning: `Write only ${v} video frame${v === '1' ? '' : 's'}` }); break;
      case '-g': items.push({ token: tok, meaning: `Keyframe (GOP) interval every ${v} frames` }); break;
      case '-profile:v': items.push({ token: tok, meaning: `Video encoder profile: ${v}` }); break;
      case '-force_key_frames': items.push({ token: tok, meaning: `Force keyframes at ${v} for exact segment splits` }); break;
      case '-segment_time': items.push({ token: tok, meaning: `Split into chunks every ${v} seconds` }); break;
      case '-segment_times': items.push({ token: tok, meaning: `Split at exact timestamps: ${v}` }); break;
      case '-reset_timestamps': items.push({ token: tok, meaning: 'Reset each output segment’s timestamps to start at 0' }); break;
      case '-vf': case '-filter:v': {
        const fs = parseFilters(v); filters.push(...fs);
        items.push({ token: tok, meaning: `Video filter chain (${fs.length} filter${fs.length === 1 ? '' : 's'}: ${fs.map((x) => x.name).join(' → ') || v})` });
        break;
      }
      case '-af': case '-filter:a': {
        const fs = parseFilters(v); filters.push(...fs);
        items.push({ token: tok, meaning: `Audio filter chain (${fs.length} filter${fs.length === 1 ? '' : 's'}: ${fs.map((x) => x.name).join(' → ') || v})` });
        break;
      }
      case '-filter_complex': {
        const fs = parseFilters(v); filters.push(...fs);
        items.push({ token: tok, meaning: `Multi-stream filter graph (${fs.length} filter${fs.length === 1 ? '' : 's'}: ${fs.map((x) => x.name).join(', ') || 'custom'})` });
        break;
      }
      default:
        if (/^-metadata/.test(t)) items.push({ token: tok, meaning: `Set metadata tag (${t}): ${v}` });
        else if (/^-disposition/.test(t)) items.push({ token: tok, meaning: `Set stream disposition (${t}): ${v === 'attached_pic' ? 'embedded cover picture' : v}` });
        else if (/^-c:v:/.test(t)) items.push({ token: tok, meaning: `Video stream codec (${t}): ${CODECS[v] ?? v}` });
        else if (/^-c:a:/.test(t)) items.push({ token: tok, meaning: `Audio stream codec (${t}): ${CODECS[v] ?? v}` });
        else if (/^-q:v/.test(t)) items.push({ token: tok, meaning: `Video/JPEG quality scale ${v} (lower = higher quality)` });
        else if (/^-q:a/.test(t)) items.push({ token: tok, meaning: `Variable audio quality level ${v}` });
        else if (/^-compression_level/.test(t)) items.push({ token: tok, meaning: `Encoder complexity / compression level ${v}` });
        else items.push({ token: tok, meaning: v ? `Option ${t} set to ${v}` : `Flag ${t}` });
    }
  }
  if (!inputs.length) warnings.push('No -i input file found in this command.');
  if (!outputs.length) warnings.push('No output file found at the end of this command.');
  const summary = inputs.length && outputs.length
    ? `Reads ${inputs.join(', ')}${filters.length ? `, applies ${filters.length} filter${filters.length === 1 ? '' : 's'}` : ''}, and writes ${outputs.join(', ')}.`
    : `Parsed ${items.length} option${items.length === 1 ? '' : 's'}${filters.length ? ` and ${filters.length} filter${filters.length === 1 ? '' : 's'}` : ''}.`;
  return { summary, items, filters, warnings };
}

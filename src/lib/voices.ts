// The neural voices made on the device (src/lib/speech.ts):
// - Kokoro-82M (24 kHz studio neural voices: US, British, and 4 subtle blended Indian English voices using
//   linear StyleTTS-2 style interpolation between British/US and Kokoro's Indian style vectors)
// - Piper en_US-l2arctic-medium (self-hosted Indian English speakers, 22.05 kHz)
// - Optional on-demand Hugging Face Piper Indian English voices (0 MB on GitHub Pages, cached once in browser)
// Shared by Text-to-Speech, Program Builder, Audiobook, Camera Reader, and EPUB Reader.

export interface VoiceBlend {
  readonly base: string;
  readonly accent: string;
  readonly weight: number; // default accent share (0.15–0.75)
}

export interface RemotePiperModel {
  readonly modelUrl: string;
  readonly configUrl: string;
  readonly mb: number;
  readonly cacheKey: string;
}

export interface Voice {
  id: string;
  label: string;
  engine: 'kokoro' | 'piper' | 'system';
  lang: 'a' | 'b';
  speaker: number;
  blend?: VoiceBlend;
  remote?: RemotePiperModel;
}

export const V = (
  id: string,
  label: string,
  engine: Voice['engine'],
  lang: Voice['lang'] = 'a',
  speaker = 0,
  extra: Partial<Pick<Voice, 'blend' | 'remote'>> = {},
): Voice => ({ id, label, engine, lang, speaker, ...extra });

export const ACCENT_WARMTHS: Array<[string, string]> = [
  ['0.2', 'Very subtle (20%)'],
  ['0.3', 'Subtle (30% · Recommended)'],
  ['0.45', 'Warm (45%)'],
  ['0.7', 'Distinct (70%)'],
];

const HF_KUSAL_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/e9c8a39444359388adaa94255becb37a5a2b8e51/en/en_US/kusal/medium';
const HF_SPICOR_BASE = 'https://huggingface.co/navgurukul-ai-labs/text-to-speech-en-IN-piper/resolve/main';

export const VOICES: Array<[string, Voice[]]> = [
  ['Indian English — Polished (Subtle)', [
    V('in_ananya', 'Ananya — female, subtle Indian', 'kokoro', 'b', 0, { blend: { base: 'bf_emma', accent: 'hf_alpha', weight: 0.30 } }),
    V('in_meera', 'Meera — female, warm subtle Indian', 'kokoro', 'a', 0, { blend: { base: 'af_heart', accent: 'hf_beta', weight: 0.32 } }),
    V('in_vikram', 'Vikram — male, subtle Indian', 'kokoro', 'b', 0, { blend: { base: 'bm_george', accent: 'hm_omega', weight: 0.30 } }),
    V('in_rohan', 'Rohan — male, clear subtle Indian', 'kokoro', 'a', 0, { blend: { base: 'am_michael', accent: 'hm_psi', weight: 0.32 } }),
  ]],
  ['Indian English — Extra (Downloaded once)', [
    V('in_kusal_hf', 'Kusal — male, gentle South Asian (~62 MB)', 'piper', 'a', 0, {
      remote: {
        modelUrl: `${HF_KUSAL_BASE}/en_US-kusal-medium.onnx`,
        configUrl: `${HF_KUSAL_BASE}/en_US-kusal-medium.onnx.json`,
        mb: 62,
        cacheKey: 'piper-kusal-medium-v1',
      },
    }),
    V('in_spicor_hf', 'SPICOR — female, Indian English (~62 MB)', 'piper', 'a', 0, {
      remote: {
        modelUrl: `${HF_SPICOR_BASE}/en_IN-dataset%3Dspicor-english-base%3Dljspeech-epochs%3D1089.onnx`,
        configUrl: `${HF_SPICOR_BASE}/en_IN-dataset%3Dspicor-english-base%3Dljspeech-epochs%3D1089.onnx.json`,
        mb: 62,
        cacheKey: 'piper-spicor-en-in-v1',
      },
    }),
  ]],
  ['US English', [
    V('af_heart', 'Heart — female', 'kokoro'),
    V('af_bella', 'Bella — female', 'kokoro'),
    V('af_nicole', 'Nicole — female, soft', 'kokoro'),
    V('af_sarah', 'Sarah — female', 'kokoro'),
    V('am_michael', 'Michael — male', 'kokoro'),
    V('am_fenrir', 'Fenrir — male', 'kokoro'),
    V('am_puck', 'Puck — male', 'kokoro'),
  ]],
  ['British English', [
    V('bf_emma', 'Emma — female', 'kokoro', 'b'),
    V('bf_isabella', 'Isabella — female', 'kokoro', 'b'),
    V('bm_george', 'George — male', 'kokoro', 'b'),
    V('bm_fable', 'Fable — male', 'kokoro', 'b'),
  ]],
  ['Indian English — Classic', [
    V('in_svbi', 'Female voice 1 (SVBI)', 'piper', 'a', 2),
    V('in_tni', 'Female voice 2 (TNI)', 'piper', 'a', 9),
    V('in_asi', 'Male voice 1 (ASI)', 'piper', 'a', 10),
    V('in_rrbi', 'Male voice 2 (RRBI)', 'piper', 'a', 19),
  ]],
];

export const voiceById = (id: string) => VOICES.flatMap(([, vs]) => vs).find((v) => v.id === id);

/** Linearly interpolates two Kokoro StyleTTS-2 style vectors: (1 - w) * base + w * accent. */
export function blendStyle(base: Float32Array, accent: Float32Array, weight: number): Float32Array {
  const n = Math.min(base.length, accent.length);
  const w = Math.max(0, Math.min(1, Number.isFinite(weight) ? weight : 0.3));
  const inv = 1 - w;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = base[i] * inv + accent[i] * w;
  return out;
}

export type SpeechSegment = { kind: 'text'; text: string } | { kind: 'pause'; seconds: number };

const PAUSE_MARKER_RE = /\[\[pause:(\d+(?:\.\d+)?)\]\]|\[pause\s+(\d+(?:\.\d+)?)s?\]/gi;

/** Clamps and formats an inline breath pause duration (`0.1–30s`, up to 2 decimals, no trailing zeros). */
export function normalizePauseSeconds(seconds: number): number {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return 0.5;
  return Math.round(Math.max(0.1, Math.min(30, n)) * 100) / 100;
}

export function formatPauseSeconds(seconds: number): string {
  const n = normalizePauseSeconds(seconds);
  return String(Number(n.toFixed(2)));
}

/** Splits text on inline speech pause markers like [[pause:0.5]] or [pause 1.5s], merging consecutive pauses cleanly. */
export function splitSpeechPauses(text: string): SpeechSegment[] {
  const out: SpeechSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(PAUSE_MARKER_RE)) {
    const idx = m.index ?? 0;
    const before = text.slice(last, idx).trim();
    if (before) out.push({ kind: 'text', text: before });
    const raw = parseFloat(m[1] || m[2] || '0');
    if (Number.isFinite(raw) && raw > 0) {
      const clamped = normalizePauseSeconds(raw);
      const prev = out[out.length - 1];
      if (prev && prev.kind === 'pause') {
        prev.seconds = normalizePauseSeconds(prev.seconds + clamped);
      } else {
        out.push({ kind: 'pause', seconds: clamped });
      }
    }
    last = idx + m[0].length;
  }
  const tail = text.slice(last).trim();
  if (tail) out.push({ kind: 'text', text: tail });
  return out;
}

/** The silence after a piece inside a paragraph, as the Text-to-Speech tab has always put it (seconds). */
export const PIECE_GAP = { kokoro: 0.12, piper: 0.2 } as const;

export interface SpeechBounds {
  start: number;
  end: number;
  hasSpeech: boolean;
  peakRms: number;
}

/**
 * Detects true acoustic speech boundaries using a fast 10ms RMS sliding window (2ms hop) with an
 * adaptive noise floor (-48 dBFS min) so soft final consonants (/s/, /t/, /k/, /m/) are preserved
 * while baked-in neural TTS silence padding (< -66 dBFS) is stripped cleanly.
 */
export function findSpeechBounds(wav: Float32Array, sr: number): SpeechBounds {
  const n = wav.length;
  if (n === 0 || sr <= 0) return { start: 0, end: 0, hasSpeech: false, peakRms: 0 };

  const win = Math.max(16, Math.min(n, Math.round(sr * 0.010)));
  const hop = Math.max(8, Math.round(sr * 0.002));
  const sqPrefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const x = wav[i];
    sqPrefix[i + 1] = sqPrefix[i] + x * x;
  }

  let peakRms = 0;
  for (let p = 0; p + win <= n; p += hop) {
    const rms = Math.sqrt((sqPrefix[p + win] - sqPrefix[p]) / win);
    if (rms > peakRms) peakRms = rms;
  }
  if (n >= win) {
    const tailRms = Math.sqrt((sqPrefix[n] - sqPrefix[n - win]) / win);
    if (tailRms > peakRms) peakRms = tailRms;
  }
  if (peakRms < 0.001) return { start: 0, end: n, hasSpeech: false, peakRms };

  const thresh = Math.max(0.0035, Math.min(0.012, peakRms * 0.015));
  let first = -1;
  let lastEnd = 0;
  for (let p = 0; p + win <= n; p += hop) {
    const rms = Math.sqrt((sqPrefix[p + win] - sqPrefix[p]) / win);
    if (rms >= thresh) {
      if (first < 0) first = p;
      lastEnd = p + win;
    }
  }
  if (n >= win) {
    const tailRms = Math.sqrt((sqPrefix[n] - sqPrefix[n - win]) / win);
    if (tailRms >= thresh) {
      if (first < 0) first = n - win;
      lastEnd = n;
    }
  }
  if (first < 0) return { start: 0, end: n, hasSpeech: false, peakRms };
  return { start: first, end: Math.min(n, lastEnd), hasSpeech: true, peakRms };
}

export interface TrimSilenceOpts {
  trimStart?: boolean;
  trimEnd?: boolean;
  headPadSec?: number;
  tailPadSec?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
}

/**
 * Trims neural silence padding from the start and/or end of a synthesized speech waveform while applying
 * click-free half-cosine micro-fades and reporting exact kept pad durations for millisecond-accurate pause assembly.
 */
export function trimSpeechSilence(
  wav: Float32Array,
  sr: number,
  opts: TrimSilenceOpts = {},
): { audio: Float32Array; headPadSec: number; tailPadSec: number } {
  const n = wav.length;
  if (n === 0 || sr <= 0 || (!opts.trimStart && !opts.trimEnd)) {
    return { audio: wav, headPadSec: 0, tailPadSec: 0 };
  }
  const bounds = findSpeechBounds(wav, sr);
  if (!bounds.hasSpeech) return { audio: wav, headPadSec: 0, tailPadSec: 0 };

  const headPadSamples = Math.max(0, Math.round(sr * (opts.headPadSec ?? 0.010)));
  const tailPadSamples = Math.max(0, Math.round(sr * (opts.tailPadSec ?? 0.015)));
  const sliceStart = opts.trimStart ? Math.max(0, bounds.start - headPadSamples) : 0;
  const sliceEnd = opts.trimEnd ? Math.min(n, bounds.end + tailPadSamples) : n;
  if (sliceEnd <= sliceStart) return { audio: wav, headPadSec: 0, tailPadSec: 0 };

  const out = wav.slice(sliceStart, sliceEnd);
  if (opts.trimStart && sliceStart > 0) {
    const fadeInN = Math.min(out.length, Math.max(1, Math.round(sr * (opts.fadeInSec ?? 0.008))));
    for (let i = 0; i < fadeInN; i++) {
      out[i] *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeInN));
    }
  }
  if (opts.trimEnd && sliceEnd < n) {
    const fadeOutN = Math.min(out.length, Math.max(1, Math.round(sr * (opts.fadeOutSec ?? 0.012))));
    for (let i = 0; i < fadeOutN; i++) {
      out[out.length - 1 - i] *= 0.5 * (1 - Math.cos((Math.PI * i) / fadeOutN));
    }
  }

  return {
    audio: out,
    headPadSec: opts.trimStart ? (bounds.start - sliceStart) / sr : 0,
    tailPadSec: opts.trimEnd ? (sliceEnd - bounds.end) / sr : 0,
  };
}

export const PAUSE_TAIL_PAD_MAX_SEC = 0.015;
export const PAUSE_HEAD_PAD_MAX_SEC = 0.010;
export const OUTER_HEAD_PAD_SEC = 0.040;
export const OUTER_TAIL_PAD_SEC = 0.080;

export function pauseBoundaryTailPad(pauseSec: number): number {
  return Math.min(PAUSE_TAIL_PAD_MAX_SEC, Math.max(0.004, pauseSec * 0.25));
}

export function pauseBoundaryHeadPad(pauseSec: number): number {
  return Math.min(PAUSE_HEAD_PAD_MAX_SEC, Math.max(0.004, pauseSec * 0.25));
}

/**
 * Pure step-by-step speech/pause trim & exact absolute-second silence planner shared by `tts.worker.ts`
 * and unit verification tests so measured acoustic gaps stay exact across all speaking speeds (`0.50x`–`1.25x`).
 */
export function shapeSpeechStepAudio(
  wav: Float32Array,
  sr: number,
  ctx: {
    engine: 'kokoro' | 'piper';
    isFirstStep: boolean;
    isLastStep: boolean;
    prevPauseSec: number | null;
    nextPauseSec: number | null;
    nextIsPiece: boolean;
  },
): { audio: Float32Array; tailPadForNextPauseSec: number } {
  const trimStart = ctx.prevPauseSec !== null || ctx.isFirstStep;
  const trimEnd = ctx.nextPauseSec !== null || ctx.isLastStep;
  const headPadSec = ctx.prevPauseSec !== null ? pauseBoundaryHeadPad(ctx.prevPauseSec) : OUTER_HEAD_PAD_SEC;
  const tailPadSec = ctx.nextPauseSec !== null ? pauseBoundaryTailPad(ctx.nextPauseSec) : OUTER_TAIL_PAD_SEC;
  const fadeInSec = ctx.prevPauseSec !== null ? Math.min(0.008, headPadSec) : 0.008;
  const fadeOutSec = ctx.nextPauseSec !== null ? Math.min(0.012, tailPadSec) : 0.015;

  const trimmed = (trimStart || trimEnd)
    ? trimSpeechSilence(wav, sr, { trimStart, trimEnd, headPadSec, tailPadSec, fadeInSec, fadeOutSec })
    : { audio: wav, headPadSec: 0, tailPadSec: 0 };

  if (ctx.nextIsPiece) {
    const gapSamples = Math.max(1, Math.round(sr * PIECE_GAP[ctx.engine]));
    const out = new Float32Array(trimmed.audio.length + gapSamples);
    out.set(trimmed.audio, 0);
    return { audio: out, tailPadForNextPauseSec: 0 };
  }
  return {
    audio: trimmed.audio,
    tailPadForNextPauseSec: ctx.nextPauseSec !== null ? trimmed.tailPadSec : 0,
  };
}

/** Computes the exact digital-silence sample buffer for an explicit inline pause step in absolute seconds. */
export function makeExactPauseSilence(
  sr: number,
  pauseSec: number,
  prevTailPadSec: number,
  nextIsPiece: boolean,
): Float32Array {
  const expectedNextHeadPadSec = nextIsPiece ? pauseBoundaryHeadPad(pauseSec) : 0;
  const netSec = Math.max(0.005, pauseSec - prevTailPadSec - expectedNextHeadPadSec);
  return new Float32Array(Math.max(1, Math.round(sr * netSec)));
}

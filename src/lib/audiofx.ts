// Audio Effects core (potentials #42 — Media, PC + mobile).
// Pure parameter model, 8 studio presets, tail calculation, WASM invocation helper, and summary formatting.
import type { AudioFxEngine, AudioFxMetrics } from '../wasm/audiofx';

export type NormalizeMode = 'off' | 'peak' | 'rms';

export interface AudioFxSettings {
  highpassHz: number;      // 0 (off) or 40..400 Hz
  bassBoostDb: number;     // 0..12 dB (80 Hz low-shelf)
  eqBassDb: number;        // -12..12 dB (100 Hz)
  eqLowMidDb: number;      // -12..12 dB (320 Hz)
  eqMidDb: number;         // -12..12 dB (1 kHz)
  eqHighMidDb: number;     // -12..12 dB (3.2 kHz)
  eqTrebleDb: number;      // -12..12 dB (8.5 kHz)
  chorusMix: number;       // 0..100 %
  chorusRateHz: number;    // 0.2..6.0 Hz
  chorusDepthMs: number;   // 0.5..8.0 ms
  echoMix: number;         // 0..100 %
  echoDelayMs: number;     // 40..1200 ms
  echoFeedback: number;    // 0..80 %
  echoPingPong: boolean;
  reverbMix: number;       // 0..100 %
  reverbRoom: number;      // 10..95 %
  reverbDamp: number;      // 0..90 %
  stereoWidth: number;     // 0..200 % (100% = natural)
  fadeInSec: number;       // 0..10 s
  fadeOutSec: number;      // 0..10 s
  gainDb: number;          // -18..18 dB
  normalize: NormalizeMode;
  normalizeTargetDb: number; // -24..-0.5 dBFS
  limiter: boolean;
  keepTail: boolean;       // append decay tail when reverb/echo is active
}

export const DEFAULT_AUDIOFX: AudioFxSettings = {
  highpassHz: 0,
  bassBoostDb: 0,
  eqBassDb: 0,
  eqLowMidDb: 0,
  eqMidDb: 0,
  eqHighMidDb: 0,
  eqTrebleDb: 0,
  chorusMix: 0,
  chorusRateHz: 1.2,
  chorusDepthMs: 3.0,
  echoMix: 0,
  echoDelayMs: 260,
  echoFeedback: 35,
  echoPingPong: true,
  reverbMix: 0,
  reverbRoom: 65,
  reverbDamp: 45,
  stereoWidth: 100,
  fadeInSec: 0,
  fadeOutSec: 0,
  gainDb: 0,
  normalize: 'off',
  normalizeTargetDb: -1,
  limiter: true,
  keepTail: true,
};

export interface AudioFxPreset {
  id: string;
  name: string;
  desc: string;
  patch: Partial<AudioFxSettings>;
}

export const AUDIOFX_PRESETS: AudioFxPreset[] = [
  { id: 'flat', name: 'Flat / Reset', desc: 'Bypass all effects', patch: {} },
  {
    id: 'bass',
    name: 'Bass Boost',
    desc: 'Deep punchy low-end with limiter protection',
    patch: { bassBoostDb: 7, eqBassDb: 3, eqMidDb: -1, eqTrebleDb: 1.5, limiter: true },
  },
  {
    id: 'podcast',
    name: 'Voice / Podcast',
    desc: 'Cut rumble, lift vocal clarity & normalize loudness',
    patch: { highpassHz: 85, eqLowMidDb: -2, eqHighMidDb: 3.5, eqTrebleDb: 2, normalize: 'rms', normalizeTargetDb: -14, limiter: true },
  },
  {
    id: 'hall',
    name: 'Concert Hall',
    desc: 'Lush warm room reverb with gentle treble air',
    patch: { reverbMix: 38, reverbRoom: 78, reverbDamp: 35, eqTrebleDb: 1.5, stereoWidth: 120, keepTail: true },
  },
  {
    id: 'echo',
    name: 'Warm Echo',
    desc: 'Analog-damped stereo ping-pong delay',
    patch: { echoMix: 30, echoDelayMs: 240, echoFeedback: 38, echoPingPong: true, keepTail: true },
  },
  {
    id: 'chorus',
    name: 'Stereo Chorus',
    desc: 'Wide shimmering ensemble chorus & light space',
    patch: { chorusMix: 48, chorusRateHz: 1.1, chorusDepthMs: 3.8, reverbMix: 14, reverbRoom: 45, stereoWidth: 135 },
  },
  {
    id: 'lofi',
    name: 'Lo-Fi Radio',
    desc: 'Band-limited warm vintage radio tone',
    patch: { highpassHz: 260, eqBassDb: -6, eqMidDb: 5, eqHighMidDb: 3, eqTrebleDb: -10, echoMix: 12, echoDelayMs: 140, echoFeedback: 20 },
  },
  {
    id: 'master',
    name: 'Loud & Clear',
    desc: 'Subtle smile EQ + −1 dBFS peak normalize',
    patch: { highpassHz: 35, eqBassDb: 2, eqHighMidDb: 1.5, eqTrebleDb: 2, normalize: 'peak', normalizeTargetDb: -1, limiter: true },
  },
];

export const AUDIOFX_ACCEPT = '.mp3,.wav,.flac,.m4a,.m4b,.ogg,.oga,.opus,.aac,.webm,.mp4,audio/*';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));

export function presetSettings(id: string): AudioFxSettings {
  const found = AUDIOFX_PRESETS.find((p) => p.id === id);
  return { ...DEFAULT_AUDIOFX, ...(found?.patch ?? {}) };
}

export function packParams(s: AudioFxSettings): Float32Array {
  const out = new Float32Array(24);
  out[0] = clamp(s.highpassHz, 0, 500);
  out[1] = clamp(s.bassBoostDb, 0, 15);
  out[2] = clamp(s.eqBassDb, -12, 12);
  out[3] = clamp(s.eqLowMidDb, -12, 12);
  out[4] = clamp(s.eqMidDb, -12, 12);
  out[5] = clamp(s.eqHighMidDb, -12, 12);
  out[6] = clamp(s.eqTrebleDb, -12, 12);
  out[7] = clamp(s.chorusMix, 0, 100) / 100;
  out[8] = clamp(s.chorusRateHz, 0.1, 8);
  out[9] = clamp(s.chorusDepthMs, 0.2, 10);
  out[10] = clamp(s.echoMix, 0, 100) / 100;
  out[11] = clamp(s.echoDelayMs, 20, 1500);
  out[12] = clamp(s.echoFeedback, 0, 85) / 100;
  out[13] = s.echoPingPong ? 1 : 0;
  out[14] = clamp(s.reverbMix, 0, 100) / 100;
  out[15] = clamp(s.reverbRoom, 5, 96) / 100;
  out[16] = clamp(s.reverbDamp, 0, 95) / 100;
  out[17] = clamp(s.stereoWidth, 0, 200) / 100;
  out[18] = clamp(s.fadeInSec, 0, 30);
  out[19] = clamp(s.fadeOutSec, 0, 30);
  out[20] = clamp(s.gainDb, -24, 24);
  out[21] = s.normalize === 'peak' ? 1 : s.normalize === 'rms' ? 2 : 0;
  out[22] = clamp(s.normalizeTargetDb, -30, -0.1);
  out[23] = s.limiter ? 1 : 0;
  return out;
}

/** Extra frames appended for natural reverb/echo decay tail (capped at 3 seconds). */
export function extraTailFrames(s: AudioFxSettings, sampleRate: number): number {
  if (!s.keepTail) return 0;
  let tailSec = 0;
  if (s.reverbMix > 0) tailSec = Math.max(tailSec, 0.4 + (clamp(s.reverbRoom, 5, 96) / 100) * 2.2);
  if (s.echoMix > 0) {
    const fb = clamp(s.echoFeedback, 0, 85) / 100;
    const repeats = fb > 0.05 ? Math.min(6, Math.ceil(Math.log(0.05) / Math.log(fb))) : 1;
    tailSec = Math.max(tailSec, (clamp(s.echoDelayMs, 20, 1500) / 1000) * repeats);
  }
  return Math.round(Math.min(3.0, tailSec) * sampleRate);
}

/** Downmix or limit to stereo (1 or 2 channels) for DSP processing. */
export function normalizeChannels(channels: Float32Array[]): Float32Array[] {
  if (!channels.length) return [];
  if (channels.length <= 2) return channels;
  const n = channels[0].length;
  const mono = new Float32Array(n);
  const inv = 1 / channels.length;
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i] += ch[i] * inv;
  return [mono];
}

export interface AudioFxResult {
  channels: Float32Array[];
  sampleRate: number;
  durationSec: number;
  metrics: AudioFxMetrics;
  beforePeaks: number[];
  afterPeaks: number[];
}

export function applyAudioFx(
  engine: AudioFxEngine,
  channels: Float32Array[],
  sampleRate: number,
  settings: AudioFxSettings,
): AudioFxResult {
  const src = normalizeChannels(channels);
  const params = packParams(settings);
  const extra = extraTailFrames(settings, sampleRate);
  const beforePeaks = Array.from(engine.peaks(src, 80));
  const { channels: outChs, metrics } = engine.process(src, sampleRate, params, extra);
  const afterPeaks = Array.from(engine.peaks(outChs, 80));
  return {
    channels: outChs,
    sampleRate,
    durationSec: outChs[0].length / sampleRate,
    metrics,
    beforePeaks,
    afterPeaks,
  };
}

export function activeEffectsSummary(s: AudioFxSettings): string[] {
  const list: string[] = [];
  if (s.highpassHz >= 20) list.push(`HPF ${Math.round(s.highpassHz)} Hz`);
  if (s.bassBoostDb > 0.1) list.push(`Bass +${s.bassBoostDb.toFixed(1)} dB`);
  if (Math.abs(s.eqBassDb) > 0.1 || Math.abs(s.eqLowMidDb) > 0.1 || Math.abs(s.eqMidDb) > 0.1 || Math.abs(s.eqHighMidDb) > 0.1 || Math.abs(s.eqTrebleDb) > 0.1) {
    list.push('5-band EQ');
  }
  if (s.chorusMix > 0) list.push(`Chorus ${Math.round(s.chorusMix)}%`);
  if (s.echoMix > 0) list.push(`Echo ${Math.round(s.echoDelayMs)} ms`);
  if (s.reverbMix > 0) list.push(`Reverb ${Math.round(s.reverbMix)}%`);
  if (Math.abs(s.stereoWidth - 100) >= 2) list.push(`Width ${Math.round(s.stereoWidth)}%`);
  if (s.fadeInSec > 0 || s.fadeOutSec > 0) list.push('Fades');
  if (Math.abs(s.gainDb) > 0.1) list.push(`Gain ${s.gainDb > 0 ? '+' : ''}${s.gainDb.toFixed(1)} dB`);
  if (s.normalize === 'peak') list.push(`Peak Norm ${s.normalizeTargetDb} dBFS`);
  if (s.normalize === 'rms') list.push(`RMS Norm ${s.normalizeTargetDb} dBFS`);
  if (s.limiter) list.push('Limiter');
  return list;
}

export function formatDb(db: number): string {
  if (!Number.isFinite(db) || db <= -115) return '−∞ dBFS';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dBFS`;
}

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

/** Splits text on inline speech pause markers like [[pause:2]] or [pause 1.5s]. */
export function splitSpeechPauses(text: string): SpeechSegment[] {
  const out: SpeechSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(PAUSE_MARKER_RE)) {
    const idx = m.index ?? 0;
    const before = text.slice(last, idx).trim();
    if (before) out.push({ kind: 'text', text: before });
    const raw = parseFloat(m[1] || m[2] || '0');
    if (Number.isFinite(raw) && raw > 0) {
      out.push({ kind: 'pause', seconds: Math.max(0.1, Math.min(30, raw)) });
    }
    last = idx + m[0].length;
  }
  const tail = text.slice(last).trim();
  if (tail) out.push({ kind: 'text', text: tail });
  return out;
}

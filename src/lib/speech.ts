// The neural voices, for a worker: our espeak.wasm (eSpeak NG → IPA) + ONNX Runtime Web (Microsoft's official WebAssembly
// build) running:
// - Kokoro-82M (US, British, and 4 subtle blended Indian English voices via StyleTTS-2 linear style interpolation, 24 kHz)
// - Piper en_US-l2arctic-medium (self-hosted Indian English speakers, 22.05 kHz)
// - Optional on-demand Hugging Face Piper Indian English voices (0 MB on GitHub Pages, cached once in Cache Storage)
// Shared by Text-to-Speech, Program Builder, Audiobook, Camera Reader, and EPUB Reader.
import * as ort from 'onnxruntime-web/wasm';
import { instantiateWasi } from '../wasm/wasi';
import { bindEspeak, type Espeak } from '../wasm/espeak';
import espeakUrl from '../wasm/bin/espeak.wasm?url';
import { chunks, tokenize, sentences } from './kokoro';
import { sentencePhonemes, phonemeIds, type PiperConfig } from './piper';
import {
  voiceById,
  blendStyle,
  splitSpeechPauses,
  formatPauseSeconds,
  normalizePauseSeconds,
  PIECE_GAP,
  findSpeechBounds,
  trimSpeechSilence,
  shapeSpeechStepAudio,
  makeExactPauseSilence,
  pauseBoundaryHeadPad,
  pauseBoundaryTailPad,
  OUTER_HEAD_PAD_SEC,
  OUTER_TAIL_PAD_SEC,
  PAUSE_HEAD_PAD_MAX_SEC,
  PAUSE_TAIL_PAD_MAX_SEC,
  type RemotePiperModel,
  type SpeechBounds,
  type SpeechSegment,
  type TrimSilenceOpts,
  type VoiceBlend,
} from './voices';
export {
  blendStyle,
  splitSpeechPauses,
  formatPauseSeconds,
  normalizePauseSeconds,
  PIECE_GAP,
  findSpeechBounds,
  trimSpeechSilence,
  shapeSpeechStepAudio,
  makeExactPauseSilence,
  pauseBoundaryHeadPad,
  pauseBoundaryTailPad,
  OUTER_HEAD_PAD_SEC,
  OUTER_TAIL_PAD_SEC,
  PAUSE_HEAD_PAD_MAX_SEC,
  PAUSE_TAIL_PAD_MAX_SEC,
  type SpeechBounds,
  type SpeechSegment,
  type TrimSilenceOpts,
};

export interface SpeechVoice {
  engine: 'kokoro' | 'piper';
  voice: string;
  lang: 'a' | 'b';
  speaker: number;
  /** Optional runtime override for Kokoro blended Indian voices (0.05–0.75) */
  accentWarmth?: number;
  /** Optional desktop blend override (for extra studio voices stored on local disk). */
  blend?: VoiceBlend;
  /** Optional desktop local-disk Piper model key (loads `models/piper/<key>.onnx` from `base`). */
  localPiperKey?: string;
}

/** What is said in one run of the network: a sentence (Piper) or sentences merged up to the model's length (Kokoro). */
export interface Piece { text: string; phonemes: string }

const HF_CACHE_NAME = 'su-tts-hf-v1';

/** `post` receives { id, type: 'progress', what, loaded, total } while a model downloads. */
export function speechEngine(post: (m: any) => void) {
  let base = '', es: Espeak | null = null;
  let kokoro: Promise<ort.InferenceSession> | null = null;
  const voices = new Map<string, Promise<Float32Array>>();
  const piperSessions = new Map<string, Promise<{ s: ort.InferenceSession; cfg: PiperConfig }>>();
  const at = (p: string) => new URL(p, base).href;

  async function readStreamWithProgress(r: Response, what: string, id: number): Promise<Uint8Array> {
    const total = +(r.headers.get('content-length') || 0);
    if (!r.body || !total) return new Uint8Array(await r.arrayBuffer());
    let out = new Uint8Array(total), got = 0, last = 0;
    const rd = r.body.getReader();
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      // (a server that compresses the file sends more bytes than Content-Length says: the buffer grows)
      if (got + value.length > out.length) {
        const bigger = new Uint8Array(Math.max(out.length * 2, got + value.length));
        bigger.set(out.subarray(0, got));
        out = bigger;
      }
      out.set(value, got); got += value.length;
      if (got - last > total / 50) { last = got; post({ id, type: 'progress', what, loaded: Math.min(got, total), total }); }
    }
    return got === out.length ? out : out.slice(0, got);
  }

  async function fetchBytes(url: string, what: string, id: number): Promise<Uint8Array> {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Could not load ${what} (${r.status})`);
    return readStreamWithProgress(r, what, id);
  }

  /** Fetches an optional remote Hugging Face asset, caching it locally in browser Cache Storage. */
  async function fetchCachedBytes(url: string, cacheKey: string, what: string, id: number): Promise<Uint8Array> {
    let cache: Cache | null = null;
    try {
      if (typeof caches !== 'undefined') cache = await caches.open(HF_CACHE_NAME);
    } catch { /* private browsing or restricted storage */ }
    const reqKey = `https://cache.superutils.local/${cacheKey}`;
    if (cache) {
      try {
        const hit = await cache.match(reqKey);
        if (hit && hit.ok) return new Uint8Array(await hit.arrayBuffer());
      } catch { /* fall through to network */ }
    }
    const r = await fetch(url, { mode: 'cors' });
    if (!r.ok) throw new Error(`Could not download ${what} (${r.status}). Check your internet connection.`);
    const bytes = await readStreamWithProgress(r, what, id);
    if (cache) {
      try {
        await cache.put(reqKey, new Response(bytes as BlobPart, { headers: { 'Content-Type': 'application/octet-stream' } }));
      } catch { /* quota full — still works for this session */ }
    }
    return bytes;
  }

  async function espeak() {
    if (!es) es = bindEspeak((await instantiateWasi(espeakUrl)).exports);
    return es;
  }

  async function session(bytes: Uint8Array, id?: number, what = 'voice engine') {
    if (id !== undefined) post({ id, type: 'progress', what: `warming up ${what}`, loaded: 1, total: 1 });
    ort.env.wasm.numThreads = 1; // GitHub Pages cannot enable cross-origin isolation (no threads)
    ort.env.wasm.proxy = false;
    return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  }

  const kokoroSession = (id: number) => (kokoro ||= fetchBytes(at('models/kokoro/model_quantized.onnx'), 'the natural voice engine (92 MB, once per visit)', id).then((b) => session(b, id, 'natural voice engine')).catch((e) => { kokoro = null; throw e; }));

  const kokoroRawVoice = (v: string, id: number) => {
    let p = voices.get(v);
    if (!p) {
      p = fetchBytes(at(`models/kokoro/voices/${v}.bin`), `voice ${v}`, id).then((b) => new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4));
      voices.set(v, p);
      p.catch(() => voices.delete(v));
    }
    return p;
  };

  async function kokoroStyle(v: SpeechVoice, id: number): Promise<Float32Array> {
    const spec = voiceById(v.voice);
    const blend = v.blend || spec?.blend;
    if (blend) {
      const [baseVec, accentVec] = await Promise.all([
        kokoroRawVoice(blend.base, id),
        kokoroRawVoice(blend.accent, id),
      ]);
      return blendStyle(baseVec, accentVec, v.accentWarmth ?? blend.weight);
    }
    return kokoroRawVoice(v.voice, id);
  }

  function piperSessionFor(v: SpeechVoice, id: number): Promise<{ s: ort.InferenceSession; cfg: PiperConfig }> {
    const spec = voiceById(v.voice);
    const remote: RemotePiperModel | undefined = spec?.remote;
    const localKey = v.localPiperKey;
    const key = localKey ? `desktop-local:${localKey}` : remote ? remote.cacheKey : 'local-l2arctic';
    let p = piperSessions.get(key);
    if (!p) {
      p = (async () => {
        if (localKey) {
          const cfgRes = await fetch(at(`models/piper/${localKey}.onnx.json`));
          if (!cfgRes.ok) throw new Error(`Could not load voice settings for ${v.voice} (${cfgRes.status}). Try re-downloading this voice in Voice Manager.`);
          const cfg = await cfgRes.json() as PiperConfig;
          const onnxBytes = await fetchBytes(at(`models/piper/${localKey}.onnx`), `${v.voice} voice model`, id);
          return { cfg, s: await session(onnxBytes, id, `${v.voice} voice engine`) };
        }
        if (remote) {
          const cfgBytes = await fetchCachedBytes(remote.configUrl, `${remote.cacheKey}.json`, `${spec!.label} settings`, id);
          const cfg = JSON.parse(new TextDecoder().decode(cfgBytes)) as PiperConfig;
          const onnxBytes = await fetchCachedBytes(remote.modelUrl, `${remote.cacheKey}.onnx`, `${spec!.label} (~${remote.mb} MB, saved in browser)`, id);
          return { cfg, s: await session(onnxBytes, id, `${spec!.label} voice engine`) };
        }
        const cfgRes = await fetch(at('models/piper/en_US-l2arctic-medium.onnx.json'));
        if (!cfgRes.ok) throw new Error(`Could not load Indian English voice settings (${cfgRes.status}).`);
        const cfg = await cfgRes.json() as PiperConfig;
        return { cfg, s: await session(await fetchBytes(at('models/piper/en_US-l2arctic-medium.onnx'), 'the Indian English voice model (77 MB, once per visit)', id), id, 'Indian English voice engine') };
      })().catch((e) => {
        piperSessions.delete(key);
        throw e;
      });
      piperSessions.set(key, p);
    }
    return p;
  }

  const i64 = (a: number[]) => BigInt64Array.from(a.map((x) => BigInt(x)));

  return {
    /** The site's address (models are fetched from it). */
    setBase(b: string) { base = b; },
    espeak,
    /** The pieces a text is said in: Kokoro's chunks (sentences, merged while short, at most 510 phoneme symbols), or
     *  Piper's sentences, a line of phonemes each. */
    async pieces(v: SpeechVoice, text: string): Promise<Piece[]> {
      const e = await espeak();
      return v.engine === 'kokoro' ? chunks(e, text, v.lang) : sentences(text).flatMap((t) => sentencePhonemes(e, t).map((ph) => ({ text: t, phonemes: ph })));
    },
    /** The voice's model (and its style) loaded; its sample rate. */
    async load(v: SpeechVoice, id: number): Promise<number> {
      if (v.engine === 'kokoro') { await Promise.all([kokoroSession(id), kokoroStyle(v, id)]); return 24000; }
      return (await piperSessionFor(v, id)).cfg.audio.sample_rate;
    },
    /** One piece said: the network's waveform, nothing added. */
    async say(v: SpeechVoice, p: Piece, speed: number, id: number): Promise<Float32Array> {
      if (v.engine === 'kokoro') {
        const [s, style] = await Promise.all([kokoroSession(id), kokoroStyle(v, id)]);
        const ids = tokenize(p.phonemes), n = Math.min(Math.max(ids.length - 2, 0), 509);
        const out = await s.run({
          input_ids: new ort.Tensor('int64', i64(ids), [1, ids.length]),
          style: new ort.Tensor('float32', style.slice(n * 256, n * 256 + 256), [1, 256]),
          speed: new ort.Tensor('float32', new Float32Array([speed]), [1]),
        });
        return (out.waveform.data as Float32Array).slice();
      }
      const { s, cfg } = await piperSessionFor(v, id), inf = cfg.inference || ({} as any);
      const { ids } = phonemeIds(p.phonemes, cfg.phoneme_id_map);
      const noiseScale = Number.isFinite(inf.noise_scale) ? inf.noise_scale : 0.667;
      const lenScale = (Number.isFinite(inf.length_scale) && inf.length_scale > 0 ? inf.length_scale : 1) / Math.max(0.5, speed || 1);
      const noiseW = Number.isFinite(inf.noise_w) ? inf.noise_w : 0.8;
      const feeds: Record<string, ort.Tensor> = {
        input: new ort.Tensor('int64', i64(ids), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', i64([ids.length]), [1]),
        scales: new ort.Tensor('float32', new Float32Array([noiseScale, lenScale, noiseW]), [3]),
      };
      if ((cfg.num_speakers || 1) > 1) feeds.sid = new ort.Tensor('int64', i64([v.speaker]), [1]);
      const out = await s.run(feeds);
      return (out[s.outputNames[0]].data as Float32Array).slice();
    },
  };
}

// Text-to-Speech engine (worker): the neural voices of src/lib/speech.ts — our espeak.wasm (eSpeak NG → IPA) + ONNX
// Runtime Web running Kokoro-82M (US, UK & subtle blended Indian English voices, 24 kHz) or Piper (local L2-ARCTIC or
// optional browser-cached Hugging Face Indian English voices, 22.05 kHz). Supports inline [[pause:N]] silence markers.
import { speechEngine, PIECE_GAP, splitSpeechPauses } from '../lib/speech';
import type { VoiceBlend } from '../lib/voices';
import { chunks } from '../lib/kokoro';
import { sentencePhonemes } from '../lib/piper';

type Msg =
  | { id: number; op: 'speak'; base: string; engine: 'kokoro' | 'piper'; voice: string; lang: 'a' | 'b'; speaker: number; speed: number; accentWarmth?: number; blend?: VoiceBlend; localPiperKey?: string; text: string }
  | { id: number; op: 'cancel' }
  | { id: number; op: 'phonemes'; base: string; engine: 'kokoro' | 'piper'; lang: 'a' | 'b'; text: string };

const post = (m: any, t: Transferable[] = []) => (self as any).postMessage(m, t);
const sp = speechEngine(post);
// runs one after the other: a new Speak while one runs used to run both on the same ONNX session at once
const cancelled = new Set<number>();
let chain: Promise<unknown> = Promise.resolve();
const silence = (sr: number, s: number) => new Float32Array(Math.max(1, Math.round(sr * s)));

self.onmessage = (ev: MessageEvent<Msg>) => {
  const m = ev.data;
  if (m.op === 'cancel') { cancelled.add(m.id); return; }
  chain = chain.then(() => (cancelled.has(m.id) ? post({ id: m.id, type: 'cancelled' }) : run(m))).finally(() => cancelled.delete(m.id));
};

async function run(m: Exclude<Msg, { op: 'cancel' }>) {
  sp.setBase(m.base);
  try {
    if (m.op === 'phonemes') {
      const e = await sp.espeak();
      post({ id: m.id, type: 'phonemes', phonemes: m.engine === 'kokoro' ? chunks(e, m.text, m.lang).map((c) => c.phonemes) : sentencePhonemes(e, m.text) });
      return;
    }
    const t0 = performance.now();
    const v = {
      engine: m.engine,
      voice: m.voice,
      lang: m.lang,
      speaker: m.speaker,
      accentWarmth: m.accentWarmth,
      blend: m.blend,
      localPiperKey: m.localPiperKey,
    };
    const segments = splitSpeechPauses(m.text);

    // Build flat timeline of speech pieces and explicit inline pause gaps
    type Step = { kind: 'piece'; text: string; phonemes: string } | { kind: 'pause'; seconds: number };
    const steps: Step[] = [];
    for (const seg of segments) {
      if (seg.kind === 'pause') {
        steps.push({ kind: 'pause', seconds: seg.seconds });
      } else {
        const ps = await sp.pieces(v, seg.text);
        for (const p of ps) steps.push({ kind: 'piece', text: p.text, phonemes: p.phonemes });
      }
    }
    if (!steps.length) throw new Error('Nothing to read: type some words.');
    const sr = await sp.load(v, m.id);
    const totalPieces = steps.filter((s) => s.kind === 'piece').length || steps.length;
    post({ id: m.id, type: 'ready', parts: totalPieces, loadMs: performance.now() - t0 });

    let pieceIdx = 0;
    for (let k = 0; k < steps.length; k++) {
      if (cancelled.has(m.id)) return post({ id: m.id, type: 'cancelled' });
      const st = steps[k];
      if (st.kind === 'pause') {
        const audio = silence(sr, st.seconds);
        post({ id: m.id, type: 'chunk', index: Math.min(pieceIdx, totalPieces - 1), total: totalPieces, sr, text: `(${st.seconds}s pause)`, phonemes: '', audio }, [audio.buffer]);
        continue;
      }
      const wav = await sp.say(v, st, m.speed, m.id);
      const nextIsPiece = k + 1 < steps.length && steps[k + 1].kind === 'piece';
      const audio = m.engine === 'kokoro'
        ? (nextIsPiece ? concat([wav, silence(sr, PIECE_GAP.kokoro)]) : wav)
        : concat([wav, silence(sr, PIECE_GAP.piper)]);
      post({ id: m.id, type: 'chunk', index: pieceIdx, total: totalPieces, sr, text: st.text, phonemes: st.phonemes, audio }, [audio.buffer]);
      pieceIdx++;
    }
    post({ id: m.id, type: 'done', ms: performance.now() - t0 });
  } catch (err: any) {
    post({ id: m.id, type: 'error', error: err?.message || String(err) });
  }
}

function concat(parts: Float32Array[]) {
  const o = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  let k = 0;
  for (const p of parts) { o.set(p, k); k += p.length; }
  return o;
}

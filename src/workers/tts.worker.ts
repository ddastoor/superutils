// Text-to-Speech engine (worker): the neural voices of src/lib/speech.ts — our espeak.wasm (eSpeak NG → IPA) + ONNX
// Runtime Web running Kokoro-82M (US, UK & subtle blended Indian English voices, 24 kHz) or Piper (local L2-ARCTIC or
// optional browser-cached Hugging Face Indian English voices, 22.05 kHz). Supports inline [[pause:N]] silence markers.
import { speechEngine, splitSpeechPauses, shapeSpeechStepAudio, makeExactPauseSilence, normalizePauseSeconds } from '../lib/speech';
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

    // Build flat timeline of speech pieces and explicit inline pause gaps (merging consecutive pauses cleanly)
    type Step = { kind: 'piece'; text: string; phonemes: string } | { kind: 'pause'; seconds: number };
    const steps: Step[] = [];
    for (const seg of segments) {
      if (seg.kind === 'pause') {
        const prev = steps[steps.length - 1];
        if (prev && prev.kind === 'pause') {
          prev.seconds = normalizePauseSeconds(prev.seconds + seg.seconds);
        } else {
          steps.push({ kind: 'pause', seconds: seg.seconds });
        }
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
    let prevTailPadForPauseSec = 0;
    for (let k = 0; k < steps.length; k++) {
      if (cancelled.has(m.id)) return post({ id: m.id, type: 'cancelled' });
      const st = steps[k];
      const prevStep = k > 0 ? steps[k - 1] : null;
      const nextStep = k + 1 < steps.length ? steps[k + 1] : null;
      if (st.kind === 'pause') {
        const audio = makeExactPauseSilence(sr, st.seconds, prevTailPadForPauseSec, nextStep?.kind === 'piece');
        prevTailPadForPauseSec = 0;
        post({ id: m.id, type: 'chunk', index: Math.min(pieceIdx, totalPieces - 1), total: totalPieces, sr, text: `(${st.seconds}s pause)`, phonemes: '', audio }, [audio.buffer]);
        continue;
      }
      const wav = await sp.say(v, st, m.speed, m.id);
      const shaped = shapeSpeechStepAudio(wav, sr, {
        engine: m.engine,
        isFirstStep: k === 0,
        isLastStep: k === steps.length - 1,
        prevPauseSec: prevStep?.kind === 'pause' ? prevStep.seconds : null,
        nextPauseSec: nextStep?.kind === 'pause' ? nextStep.seconds : null,
        nextIsPiece: nextStep?.kind === 'piece',
      });
      prevTailPadForPauseSec = shaped.tailPadForNextPauseSec;
      const audio = shaped.audio;
      post({ id: m.id, type: 'chunk', index: pieceIdx, total: totalPieces, sr, text: st.text, phonemes: st.phonemes, audio }, [audio.buffer]);
      pieceIdx++;
    }
    post({ id: m.id, type: 'done', ms: performance.now() - t0 });
  } catch (err: any) {
    post({ id: m.id, type: 'error', error: err?.message || String(err) });
  }
}

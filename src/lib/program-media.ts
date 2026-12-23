// Lazy browser media synthesizer & stitcher for Program Builder (#/program).
// Zero WASM/models loaded on tab open! Every worker/engine starts lazily on first user action
// and is terminated cleanly when leaving the tab (src/lifecycle.ts).
import { audio } from './audio-client';
import { trackWorker, onLeave } from '../lifecycle';
import { voiceById } from './voices';
import { buildAudioStitchArgs, buildVideoStitchArgs } from './program-scripts';
import { titleCardAss, assFor } from './ffjobs';
import type { AudioPolish, VideoPolish } from './program';

// ------------------------------------------------------------------ 1. Instant Blank Silence MP3 (LAME WASM)

/**
 * Generates a clean universal stereo 44.1 kHz 128 kbps silent MP3 in < 0.2s using our existing
 * audio.wasm LAME encoder (no 31 MB video engine needed!).
 */
export async function makeSilenceMp3(seconds: number): Promise<{ blob: Blob; durationSec: number }> {
  const dur = Math.max(0.5, Math.min(600, Number.isFinite(seconds) ? seconds : 5));
  const sr = 44100;
  const totalSamples = Math.round(sr * dur);
  const zeroL = new Float32Array(totalSamples);
  const zeroR = new Float32Array(totalSamples);
  const bytes = await audio('mp3', [zeroL, zeroR], sr, { rate: 128 });
  return {
    blob: new Blob([bytes as BlobPart], { type: 'audio/mpeg' }),
    durationSec: dur,
  };
}

// ------------------------------------------------------------------ 2. Spoken Voice MP3 (Shared TTS Worker + LAME WASM)

let ttsWorker: Worker | null = null;
let ttsSeq = 0;
const ttsHandlers = new Map<number, (m: any) => void>();

function getTtsWorker(): Worker {
  if (!ttsWorker) {
    ttsWorker = trackWorker(
      new Worker(new URL('../workers/tts.worker.ts', import.meta.url), { type: 'module' }),
      'program-tts-worker',
      () => {
        for (const h of ttsHandlers.values()) h({ type: 'error', error: 'Voice creation stopped.' });
        ttsHandlers.clear();
        ttsWorker = null;
      },
    );
    ttsWorker.onmessage = (e) => ttsHandlers.get(e.data.id)?.(e.data);
    ttsWorker.onerror = (e) => {
      for (const h of ttsHandlers.values()) h({ type: 'error', error: e.message || 'Voice engine stopped unexpectedly.' });
      ttsHandlers.clear();
      ttsWorker = null;
    };
  }
  return ttsWorker;
}

export async function synthesizeNarrationMp3(
  narration: string,
  opts: {
    voiceId: string;
    speed: number;
    accentWarmth: number;
    baseUrl?: string;
    voiceOverride?: {
      engine: 'kokoro' | 'piper';
      lang: 'a' | 'b';
      speaker: number;
      blend?: { base: string; accent: string; weight: number };
      localPiperKey?: string;
    };
    onProgress?: (pct: number, label: string) => void;
    signal?: AbortSignal;
  },
): Promise<{ blob: Blob; durationSec: number }> {
  const webVoice = voiceById(opts.voiceId);
  const resolved = opts.voiceOverride
    ? { id: opts.voiceId, ...opts.voiceOverride }
    : webVoice && webVoice.engine !== 'system'
      ? { id: webVoice.id, engine: webVoice.engine, lang: webVoice.lang, speaker: webVoice.speaker, blend: webVoice.blend, localPiperKey: undefined }
      : null;
  if (!resolved) {
    throw new Error('Please pick a downloadable voice (such as Ananya, Meera, Vikram, or Heart) so it can be saved as an MP3.');
  }
  const text = narration.trim();
  if (!text) throw new Error('Please type or upload some words first.');

  const id = ++ttsSeq;
  const parts: Float32Array[] = [];
  let sr = 24000;

  if (opts.signal?.aborted) throw new Error('Voice creation cancelled.');
  opts.onProgress?.(0.05, 'Starting voice engine…');

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      ttsHandlers.delete(id);
      try { ttsWorker?.postMessage({ id, op: 'cancel' }); } catch { /* ignore */ }
      reject(new Error('Voice creation cancelled.'));
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => {
      ttsHandlers.delete(id);
      opts.signal?.removeEventListener('abort', onAbort);
    };

    ttsHandlers.set(id, (m) => {
      if (m.type === 'progress') {
        const isWarmup = String(m.what || '').startsWith('warming up');
        const pct = isWarmup ? 0.58 : (m.total ? Math.min(0.55, 0.08 + (m.loaded / m.total) * 0.47) : 0.25);
        const label = isWarmup
          ? 'Warming up natural voice engine (first time takes a few seconds)…'
          : `Loading ${m.what}… ${Math.round((m.loaded / Math.max(1, m.total)) * 100)}%`;
        opts.onProgress?.(pct, label);
      } else if (m.type === 'ready') {
        opts.onProgress?.(0.62, `Speaking part 1 of ${m.parts}…`);
      } else if (m.type === 'chunk') {
        sr = m.sr;
        parts.push(m.audio);
        const frac = 0.62 + 0.30 * ((m.index + 1) / Math.max(1, m.total));
        opts.onProgress?.(frac, `Speaking part ${m.index + 1} of ${m.total}…`);
      } else if (m.type === 'done') {
        cleanup();
        resolve();
      } else if (m.type === 'error' || m.type === 'cancelled') {
        cleanup();
        reject(new Error(m.error || 'Voice creation was stopped.'));
      }
    });
    try {
      getTtsWorker().postMessage({
        id,
        op: 'speak',
        base: opts.baseUrl || document.baseURI,
        engine: resolved.engine,
        voice: resolved.id,
        lang: resolved.lang,
        speaker: resolved.speaker,
        speed: opts.speed,
        accentWarmth: resolved.blend ? opts.accentWarmth : undefined,
        blend: resolved.blend,
        localPiperKey: resolved.localPiperKey,
        text,
      });
    } catch (err) {
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });

  if (opts.signal?.aborted) throw new Error('Voice creation cancelled.');
  if (!parts.length) throw new Error('No speech was produced. Please check the text and try again.');
  opts.onProgress?.(0.95, 'Saving spoken audio as MP3…');
  const totalLen = parts.reduce((sum, a) => sum + a.length, 0);
  const mono = new Float32Array(totalLen);
  let off = 0;
  for (const p of parts) { mono.set(p, off); off += p.length; }

  const mp3Bytes = await audio('mp3', [mono], sr, { rate: 128 });
  opts.onProgress?.(1, 'Ready');
  return {
    blob: new Blob([mp3Bytes as BlobPart], { type: 'audio/mpeg' }),
    durationSec: totalLen / sr,
  };
}

// ------------------------------------------------------------------ 3. Lightweight Media Duration Probe

export async function probeMediaDuration(blob: Blob, kind: 'audio' | 'video'): Promise<number> {
  return new Promise<number>((resolve) => {
    const url = URL.createObjectURL(blob);
    const el = document.createElement(kind);
    el.preload = 'metadata';
    const done = (d: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(d) && d > 0 ? d : 0);
    };
    const timer = window.setTimeout(() => done(0), 4000);
    el.onloadedmetadata = () => { clearTimeout(timer); done(el.duration); };
    el.onerror = () => { clearTimeout(timer); done(0); };
    el.src = url;
  });
}

// ------------------------------------------------------------------ 4. Lazy In-Browser Audio/Video Stitcher (ffmpeg.wasm)

let ffInst: any = null;
let ffLoading: Promise<any> | null = null;
let ffFontsLoaded = false;
let ffProgressCb: ((pct: number) => void) | null = null;
let ffLastLogs: string[] = [];

async function getMediaBuilder(onProgress?: (pct: number, label: string) => void): Promise<any> {
  if (ffInst) return ffInst;
  ffLoading ||= (async () => {
    onProgress?.(0.1, 'Preparing the video & audio studio (first time takes a few seconds)…');
    const { FFmpeg } = await import('@ffmpeg/ffmpeg');
    const f = new FFmpeg();
    const at = (p: string) => new URL(p, document.baseURI).href;
    f.on('log', ({ message }: { message: string }) => {
      ffLastLogs.push(message);
      if (ffLastLogs.length > 120) ffLastLogs.splice(0, 40);
    });
    f.on('progress', ({ progress }: { progress: number }) => {
      ffProgressCb?.(Math.max(0, Math.min(1, progress)));
    });
    await f.load({
      coreURL: at('vendor/ffmpeg/ffmpeg-core.js'),
      wasmURL: at('vendor/ffmpeg/ffmpeg-core.wasm'),
    });
    ffInst = f;
    ffFontsLoaded = false;
    onLeave('program-media', () => {
      try { f.terminate(); } catch { /* gone */ }
      ffInst = null;
      ffLoading = null;
      ffFontsLoaded = false;
    });
    return f;
  })().catch((e) => {
    ffLoading = null;
    throw e;
  });
  return ffLoading;
}

async function ensureBuilderFonts(ff: any): Promise<string> {
  const dir = '/fonts';
  if (!ffFontsLoaded) {
    try { await ff.createDir(dir); } catch { /* exists */ }
    for (const f of ['NotoSans_400Regular.ttf', 'NotoSans_700Bold.ttf']) {
      const res = await fetch(new URL(`vendor/fonts/${f}`, document.baseURI).href);
      if (res.ok) await ff.writeFile(`${dir}/${f}`, new Uint8Array(await res.arrayBuffer()));
    }
    ffFontsLoaded = true;
  }
  return dir;
}

function safeInputExt(file: File, fallback: string): string {
  const m = file.name.match(/\.([a-z0-9]{2,5})$/i);
  return m ? m[1].toLowerCase() : fallback;
}

export async function buildAudioInBrowser(
  files: readonly File[],
  polish: AudioPolish,
  onProgress?: (pct: number, label: string) => void,
): Promise<{ blob: Blob; durationSec: number }> {
  if (!files.length) throw new Error('Please choose at least one audio file first.');
  const ff = await getMediaBuilder(onProgress);
  ffLastLogs = [];

  const inNames: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const name = `pb_a_in_${i}.${safeInputExt(files[i], 'mp3')}`;
    inNames.push(name);
    onProgress?.(0.15 + (0.15 * i) / files.length, `Reading clip ${i + 1} of ${files.length}…`);
    await ff.writeFile(name, new Uint8Array(await files[i].arrayBuffer()));
  }

  const outName = 'pb_a_out.mp3';
  const args = buildAudioStitchArgs(inNames, outName, polish);
  ffProgressCb = (p) => onProgress?.(0.3 + p * 0.65, `Polishing audio… ${Math.round(p * 100)}%`);
  try {
    const code = await ff.exec(args);
    if (code !== 0) {
      const hint = ffLastLogs.slice(-4).join(' | ');
      throw new Error(`Could not finish building the audio file. ${hint}`);
    }
    const raw = await ff.readFile(outName);
    const bytes = raw instanceof Uint8Array ? raw : new TextEncoder().encode(String(raw));
    const blob = new Blob([bytes.slice().buffer], { type: 'audio/mpeg' });
    const durationSec = await probeMediaDuration(blob, 'audio');
    onProgress?.(1, 'Ready');
    return { blob, durationSec };
  } finally {
    ffProgressCb = null;
    for (const n of [...inNames, outName]) {
      try { await ff.deleteFile(n); } catch { /* ignore */ }
    }
  }
}

export async function buildVideoInBrowser(
  files: readonly File[],
  polish: VideoPolish,
  onProgress?: (pct: number, label: string) => void,
): Promise<{ blob: Blob; durationSec: number }> {
  if (!files.length) throw new Error('Please choose at least one video clip first.');
  const ff = await getMediaBuilder(onProgress);
  ffLastLogs = [];

  const durs: number[] = [];
  const inNames: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const name = `pb_v_in_${i}.${safeInputExt(files[i], 'mp4')}`;
    inNames.push(name);
    onProgress?.(0.12 + (0.15 * i) / files.length, `Reading video clip ${i + 1} of ${files.length}…`);
    const buf = new Uint8Array(await files[i].arrayBuffer());
    await ff.writeFile(name, buf);
    durs.push(await probeMediaDuration(files[i], 'video'));
  }

  const w = polish.resolution === '1080' ? 1920 : 1280;
  const h = polish.resolution === '1080' ? 1080 : 720;
  const needTitle = polish.titleCard.enabled && Boolean(polish.titleCard.title.trim() || polish.titleCard.subtitle.trim());
  const needWm = Boolean(polish.watermarkText.trim());
  const temps: string[] = [];
  let fontsDir = '';
  let titleAssPath: string | undefined;
  let watermarkAssPath: string | undefined;
  if (needTitle || needWm) {
    fontsDir = await ensureBuilderFonts(ff);
    if (needTitle) {
      const dur = Math.max(2, Math.min(12, Number(polish.titleCard.durationSec) || 4));
      const ass = titleCardAss(
        polish.titleCard.title.trim() || 'Presentation',
        polish.titleCard.subtitle.trim(),
        { dur, light: polish.titleCard.theme === 'light', accent: polish.titleCard.theme === 'warm' ? 'amber' : 'indigo' },
        w,
        h,
      );
      titleAssPath = '/pb_title.ass';
      await ff.writeFile(titleAssPath, new TextEncoder().encode(ass));
      temps.push(titleAssPath);
    }
    if (needWm) {
      const ass = assFor(polish.watermarkText.trim().slice(0, 48), { pos: 'bottom', size: 'small', colour: 'white', box: true }, w, h);
      watermarkAssPath = '/pb_wm.ass';
      await ff.writeFile(watermarkAssPath, new TextEncoder().encode(ass));
      temps.push(watermarkAssPath);
    }
  }
  const outName = 'pb_v_out.mp4';
  const args = buildVideoStitchArgs(inNames, outName, polish, { clipDurations: durs, fontsDir, titleAssPath, watermarkAssPath });

  ffProgressCb = (p) => onProgress?.(0.28 + p * 0.68, `Building video… ${Math.round(p * 100)}%`);
  try {
    const code = await ff.exec(args);
    if (code !== 0) {
      const hint = ffLastLogs.slice(-4).join(' | ');
      throw new Error(`Could not finish building the video. Try enabling "Join automatically on my computer" for very large videos. (${hint})`);
    }
    const raw = await ff.readFile(outName);
    const bytes = raw instanceof Uint8Array ? raw : new TextEncoder().encode(String(raw));
    const blob = new Blob([bytes.slice().buffer], { type: 'video/mp4' });
    const durationSec = await probeMediaDuration(blob, 'video');
    onProgress?.(1, 'Ready');
    return { blob, durationSec };
  } finally {
    ffProgressCb = null;
    for (const n of [...inNames, ...temps, outName]) {
      try { await ff.deleteFile(n); } catch { /* ignore */ }
    }
  }
}

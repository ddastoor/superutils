// Manages local-disk English-only neural voice packs inside <userData>/models/
// (Core Kokoro-82M + starter studio voice vectors + on-demand extra Kokoro .bin + Hugging Face Piper English models).
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { downloadFile } from './downloader';
import {
  DESKTOP_VOICE_CATALOG,
  desktopVoiceById,
  type DesktopVoiceEntry,
  type ProgressEvent,
  type VoiceStatusEntry,
} from '../../../src/lib/program-desktop';

const KOKORO_REV = '1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const KOKORO_BASE = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/${KOKORO_REV}`;
const KOKORO_MODEL_SHA256 = 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478';

/** Starter Kokoro raw style vectors needed for all starter Indian-subtle, British & US voices (~6.8 MB total). */
export const STARTER_KOKORO_VOICES = [
  'bf_emma',
  'bf_isabella',
  'bf_alice',
  'bm_george',
  'bm_fable',
  'bm_lewis',
  'af_heart',
  'af_bella',
  'am_michael',
  'hf_alpha',
  'hf_beta',
  'hm_omega',
  'hm_psi',
] as const;

function fileSizeSafe(p: string): number {
  try { return existsSync(p) ? statSync(p).size : 0; } catch { return 0; }
}

export function isVoiceInstalled(modelsDir: string, v: DesktopVoiceEntry): boolean {
  if (v.engine === 'kokoro') {
    if (!existsSync(join(modelsDir, 'kokoro', 'model_quantized.onnx'))) return false;
    const files = v.kokoroFiles?.length ? v.kokoroFiles : [v.id];
    return files.every((f) => existsSync(join(modelsDir, 'kokoro', 'voices', `${f}.bin`)));
  }
  if (v.piper) {
    return existsSync(join(modelsDir, 'piper', `${v.piper.key}.onnx`))
      && existsSync(join(modelsDir, 'piper', `${v.piper.key}.onnx.json`));
  }
  return false;
}

export function voiceDiskBytes(modelsDir: string, v: DesktopVoiceEntry): number {
  if (v.engine === 'kokoro') {
    const files = v.kokoroFiles?.length ? v.kokoroFiles : [v.id];
    return files.reduce((s, f) => s + fileSizeSafe(join(modelsDir, 'kokoro', 'voices', `${f}.bin`)), 0);
  }
  if (v.piper) {
    return fileSizeSafe(join(modelsDir, 'piper', `${v.piper.key}.onnx`))
      + fileSizeSafe(join(modelsDir, 'piper', `${v.piper.key}.onnx.json`));
  }
  return 0;
}

export function totalModelsDiskBytes(modelsDir: string): number {
  if (!existsSync(modelsDir)) return 0;
  let total = 0;
  const walk = (d: string) => {
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, ent.name);
      if (ent.isDirectory()) walk(full);
      else total += fileSizeSafe(full);
    }
  };
  walk(modelsDir);
  return total;
}

export function listVoicesWithStatus(modelsDir: string): { voices: VoiceStatusEntry[]; totalBytes: number } {
  const voices: VoiceStatusEntry[] = DESKTOP_VOICE_CATALOG.map((v) => ({
    ...v,
    installed: isVoiceInstalled(modelsDir, v),
    diskBytes: voiceDiskBytes(modelsDir, v),
  }));
  return { voices, totalBytes: totalModelsDiskBytes(modelsDir) };
}

/** Downloads Core Kokoro-82M (~92 MB) + starter studio voice style vectors (~6.8 MB) with live progress. */
export async function ensureCoreKokoro(
  modelsDir: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<void> {
  const kokoroDir = join(modelsDir, 'kokoro');
  const voicesDir = join(kokoroDir, 'voices');
  mkdirSync(voicesDir, { recursive: true });

  const modelPath = join(kokoroDir, 'model_quantized.onnx');
  if (!existsSync(modelPath)) {
    await downloadFile({
      url: `${KOKORO_BASE}/onnx/model_quantized.onnx`,
      destPath: modelPath,
      expectedSha256: KOKORO_MODEL_SHA256,
      signal,
      onProgress: (pr) => {
        emit({
          jobId,
          kind: 'setup',
          title: 'Downloading natural studio voice engine',
          detail: pr.totalBytes > 0
            ? `${(pr.loadedBytes / 1048576).toFixed(1)} MB of ${(pr.totalBytes / 1048576).toFixed(1)} MB`
            : `${(pr.loadedBytes / 1048576).toFixed(1)} MB downloaded`,
          pct: pr.pct,
          loadedBytes: pr.loadedBytes,
          totalBytes: pr.totalBytes,
          speedBps: pr.speedBps,
          cancellable: true,
        });
      },
    });
  }

  const missingVoices = STARTER_KOKORO_VOICES.filter((id) => !existsSync(join(voicesDir, `${id}.bin`)));
  for (let i = 0; i < missingVoices.length; i++) {
    const vid = missingVoices[i];
    emit({
      jobId,
      kind: 'setup',
      title: 'Downloading starter studio voices',
      detail: `Voice ${i + 1} of ${missingVoices.length}…`,
      pct: Math.round(((i + 1) / missingVoices.length) * 100),
      cancellable: true,
    });
    await downloadFile({
      url: `${KOKORO_BASE}/voices/${vid}.bin`,
      destPath: join(voicesDir, `${vid}.bin`),
      signal,
    });
  }
}

/** Downloads any on-demand English voice pack from Hugging Face into <userData>/models/. */
export async function downloadDesktopVoice(
  modelsDir: string,
  voiceId: string,
  emit: (ev: ProgressEvent) => void,
  jobId: string,
  signal?: AbortSignal,
): Promise<VoiceStatusEntry> {
  const entry = desktopVoiceById(voiceId);
  if (!entry) throw new Error(`Unknown voice "${voiceId}".`);

  if (entry.engine === 'kokoro') {
    await ensureCoreKokoro(modelsDir, (e) => emit({ ...e, kind: 'voice' }), jobId, signal);
    const voicesDir = join(modelsDir, 'kokoro', 'voices');
    mkdirSync(voicesDir, { recursive: true });
    const needed = entry.kokoroFiles?.length ? entry.kokoroFiles : [entry.id];
    for (let i = 0; i < needed.length; i++) {
      const f = needed[i];
      const dest = join(voicesDir, `${f}.bin`);
      if (existsSync(dest)) continue;
      await downloadFile({
        url: `${KOKORO_BASE}/voices/${f}.bin`,
        destPath: dest,
        signal,
        onProgress: (pr) => {
          emit({
            jobId,
            kind: 'voice',
            title: `Downloading ${entry.label}`,
            detail: `${(pr.loadedBytes / 1048576).toFixed(2)} MB of ${(pr.totalBytes / 1048576 || entry.mb).toFixed(2)} MB`,
            pct: pr.pct,
            loadedBytes: pr.loadedBytes,
            totalBytes: pr.totalBytes,
            speedBps: pr.speedBps,
            cancellable: true,
          });
        },
      });
    }
  } else if (entry.piper) {
    const piperDir = join(modelsDir, 'piper');
    mkdirSync(piperDir, { recursive: true });
    const cfgDest = join(piperDir, `${entry.piper.key}.onnx.json`);
    const onnxDest = join(piperDir, `${entry.piper.key}.onnx`);

    emit({ jobId, kind: 'voice', title: `Downloading ${entry.label}`, detail: 'Fetching voice configuration…', pct: 2, cancellable: true });
    await downloadFile({ url: entry.piper.configUrl, destPath: cfgDest, signal });
    await downloadFile({
      url: entry.piper.modelUrl,
      destPath: onnxDest,
      signal,
      onProgress: (pr) => {
        emit({
          jobId,
          kind: 'voice',
          title: `Downloading ${entry.label}`,
          detail: pr.totalBytes > 0
            ? `${(pr.loadedBytes / 1048576).toFixed(1)} MB of ${(pr.totalBytes / 1048576).toFixed(1)} MB`
            : `${(pr.loadedBytes / 1048576).toFixed(1)} MB downloaded`,
          pct: pr.pct,
          loadedBytes: pr.loadedBytes,
          totalBytes: pr.totalBytes,
          speedBps: pr.speedBps,
          cancellable: true,
        });
      },
    });
  }

  emit({ jobId, kind: 'voice', title: `${entry.label} is ready offline`, detail: 'Saved to your computer', pct: 100, done: true });
  return {
    ...entry,
    installed: isVoiceInstalled(modelsDir, entry),
    diskBytes: voiceDiskBytes(modelsDir, entry),
  };
}

export function deleteDesktopVoice(modelsDir: string, voiceId: string): void {
  const entry = desktopVoiceById(voiceId);
  if (!entry) throw new Error(`Unknown voice "${voiceId}".`);
  if (entry.starter) throw new Error('Starter studio voices stay installed so your basic announcements always work offline.');

  if (entry.engine === 'kokoro') {
    const starterSet = new Set<string>(STARTER_KOKORO_VOICES);
    const files = entry.kokoroFiles?.length ? entry.kokoroFiles : [entry.id];
    for (const f of files) {
      if (starterSet.has(f)) continue;
      const p = join(modelsDir, 'kokoro', 'voices', `${f}.bin`);
      if (existsSync(p)) unlinkSync(p);
    }
  } else if (entry.piper) {
    for (const ext of ['.onnx', '.onnx.json']) {
      const p = join(modelsDir, 'piper', `${entry.piper.key}${ext}`);
      if (existsSync(p)) unlinkSync(p);
    }
  }
}

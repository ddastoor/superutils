// Lifecycle-tracked Web Worker client for Photo Upscaler (#/upscale).
// Spawned lazily on first upscale (zero ONNX/WASM loaded on open), supports instant Cancel,
// and terminates automatically when leaving the tab.
import { trackWorker } from '../lifecycle';
import type { UpscaleFactor } from './upscale';

export interface UpscaleProgress {
  phase: 'fetch' | 'init' | 'tile';
  done: number;
  total: number;
}

export interface UpscaleResult {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  tiles: number;
  ms: number;
}

let worker: Worker | null = null;
let seq = 1;
let activeJob: { id: number; res: (v: UpscaleResult) => void; rej: (e: Error) => void; onProgress?: (p: UpscaleProgress) => void } | null = null;

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = trackWorker(
    new Worker(new URL('../workers/upscale.worker.ts', import.meta.url), { type: 'module' }),
    'upscale-worker',
    () => {
      if (activeJob) {
        activeJob.rej(new Error('Cancelled'));
        activeJob = null;
      }
      worker = null;
    },
  );
  worker.onmessage = (ev: MessageEvent<any>) => {
    const d = ev.data;
    if (!activeJob || d.id !== activeJob.id) return;
    if (d.type === 'progress') {
      activeJob.onProgress?.({ phase: d.phase, done: d.done, total: d.total });
    } else if (d.type === 'done') {
      const job = activeJob;
      activeJob = null;
      job.res(d.result);
    } else if (d.type === 'error') {
      const job = activeJob;
      activeJob = null;
      job.rej(new Error(d.error || 'Upscale failed'));
    }
  };
  worker.onerror = (ev) => {
    if (activeJob) {
      activeJob.rej(new Error(ev.message || 'Photo Upscaler worker failed'));
      activeJob = null;
    }
  };
  return worker;
}

export function cancelUpscale(): void {
  if (worker) {
    try { worker.terminate(); } catch { /* ignore */ }
    worker = null;
  }
  if (activeJob) {
    activeJob.rej(new Error('Cancelled'));
    activeJob = null;
  }
}

export function runUpscale(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: { scale: UpscaleFactor; tileSize: number; strength: number; onProgress?: (p: UpscaleProgress) => void },
): Promise<UpscaleResult> {
  if (activeJob) cancelUpscale();
  return new Promise((res, rej) => {
    const id = seq++;
    activeJob = { id, res, rej, onProgress: opts.onProgress };
    const copy = new Uint8ClampedArray(rgba);
    ensureWorker().postMessage({
      id,
      base: document.baseURI,
      rgba: copy,
      width,
      height,
      scale: opts.scale,
      tileSize: opts.tileSize,
      strength: opts.strength,
    }, [copy.buffer]);
  });
}

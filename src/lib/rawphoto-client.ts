// Lifecycle-tracked Web Worker client for RAW Photo Developer (#/rawphoto).
// Spawned lazily on first RAW decode (zero WASM loaded on tab open) and terminated automatically on leave.
import { trackWorker } from '../lifecycle';
import type { RawDecodeOptions, RawDevelopParams, RawPhotoMetadata } from './rawphoto';
import type { RawToneHistogram } from '../wasm/rawtone';

export interface RawPreviewFrame {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RawDecodeResponse {
  meta: RawPhotoMetadata;
  decodeMs: number;
  preview: RawPreviewFrame;
  histogram: RawToneHistogram;
}

export interface RawDevelopResponse {
  gradeMs: number;
  preview: RawPreviewFrame;
  histogram: RawToneHistogram;
}

let worker: Worker | null = null;
let seq = 1;
const pending = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = trackWorker(
    new Worker(new URL('../workers/rawphoto.worker.ts', import.meta.url), { type: 'module' }),
    'rawphoto-worker',
    () => {
      for (const [, p] of pending) p.rej(new Error('Cancelled'));
      pending.clear();
      worker = null;
    },
  );
  worker.onmessage = (ev: MessageEvent<any>) => {
    const { id, result, error } = ev.data;
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.rej(new Error(error));
    else p.res(result);
  };
  worker.onerror = (ev) => {
    for (const [, p] of pending) p.rej(new Error(ev.message || 'RAW Photo worker failed'));
    pending.clear();
  };
  return worker;
}

function call<T>(msg: any, transfer: Transferable[] = []): Promise<T> {
  return new Promise((res, rej) => {
    const id = seq++;
    pending.set(id, { res, rej });
    ensureWorker().postMessage({ id, ...msg }, transfer);
  });
}

export function decodeRawPhoto(
  bytes: Uint8Array,
  decodeOpts: RawDecodeOptions,
  developParams: RawDevelopParams,
): Promise<RawDecodeResponse> {
  const copy = bytes.slice();
  return call<RawDecodeResponse>({ op: 'decode', buf: copy.buffer, decodeOpts, developParams }, [copy.buffer]);
}

export function redecodeRawPhoto(
  decodeOpts: RawDecodeOptions,
  developParams: RawDevelopParams,
): Promise<RawDecodeResponse> {
  return call<RawDecodeResponse>({ op: 'redecode', decodeOpts, developParams });
}

export function developRawPreview(developParams: RawDevelopParams): Promise<RawDevelopResponse> {
  return call<RawDevelopResponse>({ op: 'develop', developParams });
}

export function exportDevelopedRaw(
  decodeOpts: RawDecodeOptions,
  developParams: RawDevelopParams,
  forceFullRes = true,
): Promise<RawPreviewFrame> {
  return call<RawPreviewFrame>({ op: 'export', decodeOpts, developParams, forceFullRes });
}

export function extractRawThumb(): Promise<{ bytes: Uint8Array; mime: string }> {
  return call<{ bytes: Uint8Array; mime: string }>({ op: 'thumb' });
}

export function resetRawWorker(): Promise<void> {
  if (!worker) return Promise.resolve();
  return call<void>({ op: 'reset' });
}

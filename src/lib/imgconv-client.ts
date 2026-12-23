// Lifecycle-tracked Web Worker client for Any-Format Image Converter (#/imgconv).
// Spawned lazily on first conversion (zero ImageMagick WASM loaded on open) and terminated on leave.
import { trackWorker } from '../lifecycle';
import type { ImgConvOptions, ImgConvResult } from './imgconv';

let worker: Worker | null = null;
let seq = 1;
const pending = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = trackWorker(
    new Worker(new URL('../workers/imgconv.worker.ts', import.meta.url), { type: 'module' }),
    'imgconv-worker',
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
    for (const [, p] of pending) p.rej(new Error(ev.message || 'ImageMagick worker failed'));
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

export function convertAnyImage(
  bytes: Uint8Array,
  filename: string,
  opts: ImgConvOptions,
): Promise<ImgConvResult> {
  const copy = bytes.slice();
  return call<ImgConvResult>({ op: 'convert', buf: copy.buffer, filename, opts }, [copy.buffer]);
}

export function mergeImagesMultiPage(
  files: Array<{ bytes: Uint8Array; name: string }>,
  target: 'PDF' | 'TIFF',
  opts: ImgConvOptions,
): Promise<{ bytes: Uint8Array; pages: number; mime: string; ext: string; ms: number }> {
  const copies = files.map((f) => ({ buf: f.bytes.slice().buffer, name: f.name }));
  return call(
    { op: 'merge', files: copies, target, opts },
    copies.map((c) => c.buf),
  );
}

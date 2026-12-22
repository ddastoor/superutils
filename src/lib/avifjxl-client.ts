// Lifecycle-tracked Web Worker client for AVIF & JPEG XL encoding/decoding.
// Spawned lazily on first conversion in `#/avifjxl` and terminated automatically when leaving the tab.
import { trackWorker } from '../lifecycle';
import type { Img } from '../wasm/imgproc';
import type { AvifEncodeOpts, JxlEncodeOpts } from './avifjxl';

let worker: Worker | null = null;
let seq = 1;
const pending = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();

function ensureWorker(): Worker {
  if (worker) return worker;
  worker = trackWorker(
    new Worker(new URL('../workers/avifjxl.worker.ts', import.meta.url), { type: 'module' }),
    'avifjxl-worker',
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
    for (const [, p] of pending) p.rej(new Error(ev.message || 'AVIF/JXL codec worker failed'));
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

export function decodeAvif(bytes: Uint8Array): Promise<Img> {
  const copy = bytes.slice();
  return call<Img>({ op: 'decode-avif', buf: copy.buffer }, [copy.buffer]);
}

export function decodeJxl(bytes: Uint8Array): Promise<Img> {
  const copy = bytes.slice();
  return call<Img>({ op: 'decode-jxl', buf: copy.buffer }, [copy.buffer]);
}

export function encodeAvif(img: Img, opts: Partial<AvifEncodeOpts> = {}): Promise<Uint8Array> {
  const copy = new Uint8ClampedArray(img.data);
  return call<ArrayBuffer>(
    { op: 'encode-avif', img: { data: copy, width: img.width, height: img.height }, opts },
    [copy.buffer],
  ).then((buf) => new Uint8Array(buf));
}

export function encodeJxl(img: Img, opts: Partial<JxlEncodeOpts> = {}): Promise<Uint8Array> {
  const copy = new Uint8ClampedArray(img.data);
  return call<ArrayBuffer>(
    { op: 'encode-jxl', img: { data: copy, width: img.width, height: img.height }, opts },
    [copy.buffer],
  ).then((buf) => new Uint8Array(buf));
}

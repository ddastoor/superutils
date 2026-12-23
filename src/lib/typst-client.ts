// Lifecycle-tracked client for the lazy Typst WebAssembly worker.
import { trackWorker } from '../lifecycle';
import type { TypstDiagnostic } from './typst';

export interface TypstAsset {
  name: string;
  data: Uint8Array;
  isText?: boolean;
}

export interface TypstCompileResult {
  hasError: boolean;
  diagnostics: TypstDiagnostic[];
  svg: string | null;
  pdf: Uint8Array | null;
  pageCount: number;
  widthPt: number;
  heightPt: number;
  compileMs: number;
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, {
  res: (v: any) => void;
  rej: (e: Error) => void;
  onProgress?: (stage: string) => void;
}>();

function getWorker(): Worker {
  if (!worker) {
    worker = trackWorker(
      new Worker(new URL('../workers/typst.worker.ts', import.meta.url), { type: 'module' }),
      'typst-worker',
      () => {
        for (const p of pending.values()) p.rej(new Error('Typst worker terminated'));
        pending.clear();
        worker = null;
      },
    );
    worker.onmessage = (e: MessageEvent) => {
      const m = e.data;
      const p = pending.get(m.id);
      if (!p) return;
      if (m.type === 'progress') {
        p.onProgress?.(m.stage);
        return;
      }
      pending.delete(m.id);
      if (m.ok) p.res(m.result);
      else p.rej(new Error(m.error || 'Typst worker failed'));
    };
    worker.onerror = (e: ErrorEvent) => {
      const err = new Error(e.message || 'Typst worker crashed');
      for (const p of pending.values()) p.rej(err);
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

function call<T>(payload: Record<string, unknown>, onProgress?: (stage: string) => void): Promise<T> {
  const w = getWorker();
  const id = ++seq;
  return new Promise<T>((res, rej) => {
    pending.set(id, { res, rej, onProgress });
    w.postMessage({ ...payload, id });
  });
}

export function compileTypst(
  source: string,
  opts: { assets?: TypstAsset[]; wantPdf?: boolean; onProgress?: (stage: string) => void } = {},
): Promise<TypstCompileResult> {
  return call<TypstCompileResult>(
    {
      op: 'compile',
      baseUrl: document.baseURI,
      source,
      assets: opts.assets || [],
      wantPdf: !!opts.wantPdf,
    },
    opts.onProgress,
  );
}

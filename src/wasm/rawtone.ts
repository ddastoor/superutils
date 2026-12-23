// Lazy WASI binding for rawtone.wasm (6.2 KB C99 16-bit linear RAW tone mapper & 64-bin RGB/Luma histogram).
// Normalizes both Node `ctx.wasm('rawtone')` exports and browser `instantiateWasi(url)` instances.
import { instantiateWasi } from './wasi';
import wasmUrl from './bin/rawtone.wasm?url';

export interface RawToneHistogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  clippedShadows: number;
  clippedHighlights: number;
}

export interface RawToneResult {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  histogram: RawToneHistogram;
}

export interface RawToneEngine {
  downsample16(src16: Uint16Array, sw: number, sh: number, dw: number, dh: number): Uint16Array;
  develop(src16: Uint16Array, w: number, h: number, params12: Float32Array): RawToneResult;
}

export function bindRawTone(inst: any): RawToneEngine {
  const e = inst.exports ?? inst;
  const mem: WebAssembly.Memory = inst.memory ?? e.memory;

  function alloc(bytes: number): number {
    const ptr = e.rt_alloc(bytes) >>> 0;
    if (!ptr) throw new Error(`rawtone.wasm could not allocate ${bytes} bytes.`);
    return ptr;
  }

  return {
    downsample16(src16, sw, sh, dw, dh) {
      if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) throw new Error('Invalid downsample dimensions.');
      const srcBytes = sw * sh * 3 * 2;
      const dstBytes = dw * dh * 3 * 2;
      if (src16.length < sw * sh * 3) throw new Error('16-bit source buffer too small.');
      const pSrc = alloc(srcBytes);
      let pDst = 0;
      try {
        pDst = alloc(dstBytes);
        new Uint16Array(mem.buffer, pSrc, sw * sh * 3).set(src16.subarray(0, sw * sh * 3));
        const rc = e.rt_downsample16(pSrc, sw, sh, pDst, dw, dh);
        if (rc !== 0) throw new Error(`rawtone downsample failed (${rc})`);
        return new Uint16Array(mem.buffer, pDst, dw * dh * 3).slice();
      } finally {
        e.rt_free(pSrc);
        if (pDst) e.rt_free(pDst);
      }
    },

    develop(src16, w, h, params12) {
      if (w <= 0 || h <= 0) throw new Error('Invalid image dimensions.');
      if (src16.length < w * h * 3) throw new Error('16-bit source buffer too small.');
      if (params12.length < 12) throw new Error('Expected 12 float develop parameters.');

      const srcBytes = w * h * 3 * 2;
      const dstBytes = w * h * 4;
      const pSrc = alloc(srcBytes);
      let pDst = 0, pPar = 0, pHist = 0;
      try {
        pDst = alloc(dstBytes);
        pPar = alloc(12 * 4);
        pHist = alloc(258 * 4);
        new Uint16Array(mem.buffer, pSrc, w * h * 3).set(src16.subarray(0, w * h * 3));
        new Float32Array(mem.buffer, pPar, 12).set(params12.subarray(0, 12));
        const rc = e.rt_develop(pSrc, pDst, w, h, pPar, pHist);
        if (rc !== 0) throw new Error(`rawtone develop failed (${rc})`);
        const rgba = new Uint8ClampedArray(new Uint8Array(mem.buffer, pDst, dstBytes).slice());
        const hRaw = new Uint32Array(mem.buffer, pHist, 258).slice();
        return {
          rgba,
          width: w,
          height: h,
          histogram: {
            r: hRaw.slice(0, 64),
            g: hRaw.slice(64, 128),
            b: hRaw.slice(128, 192),
            luma: hRaw.slice(192, 256),
            clippedShadows: hRaw[256],
            clippedHighlights: hRaw[257],
          },
        };
      } finally {
        e.rt_free(pSrc);
        if (pDst) e.rt_free(pDst);
        if (pPar) e.rt_free(pPar);
        if (pHist) e.rt_free(pHist);
      }
    },
  };
}

let cached: Promise<RawToneEngine> | null = null;
export function getRawTone(): Promise<RawToneEngine> {
  return (cached ||= instantiateWasi(wasmUrl).then((inst) => bindRawTone(inst)));
}

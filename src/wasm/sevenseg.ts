// Wrapper for sevenseg.wasm (wasm/sevenseg): a port of ssocr's seven-segment recognition method (GPL-3.0) reading a plain
// greyscale buffer — the Meter Reading Snap tab. `bindSevenseg(exports)` is environment-neutral so the Node unit tests use
// it too. The tab fills the buffer from the cropped meter display; this module thresholds (Otsu or a given level) and reads.
import { instantiateWasi } from './wasi';
import wasmUrl from './bin/sevenseg.wasm?url';
import { lazyEngine } from '../lifecycle';

export interface SegDigit { x1: number; y1: number; x2: number; y2: number; segments: number; char: string }
export interface SegReading { text: string; threshold: number; digits: SegDigit[]; confidence: number }

export interface SegOptions {
  /** -1 (default) = the digits are the minority of pixels; 0 = brighter than the ground (LED); 1 = darker (LCD) */
  foreground?: -1 | 0 | 1;
  /** -1 (default) = Otsu's threshold; 0..255 = that grey level */
  threshold?: number;
  /** a segment counts as lit when at least this % of its scanline is foreground (default 20) */
  needPercent?: number;
}

export function bindSevenseg(e: any) {
  const MAXW = 2000, MAXH = 800;
  /** read a greyscale buffer (one byte a pixel, row-major, w×h) and return the digits */
  function read(grey: Uint8Array | Uint8ClampedArray, w: number, h: number, o: SegOptions = {}): SegReading {
    if (w < 3 || h < 3 || w > MAXW || h > MAXH || grey.length < w * h) return { text: '', threshold: 0, digits: [], confidence: 0 };
    const buf = new Uint8Array(e.memory.buffer, e.ss_buf(), w * h);
    buf.set(grey.subarray(0, w * h));
    const n = e.ss_read(w, h, o.foreground ?? -1, o.threshold ?? -1, o.needPercent ?? 20) as number;
    const text = cstr(e.ss_text());
    const b = new Int32Array(e.memory.buffer, e.ss_boxes(), n * 5);
    const digits: SegDigit[] = [];
    for (let i = 0; i < n; i++) digits.push({ x1: b[i * 5], y1: b[i * 5 + 1], x2: b[i * 5 + 2], y2: b[i * 5 + 3], segments: b[i * 5 + 4], char: text[i] || '?' });
    const known = [...text].filter((c) => c !== '?').length;
    return { text, threshold: e.ss_threshold() as number, digits, confidence: n ? known / n : 0 };
  }
  function cstr(at: number): string {
    const m = new Uint8Array(e.memory.buffer, at, 41);
    let n = 0; while (n < 41 && m[n]) n++;
    return new TextDecoder().decode(m.subarray(0, n));
  }
  return { read };
}

export type Sevenseg = ReturnType<typeof bindSevenseg>;
export const sevenseg = lazyEngine('sevenseg', () => instantiateWasi(wasmUrl).then((x) => bindSevenseg(x.exports)));

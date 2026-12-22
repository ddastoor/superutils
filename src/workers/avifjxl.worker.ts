// Dedicated Web Worker for AVIF (libavif / AOM) and JPEG XL (libjxl) single-thread WebAssembly codecs
// (`@jsquash/avif` & `@jsquash/jxl`, Apache-2.0). Each of the four WASM binaries is fetched & instantiated
// individually ONLY on first use of that specific codec direction, avoiding bundling unused multi-threaded
// `_mt` binaries (~6.9 MB saved) and keeping zero load on tab open.
import avifEncWasmUrl from '@jsquash/avif/codec/enc/avif_enc.wasm?url';
import avifDecWasmUrl from '@jsquash/avif/codec/dec/avif_dec.wasm?url';
import jxlEncWasmUrl from '@jsquash/jxl/codec/enc/jxl_enc.wasm?url';
import jxlDecWasmUrl from '@jsquash/jxl/codec/dec/jxl_dec.wasm?url';
import { buildAvifEncodeParams, buildJxlEncodeParams } from '../lib/avifjxl';

type Img = { data: Uint8ClampedArray; width: number; height: number };

let avifEncP: Promise<any> | null = null;
let avifDecP: Promise<any> | null = null;
let jxlEncP: Promise<any> | null = null;
let jxlDecP: Promise<any> | null = null;

async function initEmscripten(loadFactory: () => Promise<{ default: any }>, wasmUrl: string) {
  const [mod, res] = await Promise.all([loadFactory(), fetch(wasmUrl)]);
  if (!res.ok) throw new Error(`Could not load WebAssembly codec (${res.status})`);
  const wasmBinary = await res.arrayBuffer();
  return mod.default({ noInitialRun: true, wasmBinary });
}

const getAvifEnc = () => (avifEncP ||= initEmscripten(() => import('@jsquash/avif/codec/enc/avif_enc.js' as any), avifEncWasmUrl));
const getAvifDec = () => (avifDecP ||= initEmscripten(() => import('@jsquash/avif/codec/dec/avif_dec.js' as any), avifDecWasmUrl));
const getJxlEnc  = () => (jxlEncP  ||= initEmscripten(() => import('@jsquash/jxl/codec/enc/jxl_enc.js' as any), jxlEncWasmUrl));
const getJxlDec  = () => (jxlDecP  ||= initEmscripten(() => import('@jsquash/jxl/codec/dec/jxl_dec.js' as any), jxlDecWasmUrl));

self.onmessage = async (ev: MessageEvent<any>) => {
  const { id, op } = ev.data;
  try {
    let result: any;
    if (op === 'decode-avif') {
      const m = await getAvifDec();
      const dec = m.decode(ev.data.buf, 8);
      if (!dec) throw new Error('Could not decode AVIF image — file may be corrupted or unsupported.');
      const data = new Uint8ClampedArray(dec.data);
      result = { data, width: dec.width, height: dec.height } satisfies Img;
    } else if (op === 'decode-jxl') {
      const m = await getJxlDec();
      const dec = m.decode(ev.data.buf);
      if (!dec) throw new Error('Could not decode JPEG XL image — file may be corrupted or unsupported.');
      const data = new Uint8ClampedArray(dec.data);
      result = { data, width: dec.width, height: dec.height } satisfies Img;
    } else if (op === 'encode-avif') {
      const { img, opts } = ev.data as { img: Img; opts: any };
      const m = await getAvifEnc();
      const params = buildAvifEncodeParams(opts);
      const encoded: Uint8Array | null = m.encode(new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength), img.width, img.height, params);
      if (!encoded) throw new Error('AVIF encoding failed.');
      result = encoded.slice().buffer;
    } else if (op === 'encode-jxl') {
      const { img, opts } = ev.data as { img: Img; opts: any };
      const m = await getJxlEnc();
      const params = buildJxlEncodeParams(opts);
      const encoded: Uint8Array | null = m.encode(new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.byteLength), img.width, img.height, params);
      if (!encoded) throw new Error('JPEG XL encoding failed.');
      result = encoded.slice().buffer;
    } else {
      throw new Error(`Unknown avifjxl worker op: ${op}`);
    }

    const tr: Transferable[] = [];
    if (result instanceof ArrayBuffer) tr.push(result);
    else if (result?.data?.buffer) tr.push(result.data.buffer);
    (self as any).postMessage({ id, result }, tr);
  } catch (e: any) {
    (self as any).postMessage({ id, error: e?.message || String(e) });
  }
};

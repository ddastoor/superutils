// Dedicated Web Worker for Photo Upscaler (#/upscale, potentials #2):
// Runs Real-ESRGAN general-x4v3 (4.87 MB ONNX, BSD-3-Clause, SHA-256 pinned in scripts/assets.json)
// on ONNX Runtime Web WebAssembly (already shared on the site — zero extra WASM engine) using seamless
// overlapping tiles so large photos upscale cleanly on both PCs and phones without OOM.
import * as ort from 'onnxruntime-web/wasm';
import {
  UPSCALE_MODEL_PATH, UPSCALE_MODEL_BYTES,
  computeTiles, extractTileNchw, placeTileRgba, hasTransparency, upscaleAlphaBilinear,
  downsample2xBox, blendWithOriginal,
  type UpscaleFactor,
} from '../lib/upscale';

const post = (m: unknown, t: Transferable[] = []) => (self as any).postMessage(m, t);

let sessionP: Promise<ort.InferenceSession> | null = null;

function getSession(base: string, jobId: number): Promise<ort.InferenceSession> {
  if (sessionP) return sessionP;
  sessionP = (async () => {
    ort.env.wasm.numThreads = 1; // GitHub Pages cannot enable cross-origin isolation
    ort.env.wasm.proxy = false;
    const url = new URL(UPSCALE_MODEL_PATH, base).href;
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`Could not fetch Real-ESRGAN model (HTTP ${res.status})`);
    const chunks: Uint8Array[] = [];
    const reader = res.body.getReader();
    let got = 0;
    let lastReport = -Infinity;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (got - lastReport > UPSCALE_MODEL_BYTES / 30) {
        lastReport = got;
        post({ id: jobId, type: 'progress', phase: 'fetch', done: Math.min(got, UPSCALE_MODEL_BYTES), total: UPSCALE_MODEL_BYTES });
      }
    }
    const bytes = new Uint8Array(got);
    let off = 0;
    for (const c of chunks) { bytes.set(c, off); off += c.length; }
    post({ id: jobId, type: 'progress', phase: 'init', done: 1, total: 1 });
    return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  })();
  sessionP.catch(() => { sessionP = null; });
  return sessionP;
}

self.onmessage = async (ev: MessageEvent<{
  id: number;
  base: string;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  scale: UpscaleFactor;
  tileSize: number;
  strength: number;
}>) => {
  const { id, base, rgba, width, height, scale, tileSize, strength } = ev.data;
  try {
    const t0 = performance.now();
    const s = await getSession(base, id);
    const tiles = computeTiles(width, height, tileSize, 12);
    const out4W = width * 4;
    const out4H = height * 4;
    const out4Rgba = new Uint8ClampedArray(out4W * out4H * 4);
    const inName = s.inputNames[0];
    const outName = s.outputNames[0];

    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i];
      post({ id, type: 'progress', phase: 'tile', done: i, total: tiles.length });
      const nchw = extractTileNchw(rgba, width, height, tile);
      const tensor = new ort.Tensor('float32', nchw, [1, 3, tile.ph, tile.pw]);
      const res = await s.run({ [inName]: tensor });
      const outTensor = res[outName];
      placeTileRgba(out4Rgba, out4W, out4H, outTensor.data as Float32Array, tile, 4);
      outTensor.dispose?.();
      tensor.dispose?.();
    }
    post({ id, type: 'progress', phase: 'tile', done: tiles.length, total: tiles.length });

    let finalData: Uint8ClampedArray;
    let finalW: number;
    let finalH: number;
    if (scale === 2) {
      const down = downsample2xBox(out4Rgba, out4W, out4H);
      finalData = down.data;
      finalW = down.width;
      finalH = down.height;
    } else {
      finalData = out4Rgba;
      finalW = out4W;
      finalH = out4H;
    }

    if (hasTransparency(rgba)) {
      upscaleAlphaBilinear(rgba, width, height, finalData, finalW, finalH);
    }
    if (strength < 0.999) {
      blendWithOriginal(finalData, finalW, finalH, rgba, width, height, strength);
    }

    const ms = Math.round(performance.now() - t0);
    post({ id, type: 'done', result: { data: finalData, width: finalW, height: finalH, tiles: tiles.length, ms } }, [finalData.buffer]);
  } catch (e: any) {
    post({ id, type: 'error', error: e?.message || String(e) });
  }
};

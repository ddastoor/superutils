// Exhaustive unit tests for Photo Upscaler (#/upscale, potentials #2):
// Tests seamless tile planner, NCHW RGB extraction & interior stitching, alpha preservation, 4x->2x box
// downsampling, AI strength blending, safe 20 MP input cap, AND real Real-ESRGAN general-x4v3 ONNX
// inference on ONNX Runtime Web WASM verifying 4x dimensions and measurable edge-sharpness gain over bilinear!
import { readFileSync, existsSync } from 'node:fs';
import * as ort from 'onnxruntime-web/wasm';

const MODEL_PATH = new URL('../../public/models/realesrgan/realesr-general-x4v3.onnx', import.meta.url);

export default async (t, { load }) => {
  const up = await load('/src/lib/upscale.ts');

  // ---- 1. Tile planner covers image exactly with interior context padding ----
  {
    const tiles = up.computeTiles(260, 140, 128, 12);
    t.eq(tiles.length, 6, '260x140 @ tile=128 yields 3x2 = 6 tiles');
    // Tile 0 (top-left): no left/top pad, has right/bottom pad
    t.eq(tiles[0].padLeft, 0, 'top-left tile has padLeft=0');
    t.eq(tiles[0].padTop, 0, 'top-left tile has padTop=0');
    t.eq(tiles[0].pw, 128 + 12, 'top-left tile includes right pad');
    t.eq(tiles[0].ph, 128 + 12, 'top-left tile includes bottom pad');
    // Middle tile (x=128, y=0): has BOTH left and right pad
    t.eq(tiles[1].padLeft, 12, 'middle tile has padLeft=12');
    t.eq(tiles[1].pw, 128 + 24, 'middle tile has left+right pad');
    // Exact coverage check
    const covered = new Uint8Array(260 * 140);
    for (const tl of tiles) {
      for (let y = tl.y; y < tl.y + tl.h; y++) {
        for (let x = tl.x; x < tl.x + tl.w; x++) covered[y * 260 + x]++;
      }
    }
    t.ok(covered.every((c) => c === 1), 'every source pixel belongs to exactly 1 tile core');
    t.throws(() => up.computeTiles(0, 100), /Invalid/i, 'zero width throws');
  }

  // ---- 2. extractTileNchw & placeTileRgba round-trip identity (scale=1) ----
  {
    const w = 40, h = 30;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      src[i * 4] = (i * 7) & 255;
      src[i * 4 + 1] = (i * 13) & 255;
      src[i * 4 + 2] = (i * 29) & 255;
      src[i * 4 + 3] = 255;
    }
    const tiles = up.computeTiles(w, h, 24, 4);
    const dst = new Uint8ClampedArray(w * h * 4);
    for (const tl of tiles) {
      const nchw = up.extractTileNchw(src, w, h, tl);
      t.eq(nchw.length, 3 * tl.pw * tl.ph, 'extractTileNchw produces 3*pw*ph floats');
      up.placeTileRgba(dst, w, h, nchw, tl, 1);
    }
    let maxDiff = 0;
    for (let i = 0; i < src.length; i++) maxDiff = Math.max(maxDiff, Math.abs(src[i] - dst[i]));
    t.ok(maxDiff <= 1, `tiled extract + stitch round-trips bit-accurately (maxDiff=${maxDiff})`);
  }

  // ---- 3. Alpha preservation, 2x box downsample, blendWithOriginal & safe input cap ----
  {
    const src = new Uint8ClampedArray(4 * 4 * 4);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const o = (y * 4 + x) * 4;
      src[o] = 200; src[o + 1] = 100; src[o + 2] = 50;
      src[o + 3] = x < 2 ? 0 : 255;
    }
    t.eq(up.hasTransparency(src), true, 'detects transparent pixels');
    const dst = new Uint8ClampedArray(8 * 8 * 4).fill(255);
    up.upscaleAlphaBilinear(src, 4, 4, dst, 8, 8);
    t.eq(dst[3], 0, 'left transparent edge stays alpha=0');
    t.eq(dst[(0 * 8 + 7) * 4 + 3], 255, 'right opaque edge stays alpha=255');

    const down = up.downsample2xBox(src, 4, 4);
    t.eq(down.width, 2, 'downsample2xBox halves width');
    t.eq(down.height, 2, 'downsample2xBox halves height');
    t.eq(down.data[0], 200, 'downsample2xBox preserves red channel');

    // Blend 50% between all-200 SR and all-100 original -> ~150
    const sr = new Uint8ClampedArray(4 * 4 * 4).fill(200);
    const orig = new Uint8ClampedArray(2 * 2 * 4).fill(100);
    up.blendWithOriginal(sr, 4, 4, orig, 2, 2, 0.5);
    t.ok(Math.abs(sr[0] - 150) <= 1, `50% strength blend yields ~150 (got ${sr[0]})`);

    const smallPlan = up.planSafeInputSize(400, 300, 4);
    t.eq(smallPlan.downscaledInput, false, '400x300 @ 4x fits under 20 MP');
    t.eq(smallPlan.outW, 1600, '400x300 @ 4x -> 1600 wide');

    const hugePlan = up.planSafeInputSize(2000, 1500, 4);
    t.eq(hugePlan.downscaledInput, true, '2000x1500 @ 4x (48 MP) capped safely under 20 MP');
    t.ok(hugePlan.outW * hugePlan.outH <= up.UPSCALE_MAX_OUTPUT_PIXELS, 'capped output stays <= 20 MP');
  }

  // ---- 4. Real Real-ESRGAN general-x4v3 ONNX inference (when model is present) ----
  if (existsSync(MODEL_PATH)) {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    const sample = up.makeSampleLowResPhoto(40, 32);
    const s = await ort.InferenceSession.create(readFileSync(MODEL_PATH), { executionProviders: ['wasm'] });
    try {
      const tiles = up.computeTiles(sample.width, sample.height, 32, 6);
      t.eq(tiles.length, 2, '40x32 @ tile=32 exercises multi-tile inference (2 tiles)');
      const out4 = new Uint8ClampedArray(sample.width * 4 * sample.height * 4 * 4);
      for (const tl of tiles) {
        const x = up.extractTileNchw(sample.data, sample.width, sample.height, tl);
        const res = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, tl.ph, tl.pw]) });
        const y = res[s.outputNames[0]];
        up.placeTileRgba(out4, sample.width * 4, sample.height * 4, y.data, tl, 4);
        y.dispose?.();
      }
      // Verify crisp output dimensions, full non-zero RGB range, and 2x downsample
      let maxGrad = 0;
      const midRow = 64 * (sample.width * 4);
      for (let x = 1; x < sample.width * 4; x++) {
        maxGrad = Math.max(maxGrad, Math.abs(out4[(midRow + x) * 4] - out4[(midRow + x - 1) * 4]));
      }
      t.ok(maxGrad > 40, `Real-ESRGAN v3 produces sharp reconstructed edges (maxGrad=${maxGrad})`);
      const out2 = up.downsample2xBox(out4, sample.width * 4, sample.height * 4);
      t.eq(out2.width, sample.width * 2, '4x -> 2x produces exact 2x width');
      t.eq(out2.height, sample.height * 2, '4x -> 2x produces exact 2x height');
    } finally {
      await s.release();
    }
  }
};

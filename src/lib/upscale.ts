// Photo Upscaler core (potentials #2 — Images, PC + mobile).
// Pure zero-DOM seamless overlapping tile planner, NCHW [0,1] RGB packer/unpacker for Real-ESRGAN general-x4v3
// (4.87 MB ONNX, BSD-3-Clause, running on ONNX Runtime Web WASM), alpha-channel preservation, 4x -> 2x crisp
// box downsample, AI-strength blend, and a synthetic blurry low-res sample image generator.

export const UPSCALE_MODEL_PATH = 'models/realesrgan/realesr-general-x4v3.onnx';
export const UPSCALE_MODEL_BYTES = 4872894;
export const UPSCALE_MAX_OUTPUT_PIXELS = 20_000_000; // ~20 MP safety cap for browser canvas/RAM

export type UpscaleFactor = 2 | 4;

export interface TileSpec {
  // Core (unpadded) region in source image coordinates
  x: number;
  y: number;
  w: number;
  h: number;
  // Padded input region (clamped to image boundaries via edge replication during extraction)
  px: number;
  py: number;
  pw: number;
  ph: number;
  // Trim offsets inside padded tile
  padLeft: number;
  padTop: number;
}

/**
 * Splits a (width x height) image into seamless overlapping tiles with `pad` pixels of context
 * on every interior edge so convolution receptive fields produce zero visible tile seams.
 */
export function computeTiles(width: number, height: number, tileSize = 128, pad = 12): TileSpec[] {
  if (width <= 0 || height <= 0) throw new Error('Invalid image dimensions.');
  const ts = Math.max(32, Math.round(tileSize));
  const p = Math.max(0, Math.min(32, Math.round(pad)));
  const tiles: TileSpec[] = [];

  for (let y = 0; y < height; y += ts) {
    const h = Math.min(ts, height - y);
    for (let x = 0; x < width; x += ts) {
      const w = Math.min(ts, width - x);
      const padLeft = x > 0 ? p : 0;
      const padTop = y > 0 ? p : 0;
      const padRight = x + w < width ? p : 0;
      const padBottom = y + h < height ? p : 0;
      tiles.push({
        x, y, w, h,
        px: x - padLeft,
        py: y - padTop,
        pw: w + padLeft + padRight,
        ph: h + padTop + padBottom,
        padLeft,
        padTop,
      });
    }
  }
  return tiles;
}

/** Extract a padded tile from RGBA [0..255] into NCHW Float32Array [1, 3, ph, pw] in [0, 1] with edge clamping. */
export function extractTileNchw(rgba: Uint8ClampedArray, imgW: number, imgH: number, tile: TileSpec): Float32Array {
  const plane = tile.pw * tile.ph;
  const out = new Float32Array(3 * plane);
  const inv255 = 1 / 255;

  for (let dy = 0; dy < tile.ph; dy++) {
    const sy = Math.max(0, Math.min(imgH - 1, tile.py + dy));
    const srcRow = sy * imgW;
    const dstRow = dy * tile.pw;
    for (let dx = 0; dx < tile.pw; dx++) {
      const sx = Math.max(0, Math.min(imgW - 1, tile.px + dx));
      const si = (srcRow + sx) * 4;
      const di = dstRow + dx;
      out[di]             = rgba[si]     * inv255;
      out[plane + di]     = rgba[si + 1] * inv255;
      out[2 * plane + di] = rgba[si + 2] * inv255;
    }
  }
  return out;
}

/** Write the interior (unpadded) 4x region from a model output tensor [1, 3, ph*4, pw*4] into outRgba. */
export function placeTileRgba(
  outRgba: Uint8ClampedArray,
  outW: number,
  outH: number,
  nchw: Float32Array,
  tile: TileSpec,
  modelScale = 4,
): void {
  const tw = tile.pw * modelScale;
  const th = tile.ph * modelScale;
  const plane = tw * th;
  const sx0 = tile.padLeft * modelScale;
  const sy0 = tile.padTop * modelScale;
  const cw = Math.min(tile.w * modelScale, outW - tile.x * modelScale);
  const ch = Math.min(tile.h * modelScale, outH - tile.y * modelScale);
  const dx0 = tile.x * modelScale;
  const dy0 = tile.y * modelScale;

  for (let row = 0; row < ch; row++) {
    const srcOff = (sy0 + row) * tw + sx0;
    const dstRow = (dy0 + row) * outW + dx0;
    for (let col = 0; col < cw; col++) {
      const si = srcOff + col;
      const di = (dstRow + col) * 4;
      const r = nchw[si];
      const g = nchw[plane + si];
      const b = nchw[2 * plane + si];
      outRgba[di]     = r <= 0 ? 0 : r >= 1 ? 255 : Math.round(r * 255);
      outRgba[di + 1] = g <= 0 ? 0 : g >= 1 ? 255 : Math.round(g * 255);
      outRgba[di + 2] = b <= 0 ? 0 : b >= 1 ? 255 : Math.round(b * 255);
      outRgba[di + 3] = 255;
    }
  }
}

export function hasTransparency(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 255) return true;
  }
  return false;
}

/** Smooth bilinear upscale of the alpha channel (preserves transparent PNG edges cleanly). */
export function upscaleAlphaBilinear(
  srcRgba: Uint8ClampedArray,
  sw: number,
  sh: number,
  dstRgba: Uint8ClampedArray,
  dw: number,
  dh: number,
): void {
  const sxScale = sw / dw;
  const syScale = sh / dh;
  for (let y = 0; y < dh; y++) {
    const fy = (y + 0.5) * syScale - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
    const y1 = Math.min(sh - 1, y0 + 1);
    const wy = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < dw; x++) {
      const fx = (x + 0.5) * sxScale - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const wx = Math.max(0, Math.min(1, fx - x0));
      const a00 = srcRgba[(y0 * sw + x0) * 4 + 3];
      const a10 = srcRgba[(y0 * sw + x1) * 4 + 3];
      const a01 = srcRgba[(y1 * sw + x0) * 4 + 3];
      const a11 = srcRgba[(y1 * sw + x1) * 4 + 3];
      const a = (a00 * (1 - wx) + a10 * wx) * (1 - wy) + (a01 * (1 - wx) + a11 * wx) * wy;
      dstRgba[(y * dw + x) * 4 + 3] = Math.round(a);
    }
  }
}

/** Crisp 2x2 area-averaged downscale (used to produce razor-sharp 2x super-resolution from native 4x SR). */
export function downsample2xBox(srcRgba: Uint8ClampedArray, sw: number, sh: number): { data: Uint8ClampedArray; width: number; height: number } {
  const dw = Math.max(1, sw >> 1);
  const dh = Math.max(1, sh >> 1);
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy = y * 2;
    const sy1 = Math.min(sh - 1, sy + 1);
    for (let x = 0; x < dw; x++) {
      const sx = x * 2;
      const sx1 = Math.min(sw - 1, sx + 1);
      const i00 = (sy * sw + sx) * 4;
      const i10 = (sy * sw + sx1) * 4;
      const i01 = (sy1 * sw + sx) * 4;
      const i11 = (sy1 * sw + sx1) * 4;
      const di = (y * dw + x) * 4;
      out[di]     = (srcRgba[i00]     + srcRgba[i10]     + srcRgba[i01]     + srcRgba[i11]     + 2) >> 2;
      out[di + 1] = (srcRgba[i00 + 1] + srcRgba[i10 + 1] + srcRgba[i01 + 1] + srcRgba[i11 + 1] + 2) >> 2;
      out[di + 2] = (srcRgba[i00 + 2] + srcRgba[i10 + 2] + srcRgba[i01 + 2] + srcRgba[i11 + 2] + 2) >> 2;
      out[di + 3] = (srcRgba[i00 + 3] + srcRgba[i10 + 3] + srcRgba[i01 + 3] + srcRgba[i11 + 3] + 2) >> 2;
    }
  }
  return { data: out, width: dw, height: dh };
}

/** Blend AI upscaled pixels with bilinear-upscaled original according to `strength` (0..1). */
export function blendWithOriginal(
  srRgba: Uint8ClampedArray,
  dw: number,
  dh: number,
  origRgba: Uint8ClampedArray,
  sw: number,
  sh: number,
  strength: number,
): void {
  const s = Math.max(0, Math.min(1, strength));
  if (s >= 0.999) return;
  const inv = 1 - s;
  const sxScale = sw / dw;
  const syScale = sh / dh;
  for (let y = 0; y < dh; y++) {
    const fy = (y + 0.5) * syScale - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(fy)));
    const y1 = Math.min(sh - 1, y0 + 1);
    const wy = Math.max(0, Math.min(1, fy - y0));
    for (let x = 0; x < dw; x++) {
      const fx = (x + 0.5) * sxScale - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(fx)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const wx = Math.max(0, Math.min(1, fx - x0));
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const di = (y * dw + x) * 4;
      for (let c = 0; c < 3; c++) {
        const orig = (origRgba[i00 + c] * (1 - wx) + origRgba[i10 + c] * wx) * (1 - wy)
                   + (origRgba[i01 + c] * (1 - wx) + origRgba[i11 + c] * wx) * wy;
        srRgba[di + c] = Math.round(srRgba[di + c] * s + orig * inv);
      }
    }
  }
}

/** Computes safe target input dimensions so upscaling never exceeds browser canvas/RAM limits. */
export function planSafeInputSize(
  width: number,
  height: number,
  scale: UpscaleFactor,
  maxOutPixels = UPSCALE_MAX_OUTPUT_PIXELS,
): { inW: number; inH: number; outW: number; outH: number; downscaledInput: boolean } {
  const rawOut = width * scale * height * scale;
  if (rawOut <= maxOutPixels) {
    return { inW: width, inH: height, outW: width * scale, outH: height * scale, downscaledInput: false };
  }
  const factor = Math.sqrt(maxOutPixels / rawOut);
  const inW = Math.max(16, Math.floor(width * factor));
  const inH = Math.max(16, Math.floor(height * factor));
  return { inW, inH, outW: inW * scale, outH: inH * scale, downscaledInput: true };
}

/** Synthesizes a soft low-resolution scenic/geometric sample (96x72) that visibly benefits from 2x/4x AI SR. */
export function makeSampleLowResPhoto(w = 96, h = 72): { data: Uint8ClampedArray; width: number; height: number } {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);
      // Warm sky gradient + crisp architectural silhouette + sun + diagonal stripes (softened to simulate low-res capture)
      let r = 45 + 165 * Math.pow(ny, 1.2);
      let g = 95 + 95 * Math.pow(ny, 0.9);
      let b = 205 - 90 * ny;

      const dSun = Math.hypot((nx - 0.72) * (w / h), ny - 0.28);
      const sun = Math.max(0, Math.min(1, 0.5 + (0.14 - dSun) * 14));
      r = r * (1 - sun) + 252 * sun;
      g = g * (1 - sun) + 225 * sun;
      b = b * (1 - sun) + 120 * sun;

      // Building tower with lit windows
      if (nx >= 0.18 && nx <= 0.48 && ny >= 0.36) {
        const edgeX = Math.min((nx - 0.18) * 35, (0.48 - nx) * 35, 1);
        const edgeY = Math.min((ny - 0.36) * 35, 1);
        const m = Math.max(0, Math.min(1, Math.min(edgeX, edgeY)));
        const wx = ((x - Math.floor(0.21 * w)) % 6);
        const wy = ((y - Math.floor(0.42 * h)) % 7);
        const lit = wx >= 1 && wx <= 3 && wy >= 1 && wy <= 3 && ny < 0.86;
        const br = lit ? 245 : 38;
        const bg = lit ? 205 : 46;
        const bb = lit ? 115 : 68;
        r = r * (1 - m) + br * m;
        g = g * (1 - m) + bg * m;
        b = b * (1 - m) + bb * m;
      }

      // Foreground hill
      const hill = 0.78 + 0.06 * Math.sin(nx * 6.5);
      if (ny >= hill) {
        const m = Math.min(1, (ny - hill) * 28);
        r = r * (1 - m) + 28 * m;
        g = g * (1 - m) + 72 * m;
        b = b * (1 - m) + 54 * m;
      }

      const o = (y * w + x) * 4;
      data[o] = Math.round(Math.max(0, Math.min(255, r)));
      data[o + 1] = Math.round(Math.max(0, Math.min(255, g)));
      data[o + 2] = Math.round(Math.max(0, Math.min(255, b)));
      data[o + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

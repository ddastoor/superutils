// Exhaustive unit tests for AVIF / JPEG XL Converter (potentials #7):
// Tests real single-thread `@jsquash/avif` (libavif) and `@jsquash/jxl` (libjxl) WebAssembly codecs directly in Node:
//  - Lossy & lossless AVIF encode → decode round-trips (including transparency / alpha preservation & exact lossless pixels)
//  - Lossy & lossless JPEG XL encode → decode round-trips (including alpha channel & high-PSNR verification)
//  - Magic-byte format sniffer (AVIF ftyp, JXL bare codestream & ISO-BMFF container, HEIC, JPEG, PNG, WebP, fallback)
//  - Option builders, clamping, resize fitDimensions, formatSavings, ZIP packager dedup, and corrupt-input rejection
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import avifEncMod from '../../node_modules/@jsquash/avif/codec/enc/avif_enc.js';
import avifDecMod from '../../node_modules/@jsquash/avif/codec/dec/avif_dec.js';
import jxlEncMod from '../../node_modules/@jsquash/jxl/codec/enc/jxl_enc.js';
import jxlDecMod from '../../node_modules/@jsquash/jxl/codec/dec/jxl_dec.js';

if (typeof globalThis.ImageData === 'undefined') {
  globalThis.ImageData = class ImageData {
    constructor(data, width, height) {
      this.data = data;
      this.width = width;
      this.height = height;
    }
  };
}

function makeTestRgba(w, h) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = Math.round((x / Math.max(1, w - 1)) * 240);
      rgba[i + 1] = Math.round((y / Math.max(1, h - 1)) * 220);
      rgba[i + 2] = ((x + y) & 8) ? 200 : 40;
      rgba[i + 3] = x < 8 && y < 8 ? 128 : 255; // semi-transparent corner to verify alpha channel!
    }
  }
  return rgba;
}

function meanAbsDiff(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

export default async (t, { load }) => {
  const aj = await load('/src/lib/avifjxl.ts');

  const initWasm = (factory, rel) =>
    factory({ noInitialRun: true, wasmBinary: readFileSync(new URL(rel, import.meta.url)) });

  const [aEnc, aDec, jEnc, jDec] = await Promise.all([
    initWasm(avifEncMod, '../../node_modules/@jsquash/avif/codec/enc/avif_enc.wasm'),
    initWasm(avifDecMod, '../../node_modules/@jsquash/avif/codec/dec/avif_dec.wasm'),
    initWasm(jxlEncMod, '../../node_modules/@jsquash/jxl/codec/enc/jxl_enc.wasm'),
    initWasm(jxlDecMod, '../../node_modules/@jsquash/jxl/codec/dec/jxl_dec.wasm'),
  ]);

  const w = 64, h = 48;
  const rgba = makeTestRgba(w, h);

  // ---- 1. AVIF lossy & lossless encode + decode + alpha + magic bytes ----
  const avifLossyParams = aj.buildAvifEncodeParams({ quality: 65, speed: 6, lossless: false });
  const avifLossy = aEnc.encode(new Uint8Array(rgba.buffer), w, h, avifLossyParams);
  t.ok(avifLossy && avifLossy.byteLength > 50, `AVIF lossy encoded (${avifLossy?.byteLength} B)`);
  t.eq(aj.sniffImageFormat(new Uint8Array(avifLossy)), 'avif', 'sniffs encoded AVIF magic bytes');
  const avifDecLossy = aDec.decode(avifLossy.buffer, 8);
  t.eq([avifDecLossy.width, avifDecLossy.height], [w, h], 'AVIF lossy decoded exact dimensions');
  t.ok(meanAbsDiff(rgba, avifDecLossy.data) < 12, `AVIF lossy keeps visual accuracy (MAD=${meanAbsDiff(rgba, avifDecLossy.data).toFixed(2)})`);
  t.ok(avifDecLossy.data[3] < 200, `AVIF preserves semi-transparent alpha channel (got ${avifDecLossy.data[3]})`);

  const avifLLParams = aj.buildAvifEncodeParams({ quality: 30, speed: 6, lossless: true });
  t.eq(avifLLParams.quality, 100, 'AVIF lossless forces quality=100');
  t.eq(avifLLParams.subsample, 3, 'AVIF lossless forces YUV444 subsample=3');
  const avifLL = aEnc.encode(new Uint8Array(rgba.buffer), w, h, avifLLParams);
  const avifDecLL = aDec.decode(avifLL.buffer, 8);
  t.eq(meanAbsDiff(rgba, avifDecLL.data), 0, 'AVIF lossless round-trips exact pixels (MAD=0)');

  // ---- 2. JPEG XL lossy & lossless encode + decode + alpha + magic bytes ----
  const jxlLossyParams = aj.buildJxlEncodeParams({ quality: 80, effort: 5, lossless: false });
  const jxlLossy = jEnc.encode(rgba, w, h, jxlLossyParams);
  t.ok(jxlLossy && jxlLossy.byteLength > 40, `JXL lossy encoded (${jxlLossy?.byteLength} B)`);
  t.eq(aj.sniffImageFormat(new Uint8Array(jxlLossy)), 'jxl', 'sniffs encoded JXL magic bytes');
  const jxlDecLossy = jDec.decode(jxlLossy.buffer);
  t.eq([jxlDecLossy.width, jxlDecLossy.height], [w, h], 'JXL lossy decoded exact dimensions');
  t.ok(meanAbsDiff(rgba, jxlDecLossy.data) < 10, `JXL lossy keeps high visual accuracy (MAD=${meanAbsDiff(rgba, jxlDecLossy.data).toFixed(2)})`);
  t.ok(jxlDecLossy.data[3] < 200, `JXL preserves semi-transparent alpha channel (got ${jxlDecLossy.data[3]})`);

  const jxlLLParams = aj.buildJxlEncodeParams({ quality: 40, effort: 5, lossless: true });
  t.eq(jxlLLParams.quality, 100, 'JXL lossless forces quality=100');
  const jxlLL = jEnc.encode(rgba, w, h, jxlLLParams);
  const jxlDecLL = jDec.decode(jxlLL.buffer);
  t.eq([jxlDecLL.width, jxlDecLL.height], [w, h], 'JXL lossless decoded exact dimensions');
  t.ok(meanAbsDiff(rgba, jxlDecLL.data) < 0.05, `JXL lossless round-trips near-zero diff (MAD=${meanAbsDiff(rgba, jxlDecLL.data).toFixed(4)})`);

  // ---- 3. Format sniffer edge cases ----
  t.eq(aj.sniffImageFormat(new Uint8Array([0xff, 0x0a, 0x00, 0x00])), 'jxl', 'sniffs bare JXL codestream');
  t.eq(aj.sniffImageFormat(new Uint8Array([0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a])), 'jxl', 'sniffs ISO-BMFF JXL container');
  t.eq(aj.sniffImageFormat(new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])), 'heic', 'sniffs HEIC ftyp');
  t.eq(aj.sniffImageFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'jpeg', 'sniffs JPEG');
  t.eq(aj.sniffImageFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png', 'sniffs PNG');
  t.eq(aj.sniffImageFormat(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), 'webp', 'sniffs WebP');
  t.eq(aj.sniffImageFormat(new Uint8Array([1, 2, 3]), 'photo.jxl'), 'jxl', 'falls back to extension for jxl');
  t.eq(aj.sniffImageFormat(new Uint8Array([1, 2, 3]), 'unknown.bin'), 'other', 'returns other for unknown bytes/ext');

  // ---- 4. Corrupt buffer handling in decoders ----
  const garbage = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  t.ok(!aDec.decode(garbage.buffer, 8), 'avif_dec returns null on corrupt bytes');
  t.ok(!jDec.decode(garbage.buffer), 'jxl_dec returns null on corrupt bytes');

  // ---- 5. Clamping, resize math, savings formatting, ZIP packager ----
  const clampedA = aj.buildAvifEncodeParams({ quality: 999, speed: -5 });
  t.eq([clampedA.quality, clampedA.speed], [100, 0], 'AVIF params clamp quality & speed');
  const clampedJ = aj.buildJxlEncodeParams({ quality: -10, effort: 99 });
  t.eq([clampedJ.quality, clampedJ.effort], [1, 9], 'JXL params clamp quality & effort');

  t.eq(aj.fitDimensions(4000, 2000, 1920), { width: 1920, height: 960, resized: true }, 'fitDimensions scales landscape proportionally');
  t.eq(aj.fitDimensions(800, 1600, 1280), { width: 640, height: 1280, resized: true }, 'fitDimensions scales portrait proportionally');
  t.eq(aj.fitDimensions(800, 600, 1920), { width: 800, height: 600, resized: false }, 'fitDimensions never upscales');
  t.eq(aj.fitDimensions(800, 600, 0), { width: 800, height: 600, resized: false }, 'fitDimensions 0 keeps original');

  t.ok(aj.formatSavings(1000, 400).smaller && aj.formatSavings(1000, 400).label.includes('60% smaller'), 'formatSavings smaller');
  t.ok(!aj.formatSavings(1000, 1250).smaller && aj.formatSavings(1000, 1250).label.includes('+25% larger'), 'formatSavings larger');
  t.eq(aj.formatSavings(500, 500).label, 'same size', 'formatSavings equal');

  const zip = aj.packConvertedZip([
    { name: 'img.avif', bytes: new Uint8Array([1, 2]) },
    { name: 'img.avif', bytes: new Uint8Array([3, 4, 5]) },
  ]);
  const entries = unzipSync(zip);
  t.ok('img.avif' in entries && 'img-2.avif' in entries, 'packConvertedZip deduplicates identical names');
  t.eq(entries['img-2.avif'].length, 3, 'packConvertedZip preserves payload');
};

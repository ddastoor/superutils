// AVIF / JPEG XL Converter core helpers (potentials #7 — Images, PC + mobile).
// Pure format sniffing, libavif / libjxl option normalization, size-savings formatting, and deterministic ZIP export.
import { zipSync, type Zippable } from 'fflate';

export type SourceImageFormat = 'avif' | 'jxl' | 'heic' | 'jpeg' | 'png' | 'webp' | 'other';
export type OutputImageFormat = 'avif' | 'jxl' | 'jpeg' | 'png' | 'webp';

export interface FormatMeta {
  id: OutputImageFormat;
  label: string;
  ext: string;
  mime: string;
  defaultQuality: number;
  supportsLossless: boolean;
}

export const OUTPUT_FORMATS: Record<OutputImageFormat, FormatMeta> = {
  avif: { id: 'avif', label: 'AVIF', ext: 'avif', mime: 'image/avif', defaultQuality: 60, supportsLossless: true },
  jxl:  { id: 'jxl',  label: 'JPEG XL', ext: 'jxl', mime: 'image/jxl', defaultQuality: 75, supportsLossless: true },
  jpeg: { id: 'jpeg', label: 'JPG', ext: 'jpg', mime: 'image/jpeg', defaultQuality: 88, supportsLossless: false },
  png:  { id: 'png',  label: 'PNG', ext: 'png', mime: 'image/png', defaultQuality: 100, supportsLossless: true },
  webp: { id: 'webp', label: 'WebP', ext: 'webp', mime: 'image/webp', defaultQuality: 82, supportsLossless: true },
};

export interface AvifEncodeOpts {
  quality: number;   // 1..100
  speed: number;     // 0..10 (higher = faster)
  lossless: boolean;
}

export interface JxlEncodeOpts {
  quality: number;   // 1..100
  effort: number;    // 1..9 (higher = slower/smaller)
  lossless: boolean;
}

const EPOCH_ZIP_DATE = new Date(Date.UTC(1980, 0, 1, 0, 0, 0));

const ascii = (b: Uint8Array, o: number, l: number): string => {
  if (o < 0 || o + l > b.length) return '';
  let s = '';
  for (let i = 0; i < l; i++) s += String.fromCharCode(b[o + i]);
  return s;
};

/** Detect image format from magic bytes (ISO-BMFF ftyp brands for AVIF/JXL/HEIC, JXL bare codestream, JPEG/PNG/WebP). */
export function sniffImageFormat(bytes: Uint8Array, filename = ''): SourceImageFormat {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0x0a) return 'jxl'; // bare JXL codestream
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x00 && bytes[3] === 0x0c &&
    ascii(bytes, 4, 4) === 'JXL ' &&
    bytes[8] === 0x0d && bytes[9] === 0x0a && bytes[10] === 0x87 && bytes[11] === 0x0a
  ) return 'jxl'; // ISO-BMFF JXL container

  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const boxLen = Math.min(bytes.length, ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0 || 32);
    const brands: string[] = [ascii(bytes, 8, 4)];
    for (let o = 16; o + 4 <= boxLen; o += 4) brands.push(ascii(bytes, o, 4));
    if (brands.some((b) => b === 'avif' || b === 'avis')) return 'avif';
    if (brands.some((b) => b === 'heic' || b === 'heix' || b === 'hevc' || b === 'hevx' || b === 'mif1' || b === 'msf1')) return 'heic';
  }

  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return 'png';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';

  const ext = filename.toLowerCase().split('.').pop() || '';
  if (ext === 'avif') return 'avif';
  if (ext === 'jxl') return 'jxl';
  if (ext === 'heic' || ext === 'heif') return 'heic';
  if (ext === 'jpg' || ext === 'jpeg') return 'jpeg';
  if (ext === 'png') return 'png';
  if (ext === 'webp') return 'webp';
  return 'other';
}

const clampInt = (v: number, lo: number, hi: number, fallback: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fallback;

/** Build normalized `@jsquash/avif` single-thread encoder options matching libavif constraints. */
export function buildAvifEncodeParams(opts: Partial<AvifEncodeOpts> = {}) {
  const lossless = Boolean(opts.lossless);
  const quality = lossless ? 100 : clampInt(opts.quality ?? 60, 1, 100, 60);
  const speed = clampInt(opts.speed ?? 6, 0, 10, 6);
  return {
    quality,
    qualityAlpha: -1,
    denoiseLevel: 0,
    tileColsLog2: 0,
    tileRowsLog2: 0,
    speed,
    subsample: lossless ? 3 : 1, // YUV444 required for lossless; YUV420 default for lossy
    chromaDeltaQ: false,
    sharpness: 0,
    tune: 0,
    enableSharpYUV: false,
    bitDepth: 8,
    lossless,
  };
}

/** Build normalized `@jsquash/jxl` single-thread encoder options matching libjxl constraints. */
export function buildJxlEncodeParams(opts: Partial<JxlEncodeOpts> = {}) {
  const lossless = Boolean(opts.lossless);
  const quality = lossless ? 100 : clampInt(opts.quality ?? 75, 1, 100, 75);
  const effort = clampInt(opts.effort ?? 7, 1, 9, 7);
  return {
    effort,
    quality,
    progressive: false,
    epf: -1,
    lossyPalette: false,
    decodingSpeedTier: 0,
    photonNoiseIso: 0,
    lossyModular: false,
    lossless,
  };
}

/** Compute proportional target dimensions capped by `maxDim` (0 = unchanged). */
export function fitDimensions(w: number, h: number, maxDim: number): { width: number; height: number; resized: boolean } {
  if (!maxDim || maxDim <= 0 || Math.max(w, h) <= maxDim) return { width: w, height: h, resized: false };
  const s = maxDim / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * s)),
    height: Math.max(1, Math.round(h * s)),
    resized: true,
  };
}

/** Format human-readable file size delta between original and converted bytes. */
export function formatSavings(inBytes: number, outBytes: number): { pct: number; smaller: boolean; label: string } {
  if (!inBytes || inBytes <= 0) return { pct: 0, smaller: false, label: '0%' };
  const pct = ((outBytes - inBytes) / inBytes) * 100;
  const abs = Math.abs(pct);
  const txt = abs >= 10 ? abs.toFixed(0) : abs.toFixed(1);
  if (outBytes < inBytes) return { pct, smaller: true, label: `−${txt}% smaller` };
  if (outBytes > inBytes) return { pct, smaller: false, label: `+${txt}% larger` };
  return { pct: 0, smaller: false, label: 'same size' };
}

/** Pack converted image blobs into a deterministic ZIP archive with duplicate-name deduplication. */
export function packConvertedZip(files: Array<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const entries: Zippable = {};
  const seen = new Map<string, number>();
  for (const f of files) {
    let name = f.name;
    const c = seen.get(name) ?? 0;
    if (c > 0) {
      const dot = name.lastIndexOf('.');
      name = dot > 0 ? `${name.slice(0, dot)}-${c + 1}${name.slice(dot)}` : `${name}-${c + 1}`;
    }
    seen.set(f.name, c + 1);
    entries[name] = [f.bytes, { mtime: EPOCH_ZIP_DATE }];
  }
  return zipSync(entries, { level: 1 });
}

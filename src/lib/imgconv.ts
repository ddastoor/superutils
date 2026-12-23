// Any-Format Image Converter core (potentials #39 — Images, PC + mobile).
// Pure zero-DOM format definitions, magic-byte sniffer, output naming, ZIP builder, and pure binary
// exotic-format sample generators (2-page TIFF & 32-bit RGBA TGA) for samples and deterministic CI tests.
import { zipSync } from 'fflate';

export type TargetFormatId =
  | 'PNG' | 'JPEG' | 'WEBP' | 'AVIF' | 'JXL' | 'GIF'
  | 'PDF' | 'TIFF' | 'PSD' | 'ICO'
  | 'BMP' | 'TGA' | 'DDS' | 'QOI' | 'PPM' | 'HDR';

export type MultiPageMode = 'auto' | 'all' | 'first';

export interface TargetFormatSpec {
  id: TargetFormatId;
  label: string;
  ext: string;
  mime: string;
  group: 'web' | 'doc' | 'legacy';
  supportsAlpha: boolean;
  supportsMultiPage: boolean;
  supportsQuality: boolean;
  maxSide?: number;
}

export const TARGET_FORMATS: TargetFormatSpec[] = [
  { id: 'PNG',  label: 'PNG (lossless)',         ext: 'png',  mime: 'image/png',                  group: 'web',    supportsAlpha: true,  supportsMultiPage: false, supportsQuality: false },
  { id: 'JPEG', label: 'JPEG (.jpg)',            ext: 'jpg',  mime: 'image/jpeg',                 group: 'web',    supportsAlpha: false, supportsMultiPage: false, supportsQuality: true },
  { id: 'WEBP', label: 'WebP (.webp)',           ext: 'webp', mime: 'image/webp',                 group: 'web',    supportsAlpha: true,  supportsMultiPage: true,  supportsQuality: true },
  { id: 'AVIF', label: 'AVIF (.avif)',           ext: 'avif', mime: 'image/avif',                 group: 'web',    supportsAlpha: true,  supportsMultiPage: true,  supportsQuality: true },
  { id: 'JXL',  label: 'JPEG XL (.jxl)',         ext: 'jxl',  mime: 'image/jxl',                  group: 'web',    supportsAlpha: true,  supportsMultiPage: false, supportsQuality: true },
  { id: 'GIF',  label: 'GIF (.gif)',             ext: 'gif',  mime: 'image/gif',                  group: 'web',    supportsAlpha: true,  supportsMultiPage: true,  supportsQuality: false },
  { id: 'PDF',  label: 'PDF (multi-page .pdf)',  ext: 'pdf',  mime: 'application/pdf',            group: 'doc',    supportsAlpha: false, supportsMultiPage: true,  supportsQuality: true },
  { id: 'TIFF', label: 'TIFF (multi-page .tif)', ext: 'tiff', mime: 'image/tiff',                 group: 'doc',    supportsAlpha: true,  supportsMultiPage: true,  supportsQuality: true },
  { id: 'PSD',  label: 'Photoshop (.psd)',       ext: 'psd',  mime: 'image/vnd.adobe.photoshop',  group: 'doc',    supportsAlpha: true,  supportsMultiPage: true,  supportsQuality: false },
  { id: 'ICO',  label: 'Windows Icon (.ico)',    ext: 'ico',  mime: 'image/x-icon',               group: 'doc',    supportsAlpha: true,  supportsMultiPage: true,  supportsQuality: false, maxSide: 256 },
  { id: 'BMP',  label: 'Bitmap (.bmp)',          ext: 'bmp',  mime: 'image/bmp',                  group: 'legacy', supportsAlpha: false, supportsMultiPage: false, supportsQuality: false },
  { id: 'TGA',  label: 'Truevision TGA (.tga)',  ext: 'tga',  mime: 'image/x-tga',                group: 'legacy', supportsAlpha: true,  supportsMultiPage: false, supportsQuality: false },
  { id: 'DDS',  label: 'DirectDraw DDS (.dds)',  ext: 'dds',  mime: 'image/vnd-ms.dds',           group: 'legacy', supportsAlpha: true,  supportsMultiPage: false, supportsQuality: false },
  { id: 'QOI',  label: 'Quite OK Image (.qoi)',  ext: 'qoi',  mime: 'image/qoi',                  group: 'legacy', supportsAlpha: true,  supportsMultiPage: false, supportsQuality: false },
  { id: 'PPM',  label: 'Netpbm PPM (.ppm)',      ext: 'ppm',  mime: 'image/x-portable-pixmap',    group: 'legacy', supportsAlpha: false, supportsMultiPage: false, supportsQuality: false },
  { id: 'HDR',  label: 'Radiance HDR (.hdr)',    ext: 'hdr',  mime: 'image/vnd.radiance',         group: 'legacy', supportsAlpha: false, supportsMultiPage: false, supportsQuality: false },
];

export const TARGET_BY_ID: Record<TargetFormatId, TargetFormatSpec> = Object.fromEntries(
  TARGET_FORMATS.map((f) => [f.id, f]),
) as Record<TargetFormatId, TargetFormatSpec>;

export const IMGCONV_ACCEPT =
  'image/*,.psd,.psb,.tif,.tiff,.tga,.bmp,.ico,.cur,.dds,.hdr,.exr,.ppm,.pgm,.pbm,.pnm,.pcx,.xbm,.xpm,.qoi,.eps,.heic,.heif,.avif,.jxl,.png,.jpg,.jpeg,.webp,.gif,.svg';

export interface ImgConvOptions {
  target: TargetFormatId;
  quality: number;           // 10..100
  maxSide: number;           // 0 = keep original
  multiPage: MultiPageMode;  // auto | all | first
  flattenAlpha: boolean;
  bgColor: string;           // "#ffffff"
  stripMetadata: boolean;
}

export const DEFAULT_IMGCONV_OPTIONS: ImgConvOptions = {
  target: 'PNG',
  quality: 90,
  maxSide: 0,
  multiPage: 'auto',
  flattenAlpha: false,
  bgColor: '#ffffff',
  stripMetadata: false,
};

export interface ConvertedOutput {
  name: string;
  mime: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  pages: number;
}

export interface ImgConvPreview {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface ImgConvResult {
  sourceFormat: string;
  sourceWidth: number;
  sourceHeight: number;
  sourcePages: number;
  hasAlpha: boolean;
  preview: ImgConvPreview;
  outputs: ConvertedOutput[];
  ms: number;
}

export function detectAnyImageFormat(filename: string, head?: Uint8Array): string {
  if (head && head.length >= 12) {
    if (head[0] === 0x38 && head[1] === 0x42 && head[2] === 0x50 && head[3] === 0x53) return 'PSD';
    if ((head[0] === 0x49 && head[1] === 0x49 && head[2] === 0x2a && head[3] === 0x00) ||
        (head[0] === 0x4d && head[1] === 0x4d && head[2] === 0x00 && head[3] === 0x2a)) return 'TIFF';
    if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'PNG';
    if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'JPEG';
    if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38) return 'GIF';
    if (head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
        head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) return 'WEBP';
    if (head[0] === 0x42 && head[1] === 0x4d) return 'BMP';
    if (head[0] === 0x00 && head[1] === 0x00 && head[2] === 0x01 && head[3] === 0x00) return 'ICO';
    if (head[0] === 0x44 && head[1] === 0x44 && head[2] === 0x53 && head[3] === 0x20) return 'DDS';
    if (head[0] === 0x71 && head[1] === 0x6f && head[2] === 0x69 && head[3] === 0x66) return 'QOI';
    if (head[0] === 0x23 && head[1] === 0x3f && head[2] === 0x52 && head[3] === 0x41) return 'HDR';
    if (head[0] === 0x50 && (head[1] === 0x33 || head[1] === 0x36)) return 'PPM';
    if (head[0] === 0x50 && (head[1] === 0x32 || head[1] === 0x35)) return 'PGM';
    if (head[0] === 0x25 && head[1] === 0x21 && head[2] === 0x50 && head[3] === 0x53) return 'EPS';
    if (head[0] === 0x0a && head[1] <= 0x05 && head[2] === 0x01) return 'PCX';
  }
  const ext = (filename.split('.').pop() || '').toUpperCase();
  if (ext === 'TIF') return 'TIFF';
  if (ext === 'JPG') return 'JPEG';
  return ext || 'IMAGE';
}

export function buildConvertedName(
  originalName: string,
  target: TargetFormatId,
  pageIndex?: number,
  totalPages = 1,
): string {
  const stem = originalName.replace(/\.[^.]+$/, '') || 'image';
  const ext = TARGET_BY_ID[target].ext;
  if (pageIndex !== undefined && totalPages > 1) {
    const pad = String(pageIndex + 1).padStart(String(totalPages).length, '0');
    return `${stem}-p${pad}.${ext}`;
  }
  return `${stem}.${ext}`;
}

export function buildZipBundle(files: Array<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const map: Record<string, Uint8Array> = {};
  const seen = new Map<string, number>();
  for (const f of files) {
    const n = (seen.get(f.name) || 0) + 1;
    seen.set(f.name, n);
    let unique = f.name;
    if (n > 1) {
      const dot = f.name.lastIndexOf('.');
      unique = dot > 0 ? `${f.name.slice(0, dot)}-${n}${f.name.slice(dot)}` : `${f.name}-${n}`;
    }
    map[unique] = f.bytes;
  }
  return zipSync(map, { level: 1 });
}

export function fmtSavings(origBytes: number, outBytes: number): string {
  if (origBytes <= 0) return '';
  const pct = Math.round(((outBytes - origBytes) / origBytes) * 100);
  if (pct < 0) return `${Math.abs(pct)}% smaller`;
  if (pct > 0) return `+${pct}% larger`;
  return 'same size';
}

// =========================================================================
// PURE BINARY EXOTIC-FORMAT SAMPLES (2-page TIFF & 32-bit RGBA TGA)
// =========================================================================

/** Builds a valid uncompressed 2-page RGB baseline TIFF (page 1 warm gradient, page 2 cool grid). */
export function makeSampleMultiPageTiff(w = 128, h = 96): Uint8Array {
  const makeRgb = (page: number): Uint8Array => {
    const buf = new Uint8Array(w * h * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 3;
        if (page === 0) {
          buf[o] = Math.round(60 + (x / (w - 1)) * 185);
          buf[o + 1] = Math.round(50 + (y / (h - 1)) * 140);
          buf[o + 2] = 90;
        } else {
          const checker = (((x >> 4) + (y >> 4)) & 1) === 0;
          buf[o] = checker ? 35 : 220;
          buf[o + 1] = checker ? 130 : 235;
          buf[o + 2] = checker ? 225 : 250;
        }
      }
    }
    return buf;
  };

  const p1 = makeRgb(0);
  const p2 = makeRgb(1);
  // Layout: Header(8) | IFD1(2 + 11*12 + 4 = 138) | BPS1(6) | PIX1 | IFD2(138) | BPS2(6) | PIX2
  const ifdSize = 2 + 11 * 12 + 4;
  const ifd1Off = 8;
  const bps1Off = ifd1Off + ifdSize;
  const pix1Off = (bps1Off + 6 + 3) & ~3;
  const ifd2Off = (pix1Off + p1.length + 3) & ~3;
  const bps2Off = ifd2Off + ifdSize;
  const pix2Off = (bps2Off + 6 + 3) & ~3;
  const total = pix2Off + p2.length;

  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  out[0] = 0x49; out[1] = 0x49; // "II" little-endian
  dv.setUint16(2, 42, true);
  dv.setUint32(4, ifd1Off, true);

  const writeIfd = (off: number, bpsOff: number, pixOff: number, pixLen: number, nextIfd: number) => {
    const entries: Array<[number, number, number, number]> = [
      [256, 4, 1, w],          // ImageWidth
      [257, 4, 1, h],          // ImageLength
      [258, 3, 3, bpsOff],     // BitsPerSample = [8,8,8]
      [259, 3, 1, 1],          // Compression = None
      [262, 3, 1, 2],          // Photometric = RGB
      [273, 4, 1, pixOff],     // StripOffsets
      [277, 3, 1, 3],          // SamplesPerPixel = 3
      [278, 4, 1, h],          // RowsPerStrip
      [279, 4, 1, pixLen],     // StripByteCounts
      [284, 3, 1, 1],          // PlanarConfiguration = Chunky
      [296, 3, 1, 1],          // ResolutionUnit = None
    ];
    dv.setUint16(off, entries.length, true);
    let pos = off + 2;
    for (const [tag, type, count, val] of entries) {
      dv.setUint16(pos, tag, true);
      dv.setUint16(pos + 2, type, true);
      dv.setUint32(pos + 4, count, true);
      dv.setUint32(pos + 8, val, true);
      pos += 12;
    }
    dv.setUint32(pos, nextIfd, true);
    dv.setUint16(bpsOff, 8, true);
    dv.setUint16(bpsOff + 2, 8, true);
    dv.setUint16(bpsOff + 4, 8, true);
  };

  writeIfd(ifd1Off, bps1Off, pix1Off, p1.length, ifd2Off);
  out.set(p1, pix1Off);
  writeIfd(ifd2Off, bps2Off, pix2Off, p2.length, 0);
  out.set(p2, pix2Off);
  return out;
}

/** Builds a valid uncompressed 32-bit BGRA Truevision TGA 2.0 with alpha transparency & TRUEVISION-XFILE footer. */
export function makeSampleTga(w = 128, h = 128): Uint8Array {
  const footer = new TextEncoder().encode('TRUEVISION-XFILE.\0'); // 18 bytes (+8 zero bytes = 26-byte TGA 2.0 footer)
  const out = new Uint8Array(18 + w * h * 4 + 26);
  const dv = new DataView(out.buffer);
  out[2] = 2; // uncompressed true-color
  dv.setUint16(12, w, true);
  dv.setUint16(14, h, true);
  out[16] = 32; // 32 bpp (BGRA)
  out[17] = 0x28; // top-left origin (0x20) + 8-bit alpha (0x08)

  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const rad = Math.min(w, h) * 0.42;
  let p = 18;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= rad) {
        const t = x / (w - 1);
        const r = Math.round(40 + 200 * t);
        const g = Math.round(180 - 80 * (y / (h - 1)));
        const b = Math.round(235 - 170 * t);
        out[p++] = b;
        out[p++] = g;
        out[p++] = r;
        out[p++] = 255;
      } else {
        out[p++] = 0;
        out[p++] = 0;
        out[p++] = 0;
        out[p++] = 0;
      }
    }
  }
  out.set(footer, p + 8);
  return out;
}

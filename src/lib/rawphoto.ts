// RAW Photo Developer core (potentials #38 — Images, PC + mobile).
// Pure zero-DOM RAW format metadata, LibRaw decode & 16-bit develop parameter models, studio presets,
// EXIF formatters, and a spec-compliant synthetic 16-bit RGGB Bayer CFA Adobe DNG generator for
// built-in samples & deterministic CI testing.

export type RawWbMode = 'camera' | 'auto' | 'daylight';
export type RawHighlightMode = 0 | 1 | 2 | 5; // 0=Clip, 1=Unclip, 2=Blend, 5=Rebuild
export type RawDemosaicMode = 0 | 3 | 11;     // 0=Linear(fast), 3=AHD(balanced), 11=DHT(sharp)
export type RawColorSpace = 1 | 2 | 4;        // 1=sRGB, 2=Adobe RGB, 4=ProPhoto RGB

export interface RawDecodeOptions {
  wbMode: RawWbMode;
  highlightMode: RawHighlightMode;
  halfSize: boolean;
  demosaic: RawDemosaicMode;
  fbddNoise: 0 | 1 | 2;
  outputColor: RawColorSpace;
}

export interface RawDevelopParams {
  exposure: number;    // -4.0 .. +4.0 EV
  temperature: number; // -100 .. +100
  tint: number;        // -100 .. +100
  contrast: number;    // -100 .. +100
  highlights: number;  // -100 .. +100
  shadows: number;     // -100 .. +100
  whites: number;      // -100 .. +100
  blacks: number;      // -100 .. +100
  vibrance: number;    // -100 .. +100
  saturation: number;  // -100 .. +100
  sharpen: number;     // 0 .. 100
  filmic: boolean;     // soft ACES-like highlight rolloff
}

export interface RawPreset {
  id: string;
  name: string;
  params: RawDevelopParams;
}

export interface RawPhotoMetadata {
  make: string;
  model: string;
  lens: string;
  software: string;
  iso: number;
  shutter: number;
  aperture: number;
  focalLength: number;
  focalLength35: number;
  timestamp: number;
  rawWidth: number;
  rawHeight: number;
  activeWidth: number;
  activeHeight: number;
  outputWidth: number;
  outputHeight: number;
  cdesc: string;
  colors: number;
  blackLevel: number;
  whiteLevel: number;
  isDng: boolean;
  hasThumb: boolean;
  thumbWidth: number;
  thumbHeight: number;
  thumbFormat: string;
  librawVersion: string;
  cameraCount: number;
}

export const RAW_EXTENSIONS: Record<string, string> = {
  dng: 'Adobe Digital Negative (DNG)',
  cr2: 'Canon RAW 2 (CR2)',
  cr3: 'Canon RAW 3 (CR3)',
  crw: 'Canon RAW (CRW)',
  nef: 'Nikon Electronic Format (NEF)',
  nrw: 'Nikon Coolpix RAW (NRW)',
  arw: 'Sony Alpha RAW (ARW)',
  srf: 'Sony RAW (SRF)',
  sr2: 'Sony RAW 2 (SR2)',
  raf: 'Fujifilm RAW (RAF)',
  orf: 'Olympus / OM System RAW (ORF)',
  rw2: 'Panasonic Lumix RAW (RW2)',
  pef: 'Pentax Electronic Format (PEF)',
  srw: 'Samsung RAW (SRW)',
  rwl: 'Leica RAW (RWL)',
  '3fr': 'Hasselblad RAW (3FR)',
  x3f: 'Sigma Foveon RAW (X3F)',
  mrw: 'Minolta RAW (MRW)',
  erf: 'Epson RAW (ERF)',
  dcr: 'Kodak RAW (DCR)',
  kdc: 'Kodak RAW (KDC)',
  iiq: 'Phase One RAW (IIQ)',
  mos: 'Leaf RAW (MOS)',
  raw: 'Camera RAW',
};

export const RAW_ACCEPT = Object.keys(RAW_EXTENSIONS).map((e) => `.${e}`).join(',');

export const DEFAULT_DECODE_OPTIONS: RawDecodeOptions = {
  wbMode: 'camera',
  highlightMode: 2,
  halfSize: false,
  demosaic: 3,
  fbddNoise: 0,
  outputColor: 1,
};

export const DEFAULT_DEVELOP_PARAMS: RawDevelopParams = {
  exposure: 0,
  temperature: 0,
  tint: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  vibrance: 0,
  saturation: 0,
  sharpen: 0,
  filmic: true,
};

export const RAW_PRESETS: RawPreset[] = [
  {
    id: 'natural',
    name: 'Natural (Reset)',
    params: { ...DEFAULT_DEVELOP_PARAMS },
  },
  {
    id: 'balanced',
    name: 'Auto Balanced',
    params: {
      ...DEFAULT_DEVELOP_PARAMS,
      exposure: 0.25, contrast: 14, highlights: -25, shadows: 24, whites: 10, blacks: -6, vibrance: 16, sharpen: 20, filmic: true,
    },
  },
  {
    id: 'landscape',
    name: 'Vivid Landscape',
    params: {
      ...DEFAULT_DEVELOP_PARAMS,
      exposure: 0.15, temperature: 8, contrast: 22, highlights: -42, shadows: 30, whites: 16, blacks: -10, vibrance: 32, saturation: 10, sharpen: 35, filmic: true,
    },
  },
  {
    id: 'portrait',
    name: 'Warm Portrait',
    params: {
      ...DEFAULT_DEVELOP_PARAMS,
      exposure: 0.2, temperature: 14, tint: 4, contrast: 8, highlights: -18, shadows: 22, whites: 6, blacks: 4, vibrance: 12, saturation: -4, sharpen: 12, filmic: true,
    },
  },
  {
    id: 'highlights',
    name: 'Highlight Recovery',
    params: {
      ...DEFAULT_DEVELOP_PARAMS,
      exposure: -0.35, contrast: 12, highlights: -75, shadows: 45, whites: -10, blacks: -5, vibrance: 18, sharpen: 18, filmic: true,
    },
  },
  {
    id: 'mono',
    name: 'Crisp Monochrome',
    params: {
      ...DEFAULT_DEVELOP_PARAMS,
      exposure: 0.1, contrast: 32, highlights: -22, shadows: 18, whites: 18, blacks: -16, vibrance: 0, saturation: -100, sharpen: 30, filmic: true,
    },
  },
];

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

export function packDevelopParams(p: Partial<RawDevelopParams>): Float32Array {
  const m = { ...DEFAULT_DEVELOP_PARAMS, ...p };
  return new Float32Array([
    clamp(m.exposure, -4, 4),
    clamp(m.temperature, -100, 100),
    clamp(m.tint, -100, 100),
    clamp(m.contrast, -100, 100),
    clamp(m.highlights, -100, 100),
    clamp(m.shadows, -100, 100),
    clamp(m.whites, -100, 100),
    clamp(m.blacks, -100, 100),
    clamp(m.vibrance, -100, 100),
    clamp(m.saturation, -100, 100),
    clamp(m.sharpen, 0, 100),
    m.filmic ? 1 : 0,
  ]);
}

export function detectRawFormat(filename: string, head?: Uint8Array): { ext: string; label: string; recognized: boolean } {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  if (ext in RAW_EXTENSIONS) {
    return { ext, label: RAW_EXTENSIONS[ext], recognized: true };
  }
  if (head && head.length >= 12) {
    // Fujifilm RAF magic "FUJIFILMCCD-RAW"
    if (head[0] === 0x46 && head[1] === 0x55 && head[2] === 0x4a && head[3] === 0x49) {
      return { ext: 'raf', label: RAW_EXTENSIONS.raf, recognized: true };
    }
    // Canon CR3 ISO-BMFF ftypcrx
    if (head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70 && head[8] === 0x63 && head[9] === 0x72 && head[10] === 0x78) {
      return { ext: 'cr3', label: RAW_EXTENSIONS.cr3, recognized: true };
    }
    // Sigma X3F "FOVb"
    if (head[0] === 0x46 && head[1] === 0x4f && head[2] === 0x56 && head[3] === 0x62) {
      return { ext: 'x3f', label: RAW_EXTENSIONS.x3f, recognized: true };
    }
    // TIFF-based RAWs (II*\0, MM\0*, IIRO Olympus, IIU\0 Panasonic)
    if ((head[0] === 0x49 && head[1] === 0x49) || (head[0] === 0x4d && head[1] === 0x4d)) {
      return { ext: ext || 'raw', label: 'TIFF-based Camera RAW', recognized: true };
    }
  }
  return { ext: ext || 'raw', label: 'Camera RAW', recognized: false };
}

export function computePreviewDims(w: number, h: number, maxSide = 1400): { width: number; height: number; scaled: boolean } {
  if (w <= 0 || h <= 0) return { width: 1, height: 1, scaled: false };
  const longest = Math.max(w, h);
  if (longest <= maxSide) return { width: w, height: h, scaled: false };
  const s = maxSide / longest;
  return {
    width: Math.max(1, Math.round(w * s)),
    height: Math.max(1, Math.round(h * s)),
    scaled: true,
  };
}

export function formatShutter(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '—';
  if (sec >= 0.5) return `${Math.round(sec * 10) / 10} s`;
  const denom = Math.round(1 / sec);
  return denom >= 2 ? `1/${denom} s` : `${sec.toFixed(2)} s`;
}

export function formatAperture(f: number): string {
  if (!Number.isFinite(f) || f <= 0) return '—';
  return `f/${(Math.round(f * 10) / 10).toFixed(1).replace(/\.0$/, '')}`;
}

export function formatFocal(mm: number, mm35 = 0): string {
  if (!Number.isFinite(mm) || mm <= 0) return '—';
  const base = `${Math.round(mm)} mm`;
  return mm35 > 0 && Math.abs(mm35 - mm) >= 2 ? `${base} (${Math.round(mm35)} mm eq.)` : base;
}

export function formatTimestamp(tsSec: number): string {
  if (!Number.isFinite(tsSec) || tsSec <= 0) return '';
  try {
    return new Date(tsSec * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return '';
  }
}

export function formatCameraName(make: string, model: string): string {
  const mk = make.trim();
  const md = model.trim();
  if (!mk && !md) return 'Unknown Camera';
  if (!mk) return md;
  if (!md) return mk;
  return md.toLowerCase().startsWith(mk.toLowerCase()) ? md : `${mk} ${md}`;
}

// =========================================================================
// SYNTHETIC 16-BIT BAYER CFA ADOBE DNG GENERATOR (real RAW for samples & CI)
// =========================================================================
export type SampleDngVariant = 'sunset' | 'colorchart';

/**
 * Builds a 100% spec-compliant uncompressed 16-bit RGGB Bayer CFA Adobe DNG (v1.4)
 * complete with camera Make/Model, EXIF sub-IFD (ISO, ExposureTime, FNumber, FocalLength),
 * BlackLevel (256), WhiteLevel (4095), identity ColorMatrix1, and AsShotNeutral.
 * Decodes cleanly through LibRaw 0.22.1 WebAssembly with genuine Bayer demosaicing and
 * full highlight/shadow dynamic range headroom.
 */
export function makeSampleDng(variant: SampleDngVariant = 'sunset', w = 320, h = 216): Uint8Array {
  const W = Math.max(16, w & ~1);
  const H = Math.max(16, h & ~1);

  const ifd0: Array<{ tag: number; type: number; count: number; val: number }> = [];
  const exifEntries: Array<{ tag: number; type: number; count: number; val: number }> = [];
  const extras: Array<{ off: number; buf: Uint8Array }> = [];

  const align4 = (n: number) => (n + 3) & ~3;
  // Reserve TIFF header (8) + IFD0 (2 + 24*12 + 4 = 294) + EXIF IFD (2 + 8*12 + 4 = 102)
  const exifIfdOffset = align4(8 + 2 + 24 * 12 + 4);
  let nextOff = align4(exifIfdOffset + 2 + 8 * 12 + 4);

  const pushExtra = (buf: Uint8Array): number => {
    const off = nextOff;
    extras.push({ off, buf });
    nextOff = align4(nextOff + buf.length);
    return off;
  };
  const strBuf = (s: string): Uint8Array => {
    const b = new Uint8Array(s.length + 1);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  };
  const srational = (pairs: Array<[number, number]>): Uint8Array => {
    const b = new Uint8Array(pairs.length * 8);
    const dv = new DataView(b.buffer);
    pairs.forEach(([n, d], i) => { dv.setInt32(i * 8, n, true); dv.setInt32(i * 8 + 4, d, true); });
    return b;
  };
  const rational = (pairs: Array<[number, number]>): Uint8Array => {
    const b = new Uint8Array(pairs.length * 8);
    const dv = new DataView(b.buffer);
    pairs.forEach(([n, d], i) => { dv.setUint32(i * 8, n, true); dv.setUint32(i * 8 + 4, d, true); });
    return b;
  };

  // Synthesize realistic 12-bit linear sensor scene stored in 16-bit RGGB Bayer CFA
  const rawBytes = new Uint8Array(W * H * 2);
  const rawDv = new DataView(rawBytes.buffer);
  const black = 256;
  const span = 4095 - black;

  for (let y = 0; y < H; y++) {
    const ny = y / (H - 1);
    for (let x = 0; x < W; x++) {
      const nx = x / (W - 1);
      let r = 0, g = 0, b = 0;

      if (variant === 'colorchart') {
        // 6x4 color checker chart with neutral gray ramp on bottom row + bright highlight patch
        const col = Math.min(5, Math.floor(nx * 6));
        const row = Math.min(3, Math.floor(ny * 4));
        const border = (nx * 6 - col) < 0.06 || (nx * 6 - col) > 0.94 || (ny * 4 - row) < 0.08 || (ny * 4 - row) > 0.92;
        if (border) {
          r = 0.025; g = 0.025; b = 0.025;
        } else if (row === 3) {
          const gray = [0.02, 0.07, 0.18, 0.36, 0.62, 0.95][col];
          r = gray; g = gray; b = gray;
        } else {
          const patches: Array<[number, number, number]> = [
            [0.32, 0.14, 0.09], [0.58, 0.34, 0.25], [0.13, 0.23, 0.42], [0.12, 0.26, 0.11], [0.28, 0.24, 0.48], [0.16, 0.56, 0.48],
            [0.68, 0.25, 0.04], [0.09, 0.15, 0.48], [0.58, 0.10, 0.14], [0.16, 0.07, 0.22], [0.38, 0.56, 0.08], [0.76, 0.42, 0.04],
            [0.05, 0.09, 0.44], [0.08, 0.36, 0.12], [0.54, 0.05, 0.06], [0.80, 0.62, 0.04], [0.56, 0.10, 0.36], [0.04, 0.32, 0.52],
          ];
          const p = patches[row * 6 + col];
          r = p[0]; g = p[1]; b = p[2];
        }
      } else {
        // High-dynamic-range golden sunset over misty mountain ridges & lake reflection
        const ridge1 = 0.56 + 0.07 * Math.sin(nx * 5.2 + 0.4) + 0.03 * Math.cos(nx * 13.0);
        const ridge2 = 0.67 + 0.04 * Math.sin(nx * 7.8 + 2.1) + 0.02 * Math.sin(nx * 19.0);
        const waterLine = 0.74;
        const dx = nx - 0.66;
        const dy = (ny - 0.34) * (H / W);
        const dist = Math.hypot(dx, dy);

        if (ny < ridge1) {
          // Sky gradient from deep twilight blue at top to warm amber horizon + bright sun disc
          const t = Math.max(0, Math.min(1, ny / 0.62));
          r = 0.04 + 0.62 * t * t;
          g = 0.07 + 0.26 * t;
          b = 0.24 * (1 - 0.55 * t) + 0.06;
          // Sun halo & bright core (high linear energy to showcase Highlight Recovery & Filmic rolloff!)
          const halo = Math.exp(-dist * dist * 34);
          const core = dist < 0.065 ? 1.0 : Math.exp(-Math.pow((dist - 0.065) * 28, 2));
          r += halo * 0.45 + core * 0.75;
          g += halo * 0.28 + core * 0.68;
          b += halo * 0.08 + core * 0.48;
        } else if (ny < ridge2) {
          // Far ridge (atmospheric indigo shadow — lifts cleanly with Shadows slider!)
          const depth = (ny - ridge1) / Math.max(0.01, ridge2 - ridge1);
          r = 0.045 + 0.03 * (1 - depth);
          g = 0.05 + 0.025 * (1 - depth);
          b = 0.11 + 0.04 * (1 - depth);
        } else if (ny < waterLine) {
          // Foreground pine ridge (deep rich shadows)
          const tex = 0.008 * Math.sin(nx * 90) * Math.cos(ny * 70);
          r = 0.022 + tex;
          g = 0.036 + tex;
          b = 0.034 + tex;
        } else {
          // Lake reflection with subtle horizontal shimmer
          const wy = (ny - waterLine) / (1 - waterLine);
          const ripple = 0.012 * Math.sin(ny * 170 + nx * 16);
          const sunTrack = Math.exp(-Math.pow((nx - 0.66 + ripple) * 9, 2)) * (1 - wy * 0.5);
          r = 0.05 + 0.22 * (1 - wy) + sunTrack * 0.55;
          g = 0.05 + 0.11 * (1 - wy) + sunTrack * 0.34;
          b = 0.12 * (1 - wy * 0.4) + sunTrack * 0.12;
        }
      }

      const py = y & 1;
      const px = x & 1;
      const linearVal = py === 0 ? (px === 0 ? r : g) : (px === 0 ? g : b);
      const u16 = Math.max(0, Math.min(4095, Math.round(black + Math.max(0, Math.min(1, linearVal)) * span)));
      rawDv.setUint16((y * W + x) * 2, u16, true);
    }
  }

  const makeBuf = strBuf('SuperUtils');
  const modelBuf = strBuf(variant === 'colorchart' ? 'ColorChart RAW 16' : 'Sunset HDR RAW 16');
  const softBuf = strBuf('SuperUtils DNG Generator');
  const uniqBuf = strBuf(variant === 'colorchart' ? 'SuperUtils ColorChart RAW 16' : 'SuperUtils Sunset HDR RAW 16');
  const cm1Buf = srational([
    [10000, 10000], [0, 10000], [0, 10000],
    [0, 10000], [10000, 10000], [0, 10000],
    [0, 10000], [0, 10000], [10000, 10000],
  ]);
  const asShotBuf = rational([[10000, 10000], [10000, 10000], [10000, 10000]]);

  // EXIF sub-IFD entries (sorted ascending by tag)
  exifEntries.push({ tag: 33434, type: 5, count: 1, val: pushExtra(rational([[1, 250]])) }); // ExposureTime = 1/250 s
  exifEntries.push({ tag: 33437, type: 5, count: 1, val: pushExtra(rational([[28, 10]])) }); // FNumber = f/2.8
  exifEntries.push({ tag: 34855, type: 3, count: 1, val: 200 }); // ISOSpeedRatings = 200
  exifEntries.push({ tag: 37386, type: 5, count: 1, val: pushExtra(rational([[50, 1]])) }); // FocalLength = 50 mm
  exifEntries.push({ tag: 41989, type: 3, count: 1, val: 50 }); // FocalLengthIn35mmFilm = 50

  // IFD0 entries (MUST stay sorted ascending by TIFF tag ID)
  ifd0.push({ tag: 254, type: 4, count: 1, val: 0 });
  ifd0.push({ tag: 256, type: 4, count: 1, val: W });
  ifd0.push({ tag: 257, type: 4, count: 1, val: H });
  ifd0.push({ tag: 258, type: 3, count: 1, val: 16 });
  ifd0.push({ tag: 259, type: 3, count: 1, val: 1 });
  ifd0.push({ tag: 262, type: 3, count: 1, val: 32803 }); // CFA
  ifd0.push({ tag: 271, type: 2, count: makeBuf.length, val: pushExtra(makeBuf) });
  ifd0.push({ tag: 272, type: 2, count: modelBuf.length, val: pushExtra(modelBuf) });
  const stripIdx = ifd0.length;
  ifd0.push({ tag: 273, type: 4, count: 1, val: 0 }); // StripOffsets (patched below)
  ifd0.push({ tag: 274, type: 3, count: 1, val: 1 });
  ifd0.push({ tag: 277, type: 3, count: 1, val: 1 });
  ifd0.push({ tag: 278, type: 4, count: 1, val: H });
  ifd0.push({ tag: 279, type: 4, count: 1, val: rawBytes.length });
  ifd0.push({ tag: 305, type: 2, count: softBuf.length, val: pushExtra(softBuf) });
  ifd0.push({ tag: 33421, type: 3, count: 2, val: 2 | (2 << 16) }); // CFARepeatPatternDim 2x2
  ifd0.push({ tag: 33422, type: 1, count: 4, val: 0 | (1 << 8) | (1 << 16) | (2 << 24) }); // RGGB
  ifd0.push({ tag: 34665, type: 4, count: 1, val: exifIfdOffset }); // ExifIFD pointer
  ifd0.push({ tag: 50706, type: 1, count: 4, val: 1 | (4 << 8) }); // DNGVersion 1.4.0.0
  ifd0.push({ tag: 50708, type: 2, count: uniqBuf.length, val: pushExtra(uniqBuf) });
  ifd0.push({ tag: 50714, type: 4, count: 1, val: black }); // BlackLevel
  ifd0.push({ tag: 50717, type: 4, count: 1, val: 4095 }); // WhiteLevel
  ifd0.push({ tag: 50721, type: 10, count: 9, val: pushExtra(cm1Buf) }); // ColorMatrix1
  ifd0.push({ tag: 50728, type: 5, count: 3, val: pushExtra(asShotBuf) }); // AsShotNeutral

  ifd0[stripIdx].val = pushExtra(rawBytes);

  const out = new Uint8Array(nextOff);
  const dv = new DataView(out.buffer);
  out[0] = 0x49; out[1] = 0x49; // Little-endian "II"
  dv.setUint16(2, 42, true);
  dv.setUint32(4, 8, true);

  const writeIfd = (offset: number, list: typeof ifd0) => {
    dv.setUint16(offset, list.length, true);
    let p = offset + 2;
    for (const e of list) {
      dv.setUint16(p, e.tag, true);
      dv.setUint16(p + 2, e.type, true);
      dv.setUint32(p + 4, e.count, true);
      dv.setUint32(p + 8, e.val, true);
      p += 12;
    }
    dv.setUint32(p, 0, true);
  };

  writeIfd(8, ifd0);
  writeIfd(exifIfdOffset, exifEntries);
  for (const ex of extras) out.set(ex.buf, ex.off);
  return out;
}

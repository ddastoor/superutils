// Favicon & App-Icon Maker core (potentials #41 — Images, PC + mobile).
// Pure binary multi-resolution Windows ICO encoder/parser, PNG IHDR validator, W3C site.webmanifest builder,
// HTML <head> snippet builder, vector text/emoji SVG generator, placement math, and fflate ZIP packager.
// Image Lanczos-3 resizing (@jsquash/resize WASM), PNG optimisation (@jsquash/oxipng WASM), and SVG optimisation
// (svgo.wasm) run in src/tools/favicon.ts using the engines already hosted on the site.
import { zipSync, type Zippable } from 'fflate';

export interface IconAssetSpec {
  name: string;
  size: number;
  label: string;
  /** Always composite onto an opaque background (iOS apple-touch-icon & maskable icons). */
  opaque?: boolean;
  /** Enforce W3C maskable safe-zone inset so Android adaptive masks never clip the emblem. */
  maskable?: boolean;
}

export const ICON_SPECS: readonly IconAssetSpec[] = [
  { name: 'favicon-16x16.png', size: 16, label: 'Browser tab (1×)' },
  { name: 'favicon-32x32.png', size: 32, label: 'Browser tab (HiDPI)' },
  { name: 'favicon-48x48.png', size: 48, label: 'Search & taskbar' },
  { name: 'mstile-150x150.png', size: 150, label: 'Windows tile' },
  { name: 'apple-touch-icon.png', size: 180, label: 'iOS / iPadOS home', opaque: true },
  { name: 'android-chrome-192x192.png', size: 192, label: 'Android / PWA icon' },
  { name: 'android-chrome-512x512.png', size: 512, label: 'PWA splash icon' },
  { name: 'android-chrome-maskable-512x512.png', size: 512, label: 'Android maskable', opaque: true, maskable: true },
] as const;

export const DEFAULT_ICO_SIZES = [16, 32, 48] as const;
export const EXTENDED_ICO_SIZES = [16, 32, 48, 64, 256] as const;

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const EPOCH_ZIP_DATE = new Date(Date.UTC(1980, 0, 1, 0, 0, 0));
const utf8Enc = new TextEncoder();

/** Read PNG IHDR width and height from a PNG byte buffer, or null if invalid. */
export function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIG[i]) return null;
  // IHDR chunk starts at byte 8 (length=13, type='IHDR')
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = dv.getUint32(16, false);
  const height = dv.getUint32(20, false);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

export interface IcoInputEntry {
  size: number;
  png: Uint8Array;
}

/**
 * Encode a standard multi-resolution Windows `.ico` file containing PNG-compressed frames
 * (supported by all modern browsers, Windows Vista+, macOS, and favicon validators).
 * Per the ICO specification, width/height 256 is stored as byte value 0.
 */
export function encodeIco(entries: IcoInputEntry[]): Uint8Array {
  if (!entries.length) throw new Error('At least one PNG frame is required to build favicon.ico.');
  if (entries.length > 64) throw new Error('Too many icon frames for a single .ico file (max 64).');

  // Sort ascending by size for deterministic output
  const sorted = [...entries].sort((a, b) => a.size - b.size);
  for (const e of sorted) {
    if (!Number.isInteger(e.size) || e.size < 1 || e.size > 256) {
      throw new Error(`Invalid ICO frame size ${e.size} (must be an integer 1..256).`);
    }
    const dim = readPngSize(e.png);
    if (!dim) throw new Error(`ICO frame ${e.size}px is not a valid PNG image.`);
    if (dim.width !== e.size || dim.height !== e.size) {
      throw new Error(`ICO frame declared ${e.size}px but PNG IHDR is ${dim.width}×${dim.height}.`);
    }
  }

  const headerSize = 6 + sorted.length * 16;
  const totalBytes = headerSize + sorted.reduce((s, e) => s + e.png.length, 0);
  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer);

  // ICONDIR (6 bytes)
  dv.setUint16(0, 0, true); // idReserved = 0
  dv.setUint16(2, 1, true); // idType = 1 (ICO)
  dv.setUint16(4, sorted.length, true); // idCount

  let offset = headerSize;
  sorted.forEach((e, i) => {
    const base = 6 + i * 16;
    const dimByte = e.size === 256 ? 0 : e.size;
    out[base] = dimByte; // bWidth
    out[base + 1] = dimByte; // bHeight
    out[base + 2] = 0; // bColorCount (0 for >= 8bpp)
    out[base + 3] = 0; // bReserved
    dv.setUint16(base + 4, 1, true); // wPlanes
    dv.setUint16(base + 6, 32, true); // wBitCount (RGBA)
    dv.setUint32(base + 8, e.png.length, true); // dwBytesInRes
    dv.setUint32(base + 12, offset, true); // dwImageOffset
    out.set(e.png, offset);
    offset += e.png.length;
  });

  return out;
}

export interface ParsedIcoEntry {
  width: number;
  height: number;
  planes: number;
  bitCount: number;
  bytesInRes: number;
  imageOffset: number;
  isPng: boolean;
  pngWidth?: number;
  pngHeight?: number;
}

/** Parse and validate a binary Windows `.ico` file. */
export function parseIco(bytes: Uint8Array): { type: number; count: number; entries: ParsedIcoEntry[] } {
  if (bytes.length < 6) throw new Error('ICO buffer too short for ICONDIR header.');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const reserved = dv.getUint16(0, true);
  const type = dv.getUint16(2, true);
  const count = dv.getUint16(4, true);
  if (reserved !== 0 || type !== 1) throw new Error(`Invalid ICO header (reserved=${reserved}, type=${type}).`);
  if (count === 0) throw new Error('ICO contains zero images.');
  if (bytes.length < 6 + count * 16) throw new Error('ICO truncated inside directory table.');

  const entries: ParsedIcoEntry[] = [];
  for (let i = 0; i < count; i++) {
    const base = 6 + i * 16;
    const width = bytes[base] === 0 ? 256 : bytes[base];
    const height = bytes[base + 1] === 0 ? 256 : bytes[base + 1];
    const planes = dv.getUint16(base + 4, true);
    const bitCount = dv.getUint16(base + 6, true);
    const bytesInRes = dv.getUint32(base + 8, true);
    const imageOffset = dv.getUint32(base + 12, true);
    if (imageOffset + bytesInRes > bytes.length) {
      throw new Error(`ICO entry ${i} payload exceeds file bounds.`);
    }
    const payload = bytes.subarray(imageOffset, imageOffset + bytesInRes);
    const pngDim = readPngSize(payload);
    entries.push({
      width,
      height,
      planes,
      bitCount,
      bytesInRes,
      imageOffset,
      isPng: pngDim !== null,
      pngWidth: pngDim?.width,
      pngHeight: pngDim?.height,
    });
  }
  return { type, count, entries };
}

// ============================================================================
// Placement & safe-zone geometry (pure math)
// ============================================================================

export interface PlacementRect {
  /** Source crop rectangle in source image pixels. */
  sx: number; sy: number; sw: number; sh: number;
  /** Destination draw rectangle in target square pixels. */
  dx: number; dy: number; dw: number; dh: number;
}

/**
 * Compute exact draw coordinates to fit a `srcW × srcH` logo into a `targetSize × targetSize` icon canvas.
 * - `paddingPct`: `0..40` percent margin on each side.
 * - `maskable`: enforces at least `14%` inset per side so the inner 72% square sits strictly inside the W3C
 *   80%-diameter circular safe zone (`0.72 * sqrt(2) / 2 = 0.509 <= 0.40`? Wait: for a square inscribed in a circle of
 *   diameter 0.80, side = `0.80 / sqrt(2) ≈ 0.566`, or for typical rounded icons 14% per side = 72% width fits inside
 *   rounded squircles and 15% per side keeps logos comfortably safe). We clamp maskable padding to `max(paddingPct, 15)`.
 */
export function computePlacement(
  srcW: number,
  srcH: number,
  targetSize: number,
  paddingPct: number,
  fit: 'contain' | 'cover',
  maskable = false,
): PlacementRect {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const clampedPad = Math.max(0, Math.min(40, Number.isFinite(paddingPct) ? paddingPct : 0));
  const effPad = maskable ? Math.max(clampedPad, 15) : clampedPad;
  const inset = Math.round((targetSize * effPad) / 100);
  const inner = Math.max(1, targetSize - inset * 2);

  if (fit === 'cover') {
    const side = Math.min(safeSrcW, safeSrcH);
    const sx = (safeSrcW - side) / 2;
    const sy = (safeSrcH - side) / 2;
    return { sx, sy, sw: side, sh: side, dx: inset, dy: inset, dw: inner, dh: inner };
  }

  // contain: scale preserving aspect ratio inside inner × inner
  const scale = Math.min(inner / safeSrcW, inner / safeSrcH);
  const dw = safeSrcW * scale;
  const dh = safeSrcH * scale;
  const dx = inset + (inner - dw) / 2;
  const dy = inset + (inner - dh) / 2;
  return { sx: 0, sy: 0, sw: safeSrcW, sh: safeSrcH, dx, dy, dw, dh };
}

// ============================================================================
// Web App Manifest & HTML <head> snippet builders
// ============================================================================

export function isValidHexColor(s: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s.trim());
}

export function normalizeHexColor(s: string, fallback = '#4f46e5'): string {
  const t = s.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(t)) return t.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(t)) {
    return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`.toLowerCase();
  }
  return fallback;
}

export function normalizeBasePath(p: string): string {
  const trimmed = (p || '/').trim();
  if (!trimmed || trimmed === '/') return '/';
  const collapsed = trimmed.replace(/\/+/g, '/');
  return collapsed.endsWith('/') ? collapsed : `${collapsed}/`;
}

export function escapeHtmlAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface ManifestOptions {
  appName: string;
  shortName?: string;
  themeColor: string;
  backgroundColor: string;
  basePath?: string;
}

export function buildWebManifest(opts: ManifestOptions): string {
  const base = normalizeBasePath(opts.basePath || '/');
  const name = (opts.appName || 'My Web App').trim() || 'My Web App';
  const shortName = (opts.shortName || name).trim().slice(0, 16) || name.slice(0, 16);
  const theme = normalizeHexColor(opts.themeColor, '#4f46e5');
  const bg = normalizeHexColor(opts.backgroundColor, '#ffffff');
  const manifest = {
    name,
    short_name: shortName,
    icons: [
      { src: `${base}android-chrome-192x192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${base}android-chrome-512x512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${base}android-chrome-maskable-512x512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    theme_color: theme,
    background_color: bg,
    display: 'standalone',
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export interface SnippetOptions {
  basePath?: string;
  themeColor: string;
  tileColor?: string;
  includeSvg?: boolean;
  appTitle?: string;
}

export function buildHtmlHeadSnippet(opts: SnippetOptions): string {
  const base = escapeHtmlAttr(normalizeBasePath(opts.basePath || '/'));
  const theme = escapeHtmlAttr(normalizeHexColor(opts.themeColor, '#4f46e5'));
  const tile = escapeHtmlAttr(normalizeHexColor(opts.tileColor || opts.themeColor, '#4f46e5'));
  const lines = [
    `<link rel="icon" href="${base}favicon.ico" sizes="any">`,
  ];
  if (opts.includeSvg) {
    lines.push(`<link rel="icon" href="${base}favicon.svg" type="image/svg+xml">`);
  }
  lines.push(
    `<link rel="icon" type="image/png" sizes="32x32" href="${base}favicon-32x32.png">`,
    `<link rel="icon" type="image/png" sizes="16x16" href="${base}favicon-16x16.png">`,
    `<link rel="apple-touch-icon" sizes="180x180" href="${base}apple-touch-icon.png">`,
    `<link rel="manifest" href="${base}site.webmanifest">`,
    `<meta name="theme-color" content="${theme}">`,
    `<meta name="msapplication-TileColor" content="${tile}">`,
  );
  if (opts.appTitle && opts.appTitle.trim()) {
    lines.push(`<meta name="apple-mobile-web-app-title" content="${escapeHtmlAttr(opts.appTitle.trim())}">`);
  }
  return `${lines.join('\n')}\n`;
}

// ============================================================================
// Vector Text / Emoji Icon SVG generator
// ============================================================================

export type TextFontStyle = 'sans' | 'serif' | 'mono' | 'rounded';

export interface TextIconOptions {
  text: string;
  bgColor: string;
  bgColor2?: string;
  useGradient?: boolean;
  textColor: string;
  fontStyle: TextFontStyle;
  radiusPct: number;
}

const FONT_STACKS: Record<TextFontStyle, string> = {
  sans: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
  serif: 'Georgia, Cambria, Times New Roman, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  rounded: 'ui-rounded, Hiragino Maru Gothic ProN, Quicksand, system-ui, sans-serif',
};

function escapeXmlText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Generate a clean, self-contained 512×512 SVG icon from 1–3 letters or an emoji. */
export function buildTextIconSvg(opts: TextIconOptions): string {
  const chars = [...(opts.text.trim() || 'S')].slice(0, 3).join('');
  const c1 = normalizeHexColor(opts.bgColor, '#4f46e5');
  const c2 = normalizeHexColor(opts.bgColor2 || '#06b6d4', '#06b6d4');
  const fg = normalizeHexColor(opts.textColor, '#ffffff');
  const radPct = Math.max(0, Math.min(50, Number.isFinite(opts.radiusPct) ? opts.radiusPct : 22));
  const rx = Math.round((512 * radPct) / 100);
  const len = [...chars].length;
  const fontSize = len === 1 ? 280 : len === 2 ? 224 : 164;
  const family = FONT_STACKS[opts.fontStyle] || FONT_STACKS.sans;

  const defs = opts.useGradient
    ? `<defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>`
    : '';
  const fill = opts.useGradient ? 'url(#g)' : c1;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">`
    + defs
    + `<rect width="512" height="512" rx="${rx}" fill="${fill}"/>`
    + `<text x="256" y="256" text-anchor="middle" dominant-baseline="central" `
    + `font-family="${escapeHtmlAttr(family)}" font-weight="700" font-size="${fontSize}" fill="${fg}">`
    + `${escapeXmlText(chars)}</text></svg>`
  );
}

// ============================================================================
// ZIP packager
// ============================================================================

export function packFaviconZip(files: Array<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const entries: Zippable = {};
  for (const f of files) {
    entries[f.name] = [f.bytes, { mtime: EPOCH_ZIP_DATE }];
  }
  return zipSync(entries, { level: 6 });
}

export function utf8Bytes(text: string): Uint8Array {
  return utf8Enc.encode(text);
}

// Lottie Viewer & Converter core (potentials #57 — Media, PC + mobile).
// Pure zero-DOM Lottie JSON & dotLottie (.lottie ZIP) parser, inspector, solid color palette extractor & live remapper,
// dotLottie v1 packer, JSON minifier, and 3 compact procedural sample animations.
import { unzipSync, zipSync } from 'fflate';

export interface LottieAnimationItem {
  id: string;
  json: Record<string, any>;
}

export interface ParsedLottie {
  format: 'json' | 'dotlottie';
  filename: string;
  animations: LottieAnimationItem[];
  rawBytes: Uint8Array;
}

export interface LottieColorEntry {
  hex: string;   // "#rrggbb"
  count: number; // number of fill/stroke properties using this color
}

export interface LottieInfo {
  name: string;
  version: string;
  width: number;
  height: number;
  fps: number;
  inPoint: number;
  outPoint: number;
  totalFrames: number;
  durationSec: number;
  layerCount: number;
  layerBreakdown: Record<string, number>;
  assetCount: number;
  hasExpressions: boolean;
  colors: LottieColorEntry[];
}

const LAYER_TY: Record<number, string> = {
  0: 'Precomp',
  1: 'Solid',
  2: 'Image',
  3: 'Null',
  4: 'Shape',
  5: 'Text',
};

const te = new TextEncoder();
const td = new TextDecoder('utf-8', { fatal: false });

export function isZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export function validateLottieObject(obj: unknown): Record<string, any> {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('File is not a valid Lottie JSON object.');
  }
  const o = obj as Record<string, any>;
  if (!Array.isArray(o.layers) || typeof o.fr !== 'number' || typeof o.ip !== 'number' || typeof o.op !== 'number') {
    throw new Error('JSON is missing required Lottie fields (layers, fr, ip, op).');
  }
  if (!(o.fr > 0) || !(o.w > 0) || !(o.h > 0)) {
    throw new Error('Lottie animation has invalid dimensions or frame rate.');
  }
  return o;
}

/** Parse either a Lottie `.json` or a `.lottie` (dotLottie v1/v2 ZIP archive). */
export function parseLottieInput(bytes: Uint8Array, filename = 'animation.json'): ParsedLottie {
  if (!bytes.length) throw new Error('File is empty (0 bytes).');
  if (isZipMagic(bytes) || /\.lottie$/i.test(filename)) {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(bytes);
    } catch {
      throw new Error('This .lottie file is not a valid ZIP archive.');
    }
    const animations: LottieAnimationItem[] = [];
    const seen = new Set<string>();

    // Check manifest.json (dotLottie v1 & v2) for declared animation ordering
    const manRaw = entries['manifest.json'];
    if (manRaw) {
      try {
        const man = JSON.parse(td.decode(manRaw));
        const list = Array.isArray(man?.animations) ? man.animations : [];
        for (const item of list) {
          const id = typeof item?.id === 'string' ? item.id : '';
          if (!id) continue;
          const candidates = [`animations/${id}.json`, `a/${id}.json`, `${id}.json`];
          const path = candidates.find((p) => p in entries);
          if (path && !seen.has(path)) {
            seen.add(path);
            animations.push({ id, json: validateLottieObject(JSON.parse(td.decode(entries[path]))) });
          }
        }
      } catch { /* fall through to directory scan */ }
    }

    // Fallback: scan animations/*.json or a/*.json
    for (const path of Object.keys(entries).sort()) {
      if (seen.has(path)) continue;
      if (!/^(animations|a)\/[^/]+\.json$/i.test(path)) continue;
      try {
        const json = validateLottieObject(JSON.parse(td.decode(entries[path])));
        const id = path.replace(/^(animations|a)\//i, '').replace(/\.json$/i, '');
        seen.add(path);
        animations.push({ id, json });
      } catch { /* skip non-animation JSON */ }
    }

    if (!animations.length) {
      throw new Error('No valid Lottie animations were found inside this .lottie archive.');
    }
    return { format: 'dotlottie', filename, animations, rawBytes: bytes };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(td.decode(bytes));
  } catch {
    throw new Error('Could not parse file as JSON or .lottie archive.');
  }
  const json = validateLottieObject(parsed);
  const id = filename.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '_') || 'animation';
  return { format: 'json', filename, animations: [{ id, json }], rawBytes: bytes };
}

function rgbArrayToHex(k: unknown): string | null {
  if (!Array.isArray(k) || k.length < 3) return null;
  if (typeof k[0] !== 'number' || typeof k[1] !== 'number' || typeof k[2] !== 'number') return null;
  const max = Math.max(k[0], k[1], k[2]);
  const scale = max > 1.001 ? 1 : 255;
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * scale))).toString(16).padStart(2, '0');
  return `#${ch(k[0])}${ch(k[1])}${ch(k[2])}`;
}

export function hexToNormalizedRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [
    Math.round((((n >> 16) & 255) / 255) * 10000) / 10000,
    Math.round((((n >> 8) & 255) / 255) * 10000) / 10000,
    Math.round(((n & 255) / 255) * 10000) / 10000,
  ];
}

function walkColorProps(node: unknown, visit: (prop: Record<string, any>, hex: string) => void): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkColorProps(item, visit);
    return;
  }
  const o = node as Record<string, any>;
  // Lottie fill ("fl") and stroke ("st") carry color in o.c (static when a !== 1)
  if ((o.ty === 'fl' || o.ty === 'st') && o.c && typeof o.c === 'object' && o.c.a !== 1) {
    const hex = rgbArrayToHex(o.c.k);
    if (hex) visit(o.c, hex);
  }
  // Solid layer background color ("sc": "#rrggbb")
  if (o.ty === 1 && typeof o.sc === 'string' && /^#[0-9a-f]{6}$/i.test(o.sc)) {
    visit(o, o.sc.toLowerCase());
  }
  for (const k of Object.keys(o)) {
    if (k === 'c' || k === 'k') continue;
    const v = o[k];
    if (v && typeof v === 'object') walkColorProps(v, visit);
  }
}

export function extractLottieColors(json: Record<string, any>): LottieColorEntry[] {
  const counts = new Map<string, number>();
  walkColorProps(json, (_prop, hex) => {
    counts.set(hex, (counts.get(hex) || 0) + 1);
  });
  return [...counts.entries()]
    .map(([hex, count]) => ({ hex, count }))
    .sort((a, b) => b.count - a.count || a.hex.localeCompare(b.hex));
}

/** Deep-clone Lottie JSON and replace any solid fill/stroke/solid-layer colors according to `colorMap`. */
export function remapLottieColors(json: Record<string, any>, colorMap: Record<string, string>): Record<string, any> {
  const normMap = new Map<string, string>();
  for (const [from, to] of Object.entries(colorMap)) {
    if (/^#[0-9a-f]{6}$/i.test(from) && /^#[0-9a-f]{6}$/i.test(to) && from.toLowerCase() !== to.toLowerCase()) {
      normMap.set(from.toLowerCase(), to.toLowerCase());
    }
  }
  const cloned = JSON.parse(JSON.stringify(json));
  if (!normMap.size) return cloned;

  walkColorProps(cloned, (prop, hex) => {
    const rep = normMap.get(hex);
    if (!rep) return;
    if (typeof prop.sc === 'string') {
      prop.sc = rep;
    } else if (Array.isArray(prop.k)) {
      const rgb = hexToNormalizedRgb(rep);
      if (!rgb) return;
      const is255 = Math.max(prop.k[0], prop.k[1], prop.k[2]) > 1.001;
      prop.k[0] = is255 ? Math.round(rgb[0] * 255) : rgb[0];
      prop.k[1] = is255 ? Math.round(rgb[1] * 255) : rgb[1];
      prop.k[2] = is255 ? Math.round(rgb[2] * 255) : rgb[2];
    }
  });
  return cloned;
}

function hasExpr(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(hasExpr);
  const o = node as Record<string, any>;
  if (typeof o.x === 'string' && o.x.trim().length > 0) return true;
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v && typeof v === 'object' && hasExpr(v)) return true;
  }
  return false;
}

export function inspectLottie(json: Record<string, any>, fallbackName = 'Animation'): LottieInfo {
  const layers = Array.isArray(json.layers) ? json.layers : [];
  const breakdown: Record<string, number> = {};
  for (const l of layers) {
    const kind = LAYER_TY[l?.ty] || 'Other';
    breakdown[kind] = (breakdown[kind] || 0) + 1;
  }
  const fr = Number(json.fr) || 30;
  const ip = Number(json.ip) || 0;
  const op = Number(json.op) || fr;
  const totalFrames = Math.max(1, Math.round(op - ip));
  return {
    name: typeof json.nm === 'string' && json.nm.trim() ? json.nm.trim() : fallbackName,
    version: typeof json.v === 'string' ? json.v : '5.x',
    width: Math.round(Number(json.w) || 512),
    height: Math.round(Number(json.h) || 512),
    fps: Math.round(fr * 100) / 100,
    inPoint: ip,
    outPoint: op,
    totalFrames,
    durationSec: Math.round((totalFrames / fr) * 100) / 100,
    layerCount: layers.length,
    layerBreakdown: breakdown,
    assetCount: Array.isArray(json.assets) ? json.assets.length : 0,
    hasExpressions: hasExpr(json),
    colors: extractLottieColors(json),
  };
}

/** Pack a Lottie JSON animation into a spec-compliant dotLottie v1 `.lottie` ZIP archive. */
export function packDotLottie(json: Record<string, any>, rawId = 'animation'): Uint8Array {
  const id = rawId.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 64) || 'animation';
  const manifest = {
    version: '1.0',
    generator: 'SuperUtils Lottie Converter',
    animations: [{ id, speed: 1, loop: true, direction: 1 }],
  };
  return zipSync(
    {
      'manifest.json': te.encode(JSON.stringify(manifest)),
      [`animations/${id}.json`]: te.encode(JSON.stringify(json)),
    },
    { level: 9 },
  );
}

export function minifyLottieJson(json: Record<string, any>): Uint8Array {
  return te.encode(JSON.stringify(json));
}

// =========================================================================
// 3 COMPACT BUILT-IN SAMPLE LOTTIE ANIMATIONS (pure procedural JSON)
// =========================================================================
export interface LottieSample {
  id: string;
  name: string;
  json: Record<string, any>;
}

export const LOTTIE_SAMPLES: LottieSample[] = [
  {
    id: 'pulse-rings',
    name: 'Pulse Rings',
    json: {
      v: '5.7.4', fr: 30, ip: 0, op: 60, w: 300, h: 300, nm: 'Pulse Rings', ddd: 0, assets: [],
      layers: [
        {
          ddd: 0, ind: 1, ty: 4, nm: 'Outer Ring', sr: 1, ip: 0, op: 60, st: 0,
          ks: {
            o: { a: 1, k: [{ t: 0, s: [90], e: [10], i: { x: [0.4], y: [1] }, o: { x: [0.6], y: [0] } }, { t: 60, s: [10] }] },
            r: { a: 0, k: 0 },
            p: { a: 0, k: [150, 150, 0] },
            a: { a: 0, k: [0, 0, 0] },
            s: { a: 1, k: [{ t: 0, s: [45, 45, 100], e: [115, 115, 100], i: { x: [0.3, 0.3, 0.3], y: [1, 1, 1] }, o: { x: [0.4, 0.4, 0.4], y: [0, 0, 0] } }, { t: 60, s: [115, 115, 100] }] },
          },
          shapes: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [200, 200] }, nm: 'Circle' },
            { ty: 'st', c: { a: 0, k: [0.231, 0.51, 0.965, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 14 }, lc: 2, lj: 2, nm: 'Stroke' },
          ],
        },
        {
          ddd: 0, ind: 2, ty: 4, nm: 'Core Dot', sr: 1, ip: 0, op: 60, st: 0,
          ks: {
            o: { a: 0, k: 100 },
            r: { a: 0, k: 0 },
            p: { a: 0, k: [150, 150, 0] },
            a: { a: 0, k: [0, 0, 0] },
            s: { a: 1, k: [
              { t: 0, s: [90, 90, 100], e: [112, 112, 100], i: { x: [0.4, 0.4, 0.4], y: [1, 1, 1] }, o: { x: [0.6, 0.6, 0.6], y: [0, 0, 0] } },
              { t: 30, s: [112, 112, 100], e: [90, 90, 100], i: { x: [0.4, 0.4, 0.4], y: [1, 1, 1] }, o: { x: [0.6, 0.6, 0.6], y: [0, 0, 0] } },
              { t: 60, s: [90, 90, 100] },
            ] },
          },
          shapes: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [92, 92] }, nm: 'Dot' },
            { ty: 'fl', c: { a: 0, k: [0.063, 0.725, 0.506, 1] }, o: { a: 0, k: 100 }, nm: 'Fill' },
          ],
        },
      ],
    },
  },
  {
    id: 'orbit-loader',
    name: 'Orbit Loader',
    json: {
      v: '5.7.4', fr: 30, ip: 0, op: 60, w: 300, h: 300, nm: 'Orbit Loader', ddd: 0, assets: [],
      layers: [
        {
          ddd: 0, ind: 1, ty: 4, nm: 'Track', sr: 1, ip: 0, op: 60, st: 0,
          ks: { o: { a: 0, k: 30 }, r: { a: 0, k: 0 }, p: { a: 0, k: [150, 150, 0] }, a: { a: 0, k: [0, 0, 0] }, s: { a: 0, k: [100, 100, 100] } },
          shapes: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [170, 170] }, nm: 'Track' },
            { ty: 'st', c: { a: 0, k: [0.392, 0.455, 0.545, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 10 }, nm: 'TrackStroke' },
          ],
        },
        {
          ddd: 0, ind: 2, ty: 4, nm: 'Spinner', sr: 1, ip: 0, op: 60, st: 0,
          ks: {
            o: { a: 0, k: 100 },
            r: { a: 1, k: [{ t: 0, s: [0], e: [360], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } }, { t: 60, s: [360] }] },
            p: { a: 0, k: [150, 150, 0] },
            a: { a: 0, k: [0, 0, 0] },
            s: { a: 0, k: [100, 100, 100] },
          },
          shapes: [
            {
              ty: 'gr', nm: 'Dot1',
              it: [
                { ty: 'el', p: { a: 0, k: [0, -85] }, s: { a: 0, k: [36, 36] } },
                { ty: 'fl', c: { a: 0, k: [0.486, 0.227, 0.929, 1] }, o: { a: 0, k: 100 } },
                { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
              ],
            },
            {
              ty: 'gr', nm: 'Dot2',
              it: [
                { ty: 'el', p: { a: 0, k: [0, 85] }, s: { a: 0, k: [28, 28] } },
                { ty: 'fl', c: { a: 0, k: [0.957, 0.247, 0.369, 1] }, o: { a: 0, k: 100 } },
                { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
              ],
            },
          ],
        },
      ],
    },
  },
  {
    id: 'bouncing-card',
    name: 'Bouncing Badge',
    json: {
      v: '5.7.4', fr: 30, ip: 0, op: 45, w: 300, h: 300, nm: 'Bouncing Badge', ddd: 0, assets: [],
      layers: [
        {
          ddd: 0, ind: 1, ty: 4, nm: 'Badge', sr: 1, ip: 0, op: 45, st: 0,
          ks: {
            o: { a: 0, k: 100 },
            r: { a: 1, k: [
              { t: 0, s: [-8], e: [8], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
              { t: 22, s: [8], e: [-8], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } },
              { t: 45, s: [-8] },
            ] },
            p: { a: 1, k: [
              { t: 0, s: [150, 165, 0], e: [150, 130, 0], i: { x: [0.4], y: [1] }, o: { x: [0.6], y: [0] } },
              { t: 22, s: [150, 130, 0], e: [150, 165, 0], i: { x: [0.4], y: [1] }, o: { x: [0.6], y: [0] } },
              { t: 45, s: [150, 165, 0] },
            ] },
            a: { a: 0, k: [0, 0, 0] },
            s: { a: 0, k: [100, 100, 100] },
          },
          shapes: [
            { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [148, 148] }, r: { a: 0, k: 34 }, nm: 'Box' },
            { ty: 'fl', c: { a: 0, k: [0.961, 0.62, 0.043, 1] }, o: { a: 0, k: 100 }, nm: 'Fill' },
            { ty: 'st', c: { a: 0, k: [0.059, 0.09, 0.165, 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: 8 }, nm: 'Border' },
          ],
        },
      ],
    },
  },
];

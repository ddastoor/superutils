// Colour Picker & Namer (potentials #122) — pure helpers (no DOM, no wasm): the colour-name table,
// the nearest-colour search (a plain argmin over OKLab — a few thousand entries, one pick: TS glue,
// CLAUDE.md §3a), hex/rgb/hsl formatting and reading the paint shades the user types. The colour
// maths (sRGB → OKLab) is mathcore's; this file only compares and formats.
import table from "./colornames.json";

export interface NamedColour {
  name: string;
  hex: string; // rrggbb, lower case
  r: number;
  g: number;
  b: number;
  oklab: [number, number, number]; // L 0..1, a, b (native OKLab)
}

let TABLE: NamedColour[] | null = null;

/** The built-in colour-name table (xkcd colour survey, public domain + CSS Color keywords), each with
 *  its hex and OKLab precomputed at build time (scripts/make-colornames.py). Built once, then cached. */
export function colourTable(): NamedColour[] {
  if (TABLE) return TABLE;
  const names = table.names as string[];
  const hex = table.hex as string; // one concatenated string of rrggbb
  const lab = table.lab as number[]; // flat L,a,b per colour
  TABLE = names.map((name, i) => {
    const h = hex.slice(i * 6, i * 6 + 6);
    return {
      name,
      hex: h,
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      oklab: [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]] as [number, number, number],
    };
  });
  return TABLE;
}

/** OKLab ΔE (Euclidean), ×100 so a small number reads like a CIE ΔE. */
export function oklabDE(a: [number, number, number], b: [number, number, number]): number {
  const dL = a[0] - b[0], da = a[1] - b[1], db = a[2] - b[2];
  return Math.sqrt(dL * dL + da * da + db * db) * 100;
}

/** The nearest entry of `list` to the OKLab colour (L 0..1, a, b). Returns the entry and its ΔE. */
export function nearest<T extends { oklab: [number, number, number] }>(
  list: T[],
  L: number,
  a: number,
  b: number,
): { item: T; de: number } | null {
  if (!list.length) return null;
  let best = list[0], bd = Infinity;
  const q: [number, number, number] = [L, a, b];
  for (const it of list) {
    const d = oklabDE(it.oklab, q);
    if (d < bd) { bd = d; best = it; }
  }
  return { item: best, de: bd };
}

export const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

export function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => clamp255(v).toString(16).padStart(2, "0");
  return h(r) + h(g) + h(b);
}

/** Read a hex colour (#rgb, #rrggbb, rrggbb, with or without #). null if it is not one. */
export function hexToRgb(s: string): [number, number, number] | null {
  let h = s.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(h)) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  if (!/^[0-9a-f]{6}$/.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export const rgbString = (r: number, g: number, b: number) => `rgb(${clamp255(r)}, ${clamp255(g)}, ${clamp255(b)})`;

/** HSL as CSS writes it, from mathcore's h (deg), s, l (both 0..100). */
export function hslString(h: number, s: number, l: number): string {
  return `hsl(${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%)`;
}

export interface Shade { name: string; hex: string; r: number; g: number; b: number; }

/** Read the paint shades the user types — one a line, a name and a colour in any order:
 *  "Dusty Rose #C8A2A8", "Alabaster, #EDEAE0", "#fff Snow", "Sky rgb(135, 206, 235)". A line without
 *  a colour, or with only a colour, is skipped (a bare colour has no name to match against). */
export function parseShades(text: string): Shade[] {
  const out: Shade[] = [];
  const seen = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let rgb: [number, number, number] | null = null;
    let rest = line;
    // rgb(...) anywhere
    const mr = line.match(/rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/i);
    if (mr) {
      rgb = [+mr[1], +mr[2], +mr[3]];
      rest = (line.slice(0, mr.index) + line.slice(mr.index! + mr[0].length)).replace(/\)/g, " ");
    } else {
      // a hex token anywhere
      const mh = line.match(/#?\b([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/);
      if (mh) {
        const got = hexToRgb(mh[1]);
        if (got) { rgb = got; rest = line.slice(0, mh.index) + line.slice(mh.index! + mh[0].length); }
      }
    }
    if (!rgb) continue;
    const name = rest.replace(/[,:;\-\u2013\u2014]/g, " ").replace(/\s+/g, " ").trim();
    if (!name) continue; // a bare colour with no name
    const hex = rgbToHex(rgb[0], rgb[1], rgb[2]);
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, hex, r: rgb[0], g: rgb[1], b: rgb[2] });
  }
  return out;
}

/** "63% of the picture" etc. — a share 0..1 as a rounded percent, at least 1 % when non-zero. */
export function sharePct(count: number, total: number): number {
  if (total <= 0) return 0;
  const p = (count / total) * 100;
  return p > 0 && p < 1 ? 1 : Math.round(p);
}

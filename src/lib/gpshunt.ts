// GPS Treasure Hunt (potentials #239) — the reckoning, with no DOM (the unit suite runs it in Node). The organiser walks
// the ground marking a few spots, each with a clue; the whole hunt is encrypted into one link / QR (the Encrypted Share
// Link's USODIUM1 way — the cryptography is the tool's, libsodium.js in the crypto worker). Players load it, give the
// password, and are led to each spot in turn by "warmer / colder" and an arrow (geo.wasm's g_inverse); a spot's clue
// opens when they reach it. This file holds the hunt model, its JSON, the link's base64url payload, the closeness and
// "warmer / colder" words, and the Save / Load file. The distance / bearing / arrow are geo.wasm's + Back to My Spot's.
import { arrowAngle, compassPoint, fmtDistance, averageFixes, type Spot } from './backspot';
export { arrowAngle, compassPoint, fmtDistance, averageFixes, type Spot };

export interface HuntSpot {
  lat: number;
  lon: number;
  acc?: number | null; // the accuracy (m) of the fix it was marked from
  clue: string; // the clue that opens when the player reaches this spot
  name?: string; // an optional short name for the organiser's list ("the old oak")
}
export interface Hunt {
  title: string;
  spots: HuntSpot[];
}

/** Within this many metres a spot counts as found (GPS is fuzzy, and a hidden thing has some size — a touch more
 *  generous than Back to My Spot's 6 m, so a hunt does not feel stuck). */
export const FOUND_M = 12;
export const MAX_SPOTS = 50;
export const MAX_CLUE = 500;
export const MAX_TITLE = 80;
/** The encoded hunt is kept small enough to fit a scannable QR; past this the tab tells the organiser to share the link. */
export const QR_SAFE_BYTES = 1200;

// ---- closeness: a hunt shows a band, not exact metres, until the spot is found ----
export type Band = 'here' | 'burning' | 'hot' | 'warm' | 'cool' | 'cold';
export function closeness(m: number): Band {
  if (!(m > FOUND_M)) return 'here';
  if (m <= 25) return 'burning';
  if (m <= 75) return 'hot';
  if (m <= 200) return 'warm';
  if (m <= 600) return 'cool';
  return 'cold';
}
export const BAND_WORD: Record<Band, string> = {
  here: 'You found it!',
  burning: '🔥 Burning hot!',
  hot: 'Very hot',
  warm: 'Warm',
  cool: 'Cool',
  cold: 'Cold',
};

// ---- warmer / colder: the trend of the last two distances (a change under 2 m is "same") ----
export type Warmth = 'warmer' | 'colder' | 'same';
export function warmth(prev: number, cur: number): Warmth {
  const d = cur - prev;
  if (d < -2) return 'warmer';
  if (d > 2) return 'colder';
  return 'same';
}
export const WARMTH_WORD: Record<Warmth, string> = {
  warmer: 'Getting warmer…',
  colder: 'Getting colder…',
  same: '',
};

// ---- the hunt ⇄ a compact JSON (what gets encrypted into the link) ----
export function huntToJson(h: Hunt): string {
  return JSON.stringify({
    t: h.title,
    s: h.spots.map((sp) => {
      const o: any = { a: round6(sp.lat), o: round6(sp.lon), c: sp.clue };
      if (sp.name && sp.name.trim()) o.n = sp.name.trim().slice(0, 60);
      if (sp.acc != null && isFinite(sp.acc)) o.r = Math.round(sp.acc);
      return o;
    }),
  });
}
export function huntFromJson(text: string): { hunt: Hunt } | { problem: string } {
  let d: any;
  try { d = JSON.parse(text); } catch { return { problem: 'This is not a SuperUtils hunt (it is not readable).' }; }
  if (!d || typeof d !== 'object' || !Array.isArray(d.s)) return { problem: 'This is not a SuperUtils GPS treasure hunt.' };
  const spots: HuntSpot[] = [];
  for (const sp of d.s.slice(0, MAX_SPOTS)) {
    const lat = Number(sp?.a), lon = Number(sp?.o);
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    spots.push({
      lat, lon,
      acc: sp?.r != null && isFinite(Number(sp.r)) ? Number(sp.r) : null,
      clue: typeof sp?.c === 'string' ? sp.c.slice(0, MAX_CLUE) : '',
      name: typeof sp?.n === 'string' ? sp.n.slice(0, 60) : undefined,
    });
  }
  if (!spots.length) return { problem: 'The hunt has no spots.' };
  return { hunt: { title: typeof d.t === 'string' ? d.t.slice(0, MAX_TITLE) : '', spots } };
}

// ---- the link's #fragment: #/gpshunt?h=<base64url of the encrypted bytes> ----
export function b64urlEncode(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function b64urlDecode(s: string): Uint8Array | null {
  const t = s.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!t || /[^A-Za-z0-9+/]/.test(t) || t.length % 4 === 1) return null;
  try {
    const bin = atob(t + '='.repeat((4 - (t.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch { return null; }
}
/** What follows "h=" in a hash, a whole URL or a bare paste — up to the next parameter, space, quote or bracket; null
 *  when there is none. */
export function paramOf(text: string): string | null {
  if (!text) return null;
  const m = /[#?&]h=([^&\s"'“”‘’<>()[\]{}]*)/.exec(text);
  if (!m) return null;
  const v = m[1].replace(/[.,;:!?]+$/, '');
  try { return decodeURIComponent(v); } catch { return v; }
}

// ---- Save / Load the organiser's working file (plain JSON of our own — not the sealed link) ----
export function huntFile(h: Hunt): string {
  return JSON.stringify({ app: 'SuperUtils', kind: 'gps-treasure-hunt', format: 1, hunt: { title: h.title, spots: h.spots } }, null, 2);
}
export function readHuntFile(text: string): { hunt: Hunt } | { problem: string } {
  let d: any;
  try { d = JSON.parse(text); } catch { return { problem: 'That is not a hunt file (it is not readable JSON).' }; }
  if (!d || d.app !== 'SuperUtils' || d.kind !== 'gps-treasure-hunt') return { problem: 'That file is not a SuperUtils GPS treasure hunt.' };
  if (Number(d.format) > 1) return { problem: 'That hunt file was saved by a newer version of SuperUtils.' };
  const h = d.hunt;
  if (!h || !Array.isArray(h.spots)) return { problem: 'The hunt file holds no spots.' };
  const spots: HuntSpot[] = [];
  for (const sp of h.spots.slice(0, MAX_SPOTS)) {
    const lat = Number(sp?.lat), lon = Number(sp?.lon);
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    spots.push({
      lat, lon,
      acc: sp?.acc != null && isFinite(Number(sp.acc)) ? Number(sp.acc) : null,
      clue: typeof sp?.clue === 'string' ? sp.clue.slice(0, MAX_CLUE) : '',
      name: typeof sp?.name === 'string' ? sp.name.slice(0, 60) : undefined,
    });
  }
  if (!spots.length) return { problem: 'The hunt file has no usable spots.' };
  return { hunt: { title: typeof h.title === 'string' ? h.title.slice(0, MAX_TITLE) : '', spots } };
}

function round6(n: number): number { return Math.round(n * 1e6) / 1e6; }

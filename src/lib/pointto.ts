// Point to Any Place & Find Each Other (potentials #238) — the reckoning, no DOM (the unit suite runs it in Node). An
// arrow along the great circle to any place: a city by name, coordinates, a DIGIPIN or Plus Code, a map link, a photo's
// EXIF location, or a friend's "I am here" link. The distance and the bearing are geo.wasm's (g_inverse, the great
// circle on the WGS-84 ellipsoid); the halfway point is the midpoint it returns. This file turns a typed place into a
// target and gives the words; the compass (where to turn the arrow) reuses Back to My Spot's helpers.
import type { Geo } from '../wasm/geo';
import { readInput, resolveInput, findPlace, townText, coordText, type Places } from './digipin';
// Back to My Spot's link (#/<tab>?at=LAT,LON[&n=NAME], the fragment no server sees) and compass helpers, reused as they are.
import { arrowAngle, compassPoint, fmtDistance, encodeAt, parseAt, type Spot as LinkSpot } from './backspot';
export { arrowAngle, compassPoint, fmtDistance, encodeAt, parseAt };
export type { LinkSpot };

export interface Target {
  lat: number;
  lon: number;
  /** a short name for the place ("London", "28.612900, 77.229000", "7JWVJ675+HJ") */ label: string;
  /** how the text was read, in a sentence */ how: string;
  /** extra notes (a padded code, several towns of one name) */ notes: string[];
}

/** What a typed place is: coordinates, a DIGIPIN or Plus Code, a map link (all via the DIGIPIN tab's reader), else a
 *  city by name (its GeoNames point). `places` fetches the towns (only a city name or a short Plus Code needs them);
 *  `here` lets a short Plus Code be made whole near you. Returns the target, or a worded problem. */
export async function resolvePlace(
  text: string,
  geo: Geo,
  here: { lat: number; lon: number } | null,
  places: () => Promise<Places>,
): Promise<Target | { problem: string }> {
  const t = String(text ?? '').trim();
  if (!t) return { problem: 'Type a place — a city, coordinates, a DIGIPIN or Plus Code, or a map link.' };
  const inp = readInput(t, geo);
  // coordinates, a DIGIPIN, a Plus Code or a map link
  if (inp && inp.kind !== 'problem') {
    const s = await resolveInput(inp, geo, here, places);
    if (!('problem' in s)) {
      const label = s.kind === 'coords' ? coordText(s.lat, s.lon) : s.kind === 'digipin' ? (s.digipin || s.plus) : s.plus;
      return { lat: s.lat, lon: s.lon, label, how: s.read, notes: s.notes };
    }
    // a short Plus Code with no town near it, etc. — report it (do not fall through to a city search)
    return { problem: s.problem };
  }
  // a city by name
  let P: Places;
  try { P = await places(); } catch (e: any) { return { problem: `The list of places could not be fetched (${e?.message || e}). Type coordinates, a DIGIPIN or Plus Code, or a map link instead.` }; }
  const f = findPlace(P, t);
  if (f) {
    const notes = f.others ? [`${f.others + 1} places are named ${f.town.name}; the largest was taken. Add the country (${f.town.name}, ${P.countries[f.town.cc] ?? f.town.cc}) for another.`] : [];
    return { lat: f.town.lat, lon: f.town.lon, label: townText(P, f.town), how: `Read as a place: ${townText(P, f.town)}.`, notes };
  }
  return { problem: `Cannot find “${t.length > 60 ? t.slice(0, 60) + '…' : t}” — type a city (London, Mumbai), coordinates (28.6139, 77.2090), a DIGIPIN, a Plus Code, or a map link.` };
}

export interface Aim {
  /** metres along the great circle (WGS-84) */ metres: number;
  /** degrees clockwise from north, on leaving you and on arriving */ bearing: number; finalBearing: number;
  /** the 16-point compass name of the bearing */ point: string;
  /** the halfway point along the path */ mid: [number, number];
}

/** Where the target lies from you: the great-circle distance, bearing, compass point and the halfway point. */
export function aim(geo: Geo, here: { lat: number; lon: number }, lat: number, lon: number): Aim {
  const g = geo.inverse(here.lat, here.lon, lat, lon);
  return { metres: g.metres, bearing: g.bearing, finalBearing: g.finalBearing, point: compassPoint(g.bearing), mid: g.mid };
}

/** A distance for pointing at a far place: "820 km", "1,240 km", "140 m" close up. */
export function fmtRange(m: number): string {
  if (!isFinite(m) || m < 0) m = 0;
  if (m < 1000) return `${Math.round(m)} m`;
  if (m < 100000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000).toLocaleString('en-IN')} km`;
}

/** The line under the arrow: "London · NW (317°) · 6,710 km" (or, with no heading, the bearing to steer). */
export function pointLine(label: string, a: Aim): string {
  return `${label} · ${a.point} (${Math.round(a.bearing)}°) · ${fmtRange(a.metres)}`;
}

/** When you and the target are within this, you are there (the arrow would spin meaninglessly). */
export const THERE_M = 25;

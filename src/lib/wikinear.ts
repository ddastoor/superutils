// Wikipedia Around Me (potentials #233) — the reckoning, no DOM. The Wikipedia articles about places near you, how far
// and which way; tap one for its summary and a link. The data host is en.wikipedia.org (already approved — the Photo
// Dictionary and Wallpapers use it): MediaWiki's GeoSearch (list=geosearch) for the nearby pages and the REST summary
// (reused from src/lib/wikipedia.ts) for an article's extract. Only your coordinates and a title are sent; the answers
// are shown as plain text, no pictures fetched (the CSP's img-src stays 'self'). Wikipedia's text is CC BY-SA 4.0 — every
// article links to its page. The distance and bearing are geo.wasm's (shared), the compass word solarpanel's compass16.
import { compass16, fmtDeg } from './solarpanel';

export const GEO_MAX = 10000; // MediaWiki GeoSearch caps the radius at 10 km

/** The MediaWiki GeoSearch URL for the pages near a point (anonymous CORS via origin=*). */
export function geosearchUrl(lat: number, lon: number, radiusM: number, limit: number): string {
  const r = Math.max(10, Math.min(GEO_MAX, Math.round(radiusM)));
  const n = Math.max(1, Math.min(500, Math.round(limit)));
  const p = new URLSearchParams({
    action: 'query', list: 'geosearch', gscoord: `${lat}|${lon}`, gsradius: String(r),
    gslimit: String(n), gsprop: 'type|dim', format: 'json', origin: '*',
  });
  return `https://en.wikipedia.org/w/api.php?${p.toString()}`;
}

export interface Place { pageid: number; title: string; lat: number; lon: number }
/** The places from a GeoSearch answer: one per page with coordinates, deduplicated by page id, in the order returned
 *  (MediaWiki returns them nearest-first). */
export function readGeosearch(json: any): Place[] {
  const arr = json?.query?.geosearch;
  if (!Array.isArray(arr)) return [];
  const seen = new Set<number>(), out: Place[] = [];
  for (const g of arr) {
    const pageid = Number(g?.pageid), lat = Number(g?.lat), lon = Number(g?.lon);
    const title = typeof g?.title === 'string' ? g.title : '';
    if (!title || !isFinite(pageid) || !isFinite(lat) || !isFinite(lon) || seen.has(pageid)) continue;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    seen.add(pageid); out.push({ pageid, title, lat, lon });
  }
  return out;
}

export interface Near extends Place { metres: number; bearing: number }
/** The places with their distance and bearing from where you are, nearest first. `inverse` is geo.wasm's (injected so
 *  the unit suite can pass the real engine): (lat1, lon1, lat2, lon2) → { metres, bearing } (bearing 0 – 360 from north). */
export function withDistance(places: Place[], lat: number, lon: number, inverse: (a: number, b: number, c: number, d: number) => { metres: number; bearing: number }): Near[] {
  return places.map((p) => { const r = inverse(lat, lon, p.lat, p.lon); return { ...p, metres: r.metres, bearing: r.bearing }; })
    .sort((a, b) => a.metres - b.metres);
}

/** A distance in metres as words: "within 10 m", "320 m" (to 10 m under a kilometre), "1.2 km", "12 km". */
export function fmtDist(m: number): string {
  if (m < 10) return 'within 10 m';
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  if (m < 10000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000)} km`;
}
/** A bearing (degrees from north) as a compass word and degrees: "NE · 47°". */
export function fmtBearing(bearing: number): string { return `${compass16(bearing)} · ${fmtDeg(bearing)}`; }

export { compass16, fmtDeg };

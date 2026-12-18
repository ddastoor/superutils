// Back to My Spot (potentials #163) — the reckoning, with no DOM (the unit suite runs it in Node). You mark where you
// parked or pitched the tent; an arrow and the distance lead you back. The distance and the bearing to the spot are
// geo.wasm's (g_inverse, the Coordinates tab's geodesic); this file holds the spot, the kept-link encoding, the arrow
// angle (where to point, given the phone's heading) and the words.

export interface Spot {
  lat: number;
  lon: number;
  acc?: number | null; // the accuracy (metres) of the fix the spot was marked from
  name?: string;
  t?: number; // when it was marked (ms)
}

// ---- the kept link: #/backspot?at=LAT,LON[&n=NAME] (the fragment, which browsers never send to a server) ----
export function encodeAt(spot: Spot): string {
  const at = `${spot.lat.toFixed(6)},${spot.lon.toFixed(6)}`;
  let s = `at=${at}`;
  if (spot.name && spot.name.trim()) s += `&n=${encodeURIComponent(spot.name.trim().slice(0, 40))}`;
  return s;
}

// Read the spot from a hash ("#/backspot?at=…") or a bare query ("at=…"); null when there is none or it is out of range.
export function parseAt(s: string): Spot | null {
  if (!s) return null;
  const q = s.includes('?') ? s.slice(s.indexOf('?') + 1) : s;
  const m = /(?:^|[&])at=([^&]+)/.exec(q);
  if (!m) return null;
  const raw = decodeURIComponent(m[1]).trim();
  const parts = raw.split(/\s*,\s*/);
  if (parts.length !== 2) return null;
  const lat = Number(parts[0]), lon = Number(parts[1]);
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const nm = /(?:^|[&])n=([^&]+)/.exec(q);
  const spot: Spot = { lat, lon };
  if (nm) { try { spot.name = decodeURIComponent(nm[1]).slice(0, 40); } catch { /* ignore a bad escape */ } }
  return spot;
}

// Where to point the arrow: the spot is at bearing B from north; the phone's top points at heading H from north; so the
// arrow (which points up the screen by default) is turned by (B − H) clockwise to aim at the spot. 0…360.
export function arrowAngle(bearingToSpot: number, heading: number): number {
  return ((bearingToSpot - heading) % 360 + 360) % 360;
}

const POINTS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
// The 16-point compass name of a bearing (0 = N).
export function compassPoint(bearing: number): string {
  const b = ((bearing % 360) + 360) % 360;
  return POINTS16[Math.round(b / 22.5) % 16];
}

// A distance in metres: "4 m" / "120 m" below a kilometre, else "1.20 km".
export function fmtDistance(m: number): string {
  if (!isFinite(m) || m < 0) m = 0;
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(2)} km`;
}

// Within this many metres, you are at the spot (GPS can seldom do better; the arrow spins meaninglessly closer in).
export const HERE_M = 6;
export function atSpot(m: number): boolean { return m <= HERE_M; }

// Average several fixes into one spot, weighting each by 1/accuracy² (a sharper fix counts more). Returns the weighted
// mean position and the accuracy of the best fix (the spot is at least that good). Small angles near one point, so a
// plain weighted mean of lat/lon is right to well under a metre.
export function averageFixes(fixes: Array<{ lat: number; lon: number; acc?: number | null }>): Spot | null {
  if (!fixes.length) return null;
  let wsum = 0, lat = 0, lon = 0, best = Infinity;
  for (const f of fixes) {
    const a = f.acc != null && f.acc > 0 ? f.acc : 20;
    const w = 1 / (a * a);
    wsum += w; lat += f.lat * w; lon += f.lon * w;
    best = Math.min(best, a);
  }
  if (wsum === 0) return null;
  return { lat: lat / wsum, lon: lon / wsum, acc: isFinite(best) ? best : null };
}

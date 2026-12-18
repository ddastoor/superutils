// Location Test (potentials #246) — the reckoning, with no DOM (the unit suite runs it in Node). How good the phone's
// (or a computer's Wi-Fi) location is right now: the accuracy as it settles, each fix as a dot round the fixes' own
// centre, the time to the first fix, whether it is precise or only approximate, and the speed, heading and height as
// the device reports them. Everything is on the device; nothing is sent.
import { compassPoint } from './backspot';

export interface LocFix {
  lat: number;
  lon: number;
  acc: number; // the position's accuracy, metres (the Geolocation API's `accuracy`, a 95 % radius)
  t: number; // the fix's timestamp, ms
  alt?: number | null; // altitude above the WGS-84 ellipsoid, metres
  altAcc?: number | null; // its accuracy, metres
  speed?: number | null; // metres per second, where the device gives it
  heading?: number | null; // degrees clockwise from true north, where the device gives it
}

const R = 6371008.8; // the earth's mean radius, metres (the same as the Coordinates tab's great-circle)

// East/north metres of a point from a centre — a flat local frame, right to well under a metre over the few metres a
// GPS wanders. Used to plot each fix as a dot round the centre, and to measure how far the point jumps.
export function project(lat: number, lon: number, cLat: number, cLon: number): { east: number; north: number } {
  const rad = Math.PI / 180;
  return { east: (lon - cLon) * rad * R * Math.cos(cLat * rad), north: (lat - cLat) * rad * R };
}

export interface LocSummary {
  n: number;
  centreLat: number;
  centreLon: number; // the plain mean of the fixes (where the dots cluster)
  lastAcc: number;
  bestAcc: number;
  worstAcc: number;
  spreadM: number; // the farthest any fix lies from the centre (how much the point jumps around)
}

// Summarise the fixes gathered so far: their centre, the best/worst/last accuracy and how far they spread.
export function summarise(fixes: LocFix[]): LocSummary | null {
  if (!fixes.length) return null;
  let sLat = 0, sLon = 0;
  for (const f of fixes) { sLat += f.lat; sLon += f.lon; }
  const cLat = sLat / fixes.length, cLon = sLon / fixes.length;
  let best = Infinity, worst = 0, spread = 0;
  for (const f of fixes) {
    const a = isFinite(f.acc) && f.acc > 0 ? f.acc : NaN;
    if (isFinite(a)) { best = Math.min(best, a); worst = Math.max(worst, a); }
    const p = project(f.lat, f.lon, cLat, cLon);
    spread = Math.max(spread, Math.hypot(p.east, p.north));
  }
  const last = fixes[fixes.length - 1].acc;
  return { n: fixes.length, centreLat: cLat, centreLon: cLon, lastAcc: last, bestAcc: isFinite(best) ? best : last, worstAcc: worst || (isFinite(last) ? last : 0), spreadM: spread };
}

// How good a single accuracy reading is. The iOS "Precise Location" toggle (and a Wi-Fi-only fix) give a coarse radius;
// a GPS fix gives a few metres. The thresholds are a heuristic the tab words plainly.
export type AccClass = 'precise' | 'good' | 'rough' | 'approximate';
export function accClass(acc: number): AccClass {
  if (!isFinite(acc) || acc <= 0) return 'approximate';
  if (acc <= 20) return 'precise';
  if (acc <= 65) return 'good';
  if (acc <= 500) return 'rough';
  return 'approximate';
}
export function accWords(c: AccClass): string {
  switch (c) {
    case 'precise': return 'Precise — a GPS fix.';
    case 'good': return 'Good — a GPS fix, still settling.';
    case 'rough': return 'Rough — Wi-Fi or cell towers, not GPS.';
    case 'approximate': return 'Approximate only — precise location may be switched off.';
  }
}

// A step (metres) for the scatter's scale rings, so about two or three fit inside the radius shown. A few operations,
// no loop over data — TS by §7.
export function ringStep(maxR: number): number {
  if (!isFinite(maxR) || maxR <= 0) return 1;
  const raw = maxR / 3;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}

export function fmtAcc(m: number): string {
  if (!isFinite(m) || m < 0) return '—';
  if (m < 1000) return `± ${Math.round(m)} m`;
  return `± ${(m / 1000).toFixed(1)} km`;
}
export function fmtMetres(m: number): string {
  if (!isFinite(m) || m < 0) return '—';
  if (m < 1000) return `${m < 10 ? m.toFixed(1) : Math.round(m)} m`;
  return `${(m / 1000).toFixed(2)} km`;
}
export function fmtCoord(lat: number, lon: number): string {
  if (!isFinite(lat) || !isFinite(lon)) return '—';
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}
export function fmtSpeed(mps?: number | null): string {
  if (mps == null || !isFinite(mps) || mps < 0) return '—';
  const kmh = mps * 3.6;
  return `${kmh < 10 ? kmh.toFixed(1) : Math.round(kmh)} km/h`;
}
export function fmtHeading(deg?: number | null): string {
  if (deg == null || !isFinite(deg) || deg < 0) return '—';
  const n = ((deg % 360) + 360) % 360;
  return `${Math.round(n) % 360}° ${compassPoint(deg)}`;
}
export function fmtAlt(m?: number | null, accM?: number | null): string {
  if (m == null || !isFinite(m)) return '—';
  const base = `${Math.round(m)} m`;
  return accM != null && isFinite(accM) ? `${base} (± ${Math.round(accM)} m)` : base;
}
export function fmtTtff(ms: number | null): string {
  if (ms == null || !isFinite(ms) || ms < 0) return '—';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

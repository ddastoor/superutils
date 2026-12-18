// GPS Speedometer & Trip Meter (potentials #162) — the reckoning, with no DOM, so the unit suite runs it in Node.
// A fix is one reading of the phone's Geolocation API. The speed shown is the GPS's own where it gives one
// (navigator doppler — the `speed` field), else worked out from the ground the phone covered between two fixes
// (haversine) over the time between them. The trip meter adds up the ground covered while moving, the top speed and
// the time spent moving. Jitter while the phone stands still (the position wanders a few metres on its own) is kept
// out by two gates: a segment adds to the trip only when the phone was clearly moving (faster than a slow walk) AND
// it covered more ground than the fix's own uncertainty (its accuracy radius) — a wander smaller than the GPS could
// even measure is not movement. A wild jump (a GPS glitch) is left out of the distance and the top speed. (The cost:
// a slow walk with a poor fix may be under-counted — this is a vehicle speedometer, and the tab says so.)

export interface Fix {
  lat: number;
  lon: number;
  t: number; // milliseconds (the fix's own timestamp)
  speed?: number | null; // metres per second, where the GPS gives it (−1 / null where it does not)
  accuracy?: number; // metres (the position's 95 % radius)
}

export interface TripState {
  distM: number; // ground covered while moving, metres
  topMps: number; // the fastest the phone went, metres per second
  movingMs: number; // time spent moving, milliseconds
  elapsedMs: number; // time from the first fix to the last, milliseconds
  points: number; // fixes taken in
  startT: number | null; // the first fix's time
  lastFix: Fix | null;
}

// A slow walk is about 1.1 m/s; below this the phone is taken to be standing still (its position only wanders).
export const MOVING_MPS = 0.5;
// Faster than any car on a road: a reading this high is a GPS glitch, left out of the distance and the top speed.
export const GLITCH_MPS = 139; // 500 km/h

const R = 6371008.8; // the earth's mean radius, metres (the same as the Coordinates tab's great-circle)

export function newTrip(): TripState {
  return { distM: 0, topMps: 0, movingMs: 0, elapsedMs: 0, points: 0, startT: null, lastFix: null };
}

// Metres between two points over the sphere (the haversine formula). A per-fix formula, not a loop — TS by §7.
export function haversine(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export interface FixResult {
  state: TripState;
  speedMps: number; // the speed to show now (0 when standing still or waiting for the first fix)
  segMps: number; // the speed over the last segment (from the ground covered), before the moving gate
  moving: boolean;
  glitch: boolean; // the segment was a wild jump and was left out
}

// Takes one fix into the trip. Returns a NEW state (the old one is left as it was) and the speed to show.
export function addFix(prev: TripState, fix: Fix): FixResult {
  const state: TripState = { ...prev, lastFix: fix, points: prev.points + 1 };
  if (state.startT == null) state.startT = fix.t;
  const doppler = fix.speed != null && fix.speed >= 0 ? fix.speed : null;

  // The first fix of a trip: nothing to measure a segment against.
  if (!prev.lastFix) {
    const speedMps = doppler ?? 0;
    return { state, speedMps, segMps: 0, moving: false, glitch: false };
  }

  const dtMs = fix.t - prev.lastFix.t;
  state.elapsedMs = state.startT != null ? fix.t - state.startT : prev.elapsedMs;
  // A duplicate or out-of-order timestamp: no segment (keep the trip as it was, advance the position).
  if (dtMs <= 0) {
    const speedMps = doppler ?? 0;
    return { state, speedMps, segMps: 0, moving: false, glitch: false };
  }

  const seg = haversine(prev.lastFix.lat, prev.lastFix.lon, fix.lat, fix.lon);
  const segMps = seg / (dtMs / 1000);
  const speedMps = doppler ?? segMps;
  const glitch = segMps > GLITCH_MPS; // a wild jump: left out of the distance and the top speed

  if (!glitch) {
    const accGate = Math.max(fix.accuracy ?? 0, 0); // the move must clear the fix's own uncertainty
    const moving = speedMps >= MOVING_MPS && seg >= accGate;
    if (moving) {
      state.distM = prev.distM + seg;
      state.movingMs = prev.movingMs + dtMs;
      state.topMps = Math.max(prev.topMps, speedMps); // the fastest the phone clearly went
    }
    return { state, speedMps: moving ? speedMps : 0, segMps, moving, glitch: false };
  }
  // A glitch: show nothing, add nothing; the next fix measures from here.
  return { state, speedMps: 0, segMps, moving: false, glitch: true };
}

// Average speed while moving, metres per second (0 before any moving time).
export function avgMovingMps(s: TripState): number {
  return s.movingMs > 0 ? s.distM / (s.movingMs / 1000) : 0;
}

export const kmh = (mps: number): number => mps * 3.6;
export const mph = (mps: number): number => mps * 2.2369362920544; // 1 m/s = 3600/1609.344 mph

// A speed as a short string in the unit (whole numbers under 10 get one decimal, as a car's speedometer does not).
export function fmtSpeed(mps: number, unit: 'kmh' | 'mph'): string {
  const v = unit === 'kmh' ? kmh(mps) : mph(mps);
  if (!isFinite(v) || v < 0) return '0';
  return v < 10 ? v.toFixed(1) : Math.round(v).toString();
}

// A distance in metres as "m" below a kilometre, else "km" to two decimals.
export function fmtDist(m: number): string {
  if (!isFinite(m) || m < 0) m = 0;
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(2)} km`;
}

// A length of time as "1 h 05 min", "5 min 20 s" or "20 s".
export function fmtDur(ms: number): string {
  if (!isFinite(ms) || ms < 0) ms = 0;
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min ${String(s).padStart(2, '0')} s`;
  return `${s} s`;
}

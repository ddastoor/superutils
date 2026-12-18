// Walk, Run & Ride Tracker (potentials #229) — the reckoning, with no DOM, so the unit suite runs it in Node.
// A walk / run / ride / trek is recorded from the phone's Geolocation API while the screen is on. The raw fixes
// wander a few metres, so each is smoothed by a small GPS Kalman filter (position + a variance in metres², the
// process noise a speed in m/s — the widely-used "constant position" GPS smoother); then the distance between
// smoothed points is the geodesic one (geo.wasm's g_inverse, injected — exact on the ellipsoid; haversine in the
// unit suite), the moving time and the climb are tallied, and a split is emitted at every kilometre. The route is
// drawn, exported as GPX / KML / CSV, and a day's trips as Excel. Everything is on the device; nothing is sent.
import { haversine, MOVING_MPS, GLITCH_MPS, kmh, mph, fmtDist, fmtDur } from './speedo';

export { haversine, MOVING_MPS, GLITCH_MPS, kmh, mph, fmtDist, fmtDur };

export type DistFn = (aLat: number, aLon: number, bLat: number, bLon: number) => number;

// ---- the Kalman smoother (per-fix arithmetic — TS by §7, like the haversine and the trip gates it sits beside;
// the one real computation of this tab, the geodesic distance, is geo.wasm's) ----
// A constant-velocity Kalman filter, run independently on the east and north axes in a local metre frame around the
// first fix. The state carries a velocity, so the estimate follows a moving walker without lagging a straight line
// (a constant-position filter would lag and undercount). The measurement variance is the fix's own accuracy²; the
// process noise is an acceleration σ (m/s²) — how sharply the true motion can change. A sharp fix (small accuracy)
// is trusted, a poor one barely moves the estimate.
const M_PER_DEG = 111319.4907932736; // metres per degree of latitude (and of longitude at the equator)
export const SIGMA_A = 0.25; // process acceleration noise, m/s² — a steady walk/run/ride; small = stiffer, smoother
const V0 = 5; // initial velocity-uncertainty σ, m/s

interface Axis { x: number; v: number; p00: number; p01: number; p10: number; p11: number }
export interface SmoothState { set: boolean; refLat: number; refLon: number; cosRef: number; east: Axis; north: Axis; lat: number; lon: number }

export function newSmoother(): SmoothState {
  const z = (): Axis => ({ x: 0, v: 0, p00: 0, p01: 0, p10: 0, p11: 0 });
  return { set: false, refLat: 0, refLon: 0, cosRef: 1, east: z(), north: z(), lat: 0, lon: 0 };
}

// one constant-velocity Kalman step on one axis (returns a NEW axis). z = measured position (m), r = measurement
// variance (m²), dt = seconds, qa2 = σa² (process acceleration variance).
function stepAxis(a: Axis, z: number, r: number, dt: number, qa2: number): Axis {
  // predict
  let x = a.x + a.v * dt, v = a.v;
  const dt2 = dt * dt, dt3 = dt2 * dt, dt4 = dt2 * dt2;
  const q00 = qa2 * dt4 / 4, q01 = qa2 * dt3 / 2, q11 = qa2 * dt2;
  let p00 = a.p00 + dt * (a.p10 + a.p01) + dt2 * a.p11 + q00;
  let p01 = a.p01 + dt * a.p11 + q01;
  let p10 = a.p10 + dt * a.p11 + q01;
  let p11 = a.p11 + q11;
  // update with the position measurement (H = [1, 0])
  const s = p00 + r, k0 = p00 / s, k1 = p10 / s, y = z - x;
  x += k0 * y; v += k1 * y;
  const n00 = (1 - k0) * p00, n01 = (1 - k0) * p01, n10 = p10 - k1 * p00, n11 = p11 - k1 * p01;
  return { x, v, p00: n00, p01: n01, p10: n10, p11: n11 };
}

// One Kalman step on a fix. `acc` is the fix's accuracy (metres), `dtSec` the time since the last fix. Returns a NEW
// state whose `lat`/`lon` are the smoothed position.
export function smooth(prev: SmoothState, lat: number, lon: number, acc: number, dtSec: number, sigmaA = SIGMA_A): SmoothState {
  const a = acc > 0 ? acc : 20, r = a * a;
  if (!prev.set) {
    const cosRef = Math.cos(lat * Math.PI / 180) || 1e-6;
    const seed = (): Axis => ({ x: 0, v: 0, p00: r, p01: 0, p10: 0, p11: V0 * V0 });
    return { set: true, refLat: lat, refLon: lon, cosRef, east: seed(), north: seed(), lat, lon };
  }
  const dt = Math.max(1e-3, dtSec), qa2 = sigmaA * sigmaA;
  const e = (lon - prev.refLon) * M_PER_DEG * prev.cosRef;
  const n = (lat - prev.refLat) * M_PER_DEG;
  const east = stepAxis(prev.east, e, r, dt, qa2);
  const north = stepAxis(prev.north, n, r, dt, qa2);
  const outLat = prev.refLat + north.x / M_PER_DEG;
  const outLon = prev.refLon + east.x / (M_PER_DEG * prev.cosRef);
  return { ...prev, east, north, lat: outLat, lon: outLon };
}

// ---- the track ----
export interface RawFix { lat: number; lon: number; alt?: number | null; acc?: number | null; t: number }
export interface TrackPoint { lat: number; lon: number; alt: number | null; acc: number; t: number }
export interface Split { km: number; elapsedMs: number; paceMsPerKm: number } // a whole-kilometre mark

export interface TrackState {
  points: TrackPoint[]; // the smoothed route (every fix, for the drawn line)
  distM: number;        // ground covered while moving, metres
  movingMs: number;     // time spent moving
  elapsedMs: number;    // from the first fix to the last
  climbM: number;       // total ascent (positive altitude changes, past a hysteresis)
  splits: Split[];
  startT: number | null;
  smoother: SmoothState;
  lastRawT: number | null; // the previous raw fix's time (for dt)
  altRef: number | null;   // the altitude the climb was last committed at (hysteresis)
  // the last point that counted toward the distance (distance is accumulated by significant displacement, so GPS
  // jitter — which the filter keeps within a few metres — never inflates the total)
  anchorLat: number | null; anchorLon: number | null; anchorT: number;
}

export const CLIMB_HYST_M = 3; // ignore altitude wobble smaller than this before counting a climb
export const MOVE_FLOOR_M = 6; // only a smoothed move of at least this (or 1.5 × the accuracy) counts toward distance

export function newTrack(): TrackState {
  return { points: [], distM: 0, movingMs: 0, elapsedMs: 0, climbM: 0, splits: [], startT: null, smoother: newSmoother(), lastRawT: null, altRef: null, anchorLat: null, anchorLon: null, anchorT: 0 };
}

export interface TrackFixResult { state: TrackState; moving: boolean; glitch: boolean; newSplits: Split[] }

// Take one raw fix into the track. Returns a NEW state, whether the phone was moving, whether the fix was a glitch
// (left out), and the splits crossed by this fix (so the tab can say them aloud). `dist` is injected (geo.wasm's
// g_inverse in the tab, haversine in the unit suite). Distance is accumulated by SIGNIFICANT DISPLACEMENT: a leg is
// counted only once the smoothed point has moved a real distance (≥ MOVE_FLOOR, or 0.6 × the fix accuracy) from the
// last counted anchor, and only when that move was at walking pace or faster — so a standing phone's jitter (which
// the filter already keeps within a few metres) adds nothing, and a pause is not counted as moving time.
export function addTrackFix(prev: TrackState, fix: RawFix, dist: DistFn = haversine, sigmaA = SIGMA_A): TrackFixResult {
  if (!isFinite(fix.lat) || !isFinite(fix.lon)) return { state: prev, moving: false, glitch: false, newSplits: [] };
  const acc = fix.acc != null && fix.acc > 0 ? fix.acc : 20;
  const dtSec = prev.lastRawT != null ? (fix.t - prev.lastRawT) / 1000 : 0;
  const sm = smooth(prev.smoother, fix.lat, fix.lon, acc, dtSec, sigmaA);
  const pt: TrackPoint = { lat: sm.lat, lon: sm.lon, alt: fix.alt != null && isFinite(fix.alt) ? fix.alt : null, acc, t: fix.t };

  const state: TrackState = { ...prev, smoother: sm, lastRawT: fix.t, points: prev.points.concat(pt), splits: prev.splits };
  if (state.startT == null) state.startT = fix.t;
  state.elapsedMs = fix.t - (state.startT ?? fix.t);

  const last = prev.points[prev.points.length - 1];
  if (!last || prev.anchorLat == null || prev.anchorLon == null) { // the first fix: set the anchor, nothing to measure yet
    state.anchorLat = sm.lat; state.anchorLon = sm.lon; state.anchorT = fix.t;
    return { state, moving: false, glitch: false, newSplits: [] };
  }

  const dtMs = fix.t - last.t;
  if (dtMs <= 0) return { state, moving: false, glitch: false, newSplits: [] }; // duplicate / out-of-order

  // a wild jump between consecutive fixes is a GPS glitch: ignore it (the point is still drawn), keep the anchor
  const segMps = dist(last.lat, last.lon, sm.lat, sm.lon) / (dtMs / 1000);
  if (segMps > GLITCH_MPS) return { state, moving: false, glitch: true, newSplits: [] };

  const dAnchor = dist(prev.anchorLat, prev.anchorLon, sm.lat, sm.lon);
  const floor = Math.max(MOVE_FLOOR_M, 1.5 * acc); // clearly beyond the fix's own noise, so jitter never counts
  const newSplits: Split[] = [];
  let moving = false;
  if (dAnchor >= floor) {
    const dtAnchorMs = fix.t - prev.anchorT;
    const impliedMps = dtAnchorMs > 0 ? dAnchor / (dtAnchorMs / 1000) : 0;
    if (impliedMps >= MOVING_MPS && impliedMps <= GLITCH_MPS) { // a real move at walking pace or faster
      moving = true;
      const beforeKm = Math.floor(prev.distM / 1000);
      state.distM = prev.distM + dAnchor;
      state.movingMs = prev.movingMs + dtAnchorMs;
      const afterKm = Math.floor(state.distM / 1000);
      if (pt.alt != null) { // climb, with hysteresis against altitude noise
        if (state.altRef == null) state.altRef = pt.alt;
        else if (pt.alt > state.altRef + CLIMB_HYST_M) { state.climbM = prev.climbM + (pt.alt - state.altRef); state.altRef = pt.alt; }
        else if (pt.alt < state.altRef - CLIMB_HYST_M) { state.altRef = pt.alt; }
      }
      for (let km = beforeKm + 1; km <= afterKm; km++) {
        const pace = state.distM > 0 ? state.movingMs / (state.distM / 1000) : 0;
        newSplits.push({ km, elapsedMs: state.movingMs, paceMsPerKm: pace });
      }
      if (newSplits.length) state.splits = prev.splits.concat(newSplits);
    }
    // whether or not it counted (a slow drift past the floor does not), the anchor advances so the same ground is
    // never measured twice
    state.anchorLat = sm.lat; state.anchorLon = sm.lon; state.anchorT = fix.t;
  }
  return { state, moving, glitch: false, newSplits };
}

export interface TrackSummary { distM: number; movingMs: number; elapsedMs: number; climbM: number; paceMsPerKm: number; avgMps: number }
export function summary(s: TrackState): TrackSummary {
  const km = s.distM / 1000;
  const paceMsPerKm = km > 0 && s.movingMs > 0 ? s.movingMs / km : 0;
  const avgMps = s.movingMs > 0 ? s.distM / (s.movingMs / 1000) : 0;
  return { distM: s.distM, movingMs: s.movingMs, elapsedMs: s.elapsedMs, climbM: s.climbM, paceMsPerKm, avgMps };
}

// ---- Follow it back: aim the walker back along the route they came ----
// The target is the recorded point nearest to where they are now, stepped one towards the start; the bearing to it
// and the distance remaining to the start (summed along the route) are returned. `bearing`/`dist` are injected.
export interface BackResult { bearing: number; remainingM: number; atStart: boolean }
export function followBack(points: TrackPoint[], hereLat: number, hereLon: number, dist: DistFn, bearing: (aLat: number, aLon: number, bLat: number, bLon: number) => number): BackResult | null {
  if (points.length < 2) return null;
  // nearest recorded point to here
  let ni = 0, nd = Infinity;
  for (let i = 0; i < points.length; i++) { const d = dist(hereLat, hereLon, points[i].lat, points[i].lon); if (d < nd) { nd = d; ni = i; } }
  const atStart = ni === 0 && nd < 10;
  const target = points[Math.max(0, ni - 1)]; // one step back towards the start
  let remaining = dist(hereLat, hereLon, target.lat, target.lon);
  for (let i = ni - 1; i >= 1; i--) remaining += dist(points[i].lat, points[i].lon, points[i - 1].lat, points[i - 1].lon);
  return { bearing: bearing(hereLat, hereLon, target.lat, target.lon), remainingM: remaining, atStart };
}

// ---- ghost runner: where a reference track puts you at the current moving time ----
// The ghost's distance along the loaded route at `elapsedMs` (interpolated by the route's own timestamps); the delta
// is you minus the ghost, in metres (positive = you are ahead) and the seconds that gap is worth at the ghost's pace.
export interface GhostResult { ghostDistM: number; aheadM: number; aheadSec: number }
export function ghostDelta(ref: TrackPoint[], elapsedMs: number, myDistM: number, dist: DistFn): GhostResult | null {
  if (ref.length < 2 || ref[0].t == null) return null;
  const t0 = ref[0].t;
  // cumulative distance and time along the reference
  let cum = 0, ghostDist = 0;
  for (let i = 1; i < ref.length; i++) {
    const segT0 = ref[i - 1].t - t0, segT1 = ref[i].t - t0;
    const seg = dist(ref[i - 1].lat, ref[i - 1].lon, ref[i].lat, ref[i].lon);
    if (elapsedMs <= segT0) { ghostDist = cum; break; }
    if (elapsedMs >= segT1) { cum += seg; ghostDist = cum; continue; }
    const f = segT1 > segT0 ? (elapsedMs - segT0) / (segT1 - segT0) : 0;
    ghostDist = cum + seg * f; break;
  }
  const aheadM = myDistM - ghostDist;
  // the ghost's pace right now (m/s) → the seconds that lead is worth
  const totalT = (ref[ref.length - 1].t - t0) / 1000;
  let totalD = 0; for (let i = 1; i < ref.length; i++) totalD += dist(ref[i - 1].lat, ref[i - 1].lon, ref[i].lat, ref[i].lon);
  const ghostMps = totalT > 0 ? totalD / totalT : 0;
  return { ghostDistM: ghostDist, aheadM, aheadSec: ghostMps > 0 ? aheadM / ghostMps : 0 };
}

// ---- exports ----
const xmlEsc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const csvCell = (s: string): string => (/[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
const iso = (t: number): string => { const d = new Date(t); return isFinite(d.getTime()) ? d.toISOString() : ''; };
const coord = (x: number): string => x.toFixed(7);

// GPX 1.1 — a single track of one segment of <trkpt>s (what Strava, Garmin, OsmAnd and komoot read).
export function trackGpx(points: TrackPoint[], name = 'Activity'): string {
  const pts = points.map((p) => {
    let s = `      <trkpt lat="${coord(p.lat)}" lon="${coord(p.lon)}">`;
    if (p.alt != null) s += `<ele>${p.alt.toFixed(1)}</ele>`;
    const time = iso(p.t); if (time) s += `<time>${time}</time>`;
    s += `</trkpt>`;
    return s;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SuperUtils" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk>\n    <name>${xmlEsc(name)}</name>\n    <trkseg>\n${pts}\n    </trkseg>\n  </trk>\n</gpx>\n`;
}

// KML — the route as one <LineString> (coordinates lon,lat[,alt]).
export function trackKml(points: TrackPoint[], name = 'Activity'): string {
  const coords = points.map((p) => `${coord(p.lon)},${coord(p.lat)}${p.alt != null ? ',' + p.alt.toFixed(1) : ''}`).join(' ');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n  <name>${xmlEsc(name)}</name>\n  <Placemark>\n    <name>${xmlEsc(name)}</name>\n    <LineString><tessellate>1</tessellate><coordinates>${coords}</coordinates></LineString>\n  </Placemark>\n</Document>\n</kml>\n`;
}

export const CSV_HEADER = ['Latitude', 'Longitude', 'Altitude (m)', 'Accuracy (m)', 'Time'];
export function trackCsv(points: TrackPoint[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const p of points) lines.push([coord(p.lat), coord(p.lon), p.alt != null ? p.alt.toFixed(1) : '', String(Math.round(p.acc)), iso(p.t)].join(','));
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

// A day's saved trips → rows for sheet.wasm's xlsx writer (a travel claim). Distance, moving time, pace and climb are
// real numbers; the rest text.
export interface Trip { name: string; type: string; distM: number; movingMs: number; elapsedMs: number; climbM: number; startT: number }
export const TRIPS_HEADER = ['Activity', 'Type', 'Distance (km)', 'Moving time', 'Pace (min/km)', 'Climb (m)', 'Started'];
export function tripsSheetRows(trips: Trip[]): Array<Array<string | { num: number }>> {
  const rows: Array<Array<string | { num: number }>> = [TRIPS_HEADER.slice()];
  for (const t of trips) {
    const km = t.distM / 1000;
    const pace = km > 0 && t.movingMs > 0 ? t.movingMs / km : 0;
    rows.push([t.name, t.type, { num: +km.toFixed(3) }, fmtDur(t.movingMs), fmtPace(pace), { num: Math.round(t.climbM) }, iso(t.startT)]);
  }
  return rows;
}

// ---- a GPX loaded to follow / race (a light parser, no DOM, so the unit suite runs it) ----
export function parseGpxTrack(xml: string): TrackPoint[] {
  const out: TrackPoint[] = [];
  const re = /<(?:trkpt|rtept|wpt)\b[^>]*?\blat\s*=\s*"([^"]+)"[^>]*?\blon\s*=\s*"([^"]+)"[^>]*?>([\s\S]*?)<\/(?:trkpt|rtept|wpt)>|<(?:trkpt|rtept|wpt)\b[^>]*?\blat\s*=\s*"([^"]+)"[^>]*?\blon\s*=\s*"([^"]+)"[^>]*?\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const lat = parseFloat(m[1] ?? m[4]), lon = parseFloat(m[2] ?? m[5]);
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const body = m[3] ?? '';
    const ele = /<ele>\s*([-\d.]+)\s*<\/ele>/.exec(body);
    const time = /<time>\s*([^<]+?)\s*<\/time>/.exec(body);
    const t = time ? Date.parse(time[1]) : NaN;
    out.push({ lat, lon, alt: ele ? parseFloat(ele[1]) : null, acc: 0, t: isFinite(t) ? t : 0 });
  }
  return out;
}

// ---- wording ----
export function fmtPace(msPerKm: number): string {
  if (!isFinite(msPerKm) || msPerKm <= 0) return '—';
  const total = Math.round(msPerKm / 1000); // seconds per km
  const m = Math.floor(total / 60), s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
// The whole number of metres climbed, or a kilometre figure above 1,000 m.
export function fmtClimb(m: number): string {
  if (!isFinite(m) || m < 0) m = 0;
  return `${Math.round(m)} m`;
}
// Said aloud at each kilometre, e.g. "Kilometre 3. 6 minutes 12 per kilometre."
export function splitSpeech(sp: Split): string {
  const total = Math.round(sp.paceMsPerKm / 1000);
  const m = Math.floor(total / 60), s = total % 60;
  const pace = m > 0 ? `${m} minute${m === 1 ? '' : 's'} ${s} per kilometre` : `${s} seconds per kilometre`;
  return `Kilometre ${sp.km}. ${pace}.`;
}

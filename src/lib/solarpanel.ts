// Solar Panel Helper (potentials #165) — the reckoning, no DOM (the unit suite runs it over the real mathcore). The best
// fixed tilt and direction for a solar panel where you are, how far a panel you lay the phone on is off that, and the
// sun's path over the day. The sun's position is mathcore's m_sun_pos (NOAA, in the wasm engine); here is the panel
// geometry (a dot product per sample — §7), the standard tilt rules, and a clear-sky optimum found by sampling the year.

/** Just the piece of mathcore this file needs (so the unit suite can pass the real engine). */
export interface SunPosEngine {
  sunPos(y: number, mo: number, d: number, minute: number, lat: number, lon: number): { azimuth: number; elevation: number };
}

const R = Math.PI / 180;
const clampTilt = (t: number) => Math.max(0, Math.min(90, t));

/** The compass azimuth a fixed panel should face to catch the most sun: the equator — due south (180°) in the northern
 *  hemisphere, due north (0°) in the southern. (On the equator either works; south is returned.) */
export function equatorAzimuth(lat: number): number { return lat < 0 ? 0 : 180; }

/** The rule-of-thumb best tilt for a year-round fixed panel: about the latitude's magnitude (facing the equator). */
export function ruleTilt(lat: number): number { return clampTilt(Math.abs(lat)); }

/** The common seasonal tilt guidance: steeper in winter (|lat| + 15), shallower in summer (|lat| − 15), |lat| at the
 *  equinoxes — all clamped to 0 – 90°. */
export function seasonalTilts(lat: number): { summer: number; equinox: number; winter: number } {
  const a = Math.abs(lat);
  return { summer: clampTilt(a - 15), equinox: clampTilt(a), winter: clampTilt(a + 15) };
}

// --- the sun vector and a plane's catch ---
/** A unit vector toward the sun in east-north-up, from its azimuth (clockwise from north) and elevation (degrees). */
export function sunVector(azimuth: number, elevation: number): [number, number, number] {
  const el = elevation * R, az = azimuth * R, ch = Math.cos(el);
  return [ch * Math.sin(az), ch * Math.cos(az), Math.sin(el)];
}
/** A panel's outward normal in east-north-up, for a tilt from horizontal (0 = flat, up) toward a facing azimuth. */
export function panelNormal(tilt: number, azimuth: number): [number, number, number] {
  const t = tilt * R, az = azimuth * R, s = Math.sin(t);
  return [s * Math.sin(az), s * Math.cos(az), Math.cos(t)];
}
/** Kasten–Young clear-sky direct-beam irradiance (a relative 0 – ~1), for a sun elevation in degrees; 0 at or below the
 *  horizon. DNI ∝ 0.7^(airmass^0.678) with the Kasten–Young air mass — enough to weight where the year's energy is. */
export function clearSkyDni(elevationDeg: number): number {
  if (elevationDeg <= 0) return 0;
  const am = 1 / (Math.sin(elevationDeg * R) + 0.50572 * Math.pow(elevationDeg + 6.07995, -1.6364));
  return Math.pow(0.7, Math.pow(am, 0.678));
}

/** The clear-sky-optimal fixed tilt (facing the equator) for a year, found by sampling the sun every 20 min on the 15th
 *  of each month (m_sun_pos) and maximising the direct beam caught on the plane (DNI × max(0, cos incidence)). Returns
 *  the tilt in whole degrees, its facing, and how much more it catches than a flat panel (a ratio). */
export function optimalTilt(sun: SunPosEngine, lat: number, lon: number): { tilt: number; azimuth: number; gainVsFlat: number } {
  const azimuth = equatorAzimuth(lat);
  const samples: Array<[number, number, number, number]> = []; // sun vector e,n,u and its DNI
  for (let mo = 1; mo <= 12; mo++) {
    for (let mn = 0; mn < 1440; mn += 20) {
      const p = sun.sunPos(2026, mo, 15, mn, lat, lon);
      if (p.elevation <= 0) continue;
      const dni = clearSkyDni(p.elevation), v = sunVector(p.azimuth, p.elevation);
      samples.push([v[0], v[1], v[2], dni]);
    }
  }
  const energy = (tilt: number) => {
    const n = panelNormal(tilt, azimuth); let s = 0;
    for (const [e, no, u, dni] of samples) { const c = e * n[0] + no * n[1] + u * n[2]; if (c > 0) s += dni * c; }
    return s;
  };
  let best = 0, bestE = -1;
  for (let t = 0; t <= 90; t++) { const e = energy(t); if (e > bestE) { bestE = e; best = t; } }
  const flat = energy(0);
  return { tilt: best, azimuth, gainVsFlat: flat > 0 ? bestE / flat : 1 };
}

// --- checking a panel you laid the phone on ---
/** The signed shortest angle from `a` to `b` (degrees), in −180 … 180 (positive = b is clockwise of a). */
export function angleDiff(a: number, b: number): number { let d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d; }
export interface PanelCheck { tiltDiff: number; facingDiff: number | null; good: boolean; tiltAdvice: string; facingAdvice: string }
/** How a measured panel (its tilt and the compass azimuth it faces) compares with the target: the differences and plain
 *  advice. `tiltDiff` > 0 means too steep; `facingDiff` is signed (positive = the panel faces clockwise of the target).
 *  Within 5° of each is "good". A nearly-flat panel (facing null) is told to pick a side first. */
export function panelCheck(tilt: number, facing: number | null, targetTilt: number, targetAz: number): PanelCheck {
  const tiltDiff = tilt - targetTilt;
  const tiltAdvice = Math.abs(tiltDiff) <= 5 ? 'the tilt is good'
    : tiltDiff > 0 ? `lay it ${Math.round(tiltDiff)}° flatter` : `raise it ${Math.round(-tiltDiff)}° steeper`;
  if (facing == null) return { tiltDiff, facingDiff: null, good: false, tiltAdvice, facingAdvice: 'lay it with a clear slope so it faces one way' };
  const facingDiff = angleDiff(targetAz, facing);
  const facingAdvice = Math.abs(facingDiff) <= 5 ? 'the direction is good'
    : `turn it ${Math.round(Math.abs(facingDiff))}° to the ${facingDiff > 0 ? 'left (anticlockwise)' : 'right (clockwise)'}`;
  return { tiltDiff, facingDiff, good: Math.abs(tiltDiff) <= 5 && Math.abs(facingDiff) <= 5, tiltAdvice, facingAdvice };
}

// --- the sun's path over a day ---
export interface DayPath {
  samples: Array<{ minute: number; azimuth: number; elevation: number }>; // every 10 min of UTC
  riseMin: number | null; setMin: number | null; noonMin: number; peakElev: number; daylightMin: number;
  polar: 0 | 1 | -1; // 1 up all day, -1 down all day
}
/** The sun's path for the UTC date at a location: its azimuth and elevation every 10 min (civil minutes, device zone
 *  offset applied), when it crosses the horizon, the peak elevation at solar noon, and the daylight length. */
export function dayPath(sun: SunPosEngine, y: number, mo: number, d: number, lat: number, lon: number, zoneOffsetMin: number): DayPath {
  const samples: DayPath['samples'] = [];
  let prev: { minute: number; elevation: number } | null = null;
  let riseMin: number | null = null, setMin: number | null = null, peakElev = -90, noonMin = 0, daylight = 0;
  for (let mn = 0; mn <= 1440; mn += 10) {
    const p = sun.sunPos(y, mo, d, mn - zoneOffsetMin, lat, lon); // civil minute → the UTC instant
    samples.push({ minute: mn, azimuth: p.azimuth, elevation: p.elevation });
    if (p.elevation > peakElev) { peakElev = p.elevation; noonMin = mn; }
    if (prev) {
      if (prev.elevation < 0 && p.elevation >= 0 && riseMin == null) riseMin = mn - 10 * (p.elevation / (p.elevation - prev.elevation));
      if (prev.elevation >= 0 && p.elevation < 0 && setMin == null) setMin = mn - 10 * (p.elevation / (p.elevation - prev.elevation));
      if (prev.elevation > 0 || p.elevation > 0) daylight += 10 * Math.max(0, Math.min(1, (prev.elevation + p.elevation > 0 ? 1 : 0)));
    }
    prev = { minute: mn, elevation: p.elevation };
  }
  const polar: 0 | 1 | -1 = riseMin == null && setMin == null ? (peakElev > 0 ? 1 : -1) : 0;
  const daylightMin = polar === 1 ? 1440 : polar === -1 ? 0 : (riseMin != null && setMin != null ? Math.max(0, setMin - riseMin) : daylight);
  return { samples, riseMin, setMin, noonMin, peakElev, daylightMin, polar };
}

// --- words ---
export function fmtDeg(d: number): string { return `${Math.round(d)}°`; }
/** A compass azimuth → a point of the compass (N, NE, E, …). */
export function compass16(az: number): string {
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return names[Math.round((((az % 360) + 360) % 360) / 22.5) % 16];
}
export function fmtHM(min: number): string {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

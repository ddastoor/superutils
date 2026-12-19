// Sun Path AR (potentials #166) — the reckoning, no DOM (the unit suite runs it over the real mathcore). The sun's path
// across the sky for today and the two solstices, the golden and blue hours, and the geometry that places a world
// direction (the sun, the compass points, the horizon) on the screen over the live camera, from the phone's orientation.
// The sun's position is mathcore's m_sun_pos (NOAA, in the wasm engine — §5.1b); here is the AR projection (a rotation
// and a pinhole model — §7) and the day-arc / golden-hour reckoning. sunVector and dayPath are shared from solarpanel.ts.
import { sunVector, dayPath, type SunPosEngine, type DayPath } from './solarpanel';

const R = Math.PI / 180;

export type { SunPosEngine, DayPath };

// --- the sun's path over a day (reuses solarpanel's dayPath) and the two solstices ---
export interface Arcs { today: DayPath; june: DayPath; december: DayPath }
/** The sun's path for today and for the June and December solstices (21st), at a location. The solstices show the
 *  year's extremes — how far north the sun rises in summer, how low and short its path in winter. */
export function solsticeArcs(sun: SunPosEngine, year: number, mo: number, d: number, lat: number, lon: number, zoneOffsetMin: number): Arcs {
  return {
    today: dayPath(sun, year, mo, d, lat, lon, zoneOffsetMin),
    june: dayPath(sun, year, 6, 21, lat, lon, zoneOffsetMin),
    december: dayPath(sun, year, 12, 21, lat, lon, zoneOffsetMin),
  };
}

// --- golden and blue hour (civil minutes) ---
/** The minute the sun's elevation crosses `thr`, on the rising branch (before solar noon) or the falling branch, by
 *  linear interpolation between the 10-min samples; null if it does not cross on that branch. */
export function crossTime(dp: DayPath, thr: number, rising: boolean): number | null {
  const s = dp.samples;
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1], b = s[i];
    const falling = b.minute > dp.noonMin;
    if (rising === falling) continue; // keep to the requested branch (noon splits rising from falling)
    const up = a.elevation < thr && b.elevation >= thr, down = a.elevation >= thr && b.elevation < thr;
    if ((rising && up) || (!rising && down)) {
      const t = (thr - a.elevation) / (b.elevation - a.elevation);
      return a.minute + t * (b.minute - a.minute);
    }
  }
  return null;
}
export interface Twilight { blueStart: number | null; goldenStart: number | null; goldenEnd: number | null; blueEnd: number | null }
export interface GoldenBlue { morning: Twilight; evening: Twilight }
// Photographers' usual bands: golden hour = the sun from −4° to +6°, blue hour = −6° to −4°.
export const GOLDEN_LO = -4, GOLDEN_HI = 6, BLUE_LO = -6;
/** The morning and evening golden- and blue-hour times (civil minutes). Morning rises −6 → −4 (blue) → +6 (golden);
 *  evening falls +6 → −4 (golden) → −6 (blue). Any bound the sun does not reach that day is null (polar / high latitude). */
export function goldenBlue(dp: DayPath): GoldenBlue {
  return {
    morning: {
      blueStart: crossTime(dp, BLUE_LO, true), goldenStart: crossTime(dp, GOLDEN_LO, true),
      goldenEnd: crossTime(dp, GOLDEN_HI, true), blueEnd: crossTime(dp, GOLDEN_LO, true),
    },
    evening: {
      blueStart: crossTime(dp, GOLDEN_LO, false), goldenStart: crossTime(dp, GOLDEN_HI, false),
      goldenEnd: crossTime(dp, GOLDEN_LO, false), blueEnd: crossTime(dp, BLUE_LO, false),
    },
  };
}

// --- the AR projection: a world direction → the screen, from the phone's orientation ---
export type Vec3 = [number, number, number]; // east, north, up (ENU)
export interface CamBasis { forward: Vec3; right: Vec3; up: Vec3 } // the back camera's view, in ENU
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The back camera's view basis in east-north-up from a W3C DeviceOrientation reading (degrees) and the screen's
 *  orientation angle. The device→earth rotation is the spec's ZXY matrix R = Rz(α)·Rx(β)·Ry(γ) (earth = X east, Y north,
 *  Z up); the device's columns in earth are screen-right (X), screen-top (Y) and out-of-screen (Z). The back camera looks
 *  along −Z. The screen angle rotates the right/up pair in the screen plane (the content turns with the device). */
export function cameraBasis(alpha: number, beta: number, gamma: number, screenAngle: number): CamBasis {
  const cZ = Math.cos(alpha * R), sZ = Math.sin(alpha * R);
  const cX = Math.cos(beta * R), sX = Math.sin(beta * R);
  const cY = Math.cos(gamma * R), sY = Math.sin(gamma * R);
  const devX: Vec3 = [cZ * cY - sZ * sX * sY, cY * sZ + cZ * sX * sY, -cX * sY];     // screen right (natural)
  const devY: Vec3 = [-cX * sZ, cZ * cX, sX];                                         // screen top (natural)
  const devZ: Vec3 = [cZ * sY + cY * sZ * sX, sZ * sY - cZ * cY * sX, cX * cY];       // out of screen (toward user)
  const forward: Vec3 = [-devZ[0], -devZ[1], -devZ[2]];                              // the back camera's direction
  // the screen content turns by the orientation angle: rotate (right, up) about the view's forward axis
  const th = screenAngle * R, c = Math.cos(th), s = Math.sin(th);
  const right: Vec3 = [c * devX[0] + s * devY[0], c * devX[1] + s * devY[1], c * devX[2] + s * devY[2]];
  const up: Vec3 = [-s * devX[0] + c * devY[0], -s * devX[1] + c * devY[1], -s * devX[2] + c * devY[2]];
  return { forward, right, up };
}

export interface Projected { x: number; y: number; infront: boolean; offAngle: number }
/** A world unit direction (ENU) onto the screen, given the camera basis and the horizontal field of view (degrees) and
 *  the view's aspect = width / height. Returns x, y in −1 … 1 (x right, y up; ±1 = the edge of the field of view),
 *  whether it is in front of the camera, and the angle (degrees) between it and the camera's forward (for culling). A
 *  pinhole model: x = (v·right) / (v·forward · tan(hFov/2)), y likewise with the vertical field of view. */
export function projectDir(v: Vec3, cam: CamBasis, hFovDeg: number, aspect: number): Projected {
  const f = dot(v, cam.forward), rt = dot(v, cam.right), u = dot(v, cam.up);
  const offAngle = Math.acos(Math.max(-1, Math.min(1, f))) / R;
  const tanH = Math.tan(hFovDeg * R / 2), tanV = tanH / aspect;
  if (f <= 1e-6) return { x: rt >= 0 ? 2 : -2, y: u >= 0 ? 2 : -2, infront: false, offAngle };
  return { x: rt / (f * tanH), y: u / (f * tanV), infront: true, offAngle };
}

/** A sun / world direction from an azimuth (clockwise from north) and elevation, in east-north-up (= solarpanel's). */
export function dirOf(azimuth: number, elevation: number): Vec3 { return sunVector(azimuth, elevation); }

// --- words ---
export { compass16, fmtDeg } from './solarpanel';
export function fmtClock(min: number | null, h24: boolean): string {
  if (min == null || !isFinite(min)) return '—';
  let m = Math.round(min); m = ((m % 1440) + 1440) % 1440;
  let h = Math.floor(m / 60); const mm = m % 60;
  if (h24) return `${h}:${String(mm).padStart(2, '0')}`;
  const ap = h < 12 ? 'am' : 'pm'; h = h % 12 || 12;
  return `${h}:${String(mm).padStart(2, '0')} ${ap}`;
}

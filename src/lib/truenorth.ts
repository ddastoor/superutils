// True North (potentials #244): the magnetic declination at your location (the World Magnetic Model, geo.wasm's
// g_declination) turns the phone's magnetic compass into a true-north compass. A compass needle points to MAGNETIC
// north; true (geographic) north is `declination` degrees away (east positive). true = magnetic + declination.
// Pure TS: the declination is geo.wasm's; here are the bearing conversions, the compass points and the wording (§7).
import { compassPoint } from './backspot';

/** Normalise a bearing to 0 … 360. */
export function norm360(deg: number): number {
  const a = deg % 360;
  return a < 0 ? a + 360 : a;
}

/** A magnetic compass bearing → the true (geographic) bearing: true = magnetic + declination (east positive). */
export function trueFromMagnetic(magnetic: number, declination: number): number {
  return norm360(magnetic + declination);
}
/** A true bearing → what to steer by the magnetic compass: magnetic = true − declination. */
export function magneticFromTrue(trueBearing: number, declination: number): number {
  return norm360(trueBearing - declination);
}

export { compassPoint };

/** "1.3° E" / "3.9° W" / "0.0°" — the declination's size and side (east positive). */
export function fmtDeclination(d: number): string {
  const side = Math.abs(d) < 0.05 ? '' : d > 0 ? ' E' : ' W';
  return `${Math.abs(d).toFixed(1)}°${side}`;
}

/** A bearing for display, e.g. "47° (NE)". */
export function fmtBearing(deg: number): string {
  return `${Math.round(norm360(deg))}° (${compassPoint(norm360(deg))})`;
}

/** A sentence a person can act on. East: magnetic north is east of true north, so add the declination to a compass
 *  bearing to get true; West: subtract. */
export function declinationWords(d: number): string {
  if (Math.abs(d) < 0.05) return 'Here, magnetic north and true north are the same — your compass already points true.';
  const mag = Math.abs(d).toFixed(1);
  if (d > 0) return `Here, magnetic north is ${mag}° east of true north. Add ${mag}° to a compass bearing to get the true bearing.`;
  return `Here, magnetic north is ${mag}° west of true north. Subtract ${mag}° from a compass bearing to get the true bearing.`;
}

/** The current decimal year (for the WMM), e.g. 2026.46. */
export function decimalYear(now = new Date()): number {
  const y = now.getUTCFullYear();
  const start = Date.UTC(y, 0, 1), next = Date.UTC(y + 1, 0, 1);
  return y + (now.getTime() - start) / (next - start);
}

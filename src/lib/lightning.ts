// Lightning Distance (potentials #172) — the reckoning, no DOM (the unit suite runs it in Node). Light reaches you at
// once; the thunder follows at the speed of sound. Tap at the flash, tap at the thunder, and the gap tells you how far
// the strike was. Keep the strikes and their distances to see whether the storm is coming closer or moving away.

/** The speed of sound in dry air at temperature `tempC` (°C): 331.3 + 0.606·T m/s (the usual linear approximation). */
export function speedOfSound(tempC: number): number {
  return 331.3 + 0.606 * tempC;
}

/** The distance to a strike, in metres, from the flash-to-thunder gap (seconds) at temperature `tempC`. */
export function distanceM(gapSec: number, tempC = 20): number {
  if (!(gapSec > 0)) return 0;
  return gapSec * speedOfSound(tempC);
}

/** A distance in words: "340 m" below a kilometre, else "1.2 km" (one decimal under 10 km, whole beyond). */
export function fmtDist(m: number): string {
  if (!isFinite(m) || m < 0) m = 0;
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  if (m < 10000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000)} km`;
}
/** the same distance in miles */
export function fmtMiles(m: number): string {
  const mi = m / 1609.344;
  return mi < 10 ? `${mi.toFixed(1)} mi` : `${Math.round(mi)} mi`;
}

export interface Strike {
  /** the flash-to-thunder gap, seconds */ gap: number;
  /** the distance, metres */ m: number;
  /** when the thunder was tapped (ms) */ t: number;
}

/** Whether the storm is coming closer, moving away or steady, from the last few strikes' distances. "—" with fewer
 *  than two. The trend compares the latest distance with the one before it (a change of less than 10 % is steady). */
export function trend(strikes: Strike[]): 'approaching' | 'receding' | 'steady' | 'none' {
  if (strikes.length < 2) return 'none';
  const a = strikes[strikes.length - 2].m, b = strikes[strikes.length - 1].m;
  if (a <= 0) return 'none';
  const change = (b - a) / a;
  if (change < -0.1) return 'approaching';
  if (change > 0.1) return 'receding';
  return 'steady';
}
export const TREND_WORD: Record<ReturnType<typeof trend>, string> = {
  approaching: 'The storm is coming closer.',
  receding: 'The storm is moving away.',
  steady: 'The storm is holding its distance.',
  none: '',
};

/** The 30-30 rule: thunder within 30 s of the flash (about 10 km) means the storm is close enough to be dangerous —
 *  go indoors, and wait 30 minutes after the last thunder before going out. */
export const DANGER_SEC = 30;
export const DANGER_M = DANGER_SEC * speedOfSound(20); // ≈ 10.3 km
export function danger(gapSec: number): boolean { return gapSec > 0 && gapSec <= DANGER_SEC; }

/** A whole gap in words for the readout: "4.2 s". */
export function fmtGap(sec: number): string { return `${sec.toFixed(1)} s`; }

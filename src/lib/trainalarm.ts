// Train Stop Alarm (potentials #159) — the reckoning, with no DOM (the unit suite runs it in Node). You set a stop (its
// map link, Plus Code, coordinates, DIGIPIN or a town — read by the Point to Any Place tab's resolvePlace); the phone's
// GPS watches you travel, and it rings when you are within the chosen distance of the stop. The distance and the bearing
// to the stop are geo.wasm's (g_inverse, the great circle); the place-reading is pointto's; this file holds the arrival
// test, the ETA from a smoothed speed, the "getting closer" trend and the words.

export type Phase = 'arrived' | 'approaching';

// You have arrived when you are within the alert radius of the stop.
export function arrivalPhase(distanceM: number, radiusM: number): Phase {
  return isFinite(distanceM) && distanceM <= radiusM ? 'arrived' : 'approaching';
}

// Smooth the speed with an exponential moving average, so the ETA does not jump with each noisy fix. A speed of 0
// (the phone standing still, per the trip meter's gates) pulls the average down gently rather than zeroing the ETA.
export function smoothSpeed(prev: number | null, sample: number, alpha = 0.3): number {
  if (!isFinite(sample) || sample < 0) sample = 0;
  if (prev == null || !isFinite(prev)) return sample;
  return prev + alpha * (sample - prev);
}

// Below a slow walk the speed tells nothing useful about the time to arrival (the train is stopped at a station, or the
// fix is poor) — the ETA is then unknown.
export const ETA_MIN_MPS = 0.8;

// Minutes to the stop at this speed; null when too slow to tell, or the distance is not a number.
export function etaMinutes(distanceM: number, speedMps: number): number | null {
  if (!isFinite(distanceM) || distanceM < 0) return null;
  if (!isFinite(speedMps) || speedMps < ETA_MIN_MPS) return null;
  return distanceM / speedMps / 60;
}

// The ETA in words: "under a minute", "about 7 min", "about 1 h 05 min", or "—" when it is unknown.
export function fmtEta(min: number | null): string {
  if (min == null || !isFinite(min)) return '—';
  if (min < 1) return 'under a minute';
  if (min < 60) return `about ${Math.round(min)} min`;
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return `about ${h} h ${String(m).padStart(2, '0')} min`;
}

export type Trend = 'closer' | 'farther' | 'steady';

// Are you getting closer? By the change in distance since the last fix (more than 20 m either way, so GPS jitter at a
// standstill reads "steady"). null previous → "steady".
export function trend(prevDist: number | null, dist: number): Trend {
  if (prevDist == null || !isFinite(prevDist) || !isFinite(dist)) return 'steady';
  const d = dist - prevDist;
  if (d < -20) return 'closer';
  if (d > 20) return 'farther';
  return 'steady';
}

export const TREND_WORD: Record<Trend, string> = {
  closer: 'Getting closer.',
  farther: 'Moving away.',
  steady: 'Holding steady.',
};

// Once you have arrived, you must leave by more than this fraction of the radius for a fresh approach to ring again
// (so standing a little inside and a little outside the line does not ring over and over).
export const REARM = 1.5;
export function rearmed(distanceM: number, radiusM: number): boolean {
  return isFinite(distanceM) && distanceM > radiusM * REARM;
}

// The alert radii offered, in metres. 1 km is the default — enough warning on a fast train to gather your things.
export const RADII: Array<{ m: number; label: string }> = [
  { m: 500, label: '500 m' },
  { m: 1000, label: '1 km' },
  { m: 2000, label: '2 km' },
  { m: 3000, label: '3 km' },
  { m: 5000, label: '5 km' },
];
export const DEFAULT_RADIUS = 1000;

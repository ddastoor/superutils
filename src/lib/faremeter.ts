// Auto & Taxi Fare Meter (potentials #161) — pure tariff, GPS ride tracking, waiting-time and comparison reckoning
// (no DOM, so Node unit suites run everything deterministically).
//
// No baked, stale city tariffs: the user enters their city's official chart (base fare, included distance, per-km/mi
// rate, waiting charge, free waiting grace, night surcharge %, extras) and can copy a bookmarkable #/faremeter?… link
// to keep their tariff without storing anything on a server or in localStorage.
// Geodesic leg distance is injected (geo.wasm's g_inverse in the tab; haversine in unit tests).
import { haversine, GLITCH_MPS, fmtDur } from './speedo';

export { fmtDur };

export type DistUnit = 'km' | 'mi';
export type DistFn = (aLat: number, aLon: number, bLat: number, bLon: number) => number;

export const M_PER_KM = 1000;
export const M_PER_MI = 1609.344; // exact international mile
// Below ~5 km/h (~1.39 m/s) in traffic counts as waiting / crawling rather than cruising
export const WAIT_SPEED_MPS = 1.39;

export interface Tariff {
  name: string;
  currency: string;
  unit: DistUnit;
  baseFare: number;      // minimum / flag-down fare
  baseDist: number;      // distance included in baseFare (in `unit`)
  perUnit: number;       // fare per additional km or mi beyond baseDist
  waitPerMin: number;    // waiting charge per billable minute
  freeWaitMin: number;   // free waiting grace period (minutes)
  nightPct: number;      // night surcharge % applied when Night fare is toggled on (e.g. 50 = 1.5x)
  extras: number;        // flat luggage / airport / toll extra
  roundTo: number;       // 0 = exact (2 decimals), 1 = nearest whole unit, 5 = nearest 5
}

export const DEFAULT_TARIFF: Tariff = {
  name: '',
  currency: '₹',
  unit: 'km',
  baseFare: 30,
  baseDist: 2,
  perUnit: 15,
  waitPerMin: 1,
  freeWaitMin: 5,
  nightPct: 50,
  extras: 0,
  roundTo: 0,
};

const clampNonNeg = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 0);

export function cleanTariff(t: Partial<Tariff>): Tariff {
  const unit: DistUnit = t.unit === 'mi' ? 'mi' : 'km';
  const cur = (typeof t.currency === 'string' ? t.currency.trim().slice(0, 6) : '') || DEFAULT_TARIFF.currency;
  const name = typeof t.name === 'string' ? t.name.trim().slice(0, 48) : '';
  const roundRaw = Number(t.roundTo);
  const roundTo = roundRaw === 1 || roundRaw === 5 || roundRaw === 10 ? roundRaw : 0;
  return {
    name,
    currency: cur,
    unit,
    baseFare: clampNonNeg(Number(t.baseFare ?? DEFAULT_TARIFF.baseFare)),
    baseDist: clampNonNeg(Number(t.baseDist ?? DEFAULT_TARIFF.baseDist)),
    perUnit: clampNonNeg(Number(t.perUnit ?? DEFAULT_TARIFF.perUnit)),
    waitPerMin: clampNonNeg(Number(t.waitPerMin ?? DEFAULT_TARIFF.waitPerMin)),
    freeWaitMin: clampNonNeg(Number(t.freeWaitMin ?? DEFAULT_TARIFF.freeWaitMin)),
    nightPct: Math.min(500, clampNonNeg(Number(t.nightPct ?? DEFAULT_TARIFF.nightPct))),
    extras: clampNonNeg(Number(t.extras ?? DEFAULT_TARIFF.extras)),
    roundTo,
  };
}

export interface FareBreakdown {
  distUnits: number;
  extraDistUnits: number;
  baseCharge: number;
  distanceCharge: number;
  totalWaitMin: number;
  billableWaitMin: number;
  waitingCharge: number;
  subtotal: number;
  nightSurcharge: number;
  extrasCharge: number;
  rawTotal: number;
  total: number;
}

export function distToUnits(distM: number, unit: DistUnit): number {
  const m = clampNonNeg(distM);
  return m / (unit === 'mi' ? M_PER_MI : M_PER_KM);
}

/** Calculate fare breakdown from tariff, distance (metres), waiting time (ms), and night-fare flag. */
export function computeFare(rawTariff: Tariff, distM: number, waitingMs: number, nightOn: boolean): FareBreakdown {
  const t = cleanTariff(rawTariff);
  const distUnits = distToUnits(distM, t.unit);
  const extraDistUnits = Math.max(0, distUnits - t.baseDist);
  const baseCharge = t.baseFare;
  const distanceCharge = extraDistUnits * t.perUnit;
  const totalWaitMin = clampNonNeg(waitingMs) / 60000;
  const billableWaitMin = Math.max(0, totalWaitMin - t.freeWaitMin);
  const waitingCharge = billableWaitMin * t.waitPerMin;
  const subtotal = baseCharge + distanceCharge + waitingCharge;
  const nightSurcharge = nightOn ? subtotal * (t.nightPct / 100) : 0;
  const extrasCharge = t.extras;
  const rawTotal = subtotal + nightSurcharge + extrasCharge;
  const total = t.roundTo > 0 ? Math.round(rawTotal / t.roundTo) * t.roundTo : rawTotal;
  return {
    distUnits, extraDistUnits, baseCharge, distanceCharge,
    totalWaitMin, billableWaitMin, waitingCharge,
    subtotal, nightSurcharge, extrasCharge, rawTotal, total,
  };
}

export interface MeterCompare {
  diff: number;     // driverFare - gpsFare
  pct: number;      // (diff / gpsFare) * 100, or 0 when gpsFare <= 0
  verdict: 'match' | 'high' | 'low';
  text: string;
}

/** Compare the physical auto/taxi meter's fare against the GPS estimate. */
export function compareMeter(gpsFare: number, driverFare: number, currency: string): MeterCompare | null {
  if (!Number.isFinite(driverFare) || driverFare < 0 || !Number.isFinite(gpsFare) || gpsFare <= 0) return null;
  const diff = driverFare - gpsFare;
  const pct = (diff / gpsFare) * 100;
  const absDiff = Math.abs(diff);
  const absPct = Math.abs(pct);
  // GPS distance has typical urban-canyon tolerance (~±10% or ±5 units on very short hops)
  if (absPct <= 10 || absDiff <= 3) {
    return {
      diff, pct, verdict: 'match',
      text: `Close match (${diff >= 0 ? '+' : '−'}${fmtMoney(absDiff, currency)}, ${diff >= 0 ? '+' : '−'}${absPct.toFixed(1)}%) — within normal GPS margin.`,
    };
  }
  if (diff > 0) {
    return {
      diff, pct, verdict: 'high',
      text: `Driver’s meter is ${fmtMoney(absDiff, currency)} (+${absPct.toFixed(1)}%) higher than this GPS estimate. Check whether night fare, waiting time, tolls, or a different rate card apply.`,
    };
  }
  return {
    diff, pct, verdict: 'low',
    text: `Driver’s meter is ${fmtMoney(absDiff, currency)} (−${absPct.toFixed(1)}%) lower than this GPS estimate.`,
  };
}

// ---- GPS Ride & Waiting-Time State ----

export interface RideFix {
  lat: number;
  lon: number;
  t: number;
  speed?: number | null;
  accuracy?: number | null;
}

export interface RideState {
  distM: number;
  movingMs: number;
  waitingMs: number;
  elapsedMs: number;
  fixes: number;
  glitches: number;
  speedMps: number;
  status: 'idle' | 'moving' | 'waiting';
  startT: number | null;
  lastFix: RideFix | null;
  lastTickT: number | null; // last timestamp accounted into elapsed/waiting
}

export function newRide(): RideState {
  return {
    distM: 0, movingMs: 0, waitingMs: 0, elapsedMs: 0,
    fixes: 0, glitches: 0, speedMps: 0, status: 'idle',
    startT: null, lastFix: null, lastTickT: null,
  };
}

export interface RideFixResult {
  state: RideState;
  moving: boolean;
  glitch: boolean;
}

/** Ingest one GPS fix into the ride meter.
 *  - Computes geodesic leg via `dist` (geo.wasm `inverse` in the tab).
 *  - Rejects GPS glitches (> 500 km/h).
 *  - Counts moving distance only when speed >= WAIT_SPEED_MPS and leg clears fix uncertainty (jitter gate).
 *  - Credits elapsed time below WAIT_SPEED_MPS (or inside jitter radius) to waiting time, without double-counting
 *    time already ticked by `tickWait()`. */
export function addRideFix(prev: RideState, fix: RideFix, dist: DistFn = haversine): RideFixResult {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon) || !Number.isFinite(fix.t)) {
    return { state: prev, moving: false, glitch: false };
  }
  const doppler = fix.speed != null && Number.isFinite(fix.speed) && fix.speed >= 0 ? fix.speed : null;

  if (!prev.lastFix) {
    const moving = (doppler ?? 0) >= WAIT_SPEED_MPS;
    return {
      state: {
        ...prev,
        fixes: prev.fixes + 1,
        startT: fix.t,
        lastFix: fix,
        lastTickT: fix.t,
        speedMps: moving ? (doppler ?? 0) : 0,
        status: moving ? 'moving' : 'waiting',
      },
      moving,
      glitch: false,
    };
  }

  const dtFixMs = fix.t - prev.lastFix.t;
  if (dtFixMs <= 0) {
    return { state: { ...prev, fixes: prev.fixes + 1 }, moving: prev.status === 'moving', glitch: false };
  }

  // Only credit the portion of time since the last tick (prevents double-counting with tickWait)
  const accountedFrom = prev.lastTickT != null ? Math.max(prev.lastFix.t, prev.lastTickT) : prev.lastFix.t;
  const uncountedMs = Math.max(0, fix.t - accountedFrom);

  const seg = dist(prev.lastFix.lat, prev.lastFix.lon, fix.lat, fix.lon);
  const segMps = seg / (dtFixMs / 1000);
  const speedMps = doppler ?? segMps;
  const glitch = segMps > GLITCH_MPS;

  if (glitch) {
    return {
      state: {
        ...prev,
        fixes: prev.fixes + 1,
        glitches: prev.glitches + 1,
        elapsedMs: prev.elapsedMs + uncountedMs,
        lastFix: fix,
        lastTickT: Math.max(accountedFrom, fix.t),
        speedMps: 0,
      },
      moving: false,
      glitch: true,
    };
  }

  const accGate = Math.max(fix.accuracy ?? 0, 0);
  const moving = speedMps >= WAIT_SPEED_MPS && seg >= accGate;
  const state: RideState = {
    ...prev,
    fixes: prev.fixes + 1,
    elapsedMs: prev.elapsedMs + uncountedMs,
    distM: moving ? prev.distM + seg : prev.distM,
    movingMs: moving ? prev.movingMs + uncountedMs : prev.movingMs,
    waitingMs: moving ? prev.waitingMs : prev.waitingMs + uncountedMs,
    speedMps: moving ? speedMps : 0,
    status: moving ? 'moving' : 'waiting',
    lastFix: fix,
    lastTickT: Math.max(accountedFrom, fix.t),
  };
  return { state, moving, glitch: false };
}

/** Advance waiting time cleanly while stopped in traffic between GPS callbacks (called on a 1 s interval while running). */
export function tickWait(prev: RideState, nowMs: number, staleMs = 3000): RideState {
  if (prev.lastFix == null || prev.lastTickT == null || nowMs <= prev.lastTickT) return prev;
  // Wait until either already in 'waiting' status or no fresh moving fix has arrived for `staleMs`
  const sinceFix = nowMs - prev.lastFix.t;
  if (prev.status === 'moving' && sinceFix < staleMs) return prev;
  const dt = nowMs - prev.lastTickT;
  return {
    ...prev,
    elapsedMs: prev.elapsedMs + dt,
    waitingMs: prev.waitingMs + dt,
    speedMps: 0,
    status: 'waiting',
    lastTickT: nowMs,
  };
}

// ---- Bookmarkable Hash Link (zero storage, zero server) ----

export function encodeTariffHash(raw: Tariff): string {
  const t = cleanTariff(raw);
  const p = new URLSearchParams();
  if (t.name) p.set('n', t.name);
  p.set('c', t.currency);
  p.set('u', t.unit);
  p.set('b', String(t.baseFare));
  p.set('bd', String(t.baseDist));
  p.set('k', String(t.perUnit));
  p.set('w', String(t.waitPerMin));
  p.set('fw', String(t.freeWaitMin));
  p.set('np', String(t.nightPct));
  if (t.extras > 0) p.set('ex', String(t.extras));
  if (t.roundTo > 0) p.set('r', String(t.roundTo));
  return p.toString();
}

export function parseTariffHash(hash: string): Tariff | null {
  const q = hash.indexOf('?');
  if (q < 0) return null;
  const p = new URLSearchParams(hash.slice(q + 1));
  if (!p.has('b') && !p.has('k')) return null;
  const num = (key: string, fallback: number) => {
    const v = p.get(key);
    if (v == null || v === '') return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  return cleanTariff({
    name: p.get('n') ?? '',
    currency: p.get('c') ?? DEFAULT_TARIFF.currency,
    unit: p.get('u') === 'mi' ? 'mi' : 'km',
    baseFare: num('b', DEFAULT_TARIFF.baseFare),
    baseDist: num('bd', DEFAULT_TARIFF.baseDist),
    perUnit: num('k', DEFAULT_TARIFF.perUnit),
    waitPerMin: num('w', DEFAULT_TARIFF.waitPerMin),
    freeWaitMin: num('fw', DEFAULT_TARIFF.freeWaitMin),
    nightPct: num('np', DEFAULT_TARIFF.nightPct),
    extras: num('ex', 0),
    roundTo: num('r', 0),
  });
}

// ---- Formatting & Receipt ----

export function fmtMoney(amount: number, currency: string): string {
  const v = Number.isFinite(amount) ? amount : 0;
  const fixed = Math.abs(v - Math.round(v)) < 0.005 ? Math.round(v).toLocaleString() : v.toFixed(2);
  return `${currency}${fixed}`;
}

export function fmtRideDist(distM: number, unit: DistUnit): string {
  const u = distToUnits(distM, unit);
  return `${u.toFixed(2)} ${unit}`;
}

export function buildReceiptText(
  tariff: Tariff,
  ride: { distM: number; waitingMs: number; movingMs: number },
  nightOn: boolean,
  driverMeter?: number | null,
): string {
  const t = cleanTariff(tariff);
  const f = computeFare(t, ride.distM, ride.waitingMs, nightOn);
  const lines = [
    `Auto & Taxi Fare Estimate${t.name ? ` — ${t.name}` : ''}`,
    `Distance: ${f.distUnits.toFixed(2)} ${t.unit} (base covers ${t.baseDist} ${t.unit}, extra ${f.extraDistUnits.toFixed(2)} ${t.unit})`,
    `Waiting: ${f.totalWaitMin.toFixed(1)} min (${f.billableWaitMin.toFixed(1)} min chargeable after ${t.freeWaitMin} min free)`,
    `Base fare: ${fmtMoney(f.baseCharge, t.currency)}`,
    `Distance charge: ${fmtMoney(f.distanceCharge, t.currency)} (${fmtMoney(t.perUnit, t.currency)}/${t.unit})`,
    `Waiting charge: ${fmtMoney(f.waitingCharge, t.currency)} (${fmtMoney(t.waitPerMin, t.currency)}/min)`,
  ];
  if (nightOn && f.nightSurcharge > 0) lines.push(`Night surcharge (+${t.nightPct}%): ${fmtMoney(f.nightSurcharge, t.currency)}`);
  if (f.extrasCharge > 0) lines.push(`Extras (luggage/toll): ${fmtMoney(f.extrasCharge, t.currency)}`);
  lines.push(`Estimated total: ${fmtMoney(f.total, t.currency)}`);
  if (driverMeter != null && Number.isFinite(driverMeter) && driverMeter >= 0) {
    const cmp = compareMeter(f.total, driverMeter, t.currency);
    if (cmp) lines.push(`Driver’s meter: ${fmtMoney(driverMeter, t.currency)} — ${cmp.text}`);
  }
  return lines.join('\n');
}

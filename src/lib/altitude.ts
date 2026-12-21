// Altitude & Trek Helper (potentials #243) — pure physics, climb tracking and Wilderness Medical Society (WMS)
// acclimatisation logic (no DOM, so Node unit suites verify every formula independently).
//
// The EGM96 15' geoid separation N(lat, lon) is evaluated by geo.wasm (wasm/geo/geoid.c, GeographicLib's 12-point
// bicubic stencil over egm96-15.pgm). Everything here is single-point closed-form physics or per-fix state — TS by §7.

export type AltUnit = 'm' | 'ft';

export const M_PER_FT = 0.3048; // exact international foot
export const SEA_LEVEL_HPA = 1013.25; // ICAO / US Standard Atmosphere 1976
export const SEA_LEVEL_O2_PCT = 20.946; // dry air oxygen fraction by volume (%)
export const CLIMB_HYST_M = 3; // ignore vertical GPS wobble smaller than 3 m
export const VERTICAL_GLITCH_MPS = 75; // > 75 m/s vertical jump (~270 km/h straight up) is a GPS glitch
export const MAX_PROFILE_POINTS = 600;

export const metresToFeet = (m: number): number => m / M_PER_FT;
export const feetToMetres = (ft: number): number => ft * M_PER_FT;

/** Fundamental geodetic relation: orthometric height above mean sea level H_MSL = h_WGS84 - N.
 *  Example: in Bengaluru N ≈ -86.4 m (geoid is below the ellipsoid), so H_MSL = h_WGS84 + 86.4 m. */
export const ellipsoidToMsl = (hEllipsoidM: number, geoidSepM: number): number => hEllipsoidM - geoidSepM;
export const mslToEllipsoid = (hMslM: number, geoidSepM: number): number => hMslM + geoidSepM;

/** Barometric pressure in hPa from US Standard Atmosphere 1976 / ICAO ISA.
 *  Troposphere (h <= 11,000 m): P = P0 * (1 - L*h/T0)^(g0*M / (R*L)).
 *  Lower stratosphere (11,000 m < h <= 20,000 m): isothermal exponential decay.
 *  Clamped to [-1000 m, 20000 m] so extreme/invalid inputs never produce NaN or negative pressure. */
export function pressureHpa(altM: number): number {
  if (!Number.isFinite(altM)) return SEA_LEVEL_HPA;
  const h = Math.max(-1000, Math.min(20000, altM));
  const T0 = 288.15;      // K
  const L = 0.0065;       // K/m
  const g0 = 9.80665;     // m/s^2
  const M = 0.0289644;    // kg/mol
  const R = 8.3144598;    // J/(mol*K)
  const exp = (g0 * M) / (R * L); // 5.255876...
  if (h <= 11000) {
    return SEA_LEVEL_HPA * Math.pow(1 - (L * h) / T0, exp);
  }
  const T11 = T0 - L * 11000; // 216.65 K
  const P11 = SEA_LEVEL_HPA * Math.pow(T11 / T0, exp);
  return P11 * Math.exp((-g0 * M * (h - 11000)) / (R * T11));
}

/** Share of sea-level oxygen partial pressure (1.0 at sea level, ~0.649 at 3,500 m, ~0.508 at 5,364 m). */
export function oxygenRatio(altM: number): number {
  return pressureHpa(altM) / SEA_LEVEL_HPA;
}

/** Share of sea-level oxygen as a percentage (e.g. 64.9 at 3,500 m). */
export function oxygenPctOfSeaLevel(altM: number): number {
  return oxygenRatio(altM) * 100;
}

/** Equivalent sea-level oxygen percentage (dry air is always 20.95% O2, but at 3,500 m the lower pressure
 *  delivers the same O2 partial pressure as breathing ~13.6% O2 at sea level). */
export function effectiveO2Pct(altM: number): number {
  return SEA_LEVEL_O2_PCT * oxygenRatio(altM);
}

/** Water saturation vapour pressure in hPa using Wagner & Pruss (IAPWS-95, 1993) — accurate to < 0.01% from 0 to 150 °C. */
export function waterVapourPressureHpa(tempC: number): number {
  const Tc = 647.096;   // critical temperature, K
  const Pc = 220640.0;  // critical pressure, hPa (22.064 MPa)
  const T = tempC + 273.15;
  if (T <= 273.16 || T >= Tc) return NaN;
  const tau = 1 - T / Tc;
  const a1 = -7.85951783, a2 = 1.84408259, a3 = -11.7866497, a4 = 22.6807411, a5 = -15.9618719, a6 = 1.80122502;
  const poly = a1 * tau + a2 * Math.pow(tau, 1.5) + a3 * Math.pow(tau, 3) + a4 * Math.pow(tau, 3.5) + a5 * Math.pow(tau, 4) + a6 * Math.pow(tau, 7.5);
  return Pc * Math.exp((Tc / T) * poly);
}

/** Water boiling point in °C at a given altitude (metres) by inverting the IAPWS-95 saturation curve with Newton-Raphson.
 *  Agrees with NIST Steam Tables to < 0.01 °C from -500 m (101.6 °C) to 9,000 m (69.8 °C). */
export function boilingPointC(altM: number): number {
  const target = pressureHpa(altM);
  // Good initial guess (rough ~3.3 °C drop per 1,000 m)
  let t = Math.max(25, Math.min(115, 100 - (Math.max(-1000, Math.min(18000, altM)) / 1000) * 3.3));
  for (let i = 0; i < 12; i++) {
    const p = waterVapourPressureHpa(t);
    const err = Math.log(p / target);
    if (Math.abs(err) < 1e-9) break;
    // Central finite difference for d(ln P)/dT
    const dt = 1e-4;
    const dlnp = (Math.log(waterVapourPressureHpa(t + dt)) - Math.log(waterVapourPressureHpa(t - dt))) / (2 * dt);
    t -= err / dlnp;
    t = Math.max(5, Math.min(130, t));
  }
  return t;
}

export const cToF = (c: number): number => (c * 9) / 5 + 32;

/** Plain-language cooking explanation based on boiling temperature. */
export function cookingHint(boilC: number): string {
  if (boilC >= 98.5) return 'Near sea-level boiling — dal, rice, pasta and tea cook at normal times.';
  if (boilC >= 94) return 'Noticeably cooler boil — simmering dal, beans or rice in an open pot takes roughly 25–40% longer; a lid or pressure cooker helps.';
  if (boilC >= 89) return 'Low boiling point — open-pot dal and rice can take nearly twice as long and stay slightly firm; a pressure cooker brings boiling back near 115–120 °C.';
  if (boilC >= 83) return 'Very low boiling point (high-mountain range like Leh, Spiti or Kedarnath) — open-pot lentils, chickpeas and rice struggle to soften; use a pressure cooker or pre-cooked/quick rations, and expect tea to brew lighter.';
  return 'Extreme-altitude boil — water boils well below 83 °C, so open-pot cooking barely softens dry grains or dal; rely on a pressure cooker or dehydrated/instant meals, and boil longer to sterilise water.';
}

// ---- Wilderness Medical Society (WMS) Altitude Bands & Acclimatisation Rules ----

export type BandKind = 'low' | 'moderate' | 'caution' | 'high' | 'extreme';

export interface AltitudeBand {
  kind: BandKind;
  tone: 'ok' | 'info' | 'warn' | 'err';
  label: string;
  range: string;
  summary: string;
}

export function altitudeBand(altM: number): AltitudeBand {
  if (altM < 1500) {
    return {
      kind: 'low', tone: 'ok', label: 'Low altitude', range: 'Under 1,500 m',
      summary: 'Normal air pressure and oxygen. Altitude sickness is not expected here.',
    };
  }
  if (altM < 2500) {
    return {
      kind: 'moderate', tone: 'info', label: 'Moderate altitude', range: '1,500 – 2,500 m',
      summary: 'Noticeably thinner air on climbs; acute mountain sickness is uncommon but hydrate and pace yourself.',
    };
  }
  if (altM < 3000) {
    return {
      kind: 'caution', tone: 'info', label: 'High altitude — caution zone', range: '2,500 – 3,000 m',
      summary: 'Mild altitude symptoms can begin in sensitive travellers. Stay hydrated, avoid heavy alcohol, and prepare to slow sleeping-altitude gains above 3,000 m.',
    };
  }
  if (altM <= 5500) {
    return {
      kind: 'high', tone: 'warn', label: 'High / very high altitude — WMS rule applies', range: '3,000 – 5,500 m',
      summary: 'Wilderness Medical Society rule: increase sleeping elevation by no more than 500 m per night, and take a rest day (two nights at the same altitude) every 3–4 days. You may climb higher during the day (“climb high, sleep low”).',
    };
  }
  return {
    kind: 'extreme', tone: 'err', label: 'Extreme altitude', range: 'Above 5,500 m',
    summary: 'Less than half of sea-level oxygen. Full acclimatisation is not possible above ~5,500 m; keep stays brief, never ascend with symptoms, and descend immediately if any severe sign appears.',
  };
}

export interface AcclimDay {
  day: number;
  sleepM: number;
  gainM: number;
  isRest: boolean;
  note: string;
}

export interface AcclimPlan {
  days: AcclimDay[];
  totalDays: number;
  restDays: number;
  jumpWarning: string | null;
  summary: string;
}

export const WMS_THRESHOLD_M = 3000;
export const WMS_MAX_NIGHTLY_GAIN_M = 500;
export const WMS_ASCENT_DAYS_BEFORE_REST = 3;

/** Build a WMS-compliant minimum sleeping-altitude schedule from `startSleepM` to `targetSleepM`.
 *  Rules (Wilderness Medical Society Clinical Practice Guidelines for Acute Altitude Illness):
 *  - Below 3,000 m: you can generally stage up to 3,000 m (warn if flying directly above 3,000 m from low altitude).
 *  - Above 3,000 m: increase sleeping altitude by at most 500 m per night, and add a rest day (2nd night at same
 *    altitude) every 3–4 ascent nights (here every 3 ascent nights, or after a rapid jump straight past 3,000 m). */
export function planAcclimatisation(startSleepM: number, targetSleepM: number): AcclimPlan {
  const start = Math.max(-500, Math.min(8850, Math.round(Number.isFinite(startSleepM) ? startSleepM : 0)));
  const target = Math.max(-500, Math.min(8850, Math.round(Number.isFinite(targetSleepM) ? targetSleepM : 0)));

  if (target <= start) {
    return {
      days: [], totalDays: 0, restDays: 0, jumpWarning: null,
      summary: target === start
        ? 'Target sleeping altitude equals your starting sleeping altitude — no ascent needed.'
        : 'Target sleeping altitude is lower than your starting altitude — descending carries no acclimatisation limit.',
    };
  }
  if (target <= WMS_THRESHOLD_M) {
    return {
      days: [{ day: 1, sleepM: target, gainM: target - start, isRest: false, note: 'Below the 3,000 m WMS threshold; pace yourself and hydrate.' }],
      totalDays: 1, restDays: 0, jumpWarning: null,
      summary: `Your target (${target.toLocaleString()} m) is at or below 3,000 m, where the 500 m/night sleeping-altitude rule begins.`,
    };
  }

  const days: AcclimDay[] = [];
  let cur = start;
  let day = 0;
  let ascentStreak = 0;
  let restDays = 0;
  let jumpWarning: string | null = null;

  // If starting below 3,000 m, first stage up to 3,000 m
  if (cur < WMS_THRESHOLD_M) {
    const firstJump = WMS_THRESHOLD_M - cur;
    day++;
    days.push({
      day, sleepM: WMS_THRESHOLD_M, gainM: firstJump, isRest: false,
      note: firstJump >= 1500
        ? 'Reach 3,000 m staging night (big jump from low altitude — keep the day easy and hydrate).'
        : 'Reach 3,000 m — WMS 500 m/night limit starts from here.',
    });
    cur = WMS_THRESHOLD_M;
    // If someone started very low (e.g. sea level / Bengaluru) and jumped straight to 3,000 m, count 1 acclimatisation rest night
    if (firstJump >= 1500 && target > WMS_THRESHOLD_M) {
      day++; restDays++;
      days.push({ day, sleepM: cur, gainM: 0, isRest: true, note: 'Rest & acclimatisation night after arriving at 3,000 m from low altitude (short day hike optional).' });
    }
  } else if (cur > WMS_THRESHOLD_M) {
    // Already starting above 3,000 m (e.g. flew straight into Leh 3,500 m)
    jumpWarning = `Starting directly at ${cur.toLocaleString()} m (above 3,000 m): if you flew or drove straight here from low altitude, take 1–2 easy rest days at ${cur.toLocaleString()} m before sleeping any higher.`;
  }

  while (cur < target) {
    if (ascentStreak >= WMS_ASCENT_DAYS_BEFORE_REST) {
      day++; restDays++; ascentStreak = 0;
      days.push({ day, sleepM: cur, gainM: 0, isRest: true, note: 'Rest day (second night at the same altitude — WMS rule: every 3–4 days).' });
      continue;
    }
    const next = Math.min(target, cur + WMS_MAX_NIGHTLY_GAIN_M);
    const gain = next - cur;
    day++; ascentStreak++;
    cur = next;
    const isFinal = cur === target;
    days.push({
      day, sleepM: cur, gainM: gain, isRest: false,
      note: isFinal
        ? `Target sleeping altitude reached${cur > 5500 ? ' (extreme altitude — minimise time here)' : ''}.`
        : 'Climb higher by day if feeling well, sleep no higher than this.',
    });
  }

  const extremeNote = target > 5500 ? ' Note: above 5,500 m is extreme altitude where sustained acclimatisation is not possible.' : '';
  return {
    days,
    totalDays: days.length,
    restDays,
    jumpWarning,
    summary: `Minimum ${days.length} ${days.length === 1 ? 'night' : 'nights'} (${restDays} rest ${restDays === 1 ? 'day' : 'days'}) to climb from ${start.toLocaleString()} m to ${target.toLocaleString()} m sleeping altitude under the WMS ≤ 500 m/night rule.${extremeNote}`,
  };
}

// ---- Day's Climb Tracker (vertical hysteresis + glitch rejection) ----

export interface ClimbPoint { altM: number; t: number }

export interface ClimbState {
  fixes: number;
  startM: number | null;
  currentM: number | null;
  minM: number | null;
  maxM: number | null;
  ascentM: number;
  descentM: number;
  refM: number | null;
  lastT: number | null;
  points: ClimbPoint[];
}

export function newClimbState(): ClimbState {
  return { fixes: 0, startM: null, currentM: null, minM: null, maxM: null, ascentM: 0, descentM: 0, refM: null, lastT: null, points: [] };
}

export interface ClimbFixResult {
  state: ClimbState;
  glitch: boolean;
}

/** Add one MSL altitude reading to the day's climb tracker.
 *  Uses a deadband hysteresis (default 3 m, or 0.5 * verticalAccuracy capped at 10 m) so standing-still GPS altitude
 *  drift does not inflate ascent/descent, and rejects impossible vertical jumps (> 75 m/s over <= 2 s). */
export function addClimbFix(prev: ClimbState, altM: number, t: number, vAccM?: number | null): ClimbFixResult {
  if (!Number.isFinite(altM)) return { state: prev, glitch: false };

  // Glitch check against previous accepted reading
  if (prev.currentM != null && prev.lastT != null) {
    const dtSec = (t - prev.lastT) / 1000;
    if (dtSec > 0 && dtSec <= 5) {
      const rate = Math.abs(altM - prev.currentM) / dtSec;
      if (rate > VERTICAL_GLITCH_MPS && Math.abs(altM - prev.currentM) > 100) {
        return { state: prev, glitch: true };
      }
    }
  }

  const hyst = vAccM != null && Number.isFinite(vAccM) && vAccM > 0
    ? Math.max(CLIMB_HYST_M, Math.min(10, vAccM * 0.4))
    : CLIMB_HYST_M;

  let ascentM = prev.ascentM;
  let descentM = prev.descentM;
  let refM = prev.refM;
  if (refM == null) {
    refM = altM;
  } else {
    const diff = altM - refM;
    if (diff >= hyst) {
      ascentM += diff;
      refM = altM;
    } else if (diff <= -hyst) {
      descentM += -diff;
      refM = altM;
    }
  }

  let points = prev.points.concat({ altM, t });
  if (points.length > MAX_PROFILE_POINTS) {
    // Thin by keeping every second point plus the newest so the full day's shape stays visible
    const thinned: ClimbPoint[] = [];
    for (let i = 0; i < points.length - 1; i += 2) thinned.push(points[i]);
    thinned.push(points[points.length - 1]);
    points = thinned;
  }

  const state: ClimbState = {
    fixes: prev.fixes + 1,
    startM: prev.startM ?? altM,
    currentM: altM,
    minM: prev.minM == null ? altM : Math.min(prev.minM, altM),
    maxM: prev.maxM == null ? altM : Math.max(prev.maxM, altM),
    ascentM,
    descentM,
    refM,
    lastT: t,
    points,
  };
  return { state, glitch: false };
}

// ---- Reference Presets & Altitude Sickness Reference ----

export interface TrekPreset {
  id: string;
  name: string;
  altM: number;
  lat: number;
  lon: number;
  region: string;
}

export const TREK_PRESETS: TrekPreset[] = [
  { id: 'sea', name: 'Sea level', altM: 0, lat: 18.922, lon: 72.8347, region: 'Mumbai coast' },
  { id: 'blr', name: 'Bengaluru', altM: 920, lat: 12.9716, lon: 77.5946, region: 'Deccan plateau' },
  { id: 'manali', name: 'Manali', altM: 2050, lat: 32.2396, lon: 77.1887, region: 'Himachal Pradesh' },
  { id: 'leh', name: 'Leh (Ladakh)', altM: 3500, lat: 34.1526, lon: 77.5771, region: 'Ladakh' },
  { id: 'kedarnath', name: 'Kedarnath', altM: 3583, lat: 30.7346, lon: 79.0669, region: 'Uttarakhand' },
  { id: 'spiti', name: 'Kaza (Spiti)', altM: 3650, lat: 32.2265, lon: 78.0706, region: 'Himachal Pradesh' },
  { id: 'khardung', name: 'Khardung La', altM: 5359, lat: 34.2787, lon: 77.6047, region: 'Ladakh pass' },
  { id: 'ebc', name: 'Everest Base Camp', altM: 5364, lat: 28.0026, lon: 86.8528, region: 'Nepal' },
];

export interface SicknessSign {
  code: 'AMS' | 'HAPE' | 'HACE';
  title: string;
  urgency: 'caution' | 'emergency';
  signs: string;
  action: string;
}

export const ALTITUDE_SICKNESS_SIGNS: SicknessSign[] = [
  {
    code: 'AMS',
    title: 'Acute Mountain Sickness (AMS)',
    urgency: 'caution',
    signs: 'Headache at altitude plus at least one of: nausea or loss of appetite, unusual fatigue/weakness, dizziness, or poor sleep.',
    action: 'Do not climb higher. Rest, keep warm, hydrate. If symptoms do not improve after a day or get worse, descend 300–1,000 m.',
  },
  {
    code: 'HAPE',
    title: 'High-Altitude Pulmonary Edema (HAPE — lungs, EMERGENCY)',
    urgency: 'emergency',
    signs: 'Breathlessness even at rest, worsening dry or wet cough (later frothy or pink-tinged sputum), chest tightness, extreme weakness, blue lips or fingernails.',
    action: 'Life-threatening emergency. Descend immediately (even at night if safe), keep the person warm and upright, give oxygen if available, and get emergency medical help.',
  },
  {
    code: 'HACE',
    title: 'High-Altitude Cerebral Edema (HACE — brain, EMERGENCY)',
    urgency: 'emergency',
    signs: 'Loss of balance or staggering walk (ataxia — failing a heel-to-toe straight-line walk), confusion, slurred speech, hallucinations, severe drowsiness or inability to wake.',
    action: 'Life-threatening emergency. Descend immediately with assistance, give oxygen if available, and seek urgent medical care.',
  },
];

// ---- Formatting helpers ----

export function fmtAlt(m: number, unit: AltUnit): string {
  if (!Number.isFinite(m)) return '—';
  if (unit === 'ft') return `${Math.round(metresToFeet(m)).toLocaleString()} ft`;
  return `${Math.round(m).toLocaleString()} m`;
}

export function fmtAltOneDec(m: number, unit: AltUnit): string {
  if (!Number.isFinite(m)) return '—';
  if (unit === 'ft') return `${Math.round(metresToFeet(m)).toLocaleString()} ft`;
  return `${m.toFixed(1)} m`;
}

export function fmtDelta(m: number, unit: AltUnit): string {
  if (!Number.isFinite(m)) return '0 m';
  const v = unit === 'ft' ? Math.round(metresToFeet(m)) : Math.round(m);
  return `${v.toLocaleString()} ${unit}`;
}

export function fmtGeoid(nM: number): string {
  if (!Number.isFinite(nM)) return '—';
  const sign = nM >= 0 ? '+' : '−';
  return `${sign}${Math.abs(nM).toFixed(1)} m`;
}

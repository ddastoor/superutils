// Solar Time & Sundial Maker (potentials #239-sibling, #245) — the reckoning, with no DOM (the unit suite runs it in
// Node with the real mathcore). Civil clocks keep a time-zone's mean time; the SUN keeps apparent solar time, which runs
// ahead or behind it through the year (the equation of time) and shifts with your longitude inside the zone. Solar noon
// — when the sun is highest — is mathcore's m_sun (NOAA's formulas); from it this file derives the sun's own time, the
// equation of time, and the hour-line angles of a horizontal sundial for a latitude. The compute (NOAA) is in the wasm
// engine; here is the arithmetic around it (§7) and the sundial geometry (a trig formula per hour line, like Coordinates).

/** Just the piece of mathcore this file needs (so the unit suite can pass the real engine, or a stub). */
export interface SunEngine {
  sun(y: number, mo: number, d: number, lat: number, lon: number): { rise: number | null; set: number | null; noon: number; polar: -1 | 0 | 1 };
}

export interface SolarDay {
  /** m_sun's solar noon — minutes after 00:00 UTC of the date. */
  noonUtcMin: number;
  /** when the sun is highest, in civil clock minutes after local midnight (may be < 0 or ≥ 1440 if it falls on the day before/after — wrap for display). */
  solarNoonCivilMin: number;
  /** the equation of time (apparent − mean solar time), minutes: positive = the sun is ahead of (faster than) the clock. */
  eotMin: number;
  /** sunrise / sunset in civil clock minutes (null in the polar day/night). */
  riseCivilMin: number | null;
  setCivilMin: number | null;
  polar: -1 | 0 | 1;
}

/** The day's solar figures for a location, given the civil UTC offset (minutes east of UTC) that applies on that date. */
export function solarDay(m: SunEngine, y: number, mo: number, d: number, lat: number, lon: number, zoneOffsetMin: number): SolarDay {
  const s = m.sun(y, mo, d, lat, lon);
  // EoT = apparent − mean. At solar noon apparent = 12:00 (720 min); mean solar time there = noonUtc + lon·4 min
  // (east is later in UTC terms → +4 min a degree). EoT is longitude-independent (noonUtc shifts −4 min a degree with lon).
  const eotMin = 720 - (s.noon + lon * 4);
  const toCivil = (min: number | null) => (min == null ? null : min + zoneOffsetMin);
  return {
    noonUtcMin: s.noon,
    solarNoonCivilMin: s.noon + zoneOffsetMin,
    eotMin,
    riseCivilMin: toCivil(s.rise),
    setCivilMin: toCivil(s.set),
    polar: s.polar,
  };
}

/** Apparent solar time (minutes after solar midnight) for a civil clock time (minutes after local midnight) on a day
 *  whose solar noon falls at `solarNoonCivilMin`. Solar time = civil − (when the sun is highest − 12:00). */
export function solarTimeMin(civilMin: number, solarNoonCivilMin: number): number {
  return civilMin - (solarNoonCivilMin - 720);
}

/** The whole-year equation-of-time curve (one point a day), in minutes. EoT is the same everywhere, so only the year is
 *  needed; computed at longitude 0 (so solar noon ≈ 720 − EoT and the longitude term vanishes). */
export function eotYear(m: SunEngine, year: number): Array<{ day: number; date: [number, number, number]; eot: number }> {
  const out: Array<{ day: number; date: [number, number, number]; eot: number }> = [];
  let day = 1;
  for (let mo = 1; mo <= 12; mo++) {
    const dim = daysInMonth(year, mo);
    for (let d = 1; d <= dim; d++) { out.push({ day, date: [year, mo, d], eot: 720 - m.sun(year, mo, d, 0, 0).noon }); day++; }
  }
  return out;
}

export function daysInMonth(y: number, mo: number): number { return new Date(Date.UTC(y, mo, 0)).getUTCDate(); }
export function dayOfYear(y: number, mo: number, d: number): number {
  return Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1;
}

// ---------------------------------------------------------------- the horizontal sundial
/** The hour-line angle from the noon line, for the hour angle H (degrees from local apparent noon; + = afternoon/west-to-
 *  east). A horizontal dial: tan(θ) = sin(φ) · tan(H). Signed; |φ| is used so both hemispheres give the same geometry
 *  (the reading sense and which way the style points differ — see `dialNorth`). Returns degrees in (−90, 90). */
export function hourLineAngle(latDeg: number, Hdeg: number): number {
  const phi = Math.abs(latDeg) * Math.PI / 180, H = Hdeg * Math.PI / 180;
  // atan2 keeps the sign of H and stays finite at H = ±90°.
  return Math.atan2(Math.sin(phi) * Math.sin(H), Math.cos(H)) * 180 / Math.PI;
}

/** A sundial's hour lines for a latitude, for the whole hours from `fromH` to `toH` o'clock (default 6…18). Each line's
 *  angle (degrees clockwise from the noon line, which points to the raised pole) and its hour. */
export interface HourLine { hour: number; angleDeg: number }
export function sundialHours(latDeg: number, fromH = 6, toH = 18): HourLine[] {
  const south = latDeg < 0, out: HourLine[] = [];
  for (let h = fromH; h <= toH; h++) {
    const Hdeg = (h - 12) * 15; // 15° an hour from noon; morning negative
    let a = hourLineAngle(latDeg, Hdeg);
    if (south) a = -a; // the southern dial is the mirror image (the sun runs the other way across the sky)
    out.push({ hour: h, angleDeg: a });
  }
  return out;
}

/** The gnomon's angle above the dial plate = |latitude| (its straight edge, the style, points at the raised celestial pole). */
export function gnomonAngle(latDeg: number): number { return Math.abs(latDeg); }
/** Which way the style points: true north in the northern hemisphere, true south in the southern. */
export function dialNorth(latDeg: number): 'north' | 'south' { return latDeg < 0 ? 'south' : 'north'; }

/** A horizontal dial is poor near the equator (the hour lines crowd together — sin φ → 0). True below ~15°. */
export function dialPoor(latDeg: number): boolean { return Math.abs(latDeg) < 15; }

// ---------------------------------------------------------------- words
/** minutes after midnight → "6:12 am" / "12:40 pm" (12-hour) or "18:12" (24-hour), wrapping into 0…1440. */
export function fmtClock(min: number, h24 = false): string {
  let m = Math.round(min) % 1440; if (m < 0) m += 1440;
  const hh = Math.floor(m / 60), mm = m % 60;
  if (h24) return `${hh}:${String(mm).padStart(2, '0')}`;
  const ap = hh < 12 ? 'am' : 'pm', h = hh % 12 || 12;
  return `${h}:${String(mm).padStart(2, '0')} ${ap}`;
}
/** an equation-of-time value in words: "the sun is 14 min ahead of the clock" / "behind" / "with". */
export function eotWords(eotMin: number): string {
  const a = Math.abs(eotMin), n = a < 0.5 ? 0 : Math.round(a);
  if (!n) return 'the sun keeps almost exactly clock time today';
  return `the sun is about ${n} min ${eotMin > 0 ? 'ahead of' : 'behind'} the clock today`;
}
/** a signed minute span: "+14 min" / "−6 min" / "0 min". */
export function fmtSigned(min: number): string {
  const r = Math.round(min);
  return r > 0 ? `+${r} min` : r < 0 ? `−${-r} min` : '0 min';
}

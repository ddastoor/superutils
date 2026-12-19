// Solar Time & Sundial Maker — the sun/EoT reckoning (over the real mathcore) and the sundial geometry.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const ref = JSON.parse(readFileSync(join(here, '..', 'fixtures', 'solar', 'reference.json'), 'utf8'));
const sunpos = JSON.parse(readFileSync(join(here, '..', 'fixtures', 'solar', 'sunpos.json'), 'utf8'));

export default async (t, { load, wasm }) => {
  const S = await load('/src/lib/solar.ts');
  const e = await wasm('mathcore');
  const { bindMathcore } = await load('/src/wasm/mathcore.ts');
  const m = bindMathcore(e);

  // --- the equation of time, from m_sun's solar noon, against NOAA's independent closed form (±0.8 min) ---
  let maxEot = 0;
  for (const { date: [y, mo, d], eot } of ref.eot) {
    const got = S.solarDay(m, y, mo, d, 0, 0, 0).eotMin;
    maxEot = Math.max(maxEot, Math.abs(got - eot));
    t.near(got, eot, 0.8, `EoT ${y}-${mo}-${d}`);
  }
  t.ok(maxEot < 0.8, `EoT within ${maxEot.toFixed(2)} min of NOAA`);

  // EoT turning points and signs (sun fast in early Nov, slow in mid-Feb)
  t.ok(S.solarDay(m, 2026, 11, 3, 0, 0, 0).eotMin > 16, 'sun ~16.5 min ahead on 3 Nov');
  t.ok(S.solarDay(m, 2026, 2, 11, 0, 0, 0).eotMin < -14, 'sun ~14 min behind on 11 Feb');
  t.near(S.solarDay(m, 2026, 4, 15, 0, 0, 0).eotMin, 0, 0.8, 'EoT ~0 on 15 Apr');

  // --- solar noon in civil time, against the NOAA-derived reference (±1.5 min) ---
  for (const c of ref.cities) {
    const [y, mo, d] = c.date;
    const got = S.solarDay(m, y, mo, d, c.lat, c.lon, c.zoneOffsetMin).solarNoonCivilMin;
    t.near(got, c.solarNoonCivilMin, 1.5, `solar noon ${c.name}`);
  }
  // Mumbai (72.9°E) is west of the 82.5°E IST meridian, so the sun reaches it ~38 min late; with 11 Feb's slow sun, solar noon ~12:53 IST
  const mum = S.solarDay(m, 2026, 2, 11, 19.076, 72.8777, 330).solarNoonCivilMin;
  t.ok(mum > 12 * 60 + 48 && mum < 12 * 60 + 58, 'Mumbai solar noon ~12:53 IST');
  // Guwahati (91.7°E) is east of the IST meridian, so the sun reaches it ~37 min early; with 3 Nov's fast sun, solar noon ~11:07 IST
  const guw = S.solarDay(m, 2026, 11, 3, 26.1445, 91.7362, 330).solarNoonCivilMin;
  t.ok(guw > 11 * 60 + 2 && guw < 11 * 60 + 12, 'Guwahati solar noon ~11:07 IST');

  // EoT is longitude-independent (same value computed at two far longitudes)
  t.near(S.solarDay(m, 2026, 7, 26, 0, 0, 0).eotMin, S.solarDay(m, 2026, 7, 26, 0, 150, 600).eotMin, 0.05, 'EoT lon-independent');

  // --- the sun's position (azimuth / elevation) from m_sun_pos, against astral (NOAA), 288 points ---
  let maxEl = 0, maxAz = 0, nAz = 0;
  for (const p of sunpos.points) {
    const [y, mo, d] = p.date;
    const g = m.sunPos(y, mo, d, p.minute, p.lat, p.lon);
    t.near(g.elevation, p.elevation, 0.1, `elevation ${p.name} ${y}-${mo}-${d} ${p.minute}m`);
    maxEl = Math.max(maxEl, Math.abs(g.elevation - p.elevation));
    // azimuth is ill-defined near the zenith (it swings fast); astral and NOAA agree to ~0.1° elsewhere
    if (p.elevation < 86) {
      let da = Math.abs(g.azimuth - p.azimuth); if (da > 180) da = 360 - da;
      maxAz = Math.max(maxAz, da); nAz++;
      t.ok(da < 0.2, `azimuth ${p.name} ${y}-${mo}-${d} ${p.minute}m (off ${da.toFixed(3)}°, got ${g.azimuth.toFixed(2)} vs ${p.azimuth})`);
    }
  }
  t.ok(maxEl < 0.1, `elevation within ${maxEl.toFixed(3)}° of astral (288 points)`);
  t.ok(maxAz < 0.2, `azimuth within ${maxAz.toFixed(3)}° of astral (${nAz} points away from the zenith)`);
  // the azimuth is clockwise from true north: due south at solar noon in the northern hemisphere
  const noonAz = m.sunPos(2026, 3, 20, 720 - 77.209 * 4 - S.solarDay(m, 2026, 3, 20, 28.6139, 77.209, 0).eotMin, 28.6139, 77.209).azimuth;
  t.near(noonAz, 180, 0.5, 'northern-hemisphere solar noon → due south (≈180°)');
  // the midnight sun: at Tromsø on the June solstice the sun never sets, so the elevation is > 0 even near local midnight (≈ 22:00 UTC)
  t.ok(m.sunPos(2026, 6, 21, 1320, 69.6496, 18.956).elevation > 0, 'Tromsø midnight sun (elevation > 0 near local midnight on the June solstice)');
  // the polar night: at Tromsø on the December solstice the sun never rises, so the elevation is < 0 even at local noon (≈ 11:00 UTC)
  t.ok(m.sunPos(2026, 12, 21, 660, 69.6496, 18.956).elevation < 0, 'Tromsø polar night (elevation < 0 at local noon on the December solstice)');

  // --- solarTimeMin ---
  t.eq(S.solarTimeMin(720, 720), 720, 'noon civil = noon solar when solar noon is 12:00');
  t.eq(S.solarTimeMin(720, 740), 700, 'clock ahead of the sun by 20 min → solar time 20 min behind');
  t.eq(S.solarTimeMin(600, 690), 630, 'sun highest at 11:30 → solar time runs 30 min ahead of the clock');

  // --- eotYear ---
  const yr = S.eotYear(m, 2026);
  t.eq(yr.length, 365, '2026 has 365 days');
  t.eq(yr[0].day, 1, 'first day is 1');
  t.eq(yr[364].day, 365, 'last day is 365');
  // the curve crosses zero four times and reaches its two humps
  t.ok(Math.max(...yr.map((p) => p.eot)) > 16, 'November hump ~+16 min');
  t.ok(Math.min(...yr.map((p) => p.eot)) < -14, 'February dip ~-14 min');
  const zeros = yr.filter((p, i) => i > 0 && Math.sign(p.eot) !== Math.sign(yr[i - 1].eot)).length;
  t.ok(zeros === 4, `EoT crosses zero 4 times (got ${zeros})`);
  // a leap year has 366
  t.eq(S.eotYear(m, 2028).length, 366, '2028 is a leap year');

  // --- hour-line angles ---
  t.near(S.hourLineAngle(45, 0), 0, 1e-9, 'noon line at 0°');
  t.near(S.hourLineAngle(45, 90), 90, 1e-6, '6pm at 90° (H=90)');
  t.near(S.hourLineAngle(45, -90), -90, 1e-6, '6am at -90°');
  t.near(S.hourLineAngle(90, 37), 37, 1e-9, 'at the pole θ=H (equatorial-like)');
  t.near(S.hourLineAngle(0, 45), 0, 1e-9, 'at the equator every line collapses to 0');
  // a known mid-latitude value: φ=45°, H=45° → atan(sin45·tan45) = atan(0.7071) = 35.264°
  t.near(S.hourLineAngle(45, 45), 35.2644, 1e-3, 'φ=45°, 3pm → 35.26°');
  // signed and odd in H
  t.near(S.hourLineAngle(51.5, 30), -S.hourLineAngle(51.5, -30), 1e-9, 'odd in H');
  // |φ| is used: north and south give the same magnitude
  t.near(S.hourLineAngle(45, 60), S.hourLineAngle(-45, 60), 1e-9, 'uses |φ|');

  // --- sundialHours ---
  const h = S.sundialHours(51.5);
  t.eq(h.length, 13, '6..18 is 13 lines');
  t.eq(h[6].hour, 12, 'the 7th is noon');
  t.near(h[6].angleDeg, 0, 1e-9, 'noon line at 0');
  t.ok(h[0].angleDeg < 0 && h[12].angleDeg > 0, 'morning left, afternoon right (north)');
  // southern hemisphere mirrors
  const hs = S.sundialHours(-33.87);
  t.ok(hs[0].angleDeg > 0 && hs[12].angleDeg < 0, 'southern dial mirrored');
  t.near(hs[6].angleDeg, 0, 1e-9, 'southern noon still 0');

  // --- gnomon / north / poor ---
  t.near(S.gnomonAngle(51.5), 51.5, 1e-9, 'gnomon = |lat|');
  t.near(S.gnomonAngle(-33.87), 33.87, 1e-9, 'gnomon = |lat| (south)');
  t.eq(S.dialNorth(45), 'north', 'style points north in the N hemisphere');
  t.eq(S.dialNorth(-45), 'south', 'style points south in the S hemisphere');
  t.ok(S.dialPoor(10) && !S.dialPoor(20), 'a horizontal dial is poor below ~15°');

  // --- words ---
  t.eq(S.fmtClock(12 * 60 + 40), '12:40 pm', '12:40 pm');
  t.eq(S.fmtClock(6 * 60 + 5), '6:05 am', '6:05 am');
  t.eq(S.fmtClock(18 * 60 + 12, true), '18:12', '24-hour');
  t.eq(S.fmtClock(0), '12:00 am', 'midnight');
  t.eq(S.fmtClock(-30), '11:30 pm', 'wraps negative');
  t.eq(S.fmtClock(1470), '12:30 am', 'wraps past 1440');
  t.ok(S.eotWords(14).includes('ahead'), 'ahead');
  t.ok(S.eotWords(-6).includes('behind'), 'behind');
  t.ok(S.eotWords(0.2).includes('almost'), 'with the clock');
  t.eq(S.fmtSigned(14), '+14 min', '+14');
  t.eq(S.fmtSigned(-6), '−6 min', '−6');
  t.eq(S.fmtSigned(0.1), '0 min', '0');

  // --- dayOfYear / daysInMonth ---
  t.eq(S.dayOfYear(2026, 1, 1), 1, '1 Jan is day 1');
  t.eq(S.dayOfYear(2026, 12, 31), 365, '31 Dec is day 365');
  t.eq(S.daysInMonth(2026, 2), 28, 'Feb 2026 has 28');
  t.eq(S.daysInMonth(2028, 2), 29, 'Feb 2028 has 29');
};

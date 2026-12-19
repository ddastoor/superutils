// Solar Panel Helper — the tilt rules, the clear-sky optimum, the panel-check advice and the day's sun path (over the
// real mathcore's m_sun_pos), plus the device-orientation → panel tilt/facing helper.
export default async (t, { load, wasm }) => {
  const P = await load('/src/lib/solarpanel.ts');
  const Se = await load('/src/lib/sensors.ts');
  const e = await wasm('mathcore');
  const { bindMathcore } = await load('/src/wasm/mathcore.ts');
  const m = bindMathcore(e);

  // --- the standard rules ---
  t.eq(P.equatorAzimuth(28.6), 180, 'northern hemisphere faces south');
  t.eq(P.equatorAzimuth(-33.9), 0, 'southern hemisphere faces north');
  t.eq(P.equatorAzimuth(0), 180, 'the equator: south returned');
  t.near(P.ruleTilt(28.6), 28.6, 1e-9, 'year-round tilt ≈ |lat|');
  t.eq(P.ruleTilt(95), 90, 'tilt clamped to 90');
  t.eq(P.ruleTilt(-40), 40, '|lat| for the south');
  const seas = P.seasonalTilts(40);
  t.eq(seas.summer, 25, 'summer = |lat| − 15'); t.eq(seas.equinox, 40, 'equinox = |lat|'); t.eq(seas.winter, 55, 'winter = |lat| + 15');
  t.eq(P.seasonalTilts(10).summer, 0, 'summer tilt clamped at 0');

  // --- the sun vector and the panel normal ---
  const up = P.sunVector(0, 90); t.near(up[2], 1, 1e-9, 'sun overhead → up vector'); t.near(Math.hypot(up[0], up[1]), 0, 1e-9, 'overhead has no horizontal');
  const due = P.sunVector(90, 0); t.near(due[0], 1, 1e-9, 'sun due east on the horizon → +east'); t.near(due[1], 0, 1e-9, 'no north'); t.near(due[2], 0, 1e-9, 'no up');
  const nflat = P.panelNormal(0, 180); t.near(nflat[2], 1, 1e-9, 'flat panel normal points up');
  const nvert = P.panelNormal(90, 180); t.near(nvert[1], -1, 1e-9, 'a vertical south-facing panel normal points south'); t.near(nvert[2], 0, 1e-9, 'no up');
  // a panel aimed at the sun catches all of it (cos incidence 1)
  const v = P.sunVector(135, 40), n = P.panelNormal(50, 135);
  t.near(v[0] * n[0] + v[1] * n[1] + v[2] * n[2], 1, 1e-9, 'a panel square to the sun: cos incidence = 1');

  // --- clear-sky DNI ---
  t.eq(P.clearSkyDni(0), 0, 'no beam at the horizon'); t.eq(P.clearSkyDni(-5), 0, 'none below');
  t.ok(P.clearSkyDni(90) > 0.69 && P.clearSkyDni(90) < 0.71, 'overhead DNI ≈ 0.70 (0.7^airmass, airmass ≈ 1)');
  t.ok(P.clearSkyDni(60) > P.clearSkyDni(20) && P.clearSkyDni(20) > P.clearSkyDni(5), 'DNI rises with elevation');

  // --- the clear-sky optimum tilt (over the real sun) ---
  for (const [lat, lon] of [[28.6, 77.2], [51.5, -0.13], [-33.9, 151.2]]) {
    const o = P.optimalTilt(m, lat, lon);
    t.eq(o.azimuth, P.equatorAzimuth(lat), `optimum faces the equator (lat ${lat})`);
    t.ok(o.tilt >= Math.abs(lat) - 22 && o.tilt <= Math.abs(lat) + 5, `optimum tilt near |lat| (lat ${lat}: got ${o.tilt}°)`);
    t.ok(o.gainVsFlat > 1.02, `the optimum beats a flat panel (lat ${lat}: ×${o.gainVsFlat.toFixed(3)})`);
  }
  // near the equator the optimum is nearly flat
  t.ok(P.optimalTilt(m, 2, 30).tilt <= 12, 'near the equator the best tilt is small');

  // --- panelCheck advice ---
  const good = P.panelCheck(30, 182, 30, 180); t.ok(good.good && /good/.test(good.tiltAdvice) && /good/.test(good.facingAdvice), 'within 5° of each is good');
  const steep = P.panelCheck(45, 180, 30, 180); t.ok(!steep.good && /flatter/.test(steep.tiltAdvice), 'too steep → lay it flatter');
  const shallow = P.panelCheck(15, 180, 30, 180); t.ok(/steeper/.test(shallow.tiltAdvice), 'too shallow → raise it steeper');
  const left = P.panelCheck(30, 200, 30, 180); t.ok(/left \(anticlockwise\)/.test(left.facingAdvice), 'facing clockwise of target → turn left'); // 200 is CW of 180
  const right = P.panelCheck(30, 160, 30, 180); t.ok(/right \(clockwise\)/.test(right.facingAdvice), 'facing anticlockwise of target → turn right');
  const flat = P.panelCheck(1, null, 30, 180); t.ok(!flat.good && /clear slope/.test(flat.facingAdvice), 'a flat phone: pick a side first');
  t.eq(P.angleDiff(350, 10), 20, 'angleDiff wraps (350→10 = +20)');
  t.eq(P.angleDiff(10, 350), -20, 'angleDiff wraps the other way');

  // --- the day's sun path (over the real sun), cross-checked against m_sun's rise/set ---
  const dp = P.dayPath(m, 2026, 3, 20, 28.6139, 77.209, 330); // Delhi, IST, equinox
  t.ok(dp.samples.length === 145, '10-min samples across the day (145)');
  t.ok(dp.riseMin != null && dp.setMin != null && dp.riseMin < dp.noonMin && dp.noonMin < dp.setMin, 'rise < noon < set');
  t.near(dp.peakElev, 90 - Math.abs(28.6139 - 0), 1.2, 'equinox peak elevation ≈ 90 − |lat| (decl ≈ 0)');
  // m_sun's rise/set (minutes after 0:00 UTC) → civil, within ~10 min of the elevation zero-crossing
  const s = m.sun(2026, 3, 20, 28.6139, 77.209);
  t.near(dp.riseMin, s.rise + 330, 10, 'dayPath sunrise ≈ m_sun sunrise');
  t.near(dp.setMin, s.set + 330, 10, 'dayPath sunset ≈ m_sun sunset');
  t.ok(dp.daylightMin > 11 * 60 && dp.daylightMin < 13 * 60, 'the equinox is about 12 h of daylight');
  // polar day / night at Tromsø
  t.eq(P.dayPath(m, 2026, 6, 21, 69.65, 18.96, 60).polar, 1, 'Tromsø June: up all day');
  t.eq(P.dayPath(m, 2026, 12, 21, 69.65, 18.96, 60).polar, -1, 'Tromsø December: down all day');
  t.eq(P.dayPath(m, 2026, 6, 21, 69.65, 18.96, 60).daylightMin, 1440, 'polar day = 24 h');

  // --- the device-orientation → panel helper (sensors.ts) ---
  const flatP = Se.panelFromDevice(0, 0, 0); t.near(flatP.tilt, 0, 1e-9, 'phone flat → tilt 0'); // facing undefined
  t.eq(flatP.facing, null, 'a flat phone has no facing');
  const vert = Se.panelFromDevice(0, 90, 0); t.near(vert.tilt, 90, 1e-6, 'phone upright → tilt 90°');
  // tilted back 30° (top edge up): a 30° surface
  const t30 = Se.panelFromDevice(0, 30, 0); t.near(t30.tilt, 30, 1e-6, 'tilted 30° back → 30° surface');
  t.ok(t30.facing != null, 'a tilted phone has a facing');

  // --- words ---
  t.eq(P.compass16(0), 'N'); t.eq(P.compass16(180), 'S'); t.eq(P.compass16(90), 'E'); t.eq(P.compass16(315), 'NW'); t.eq(P.compass16(360), 'N');
  t.eq(P.fmtHM(90), '1 h 30 min'); t.eq(P.fmtHM(45), '45 min'); t.eq(P.fmtDeg(28.6), '29°');
};

// True North: geo.wasm's World Magnetic Model (g_declination) against pygeomag — the faithful Python port of NOAA's
// geomag70 with the official WMM-2025 coefficients — so declination / inclination / field must match
// (tests/fixtures/wmm/reference.json, scripts/make-wmm-reference.py) — and the pure lib src/lib/truenorth.ts
// (the magnetic↔true conversions, the wording, the decimal year).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export default async (t, { load, wasm, root }) => {
  const { bindGeo } = await load('/src/wasm/geo.ts');
  const T = await load('/src/lib/truenorth.ts');
  const g = bindGeo(await wasm('geo'));
  const ref = JSON.parse(readFileSync(join(root, 'tests/fixtures/wmm/reference.json'), 'utf8'));

  // ---- geo.wasm's WMM == pygeomag's, point for point
  let worstD = 0, worstI = 0, worstF = 0, n = 0;
  for (const r of ref.rows) {
    const x = g.declination(r.lat, r.lon, r.year);
    // declination near the magnetic poles is ill-conditioned; compare it only where the horizontal field is real
    if (r.h > 1000) { worstD = Math.max(worstD, Math.abs(x.declination - r.d)); }
    worstI = Math.max(worstI, Math.abs(x.inclination - r.i));
    worstF = Math.max(worstF, Math.abs(x.field - r.f));
    n++;
  }
  t.ok(worstD < 1e-3, `declination matches pygeomag over ${n} points (worst Δ ${worstD.toExponential(2)}°)`);
  t.ok(worstI < 1e-3, `inclination matches (worst Δ ${worstI.toExponential(2)}°)`);
  t.ok(worstF < 1e-2, `total field matches (worst Δ ${worstF.toExponential(2)} nT)`);

  // ---- a few named spots read sensibly (the real declination there, 2026)
  const delhi = g.declination(28.6139, 77.2090, 2026.0);
  t.near(delhi.declination, 1.3, 0.2, `Delhi declination ~+1.3° E (${delhi.declination.toFixed(2)})`);
  t.ok(delhi.inLifespan, 'a 2026 date is within the model life span');
  const sydney = g.declination(-33.9, 151.2, 2026.0);
  t.near(sydney.declination, 12.8, 0.3, `Sydney declination ~+12.8° E (${sydney.declination.toFixed(2)})`);
  t.ok(!g.declination(28.6, 77.2, 2031.0).inLifespan, 'a 2031 date is flagged outside the life span (still computed)');
  t.ok(g.declination(28.6, 77.2, 2031.0).field > 0, 'and still returns a field');

  // ---- the lib: magnetic ↔ true conversions
  t.near(T.trueFromMagnetic(90, 1.3), 91.3, 1e-9, 'true = magnetic + declination (east positive)');
  t.near(T.trueFromMagnetic(359, 5), 4, 1e-9, 'it wraps past 360');
  t.near(T.magneticFromTrue(91.3, 1.3), 90, 1e-9, 'magnetic = true − declination');
  t.near(T.magneticFromTrue(2, 5), 357, 1e-9, 'it wraps below 0');
  t.near(T.trueFromMagnetic(10, -8), 2, 1e-9, 'a west (negative) declination subtracts');
  t.eq(T.norm360(-90), 270, 'norm360 of −90 is 270');
  t.eq(T.norm360(450), 90, 'norm360 of 450 is 90');

  // ---- the wording and formatting
  t.eq(T.fmtDeclination(1.34), '1.3° E', 'east declination');
  t.eq(T.fmtDeclination(-3.9), '3.9° W', 'west declination');
  t.eq(T.fmtDeclination(0.01), '0.0°', 'near zero: no side');
  t.ok(/add 1\.3° to a compass bearing/i.test(T.declinationWords(1.3)), 'east: add to a compass bearing');
  t.ok(/subtract 4\.0° from a compass bearing/i.test(T.declinationWords(-4.0)), 'west: subtract');
  t.ok(/already points true/i.test(T.declinationWords(0.0)), 'zero: the compass already points true');
  t.eq(T.fmtBearing(47), '47° (NE)', 'a bearing with its compass point');
  t.eq(T.fmtBearing(-1), '359° (N)', 'a bearing normalised and named');

  // ---- the decimal year
  t.near(T.decimalYear(new Date('2026-01-01T00:00:00Z')), 2026.0, 1e-6, 'New Year is the whole year');
  t.ok(Math.abs(T.decimalYear(new Date('2026-07-02T12:00:00Z')) - 2026.5) < 0.01, 'mid-year is ~.5');
};

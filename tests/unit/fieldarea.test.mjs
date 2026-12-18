// Field Area by Walking: geo.wasm's geodesic polygon area (g_poly_*) against GeographicLib's PolygonArea — the same
// library, the Python original of the C geo.wasm compiles, so it must match to the sub-millimetre
// (tests/fixtures/fieldarea/reference.json, scripts/make-fieldarea-reference.py) — and the pure lib src/lib/fieldarea.ts
// (the result from injected corners, the rough GPS uncertainty, the units and the wording).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export default async (t, { load, wasm, root }) => {
  const { bindGeo } = await load('/src/wasm/geo.ts');
  const F = await load('/src/lib/fieldarea.ts');
  const g = bindGeo(await wasm('geo'));
  const ref = JSON.parse(readFileSync(join(root, 'tests/fixtures/fieldarea/reference.json'), 'utf8'));

  // ---- geo.wasm's polygon area == GeographicLib's, field for field
  let worstA = 0, worstP = 0;
  for (const [name, d] of Object.entries(ref.fields)) {
    const got = g.area(d.points);
    const dA = Math.abs(got.area - d.area), dP = Math.abs(got.perimeter - d.perimeter);
    worstA = Math.max(worstA, dA); worstP = Math.max(worstP, dP);
    t.ok(dA < 1e-3, `${name}: area ${got.area.toFixed(4)} m² = GeographicLib's ${d.area.toFixed(4)} (Δ ${dA.toExponential(2)})`);
    t.ok(dP < 1e-6, `${name}: perimeter ${got.perimeter.toFixed(4)} m = ${d.perimeter.toFixed(4)} (Δ ${dP.toExponential(2)})`);
    t.ok(got.area > 0, `${name}: a positive area`);
  }
  t.ok(worstA < 1e-3 && worstP < 1e-6, `worst area Δ ${worstA.toExponential(2)} m², perimeter Δ ${worstP.toExponential(2)} m`);

  // ---- the area does not depend on where the walk starts, nor on the direction round
  const sq = ref.fields['square-100m-delhi'].points;
  const rot = [...sq.slice(2), ...sq.slice(0, 2)];           // start at a different corner
  const rev = [...sq].reverse();                             // walk the other way round
  t.near(g.area(rot).area, g.area(sq).area, 1e-6, 'the start corner does not change the area');
  t.near(g.area(rev).area, g.area(sq).area, 1e-6, 'walking clockwise or anticlockwise gives the same area');

  // ---- the lib's result from injected corners
  const areaFn = (pts) => g.area(pts);
  const corners = (pts) => pts.map((p, i) => ({ id: i, lat: p[0], lon: p[1], acc: 6, t: i }));
  const farm = ref.fields['farm-400x300-punjab'];
  const r = F.fieldResult(corners(farm.points), areaFn);
  t.eq(r.n, 4, 'four corners');
  t.near(r.area, farm.area, 1e-3, 'the lib returns the geodesic area');
  t.near(r.perimeter, farm.perimeter, 1e-6, 'and the perimeter');

  // fewer than three corners enclose no area
  t.eq(F.fieldResult([], areaFn).area, 0, 'no corners: no area');
  t.eq(F.fieldResult(corners([[28.6, 77.2]]), areaFn).area, 0, 'one corner: no area');
  t.eq(F.fieldResult(corners([[28.6, 77.2], [28.6, 77.201]]), areaFn).area, 0, 'two corners: no area');
  t.eq(F.fieldResult(corners([[28.6, 77.2], [28.6, 77.201]]), areaFn).perimeter, 0, 'two corners: no perimeter');
  // three corners at one point: no area (degenerate)
  t.near(F.fieldResult(corners([[28.6, 77.2], [28.6, 77.2], [28.6, 77.2]]), areaFn).area, 0, 1e-6, 'a point repeated: no area');

  // ---- the rough GPS uncertainty: perimeter × acc / 2
  t.near(F.areaUncertainty(400, 6), 1200, 1e-9, '400 m boundary at ±6 m ≈ ±1200 m²');
  t.eq(F.areaUncertainty(0, 6), 0, 'no boundary: no uncertainty');
  t.eq(F.areaUncertainty(400, 0), 0, 'no accuracy: no uncertainty');

  // ---- the units: the same factors as the Unit Converter (square metres per unit)
  const units = Object.fromEntries(F.AREA_UNITS.map((u) => [u.id, u.m2]));
  t.near(units.acre, 4046.8564224, 1e-9, 'an acre is 4046.8564224 m²');
  t.near(units.hectare, 1e4, 1e-9, 'a hectare is 10,000 m²');
  t.near(units.m2, 1, 1e-12, 'a square metre is 1 m²');
  t.near(units.ft2, 0.09290304, 1e-12, 'a square foot');
  t.near(units.guntha, 101.17141056, 1e-9, 'a guntha');
  t.near(units.bigha, 2508.38208, 1e-9, 'a bigha (UP)');
  // one acre in acres is 1
  t.ok(F.fmtArea(4046.8564224, 'acre').startsWith('1 acre'), `one acre reads "${F.fmtArea(4046.8564224, 'acre')}"`);
  t.ok(F.fmtArea(1e4, 'hectare').startsWith('1 hectare'), `a hectare reads "${F.fmtArea(1e4, 'hectare')}"`);
  // a big area gets thousands separators, rounded to four significant figures (not false GPS precision)
  t.eq(F.fmtArea(119617.57, 'm2'), '119,600 square metres', `119617.57 m² reads "${F.fmtArea(119617.57, 'm2')}"`);
  t.eq(F.areaUnit('nope').id, 'acre', 'an unknown unit falls back to acres');

  // ---- the perimeter and accuracy wording
  t.eq(F.fmtPerimeter(399), '399 m', 'under a kilometre: metres');
  t.eq(F.fmtPerimeter(1398.266), '1.4 km', 'over a kilometre: km');
  t.eq(F.fmtAcc(6), '±6 m', 'accuracy in metres');
  t.eq(F.fmtAcc(1500), '±1.5 km', 'a very poor fix in km');
};

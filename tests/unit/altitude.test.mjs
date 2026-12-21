// Unit tests for Altitude & Trek Helper (potentials #243):
// 1. geo.wasm EGM96 15' geoid engine (GeographicLib 12-point bicubic & bilinear) vs independent PROJ us_nga_egm96_15.tif
//    reference values, pole longitude-independence, antimeridian wrap, malformed PGM rejection & memory free.
// 2. US Standard Atmosphere 1976 barometric pressure & effective oxygen % + IAPWS-95 water boiling point vs NIST Steam Tables.
// 3. Wilderness Medical Society (WMS) acclimatisation bands & day-by-day sleeping-altitude schedule (> 3,000 m rule).
// 4. Day's climb hysteresis tracker, vertical glitch rejection & profile point thinning.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export default async (t, { load, root }) => {
  const { bindGeo } = await load('/src/wasm/geo.ts');
  const alt = await load('/src/lib/altitude.ts');

  // ---- 1. geo.wasm EGM96 geoid engine ----
  const wasmBytes = readFileSync(join(root, 'src/wasm/bin/geo.wasm'));
  const mod = await WebAssembly.compile(wasmBytes);
  const inst = await WebAssembly.instantiate(mod, {
    wasi_snapshot_preview1: {
      proc_exit: () => {}, fd_close: () => 0, fd_write: () => 0, fd_seek: () => 0, fd_read: () => 0,
      environ_sizes_get: () => 0, environ_get: () => 0, args_sizes_get: () => 0, args_get: () => 0,
      clock_time_get: () => 0, random_get: () => 0,
    },
  });
  const geo = bindGeo(inst.exports);

  t.eq(geo.geoidLoaded(), false, 'geoid not loaded initially');
  t.eq(geo.geoidHeight(12.97, 77.59), null, 'geoidHeight returns null before grid loaded');

  // Malformed PGM inputs must be cleanly rejected
  const enc = (s) => new TextEncoder().encode(s);
  t.eq(geo.geoidLoad(new Uint8Array(0)), false, 'empty PGM rejected');
  t.eq(geo.geoidLoad(enc('P6\n1440 721\n65535\n')), false, 'wrong PGM magic P6 rejected');
  t.eq(geo.geoidLoad(enc('P5\n# Offset -108\n1440 721\n65535\n')), false, 'missing Scale rejected');
  t.eq(geo.geoidLoad(enc('P5\n# Offset -108\n# Scale -0.003\n4 3\n65535\n' + '\0'.repeat(24))), false, 'negative Scale rejected');
  t.eq(geo.geoidLoad(enc('P5\n# Offset -108\n# Scale 0.003\n4 3\n255\n' + '\0'.repeat(24))), false, 'maxval != 65535 rejected');
  t.eq(geo.geoidLoad(enc('P5\n# Offset -108\n# Scale 0.003\n5 3\n65535\n' + '\0'.repeat(30))), false, 'odd width rejected');
  t.eq(geo.geoidLoad(enc('P5\n# Offset -108\n# Scale 0.003\n4 4\n65535\n' + '\0'.repeat(32))), false, 'even height (no equator) rejected');
  t.eq(geo.geoidLoad(enc('P5\n# Offset -108\n# Scale 0.003\n4 3\n65535\n' + '\0'.repeat(10))), false, 'truncated payload rejected');
  t.eq(geo.geoidLoaded(), false, 'still unloaded after invalid loads');

  // Load real EGM96 15' PGM (public/models/geoid/egm96-15.pgm, SHA-256 pinned in scripts/assets.json)
  const pgm = readFileSync(join(root, 'public/models/geoid/egm96-15.pgm'));
  t.eq(geo.geoidLoad(pgm), true, 'loads real EGM96-15 PGM (2.08 MB)');
  t.eq(geo.geoidLoaded(), true, 'geoidLoaded reports true');

  // Independent OSGeo PROJ us_nga_egm96_15.tif bilinear reference values (metres)
  const PROJ_REF = [
    ['Bengaluru', 12.9716, 77.5946, -86.4160],
    ['New Delhi', 28.6139, 77.2090, -52.5915],
    ['Leh (Ladakh)', 34.1526, 77.5771, -23.6503],
    ['Everest Base Camp', 28.0026, 86.8528, -28.4905],
    ['Indian Ocean Low', 4.7000, 79.0000, -106.9065],
    ['Iceland High', 64.1466, -21.9426, 66.4146],
    ['New York', 40.7128, -74.0060, -32.7602],
    ['Sydney', -33.8688, 151.2093, 22.4197],
    ['North Pole', 90.0, 0.0, 13.6062],
    ['South Pole', -90.0, 0.0, -29.5338],
  ];
  for (const [name, lat, lon, ref] of PROJ_REF) {
    const bilin = geo.geoidHeight(lat, lon, false);
    const cubic = geo.geoidHeight(lat, lon, true);
    t.ok(bilin !== null && Math.abs(bilin - ref) < 0.005, `${name} bilinear matches PROJ GeoTIFF to <5 mm (got ${bilin?.toFixed(4)}, ref ${ref})`);
    t.ok(cubic !== null && Math.abs(cubic - ref) < 0.25, `${name} bicubic close to bilinear (got ${cubic?.toFixed(4)}, ref ${ref})`);
  }

  // Exact pole longitude independence (GeographicLib c3n / c3s guarantee)
  const np0 = geo.geoidHeight(90, 0, true);
  for (const lon of [-180, -73.4, 45.2, 137.8, 180, 360]) {
    t.ok(Math.abs(geo.geoidHeight(90, lon, true) - np0) < 1e-9, `North Pole cubic independent of lon=${lon}`);
  }
  const sp0 = geo.geoidHeight(-90, 0, true);
  for (const lon of [-180, -73.4, 45.2, 137.8, 180, 360]) {
    t.ok(Math.abs(geo.geoidHeight(-90, lon, true) - sp0) < 1e-9, `South Pole cubic independent of lon=${lon}`);
  }

  // Antimeridian & longitude periodicity
  const amPos = geo.geoidHeight(0, 180, true);
  t.ok(Math.abs(geo.geoidHeight(0, -180, true) - amPos) < 1e-9, 'antimeridian +180 == -180');
  t.ok(Math.abs(geo.geoidHeight(0, 540, true) - amPos) < 1e-9, 'longitude wrap +540 == +180');
  t.ok(Math.abs(geo.geoidHeight(12.9716, 77.5946 - 360, true) - geo.geoidHeight(12.9716, 77.5946, true)) < 1e-9, 'Bengaluru lon - 360 == lon');

  // Invalid coordinates
  t.eq(geo.geoidHeight(90.01, 0), null, 'lat > 90 returns null');
  t.eq(geo.geoidHeight(-90.01, 0), null, 'lat < -90 returns null');
  t.eq(geo.geoidHeight(NaN, 0), null, 'NaN lat returns null');
  t.eq(geo.geoidHeight(0, Infinity), null, 'Infinity lon returns null');

  // Memory free & reload cycle
  geo.geoidFree();
  t.eq(geo.geoidLoaded(), false, 'geoidFree clears loaded state');
  t.eq(geo.geoidHeight(12.9716, 77.5946), null, 'geoidHeight null after free');
  t.eq(geo.geoidLoad(pgm), true, 'can reload PGM cleanly after free');
  t.ok(Math.abs(geo.geoidHeight(12.9716, 77.5946, true) - (-86.4079)) < 0.001, 'reloaded grid gives exact Bengaluru N');
  geo.geoidFree();

  // ---- 2. Geodetic conversion & unit conversions ----
  t.ok(Math.abs(alt.ellipsoidToMsl(833.6, -86.4) - 920.0) < 1e-9, 'Bengaluru WGS-84 833.6 m - (-86.4 m) = 920.0 m MSL');
  t.ok(Math.abs(alt.ellipsoidToMsl(166.4, 66.4) - 100.0) < 1e-9, 'Iceland WGS-84 166.4 m - (+66.4 m) = 100.0 m MSL');
  t.ok(Math.abs(alt.mslToEllipsoid(alt.ellipsoidToMsl(3476.3, -23.7), -23.7) - 3476.3) < 1e-9, 'ellipsoid <-> MSL round-trip');
  t.ok(Math.abs(alt.metresToFeet(304.8) - 1000) < 1e-9, '304.8 m = 1000 ft exact');
  t.ok(Math.abs(alt.feetToMetres(alt.metresToFeet(3500)) - 3500) < 1e-9, 'm <-> ft round-trip');

  // ---- 3. Atmosphere (US Standard Atmosphere 1976) & Boiling Point (IAPWS-95 vs NIST) ----
  t.ok(Math.abs(alt.pressureHpa(0) - 1013.25) < 0.01, 'sea level pressure = 1013.25 hPa');
  t.ok(Math.abs(alt.pressureHpa(1000) - 898.75) < 0.1, '1,000 m pressure ≈ 898.75 hPa');
  t.ok(Math.abs(alt.pressureHpa(3500) - 657.64) < 0.2, 'Leh 3,500 m pressure ≈ 657.6 hPa');
  t.ok(Math.abs(alt.pressureHpa(5364) - 514.5) < 0.5, 'EBC 5,364 m pressure ≈ 514.5 hPa');
  t.ok(Math.abs(alt.pressureHpa(8849) - 314.3) < 0.8, 'Everest 8,849 m pressure ≈ 314.3 hPa');
  t.ok(alt.pressureHpa(-430) > 1060 && alt.pressureHpa(-430) < 1070, 'Dead Sea -430 m pressure > sea level');
  t.ok(alt.pressureHpa(15000) > 110 && alt.pressureHpa(15000) < 130, '15,000 m lower stratosphere ISA ≈ 120.4 hPa');
  t.ok(Number.isFinite(alt.pressureHpa(NaN)) && alt.pressureHpa(99999) > 0, 'extreme/NaN altitudes handled cleanly');

  t.ok(Math.abs(alt.oxygenPctOfSeaLevel(0) - 100) < 0.01, '100% O2 at sea level');
  t.ok(Math.abs(alt.oxygenPctOfSeaLevel(3500) - 64.9) < 0.2, 'Leh 3,500 m ≈ 64.9% of sea-level O2');
  t.ok(Math.abs(alt.oxygenPctOfSeaLevel(5364) - 50.8) < 0.2, 'EBC 5,364 m ≈ 50.8% of sea-level O2');
  t.ok(Math.abs(alt.effectiveO2Pct(0) - 20.946) < 0.01, 'sea level effective O2 = 20.95%');
  t.ok(Math.abs(alt.effectiveO2Pct(5364) - 10.64) < 0.1, 'EBC effective O2 ≈ 10.6%');

  // Boiling point vs NIST Steam Tables (ITS-90 normal boiling point of water at 1013.25 hPa is 99.974 °C -> "100.0 °C")
  t.ok(Math.abs(alt.boilingPointC(0) - 99.974) < 0.005, `0 m water boils at 99.974 °C ITS-90 (got ${alt.boilingPointC(0).toFixed(4)})`);
  t.eq(alt.boilingPointC(0).toFixed(1), '100.0', '0 m water displays 100.0 °C');
  t.ok(Math.abs(alt.cToF(alt.boilingPointC(0)) - 211.953) < 0.02, '0 m water boils at ≈ 212.0 °F');
  t.ok(Math.abs(alt.boilingPointC(1000) - 96.7) < 0.1, '1,000 m boils at ≈ 96.7 °C');
  t.ok(Math.abs(alt.boilingPointC(3500) - 88.3) < 0.15, 'Leh 3,500 m boils at ≈ 88.3 °C');
  t.ok(Math.abs(alt.boilingPointC(5364) - 82.0) < 0.15, 'EBC 5,364 m boils at ≈ 82.0 °C');
  t.ok(Math.abs(alt.boilingPointC(8849) - 70.3) < 0.25, 'Everest 8,849 m boils at ≈ 70.3 °C');
  t.ok(alt.boilingPointC(-430) > 101.2 && alt.boilingPointC(-430) < 101.6, 'Dead Sea -430 m boils above 101 °C');
  t.ok(/normal/i.test(alt.cookingHint(100)), 'sea-level cooking hint says normal');
  t.ok(/pressure cooker/i.test(alt.cookingHint(88.3)), 'Leh cooking hint mentions pressure cooker');
  t.ok(/83 °C/i.test(alt.cookingHint(80)), 'extreme-altitude cooking hint warns below 83 °C');

  // ---- 4. WMS Bands & Acclimatisation Schedule ----
  t.eq(alt.altitudeBand(920).kind, 'low', '920 m is low altitude');
  t.eq(alt.altitudeBand(2050).kind, 'moderate', '2,050 m is moderate');
  t.eq(alt.altitudeBand(2800).kind, 'caution', '2,800 m is caution');
  t.eq(alt.altitudeBand(3500).kind, 'high', '3,500 m is high (WMS applies)');
  t.eq(alt.altitudeBand(6000).kind, 'extreme', '6,000 m is extreme');

  // Descending / equal target
  t.eq(alt.planAcclimatisation(3500, 3500).totalDays, 0, 'equal start & target -> 0 nights');
  t.eq(alt.planAcclimatisation(4000, 2000).totalDays, 0, 'descent -> 0 nights');
  // Below 3,000 m threshold
  const lowPlan = alt.planAcclimatisation(1000, 2800);
  t.eq(lowPlan.totalDays, 1, 'target <= 3000 m -> 1 staging night');
  t.eq(lowPlan.restDays, 0, 'target <= 3000 m -> 0 rest days');

  // 2,500 m -> 5,000 m: must never exceed 500 m/night above 3,000 m and must insert a rest day every 3 ascent nights
  const trek = alt.planAcclimatisation(2500, 5000);
  t.eq(trek.jumpWarning, null, 'starting at 2,500 m has no above-3000 jump warning');
  t.ok(trek.restDays >= 1, `2,500 -> 5,000 m includes at least 1 rest day (got ${trek.restDays})`);
  t.eq(trek.days[trek.days.length - 1].sleepM, 5000, 'reaches exact target 5,000 m');
  for (let i = 1; i < trek.days.length; i++) {
    const prev = trek.days[i - 1], cur = trek.days[i];
    if (prev.sleepM >= 3000) {
      t.ok(cur.sleepM - prev.sleepM <= 500, `night ${cur.day} gain ${cur.sleepM - prev.sleepM} m <= 500 m`);
    }
  }
  // Verify no more than 3 consecutive ascent nights above 3,000 m
  let streak = 0;
  for (const d of trek.days) {
    if (d.sleepM > 3000 && !d.isRest) { streak++; t.ok(streak <= 3, `ascent streak ${streak} <= 3 at night ${d.day}`); }
    else if (d.isRest) streak = 0;
  }

  // Starting directly above 3,000 m (e.g. flying to Leh 3,500 m -> EBC 5,364 m)
  const lehEbc = alt.planAcclimatisation(3500, 5364);
  t.ok(lehEbc.jumpWarning !== null && /3,500/.test(lehEbc.jumpWarning), 'starting at 3,500 m emits fly-in warning');
  t.eq(lehEbc.days[lehEbc.days.length - 1].sleepM, 5364, 'Leh -> EBC reaches 5,364 m');
  t.ok(lehEbc.restDays >= 1, 'Leh -> EBC includes rest day');

  // Flying from sea level straight past 3,000 m adds staging rest night at 3,000 m
  const seaHigh = alt.planAcclimatisation(100, 4200);
  t.ok(seaHigh.days.some((d) => d.isRest && d.sleepM === 3000), 'large jump from low altitude adds rest night at 3,000 m');

  // ---- 5. Day's Climb Tracker ----
  let c = alt.newClimbState();
  c = alt.addClimbFix(c, 1000, 1000, 4).state;
  // Wobble +/- 2.5 m (< 3 m hysteresis) should add zero climb
  for (let i = 1; i <= 10; i++) {
    c = alt.addClimbFix(c, 1000 + (i % 2 === 0 ? 2.4 : -2.4), 1000 + i * 2000, 4).state;
  }
  t.eq(c.ascentM, 0, 'standing wobble < 3 m adds 0 ascent');
  t.eq(c.descentM, 0, 'standing wobble < 3 m adds 0 descent');

  // Climb +100 m in steps, descend -35 m
  c = alt.addClimbFix(c, 1040, 30000, 4).state;
  c = alt.addClimbFix(c, 1100, 60000, 4).state;
  c = alt.addClimbFix(c, 1065, 90000, 4).state;
  t.ok(Math.abs(c.ascentM - 100) < 0.01, `ascent = 100 m (got ${c.ascentM})`);
  t.ok(Math.abs(c.descentM - 35) < 0.01, `descent = 35 m (got ${c.descentM})`);
  t.ok(c.minM <= 998 && c.maxM === 1100, `min/max tracked (${c.minM}..${c.maxM})`);

  // Impossible vertical GPS glitch (+600 m in 1 second) rejected
  const glitchRes = alt.addClimbFix(c, 1665, 91000, 4);
  t.eq(glitchRes.glitch, true, '+600 m in 1 s flagged as glitch');
  t.eq(glitchRes.state.ascentM, c.ascentM, 'glitch does not inflate ascent');

  // Coarse vertical accuracy (25 m) uses higher deadband (10 m)
  let c2 = alt.newClimbState();
  c2 = alt.addClimbFix(c2, 2000, 1000, 25).state;
  c2 = alt.addClimbFix(c2, 2007, 5000, 25).state; // 7 m < 10 m coarse deadband
  t.eq(c2.ascentM, 0, '7 m wobble ignored when vertical accuracy is ±25 m');
  c2 = alt.addClimbFix(c2, 2012, 10000, 25).state; // 12 m >= 10 m
  t.eq(c2.ascentM, 12, '12 m climb counted when vertical accuracy is ±25 m');

  // Thinning cap on > MAX_PROFILE_POINTS
  let c3 = alt.newClimbState();
  for (let i = 0; i < 650; i++) c3 = alt.addClimbFix(c3, 1000 + i * 0.5, 1000 + i * 1000, 3).state;
  t.ok(c3.points.length <= alt.MAX_PROFILE_POINTS, `profile points capped <= ${alt.MAX_PROFILE_POINTS} (got ${c3.points.length})`);
  t.eq(c3.fixes, 650, 'all 650 fixes counted');
};

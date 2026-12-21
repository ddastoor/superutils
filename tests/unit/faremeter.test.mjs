// Unit tests for Auto & Taxi Fare Meter (potentials #161):
// Tariff math, waiting grace & night surcharge, rounding, driver-meter comparison, GPS ride & waiting-time tracking
// (including real geo.wasm WGS-84 geodesic distance, jitter gating, tickWait non-double-counting, and glitch rejection),
// bookmarkable hash round-trips, and receipt formatting.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export default async (t, { load, root }) => {
  const fm = await load('/src/lib/faremeter.ts');
  const { bindGeo } = await load('/src/wasm/geo.ts');

  // Load real geo.wasm to test geodesic distance injection
  const mod = await WebAssembly.compile(readFileSync(join(root, 'src/wasm/bin/geo.wasm')));
  const inst = await WebAssembly.instantiate(mod, {
    wasi_snapshot_preview1: {
      proc_exit: () => {}, fd_close: () => 0, fd_write: () => 0, fd_seek: () => 0, fd_read: () => 0,
      environ_sizes_get: () => 0, environ_get: () => 0, args_sizes_get: () => 0, args_get: () => 0,
      clock_time_get: () => 0, random_get: () => 0,
    },
  });
  const geo = bindGeo(inst.exports);
  const geoDist = (a1, o1, a2, o2) => geo.inverse(a1, o1, a2, o2).metres;

  // ---- 1. Tariff computation ----
  const baseT = { ...fm.DEFAULT_TARIFF }; // ₹30 for 2 km, ₹15/km, ₹1/min after 5 min free, +50% night

  // Short ride under base distance
  const fShort = fm.computeFare(baseT, 1200, 120_000, false);
  t.eq(fShort.extraDistUnits, 0, '1.2 km <= 2 km base -> 0 extra km');
  t.eq(fShort.billableWaitMin, 0, '2 min <= 5 min free -> 0 billable wait');
  t.eq(fShort.total, 30, 'short ride charges exact base fare ₹30');

  // 6.5 km + 11 min waiting (6 min billable) day vs night
  const fDay = fm.computeFare(baseT, 6500, 11 * 60_000, false);
  t.ok(Math.abs(fDay.extraDistUnits - 4.5) < 1e-9, '6.5 km -> 4.5 extra km');
  t.ok(Math.abs(fDay.distanceCharge - 67.5) < 1e-9, '4.5 km * ₹15 = ₹67.50');
  t.ok(Math.abs(fDay.billableWaitMin - 6) < 1e-9, '11 - 5 = 6 billable wait min');
  t.ok(Math.abs(fDay.waitingCharge - 6) < 1e-9, '6 min * ₹1 = ₹6');
  t.ok(Math.abs(fDay.total - 103.5) < 1e-9, 'day total = 30 + 67.5 + 6 = ₹103.50');

  const fNight = fm.computeFare({ ...baseT, extras: 20 }, 6500, 11 * 60_000, true);
  t.ok(Math.abs(fNight.nightSurcharge - 51.75) < 1e-9, 'night +50% on ₹103.50 subtotal = ₹51.75');
  t.ok(Math.abs(fNight.total - 175.25) < 1e-9, 'night total with ₹20 extras (not night-multiplied) = ₹175.25');

  // Miles + rounding
  const miT = { ...baseT, currency: '$', unit: 'mi', baseFare: 3.5, baseDist: 0.5, perUnit: 2.5, waitPerMin: 0.5, freeWaitMin: 0, roundTo: 1 };
  const fMi = fm.computeFare(miT, 2.5 * fm.M_PER_MI, 4 * 60_000, false);
  // base 3.5 + 2 mi * 2.5 (5.0) + 4 min * 0.5 (2.0) = 10.5 -> rounded nearest 1 = 11
  t.ok(Math.abs(fMi.rawTotal - 10.5) < 1e-6, 'miles raw total = $10.50');
  t.eq(fMi.total, 11, 'roundTo=1 rounds $10.50 to $11');

  const fRound5 = fm.computeFare({ ...baseT, roundTo: 5 }, 6500, 11 * 60_000, false);
  t.eq(fRound5.total, 105, 'roundTo=5 rounds ₹103.50 to ₹105');

  // Negative / NaN / Infinity safety
  const fBad = fm.computeFare({ ...baseT, baseFare: -10, perUnit: NaN, nightPct: 9999 }, -500, NaN, true);
  t.ok(Number.isFinite(fBad.total) && fBad.total === 0, 'invalid/negative numbers clamped safely to 0');
  t.eq(fm.cleanTariff({ nightPct: 9999 }).nightPct, 500, 'nightPct clamped <= 500%');

  // ---- 2. Driver's meter comparison ----
  t.eq(fm.compareMeter(100, 105, '₹').verdict, 'match', '+5% within normal GPS margin');
  t.eq(fm.compareMeter(100, 140, '₹').verdict, 'high', '+40% flagged high');
  t.ok(/₹40/.test(fm.compareMeter(100, 140, '₹').text) && /40\.0%/.test(fm.compareMeter(100, 140, '₹').text), 'high text reports exact diff and %');
  t.eq(fm.compareMeter(100, 75, '₹').verdict, 'low', '-25% flagged low');
  t.eq(fm.compareMeter(0, 50, '₹'), null, 'gpsFare=0 returns null');
  t.eq(fm.compareMeter(100, -5, '₹'), null, 'negative driver fare returns null');

  // ---- 3. GPS Ride & Waiting-Time State (with real geo.wasm) ----
  let r = fm.newRide();
  // First fix in Bengaluru
  r = fm.addRideFix(r, { lat: 12.9716, lon: 77.5946, t: 0, speed: 0, accuracy: 8 }, geoDist).state;
  t.eq(r.fixes, 1, 'first fix recorded');
  t.eq(r.status, 'waiting', 'stationary first fix starts waiting');

  // Wait 15 s via tickWait while stopped at traffic signal
  r = fm.tickWait(r, 15_000);
  t.eq(r.waitingMs, 15_000, 'tickWait credits 15 s waiting');

  // Stationary jitter fix at t=20s (only 3 m move inside 10 m accuracy) -> credits ONLY the remaining 5 s (no double count!)
  r = fm.addRideFix(r, { lat: 12.97162, lon: 77.59461, t: 20_000, speed: 0.2, accuracy: 10 }, geoDist).state;
  t.eq(r.distM, 0, 'jitter inside accuracy circle adds 0 distance');
  t.eq(r.waitingMs, 20_000, 'waitingMs is exact 20 s (no double-count with tickWait)');
  t.eq(r.elapsedMs, 20_000, 'elapsedMs is exact 20 s');

  // Move ~1.1 km north over 100 s (~11 m/s ≈ 40 km/h)
  const moveRes = fm.addRideFix(r, { lat: 12.98162, lon: 77.59461, t: 120_000, speed: 11, accuracy: 8 }, geoDist);
  r = moveRes.state;
  t.eq(moveRes.moving, true, '11 m/s leg classified as moving');
  t.ok(r.distM > 1100 && r.distM < 1112, `geo.wasm geodesic leg ≈ 1,106 m (got ${r.distM.toFixed(1)})`);
  t.eq(r.movingMs, 100_000, 'movingMs = 100 s');
  t.eq(r.waitingMs, 20_000, 'waitingMs unchanged while moving');

  // GPS glitch: teleport 100 km in 1 second -> rejected
  const glitchRes = fm.addRideFix(r, { lat: 13.88, lon: 77.59461, t: 121_000, speed: null, accuracy: 10 }, geoDist);
  t.eq(glitchRes.glitch, true, '100 km in 1 s rejected as glitch');
  t.eq(glitchRes.state.distM, r.distM, 'glitch adds 0 distance');
  t.eq(glitchRes.state.glitches, 1, 'glitch counter incremented');

  // Out-of-order timestamp ignored cleanly
  const oldRes = fm.addRideFix(r, { lat: 12.99, lon: 77.59461, t: 100_000, speed: 10, accuracy: 8 }, geoDist);
  t.eq(oldRes.state.distM, r.distM, 'out-of-order timestamp does not inflate distance');

  // ---- 4. Bookmarkable tariff hash round-trip ----
  const custom = {
    name: 'Airport Taxi',
    currency: '$',
    unit: 'mi',
    baseFare: 4.5,
    baseDist: 0.25,
    perUnit: 2.75,
    waitPerMin: 0.6,
    freeWaitMin: 2,
    nightPct: 25,
    extras: 5,
    roundTo: 1,
  };
  const qs = fm.encodeTariffHash(custom);
  const parsed = fm.parseTariffHash(`#/faremeter?${qs}`);
  t.ok(parsed !== null, 'hash parsed back');
  t.eq(parsed.name, custom.name, 'name round-trips');
  t.eq(parsed.currency, custom.currency, 'currency round-trips');
  t.eq(parsed.unit, custom.unit, 'unit round-trips');
  t.eq(parsed.baseFare, custom.baseFare, 'baseFare round-trips');
  t.eq(parsed.baseDist, custom.baseDist, 'baseDist round-trips');
  t.eq(parsed.perUnit, custom.perUnit, 'perUnit round-trips');
  t.eq(parsed.waitPerMin, custom.waitPerMin, 'waitPerMin round-trips');
  t.eq(parsed.freeWaitMin, custom.freeWaitMin, 'freeWaitMin round-trips');
  t.eq(parsed.nightPct, custom.nightPct, 'nightPct round-trips');
  t.eq(parsed.extras, custom.extras, 'extras round-trips');
  t.eq(parsed.roundTo, custom.roundTo, 'roundTo round-trips');
  t.eq(fm.parseTariffHash('#/faremeter'), null, 'hash without query returns null');
  t.eq(fm.parseTariffHash('#/faremeter?foo=bar'), null, 'unrelated query returns null');

  // ---- 5. Receipt text ----
  const rec = fm.buildReceiptText(baseT, { distM: 6500, waitingMs: 11 * 60_000, movingMs: 900_000 }, true, 200);
  t.ok(/6\.50 km/.test(rec) && /Night surcharge/.test(rec) && /Driver’s meter/.test(rec), 'receipt includes distance, night surcharge, and driver comparison');
};

// Train Stop Alarm (#159) — the arrival reckoning (the place-reading and the geodesic are pointto's / geo.wasm's, tested there).
export default async (t, { load }) => {
  const A = await load('/src/lib/trainalarm.ts');
  const { arrivalPhase, smoothSpeed, etaMinutes, fmtEta, trend, TREND_WORD, rearmed, RADII, DEFAULT_RADIUS, ETA_MIN_MPS, REARM } = A;

  // ---- arrivalPhase ----
  t.eq(arrivalPhase(2000, 1000), 'approaching', 'far from the stop → approaching');
  t.eq(arrivalPhase(1000, 1000), 'arrived', 'exactly at the radius → arrived');
  t.eq(arrivalPhase(999, 1000), 'arrived', 'inside the radius → arrived');
  t.eq(arrivalPhase(0, 1000), 'arrived', 'at the stop → arrived');
  t.eq(arrivalPhase(NaN, 1000), 'approaching', 'no distance yet → approaching');

  // ---- smoothSpeed (EMA) ----
  t.eq(smoothSpeed(null, 20), 20, 'first sample → itself');
  t.near(smoothSpeed(10, 20, 0.3), 13, 1e-9, 'EMA pulls toward the new sample');
  t.near(smoothSpeed(20, 0, 0.3), 14, 1e-9, 'a 0 sample (standing still) eases the average down, not to 0');
  t.near(smoothSpeed(10, -5, 0.3), 7, 1e-9, 'a negative sample counts as 0');

  // ---- etaMinutes ----
  t.near(etaMinutes(3600, 10), 6, 1e-9, '3600 m at 10 m/s → 6 min');
  t.near(etaMinutes(1200, 20), 1, 1e-9, '1200 m at 20 m/s → 1 min');
  t.eq(etaMinutes(2000, 0.5), null, 'below a slow walk → unknown');
  t.eq(etaMinutes(2000, ETA_MIN_MPS - 0.01), null, 'just under the ETA floor → unknown');
  t.ok(etaMinutes(2000, ETA_MIN_MPS) != null, 'at the ETA floor → known');
  t.eq(etaMinutes(NaN, 10), null, 'no distance → unknown');

  // ---- fmtEta ----
  t.eq(fmtEta(null), '—', 'null → dash');
  t.eq(fmtEta(0.5), 'under a minute', 'under a minute');
  t.eq(fmtEta(7.2), 'about 7 min', 'rounds minutes');
  t.eq(fmtEta(65), 'about 1 h 05 min', 'over an hour with padded minutes');
  t.eq(fmtEta(120), 'about 2 h 00 min', 'exactly two hours');

  // ---- trend ----
  t.eq(trend(null, 1000), 'steady', 'no previous → steady');
  t.eq(trend(1000, 900), 'closer', 'dropped 100 m → closer');
  t.eq(trend(900, 1000), 'farther', 'rose 100 m → farther');
  t.eq(trend(1000, 1010), 'steady', 'within 20 m → steady (jitter)');
  t.eq(trend(1000, 979), 'closer', 'just past the 20 m threshold → closer');
  t.eq(TREND_WORD.closer, 'Getting closer.', 'trend word');

  // ---- re-arm (do not ring over and over at the line) ----
  t.eq(rearmed(1000, 1000), false, 'at the radius → still armed-off');
  t.eq(rearmed(1400, 1000), false, 'inside 1.5× the radius → not re-armed yet');
  t.eq(rearmed(1600, 1000), true, 'beyond 1.5× the radius → re-armed for a fresh approach');
  t.eq(REARM, 1.5, 'the re-arm factor');

  // ---- the radii ----
  t.ok(RADII.length === 5 && RADII[0].m === 500 && RADII[4].m === 5000, 'five radii, 500 m … 5 km');
  t.ok(RADII.some((r) => r.m === DEFAULT_RADIUS) && DEFAULT_RADIUS === 1000, 'the default (1 km) is one of them');
  for (const r of RADII) t.ok(typeof r.label === 'string' && r.label.length > 0 && r.m > 0, `radius ${r.m} well-formed`);
};

// Lightning Distance (#172) — the reckoning: the speed of sound, the distance from the flash-to-thunder gap, the
// approaching / receding trend, the 30-30 danger rule, and the wording.
export default async (t, { load }) => {
  const L = await load('/src/lib/lightning.ts');
  const { speedOfSound, distanceM, fmtDist, fmtMiles, trend, TREND_WORD, danger, DANGER_SEC, fmtGap } = L;

  // ---- speed of sound ----
  t.near(speedOfSound(20), 343.42, 0.01, '20 °C → 343.4 m/s');
  t.near(speedOfSound(0), 331.3, 0.01, '0 °C → 331.3 m/s');
  t.ok(speedOfSound(30) > speedOfSound(10), 'warmer air is faster');

  // ---- distance ----
  t.near(distanceM(3, 20), 1030.26, 0.5, '3 s at 20 °C ≈ 1.03 km (the "3 seconds a kilometre" rule)');
  t.near(distanceM(5, 20), 1717.1, 0.5, '5 s ≈ 1.72 km (≈ 1 mile — the "5 seconds a mile" rule)');
  t.near(distanceM(5, 20) / 1609.344, 1.067, 0.01, '5 s ≈ 1.07 miles');
  t.eq(distanceM(0, 20), 0, '0 s → 0');
  t.eq(distanceM(-2, 20), 0, 'a negative gap → 0');
  t.ok(distanceM(3, 35) > distanceM(3, 5), 'the same gap is further in warmer air');

  // ---- fmtDist / fmtMiles ----
  t.eq(fmtDist(343), '340 m', 'rounds to the nearest 10 m below a km');
  t.eq(fmtDist(1030), '1.0 km', 'one decimal under 10 km');
  t.eq(fmtDist(12500), '13 km', 'whole km beyond 10');
  t.eq(fmtDist(-5), '0 m', 'negative clamped');
  t.ok(/mi$/.test(fmtMiles(1609)), 'miles end in "mi"');
  t.eq(fmtGap(4.25), '4.3 s', 'the gap to one decimal');

  // ---- trend ----
  const S = (m) => ({ gap: m / 343, m, t: 0 });
  t.eq(trend([]), 'none', 'no strikes → none');
  t.eq(trend([S(1000)]), 'none', 'one strike → none');
  t.eq(trend([S(2000), S(1000)]), 'approaching', 'getting nearer → approaching');
  t.eq(trend([S(1000), S(2000)]), 'receding', 'getting further → receding');
  t.eq(trend([S(1000), S(1030)]), 'steady', 'within 10 % → steady');
  t.eq(trend([S(5000), S(2000), S(1000)]), 'approaching', 'uses the last two (still approaching)');
  t.ok(/closer/.test(TREND_WORD.approaching) && /away/.test(TREND_WORD.receding), 'the trend words read right');

  // ---- the 30-30 rule ----
  t.eq(DANGER_SEC, 30, 'the danger threshold is 30 s');
  t.ok(danger(10) && danger(30), 'within 30 s is dangerous');
  t.ok(!danger(31) && !danger(0), 'beyond 30 s, or no gap, is not flagged');
};

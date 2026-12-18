// Compass Darts (potentials #240) — the game reckoning in src/lib/compassdarts.ts (no DOM): angular error, the signed
// turn, scoring, rating, picking a round, the target data, and the wording.
export default async (t, { load }) => {
  const m = await load('src/lib/compassdarts.ts');

  // ---- angularError: the smallest turn between two bearings, 0…180 ----
  t.eq(m.angularError(10, 350), 20, '10° vs 350° → 20° (across north)');
  t.eq(m.angularError(0, 180), 180, 'opposite → 180°');
  t.eq(m.angularError(90, 0), 90, '90° vs 0° → 90°');
  t.eq(m.angularError(359, 1), 2, '359° vs 1° → 2°');
  t.eq(m.angularError(47, 47), 0, 'same → 0°');

  // ---- turnTo: signed, + = turn right ----
  t.eq(m.turnTo(350, 10), 20, 'from 350° to 10° → +20° (right)');
  t.eq(m.turnTo(10, 350), -20, 'from 10° to 350° → −20° (left)');

  // ---- score: 100 at a bullseye, 0 at ≥90° ----
  t.eq(m.score(0), 100, '0° off → 100');
  t.eq(m.score(45), 50, '45° off → 50');
  t.eq(m.score(90), 0, '90° off → 0');
  t.eq(m.score(135), 0, 'beyond 90° → 0');

  // ---- rating ----
  t.eq(m.rating(5), 'Bullseye!', '5° → Bullseye!');
  t.eq(m.rating(15), 'Great aim', '15° → Great aim');
  t.eq(m.rating(30), 'Close', '30° → Close');
  t.eq(m.rating(55), 'Off', '55° → Off');
  t.eq(m.rating(90), 'Way off', '90° → Way off');

  // ---- the target data is well-formed ----
  const all = m.pool('mixed');
  t.eq(all.length, m.CITIES.length + m.COUNTRIES.length + m.WONDERS.length, 'mixed = cities + countries + wonders');
  t.eq(m.pool('city'), m.CITIES, 'pool(city) = CITIES');
  for (const g of all) {
    t.ok(typeof g.name === 'string' && g.name.length > 0, `a target has a name (${g.name})`);
    t.ok(isFinite(g.lat) && g.lat >= -90 && g.lat <= 90, `${g.name}: latitude in range`);
    t.ok(isFinite(g.lon) && g.lon >= -180 && g.lon <= 180, `${g.name}: longitude in range`);
    t.ok(g.kind === 'city' || g.kind === 'country' || g.kind === 'wonder', `${g.name}: a kind`);
  }

  // ---- pickTargets: n distinct, excluding the "from" point ----
  const picks = m.pickTargets(m.CITIES, 5, () => 0, 'Mumbai');
  t.eq(picks.length, 5, 'picks the asked-for count');
  t.ok(!picks.some((p) => p.name === 'Mumbai'), 'the "from" city is left out');
  t.eq(new Set(picks.map((p) => p.name)).size, 5, 'the picks are distinct');
  t.ok(picks.every((p) => m.CITIES.some((c) => c.name === p.name)), 'the picks come from the pool');
  t.eq(m.pickTargets(m.WONDERS, 99, () => 0).length, m.WONDERS.length, 'asking for more than the pool returns the whole pool');

  // ---- wording ----
  t.eq(m.fmtKm(5000), '5.0 km', 'fmtKm under 10 keeps a decimal');
  t.eq(m.fmtKm(123456), '123 km', 'fmtKm whole');
  t.eq(m.fmtKm(6700000), '6,700 km', 'fmtKm groups thousands');
  t.eq(m.fmtBearing(47), '47° NE', 'fmtBearing with a compass point');
  t.eq(m.fmtBearing(0), '0° N', 'fmtBearing north');
  t.eq(m.fmtBearing(359.6), '0° N', 'fmtBearing wraps 359.6 → 0° N');
  t.eq(m.turnWords(20), '20° to the right', 'turnWords right');
  t.eq(m.turnWords(-15), '15° to the left', 'turnWords left');
  t.eq(m.turnWords(2), 'spot on', 'turnWords tiny → spot on');
};

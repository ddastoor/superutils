// Location Test (potentials #246) — the reckoning in src/lib/loctest.ts (no DOM): projecting fixes to a local
// east/north frame, summarising a run of fixes (centre, accuracy, spread), classifying how precise a fix is, the
// scale-ring step, and the formatters.
export default async (t, { load }) => {
  const m = await load('src/lib/loctest.ts');

  // ---- project: a flat east/north frame, metres from a centre ----
  const n1 = m.project(0.001, 0, 0, 0); // 0.001° north of the equator
  t.near(n1.north, 111.19, 0.5, '0.001° north ≈ 111.19 m north');
  t.near(n1.east, 0, 1e-6, '…no east');
  const e1 = m.project(0, 0.001, 0, 0); // 0.001° east at the equator
  t.near(e1.east, 111.19, 0.5, '0.001° east at the equator ≈ 111.19 m east');
  const e60 = m.project(60, 0.001, 60, 0); // 0.001° east at 60°N → shrinks by cos60
  t.near(e60.east, 111.19 * Math.cos(60 * Math.PI / 180), 0.5, '0.001° east at 60°N ≈ 55.6 m (cos 60°)');

  // ---- summarise ----
  t.eq(m.summarise([]), null, 'no fixes → null');
  const fixes = [
    { lat: 0, lon: 0, acc: 30, t: 1 },
    { lat: 0.0001, lon: 0, acc: 12, t: 2 }, // ~11.1 m north
    { lat: -0.0001, lon: 0, acc: 50, t: 3 }, // ~11.1 m south
  ];
  const s = m.summarise(fixes);
  t.near(s.centreLat, 0, 1e-9, 'centre latitude is the mean (0)');
  t.near(s.centreLon, 0, 1e-12, 'centre longitude is the mean (0)');
  t.eq(s.n, 3, 'counts the fixes');
  t.eq(s.bestAcc, 12, 'best accuracy = the smallest radius');
  t.eq(s.worstAcc, 50, 'worst accuracy = the largest radius');
  t.eq(s.lastAcc, 50, 'last accuracy = the latest fix');
  t.near(s.spreadM, 11.12, 0.3, 'spread = the farthest fix from the centre (~11.1 m)');

  // ---- accClass + accWords ----
  t.eq(m.accClass(8), 'precise', '8 m → precise');
  t.eq(m.accClass(20), 'precise', '20 m → precise (boundary)');
  t.eq(m.accClass(21), 'good', '21 m → good');
  t.eq(m.accClass(65), 'good', '65 m → good (boundary)');
  t.eq(m.accClass(66), 'rough', '66 m → rough');
  t.eq(m.accClass(500), 'rough', '500 m → rough (boundary)');
  t.eq(m.accClass(501), 'approximate', '501 m → approximate');
  t.eq(m.accClass(0), 'approximate', '0 → approximate');
  t.eq(m.accClass(-1), 'approximate', 'negative → approximate');
  t.eq(m.accClass(NaN), 'approximate', 'NaN → approximate');
  t.ok(/GPS/.test(m.accWords('precise')) && /precise location/i.test(m.accWords('approximate')), 'words describe each class');

  // ---- ringStep: ~2–3 rings fit the radius ----
  t.eq(m.ringStep(3), 1, 'ringStep(3) = 1');
  t.eq(m.ringStep(7), 5, 'ringStep(7) = 5');
  t.eq(m.ringStep(30), 10, 'ringStep(30) = 10');
  t.eq(m.ringStep(300), 100, 'ringStep(300) = 100');
  t.eq(m.ringStep(0), 1, 'ringStep(0) = 1 (guard)');

  // ---- formatters ----
  t.eq(m.fmtAcc(8), '± 8 m', 'fmtAcc metres');
  t.eq(m.fmtAcc(1500), '± 1.5 km', 'fmtAcc kilometres');
  t.eq(m.fmtAcc(-1), '—', 'fmtAcc negative → —');
  t.eq(m.fmtCoord(12.5, 77.5), '12.500000, 77.500000', 'fmtCoord 6 decimals');
  t.eq(m.fmtCoord(NaN, 0), '—', 'fmtCoord NaN → —');
  t.eq(m.fmtMetres(5), '5.0 m', 'fmtMetres small keeps a decimal');
  t.eq(m.fmtMetres(50), '50 m', 'fmtMetres whole');
  t.eq(m.fmtMetres(1500), '1.50 km', 'fmtMetres kilometres');
  t.eq(m.fmtSpeed(null), '—', 'fmtSpeed null → —');
  t.eq(m.fmtSpeed(-1), '—', 'fmtSpeed negative → —');
  t.eq(m.fmtSpeed(0), '0.0 km/h', 'fmtSpeed 0');
  t.eq(m.fmtSpeed(5), '18 km/h', 'fmtSpeed 5 m/s = 18 km/h');
  t.eq(m.fmtSpeed(1), '3.6 km/h', 'fmtSpeed 1 m/s = 3.6 km/h');
  t.eq(m.fmtHeading(null), '—', 'fmtHeading null → —');
  t.eq(m.fmtHeading(0), '0° N', 'fmtHeading 0');
  t.eq(m.fmtHeading(90), '90° E', 'fmtHeading 90 = E');
  t.eq(m.fmtHeading(359.6), '0° N', 'fmtHeading wraps 359.6 → 0° N, not 360');
  t.eq(m.fmtHeading(-1), '—', 'fmtHeading negative → —');
  t.eq(m.fmtAlt(100, 5), '100 m (± 5 m)', 'fmtAlt with accuracy');
  t.eq(m.fmtAlt(100, null), '100 m', 'fmtAlt without accuracy');
  t.eq(m.fmtAlt(null, 5), '—', 'fmtAlt null → —');
  t.eq(m.fmtTtff(null), '—', 'fmtTtff null → —');
  t.eq(m.fmtTtff(450), '450 ms', 'fmtTtff milliseconds');
  t.eq(m.fmtTtff(2300), '2.3 s', 'fmtTtff seconds');
};

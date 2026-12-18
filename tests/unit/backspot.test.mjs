// Back to My Spot (#163) — the reckoning.
export default async (t, { load }) => {
  const B = await load('/src/lib/backspot.ts');
  const { encodeAt, parseAt, arrowAngle, compassPoint, fmtDistance, atSpot, averageFixes, HERE_M } = B;

  // ---- the kept link ----
  t.eq(encodeAt({ lat: 12.9716, lon: 77.5946 }), 'at=12.971600,77.594600', 'encodeAt: six decimals');
  t.eq(encodeAt({ lat: 12.9716, lon: 77.5946, name: 'Car park' }), 'at=12.971600,77.594600&n=Car%20park', 'encodeAt: with a name');
  let s = parseAt('#/backspot?at=12.971600,77.594600&n=Car%20park');
  t.near(s.lat, 12.9716, 1e-6, 'parseAt lat'); t.near(s.lon, 77.5946, 1e-6, 'parseAt lon'); t.eq(s.name, 'Car park', 'parseAt name');
  t.eq(parseAt('at=-45.5,-170.25').lat, -45.5, 'parseAt a bare query, negative');
  t.eq(parseAt('at=-45.5,-170.25').lon, -170.25, 'parseAt a bare query, negative lon');
  // a round trip
  const sp = { lat: -33.8688, lon: 151.2093, name: 'Tent' };
  t.eq(parseAt('#/backspot?' + encodeAt(sp)).name, 'Tent', 'round trip keeps the name');
  t.near(parseAt('#/backspot?' + encodeAt(sp)).lon, 151.2093, 1e-6, 'round trip keeps the position');
  // refusals
  t.eq(parseAt(''), null, 'empty → null');
  t.eq(parseAt('#/backspot'), null, 'no at= → null');
  t.eq(parseAt('at=91,0'), null, 'latitude out of range → null');
  t.eq(parseAt('at=0,181'), null, 'longitude out of range → null');
  t.eq(parseAt('at=abc,def'), null, 'not numbers → null');
  t.eq(parseAt('at=12.0'), null, 'only one number → null');
  t.eq(parseAt('at=12,34,56'), null, 'three numbers → null');

  // ---- the arrow ----
  t.eq(arrowAngle(0, 0), 0, 'spot due north, facing north → arrow up');
  t.eq(arrowAngle(90, 0), 90, 'spot east, facing north → arrow right');
  t.eq(arrowAngle(0, 90), 270, 'spot north, facing east → arrow left (270)');
  t.eq(arrowAngle(10, 350), 20, 'wraps: B 10, H 350 → 20');
  t.eq(arrowAngle(350, 10), 340, 'wraps the other way: B 350, H 10 → 340');
  t.eq(arrowAngle(45, 45), 0, 'spot straight ahead → arrow up');

  // ---- the compass point (16) ----
  t.eq(compassPoint(0), 'N', '0 → N');
  t.eq(compassPoint(45), 'NE', '45 → NE');
  t.eq(compassPoint(123.74), 'ESE', 'just below the boundary: 123.74 → ESE');
  t.eq(compassPoint(123.75), 'SE', 'the boundary is the start of SE: 123.75 → SE');
  t.eq(compassPoint(292.5), 'WNW', '292.5 → WNW');
  t.eq(compassPoint(360), 'N', '360 → N');
  t.eq(compassPoint(-90), 'W', 'negative wraps: −90 → W');
  t.eq(compassPoint(348.75), 'N', '348.75 rounds to N (16 × 22.5 wraps)');

  // ---- distance ----
  t.eq(fmtDistance(0), '0 m', '0 → "0 m"');
  t.eq(fmtDistance(3.6), '4 m', '3.6 → "4 m"');
  t.eq(fmtDistance(999), '999 m', '999 → "999 m"');
  t.eq(fmtDistance(1000), '1.00 km', '1000 → "1.00 km"');
  t.eq(fmtDistance(2534), '2.53 km', '2534 → "2.53 km"');
  t.eq(fmtDistance(-5), '0 m', 'negative → 0 m');
  t.ok(atSpot(HERE_M) && atSpot(2) && !atSpot(HERE_M + 1), `atSpot: within ${HERE_M} m is "here"`);

  // ---- averaging fixes (sharper fixes weigh more) ----
  t.eq(averageFixes([]), null, 'no fixes → null');
  const one = averageFixes([{ lat: 10, lon: 20, acc: 5 }]);
  t.near(one.lat, 10, 1e-9, 'one fix → itself'); t.eq(one.acc, 5, 'one fix keeps its accuracy');
  // two fixes: one at (0,0) ±5 m, one at (0.001,0) ±20 m → the mean is pulled toward the sharper one, acc = the best (5)
  const avg = averageFixes([{ lat: 0, lon: 0, acc: 5 }, { lat: 0.001, lon: 0, acc: 20 }]);
  const w1 = 1 / 25, w2 = 1 / 400, want = (0 * w1 + 0.001 * w2) / (w1 + w2);
  t.near(avg.lat, want, 1e-9, 'weighted by 1/accuracy²');
  t.eq(avg.acc, 5, 'the spot is at least as good as the best fix');
  t.ok(avg.lat < 0.0005, 'the sharper fix dominates (mean well under the midpoint)');
  // a fix with no accuracy is treated as ±20 m
  const na = averageFixes([{ lat: 0, lon: 0 }, { lat: 1, lon: 0 }]);
  t.near(na.lat, 0.5, 1e-9, 'two fixes of unknown accuracy → the plain mean');
};

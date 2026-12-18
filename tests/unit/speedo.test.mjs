// GPS Speedometer & Trip Meter (#162) — the reckoning.
export default async (t, { load }) => {
  const S = await load('/src/lib/speedo.ts');
  const { newTrip, haversine, addFix, avgMovingMps, kmh, mph, fmtSpeed, fmtDist, fmtDur, MOVING_MPS, GLITCH_MPS } = S;

  // ---- haversine against known distances ----
  // One degree of latitude ≈ 111.195 km on the mean sphere.
  t.near(haversine(0, 0, 1, 0), 111195, 60, 'one degree of latitude ≈ 111.2 km');
  t.near(haversine(0, 0, 0, 1), 111195, 60, 'one degree of longitude at the equator ≈ 111.2 km');
  // A degree of longitude shrinks with the cosine of the latitude.
  t.near(haversine(60, 0, 60, 1), 111195 * Math.cos(60 * Math.PI / 180), 60, 'a degree of longitude at 60°N ≈ half');
  t.eq(haversine(12.9, 77.6, 12.9, 77.6), 0, 'the same point is zero apart');
  // Bengaluru → Chennai ≈ 290 km.
  t.near(haversine(12.9716, 77.5946, 13.0827, 80.2707), 290000, 4000, 'Bengaluru → Chennai ≈ 290 km');

  // ---- conversions ----
  t.near(kmh(1), 3.6, 1e-9, '1 m/s = 3.6 km/h');
  t.near(mph(1), 2.2369362920544, 1e-9, '1 m/s ≈ 2.237 mph');
  t.near(kmh(27.78), 100.008, 0.01, '27.78 m/s ≈ 100 km/h');

  // ---- the first fix: nothing to measure ----
  let trip = newTrip();
  let r = addFix(trip, { lat: 10, lon: 20, t: 1000 });
  t.eq(r.speedMps, 0, 'the first fix shows no speed');
  t.eq(r.state.distM, 0, 'the first fix covers no ground');
  t.eq(r.state.points, 1, 'one fix counted');
  t.eq(r.state.startT, 1000, 'the start time is the first fix');
  t.ok(r.state !== trip, 'addFix returns a new state, not the old one');
  t.eq(trip.points, 0, 'the old state is left as it was');

  // ---- a steady straight run (no GPS speed field → worked out from the ground) ----
  // 0.0005° of latitude ≈ 55.6 m; a fix a second → ≈ 55.6 m/s (≈ 200 km/h). Keep it a believable 20 m/s instead.
  trip = newTrip();
  // 0.00018° ≈ 20.0 m a second.
  let lat = 0, lon = 0, tt = 0;
  r = addFix(trip, { lat, lon, t: tt }); trip = r.state;
  for (let i = 0; i < 5; i++) {
    lat += 0.00018; tt += 1000;
    r = addFix(trip, { lat, lon, t: tt }); trip = r.state;
    t.near(r.segMps, 20.0, 0.2, `segment ${i + 1} ≈ 20 m/s`);
    t.ok(r.moving, `segment ${i + 1} is moving`);
  }
  t.near(trip.distM, 5 * 20.0, 1.0, 'distance ≈ 5 × 20 m = 100 m');
  t.near(trip.topMps, 20.0, 0.2, 'top speed ≈ 20 m/s');
  t.eq(trip.movingMs, 5000, 'moving for 5 s');
  t.eq(trip.elapsedMs, 5000, 'elapsed 5 s');
  t.near(avgMovingMps(trip), 20.0, 0.3, 'average moving speed ≈ 20 m/s');

  // ---- the GPS's own speed is preferred when present ----
  trip = newTrip();
  r = addFix(trip, { lat: 0, lon: 0, t: 0, speed: 12 }); trip = r.state;
  t.eq(r.speedMps, 12, 'the first fix shows the doppler speed');
  r = addFix(trip, { lat: 0.00018, lon: 0, t: 1000, speed: 12 }); // ground ≈ 20 m, but the GPS says 12
  t.eq(r.speedMps, 12, 'the doppler speed wins over the ground-and-time speed');
  t.near(r.segMps, 20.0, 0.3, 'the segment speed is still the ground over the time');
  t.near(r.state.distM, 20.0, 0.5, 'the distance is the ground covered, not speed × time');
  r = addFix(r.state, { lat: 0.00036, lon: 0, t: 2000, speed: -1 }); // GPS speed missing → the ground path
  t.near(r.speedMps, 20.0, 0.3, 'a missing doppler speed (−1) falls back to the ground path');

  // ---- standing still: the position wanders within its accuracy, the trip does not grow ----
  // A good outdoor fix has an accuracy of ~5 m and wanders a few metres between fixes — less than the ground a real
  // move would cover, so the accuracy gate keeps it out even though the apparent speed clears the slow-walk gate.
  trip = newTrip();
  r = addFix(trip, { lat: 0, lon: 0, t: 0, accuracy: 5 }); trip = r.state;
  for (let i = 0; i < 10; i++) {
    // wander ±4 m (≈ 0.000036°), alternating corners — apparent speed ~11 m/s, but every step < the 5 m accuracy would
    // need, so none counts (seg of the opposite-corner jump ≈ sqrt(2)·2·4 m? no — ±4 m one axis at a time here)
    const jLat = (i % 2 ? 1 : -1) * 0.000018, jLon = 0; // ±2 m on one axis
    r = addFix(trip, { lat: jLat, lon: jLon, t: (i + 1) * 1000, accuracy: 5 }); trip = r.state;
  }
  t.eq(trip.distM, 0, 'standing still with jitter under the accuracy adds no distance');
  t.eq(trip.movingMs, 0, 'standing still adds no moving time');
  t.eq(trip.topMps, 0, 'standing still sets no top speed');
  t.ok(trip.elapsedMs === 10000, 'but the elapsed time still runs');

  // the accuracy gate: a move smaller than the fix's accuracy does not count, a larger one does
  trip = newTrip();
  r = addFix(trip, { lat: 0, lon: 0, t: 0, accuracy: 30 }); trip = r.state;
  r = addFix(trip, { lat: 0.0002, lon: 0, t: 1000, accuracy: 30 }); trip = r.state; // ≈ 22 m move, 22 m/s, but < 30 m accuracy
  t.eq(trip.distM, 0, 'a 22 m move under a 30 m accuracy does not count');
  r = addFix(trip, { lat: 0.0002 + 0.0005, lon: 0, t: 2000, accuracy: 30 }); trip = r.state; // ≈ 55 m move > 30 m
  t.ok(trip.distM > 50, 'a 55 m move over the 30 m accuracy counts');

  // the moving gate is at MOVING_MPS
  trip = newTrip();
  r = addFix(trip, { lat: 0, lon: 0, t: 0 }); trip = r.state;
  // move a touch under the gate: MOVING_MPS * 0.9 m in one second
  const underLat = (MOVING_MPS * 0.9) / 111195;
  r = addFix(trip, { lat: underLat, lon: 0, t: 1000 }); trip = r.state;
  t.ok(!r.moving && trip.distM === 0, 'just under the gate: not moving');
  const overLat = (MOVING_MPS * 1.5) / 111195;
  r = addFix(trip, { lat: underLat + overLat, lon: 0, t: 2000 }); trip = r.state;
  t.ok(r.moving && trip.distM > 0, 'over the gate: moving');

  // ---- a GPS glitch is left out ----
  trip = newTrip();
  r = addFix(trip, { lat: 0, lon: 0, t: 0 }); trip = r.state;
  r = addFix(trip, { lat: 0.0002, lon: 0, t: 1000 }); trip = r.state; // ≈ 22 m/s, fine
  const before = trip.distM, beforeTop = trip.topMps;
  // jump 10 km in one second → ≈ 10000 m/s, a glitch
  r = addFix(trip, { lat: 0.09, lon: 0, t: 2000 }); trip = r.state;
  t.ok(r.glitch, 'a 10 km jump in a second is a glitch');
  t.eq(trip.distM, before, 'the glitch adds no distance');
  t.eq(trip.topMps, beforeTop, 'the glitch does not set the top speed');
  // the next real fix measures from the glitched position (lastFix advanced)
  r = addFix(trip, { lat: 0.09 + 0.0002, lon: 0, t: 3000 }); trip = r.state;
  t.ok(r.moving && !r.glitch, 'the next fix after a glitch measures from there');

  // ---- a duplicate / backwards timestamp: no segment ----
  trip = newTrip();
  r = addFix(trip, { lat: 0, lon: 0, t: 1000 }); trip = r.state;
  r = addFix(trip, { lat: 0.0002, lon: 0, t: 1000 }); trip = r.state; // same t
  t.eq(r.segMps, 0, 'a duplicate timestamp gives no segment speed');
  t.eq(trip.distM, 0, 'a duplicate timestamp adds no distance');
  r = addFix(trip, { lat: 0.0004, lon: 0, t: 500 }); trip = r.state; // backwards
  t.eq(trip.distM, 0, 'a backwards timestamp adds no distance');

  // ---- formatting ----
  t.eq(fmtSpeed(0, 'kmh'), '0.0', '0 m/s → "0.0" km/h (under 10 keeps a decimal)');
  t.eq(fmtSpeed(27.78, 'kmh'), '100', '27.78 m/s → "100" km/h (10 and over is whole)');
  t.eq(fmtSpeed(2, 'kmh'), '7.2', '2 m/s → "7.2" km/h');
  t.eq(fmtSpeed(27.78, 'mph'), '62', '27.78 m/s → "62" mph');
  t.eq(fmtSpeed(-5, 'kmh'), '0', 'a negative speed shows 0');

  t.eq(fmtDist(0), '0 m', '0 → "0 m"');
  t.eq(fmtDist(5.4), '5 m', '5.4 → "5 m"');
  t.eq(fmtDist(999), '999 m', '999 → "999 m"');
  t.eq(fmtDist(1000), '1.00 km', '1000 → "1.00 km"');
  t.eq(fmtDist(12345), '12.35 km', '12345 → "12.35 km"');

  t.eq(fmtDur(0), '0 s', '0 → "0 s"');
  t.eq(fmtDur(20000), '20 s', '20 s');
  t.eq(fmtDur(320000), '5 min 20 s', '5 min 20 s');
  t.eq(fmtDur(3900000), '1 h 05 min', '1 h 05 min');
  t.eq(fmtDur(-1), '0 s', 'a negative length is 0');

  // GLITCH_MPS is sane
  t.ok(GLITCH_MPS > 110 && GLITCH_MPS < 200, 'the glitch cap is around 500 km/h');
};

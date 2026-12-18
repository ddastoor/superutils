// Walk, Run & Ride Tracker (#229) — src/lib/track.ts. The Kalman smoother, the track tally (distance via haversine,
// moving time, climb, splits), the summary, Follow-it-back, the ghost runner, the GPX/KML/CSV/Excel exports and the
// wording. All pure, so the suite runs it in Node; the distance is haversine here (geo.wasm's g_inverse in the tab).
const R = 6371008.8;
function haversine(aLat, aLon, bLat, bLon) {
  const rad = Math.PI / 180, dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
function bearingOf(aLat, aLon, bLat, bLon) {
  const rad = Math.PI / 180, y = Math.sin((bLon - aLon) * rad) * Math.cos(bLat * rad);
  const x = Math.cos(aLat * rad) * Math.sin(bLat * rad) - Math.sin(aLat * rad) * Math.cos(bLat * rad) * Math.cos((bLon - aLon) * rad);
  const b = Math.atan2(y, x) / rad; return (b % 360 + 360) % 360;
}
// a tiny deterministic PRNG (mulberry32) for repeatable noise
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r()); }
const M_PER_DEG = 111319.4907932736;

export default async (t, { load }) => {
  const T = await load('src/lib/track.ts');

  // ---- the smoother ----
  let s = T.newSmoother();
  t.ok(!s.set, 'a fresh smoother is unset');
  s = T.smooth(s, 12.9, 77.6, 8, 0);
  t.ok(s.set && s.lat === 12.9 && s.lon === 77.6, 'the first fix seeds the smoother exactly');

  // a noisy straight walk north at 1.4 m/s, fixes every 1 s, accuracy 8 m: the tracker's distance (significant
  // displacement from the smoothed track) is close to the true 420 m — not the noise-inflated raw length — and the
  // smoothed points stay near the true line (no constant-position lag — the velocity state follows)
  {
    const r = rng(42), lat0 = 12.9, lon0 = 77.6, acc = 8, speed = 1.4, n = 300;
    const dLatPerS = speed / M_PER_DEG, cos = Math.cos(lat0 * Math.PI / 180);
    let st = T.newTrack(), sm = T.newSmoother(), rawDist = 0, prevRaw = null, maxOff = 0;
    for (let i = 0; i < n; i++) {
      const trueLat = lat0 + i * dLatPerS;
      const noisyLat = trueLat + (gauss(r) * acc) / M_PER_DEG;
      const noisyLon = lon0 + (gauss(r) * acc) / (M_PER_DEG * cos);
      st = T.addTrackFix(st, { lat: noisyLat, lon: noisyLon, acc, t: 1e9 + i * 1000 }, haversine).state;
      sm = T.smooth(sm, noisyLat, noisyLon, acc, i === 0 ? 0 : 1);
      if (prevRaw) rawDist += haversine(prevRaw[0], prevRaw[1], noisyLat, noisyLon);
      const off = Math.abs((sm.lon - lon0) * M_PER_DEG * cos); // distance from the true (straight, due-north) line
      if (i > 40) maxOff = Math.max(maxOff, off);
      prevRaw = [noisyLat, noisyLon];
    }
    const trueDist = (n - 1) * speed; // ≈ 418.6 m
    t.near(st.distM, trueDist, trueDist * 0.25, `tracked distance ${st.distM.toFixed(0)} m ≈ true ${trueDist.toFixed(0)} m`);
    t.ok(st.distM < rawDist * 0.7, `tracked ${st.distM.toFixed(0)} m << noisy raw ${rawDist.toFixed(0)} m`);
    t.ok(maxOff < 2 * acc, `smoothed stays near the true line (max off ${maxOff.toFixed(1)} m < ${2 * acc} m)`);
  }

  // ---- addTrackFix: a clean straight run, splits at each kilometre ----
  {
    const lat0 = 0, lon0 = 0, speed = 5, step = 100 / M_PER_DEG; // 100 m north per fix
    let st = T.newTrack(), t0 = 1_000_000, allSplits = [];
    for (let i = 0; i < 25; i++) { // 2500 m
      const res = T.addTrackFix(st, { lat: lat0 + i * (100 / M_PER_DEG), lon: lon0, alt: 10 + i, acc: 5, t: t0 + i * (100 / speed) * 1000 }, haversine);
      st = res.state; allSplits = allSplits.concat(res.newSplits);
    }
    t.near(st.distM, 2400, 200, `straight run distance ≈ 2.4 km (${st.distM.toFixed(0)} m)`); // 24 segments × ~100 m
    t.ok(st.splits.length === 2 && st.splits[0].km === 1 && st.splits[1].km === 2, 'two kilometre splits emitted');
    t.eq(allSplits.length, 2, 'the new splits were returned as they were crossed');
    t.ok(st.splits[0].paceMsPerKm > 0 && st.splits[0].paceMsPerKm < 5 * 60 * 1000, 'the split pace is sane (sub-5 min/km at 5 m/s)');
    t.ok(st.climbM > 15 && st.climbM < 30, `climb accumulated from the rising altitude (${st.climbM.toFixed(0)} m, true rise 24)`);
    t.eq(st.points.length, 25, 'every fix is a drawn point');
    const sum = T.summary(st);
    t.near(sum.avgMps, 5, 0.6, 'average moving speed ≈ 5 m/s');
    t.ok(sum.paceMsPerKm > 3 * 60 * 1000 && sum.paceMsPerKm < 4 * 60 * 1000, 'pace ≈ 3:20 /km');
  }

  // ---- a stationary phone with jitter adds little distance ----
  {
    const r = rng(7); let st = T.newTrack(), t0 = 2_000_000;
    for (let i = 0; i < 60; i++) {
      const lat = 19.07 + (gauss(r) * 8) / M_PER_DEG, lon = 72.87 + (gauss(r) * 8) / (M_PER_DEG * Math.cos(19.07 * Math.PI / 180));
      st = T.addTrackFix(st, { lat, lon, acc: 8, t: t0 + i * 1000 }, haversine).state;
    }
    t.ok(st.distM < 60, `a standing phone over a minute adds little (${st.distM.toFixed(0)} m, not hundreds)`);
  }

  // ---- a glitch fix is left out of the distance ----
  {
    let st = T.newTrack(), t0 = 3_000_000;
    st = T.addTrackFix(st, { lat: 0, lon: 0, acc: 5, t: t0 }, haversine).state;
    st = T.addTrackFix(st, { lat: 0.0009, lon: 0, acc: 5, t: t0 + 20000 }, haversine).state; // ~100 m in 20 s, ok
    const before = st.distM;
    const g = T.addTrackFix(st, { lat: 5, lon: 5, acc: 5, t: t0 + 21000 }, haversine); // teleport 700 km in 1 s
    t.ok(g.glitch, 'the teleport is flagged a glitch');
    t.eq(g.state.distM, before, 'the glitch adds no distance');
    t.eq(g.state.points.length, 3, 'the glitch point is still drawn');
  }

  // ---- duplicate / out-of-order timestamps add nothing ----
  {
    let st = T.newTrack(), t0 = 4_000_000;
    st = T.addTrackFix(st, { lat: 0, lon: 0, acc: 5, t: t0 }, haversine).state;
    const d = T.addTrackFix(st, { lat: 0.001, lon: 0, acc: 5, t: t0 }, haversine); // same timestamp
    t.eq(d.state.distM, 0, 'a duplicate timestamp adds no distance');
  }

  // ---- Follow it back ----
  {
    const pts = [];
    for (let i = 0; i <= 10; i++) pts.push({ lat: i * (100 / M_PER_DEG), lon: 0, alt: null, acc: 5, t: i });
    // standing near the far end (point 10), a touch north; aim back should point south (~180°)
    const b = T.followBack(pts, 10.2 * (100 / M_PER_DEG), 0, haversine, bearingOf);
    t.ok(b, 'followBack returns a result');
    t.near(b.bearing, 180, 8, `aim back points south (${b.bearing.toFixed(0)}°)`);
    t.ok(b.remainingM > 900 && b.remainingM < 1200, `~1 km remains to the start (${b.remainingM.toFixed(0)} m)`);
    const atStart = T.followBack(pts, 0, 0, haversine, bearingOf);
    t.ok(atStart.atStart, 'at the start, atStart is true');
    t.ok(!T.followBack([pts[0]], 0, 0, haversine, bearingOf), 'fewer than two points → null');
  }

  // ---- ghost runner ----
  {
    // reference: 1000 m over 100 s at a steady 10 m/s
    const ref = [];
    for (let i = 0; i <= 100; i++) ref.push({ lat: i * (10 / M_PER_DEG), lon: 0, alt: null, acc: 0, t: i * 1000 });
    const g = T.ghostDelta(ref, 50_000, 600, haversine); // at 50 s the ghost is at 500 m; I am at 600 m
    t.ok(g, 'ghostDelta returns a result');
    t.near(g.ghostDistM, 500, 5, `the ghost is at ~500 m at 50 s (${g.ghostDistM.toFixed(0)})`);
    t.near(g.aheadM, 100, 5, 'I am ~100 m ahead');
    t.near(g.aheadSec, 10, 1, '100 m at 10 m/s ≈ 10 s ahead');
    t.ok(!T.ghostDelta([ref[0]], 0, 0, haversine), 'a one-point reference → null');
  }

  // ---- exports ----
  {
    const pts = [
      { lat: 12.9001, lon: 77.6001, alt: 820.5, acc: 5, t: Date.parse('2026-12-18T06:00:00Z') },
      { lat: 12.9011, lon: 77.6002, alt: 824.0, acc: 5, t: Date.parse('2026-12-18T06:01:00Z') },
    ];
    const gpx = T.trackGpx(pts, 'Morning run');
    t.ok(/<trk>/.test(gpx) && /<trkseg>/.test(gpx) && (gpx.match(/<trkpt /g) || []).length === 2, 'GPX has a track segment of two points');
    t.ok(/<ele>820.5<\/ele>/.test(gpx) && /<time>2026-12-18T06:00:00.000Z<\/time>/.test(gpx), 'GPX carries elevation and time');
    const back = T.parseGpxTrack(gpx);
    t.eq(back.length, 2, 'the GPX parses back to two points');
    t.near(back[0].lat, 12.9001, 1e-6, 'a parsed latitude round-trips');
    t.near(back[1].alt, 824.0, 1e-6, 'a parsed elevation round-trips');

    const kml = T.trackKml(pts, 'Morning run');
    t.ok(/<LineString>/.test(kml) && /77\.6001000,12\.9001000,820\.5/.test(kml), 'KML is a LineString with lon,lat,alt order');

    const csv = T.trackCsv(pts);
    t.ok(csv.charCodeAt(0) === 0xFEFF, 'the CSV starts with a BOM');
    t.ok(csv.includes('Latitude,Longitude,Altitude (m),Accuracy (m),Time'), 'the CSV header');
    t.eq(csv.trim().split('\r\n').length, 3, 'header + two rows');

    const rows = T.tripsSheetRows([{ name: 'Run', type: 'Run', distM: 5000, movingMs: 25 * 60000, elapsedMs: 26 * 60000, climbM: 42, startT: Date.parse('2026-12-18T06:00:00Z') }]);
    t.eq(rows.length, 2, 'trips sheet: header + one trip');
    t.ok(rows[1][2] && typeof rows[1][2] === 'object' && rows[1][2].num === 5, 'distance is a real 5 (km) cell');
    t.ok(rows[1][5].num === 42, 'climb is a real number cell');
  }

  // ---- wording ----
  t.eq(T.fmtPace(5 * 60000 + 30000), '5:30', 'fmtPace minutes:seconds per km');
  t.eq(T.fmtPace(0), '—', 'fmtPace of zero is a dash');
  t.eq(T.fmtClimb(42.4), '42 m', 'fmtClimb rounds to whole metres');
  t.ok(/Kilometre 3\./.test(T.splitSpeech({ km: 3, elapsedMs: 0, paceMsPerKm: 6 * 60000 + 12000 })) && /6 minutes 12/.test(T.splitSpeech({ km: 3, elapsedMs: 0, paceMsPerKm: 6 * 60000 + 12000 })), 'splitSpeech reads the kilometre and pace');
};

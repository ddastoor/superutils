// Sun Path AR — the AR projection (known-answer geometry) and the day-arc / golden-hour reckoning over the real mathcore.
export default async (t, { load, wasm }) => {
  const P = await load('/src/lib/sunpath.ts');
  const e = await wasm('mathcore');
  const { bindMathcore } = await load('/src/wasm/mathcore.ts');
  const m = bindMathcore(e);
  const near = (a, b, eps, msg) => t.ok(Math.abs(a - b) <= eps, `${msg} (${a} vs ${b})`);

  // =================================================================== the camera basis (W3C ZXY, earth = E,N,U)
  // phone held vertical, screen facing the user who faces north → the back camera looks due north, level
  let c = P.cameraBasis(0, 90, 0, 0);
  near(c.forward[0], 0, 1e-9, 'vertical: forward east'); near(c.forward[1], 1, 1e-9, 'vertical: forward north'); near(c.forward[2], 0, 1e-9, 'vertical: forward up');
  near(c.right[0], 1, 1e-9, 'vertical: right east'); near(c.up[2], 1, 1e-9, 'vertical: up is up');
  // phone flat on a table, screen up, top pointing north → the back camera looks straight down
  c = P.cameraBasis(0, 0, 0, 0);
  near(c.forward[2], -1, 1e-9, 'flat: the back camera looks down');
  near(c.up[1], 1, 1e-9, 'flat: screen-up points north'); near(c.right[0], 1, 1e-9, 'flat: screen-right points east');
  // the basis is orthonormal
  for (const [n, v] of [['forward', c.forward], ['right', c.right], ['up', c.up]]) near(Math.hypot(...v), 1, 1e-9, `${n} is a unit vector`);

  // =================================================================== the projection (vertical camera, due north, level)
  c = P.cameraBasis(0, 90, 0, 0);
  const hFov = 65, aspect = 9 / 16; // a portrait phone
  // the sun due north on the horizon projects to the centre
  let pr = P.projectDir(P.dirOf(0, 0), c, hFov, aspect);
  t.ok(pr.infront, 'a sun dead ahead is in front'); near(pr.x, 0, 1e-6, 'dead ahead: x centre'); near(pr.y, 0, 1e-6, 'dead ahead: y centre');
  // a sun at azimuth = hFov/2 (to the right) sits exactly at the right edge (x = 1)
  pr = P.projectDir(P.dirOf(hFov / 2, 0), c, hFov, aspect);
  near(pr.x, 1, 1e-6, 'a sun hFov/2 to the right is at the right edge'); near(pr.y, 0, 1e-6, 'and level in y');
  // to the left → x < 0; above the horizon → y > 0
  t.ok(P.projectDir(P.dirOf(-10, 0), c, hFov, aspect).x < 0, 'a sun to the left projects left');
  t.ok(P.projectDir(P.dirOf(0, 10), c, hFov, aspect).y > 0, 'a sun above the horizon projects up');
  // a sun due south is behind the camera
  pr = P.projectDir(P.dirOf(180, 0), c, hFov, aspect);
  t.ok(!pr.infront, 'a sun behind the camera is not in front'); near(pr.offAngle, 180, 1e-6, 'it is 180° off axis');
  // offAngle: a sun 10° off the forward axis
  near(P.projectDir(P.dirOf(10, 0), c, hFov, aspect).offAngle, 10, 1e-6, 'offAngle is the angle from forward');
  // dirOf matches solarpanel's sunVector
  const SP = await load('/src/lib/solarpanel.ts');
  const a = P.dirOf(37, 21), b = SP.sunVector(37, 21);
  near(a[0], b[0], 1e-12, 'dirOf = sunVector e'); near(a[1], b[1], 1e-12, 'n'); near(a[2], b[2], 1e-12, 'u');

  // landscape (screenAngle 90) is a pure rotation of right/up about forward (forward unchanged, still orthonormal)
  const cl = P.cameraBasis(0, 90, 0, 90);
  near(cl.forward[1], 1, 1e-9, 'landscape: forward unchanged (north)');
  near(cl.right[2], 1, 1e-9, 'landscape: screen-right is now world-up'); // top turned to the side
  near(Math.hypot(...cl.up), 1, 1e-9, 'landscape: up still a unit vector');

  // =================================================================== the day arc + golden/blue (Delhi, 21 Jun)
  const lat = 28.6139, lon = 77.209, zone = 330;
  const arcs = P.solsticeArcs(m, 2026, 6, 21, lat, lon, zone);
  t.ok(arcs.today.peakElev > 80, 'at Delhi the June-solstice sun is nearly overhead at noon');
  t.ok(arcs.june.peakElev > arcs.december.peakElev + 20, 'the June sun climbs much higher than the December sun');
  t.ok(arcs.june.daylightMin > arcs.december.daylightMin, 'June has the longer day');
  // northern hemisphere: the June sun rises north of east (az < 90), the December sun south of east (az > 90)
  const riseAz = (dp) => { let best = dp.samples[0]; for (const s of dp.samples) if (dp.riseMin != null && Math.abs(s.minute - dp.riseMin) < Math.abs(best.minute - dp.riseMin)) best = s; return best.azimuth; };
  t.ok(riseAz(arcs.june) < 85, `June sunrise is north of east (${riseAz(arcs.june).toFixed(0)}°)`);
  t.ok(riseAz(arcs.december) > 95, `December sunrise is south of east (${riseAz(arcs.december).toFixed(0)}°)`);

  const gb = P.goldenBlue(arcs.june);
  const { morning: mo2, evening: ev } = gb;
  t.ok(mo2.blueStart < mo2.goldenStart && mo2.goldenStart < mo2.goldenEnd, 'morning: blue starts, then golden, in order');
  t.ok(ev.goldenStart < ev.goldenEnd && ev.goldenEnd < ev.blueEnd, 'evening: golden then blue, in order');
  // the −4° crossing (golden start) is below the horizon, so before sunrise / after sunset
  t.ok(mo2.goldenStart < arcs.june.riseMin && arcs.june.riseMin < mo2.goldenEnd, 'morning golden straddles sunrise');
  t.ok(ev.goldenStart < arcs.june.setMin && arcs.june.setMin < ev.goldenEnd, 'evening golden straddles sunset');
  // morning blue→golden boundary is the single −4° rising crossing
  near(mo2.goldenStart, mo2.blueEnd, 1e-9, 'the morning blue hour ends where the golden hour starts (−4°)');

  // --- words ---
  t.eq(P.fmtClock(6 * 60 + 5, false), '6:05 am', 'fmtClock 12h am');
  t.eq(P.fmtClock(18 * 60 + 30, false), '6:30 pm', 'fmtClock 12h pm');
  t.eq(P.fmtClock(13 * 60, true), '13:00', 'fmtClock 24h');
  t.eq(P.fmtClock(12 * 60, false), '12:00 pm', 'noon is pm');
  t.eq(P.fmtClock(0, false), '12:00 am', 'midnight is 12 am');
  t.eq(P.fmtClock(null, false), '—', 'no time → dash');
  t.eq(P.compass16(0), 'N', 'compass N'); t.eq(P.compass16(90), 'E', 'compass E');
};

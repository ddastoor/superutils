// Wikipedia Around Me — the GeoSearch URL, parsing the answer, and the distance/bearing sort (over the real geo.wasm).
export default async (t, { load, wasm }) => {
  const W = await load('/src/lib/wikinear.ts');
  const e = await wasm('geo');
  const { bindGeo } = await load('/src/wasm/geo.ts');
  const g = bindGeo(e);
  const inv = (a, b, c, d) => g.inverse(a, b, c, d);

  // --- the GeoSearch URL ---
  const u = new URL(W.geosearchUrl(28.6139, 77.209, 5000, 50));
  t.eq(u.origin + u.pathname, 'https://en.wikipedia.org/w/api.php', 'the host and path');
  t.eq(u.searchParams.get('list'), 'geosearch', 'list=geosearch');
  t.eq(u.searchParams.get('gscoord'), '28.6139|77.209', 'the coordinates');
  t.eq(u.searchParams.get('gsradius'), '5000', 'the radius');
  t.eq(u.searchParams.get('gslimit'), '50', 'the limit');
  t.eq(u.searchParams.get('origin'), '*', 'anonymous CORS');
  t.eq(u.searchParams.get('format'), 'json', 'json');
  // the radius is clamped to GeoSearch's 10 km cap, the limit to 500
  t.eq(new URL(W.geosearchUrl(0, 0, 50000, 9999)).searchParams.get('gsradius'), '10000', 'radius capped at 10 km');
  t.eq(new URL(W.geosearchUrl(0, 0, 1, 9999)).searchParams.get('gslimit'), '500', 'limit capped at 500');

  // --- parsing ---
  const json = { query: { geosearch: [
    { pageid: 1, title: 'India Gate', lat: 28.6129, lon: 77.2295, dist: 100 },
    { pageid: 2, title: 'Rashtrapati Bhavan', lat: 28.6143, lon: 77.1994, dist: 900 },
    { pageid: 1, title: 'India Gate', lat: 28.6129, lon: 77.2295 }, // a duplicate pageid → dropped
    { pageid: 3, title: 'No coords' },                               // no coordinates → dropped
    { pageid: 4, title: 'Bad', lat: 200, lon: 0 },                   // out of range → dropped
  ] } };
  const places = W.readGeosearch(json);
  t.eq(places.length, 2, 'two valid places (duplicate, no-coords and out-of-range dropped)');
  t.eq(places[0].title, 'India Gate', 'order preserved (nearest-first as MediaWiki returns)');
  t.eq(W.readGeosearch({}).length, 0, 'an empty answer → no places');
  t.eq(W.readGeosearch({ query: { geosearch: 'oops' } }).length, 0, 'a malformed answer → no places');

  // --- distance + bearing, nearest first (real geo.wasm) ---
  const here = { lat: 28.6139, lon: 77.209 };
  const near = W.withDistance(places, here.lat, here.lon, inv);
  t.ok(near[0].metres <= near[1].metres, 'sorted nearest first');
  // India Gate is ~1.8 km east-ish of the point; Rashtrapati Bhavan ~0.9 km west
  const gate = near.find((n) => n.title === 'India Gate'), rb = near.find((n) => n.title === 'Rashtrapati Bhavan');
  t.ok(gate.metres > 1500 && gate.metres < 2200, `India Gate ~1.8 km (${Math.round(gate.metres)} m)`);
  t.ok(gate.bearing > 60 && gate.bearing < 120, `India Gate roughly east (${Math.round(gate.bearing)}°)`);
  t.ok(rb.bearing > 240 && rb.bearing < 300, `Rashtrapati Bhavan roughly west (${Math.round(rb.bearing)}°)`);

  // --- words ---
  t.eq(W.fmtDist(4), 'within 10 m', 'tiny distance');
  t.eq(W.fmtDist(324), '320 m', 'metres to the nearest 10');
  t.eq(W.fmtDist(1234), '1.2 km', 'km with a decimal under 10 km');
  t.eq(W.fmtDist(12345), '12 km', 'whole km beyond');
  t.eq(W.fmtBearing(45), 'NE · 45°', 'bearing word and degrees');
  t.eq(W.fmtBearing(0), 'N · 0°', 'due north');
};

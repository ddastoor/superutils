// Point to Any Place & Find Each Other (#238) — the reckoning. The distance and bearing are geo.wasm's (tested
// exhaustively in geo.test); here we check that a typed place becomes the right target (coordinates, a DIGIPIN, a
// Plus Code, a map link, a city by name, else a worded problem), the aim (distance/bearing/midpoint) and the words.
export default async (t, { load, wasm }) => {
  const { bindGeo } = await load('/src/wasm/geo.ts');
  const g = bindGeo(await wasm('geo'));
  const P = await load('/src/lib/pointto.ts');
  const D = await load('/src/lib/digipin.ts');
  const { resolvePlace, aim, fmtRange, pointLine, compassPoint, arrowAngle, encodeAt, parseAt } = P;

  // ---- aim: the great circle to a far place ----
  const london = { lat: 51.5074, lon: -0.1278 }, paris = { lat: 48.8566, lon: 2.3522 };
  const a = aim(g, london, paris.lat, paris.lon);
  t.ok(a.metres > 330000 && a.metres < 350000, `London → Paris ≈ 343 km (got ${(a.metres / 1000).toFixed(1)} km)`);
  t.ok(a.bearing > 130 && a.bearing < 170, `bearing London → Paris is south-east-ish (${Math.round(a.bearing)}°)`);
  t.ok(['SE', 'SSE', 'ESE'].includes(a.point), `compass point SE-ish (${a.point})`);
  t.ok(a.mid[0] > paris.lat && a.mid[0] < london.lat, 'the midpoint latitude is between the two');
  // pointing from a place to itself
  t.ok(aim(g, london, london.lat, london.lon).metres < 1, 'distance to the same point ≈ 0');

  // ---- resolvePlace: coordinates ----
  let r = await resolvePlace('28.6139, 77.2090', g, null, D.loadPlaces);
  t.ok(!('problem' in r), 'coordinates resolve'); t.near(r.lat, 28.6139, 1e-4, 'coords lat'); t.near(r.lon, 77.2090, 1e-4, 'coords lon');
  t.ok(/coordinates/i.test(r.how), 'read as coordinates');

  // ---- a DIGIPIN (its cell centre, inside India Post's grid; re-encoding the centre gives the same code back) ----
  r = await resolvePlace('4T396F42L7', g, null, D.loadPlaces);
  t.ok(!('problem' in r) && r.lat >= 2.5 && r.lat <= 38.5 && r.lon >= 63.5 && r.lon <= 99.5, 'a DIGIPIN resolves to a point in India Post’s grid');
  t.eq(g.digipin(r.lat, r.lon), '4T396F42L7', 'the cell centre encodes back to the same DIGIPIN');
  t.eq(r.label, '4T396F42L7', 'a DIGIPIN labels itself');

  // ---- a whole Plus Code ----
  r = await resolvePlace('7JWVJ675+HJ', g, null, D.loadPlaces);
  t.ok(!('problem' in r) && r.lat > 28 && r.lat < 29 && r.lon > 76 && r.lon < 78, 'a Plus Code resolves');

  // ---- a short Plus Code beside a town ----
  r = await resolvePlace('J675+HJ New Delhi', g, null, D.loadPlaces);
  t.ok(!('problem' in r) && r.lat > 28 && r.lat < 29, 'a short Plus Code beside a town resolves');
  // ...and with no town and no location: a worded problem, not a wrong guess
  r = await resolvePlace('J675+HJ', g, null, D.loadPlaces);
  t.ok('problem' in r, 'a short Plus Code with no town is a problem, not a guess');

  // ---- a city by name ----
  r = await resolvePlace('London', g, null, D.loadPlaces);
  t.ok(!('problem' in r), 'a city name resolves'); t.near(r.lat, 51.5, 0.6, 'London latitude'); t.near(r.lon, -0.12, 0.6, 'London longitude');
  t.ok(/London/.test(r.label), `labelled London (${r.label})`);
  r = await resolvePlace('Mumbai', g, null, D.loadPlaces);
  t.ok(!('problem' in r) && r.lat > 18 && r.lat < 20 && r.lon > 72 && r.lon < 73.5, 'Mumbai resolves');

  // ---- a Google Maps link ----
  r = await resolvePlace('https://www.google.com/maps/place/x/@48.8584,2.2945,17z', g, null, D.loadPlaces);
  t.ok(!('problem' in r) && Math.abs(r.lat - 48.8584) < 0.01 && Math.abs(r.lon - 2.2945) < 0.01, 'a Google Maps link resolves');

  // ---- nonsense and empty ----
  t.ok('problem' in (await resolvePlace('qwptzzzx not a place at all', g, null, D.loadPlaces)), 'nonsense → problem');
  t.ok('problem' in (await resolvePlace('   ', g, null, D.loadPlaces)), 'empty → problem');

  // ---- fmtRange ----
  t.eq(fmtRange(140), '140 m', 'close up: metres');
  t.eq(fmtRange(999), '999 m', 'just under a km: metres');
  t.eq(fmtRange(3440), '3.4 km', 'a few km: one decimal');
  t.eq(fmtRange(820000), '820 km', 'far: whole km');
  t.eq(fmtRange(12400000), '12,400 km', 'very far: grouped km');
  t.eq(fmtRange(-5), '0 m', 'negative clamped');

  // ---- pointLine ----
  const line = pointLine('Paris', a);
  t.ok(line.startsWith('Paris · ') && line.includes('°') && /km|m/.test(line), `pointLine reads right: "${line}"`);

  // ---- the shared link helpers (reused from backspot) still work here ----
  t.eq(encodeAt({ lat: 12.9716, lon: 77.5946, name: 'Me' }), 'at=12.971600,77.594600&n=Me', 'encodeAt');
  const s = parseAt('#/pointto?at=12.971600,77.594600&n=Me');
  t.ok(s && Math.abs(s.lat - 12.9716) < 1e-6 && s.name === 'Me', 'parseAt reads a pointto link');
  t.eq(parseAt('at=91,0'), null, 'out of range → null');
  // the arrow turns to the bearing given the heading
  t.eq(arrowAngle(90, 0), 90, 'target east, facing north → arrow right');
  t.eq(arrowAngle(0, 90), 270, 'target north, facing east → arrow left');
  t.eq(compassPoint(0), 'N', 'compass 0 → N');
};

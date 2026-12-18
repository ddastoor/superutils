// Waypoint Logger (potentials #242) — the reckoning in src/lib/waypoints.ts (no DOM): averaging a run of fixes (weighted
// mean + a likely error), the total of the legs, and the CSV / Excel-rows / KML / GPX exports with their escaping.
export default async (t, { load }) => {
  const m = await load('src/lib/waypoints.ts');
  const T = Date.UTC(2026, 11, 18, 10, 0, 0); // a fixed time → ISO "2026-12-18T10:00:00.000Z"

  // ---- averagePosition ----
  t.eq(m.averagePosition([]), null, 'no fixes → null');
  const flat = m.averagePosition([
    { lat: 12.9, lon: 77.6, acc: 10, alt: 900 },
    { lat: 12.9, lon: 77.6, acc: 10, alt: 910 },
  ]);
  t.near(flat.lat, 12.9, 1e-9, 'centre latitude');
  t.near(flat.lon, 77.6, 1e-9, 'centre longitude');
  t.near(flat.acc, 10, 0.01, 'no scatter → the error is the fix accuracy (10 m)');
  t.near(flat.alt, 905, 0.01, 'altitude is the mean');
  t.eq(flat.n, 2, 'counts the fixes');
  // the weighting: a ±5 m fix should pull the mean far more than a ±50 m one
  const wtd = m.averagePosition([{ lat: 0, lon: 0, acc: 5 }, { lat: 0.001, lon: 0, acc: 50 }]);
  t.ok(wtd.lat < 0.0001, `the sharp (±5 m) fix dominates the mean (${wtd.lat})`);
  t.ok(wtd.acc >= 5, `the error is at least the best accuracy (${wtd.acc})`);
  // scatter floor: two tight-accuracy fixes 0.001° (~111 m) apart → the error is driven by the scatter, not 5 m
  const scat = m.averagePosition([{ lat: 0, lon: 0, acc: 5 }, { lat: 0.001, lon: 0, acc: 5 }]);
  t.ok(scat.acc > 40, `scattered fixes raise the error well above the accuracy (${scat.acc} m)`);
  // a fix with no altitude → alt null
  t.eq(m.averagePosition([{ lat: 1, lon: 1, acc: 8 }]).alt, null, 'no altitude reported → null');

  // ---- legTotal (dist injected) ----
  const wps = [
    { id: 'a', name: 'Point 1', note: '', lat: 0, lon: 0, acc: 8, alt: 900, n: 30, t: T },
    { id: 'b', name: 'Corner, NE', note: 'by the big tree', lat: 0.001, lon: 0, acc: 6, alt: null, n: 25, t: T + 60000 },
    { id: 'c', name: 'Gate <main>', note: 'line1\nline2', lat: 0.001, lon: 0.001, acc: 10, alt: 905, n: 40, t: T + 120000 },
  ];
  t.eq(m.legTotal(wps, () => 7), 14, 'legTotal sums the legs (2 legs × 7)');
  t.eq(m.legTotal([wps[0]], () => 7), 0, 'one point → no legs');

  // ---- toCsv ----
  const csv = m.toCsv(wps);
  t.ok(csv.startsWith('\ufeff'), 'CSV starts with a BOM (Excel reads UTF-8)');
  const lines = csv.replace(/^\ufeff/, '').trimEnd().split('\r\n');
  t.eq(lines[0], 'Name,Latitude,Longitude,Error (m),Altitude (m),Note,Fixes,Time', 'CSV header');
  t.eq(lines[1], 'Point 1,0.0000000,0.0000000,8,900,,30,2026-12-18T10:00:00.000Z', 'CSV row, 7-decimal coords, ISO time');
  t.eq(lines[2], '"Corner, NE",0.0010000,0.0000000,6,,by the big tree,25,2026-12-18T10:01:00.000Z', 'a comma in a name is quoted; no altitude → empty');
  t.ok(/"line1\nline2"/.test(lines[3]), 'a newline in a note is quoted');

  // ---- sheetRows ----
  const rows = m.sheetRows(wps);
  t.eq(rows[0][0], 'Name', 'sheet header row');
  t.eq(rows[1][0], 'Point 1', 'name is text');
  t.eq(rows[1][1].num, 0, 'latitude is a number cell');
  t.near(rows[2][1].num, 0.001, 1e-9, 'latitude keeps precision');
  t.eq(rows[1][3].num, 8, 'error is a number cell');
  t.eq(rows[2][4], '', 'no altitude → empty text cell');
  t.eq(rows[1][6].num, 30, 'fixes is a number cell');

  // ---- toKml: coordinates are lon,lat[,alt]; names escaped; photo embedded in CDATA ----
  const kml = m.toKml(wps, 'Field survey');
  t.ok(/<kml xmlns="http:\/\/www\.opengis\.net\/kml\/2\.2">/.test(kml), 'KML namespace');
  t.ok(kml.includes('<name>Field survey</name>'), 'document name');
  t.ok(kml.includes('<coordinates>0.0000000,0.0000000,900</coordinates>'), 'coordinates are lon,lat,alt');
  t.ok(kml.includes('<coordinates>0.0010000,0.0010000,905</coordinates>'), 'third point coordinates');
  t.ok(kml.includes('<name>Gate &lt;main&gt;</name>'), 'the name is XML-escaped');
  const withPhoto = m.toKml([{ ...wps[0], photo: 'data:image/jpeg;base64,AAA=' }]);
  t.ok(/<!\[CDATA\[[\s\S]*<img src="data:image\/jpeg;base64,AAA="/.test(withPhoto), 'a photo is embedded in the CDATA description');

  // ---- toGpx: lat/lon attributes, ele, time, name, desc ----
  const gpx = m.toGpx(wps, 'Field survey');
  t.ok(/<gpx version="1.1"[\s\S]*xmlns="http:\/\/www\.topografix\.com\/GPX\/1\/1">/.test(gpx), 'GPX root');
  t.ok(gpx.includes('<wpt lat="0.0000000" lon="0.0000000">'), 'a wpt with lat/lon attributes');
  t.ok(gpx.includes('<ele>900</ele>'), 'altitude → <ele>');
  t.ok(gpx.includes('<time>2026-12-18T10:00:00.000Z</time>'), 'time in ISO 8601');
  t.ok(gpx.includes('<desc>by the big tree</desc>'), 'the note → <desc>');
  t.ok(gpx.includes('<name>Gate &lt;main&gt;</name>'), 'the name is XML-escaped');
  t.ok(!/<ele>/.test(gpx.split('<wpt')[2]), 'a point without altitude has no <ele>');

  // ---- wording ----
  t.eq(m.fmtError(8), '± 8 m', 'fmtError metres');
  t.eq(m.fmtError(1500), '± 1.5 km', 'fmtError kilometres');
  t.eq(m.fmtError(-1), '—', 'fmtError negative → —');
  t.eq(m.fmtCoord(12.9, 77.6), '12.900000, 77.600000', 'fmtCoord 6 decimals');
  t.eq(m.fmtLength(250), '250 m', 'fmtLength metres');
  t.eq(m.fmtLength(1234), '1.23 km', 'fmtLength kilometres');
};

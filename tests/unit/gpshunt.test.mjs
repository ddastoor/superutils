// GPS Treasure Hunt (#239) — the reckoning: the closeness bands and "warmer / colder", the hunt ⇄ compact JSON with
// validation, the base64url link payload, the h= parameter reader, and the Save / Load working file. The GPS distance /
// bearing / arrow are geo.wasm's + Back to My Spot's (tested in geo.test and backspot.test); the encrypt / decrypt is
// the crypto worker's (tested in the e2e round trip).
export default async (t, { load }) => {
  const G = await load('/src/lib/gpshunt.ts');
  const {
    FOUND_M, closeness, BAND_WORD, warmth, WARMTH_WORD,
    huntToJson, huntFromJson, b64urlEncode, b64urlDecode, paramOf, huntFile, readHuntFile,
    arrowAngle, compassPoint, fmtDistance,
  } = G;

  // ---- closeness bands ----
  t.eq(closeness(0), 'here', 'at the spot → here');
  t.eq(closeness(FOUND_M), 'here', 'at the found radius → here');
  t.eq(closeness(FOUND_M + 0.1), 'burning', 'just past the radius → burning');
  t.eq(closeness(25), 'burning', '25 m → burning');
  t.eq(closeness(75), 'hot', '75 m → hot');
  t.eq(closeness(200), 'warm', '200 m → warm');
  t.eq(closeness(600), 'cool', '600 m → cool');
  t.eq(closeness(601), 'cold', 'beyond 600 m → cold');
  t.eq(closeness(50000), 'cold', 'far → cold');
  t.ok(BAND_WORD.here && BAND_WORD.burning && BAND_WORD.cold, 'every band has a word');

  // ---- warmer / colder ----
  t.eq(warmth(100, 80), 'warmer', 'closing in → warmer');
  t.eq(warmth(80, 100), 'colder', 'moving away → colder');
  t.eq(warmth(100, 99), 'same', 'a change under 2 m → same');
  t.eq(warmth(100, 100), 'same', 'no change → same');
  t.eq(WARMTH_WORD.same, '', 'no word for "same"');

  // ---- hunt ⇄ compact JSON ----
  const hunt = { title: 'Garden hunt', spots: [
    { lat: 12.9716, lon: 77.5946, acc: 8, clue: 'Look under the mango tree', name: 'tree' },
    { lat: 12.9718, lon: 77.5949, acc: 5, clue: 'Behind the blue pot' },
  ] };
  const json = huntToJson(hunt);
  const back = huntFromJson(json);
  t.ok('hunt' in back, 'huntFromJson reads the JSON back');
  t.eq(back.hunt.title, 'Garden hunt', 'the title round-trips');
  t.eq(back.hunt.spots.length, 2, 'both spots round-trip');
  t.near(back.hunt.spots[0].lat, 12.9716, 1e-6, 'latitude kept to 6 decimals');
  t.near(back.hunt.spots[0].lon, 77.5946, 1e-6, 'longitude kept to 6 decimals');
  t.eq(back.hunt.spots[0].clue, 'Look under the mango tree', 'the clue round-trips');
  t.eq(back.hunt.spots[0].name, 'tree', 'the name round-trips');
  t.eq(back.hunt.spots[1].name, undefined, 'a spot with no name stays nameless');

  // ---- huntFromJson validation ----
  t.ok('problem' in huntFromJson('not json'), 'not JSON → a problem');
  t.ok('problem' in huntFromJson('{}'), 'no spots → a problem');
  t.ok('problem' in huntFromJson('{"s":[]}'), 'empty spots → a problem');
  t.ok('problem' in huntFromJson('{"s":[{"a":200,"o":0,"c":"x"}]}'), 'a bad latitude → no usable spot → a problem');
  const mixed = huntFromJson('{"t":"T","s":[{"a":10,"o":20,"c":"ok"},{"a":999,"o":0,"c":"bad"}]}');
  t.ok('hunt' in mixed && mixed.hunt.spots.length === 1, 'an out-of-range spot is dropped, the good one kept');

  // ---- base64url round trip ----
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255, 62, 63]);
  const enc = b64urlEncode(bytes);
  t.ok(!/[+/=]/.test(enc), 'base64url has no + / or = padding');
  const dec = b64urlDecode(enc);
  t.ok(dec && dec.length === bytes.length && [...dec].every((v, i) => v === bytes[i]), 'base64url decodes to the same bytes');
  t.eq(b64urlDecode('not base64 !!!'), null, 'junk → null');
  t.eq(b64urlDecode(''), null, 'empty → null');
  // a real-ish encrypted payload is well over 60 bytes
  t.ok(b64urlEncode(new Uint8Array(200)).length > 200, 'a 200-byte payload encodes to a longer string');

  // ---- paramOf (the h= in a link) ----
  t.eq(paramOf('#/gpshunt?h=ABC_123-xyz'), 'ABC_123-xyz', 'reads h= out of a hash');
  t.eq(paramOf('https://x.y/utils/#/gpshunt?h=PAY load'), 'PAY', 'stops at a space');
  t.eq(paramOf('Here is the hunt: #/gpshunt?h=ABCdef.'), 'ABCdef', 'drops a trailing full stop');
  t.eq(paramOf('#/gpshunt'), null, 'no h= → null');
  t.eq(paramOf(''), null, 'empty → null');

  // ---- Save / Load working file ----
  const file = huntFile(hunt);
  t.ok(file.includes('"SuperUtils"') && file.includes('"gps-treasure-hunt"'), 'the file names the app and kind');
  const rf = readHuntFile(file);
  t.ok('hunt' in rf && rf.hunt.spots.length === 2, 'the file round-trips');
  t.eq(rf.hunt.spots[0].clue, 'Look under the mango tree', 'the clue survives the file');
  t.ok('problem' in readHuntFile('nope'), 'not JSON → a problem');
  t.ok('problem' in readHuntFile('{"app":"Other","kind":"gps-treasure-hunt","hunt":{"spots":[]}}'), 'wrong app → a problem');
  t.ok('problem' in readHuntFile('{"app":"SuperUtils","kind":"gps-treasure-hunt","format":9,"hunt":{"spots":[]}}'), 'a newer format → a problem');
  t.ok('problem' in readHuntFile('{"app":"SuperUtils","kind":"gps-treasure-hunt","format":1,"hunt":{"spots":[]}}'), 'no spots → a problem');

  // ---- the re-exported geo helpers work here too ----
  t.near(arrowAngle(180, 270), 270, 1e-9, 'arrowAngle(180, 270) = 270');
  t.eq(compassPoint(0), 'N', 'bearing 0 → N');
  t.eq(compassPoint(180), 'S', 'bearing 180 → S');
  t.ok(/^\d+ m$/.test(fmtDistance(42)), 'fmtDistance under a km is metres');
};

// QR Treasure Hunt (#142) — the pure helpers: the reveal/place model, the card payload encode/decode (round trip,
// unicode, refusals), the card URL, reading a scanned QR, and the Save / Load hunt file.
export default async (t, { load }) => {
  const Q = await load('/src/lib/qrhunt.ts');

  const hunt = {
    title: 'Birthday hunt', id: 'abc123', finish: '🎉 Cake in the oven!',
    stops: [
      { place: 'under the doormat', clue: 'Where shoes are wiped, look beneath.' },
      { place: 'in the fridge', clue: 'I am cold and keep the milk.' },
      { place: 'on the bookshelf', clue: 'Between the stories I hide.' },
    ],
  };
  const N = 3;

  // --- model ---
  t.eq(Q.cardCount(hunt), 3, 'three cards');
  t.eq(Q.startClue(hunt), 'Where shoes are wiped, look beneath.', 'the start clue leads to card 1');
  t.eq(Q.placeOf(hunt, 1), 'under the doormat', 'card 1 hidden under the doormat');
  t.eq(Q.placeOf(hunt, 3), 'on the bookshelf', 'card 3 place');
  t.eq(Q.revealOf(hunt, 1), 'I am cold and keep the milk.', 'card 1 reveals the clue to card 2');
  t.eq(Q.revealOf(hunt, 2), 'Between the stories I hide.', 'card 2 reveals the clue to card 3');
  t.eq(Q.revealOf(hunt, 3), '🎉 Cake in the oven!', 'the last card reveals the finish');
  t.eq(Q.revealOf(hunt, 0), '', 'out of range → empty');
  t.eq(Q.revealOf(hunt, 4), '', 'out of range → empty');

  // --- newId ---
  const id = Q.newId();
  t.ok(/^[a-z0-9]{8}$/.test(id), `newId is 8 lowercase alphanumerics (${id})`);
  t.ok(Q.newId() !== Q.newId(), 'two ids differ');

  // --- payloadOf ---
  t.eq(Q.payloadOf(hunt, 2), { t: 'Birthday hunt', h: 'abc123', k: 2, n: 3, x: 'Between the stories I hide.', d: false }, 'card 2 payload');
  t.eq(Q.payloadOf(hunt, 3).d, true, 'the last card is marked done');
  t.eq(Q.payloadOf(hunt, 3).x, '🎉 Cake in the oven!', 'the last card shows the finish');

  // --- encode / decode round trip (unicode + emoji) ---
  for (let k = 1; k <= N; k++) {
    const enc = Q.encodePayload(Q.payloadOf(hunt, k));
    t.ok(/^[A-Za-z0-9\-_]+$/.test(enc), `card ${k} payload is url-safe base64`);
    t.eq(Q.decodePayload(enc), Q.payloadOf(hunt, k), `card ${k} decodes back exactly`);
  }
  // Devanagari + emoji survive
  const uni = { t: 'खोज', h: 'x', k: 1, n: 1, x: 'मेज़ के नीचे 🎁', d: true };
  t.eq(Q.decodePayload(Q.encodePayload(uni)), uni, 'unicode + emoji round trip');

  // --- decode refusals ---
  t.eq(Q.decodePayload('not base64 !!!'), null, 'garbage → null');
  t.eq(Q.decodePayload(Q.encodePayload({ t: 'x', h: 'h', k: 5, n: 3, x: 'c', d: false })), null, 'k > n → null');
  t.eq(Q.decodePayload(btoa('{"hello":1}').replace(/=+$/, '')), null, 'JSON that is not a payload → null');
  t.eq(Q.decodePayload(Q.encodePayload({ t: 'x', h: 'h', k: 0, n: 3, x: 'c', d: false })), null, 'k < 1 → null');

  // --- cardUrl + paramOf + readScanned ---
  const url = Q.cardUrl('https://ddastoor.github.io/utils/', hunt, 2);
  t.ok(url.startsWith('https://ddastoor.github.io/utils/#/qrhunt?p='), `card URL is the app address with the payload (${url.slice(0, 48)}…)`);
  t.eq(Q.decodePayload(Q.paramOf(url)), Q.payloadOf(hunt, 2), 'paramOf pulls the payload out of the URL');
  t.eq(Q.paramOf('#/qrhunt?p=ABC&from=fav'), 'ABC', 'paramOf stops at the next &');
  t.eq(Q.paramOf('#/qrhunt'), null, 'no p → null');
  t.eq(Q.readScanned(url), Q.payloadOf(hunt, 2), 'readScanned reads a whole card URL');
  t.eq(Q.readScanned(Q.encodePayload(Q.payloadOf(hunt, 1))), Q.payloadOf(hunt, 1), 'readScanned reads a bare payload');
  t.eq(Q.readScanned('https://example.com/not-a-hunt'), null, 'a random URL → null');
  t.eq(Q.readScanned('just some text'), null, 'random text → null');

  // --- Save / Load file ---
  const f = Q.huntFile(hunt);
  t.eq(f.app, 'SuperUtils', 'file app tag');
  t.eq(f.kind, 'qr-treasure-hunt', 'file kind');
  t.eq(Q.readHuntFile(JSON.stringify(f)), hunt, 'a saved hunt reads back exactly');
  t.throws(() => Q.readHuntFile('{not json'), /not JSON|not a saved hunt/, 'not JSON refused');
  t.throws(() => Q.readHuntFile('{"app":"Other","kind":"qr-treasure-hunt","format":1,"hunt":{}}'), /not a SuperUtils/, 'wrong app refused');
  t.throws(() => Q.readHuntFile(JSON.stringify({ app: 'SuperUtils', kind: 'qr-treasure-hunt', format: 2, hunt: {} })), /newer version/, 'newer format refused');
  t.throws(() => Q.readHuntFile(JSON.stringify({ app: 'SuperUtils', kind: 'qr-treasure-hunt', format: 1, hunt: { stops: 'nope' } })), /damaged/, 'damaged hunt refused');
  // a hunt with no id gets one; fields are trimmed to length
  const noId = Q.readHuntFile(JSON.stringify({ app: 'SuperUtils', kind: 'qr-treasure-hunt', format: 1, hunt: { title: 'T', finish: 'F', stops: [{ place: 'p', clue: 'c' }] } }));
  t.ok(/^[a-z0-9]{8}$/.test(noId.id), 'a hunt with no id gets a fresh one');
  t.eq(noId.stops.length, 1, 'its one stop kept');
};

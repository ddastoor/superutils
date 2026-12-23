// Exhaustive unit tests for CyberChef (#/cyberchef, potentials #70):
// Tests 70+ composable operations, binary-safe multi-step pipelines (Gzip -> Base64 -> From Base64 -> Gunzip),
// hash-wasm WASM digests & HMAC, AES-256-GCM authenticated encryption, XOR & XOR Brute Force, RC4, ROT/Caesar/
// Vigenère/Atbash, Base32/58/85/Hex/Hexdump/Binary/Morse, Extractors & Defang/Refang, Entropy, JWT/CIDR/CSV/JSON,
// Breakpoints & Disabled steps, Magic auto-detect, all 6 starter recipes, URL recipe serialization & error paths.
export default async (t, { load }) => {
  const cc = await load('/src/lib/cyberchef.ts');
  const step = (opId, args = {}, extra = {}) => ({ id: opId, opId, args, ...extra });
  const bakeText = async (input, steps) => cc.toText((await cc.bakeRecipe(cc.toBytes(input), steps)).output);

  t.ok(cc.CHEF_OPS.length >= 70, `at least 70 CyberChef operations registered (${cc.CHEF_OPS.length})`);

  // ---- 1. Encoding round-trips (Base64, URL-safe, Base32, Base58, Base85, Hex, Hexdump, Binary, Decimal, Morse, URL, HTML, Unicode) ----
  const binSample = new Uint8Array([0, 1, 2, 127, 128, 254, 255, 65, 66, 67]);
  for (const [enc, dec] of [
    ['to-base64', 'from-base64'],
    ['to-base32', 'from-base32'],
    ['to-base58', 'from-base58'],
    ['to-base85', 'from-base85'],
    ['to-hex', 'from-hex'],
    ['to-hexdump', 'from-hexdump'],
    ['to-binary', 'from-binary'],
    ['to-decimal', 'from-decimal'],
  ]) {
    const res = await cc.bakeRecipe(binSample, [step(enc), step(dec)]);
    t.ok(res.output.length === binSample.length && res.output.every((b, i) => b === binSample[i]), `binary round-trip ${enc} -> ${dec}`);
  }
  t.eq(await bakeText('SOS 123', [step('to-morse'), step('from-morse')]), 'SOS 123', 'Morse code round-trip');
  t.eq(await bakeText('hello world & <tag>', [step('url-encode'), step('url-decode')]), 'hello world & <tag>', 'URL encode/decode round-trip');
  t.eq(await bakeText('<a href="x">&</a>', [step('html-encode'), step('html-decode')]), '<a href="x">&</a>', 'HTML entity round-trip');
  t.eq(await bakeText('Namaste 🙏', [step('escape-unicode'), step('unescape-unicode')]), 'Namaste 🙏', 'Unicode escape round-trip');

  // ---- 2. Binary-safe multi-step chain: JSON -> Gzip -> XOR -> Base64 -> From Base64 -> XOR -> Gunzip -> JSON Key Extract ----
  {
    const src = '{"secret":{"token":"SUPER-2026"}}';
    const out = await bakeText(src, [
      step('gzip'),
      step('xor', { key: 'deadbeef', fmt: 'hex' }),
      step('to-base64', { urlSafe: true }),
      step('from-base64'),
      step('xor', { key: 'deadbeef', fmt: 'hex' }),
      step('gunzip'),
      step('json-path', { path: 'secret.token' }),
    ]);
    t.eq(out, 'SUPER-2026', '7-step binary-safe pipeline preserves raw binary through Gzip/XOR/Base64');
  }

  // ---- 3. Compression round-trips (Gzip, Zlib, Raw Deflate) ----
  for (const [c, d] of [['gzip', 'gunzip'], ['zlib-deflate', 'zlib-inflate'], ['raw-deflate', 'raw-inflate']]) {
    t.eq(await bakeText('SuperUtils CyberChef '.repeat(20), [step(c), step(d)]), 'SuperUtils CyberChef '.repeat(20), `compression round-trip ${c}/${d}`);
  }

  // ---- 4. Ciphers & Crypto (ROT13, ROT47, Caesar, Atbash, Vigenère, RC4, XOR Brute Force, AES-256-GCM) ----
  t.eq(await bakeText('Hello World!', [step('rot13'), step('rot13')]), 'Hello World!', 'ROT13 involution');
  t.eq(await bakeText('Hello World! 123', [step('rot47'), step('rot47')]), 'Hello World! 123', 'ROT47 involution');
  t.eq(await bakeText('AttackAtDawn', [step('caesar', { shift: 7 }), step('caesar', { shift: -7 })]), 'AttackAtDawn', 'Caesar shift round-trip');
  t.eq(await bakeText('AbC xYz', [step('atbash'), step('atbash')]), 'AbC xYz', 'Atbash involution');
  t.eq(await bakeText('Hello SuperUtils!', [step('vigenere-encode', { key: 'KEY' }), step('vigenere-decode', { key: 'KEY' })]), 'Hello SuperUtils!', 'Vigenère round-trip');
  t.eq(await bakeText('Stream cipher payload', [step('rc4', { key: 'k123', fmt: 'utf8' }), step('rc4', { key: 'k123', fmt: 'utf8' })]), 'Stream cipher payload', 'RC4 round-trip');

  // AES-256-GCM authenticated encryption + wrong passphrase rejection
  {
    const ct = (await cc.bakeRecipe(cc.toBytes('Top Secret Plan'), [step('aes-gcm-encrypt', { passphrase: 'correct-horse' })])).output;
    t.eq(cc.toText(ct.subarray(0, 4)), 'AGCM', 'AES-GCM writes AGCM header');
    const pt = (await cc.bakeRecipe(ct, [step('aes-gcm-decrypt', { passphrase: 'correct-horse' })])).output;
    t.eq(cc.toText(pt), 'Top Secret Plan', 'AES-256-GCM decrypts with matching passphrase');
    let failed = false;
    try { await cc.bakeRecipe(ct, [step('aes-gcm-decrypt', { passphrase: 'wrong-pass' })]); } catch { failed = true; }
    t.eq(failed, true, 'AES-256-GCM rejects wrong passphrase');
  }

  // XOR Brute Force finds single-byte key 0x5a with crib
  {
    const plain = 'https://example.org/secret-payload';
    const xored = (await cc.bakeRecipe(cc.toBytes(plain), [step('xor', { key: '5a', fmt: 'hex' })])).output;
    const cracked = cc.toText((await cc.bakeRecipe(xored, [step('xor-bruteforce', { crib: 'https://', top: 1 })])).output);
    t.ok(cracked.includes('0x5a') && cracked.includes(plain), `XOR brute force recovers 0x5a (${cracked})`);
  }

  // ---- 5. hash-wasm WebAssembly digests & HMAC (known RFC/NIST vectors) ----
  t.eq(await bakeText('abc', [step('md5')]), '900150983cd24fb0d6963f7d28e17f72', 'MD5("abc") via hash-wasm');
  t.eq(await bakeText('abc', [step('sha1')]), 'a9993e364706816aba3e25717850c26c9cd0d89d', 'SHA-1("abc") via hash-wasm');
  t.eq(await bakeText('abc', [step('sha256')]), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256("abc") via hash-wasm');
  t.eq(await bakeText('abc', [step('sha3-256')]), '3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532', 'SHA3-256("abc") via hash-wasm');
  t.eq(await bakeText('123456789', [step('crc32')]), 'cbf43926', 'CRC-32("123456789") via hash-wasm');
  t.eq(await bakeText('The quick brown fox jumps over the lazy dog', [step('hmac', { key: 'key', alg: 'sha256' })]), 'f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8', 'HMAC-SHA256 RFC vector via hash-wasm');
  t.ok((await bakeText('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', [step('analyze-hash')])).includes('SHA-256'), 'Analyze Hash identifies 64-hex SHA-256');

  // ---- 6. Extractors, Defang/Refang, Entropy, Formats & Text Ops ----
  t.eq(await bakeText('Visit https://a.test/x and http://b.test/y', [step('extract-urls'), step('defang')]), 'hxxps://a[.]test/x\nhxxp://b[.]test/y', 'Extract URLs -> Defang');
  t.eq(await bakeText('hxxps://a[.]test/x', [step('refang')]), 'https://a.test/x', 'Refang restores URL');
  t.eq(await bakeText('Hosts: 10.0.0.1, 999.1.2.3, 192.168.1.5', [step('extract-ips')]), '10.0.0.1\n192.168.1.5', 'Extract IPs filters out invalid >255 octets');
  t.eq(await bakeText('Contact a@b.com or c@d.org', [step('extract-emails')]), 'a@b.com\nc@d.org', 'Extract Emails');
  t.eq(await bakeText('\x00\x01hello\x00world\x02\x03', [step('extract-strings', { minLen: 5 })]), 'hello\nworld', 'Extract Strings');
  t.ok((await bakeText('aaaaaaaaaa', [step('entropy')])).includes('0.0000'), 'Zero entropy on uniform bytes');
  t.ok((await bakeText('192.168.1.10/24', [step('parse-cidr')])).includes('"usableHosts": 254'), 'CIDR /24 has 254 usable hosts');
  t.eq(await bakeText('1700000000', [step('from-unix'), step('to-unix')]), '1700000000', 'UNIX timestamp round-trip');
  t.eq(await bakeText('a,b\n1,2\n3,4', [step('csv-to-json'), step('json-to-csv')]), 'a,b\n1,2\n3,4', 'CSV <-> JSON round-trip');
  t.eq(await bakeText('b\na\nb\nc', [step('unique-lines'), step('sort-lines')]), 'a\nb\nc', 'Unique + Sort lines');

  // ---- 7. Breakpoints, Disabled steps, Magic Auto-Detect, Starter Recipes & URL Serialization ----
  {
    const res = await cc.bakeRecipe(cc.toBytes('hello'), [
      step('change-case', { mode: 'upper' }, { breakpoint: true }),
      step('reverse'),
    ]);
    t.eq(res.stoppedAtBreakpoint, true, 'breakpoint pauses pipeline');
    t.eq(cc.toText(res.output), 'HELLO', 'breakpoint stopped before Reverse');

    const resDis = await cc.bakeRecipe(cc.toBytes('hello'), [
      step('change-case', { mode: 'upper' }, { disabled: true }),
      step('reverse'),
    ]);
    t.eq(cc.toText(resDis.output), 'olleh', 'disabled step skipped cleanly');
  }

  for (const starter of cc.CHEF_STARTER_RECIPES) {
    const res = await cc.bakeRecipe(cc.toBytes(starter.sampleInput), starter.steps.map((s) => step(s.opId, s.args || {})));
    t.ok(res.output.length > 0, `starter recipe "${starter.name}" produces non-empty output`);
  }

  // Magic auto-detect on Base64+Gzip+JSON starter
  {
    const b64Gzip = cc.CHEF_STARTER_RECIPES[0].sampleInput;
    const magic = cc.detectMagic(cc.toBytes(b64Gzip));
    t.ok(!!magic && magic.steps.length === 3 && magic.steps[0].opId === 'from-base64' && magic.steps[1].opId === 'gunzip', 'Magic detects 3-layer Base64 -> Gunzip -> JSON chain');

    const jwtMagic = cc.detectMagic(cc.toBytes(cc.CHEF_STARTER_RECIPES[1].sampleInput));
    t.ok(!!jwtMagic && jwtMagic.steps[0].opId === 'jwt-decode', 'Magic detects JWT token');
  }

  // Shareable recipe serialization round-trip
  {
    const orig = [step('from-base64'), step('xor', { key: 'ff', fmt: 'hex' }, { breakpoint: true })];
    const tok = cc.serializeRecipe(orig);
    const back = cc.deserializeRecipe(tok);
    t.eq(back.length, 2, 'serialized recipe restores 2 steps');
    t.eq(back[1].args.key, 'ff', 'serialized recipe preserves step args');
    t.eq(back[1].breakpoint, true, 'serialized recipe preserves breakpoint');
  }

  // Error reporting names exact step
  {
    let msg = '';
    try { await cc.bakeRecipe(cc.toBytes('not-json'), [step('to-base64'), step('json-beautify')]); } catch (e) { msg = e.message; }
    t.ok(msg.includes('Step 2 (JSON Beautify)'), `step failure reports exact step index and name (${msg})`);
  }
};

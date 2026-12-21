// Exhaustive unit tests for Favicon & App-Icon Maker (potentials #41):
// Verifies binary Windows ICO encoding & parsing (16/32/48/64/256 with byte 0 for 256px, PNG IHDR validation,
// offset integrity, malformed-input rejection), W3C maskable safe-zone & contain/cover placement math,
// site.webmanifest JSON generation, HTML <head> escaping, vector text/emoji SVG generation, and ZIP packaging.
import { unzipSync } from 'fflate';

/** Build a minimal valid PNG header + IHDR + empty IDAT + IEND with given width & height. */
function makeSyntheticPng(width, height) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width, false);
  dv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const c1 = chunk('IHDR', ihdr);
  const c2 = chunk('IDAT', new Uint8Array([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]));
  const c3 = chunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let p = 0;
  for (const part of [sig, c1, c2, c3]) { out.set(part, p); p += part.length; }
  return out;
}

export default async (t, { load }) => {
  const fav = await load('/src/lib/favicon.ts');

  // ---- 1. PNG IHDR reader ----
  const p16 = makeSyntheticPng(16, 16);
  const p32 = makeSyntheticPng(32, 32);
  const p48 = makeSyntheticPng(48, 48);
  const p64 = makeSyntheticPng(64, 64);
  const p256 = makeSyntheticPng(256, 256);

  t.eq(fav.readPngSize(p16), { width: 16, height: 16 }, 'reads 16x16 PNG IHDR');
  t.eq(fav.readPngSize(p256), { width: 256, height: 256 }, 'reads 256x256 PNG IHDR');
  t.eq(fav.readPngSize(new Uint8Array([1, 2, 3, 4])), null, 'rejects short non-PNG');
  t.eq(fav.readPngSize(new Uint8Array(32)), null, 'rejects zeroed non-PNG');

  // ---- 2. Binary ICO encoder & parser ----
  // Pass unsorted sizes to verify ascending deterministic sort + 256 encoded as byte 0
  const ico = fav.encodeIco([
    { size: 48, png: p48 },
    { size: 16, png: p16 },
    { size: 256, png: p256 },
    { size: 32, png: p32 },
  ]);
  // Verify raw ICONDIR & byte 0 for 256px
  const dv = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);
  t.eq(dv.getUint16(0, true), 0, 'ICONDIR reserved == 0');
  t.eq(dv.getUint16(2, true), 1, 'ICONDIR type == 1 (ICO)');
  t.eq(dv.getUint16(4, true), 4, 'ICONDIR count == 4');
  // 4th entry (sorted: 16, 32, 48, 256) at offset 6 + 3*16 = 54 must have bWidth=0, bHeight=0
  t.eq(ico[54], 0, '256px ICO entry encodes bWidth as 0 per spec');
  t.eq(ico[55], 0, '256px ICO entry encodes bHeight as 0 per spec');

  const parsed = fav.parseIco(ico);
  t.eq(parsed.type, 1, 'parseIco type == 1');
  t.eq(parsed.count, 4, 'parseIco count == 4');
  t.eq(parsed.entries.map((e) => e.width), [16, 32, 48, 256], 'entries sorted ascending with 0 decoded to 256');
  t.ok(parsed.entries.every((e) => e.isPng && e.planes === 1 && e.bitCount === 32), 'all entries carry valid 32-bit PNG payloads');
  t.ok(parsed.entries.every((e) => e.pngWidth === e.width && e.pngHeight === e.height), 'every embedded PNG IHDR matches directory size');
  // Verify contiguous non-overlapping offsets starting at 6 + 4*16 = 70
  t.eq(parsed.entries[0].imageOffset, 70, 'first payload starts immediately after ICONDIRENTRY table');
  for (let i = 1; i < parsed.entries.length; i++) {
    t.eq(parsed.entries[i].imageOffset, parsed.entries[i - 1].imageOffset + parsed.entries[i - 1].bytesInRes, `entry ${i} offset contiguous`);
  }
  const last = parsed.entries[parsed.entries.length - 1];
  t.eq(last.imageOffset + last.bytesInRes, ico.length, 'ICO file ends cleanly at end of last payload');

  // Edge / error cases for encodeIco & parseIco
  const mustThrow = (fn, re, msg) => {
    let err = '';
    try { fn(); } catch (e) { err = e.message; }
    t.ok(re.test(err), `${msg} (got "${err}")`);
  };
  mustThrow(() => fav.encodeIco([]), /At least one/i, 'empty ICO rejected');
  mustThrow(() => fav.encodeIco([{ size: 0, png: p16 }]), /Invalid ICO frame size/i, 'size 0 rejected');
  mustThrow(() => fav.encodeIco([{ size: 257, png: p256 }]), /Invalid ICO frame size/i, 'size 257 rejected');
  mustThrow(() => fav.encodeIco([{ size: 16, png: new Uint8Array([1, 2, 3]) }]), /not a valid PNG/i, 'non-PNG rejected');
  mustThrow(() => fav.encodeIco([{ size: 32, png: p16 }]), /PNG IHDR is 16×16/i, 'mismatched IHDR rejected');
  mustThrow(() => fav.parseIco(new Uint8Array(4)), /too short/i, 'truncated ICO header rejected');
  mustThrow(() => fav.parseIco(new Uint8Array([0, 0, 2, 0, 1, 0])), /Invalid ICO header/i, 'CUR type rejected');
  mustThrow(() => fav.parseIco(ico.subarray(0, ico.length - 10)), /exceeds file bounds/i, 'truncated ICO payload rejected');

  // ---- 3. Placement & W3C maskable safe-zone geometry ----
  const containWide = fav.computePlacement(400, 200, 100, 10, 'contain', false);
  t.eq(containWide.dx, 10, 'contain wide dx == inset');
  t.eq(containWide.dw, 80, 'contain wide dw fills inner width');
  t.eq(containWide.dh, 40, 'contain wide preserves 2:1 aspect ratio');
  t.eq(containWide.dy, 30, 'contain wide centers vertically');

  const coverTall = fav.computePlacement(200, 400, 100, 0, 'cover', false);
  t.eq(coverTall.sx, 0, 'cover tall sx == 0');
  t.eq(coverTall.sy, 100, 'cover tall crops centered vertically');
  t.eq(coverTall.sw, 200, 'cover tall square crop width');
  t.eq(coverTall.sh, 200, 'cover tall square crop height');
  t.eq(coverTall.dw, 100, 'cover fills target square');

  const maskSafe = fav.computePlacement(512, 512, 512, 0, 'contain', true);
  t.ok(maskSafe.dx >= Math.round(512 * 0.15) && maskSafe.dw <= 512 - 2 * Math.round(512 * 0.15), 'maskable enforces >= 15% safe-zone inset even when paddingPct=0');

  const clampedPad = fav.computePlacement(100, 100, 100, 95, 'contain', false);
  t.eq(clampedPad.dx, 40, 'excessive padding clamped to 40%');
  t.eq(clampedPad.dw, 20, 'inner square remains 20px when padding clamped');

  // ---- 4. Manifest & HTML snippet builders ----
  t.eq(fav.normalizeBasePath(''), '/', 'empty basePath normalizes to /');
  t.eq(fav.normalizeBasePath('/app'), '/app/', 'adds trailing slash');
  t.eq(fav.normalizeBasePath('//static///icons'), '/static/icons/', 'collapses duplicate slashes');
  t.eq(fav.normalizeHexColor('#abc'), '#aabbcc', 'expands 3-digit hex');
  t.eq(fav.normalizeHexColor('bad', '#112233'), '#112233', 'invalid hex uses fallback');

  const mfJson = JSON.parse(fav.buildWebManifest({
    appName: 'Super Awesome Productivity Suite',
    shortName: 'SuperAwesomeTooLongName',
    themeColor: '#4F46E5',
    backgroundColor: '#fff',
    basePath: '/icons',
  }));
  t.eq(mfJson.name, 'Super Awesome Productivity Suite', 'manifest name preserved');
  t.eq(mfJson.short_name.length, 16, 'manifest short_name clamped cleanly to 16 chars');
  t.eq(mfJson.theme_color, '#4f46e5', 'manifest theme_color normalized');
  t.eq(mfJson.background_color, '#ffffff', 'manifest background_color expanded');
  t.eq(mfJson.icons.length, 3, 'manifest lists 192 any, 512 any, 512 maskable');
  t.eq(mfJson.icons[0].src, '/icons/android-chrome-192x192.png', 'manifest respects basePath');
  t.eq(mfJson.icons[2].purpose, 'maskable', 'manifest includes maskable purpose');

  const htmlNoSvg = fav.buildHtmlHeadSnippet({ basePath: '/', themeColor: '#123456', includeSvg: false });
  t.ok(htmlNoSvg.includes('favicon.ico') && !htmlNoSvg.includes('favicon.svg'), 'omits favicon.svg when not vector');
  const htmlWithSvg = fav.buildHtmlHeadSnippet({
    basePath: '/p/',
    themeColor: '#123456',
    includeSvg: true,
    appTitle: 'A&B "App" <1>',
  });
  t.ok(htmlWithSvg.includes('href="/p/favicon.svg" type="image/svg+xml"'), 'includes favicon.svg link');
  t.ok(htmlWithSvg.includes('content="A&amp;B &quot;App&quot; &lt;1&gt;"'), 'escapes HTML attributes safely');

  // ---- 5. Vector Text / Emoji SVG generator ----
  const svgGrad = fav.buildTextIconSvg({
    text: 'A&B',
    bgColor: '#4f46e5',
    bgColor2: '#06b6d4',
    useGradient: true,
    textColor: '#ffffff',
    fontStyle: 'rounded',
    radiusPct: 25,
  });
  t.ok(svgGrad.startsWith('<svg ') && svgGrad.includes('<linearGradient') && svgGrad.includes('A&amp;B'), 'text SVG builds gradient and escapes XML');
  const svgEmoji = fav.buildTextIconSvg({
    text: '🚀',
    bgColor: '#0f172a',
    useGradient: false,
    textColor: '#ffffff',
    fontStyle: 'sans',
    radiusPct: 50,
  });
  t.ok(!svgEmoji.includes('<linearGradient') && svgEmoji.includes('rx="256"') && svgEmoji.includes('🚀'), 'emoji SVG builds circular solid badge');

  // ---- 6. ZIP packager ----
  const z = fav.packFaviconZip([
    { name: 'favicon.ico', bytes: ico },
    { name: 'favicon-64x64.png', bytes: p64 },
  ]);
  const entries = unzipSync(z);
  t.eq(entries['favicon.ico'].length, ico.length, 'ZIP preserves favicon.ico exact bytes');
  t.eq(entries['favicon-64x64.png'].length, p64.length, 'ZIP preserves PNG exact bytes');
};

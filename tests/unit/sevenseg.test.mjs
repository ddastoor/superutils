// sevenseg.wasm (wasm/sevenseg): the port of ssocr's seven-segment recognition. Rendered seven-segment digits (dark on
// light, as an LCD) → the classifier reads them back; the '1' / decimal / minus by relative size; thresholds and invert.
const SEG = { '0': 119, '1': 36, '2': 93, '3': 109, '4': 46, '5': 107, '6': 123, '7': 37, '8': 127, '9': 111 };
// segment bits: HORIZ_UP 1, VERT_LEFT_UP 2, VERT_RIGHT_UP 4, HORIZ_MID 8, VERT_LEFT_DOWN 16, VERT_RIGHT_DOWN 32, HORIZ_DOWN 64

// render a string of 7-seg chars (digits, '.', '-') dark (0) on light (255); returns { grey, w, h }
function render(str, { cw = 46, ch = 92, gap = 18, pad = 12, t = 10, light = true } = {}) {
  const dotW = Math.round(t * 1.3);
  const widths = [...str].map((c) => (c === '.' ? dotW : c === '-' ? cw : cw));
  const w = pad * 2 + widths.reduce((a, b) => a + b, 0) + gap * (str.length - 1);
  const h = pad * 2 + ch;
  const grey = new Uint8Array(w * h).fill(light ? 255 : 0);
  const on = light ? 0 : 255;
  const rect = (x0, y0, x1, y1) => { for (let y = Math.round(y0); y < Math.round(y1); y++) for (let x = Math.round(x0); x < Math.round(x1); x++) if (x >= 0 && y >= 0 && x < w && y < h) grey[y * w + x] = on; };
  let x = pad;
  for (const c of str) {
    const y0 = pad;
    if (c === '.') { rect(x, y0 + ch - t, x + dotW, y0 + ch); x += dotW + gap; continue; }
    if (c === '-') { rect(x + t, y0 + ch / 2 - t / 2, x + cw - t, y0 + ch / 2 + t / 2); x += cw + gap; continue; }
    const s = SEG[c]; const mid = y0 + ch / 2;
    if (s & 1) rect(x + t, y0, x + cw - t, y0 + t);                 // HORIZ_UP
    if (s & 8) rect(x + t, mid - t / 2, x + cw - t, mid + t / 2);   // HORIZ_MID
    if (s & 64) rect(x + t, y0 + ch - t, x + cw - t, y0 + ch);      // HORIZ_DOWN
    if (s & 2) rect(x, y0 + t, x + t, mid);                         // VERT_LEFT_UP
    if (s & 4) rect(x + cw - t, y0 + t, x + cw, mid);               // VERT_RIGHT_UP
    if (s & 16) rect(x, mid, x + t, y0 + ch - t);                   // VERT_LEFT_DOWN
    if (s & 32) rect(x + cw - t, mid, x + cw, y0 + ch - t);         // VERT_RIGHT_DOWN
    x += cw + gap;
  }
  return { grey, w, h };
}

export default async (t, ctx) => {
  const { bindSevenseg } = await ctx.load('/src/wasm/sevenseg.ts');
  const S = bindSevenseg(await ctx.wasm('sevenseg'));
  const read = (str, o) => { const r = render(str, o); return S.read(r.grey, r.w, r.h, { foreground: -1 }); };

  // every digit, read back
  t.eq(read('0123456789').text, '0123456789', 'all ten digits read back');
  t.eq(read('8').text, '8', 'a lone 8 (all segments)');
  t.eq(read('1').text, '1', 'a lone 1 (narrow → by aspect ratio)');
  t.eq(read('007').text, '007', 'leading zeros kept');
  t.eq(read('123456').text, '123456', 'a six-digit meter reading');
  t.eq(read('05432').text, '05432', 'a five-digit reading');

  // confidence and digit count
  const r = read('2468');
  t.eq(r.text, '2468', 'even digits');
  t.eq(r.digits.length, 4, 'four digit boxes');
  t.eq(r.confidence, 1, 'all four recognised → confidence 1');
  t.ok(r.digits[0].segments === SEG['2'], `digit 2 has the right segment bits (${r.digits[0].segments})`);
  t.ok(r.digits.every((d, i) => i === 0 || d.x1 > r.digits[i - 1].x2), 'the boxes are left to right, apart');

  // decimal point and minus by relative size
  t.eq(read('3.14').text, '3.14', 'a decimal point by its small size');
  t.eq(read('-5').text, '-5', 'a leading minus by its wide-short shape');
  t.eq(read('12.34').text, '12.34', 'a reading with a decimal');

  // LED style (bright digits on dark) with foreground auto-detect
  { const im = render('404', { light: false }); t.eq(S.read(im.grey, im.w, im.h, { foreground: -1 }).text, '404', 'bright-on-dark (LED) read by minority detection'); }
  { const im = render('777', { light: false }); t.eq(S.read(im.grey, im.w, im.h, { foreground: 0 }).text, '777', 'bright-on-dark with foreground forced to brighter'); }

  // a given threshold, and Otsu reported
  { const im = render('909'); const rr = S.read(im.grey, im.w, im.h, { foreground: 1, threshold: 128 }); t.eq(rr.text, '909', 'a fixed threshold 128, LCD'); t.ok(rr.threshold === 128, 'the threshold used is reported'); }
  t.ok(read('88').threshold > 0 && read('88').threshold < 255, 'Otsu picks a threshold between the two tones');

  // nothing / too small
  t.eq(S.read(new Uint8Array(4), 2, 2, {}).text, '', 'a 2×2 buffer → nothing');
  { const blank = new Uint8Array(100 * 40).fill(255); t.eq(S.read(blank, 100, 40, { foreground: 1 }).text, '', 'a blank image → no digits'); }
};

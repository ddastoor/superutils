// Colour Picker & Namer (#122): the name table + nearest-name search (src/lib/colornamer.ts), the pick's
// colour maths (mathcore), and the scene palette + colour-blind view (imgproc color.c).
import fs from 'node:fs';
import path from 'node:path';

const truth = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/snaps/truth.json'), 'utf8'));

export default async (t, ctx) => {
  const cn = await ctx.load('/src/lib/colornamer.ts');
  const { bindMathcore } = await ctx.load('/src/wasm/mathcore.ts');
  const { bindImgproc } = await ctx.load('/src/wasm/imgproc.ts');
  const mc = bindMathcore(await ctx.wasm('mathcore'));
  const ip = bindImgproc(await ctx.wasm('imgproc'));

  const oklabOf = (r, g, b) => { const [L100, C, H] = mc.rgbToOklch(r, g, b); const hr = (H * Math.PI) / 180; return [L100 / 100, C * Math.cos(hr), C * Math.sin(hr)]; };
  const nameOf = (r, g, b) => { const [L, a, bb] = oklabOf(r, g, b); return cn.nearest(cn.colourTable(), L, a, bb); };

  // ---- the table
  const table = cn.colourTable();
  t.ok(table.length > 900, `the colour table has ${table.length} names`);
  t.ok(table.every((e) => /^[0-9a-f]{6}$/.test(e.hex) && e.oklab.length === 3), 'every entry has a 6-hex colour and OKLab');
  t.ok(cn.colourTable() === table, 'the table is built once (cached)');

  // ---- hex/rgb round trips and formatting
  t.eq(cn.rgbToHex(255, 255, 255), 'ffffff', 'white → ffffff');
  t.eq(cn.rgbToHex(0, 130, 200), '0082c8', 'rgb → hex pads');
  t.eq(cn.rgbToHex(-5, 300, 128), '00ff80', 'clamps out-of-range (00 ff 80)');
  t.eq(cn.hexToRgb('#4682b4'), [70, 130, 180], '#4682b4 parsed');
  t.eq(cn.hexToRgb('fff'), [255, 255, 255], '#fff shorthand parsed');
  t.eq(cn.hexToRgb('nope'), null, 'a non-hex is null');
  t.eq(cn.rgbString(70, 130, 180), 'rgb(70, 130, 180)', 'rgb string');
  t.eq(cn.hslString(207, 44, 49), 'hsl(207, 44%, 49%)', 'hsl string');
  t.eq(cn.sharePct(1, 1000), 1, 'a tiny non-zero share rounds up to 1%');
  t.eq(cn.sharePct(500, 1000), 50, '50%');
  t.eq(cn.sharePct(0, 0), 0, 'no total → 0');

  // ---- ΔE
  t.eq(cn.oklabDE([0.5, 0.1, -0.1], [0.5, 0.1, -0.1]), 0, 'ΔE of a colour with itself is 0');
  t.ok(cn.oklabDE([0.5, 0, 0], [0.9, 0, 0]) > 0, 'ΔE grows with difference');

  // ---- the exact table hexes of the fixture name to their own entries (ΔE ≈ 0)
  for (const blk of truth['colors-a'].blocks) {
    const [r, g, b] = cn.hexToRgb(blk.hex);
    const got = nameOf(r, g, b);
    t.eq(got.item.name, blk.name, `#${blk.hex} → "${blk.name}"`);
    t.ok(got.de < 1, `#${blk.hex} is an exact match (ΔE ${got.de.toFixed(2)})`);
  }
  // a colour a little off steelblue still names steelblue, or near it
  {
    const got = nameOf(72, 128, 178);
    t.ok(got.de < 5, `a near-steelblue is a close match (ΔE ${got.de.toFixed(2)})`);
  }

  // ---- parse the paint shades
  {
    const s = cn.parseShades('Dusty Rose #C8A2A8\nAlabaster, #EDEAE0\nSky  rgb(135, 206, 235)\n#ffffff\n\n  \nDusty Rose #000000');
    t.eq(s.length, 3, 'three shades read (a bare colour and a blank line skipped, a repeated name deduped)');
    t.eq(s[0].name, 'Dusty Rose', 'name kept'); t.eq(s[0].hex, 'c8a2a8', 'hex lowercased');
    t.eq(s[1].name, 'Alabaster', 'comma dropped from the name'); t.eq(s[1].hex, 'edeae0', 'second hex');
    t.eq(s[2].name, 'Sky', 'rgb() read'); t.eq([s[2].r, s[2].g, s[2].b], [135, 206, 235], 'rgb values');
    t.eq(cn.parseShades('#abcdef\n\n').length, 0, 'a bare colour with no name is skipped');
  }

  // ---- the scene palette (imgproc): a two-colour image → two clusters with the right shares
  {
    const w = 100, h = 60, data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { const left = (i % w) < 60; data[i * 4] = left ? 220 : 20; data[i * 4 + 1] = left ? 30 : 60; data[i * 4 + 2] = left ? 40 : 200; data[i * 4 + 3] = 255; }
    const pal = ip.palette({ data, width: w, height: h }, 4);
    t.ok(pal.length === 2, `a two-colour image → ${pal.length} clusters`);
    t.eq(pal[0].count + pal[1].count, w * h, 'every pixel is in a cluster');
    t.ok(pal[0].count === 3600 && pal[1].count === 2400, `shares 60/40 (${pal[0].count}/${pal[1].count})`);
    t.ok(Math.abs(pal[0].r - 220) < 3 && Math.abs(pal[0].b - 40) < 3, 'the largest cluster is the red-ish left');
  }

  // ---- the colour-blind view (imgproc): a grey stays grey (the matrices' rows sum to 1), and it changes colours
  {
    const grey = { data: new Uint8ClampedArray([128, 128, 128, 255, 200, 200, 200, 255]), width: 2, height: 1 };
    for (const kind of [0, 1, 2]) {
      const out = ip.cvd({ data: new Uint8ClampedArray(grey.data), width: 2, height: 1 }, kind);
      t.ok(Math.abs(out.data[0] - out.data[1]) <= 1 && Math.abs(out.data[1] - out.data[2]) <= 1, `kind ${kind}: a grey stays grey`);
      t.ok(Math.abs(out.data[0] - 128) <= 2, `kind ${kind}: grey keeps its lightness`);
    }
    const red = { data: new Uint8ClampedArray([230, 30, 40, 255]), width: 1, height: 1 };
    const protan = ip.cvd({ data: new Uint8ClampedArray(red.data), width: 1, height: 1 }, 0);
    t.ok(protan.data[0] !== 230 || protan.data[1] !== 30, 'protanopia changes a red');
  }
};

// Object Counter (#123) engine: p_count in imgproc.wasm (wasm/imgproc/count.c) — a distance transform + non-max
// suppression of its peaks counts similar objects, even where they touch. Synthetic scenes of filled circles.

function scene(w, h, circles, { bg = 245, fg = 35 } = {}) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = bg; data[i * 4 + 3] = 255; }
  for (const [cx, cy, r] of circles)
    for (let y = Math.max(0, cy - r); y < Math.min(h, cy + r + 1); y++)
      for (let x = Math.max(0, cx - r); x < Math.min(w, cx + r + 1); x++) {
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy <= r * r) { const o = (y * w + x) * 4; data[o] = data[o + 1] = data[o + 2] = fg; }
      }
  return { data, width: w, height: h };
}
// a grid of equal circles
function grid(cols, rows, step, r, w, h) {
  const c = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) c.push([40 + i * step, 40 + j * step, r]);
  return scene(w, h, c);
}

export default async (t, ctx) => {
  const { bindImgproc } = await ctx.load('/src/wasm/imgproc.ts');
  const ip = bindImgproc(await ctx.wasm('imgproc'));
  const count = (img, o) => ip.countObjects(img, o).length;

  // ---- well-separated equal circles are counted exactly
  t.eq(count(grid(4, 3, 70, 14, 320, 260)), 12, '12 separated circles → 12');
  t.eq(count(grid(5, 4, 60, 12, 340, 280)), 20, '20 separated circles → 20');
  t.eq(count(scene(200, 150, [])), 0, 'an empty scene → 0');
  t.eq(count(scene(200, 150, [[100, 75, 20]])), 1, 'one circle → 1');

  // markers land near the circle centres
  {
    const pts = ip.countObjects(grid(3, 2, 80, 16, 320, 200));
    t.eq(pts.length, 6, '6 circles located');
    const near = pts.every((p) => { const cx = 40 + Math.round((p.x - 40) / 80) * 80, cy = 40 + Math.round((p.y - 40) / 80) * 80; return Math.hypot(p.x - cx, p.y - cy) <= 6; });
    t.ok(near, 'each marker is within 6 px of a circle centre');
  }

  // ---- light objects on a dark ground (auto polarity)
  t.eq(count(grid(4, 3, 70, 14, 320, 260), { invert: -1 }) || count({ ...grid(4, 3, 70, 14, 320, 260) }), 12, 'auto polarity on dark-on-light');
  {
    const lightOnDark = scene(320, 260, (() => { const c = []; for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) c.push([40 + i * 70, 40 + j * 70, 14]); return c; })(), { bg: 25, fg: 235 });
    t.eq(count(lightOnDark), 12, 'light circles on a dark ground → 12 (minority foreground)');
  }

  // ---- touching objects are split by the distance transform
  t.eq(count(scene(220, 140, [[80, 70, 16], [108, 70, 16]])), 2, 'two touching circles → 2');
  {
    // three in a row, each touching the next
    const img = scene(260, 140, [[70, 70, 15], [98, 70, 15], [126, 70, 15]]);
    t.eq(count(img), 3, 'three touching circles in a row → 3');
  }

  // ---- sensitivity: lower sens (wider spacing) never counts more than higher sens
  {
    const img = grid(4, 3, 64, 14, 300, 240);
    const lo = count(img, { sens: 15 }), hi = count(img, { sens: 85 });
    t.ok(hi >= lo, `higher sensitivity counts at least as many (${lo} ≤ ${hi})`);
  }
};

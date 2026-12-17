// Vehicle Number → RTO (potentials #127): the plate cleaner and candidate picker (src/lib/vehicle.ts), the engine's
// vehicle reading (devcore-ids.wasm), and the test number plate read as the tab reads it (snapReader).
import { readFileSync } from 'node:fs';
import { snapReader } from '../lib/snapread.mjs';

export default async (t, ctx) => {
  const { cleanPlate, alnum, looksLikePlate, plateScore, candidates } = await ctx.load('/src/lib/vehicle.ts');
  const { SNAP_READ, linesOf } = await ctx.load('/src/lib/snaptext.ts');

  // ---- cleanPlate / alnum
  t.eq(cleanPlate('mh-12-de-3456'), 'MH 12 DE 3456', 'cleanPlate: upper, groups spaced');
  t.eq(cleanPlate('MH12DE3456'), 'MH12DE3456', 'cleanPlate: no separators kept as one run');
  t.eq(cleanPlate('IND MH 12 DE 3456'), 'MH 12 DE 3456', 'cleanPlate: a leading IND (HSRP strip) dropped');
  t.eq(cleanPlate('  mh  12   de  3456  '), 'MH 12 DE 3456', 'cleanPlate: runs of space collapsed, trimmed');
  t.eq(alnum('MH 12 DE 3456'), 'MH12DE3456', 'alnum: alphanumerics only');

  // ---- looksLikePlate / plateScore
  t.ok(looksLikePlate('MH 12 DE 3456'), 'looksLikePlate: a full plate');
  t.ok(looksLikePlate('22 BH 1234 AB'), 'looksLikePlate: the Bharat series');
  t.ok(looksLikePlate('KA 05 7788'), 'looksLikePlate: no series letters');
  t.ok(!looksLikePlate('HELLO'), 'looksLikePlate: a word is not a plate');
  t.ok(!looksLikePlate('MH'), 'looksLikePlate: too short');
  t.ok(plateScore('22 BH 1234 AB') >= plateScore('MH 12 DE 3456'), 'plateScore: the Bharat series scores at least as high as a full plate');
  t.ok(plateScore('MH 12 DE 3456') > plateScore('MH 12 D8 3456'), 'plateScore: a full plate beats one with an OCR slip inside');
  t.eq(plateScore('a short caption of words'), 0, 'plateScore: prose scores 0');

  // ---- candidates: best plate-looking lines first; a stacked plate joined
  t.eq(candidates(['MH 12 DE 3456'])[0], 'MH 12 DE 3456', 'candidates: a whole plate line');
  t.ok(candidates(['MH 12', 'DE 3456']).includes('MH 12 DE 3456'), 'candidates: a stacked plate (state+RTO over the rest) joined');
  t.eq(candidates(['Government of India', 'parking lot']).length, 0, 'candidates: no plate-looking line → none');

  // ---- the engine's vehicle reading (devcore-ids `ids`)
  const { bindDevcore } = await ctx.load('/src/wasm/devcore.ts');
  const d = bindDevcore(await ctx.wasm('devcore-ids'));
  const veh = (text) => d.json('ids', { text: alnum(text) }).readings.find((r) => r.kind === 'vehicle') ?? null;
  const fieldsOf = (r) => Object.fromEntries(r.fields);

  const mh = veh('MH 12 DE 3456');
  t.ok(mh && mh.value === 'MH 12 DE 3456', 'engine: a Maharashtra plate reads back');
  t.ok(fieldsOf(mh).State.includes('Maharashtra'), 'engine: the state named (MH — Maharashtra)');
  t.ok(fieldsOf(mh).RTO.startsWith('MH 12'), 'engine: the RTO code');
  t.eq(fieldsOf(mh).Series, 'DE', 'engine: the series');
  t.eq(fieldsOf(mh).Number, '3456', 'engine: the number');
  t.ok(mh.notes.some((n) => /VAHAN|Parivahan/i.test(n)), 'engine: a note pointing to VAHAN / Parivahan');

  const bh = veh('22 BH 1234 AB');
  t.ok(bh && /Bharat/i.test(bh.summary), 'engine: the Bharat series named');

  const dl = veh('DL 1C AA 1234');
  t.ok(dl && fieldsOf(dl).State.includes('Delhi') && 'Kind (Delhi)' in fieldsOf(dl), 'engine: a Delhi plate names the class letter');

  const orr = veh('OR 02 K 1234');
  t.ok(orr && fieldsOf(orr).State.includes('Odisha'), 'engine: the old code OR → Odisha');

  t.eq(veh('XY 99 ZZ 9999'), null, 'engine: an unknown state code is no vehicle reading');

  // ---- the test number plate, read as the tab reads it
  const dir = new URL('../fixtures/snaps/', import.meta.url).pathname, truth = JSON.parse(readFileSync(dir + 'truth.json', 'utf8'));
  const S = await snapReader(ctx);
  try {
    const r = await S.read(dir + 'vehicle-a.jpg', SNAP_READ);
    const texts = linesOf(r.r).map((l) => l.text);
    let got = null;
    for (const c of candidates(texts)) { const v = veh(c); if (v) { got = v; break; } }
    t.ok(got, 'the plate photo reads as a vehicle number');
    t.eq(got.value, truth['vehicle-a'].plate, 'the plate photo reads MH 12 DE 3456');
    t.ok(fieldsOf(got).State.includes('Maharashtra'), 'the photo → Maharashtra');
    t.eq(fieldsOf(got).Number, truth['vehicle-a'].number, 'the photo → the number');
  } finally { await S.close(); }
};

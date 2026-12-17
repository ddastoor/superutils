// Medicine Expiry Check (#125): the label reader and the expiry verdict. Hand-written readings with known answers;
// the extraction and the month-only / full-date logic of src/lib/medicine.ts. (The photos read through the tabs' own
// path are in the e2e suite.)
export default async (t, { load }) => {
  const { medDates, readMed, expiryStatus, expiryLabel, spoken } = await load('/src/lib/medicine.ts');

  // --- medDates: month-year (good through the END of that month) and full dates
  const dOf = (s) => medDates(s).map((h) => `${h.iso}${h.monthOnly ? '*' : ''}`);
  t.eq(dOf('EXP 12/27'), ['2027-12-31*'], 'MM/YY → end of month');
  t.eq(dOf('Exp. 04/2027'), ['2027-04-30*'], 'MM/YYYY');
  t.eq(dOf('Use before DEC 2028'), ['2028-12-31*'], 'MON YYYY');
  t.eq(dOf('Best before Dec-27'), ['2027-12-31*'], 'MON-YY');
  t.eq(dOf('EXP 2027-03'), ['2027-03-31*'], 'YYYY-MM');
  t.eq(dOf('Not to be used after 15/12/2026'), ['2026-12-15'], 'a full date keeps its day (not month-only)');
  t.eq(dOf('MFG 05/2025 EXP 04/2027'), ['2025-05-31*', '2027-04-30*'], 'two month-year dates, in order');
  t.eq(medDates('batch AB1234 only').length, 0, 'no false date from a batch code');

  // --- readMed: a strip with labelled MFG and EXP; the name is the line printed largest
  const strip = readMed([
    { text: 'DOLO 650', h: 40 },
    { text: 'Paracetamol Tablets IP 650 mg', h: 20 },
    { text: 'B.No. ABC1234', h: 14 },
    { text: 'Mfg. 05/2025', h: 14 },
    { text: 'Exp. 04/2027', h: 14 },
    { text: 'M.R.P. ₹30.00', h: 14 },
  ]);
  t.eq(strip.name, 'DOLO 650', 'the largest line is the name');
  t.eq(strip.batch, 'ABC1234', 'batch after B.No.');
  t.eq(strip.mfg?.iso, '2025-05-31', 'Mfg date');
  t.eq(strip.expiry?.iso, '2027-04-30', 'Exp date');
  t.ok(strip.expiry?.monthOnly, 'Exp is month-only → end of month');
  t.eq(strip.mrp, '₹30.00', 'MRP read');

  // a name made of two equally-prominent lines, a form word on the second
  const two = readMed([{ text: 'CROCIN', h: 36 }, { text: 'Advance Tablets', h: 34 }, { text: 'Exp 11/2027', h: 12 }]);
  t.eq(two.name, 'CROCIN Advance Tablets', 'the form line joins the name');

  // no labels: two month-year dates → the later is the expiry, the earlier the make date
  const bare = readMed([{ text: 'AMOXYCILLIN 500', h: 30 }, { text: '03/2025', h: 12 }, { text: '02/2028', h: 12 }]);
  t.eq(bare.mfg?.iso, '2025-03-31', 'earlier date = mfg');
  t.eq(bare.expiry?.iso, '2028-02-29', 'later date = expiry (leap year)');

  // a single date and no label → the expiry
  const one = readMed([{ text: 'VITAMIN C', h: 30 }, { text: '06/2027', h: 12 }]);
  t.eq(one.expiry?.iso, '2027-06-30', 'a lone date is the expiry');
  t.eq(one.mfg, null, 'no mfg then');

  // a full expiry date keeps its day; a label with "USE BY"
  const full = readMed([{ text: 'EYE DROPS', h: 24 }, { text: 'USE BY 15/03/2027', h: 12 }]);
  t.eq(full.expiry?.iso, '2027-03-15', 'USE BY full date');
  t.ok(!full.expiry?.monthOnly, 'a full date is not month-only');

  // --- expiryStatus
  t.eq(expiryStatus({ iso: '2027-04-30', monthOnly: true }, '2026-12-17').state, 'ok', '> 90 days → ok');
  t.eq(expiryStatus({ iso: '2027-02-28', monthOnly: true }, '2026-12-17').state, 'soon', '≤ 90 days → soon');
  t.eq(expiryStatus({ iso: '2027-02-28', monthOnly: true }, '2026-12-17').text, '2 months left — use it soon', 'soon text');
  const expd = expiryStatus({ iso: '2026-10-31', monthOnly: true }, '2026-12-17');
  t.eq(expd.state, 'expired', 'past the end of the month → expired');
  t.eq(expd.text, 'Expired — 1 month ago', 'how long expired, in months');
  t.eq(expiryStatus({ iso: '2026-12-17', monthOnly: false }, '2026-12-17').state, 'expired', 'the last day counts as expiring today');
  t.ok(/today/.test(expiryStatus({ iso: '2026-12-17', monthOnly: false }, '2026-12-17').text), 'expires-today wording');
  t.eq(expiryStatus({ iso: '2029-04-30', monthOnly: true }, '2026-12-17').text, '2 years 4 months left', 'years and months');

  // --- expiryLabel & spoken
  t.eq(expiryLabel({ iso: '2027-04-30', monthOnly: true }), 'April 2027', 'month-only label');
  t.eq(expiryLabel({ iso: '2027-03-15', monthOnly: false }), '15 March 2027', 'full-date label');
  const sp = spoken(strip, expiryStatus(strip.expiry, '2026-12-17'));
  t.ok(sp.includes('DOLO 650') && /April 2027/.test(sp) && /left/.test(sp), 'spoken has the name, expiry and time left');
  const spExp = spoken({ name: 'OLD MED', expiry: { iso: '2024-01-31', monthOnly: true } }, expiryStatus({ iso: '2024-01-31', monthOnly: true }, '2026-12-17'));
  t.ok(/expired/i.test(spExp) && /Do not use/i.test(spExp), 'spoken warns not to use an expired medicine');
};

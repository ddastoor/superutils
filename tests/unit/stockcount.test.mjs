// Stock Counter (#141) — the pure helpers: bump (count up, create, catalogue names), toCount (the scan debounce),
// parseCatalogue (header-aware code → name), the export rows, formatName, sheetWhen.
export default async (t, { load }) => {
  const SC = await load('/src/lib/stockcount.ts');

  // --- bump ---
  {
    const items = [];
    const a = SC.bump(items, '890', 'EAN13', 1, 1000);
    t.eq(a.count, 1, 'bump creates the item at 1');
    t.eq(a.code, '890', 'code kept');
    t.eq(a.format, 'EAN13', 'format kept');
    t.eq(a.last, 1000, 'last set on +');
    SC.bump(items, '890', 'EAN13', 1, 2000);
    t.eq(items.length, 1, 'same code is one item');
    t.eq(items[0].count, 2, 'bump adds up');
    t.eq(items[0].last, 2000, 'last moved to the newer scan');
    SC.bump(items, '890', 'EAN13', -1, 3000);
    t.eq(items[0].count, 1, 'a negative bump subtracts');
    t.eq(items[0].last, 2000, 'last is not moved by a decrement');
    SC.bump(items, '890', 'EAN13', -5, 4000);
    t.eq(items[0].count, 0, 'count never goes below 0');
    const names = new Map([['777', 'Rice 5kg']]);
    const b = SC.bump(items, '777', '', 1, 5000, names);
    t.eq(b.name, 'Rice 5kg', 'a new code takes its name from the catalogue');
    // a format fills in later if it was unknown
    const items2 = [];
    SC.bump(items2, '123', '', 1, 1);
    SC.bump(items2, '123', 'Code128', 1, 2);
    t.eq(items2[0].format, 'Code128', 'an unknown format is filled in when seen');
  }

  // --- toCount: one code counts once, then not until it has been absent > gap ---
  {
    const seen = new Map();
    t.eq(SC.toCount(['A', 'B'], seen, 0, 800), ['A', 'B'], 'two new codes both count');
    t.eq(SC.toCount(['A', 'B'], seen, 100, 800), [], 'held steady, neither recounts');
    t.eq(SC.toCount(['A'], seen, 500, 800), [], 'A still in view, no recount; B now absent');
    // B absent since t=100; at t=1000 it has been gone > 800, so a fresh B counts again
    t.eq(SC.toCount(['A', 'B'], seen, 1000, 800), ['B'], 'B lifted away and brought back recounts; A still steady');
    // A absent long enough recounts too
    t.eq(SC.toCount(['A'], seen, 2200, 800), ['A'], 'A gone > gap then back recounts');
  }

  // --- parseCatalogue ---
  {
    const m = SC.parseCatalogue([['Barcode', 'Name'], ['890', 'Parle-G'], ['777', 'Tata Salt']]);
    t.eq(m.get('890'), 'Parle-G', 'header barcode/name columns found');
    t.eq(m.get('777'), 'Tata Salt', 'second row');
    t.eq(m.size, 2, 'two names');
    // other header words
    const m2 = SC.parseCatalogue([['EAN', 'Product', 'Price'], ['1', 'Milk', '50']]);
    t.eq(m2.get('1'), 'Milk', 'ean/product headers');
    // no header → first column code, second name
    const m3 = SC.parseCatalogue([['111', 'Sugar'], ['222', 'Flour']]);
    t.eq(m3.get('111'), 'Sugar', 'no header: first col code, second name');
    t.eq(m3.size, 2, 'both rows kept when no header');
    // a blank code row is skipped; first wins on a duplicate
    const m4 = SC.parseCatalogue([['code', 'name'], ['', 'ghost'], ['9', 'first'], ['9', 'second']]);
    t.eq(m4.size, 1, 'blank code skipped');
    t.eq(m4.get('9'), 'first', 'first name wins on a duplicate code');
    t.eq(SC.parseCatalogue([]).size, 0, 'empty rows → empty map');
  }

  // --- formatName ---
  t.eq(SC.formatName('EAN13'), 'EAN-13', 'format pretty name');
  t.eq(SC.formatName('QRCode'), 'QR code', 'QR pretty name');
  t.eq(SC.formatName(''), 'barcode', 'empty format → barcode');
  t.eq(SC.formatName('Weird'), 'Weird', 'unknown format kept as is');

  // --- sheetWhen / fmtWhen ---
  {
    const ms = new Date(2026, 11, 18, 14, 5, 7).getTime(); // local 2026-12-18 14:05:07
    t.eq(SC.sheetWhen(ms), '2026-12-18 14:05:07', 'sheetWhen is ISO-ish local time');
    t.eq(SC.sheetWhen(0), '', 'never scanned → empty');
    t.ok(SC.fmtWhen(ms).length > 0, 'fmtWhen gives a human string');
    t.eq(SC.fmtWhen(0), '', 'fmtWhen never → empty');
  }

  // --- exportRows / exportText / totalCount ---
  {
    const items = [
      { code: '890', format: 'EAN13', name: 'Parle-G', count: 3, last: new Date(2026, 11, 18, 9, 0, 0).getTime() },
      { code: '777', format: '', name: '', count: 1, last: 0 },
    ];
    const rows = SC.exportRows(items);
    t.eq(rows[0], ['Barcode', 'Name', 'Count', 'Format', 'Last scanned'], 'export header');
    t.eq(rows[1][0], '890', 'export code');
    t.eq(rows[1][2], { num: 3 }, 'Count is a real number cell');
    t.eq(rows[1][3], 'EAN-13', 'export pretty format');
    t.eq(rows[2][3], 'barcode', 'empty format exports as barcode');
    t.eq(rows[2][4], '', 'never scanned has no time');
    const txt = SC.exportText(items);
    t.eq(txt[0], ['Barcode', 'Name', 'Count', 'Format', 'Last scanned'], 'text header');
    t.eq(txt[1][2], '3', 'text count is a string');
    t.eq(SC.totalCount(items), 4, 'total count sums');
    t.eq(SC.totalCount([]), 0, 'empty total is 0');
  }
};

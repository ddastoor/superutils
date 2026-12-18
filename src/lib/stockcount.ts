// Stock Counter (potentials #141) — pure helpers (no DOM, no wasm): the item list, the scan debounce, reading a
// catalogue (code → name) from a loaded spreadsheet, and the rows for the Excel / CSV export. The scanning is
// zxing-wasm's and the spreadsheet read/write is sheet.wasm's; this file only bookkeeps and formats.

export interface Item { code: string; format: string; name: string; count: number; last: number; } // last = ms epoch, 0 = never

/** Barcode-format codes (zxing) → friendly names, for the export's "Format" column. */
export const FORMAT_NAME: Record<string, string> = {
  EAN13: 'EAN-13', EAN8: 'EAN-8', UPCA: 'UPC-A', UPCE: 'UPC-E', Code128: 'Code 128', Code39: 'Code 39', Code93: 'Code 93',
  ITF: 'ITF', Codabar: 'Codabar', DataMatrix: 'Data Matrix', QRCode: 'QR code', MicroQRCode: 'Micro QR code', rMQRCode: 'rMQR code',
  PDF417: 'PDF417', Aztec: 'Aztec', MaxiCode: 'MaxiCode', DataBar: 'DataBar', DataBarExpanded: 'DataBar Expanded', DataBarLimited: 'DataBar Limited',
};
export const formatName = (f: string) => FORMAT_NAME[f] || f || 'barcode';

/** Add `n` to the item with this code (creating it if new); returns the item. Names from a catalogue if known. */
export function bump(items: Item[], code: string, format: string, n: number, now: number, names?: Map<string, string>): Item {
  let it = items.find((x) => x.code === code);
  if (!it) { it = { code, format: format || '', name: names?.get(code) || '', count: 0, last: 0 }; items.push(it); }
  if (format && !it.format) it.format = format;
  it.count = Math.max(0, it.count + n);
  if (n > 0) it.last = now;
  return it;
}

/** Decide which of the codes seen in a frame should be counted now: a code counts once, then not again until it has
 *  been absent for `gapMs` (so one item held steady counts once; a new identical item, lifted away and back, recounts).
 *  Mutates `lastSeen` (code → ms it was last in view). Returns the codes to +1. */
export function toCount(seen: string[], lastSeen: Map<string, number>, now: number, gapMs = 800): string[] {
  const out: string[] = [];
  for (const code of seen) {
    const prev = lastSeen.has(code) ? lastSeen.get(code)! : -Infinity; // never seen → always count (whatever `now` is)
    if (now - prev > gapMs) out.push(code);
  }
  for (const code of seen) lastSeen.set(code, now);
  return out;
}

/** Read a catalogue (a loaded spreadsheet's rows as text) into code → name. Finds the barcode column and the name
 *  column by their headers (barcode / code / ean / upc / sku / item code … and name / item / product / description);
 *  without clear headers it takes the first column as the code and the next non-empty as the name. */
export function parseCatalogue(rows: string[][]): Map<string, string> {
  const out = new Map<string, string>();
  if (!rows.length) return out;
  const header = rows[0].map((c) => c.trim().toLowerCase());
  const codeRx = /^(barcode|bar code|code|ean|upc|sku|item ?code|product ?code|gtin)$/;
  const nameRx = /^(name|item|item ?name|product|product ?name|description|desc|title)$/;
  let ci = header.findIndex((h) => codeRx.test(h));
  let ni = header.findIndex((h) => nameRx.test(h));
  const hasHeader = ci >= 0 || ni >= 0;
  if (ci < 0) ci = 0;
  if (ni < 0) ni = ci === 0 ? 1 : 0;
  for (let i = hasHeader ? 1 : 0; i < rows.length; i++) {
    const r = rows[i]; if (!r) continue;
    const code = (r[ci] || '').trim(); if (!code) continue;
    const name = (r[ni] || '').trim();
    if (!out.has(code)) out.set(code, name);
  }
  return out;
}

export function fmtWhen(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', day: '2-digit', month: 'short' });
}

/** ISO-ish local time for a spreadsheet cell ("2026-12-18 14:05:07"), or '' when never scanned. */
export function sheetWhen(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** The export rows: a header, then one row per item (Count as a real number). `items` in the order to write. */
export function exportRows(items: Item[]): Array<Array<string | { num: number }>> {
  const rows: Array<Array<string | { num: number }>> = [['Barcode', 'Name', 'Count', 'Format', 'Last scanned']];
  for (const it of items) rows.push([it.code, it.name, { num: it.count }, formatName(it.format), sheetWhen(it.last)]);
  return rows;
}

/** The same rows as plain strings (for CSV and for tests). */
export const exportText = (items: Item[]): string[][] =>
  [['Barcode', 'Name', 'Count', 'Format', 'Last scanned'], ...items.map((it) => [it.code, it.name, String(it.count), formatName(it.format), sheetWhen(it.last)])];

export const totalCount = (items: Item[]) => items.reduce((s, it) => s + it.count, 0);

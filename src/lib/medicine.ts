// Medicine Expiry Check (potentials #125; group 1 of the suggested order — owner, 17 Dec 2026, "build out the rest"):
// a medicine strip or bottle photographed → its name, batch, expiry (and the manufacture date and MRP where printed)
// read from the label, and whether it is expired or how long is left. The label is read by the OCR's camera-helper
// path (src/lib/snaptext.ts, as the Router Sticker / Paper Deadlines tabs read a small label); the dates by the Paper
// Deadlines readers (src/lib/deadlines.ts) for full dates, with month-only dates added here — a strip prints a month
// and a year ("EXP 12/27"), not a day. Pure (no DOM): the unit suite runs it on hand-written readings and on the test
// photos read through the tabs' own path in Node. String glue around the readers' output (CLAUDE.md §3a).
import { datesIn } from './deadlines';

const pad = (n: number) => String(n).padStart(2, '0');
const isoD = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const fullYear = (y: string) => (y.length <= 2 ? 2000 + +y : +y);

const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const MONTHS3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (s: string) => MONTHS3.indexOf(s.toLowerCase().slice(0, 3)) + 1;

/** A date read off a medicine label. `monthOnly`: the label gave only a month and a year, so the `iso` is the LAST day
 *  of that month — a medicine is good through the end of its expiry month. */
export interface MedDate { iso: string; printed: string; monthOnly: boolean }

interface Hit extends MedDate { s: number; e: number }
/** Every date in `text`: full dates (with a day) from the Paper Deadlines reader, and month-year dates ("12/27",
 *  "DEC 2028", "2027-12") here. Sorted by where they stand. */
export function medDates(text: string): Hit[] {
  const out: Hit[] = [];
  const taken = (s: number, e: number) => out.some((h) => s < h.e && e > h.s);
  // full dates first (day/month/year), so a month-year regex never re-reads part of one
  for (const h of datesIn(text)) if (h.y) out.push({ s: h.s, e: h.e, iso: isoD(h.y, h.m, h.d), printed: h.text.trim(), monthOnly: false });
  const add = (s: number, e: number, y: number, m: number) => {
    if (taken(s, e) || y < 2000 || y > 2099 || m < 1 || m > 12) return;
    out.push({ s, e, iso: isoD(y, m, lastDay(y, m)), printed: text.slice(s, e).trim(), monthOnly: true });
  };
  let r: RegExpExecArray | null;
  // MM/YYYY · MM/YY · MM-YYYY · MM.YY  (a month 1–12, then a 2- or 4-digit year; not inside a longer number run)
  const NUM = /(?<![\d/.-])(0?[1-9]|1[0-2])\s*[./-]\s*(\d{4}|\d{2})(?![\d/.-])/g;
  while ((r = NUM.exec(text))) add(r.index, r.index + r[0].length, fullYear(r[2]), +r[1]);
  // YYYY-MM · YYYY/MM
  const ISOMY = /(?<![\d/.-])(20\d{2})\s*[./-]\s*(0?[1-9]|1[0-2])(?![\d/.-])/g;
  while ((r = ISOMY.exec(text))) add(r.index, r.index + r[0].length, +r[1], +r[2]);
  // MON YYYY · MON-YY · MON.2028  (DEC 2028, Dec-27, DECEMBER 2027)
  const MY = new RegExp(`\\b${MON}\\.?[\\s-]*('?\\d{2}|\\d{4})\\b`, 'gi');
  while ((r = MY.exec(text))) add(r.index, r.index + r[0].length, fullYear(r[2].replace("'", '')), monthOf(r[1]));
  return out.sort((a, b) => a.s - b.s);
}

export interface MedLine { text: string; h: number }
export interface Med {
  name: string | null;
  batch: string | null;
  mfg: MedDate | null;
  expiry: MedDate | null;
  mrp: string | null;
}

const EXP_LABEL = /\b(?:exp(?:iry|y)?|use\s+(?:before|by)|best\s+(?:before|by)|\bbb\b|not\s+to\s+be\s+(?:sold|used)\s+after)\b\.?/i;
const MFG_LABEL = /\b(?:mfg|mfd|m\.?\s?f\.?\s?g|manufactured|date\s+of\s+(?:mfg|manufacture)|packed)\b\.?/i;
const BATCH_LABEL = /\b(?:b\.?\s?no|batch(?:\s*(?:no|number))?|b\.?\s?n\b|lot(?:\s*no)?)\b\.?/i;
const MRP_LABEL = /\b(?:m\.?\s?r\.?\s?p|maximum\s+retail\s+price|retail\s+price|price)\b\.?/i;
const FORM = /\b(?:tablets?|tabs?|capsules?|caps?|syrup|suspension|injection|solution|ointment|cream|gel|drops?|lotion|powder|sachets?|inhaler|spray|ip|bp|usp|mg|mcg|ml)\b/i;
const CURRENCY = /(?:₹|¥|\bRs\.?|\bINR|\bMRP)\s?(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i;

/** A date written just after a label, within a short window; a plain "MM YYYY" (space) is read there too (right after
 *  an EXP / MFG label it is safe). Returns the first such date, or null. */
function dateAfter(text: string, label: RegExp): MedDate | null {
  const re = new RegExp(label.source, 'gi');
  let r: RegExpExecArray | null;
  while ((r = re.exec(text))) {
    const start = r.index + r[0].length;
    let win = text.slice(start, start + 24);
    // a space between a 1–2 digit month and a 2–4 digit year, right after the label → treat as MM/YYYY
    win = win.replace(/^([\s:.\-]*)(0?[1-9]|1[0-2])\s+(\d{2}|20\d{2})\b/, (_m, a, b, c) => `${a}${b}/${c}`);
    const hits = medDates(win);
    if (hits.length) return { iso: hits[0].iso, printed: hits[0].printed, monthOnly: hits[0].monthOnly };
  }
  return null;
}

function batchOf(text: string): string | null {
  const re = new RegExp(BATCH_LABEL.source + '\\s*[:.\\-]?\\s*([A-Z0-9][A-Z0-9/-]{1,15})', 'i');
  const m = text.match(re);
  return m ? m[1].replace(/[-/]+$/, '') : null;
}
function mrpOf(text: string): string | null {
  // "M.R.P. ₹ 45.00", "MRP: Rs.120.50", "Price ₹30"; a bare "₹45.00" anywhere as a fallback
  const labelled = text.match(new RegExp(MRP_LABEL.source + '[^₹¥\\dRr]{0,6}' + CURRENCY.source.replace(/^\(\?:/, '(?:'), 'i'));
  const any = labelled || text.match(CURRENCY);
  if (!any) return null;
  const num = any[any.length - 1];
  return num ? `₹${num.replace(/^0+(?=\d)/, '')}` : null;
}

/** The lines read off a medicine label → its name, batch, dates and MRP. `lines` carry each line's text and its height
 *  (the name is usually printed largest). */
export function readMed(lines: MedLine[]): Med {
  const texts = lines.map((l) => l.text.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const text = texts.join('\n');
  let expiry = dateAfter(text, EXP_LABEL);
  let mfg = dateAfter(text, MFG_LABEL);
  // no labelled expiry: fall back to the dates on the label — two month-year dates mean MFG (earlier) and EXP (later);
  // a single date is taken as the expiry (every medicine carries one; the pack rarely prints only its make date)
  if (!expiry) {
    const all = medDates(text);
    if (mfg) { const after = all.filter((d) => d.iso > mfg!.iso); if (after.length) expiry = { iso: after[after.length - 1].iso, printed: after[after.length - 1].printed, monthOnly: after[after.length - 1].monthOnly }; }
    else if (all.length >= 2) {
      const sorted = all.slice().sort((a, b) => (a.iso < b.iso ? -1 : 1));
      mfg = { iso: sorted[0].iso, printed: sorted[0].printed, monthOnly: sorted[0].monthOnly };
      const last = sorted[sorted.length - 1];
      expiry = { iso: last.iso, printed: last.printed, monthOnly: last.monthOnly };
    } else if (all.length === 1) expiry = { iso: all[0].iso, printed: all[0].printed, monthOnly: all[0].monthOnly };
  }
  // the name: the line printed largest that is not a label, a date, a batch, an MRP or the maker's small print
  const dateSpan = new Set(medDates(text).map((d) => d.printed));
  const nameLike = (l: MedLine) => {
    const t = l.text.trim();
    if (t.length < 3 || !/[a-z]/i.test(t)) return false;
    if (EXP_LABEL.test(t) || MFG_LABEL.test(t) || BATCH_LABEL.test(t) || MRP_LABEL.test(t)) return false;
    if (dateSpan.has(t) || CURRENCY.test(t)) return false;
    if (/\b(?:mfd?\s*by|marketed|manufactured|mfg\.?\s*lic|lic\.?\s*no|store|keep|dosage|composition|each|contains|warning|caution|schedule|for\s+the\s+use|registered|trademark|®|™)\b/i.test(t)) return false;
    return true;
  };
  const named = lines.filter(nameLike);
  named.sort((a, b) => b.h - a.h || lines.indexOf(a) - lines.indexOf(b));
  let name = named[0]?.text.trim() ?? null;
  // a form / strength line right under the name (same prominence) joins it: "Dolo 650" + "Tablets" → "Dolo 650 Tablets"
  if (name && named[1] && Math.abs(named[1].h - named[0].h) <= named[0].h * 0.2 && lines.indexOf(named[1]) === lines.indexOf(named[0]) + 1 && FORM.test(named[1].text) && !FORM.test(named[0].text))
    name = `${name} ${named[1].text.trim()}`.replace(/\s+/g, ' ');
  return { name, batch: batchOf(text), mfg, expiry, mrp: mrpOf(text) };
}

export interface ExpiryStatus { state: 'expired' | 'soon' | 'ok'; text: string }
/** yyyy-mm-dd → "December 2027" (month only) or "15 December 2027" (a full date). */
export function expiryLabel(d: MedDate): string {
  const [y, m, day] = d.iso.split('-').map(Number);
  return d.monthOnly ? `${MONTH_FULL[m - 1]} ${y}` : `${day} ${MONTH_FULL[m - 1]} ${y}`;
}
/** The whole months and leftover days between two dates a ≤ b. */
function span(a: string, b: string): { months: number; days: number } {
  const [ay, am, ad] = a.split('-').map(Number), [by, bm, bd] = b.split('-').map(Number);
  let months = (by - ay) * 12 + (bm - am), days = bd - ad;
  if (days < 0) { months--; const pm = bm === 1 ? 12 : bm - 1, py = bm === 1 ? by - 1 : by; days += lastDay(py, pm); }
  return { months, days };
}
const years = (months: number) => {
  const y = Math.floor(months / 12), m = months % 12;
  if (y && m) return `${y} year${y > 1 ? 's' : ''} ${m} month${m > 1 ? 's' : ''}`;
  if (y) return `${y} year${y > 1 ? 's' : ''}`;
  return `${m} month${m > 1 ? 's' : ''}`;
};
/** Expired, expiring soon (≤ 90 days), or good — with words for elders. `today`: yyyy-mm-dd. */
export function expiryStatus(expiry: MedDate, today: string): ExpiryStatus {
  const exp = expiry.iso;
  if (today > exp) {
    const s = span(exp, today);
    const ago = s.months >= 1 ? `${years(s.months)}${!expiry.monthOnly && s.days ? ` and ${s.days} day${s.days > 1 ? 's' : ''}` : ''}` : `${s.days} day${s.days === 1 ? '' : 's'}`;
    return { state: 'expired', text: `Expired — ${ago} ago` };
  }
  if (today === exp) return { state: 'expired', text: 'Expires today — the last day to use it' };
  const s = span(today, exp);
  const left = s.months >= 1 ? years(s.months) : `${s.days} day${s.days === 1 ? '' : 's'}`;
  const total = s.months * 30 + s.days;
  return { state: total <= 90 ? 'soon' : 'ok', text: `${left} left${total <= 90 ? ' — use it soon' : ''}` };
}

/** What the tab reads aloud — the name, the expiry verdict, plainly, for elders. */
export function spoken(med: Med, status: ExpiryStatus | null): string {
  const bits: string[] = [];
  if (med.name) bits.push(med.name.replace(/\s+/g, ' '));
  if (status && med.expiry) {
    if (status.state === 'expired') bits.push(status.text.replace('Expired — ', 'This medicine expired ').replace('Expires today', 'This medicine expires today') + (status.state === 'expired' && !/today/.test(status.text) ? '. Do not use it.' : '.'));
    else bits.push(`Expiry ${expiryLabel(med.expiry)}. ${status.text}.`);
  } else bits.push('No expiry date was found on the label.');
  return bits.join('. ').replace(/\.\.+/g, '.');
}

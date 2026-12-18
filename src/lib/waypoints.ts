// Waypoint Logger (potentials #242) — the reckoning, with no DOM (the unit suite runs it in Node). You mark points
// (a borewell, boundary stones, a field's corners), each averaged over a minute for a better position with its likely
// error, a name, a note and a photo; this file averages a run of fixes and writes the points out as CSV, Excel rows,
// KML or GPX. Everything is on the device; nothing is sent.
import { haversine } from './speedo';

export interface Waypoint {
  id: string;
  name: string;
  note: string;
  lat: number;
  lon: number;
  acc: number; // the likely error, metres
  alt: number | null; // altitude above the WGS-84 ellipsoid, metres
  n: number; // fixes averaged into this point
  t: number; // when it was saved, ms
  photo?: string | null; // a downscaled JPEG data URL (optional)
}

export interface FixIn { lat: number; lon: number; acc?: number | null; alt?: number | null; }

// Average a run of fixes into one position: the weighted mean (1/accuracy², a sharper fix counts more) and the likely
// error — the larger of the best fix's own accuracy (a systematic floor) and the fixes' RMS scatter from the mean (a
// scatter floor). Altitude is the plain mean of the fixes that report one. Small angles near one point, so a plain
// weighted mean of lat/lon is right to well under a metre.
export function averagePosition(fixes: FixIn[]): { lat: number; lon: number; acc: number; alt: number | null; n: number } | null {
  const good = fixes.filter((f) => isFinite(f.lat) && isFinite(f.lon));
  if (!good.length) return null;
  let wsum = 0, lat = 0, lon = 0, best = Infinity, altSum = 0, altN = 0;
  for (const f of good) {
    const a = f.acc != null && f.acc > 0 ? f.acc : 20;
    const w = 1 / (a * a);
    wsum += w; lat += f.lat * w; lon += f.lon * w; best = Math.min(best, a);
    if (f.alt != null && isFinite(f.alt)) { altSum += f.alt; altN++; }
  }
  if (wsum === 0) return null;
  const cLat = lat / wsum, cLon = lon / wsum;
  let sq = 0;
  for (const f of good) { const d = haversine(cLat, cLon, f.lat, f.lon); sq += d * d; }
  const rms = Math.sqrt(sq / good.length);
  const acc = Math.max(isFinite(best) ? best : 20, rms);
  return { lat: cLat, lon: cLon, acc, alt: altN ? altSum / altN : null, n: good.length };
}

// The total length of the legs between the points in order (a fence line, a field's perimeter as you walked it).
// `dist` is injected — geo.wasm's g_inverse in the tab (exact on the ellipsoid), haversine in the unit suite.
export function legTotal(wps: Waypoint[], dist: (aLat: number, aLon: number, bLat: number, bLon: number) => number): number {
  let total = 0;
  for (let i = 1; i < wps.length; i++) total += dist(wps[i - 1].lat, wps[i - 1].lon, wps[i].lat, wps[i].lon);
  return total;
}

// ---- exports ----
const xmlEsc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const csvCell = (s: string): string => (/[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);
const iso = (t: number): string => { const d = new Date(t); return isFinite(d.getTime()) ? d.toISOString() : ''; };
const coord = (x: number): string => x.toFixed(7);

export const CSV_HEADER = ['Name', 'Latitude', 'Longitude', 'Error (m)', 'Altitude (m)', 'Note', 'Fixes', 'Time'];

export function toCsv(wps: Waypoint[]): string {
  const lines = [CSV_HEADER.join(',')];
  for (const w of wps) {
    lines.push([
      csvCell(w.name), coord(w.lat), coord(w.lon), String(Math.round(w.acc)),
      w.alt != null ? String(Math.round(w.alt)) : '', csvCell(w.note), String(w.n), iso(w.t),
    ].join(','));
  }
  return '\ufeff' + lines.join('\r\n') + '\r\n'; // a BOM so Excel reads UTF-8
}

// Rows for sheet.wasm's xlsx writer: the header first (bold with { header: true }), then a row per point; lat/lon,
// error and fixes are real numbers, the rest text.
export function sheetRows(wps: Waypoint[]): Array<Array<string | { num: number }>> {
  const rows: Array<Array<string | { num: number }>> = [CSV_HEADER.slice()];
  for (const w of wps) {
    rows.push([
      w.name, { num: w.lat }, { num: w.lon }, { num: Math.round(w.acc) },
      w.alt != null ? { num: Math.round(w.alt) } : '', w.note, { num: w.n }, iso(w.t),
    ]);
  }
  return rows;
}

// KML: a Placemark per point (coordinates are lon,lat[,alt]); the note and the photo go in a CDATA description so a
// self-contained .kml opens in Google Earth with the photo.
export function toKml(wps: Waypoint[], title = 'Waypoints'): string {
  const marks = wps.map((w) => {
    const bits: string[] = [];
    if (w.note) bits.push(xmlEsc(w.note).replace(/\n/g, '<br/>'));
    bits.push(`±&#160;${Math.round(w.acc)}&#160;m, ${w.n} fixes`);
    if (w.photo) bits.push(`<img src="${w.photo}" width="320"/>`); // a data: URL holds no ]]>, so CDATA is safe
    const alt = w.alt != null ? `,${Math.round(w.alt)}` : '';
    return `  <Placemark>\n    <name>${xmlEsc(w.name)}</name>\n    <description><![CDATA[${bits.join('<br/>')}]]></description>\n    <Point><coordinates>${coord(w.lon)},${coord(w.lat)}${alt}</coordinates></Point>\n  </Placemark>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n  <name>${xmlEsc(title)}</name>\n${marks}\n</Document>\n</kml>\n`;
}

// GPX 1.1: a <wpt> per point. Photos are not part of GPX.
export function toGpx(wps: Waypoint[], title = 'Waypoints'): string {
  const pts = wps.map((w) => {
    let s = `  <wpt lat="${coord(w.lat)}" lon="${coord(w.lon)}">\n`;
    if (w.alt != null) s += `    <ele>${Math.round(w.alt)}</ele>\n`;
    const time = iso(w.t); if (time) s += `    <time>${time}</time>\n`;
    s += `    <name>${xmlEsc(w.name)}</name>\n`;
    if (w.note) s += `    <desc>${xmlEsc(w.note)}</desc>\n`;
    s += `  </wpt>`;
    return s;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SuperUtils" xmlns="http://www.topografix.com/GPX/1/1">\n  <metadata><name>${xmlEsc(title)}</name></metadata>\n${pts}\n</gpx>\n`;
}

// ---- wording ----
export function fmtError(m: number): string {
  if (!isFinite(m) || m < 0) return '—';
  if (m < 1000) return `± ${Math.round(m)} m`;
  return `± ${(m / 1000).toFixed(1)} km`;
}
export function fmtCoord(lat: number, lon: number): string {
  if (!isFinite(lat) || !isFinite(lon)) return '—';
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}
export function fmtLength(m: number): string {
  if (!isFinite(m) || m < 0) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(2)} km`;
}

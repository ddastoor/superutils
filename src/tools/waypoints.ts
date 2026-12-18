// Waypoint Logger (potentials #242) — mobile only. Mark points (a borewell, boundary stones, a field's corners), each
// averaged over a minute from the phone's GPS for a better position with its likely error, a name, a note and a photo
// → CSV, Excel, KML or GPX. The averaging, the exports and the wording are in src/lib/waypoints.ts; the leg distances
// are geo.wasm's. Nothing is stored or sent; the points live in the page, and you export a file to keep them.
import { h, card, button, note, clear, errMsg, shareOrDownload, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { sheetEngine } from '../wasm/sheet';
import { imageInput } from '../lib/imgtools';
import {
  averagePosition, legTotal, toCsv, sheetRows, toKml, toGpx, fmtError, fmtCoord, fmtLength,
  type Waypoint, type FixIn,
} from '../lib/waypoints';
import './waypoints.css';

const MARK_MS = 60_000; // average a point over up to a minute
let seq = 0;
const uid = () => `w${Date.now().toString(36)}${(seq++).toString(36)}`;

function thumb(img: { data: Uint8ClampedArray; width: number; height: number }, max = 640, q = 0.72): string {
  const sc = Math.min(1, max / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * sc)), hh = Math.max(1, Math.round(img.height * sc));
  const src = document.createElement('canvas'); src.width = img.width; src.height = img.height;
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data as unknown as ArrayLike<number>), img.width, img.height), 0, 0);
  const d = document.createElement('canvas'); d.width = w; d.height = hh;
  d.getContext('2d')!.drawImage(src, 0, 0, w, hh);
  return d.toDataURL('image/jpeg', q);
}

export const mount: Mount = (root) => {
  let wps: Waypoint[] = [];
  let selected: string | null = null;
  let geo: Geo | null = null;
  let totalM: number | null = null;
  // marking a point
  let watchId: number | null = null;
  let marking = false;
  let markFixes: FixIn[] = [];
  let markStart = 0;
  let tick = 0;
  const wake = screenOn();

  const loadGeo = async () => (geo ||= await geoEngine());

  // ---- Mark points ----
  const markStatus = h('div', { class: 'wp-markstatus', role: 'status', 'aria-live': 'polite' });
  const addBtn = button('Add a point here', () => startMark(), { variant: 'primary', icon: 'MapPinPlus' });
  const saveNowBtn = button('Save point now', () => finishMark(), { variant: 'primary', icon: 'Check' });
  const cancelBtn = button('Cancel', () => cancelMark(), { icon: 'X' });
  saveNowBtn.hidden = true; cancelBtn.hidden = true;
  const status = h('div', { class: 'wp-status', role: 'status', 'aria-live': 'polite' });

  // ---- Points list + summary + exports ----
  const survey = h('input', { class: 'wp-survey', type: 'text', value: 'Waypoints', 'aria-label': 'Survey name', maxlength: '60' }) as HTMLInputElement;
  const listEl = h('div', { class: 'wp-list' });
  const summary = h('div', { class: 'wp-summary muted' });
  const exportRow = h('div', { class: 'wp-exports' });

  // ---- Photo card (built once; targets the selected point) ----
  const photoHead = h('div', { class: 'wp-photohead' });
  const photoCur = h('div', { class: 'wp-photocur' });
  const picker = imageInput((img) => { void attachPhoto(img); }, { label: 'Take or choose a photo', camera: { facing: 'environment' }, hint: 'or drop / paste' });
  const photoCard = card('Photo', photoHead, photoCur, picker.el);

  const title = () => (survey.value.trim() || 'Waypoints');
  const fileBase = () => title().replace(/[^\w.\- ]+/g, '').replace(/\s+/g, '-').slice(0, 60) || 'waypoints';
  const sel = () => wps.find((w) => w.id === selected) || null;

  const attachPhoto = async (img: { data: Uint8ClampedArray; width: number; height: number }) => {
    const w = sel(); if (!w) return;
    try { w.photo = thumb(img); } catch { w.photo = null; }
    picker.compact();
    render();
  };

  // ---- geolocation for marking ----
  const onPos = (pos: GeolocationPosition) => {
    if (!marking) return;
    const c = pos.coords;
    markFixes.push({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude });
    drawMarking();
  };
  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      cancelMark();
      clear(status).append(note('Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then try again.', 'err'));
      return;
    }
    if (markFixes.length) return; // transient once a fix has arrived (the OS re-fixing)
    clear(status).append(note(e.code === e.POSITION_UNAVAILABLE ? 'No GPS fix yet — go outside with a clear view of the sky. Keep trying…' : 'The GPS is taking a while — still trying…', 'warn'));
  };
  const startWatch = () => {
    if (watchId != null) return;
    watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    wake.on();
  };
  const stopWatch = () => { if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; } wake.off(); };

  const drawMarking = () => {
    const now = Date.now();
    const left = Math.max(0, Math.ceil((MARK_MS - (now - markStart)) / 1000));
    const best = averagePosition(markFixes);
    markStatus.textContent = `Averaging the position… ${markFixes.length} fix${markFixes.length === 1 ? '' : 'es'}${best ? ` · ${fmtError(best.acc)}` : ''} · ${left}s left — stand still, or Save point now.`;
    if (now - markStart >= MARK_MS) finishMark();
  };

  const startMark = () => {
    if (marking) return;
    marking = true; markFixes = []; markStart = Date.now();
    clear(status);
    addBtn.hidden = true; saveNowBtn.hidden = false; cancelBtn.hidden = false;
    markStatus.textContent = 'Finding the GPS… go outside for the best signal.';
    startWatch();
    tick = window.setInterval(drawMarking, 500);
  };
  const stopMarkUi = () => {
    marking = false; clearInterval(tick); stopWatch();
    addBtn.hidden = false; saveNowBtn.hidden = true; cancelBtn.hidden = true;
    markStatus.textContent = '';
  };
  const cancelMark = () => { stopMarkUi(); };
  const finishMark = () => {
    if (!marking) return;
    const avg = averagePosition(markFixes);
    stopMarkUi();
    if (!avg) { clear(status).append(note('No GPS fix yet — go outside and try again.', 'warn')); return; }
    const w: Waypoint = { id: uid(), name: `Point ${wps.length + 1}`, note: '', lat: avg.lat, lon: avg.lon, acc: avg.acc, alt: avg.alt, n: avg.n, t: Date.now() };
    wps.push(w);
    selected = w.id;
    clear(status).append(note(`Point saved: ${fmtError(w.acc)} from ${w.n} fix${w.n === 1 ? '' : 'es'}. Name it, add a note or a photo below.`, 'ok'));
    void loadGeo().then(recomputeTotal);
    render();
  };

  const recomputeTotal = () => {
    totalM = geo && wps.length >= 2 ? legTotal(wps, (aLat, aLon, bLat, bLon) => geo!.inverse(aLat, aLon, bLat, bLon).metres) : null;
    renderSummary();
  };

  // ---- render ----
  const renderSummary = () => {
    if (!wps.length) { summary.textContent = 'No points yet.'; return; }
    let s = `${wps.length} point${wps.length === 1 ? '' : 's'}`;
    if (totalM != null) s += ` · ${fmtLength(totalM)} walked between them in order`;
    summary.textContent = s;
  };

  const render = () => {
    // photo card — only in the DOM when a point is selected (so the camera picker is never mounted empty)
    const w = sel();
    if (w && !photoCard.isConnected) noteEl.before(photoCard);
    else if (!w && photoCard.isConnected) photoCard.remove();
    if (w) {
      photoHead.textContent = `Photo for “${w.name}”`;
      clear(photoCur);
      if (w.photo) {
        photoCur.append(h('img', { class: 'wp-thumb', src: w.photo, alt: `Photo of ${w.name}` }),
          button('Remove photo', () => { w.photo = null; render(); }, { icon: 'Trash2', small: true }));
      }
    }
    // list
    clear(listEl);
    wps.forEach((wp, i) => {
      const nameIn = h('input', { class: 'wp-name', type: 'text', value: wp.name, 'aria-label': `Name of point ${i + 1}`, maxlength: '80' }) as HTMLInputElement;
      nameIn.oninput = () => { wp.name = nameIn.value; if (wp.id === selected) photoHead.textContent = `Photo for “${wp.name}”`; };
      const noteIn = h('textarea', { class: 'wp-note', rows: '1', 'aria-label': `Note for point ${i + 1}`, placeholder: 'Note (optional)' }) as HTMLTextAreaElement;
      noteIn.value = wp.note; noteIn.oninput = () => { wp.note = noteIn.value; };
      const meta = h('div', { class: 'wp-meta muted' }, `${fmtCoord(wp.lat, wp.lon)} · ${fmtError(wp.acc)}${wp.alt != null ? ` · ${Math.round(wp.alt)} m up` : ''} · ${wp.n} fixes`);
      const photoBtn = button(wp.photo ? 'Photo ✓' : 'Photo', () => { selected = wp.id; render(); photoCard.scrollIntoView({ block: 'nearest' }); }, { icon: 'Camera', small: true });
      const delBtn = button('Delete', () => { wps = wps.filter((x) => x.id !== wp.id); if (selected === wp.id) selected = wps.length ? wps[wps.length - 1].id : null; recomputeTotal(); render(); }, { icon: 'Trash2', small: true });
      const row = h('div', { class: 'wp-row' + (wp.id === selected ? ' wp-sel' : '') },
        h('div', { class: 'wp-num' }, String(i + 1)),
        h('div', { class: 'wp-fields' }, nameIn, meta, noteIn),
        h('div', { class: 'wp-rowbtns' }, photoBtn, delBtn),
      );
      listEl.append(row);
    });
    renderSummary();
    // exports
    clear(exportRow);
    if (wps.length) {
      const dl = (kind: 'csv' | 'kml' | 'gpx', mime: string, make: () => string) =>
        button(kind.toUpperCase(), () => shareOrDownload(new Blob([make()], { type: mime }), `${fileBase()}.${kind}`), { small: true });
      exportRow.append(
        dl('csv', 'text/csv', () => toCsv(wps)),
        button('Excel', () => doExcel(), { small: true, icon: 'Sheet' }),
        dl('kml', 'application/vnd.google-earth.kml+xml', () => toKml(wps, title())),
        dl('gpx', 'application/gpx+xml', () => toGpx(wps, title())),
      );
    }
  };

  const doExcel = async () => {
    try {
      const sh = await sheetEngine();
      const bytes = sh.xlsx({ sheets: [{ name: 'Waypoints', rows: sheetRows(wps) as any }] }, { header: true });
      await shareOrDownload(new Blob([bytes as any], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileBase()}.xlsx`);
    } catch (e) { clear(status).append(note(`Could not make the Excel file: ${errMsg(e)}.`, 'err')); }
  };

  onLeave('waypoints-watch', () => { stopWatch(); clearInterval(tick); });

  // feature detection (the owner's standing rule)
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Waypoint Logger',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs. Nearly every phone has GPS: open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => { wake.dispose(); picker.dispose(); };
  }

  const noteEl = note('Stand at each point and tap “Add a point here” — the phone averages the GPS for up to a minute for a steadier position, with its likely error. Name it, add a note or a photo, then save a file (CSV or Excel for a spreadsheet, KML for Google Earth, GPX for a GPS app or map). Photos ride along in the KML. Nothing is stored or sent; export a file to keep your points.');
  root.append(
    card('Mark points', h('div', { class: 'wp-markrow' }, addBtn, saveNowBtn, cancelBtn), markStatus, status),
    card('Points', h('label', { class: 'wp-surveyrow' }, h('span', { class: 'muted small' }, 'Survey name'), survey), listEl, summary, h('div', { class: 'wp-exportwrap' }, h('span', { class: 'muted small' }, 'Save as'), exportRow)),
    noteEl,
  );
  render();

  return () => { stopWatch(); clearInterval(tick); wake.dispose(); picker.dispose(); };
};

// Field Area by Walking (potentials #160) — mobile only. Walk the boundary of a field, farm plot or piece of land with
// the phone's GPS, tapping "Mark this corner" at each corner; the enclosed area (acres, hectares, square metres, and
// Indian units) and the perimeter are the geodesic polygon's — geo.wasm's g_poly_* (GeographicLib's area on WGS-84, the
// right method for land). A rough give-or-take from the GPS wobble is shown. Nothing is stored or sent; the corners live
// in the page. The area, units, uncertainty and wording are in src/lib/fieldarea.ts.
import { h, card, button, note, clear, select, copy, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import {
  fieldResult, areaUncertainty, AREA_UNITS, fmtArea, fmtPerimeter, fmtAcc,
  type Corner, type FieldResult,
} from '../lib/fieldarea';
import './fieldarea.css';

let seq = 0;

export const mount: Mount = (root) => {
  let corners: Corner[] = [];
  let geo: Geo | null = null;
  let result: FieldResult = { n: 0, area: 0, perimeter: 0 };
  let cur: { lat: number; lon: number; acc: number } | null = null;
  let watchId: number | null = null;
  let walking = false;
  let unitId = 'acre';
  const wake = screenOn();

  const loadGeo = async () => (geo ||= await geoEngine());

  // feature detection (the owner's standing rule)
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Field Area by Walking',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs. Nearly every phone has GPS: open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => { wake.dispose(); };
  }

  // ---- controls ----
  const startBtn = button('Start walking the boundary', () => startWalk(), { variant: 'primary', icon: 'Play' });
  const markBtn = button('Mark this corner', () => markCorner(), { variant: 'primary', icon: 'MapPinPlus' });
  const undoBtn = button('Undo last corner', () => { corners.pop(); recompute(); render(); }, { icon: 'Undo2' });
  const finishBtn = button('Finish', () => stopWalk(), { icon: 'Check' });
  const clearBtn = button('Clear', () => { corners = []; recompute(); render(); }, { icon: 'Trash2' });
  markBtn.hidden = true; undoBtn.hidden = true; finishBtn.hidden = true;
  const liveEl = h('div', { class: 'fa-live', role: 'status', 'aria-live': 'polite' });
  const statusEl = h('div', { class: 'fa-status', role: 'status', 'aria-live': 'polite' });

  // ---- result ----
  const canvas = h('canvas', { class: 'fa-canvas', width: '600', height: '380', role: 'img', 'aria-label': 'The boundary walked so far' }) as HTMLCanvasElement;
  const bigArea = h('div', { class: 'fa-bigarea' });
  const alsoEl = h('div', { class: 'fa-also muted' });
  const unitSel = select(AREA_UNITS.map((u) => [u.id, u.label] as [string, string]), unitId, (v) => { unitId = v; renderResult(); }, 'Area unit');
  const perimEl = h('div', { class: 'fa-perim muted' });
  const listEl = h('div', { class: 'fa-list' });
  const copyRow = h('div', { class: 'fa-copyrow' });

  // ---- geolocation ----
  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    cur = { lat: c.latitude, lon: c.longitude, acc: c.accuracy };
    renderLive(); draw();
  };
  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      stopWalk();
      clear(statusEl).append(note('Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then Start again.', 'err'));
      return;
    }
    if (cur) return; // transient once a fix has arrived (the OS re-fixing)
    clear(statusEl).append(note(e.code === e.POSITION_UNAVAILABLE ? 'No GPS fix yet — go outside with a clear view of the sky. Keep trying…' : 'The GPS is taking a while — still trying…', 'warn'));
  };
  const startWalk = () => {
    if (walking) return;
    walking = true; cur = null;
    clear(statusEl);
    startBtn.hidden = true; markBtn.hidden = false; finishBtn.hidden = false;
    liveEl.textContent = 'Finding the GPS… walk to the first corner, then tap “Mark this corner”.';
    watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    wake.on();
    void loadGeo();
    render();
  };
  const stopWalk = () => {
    walking = false;
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    wake.off();
    startBtn.hidden = false; markBtn.hidden = true; finishBtn.hidden = true;
    liveEl.textContent = '';
    render();
  };
  const markCorner = () => {
    if (!cur) { clear(statusEl).append(note('No GPS fix yet — wait for the accuracy to settle, then mark the corner.', 'warn')); return; }
    corners.push({ id: seq++, lat: cur.lat, lon: cur.lon, acc: cur.acc, t: Date.now() });
    recompute(); render();
  };

  const recompute = () => {
    result = fieldResult(corners, (pts) => (geo ? geo.area(pts) : { area: 0, perimeter: 0 }));
  };

  // ---- draw the boundary ----
  const draw = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = canvas.clientWidth || 600, ch = canvas.clientHeight || 380;
    if (canvas.width !== Math.round(cw * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(root);
    const col = (n: string, f: string) => (css.getPropertyValue(n).trim() || f);
    ctx.clearRect(0, 0, cw, ch);
    const pts = corners.map((c) => ({ lat: c.lat, lon: c.lon }));
    const all = cur ? [...pts, { lat: cur.lat, lon: cur.lon }] : pts;
    if (!all.length) {
      ctx.fillStyle = col('--muted', '#888'); ctx.font = '14px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Mark the corners to see the shape here', cw / 2, ch / 2);
      return;
    }
    const lat0 = all.reduce((s, p) => s + p.lat, 0) / all.length;
    const mPerLon = 111320 * Math.cos(lat0 * Math.PI / 180);
    const xy = all.map((p) => ({ x: (p.lon - all[0].lon) * mPerLon, y: (p.lat - all[0].lat) * 111320 }));
    const xs = xy.map((p) => p.x), ys = xy.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = 36, spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    const sc = Math.min((cw - 2 * pad) / spanX, (ch - 2 * pad) / spanY);
    const px = (p: { x: number; y: number }) => ({ x: pad + (p.x - minX) * sc + (cw - 2 * pad - spanX * sc) / 2, y: ch - pad - (p.y - minY) * sc - (ch - 2 * pad - spanY * sc) / 2 });
    const cpx = xy.slice(0, corners.length).map(px);
    // the polygon
    if (cpx.length >= 2) {
      ctx.beginPath();
      cpx.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (cpx.length >= 3) { ctx.closePath(); ctx.fillStyle = col('--accent', '#3b82f6') + '22'; ctx.fill(); }
      ctx.strokeStyle = col('--accent', '#3b82f6'); ctx.lineWidth = 2; ctx.stroke();
    }
    // the corners, numbered
    cpx.forEach((p, i) => {
      ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, 2 * Math.PI);
      ctx.fillStyle = col('--accent', '#3b82f6'); ctx.fill();
      ctx.fillStyle = col('--surface-2', '#fff'); ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), p.x, p.y);
    });
    // the current position
    if (cur) {
      const p = px(xy[xy.length - 1]);
      ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, 2 * Math.PI);
      ctx.fillStyle = col('--ok', '#16a34a'); ctx.fill();
      ctx.strokeStyle = col('--surface-2', '#fff'); ctx.lineWidth = 2; ctx.stroke();
    }
  };

  // ---- render ----
  const renderLive = () => {
    if (!walking) { liveEl.textContent = ''; return; }
    liveEl.textContent = cur
      ? `GPS ${fmtAcc(cur.acc)}${cur.acc > 25 ? ' — move into the open for a better fix' : ''} · ${corners.length} corner${corners.length === 1 ? '' : 's'} marked. Walk to the next corner and mark it.`
      : 'Finding the GPS…';
  };
  const renderResult = () => {
    clear(bigArea); clear(alsoEl); clear(perimEl);
    if (result.n < 3) {
      bigArea.textContent = result.n ? `${result.n} corner${result.n === 1 ? '' : 's'} — mark at least three` : 'No corners yet';
      return;
    }
    bigArea.textContent = fmtArea(result.area, unitId);
    const others = ['acre', 'hectare', 'm2'].filter((u) => u !== unitId);
    const meanAcc = corners.reduce((s, c) => s + c.acc, 0) / corners.length;
    const unc = areaUncertainty(result.perimeter, meanAcc);
    alsoEl.textContent = `= ${others.map((u) => fmtArea(result.area, u)).join('  ·  ')}`;
    perimEl.append(
      h('span', null, `Perimeter ${fmtPerimeter(result.perimeter)} · ${result.n} corners`),
      unc > 0 ? h('span', { class: 'fa-unc' }, ` · give or take about ${fmtArea(unc, unitId)} (the GPS wobble, ${fmtAcc(Math.round(meanAcc))} a corner — a rough guide)`) : '',
    );
  };
  const summaryText = () => {
    const lines = [`Field area (measured by walking the boundary with GPS)`, ``];
    if (result.n >= 3) {
      lines.push(`Area: ${AREA_UNITS.map((u) => fmtArea(result.area, u.id)).join(' · ')}`);
      lines.push(`Perimeter: ${fmtPerimeter(result.perimeter)} · ${result.n} corners`);
    } else lines.push(`${result.n} corner(s) marked — mark at least three for an area.`);
    lines.push(``, `Corners (latitude, longitude, ± accuracy):`);
    corners.forEach((c, i) => lines.push(`${i + 1}. ${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}  ${fmtAcc(c.acc)}`));
    return lines.join('\n');
  };
  const render = () => {
    undoBtn.hidden = !corners.length;
    clearBtn.hidden = !corners.length && !walking;
    clear(listEl);
    corners.forEach((c, i) => {
      listEl.append(h('div', { class: 'fa-row' },
        h('div', { class: 'fa-num' }, String(i + 1)),
        h('div', { class: 'fa-coord muted' }, `${c.lat.toFixed(6)}, ${c.lon.toFixed(6)} · ${fmtAcc(c.acc)}`),
        button('Delete', () => { corners = corners.filter((x) => x.id !== c.id); recompute(); render(); }, { icon: 'Trash2', small: true }),
      ));
    });
    clear(copyRow);
    if (corners.length) copyRow.append(button('Copy the result', () => copy(summaryText()), { icon: 'Copy', small: true }));
    renderLive(); renderResult(); draw();
  };

  onLeave('fieldarea-watch', () => { if (watchId != null) navigator.geolocation.clearWatch(watchId); });

  root.append(
    card('Walk the boundary',
      h('div', { class: 'fa-btnrow' }, startBtn, markBtn, undoBtn, finishBtn, clearBtn),
      liveEl, statusEl),
    card('The field',
      canvas,
      h('div', { class: 'fa-resultwrap' },
        bigArea,
        h('label', { class: 'fa-unitrow' }, h('span', { class: 'muted small' }, 'Show in'), unitSel),
        alsoEl, perimEl),
      listEl, copyRow),
    note('Walk right round the edge of the field, stopping at each corner to tap “Mark this corner” — the phone marks where you stand. After three or more corners it works out the area (on the Earth’s true shape) and the perimeter. The more corners you mark along a curved or wonky edge, the truer the area. Accuracy depends on your phone’s GPS (a few metres in the open; worse near buildings or trees) — the give-or-take shown is a rough guide. Nothing is stored or sent.'),
  );
  render();

  return () => { if (watchId != null) navigator.geolocation.clearWatch(watchId); wake.dispose(); };
};

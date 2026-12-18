// Walk, Run & Ride Tracker (potentials #229) — mobile only. A walk, run, ride or trek recorded from the phone's GPS
// while the screen is on: distance, pace, each kilometre's split said aloud, moving time, the climb, the route drawn.
// "Follow it back" leads you the way you came by an arrow (the compass); a GPX can be loaded to follow or to race as a
// ghost runner. Saved as GPX, KML or CSV, and a day's trips as Excel. The smoothing and tallies are in src/lib/track.ts;
// the distances/bearings are geo.wasm's (g_inverse). Nothing is stored or sent — export a file to keep a trip.
import { h, card, button, note, clear, errMsg, select, shareOrDownload, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { sheetEngine } from '../wasm/sheet';
import { headingOf } from '../lib/sensors';
import { arrowAngle, compassPoint, fmtDistance } from '../lib/backspot';
import {
  newTrack, addTrackFix, summary, followBack, ghostDelta, parseGpxTrack,
  trackGpx, trackKml, trackCsv, tripsSheetRows, fmtPace, fmtClimb, fmtDist, fmtDur, splitSpeech,
  type TrackState, type TrackPoint, type Trip, type Split,
} from '../lib/track';
import './track.css';

function screenAngle(): number {
  const w = (window as any).orientation, a = typeof w === 'number' ? w : (screen.orientation?.angle ?? 0);
  return ((a % 360) + 360) % 360;
}
async function motionPermission(): Promise<boolean> {
  const D: any = (window as any).DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
  return true;
}
function say(text: string) {
  try { const u = new SpeechSynthesisUtterance(text); u.rate = 1; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch { /* no speech */ }
}
const ACTIVITIES: [string, string][] = [['Walk', 'Walk'], ['Run', 'Run'], ['Ride', 'Ride'], ['Trek', 'Trek']];
const safeName = (s: string) => (s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'activity');

export const mount: Mount = (root) => {
  let geo: Geo | null = null;
  let st: TrackState = newTrack();
  let here: { lat: number; lon: number; acc: number } | null = null;
  let heading: number | null = null;
  let watchId: number | null = null;
  let recording = false, paused = false;
  let activity = 'Walk';
  let sayAloud = true;
  let followingBack = false, orientOn = false, warnTimer = 0;
  let ref: TrackPoint[] | null = null; let refName = '';
  const trips: Trip[] = [];
  const startT = Date.now();
  const wake = screenOn();
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  const loadGeo = async () => (geo ||= await geoEngine());
  const dist = (a: number, b: number, c: number, d: number) => (geo ? geo.inverse(a, b, c, d).metres : 0);
  const bearing = (a: number, b: number, c: number, d: number) => (geo ? geo.inverse(a, b, c, d).bearing : 0);

  // feature detection (the owner's standing rule)
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Walk, Run & Ride Tracker',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs to record a route. Nearly every phone has GPS: open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => { wake.dispose(); };
  }

  // ---- record controls + live metrics ----
  const actSel = select(ACTIVITIES, activity, (v) => { activity = v; }, 'Activity');
  const startBtn = button('Start', () => start(), { variant: 'primary', icon: 'Play' });
  const pauseBtn = button('Pause', () => pause(), { icon: 'Pause' });
  const resumeBtn = button('Resume', () => resume(), { variant: 'primary', icon: 'Play' });
  const stopBtn = button('Stop', () => stop(), { icon: 'Square' });
  pauseBtn.hidden = true; resumeBtn.hidden = true; stopBtn.hidden = true;
  const liveStatus = h('div', { class: 'tk-status', role: 'status', 'aria-live': 'polite' });
  const bigDist = h('div', { class: 'tk-bigdist' }, '0 m');
  const metrics = h('div', { class: 'tk-metrics' });

  // ---- route canvas + follow-back ----
  const canvas = h('canvas', { class: 'tk-canvas', width: '600', height: '380', role: 'img', 'aria-label': 'The route recorded so far' }) as HTMLCanvasElement;
  const arrow = h('div', { class: 'tk-arrow', 'aria-hidden': 'true' }, h('div', { class: 'tk-arrow-head' }));
  const backLine = h('div', { class: 'tk-backline', role: 'status', 'aria-live': 'polite' });
  const followBtn = button('Follow it back', () => toggleFollow(), { icon: 'CornerUpLeft', small: true });
  const compassNote = h('div', { class: 'tk-compassnote muted' });
  const routeWrap = h('div', { class: 'tk-routewrap' }, canvas, arrow);
  arrow.style.visibility = 'hidden';

  // ---- splits ----
  const sayToggle = h('input', { type: 'checkbox', class: 'tk-saytoggle' }) as HTMLInputElement;
  sayToggle.checked = sayAloud;
  sayToggle.onchange = () => { sayAloud = sayToggle.checked; };
  const splitsEl = h('div', { class: 'tk-splits' });

  // ---- follow a route / ghost ----
  const gpxIn = h('input', { type: 'file', accept: '.gpx,application/gpx+xml,text/xml', class: 'tk-gpxin' }) as HTMLInputElement;
  const gpxStatus = h('div', { class: 'tk-gpxstatus muted' });
  const ghostLine = h('div', { class: 'tk-ghost', role: 'status', 'aria-live': 'polite' });
  gpxIn.onchange = async () => { const f = gpxIn.files?.[0]; if (f) await loadGpx(f); gpxIn.value = ''; };

  // ---- save & export ----
  const exportRow = h('div', { class: 'tk-exports' });
  const tripsEl = h('div', { class: 'tk-trips' });

  // ---- geolocation ----
  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    here = { lat: c.latitude, lon: c.longitude, acc: c.accuracy ?? NaN };
    if (liveStatus.querySelector('.note-warn, .note-err')) clear(liveStatus); // a fix arrived: the warning is stale
    if (recording && !paused && geo) {
      const r = addTrackFix(st, { lat: c.latitude, lon: c.longitude, alt: c.altitude ?? null, acc: c.accuracy ?? null, t: pos.timestamp || Date.now() }, dist);
      st = r.state;
      for (const sp of r.newSplits) { addSplit(sp); if (sayAloud) say(splitSpeech(sp)); }
    }
    renderLive(); draw();
  };
  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      stop();
      clear(liveStatus).append(note('Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then Start again.', 'err'));
      return;
    }
    if (here) return; // transient once a fix has arrived
    clear(liveStatus).append(note(e.code === e.POSITION_UNAVAILABLE ? 'No GPS fix yet — go outside with a clear view of the sky. Keep trying…' : 'The GPS is taking a while — still trying…', 'warn'));
  };
  const startWatch = async () => {
    if (watchId != null) return true;
    try { await loadGeo(); } catch (e) { clear(liveStatus).append(note(`The maths engine could not be fetched: ${errMsg(e)}. Try again.`, 'err')); return false; }
    watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    wake.on();
    return true;
  };
  const stopWatch = () => { if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; } wake.off(); };

  // ---- the compass (for Follow it back) ----
  const onOrient = (e: any) => {
    let hd: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360;
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    if (hd == null) return;
    heading = hd; clearTimeout(warnTimer); clear(compassNote); renderBack();
  };
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { compassNote.textContent = 'No compass (motion access was denied) — the direction in words still guides you.'; return; }
    addEventListener(evName, onOrient); orientOn = true;
    warnTimer = window.setTimeout(() => { if (heading == null) compassNote.textContent = 'No compass on this phone — the direction in words still guides you.'; }, 1600);
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  // ---- recording lifecycle ----
  const start = async () => {
    if (recording) return;
    st = newTrack(); clear(splitsEl); clear(ghostLine);
    recording = true; paused = false; here = null;
    clear(liveStatus);
    if (!(await startWatch())) { recording = false; return; }
    liveStatus.append(note('Finding the GPS… start moving; your route is recorded.', 'info'));
    renderControls(); renderLive();
  };
  const pause = () => { if (!recording || paused) return; paused = true; stopWatch(); renderControls(); renderLive(); };
  const resume = async () => { if (!recording || !paused) return; paused = false; if (!(await startWatch())) { paused = true; return; } renderControls(); renderLive(); };
  const stop = () => {
    if (!recording) { stopWatch(); return; }
    recording = false; paused = false; stopWatch();
    renderControls(); renderLive();
  };

  // ---- follow it back ----
  const toggleFollow = () => {
    followingBack = !followingBack;
    followBtn.classList.toggle('on', followingBack);
    followBtn.setLabel(followingBack ? 'Stop following back' : 'Follow it back');
    if (followingBack) { void startWatch(); void startOrient(); } else { if (!recording) stopWatch(); stopOrient(); arrow.style.visibility = 'hidden'; }
    renderBack();
  };
  const renderBack = () => {
    clear(backLine);
    if (!followingBack) { arrow.style.visibility = 'hidden'; clear(compassNote); return; }
    if (!here || !geo || st.points.length < 2) { arrow.style.visibility = 'hidden'; backLine.textContent = 'Finding you on the route…'; return; }
    const b = followBack(st.points, here.lat, here.lon, dist, bearing);
    if (!b) { arrow.style.visibility = 'hidden'; backLine.textContent = 'Record a little first.'; return; }
    if (b.atStart) { arrow.style.visibility = 'hidden'; backLine.textContent = 'You’re back at the start.'; return; }
    const pt = compassPoint(b.bearing);
    backLine.textContent = `${fmtDistance(b.remainingM)} back to the start · ${heading != null ? `${pt} — turn until the arrow points up` : `head ${pt} (${Math.round(b.bearing)}°)`}`;
    if (heading != null) { arrow.style.visibility = 'visible'; arrow.style.transform = `rotate(${arrowAngle(b.bearing, heading)}deg)`; } else arrow.style.visibility = 'hidden';
  };

  // ---- GPX to follow / ghost ----
  const loadGpx = async (f: File) => {
    try {
      const text = await f.text();
      const pts = parseGpxTrack(text);
      if (pts.length < 2) { clear(gpxStatus).append(note('That GPX has no track to follow (no track points found).', 'warn')); return; }
      ref = pts; refName = f.name.replace(/\.gpx$/i, '');
      gpxStatus.textContent = `Following “${refName}” (${pts.length} points${pts[pts.length - 1].t > pts[0].t ? `, ${fmtDur(pts[pts.length - 1].t - pts[0].t)}` : ''}). While you record, the ghost runner shows below.`;
      draw();
    } catch (e) { clear(gpxStatus).append(note(`Could not read the GPX: ${errMsg(e)}.`, 'err')); }
  };

  // ---- draw the route ----
  const draw = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = canvas.clientWidth || 600, ch = canvas.clientHeight || 380;
    if (canvas.width !== Math.round(cw * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(root);
    const col = (n: string, f: string) => (css.getPropertyValue(n).trim() || f);
    ctx.clearRect(0, 0, cw, ch);
    const route = st.points.map((p) => ({ lat: p.lat, lon: p.lon }));
    const refPts = ref ? ref.map((p) => ({ lat: p.lat, lon: p.lon })) : [];
    const all = [...route, ...refPts, ...(here ? [{ lat: here.lat, lon: here.lon }] : [])];
    if (all.length < 2) {
      ctx.fillStyle = col('--muted', '#888'); ctx.font = '14px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(recording ? 'Recording… your route will appear here' : 'Tap Start and move to record a route', cw / 2, ch / 2);
      return;
    }
    const lat0 = all.reduce((s, p) => s + p.lat, 0) / all.length;
    const mLon = 111320 * Math.cos(lat0 * Math.PI / 180);
    const xy = (p: { lat: number; lon: number }) => ({ x: (p.lon - all[0].lon) * mLon, y: (p.lat - all[0].lat) * 111320 });
    const pts = all.map(xy);
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const pad = 30, spanX = Math.max(1, maxX - minX), spanY = Math.max(1, maxY - minY);
    const sc = Math.min((cw - 2 * pad) / spanX, (ch - 2 * pad) / spanY);
    const px = (p: { x: number; y: number }) => ({ x: pad + (p.x - minX) * sc + (cw - 2 * pad - spanX * sc) / 2, y: ch - pad - (p.y - minY) * sc - (ch - 2 * pad - spanY * sc) / 2 });
    const line = (ps: { lat: number; lon: number }[], color: string, w: number, dash: number[]) => {
      if (ps.length < 2) return;
      ctx.beginPath(); ps.map(xy).map(px).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash); ctx.lineJoin = 'round'; ctx.stroke(); ctx.setLineDash([]);
    };
    if (refPts.length) line(refPts, col('--muted', '#888'), 2, [5, 4]); // the loaded route, faint and dashed
    line(route, col('--accent', '#3b82f6'), 3, []);
    if (route.length) { // the start (green) and the current position (a ring)
      const s = px(xy(route[0]));
      ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, 2 * Math.PI); ctx.fillStyle = col('--ok', '#16a34a'); ctx.fill();
    }
    if (here) {
      const p = px(xy({ lat: here.lat, lon: here.lon }));
      ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, 2 * Math.PI); ctx.fillStyle = col('--accent', '#3b82f6'); ctx.fill();
      ctx.strokeStyle = col('--surface-2', '#fff'); ctx.lineWidth = 2; ctx.stroke();
    }
  };

  // ---- render ----
  const renderControls = () => {
    startBtn.hidden = recording;
    pauseBtn.hidden = !recording || paused;
    resumeBtn.hidden = !recording || !paused;
    stopBtn.hidden = !recording;
    (actSel as HTMLSelectElement).disabled = recording;
    renderExports();
  };
  const metric = (label: string, value: string) => h('div', { class: 'tk-metric' }, h('div', { class: 'tk-mval' }, value), h('div', { class: 'tk-mlabel muted' }, label));
  const renderLive = () => {
    const s = summary(st);
    bigDist.textContent = fmtDist(s.distM);
    clear(metrics).append(
      metric('Pace', `${fmtPace(s.paceMsPerKm)} /km`),
      metric('Moving time', fmtDur(s.movingMs)),
      metric('Elapsed', fmtDur(s.elapsedMs)),
      metric('Avg speed', `${(s.avgMps * 3.6).toFixed(1)} km/h`),
      metric('Climb', fmtClimb(s.climbM)),
    );
    if (recording && !paused) {
      if (!liveStatus.querySelector('.note')) liveStatus.textContent = here
        ? `GPS ± ${isFinite(here.acc) ? Math.round(here.acc) : '?'} m${here.acc > 25 ? ' — move into the open for a better fix' : ''} · recording your ${activity.toLowerCase()}.`
        : 'Finding the GPS…';
    } else if (paused) liveStatus.textContent = 'Paused. Tap Resume to carry on.';
    else if (!recording && st.points.length) liveStatus.textContent = `${activity} stopped — ${fmtDist(s.distM)} in ${fmtDur(s.movingMs)}. Save or export it below.`;
    if (ref && recording) renderGhost(s.elapsedMs, s.distM);
    renderBack();
  };
  const addSplit = (sp: Split) => {
    splitsEl.prepend(h('div', { class: 'tk-split' },
      h('span', { class: 'tk-splitkm' }, `km ${sp.km}`),
      h('span', { class: 'tk-splitpace' }, `${fmtPace(sp.paceMsPerKm)} /km`),
      h('span', { class: 'tk-splittime muted' }, fmtDur(sp.elapsedMs))));
  };
  const renderGhost = (elapsedMs: number, myDistM: number) => {
    if (!ref) { clear(ghostLine); return; }
    const g = ghostDelta(ref, elapsedMs, myDistM, dist);
    if (!g) { ghostLine.textContent = 'The loaded route has no times — it shows as a line to follow, but there is no ghost to race.'; return; }
    const ahead = g.aheadM >= 0;
    ghostLine.textContent = Math.abs(g.aheadM) < 5
      ? 'Level with the ghost runner.'
      : `${ahead ? 'Ahead of' : 'Behind'} the ghost by ${fmtDistance(Math.abs(g.aheadM))} (${Math.abs(Math.round(g.aheadSec))} s).`;
    ghostLine.classList.toggle('behind', !ahead);
  };

  // ---- save & export ----
  const fileBase = () => `${safeName(activity)}-${new Date(st.startT ?? startT).toISOString().slice(0, 10)}`;
  const renderExports = () => {
    clear(exportRow);
    const has = st.points.length >= 2;
    const saveBtn = button('Save this trip', () => saveTrip(), { icon: 'Save', small: true, disabled: has && !recording ? false : true });
    exportRow.append(saveBtn);
    const exp = (label: string, make: () => string, ext: string, mime: string) =>
      button(label, () => shareOrDownload(new Blob([make()], { type: mime }), `${fileBase()}.${ext}`), { small: true, disabled: !has });
    exportRow.append(
      exp('GPX', () => trackGpx(st.points, activity), 'gpx', 'application/gpx+xml'),
      exp('KML', () => trackKml(st.points, activity), 'kml', 'application/vnd.google-earth.kml+xml'),
      exp('CSV', () => trackCsv(st.points), 'csv', 'text/csv'),
    );
  };
  const saveTrip = () => {
    if (st.points.length < 2) return;
    const s = summary(st);
    trips.unshift({ name: `${activity} ${new Date(st.startT ?? Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, type: activity, distM: s.distM, movingMs: s.movingMs, elapsedMs: s.elapsedMs, climbM: s.climbM, startT: st.startT ?? Date.now() });
    renderTrips();
  };
  const renderTrips = () => {
    clear(tripsEl);
    if (!trips.length) { tripsEl.append(h('div', { class: 'muted small' }, 'Saved trips appear here. Save a few, then export the day as Excel for a travel claim.')); return; }
    trips.forEach((t) => tripsEl.append(h('div', { class: 'tk-trip' },
      h('span', null, t.name), h('span', { class: 'muted' }, `${fmtDist(t.distM)} · ${fmtDur(t.movingMs)} · ${fmtPace(t.distM > 0 ? t.movingMs / (t.distM / 1000) : 0)} /km`))));
    tripsEl.append(button('Today’s trips → Excel', () => exportTrips(), { icon: 'Sheet', small: true }));
  };
  const exportTrips = async () => {
    try {
      const sh = await sheetEngine();
      const bytes = sh.xlsx({ sheets: [{ name: 'Trips', rows: tripsSheetRows(trips) as any }] }, { header: true });
      await shareOrDownload(new Blob([bytes as any], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `trips-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e) { clear(tripsEl).append(note(`Could not make the Excel file: ${errMsg(e)}.`, 'err')); renderTrips(); }
  };

  onLeave('track-watch', () => { stopWatch(); stopOrient(); });

  root.append(
    card('Record',
      h('div', { class: 'tk-recrow' }, h('label', { class: 'tk-actlabel' }, h('span', { class: 'muted small' }, 'Activity'), actSel), startBtn, pauseBtn, resumeBtn, stopBtn),
      bigDist, metrics, liveStatus),
    card('Your route', routeWrap, h('div', { class: 'tk-backrow' }, followBtn), backLine, compassNote),
    card('Kilometre splits', h('label', { class: 'tk-saylabel' }, sayToggle, h('span', null, 'Say each kilometre aloud')), splitsEl),
    card('Follow a route · ghost runner',
      note('Load a GPX (an earlier run, or a route someone shared) to follow its line — and, if it has times, race it: the “ghost runner” shows whether you are ahead or behind as you record.'),
      h('label', { class: 'tk-gpxlabel' }, h('span', { class: 'muted small' }, 'Load a GPX'), gpxIn), gpxStatus, ghostLine),
    card('Save & export', exportRow, tripsEl),
    note('Tap Start and keep the phone on you; your route is recorded from the GPS while the screen stays on. Distance, pace, moving time and climb are worked out on the device — accuracy depends on your phone’s GPS (a few metres in the open; worse among tall buildings or trees). Nothing is stored or sent: export a GPX, KML or CSV, or save the day’s trips as Excel, to keep them.'),
  );
  renderControls(); renderLive(); renderTrips(); draw();

  return () => { stopWatch(); stopOrient(); wake.dispose(); };
};

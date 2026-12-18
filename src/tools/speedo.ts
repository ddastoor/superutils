// GPS Speedometer & Trip Meter (potentials #162) — mobile only (the phone's GPS, while you move with it). The speed
// comes from the phone's Geolocation API (its doppler where it gives one, else the ground it covered over the time);
// the trip meter adds up the ground, the top speed and the moving time. Everything is on the device; nothing is sent.
import { h, card, button, segmented, toggle, note, clear, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { newTrip, addFix, avgMovingMps, fmtSpeed, fmtDist, fmtDur, type TripState, type Fix } from '../lib/speedo';
import './speedo.css';

export const mount: Mount = (root) => {
  let unit: 'kmh' | 'mph' = 'kmh';
  let mirror = false;
  let watchId: number | null = null;
  let trip: TripState = newTrip();
  let lastAcc: number | null = null;
  let shownMps = 0;
  const wake = screenOn();

  // ---- the readout ----
  const bigValue = h('div', { class: 'sp-big' }, '—');
  const bigUnit = h('div', { class: 'sp-unit' }, 'km/h');
  const other = h('div', { class: 'sp-other muted' }, '');
  const panel = h('div', { class: 'sp-panel' }, bigValue, bigUnit, other);

  const stTrip = h('span', null, '0 m');
  const stTop = h('span', null, '0');
  const stMoving = h('span', null, '0 s');
  const stAvg = h('span', null, '0');
  const stats = h('div', { class: 'sp-stats' },
    h('div', { class: 'sp-stat' }, h('span', { class: 'sp-k' }, 'Distance'), stTrip),
    h('div', { class: 'sp-stat' }, h('span', { class: 'sp-k' }, 'Top speed'), stTop),
    h('div', { class: 'sp-stat' }, h('span', { class: 'sp-k' }, 'Moving time'), stMoving),
    h('div', { class: 'sp-stat' }, h('span', { class: 'sp-k' }, 'Avg moving'), stAvg),
  );

  const status = h('div', { class: 'sp-status', role: 'status', 'aria-live': 'polite' });
  const accLine = h('div', { class: 'sp-acc muted' }, '');

  const unitWord = () => (unit === 'kmh' ? 'km/h' : 'mph');
  const otherUnit = (): 'kmh' | 'mph' => (unit === 'kmh' ? 'mph' : 'kmh');
  const otherWord = () => (unit === 'kmh' ? 'mph' : 'km/h');

  const draw = () => {
    bigUnit.textContent = unitWord();
    bigValue.textContent = watchId == null && trip.points === 0 ? '—' : fmtSpeed(shownMps, unit);
    other.textContent = watchId == null && trip.points === 0 ? '' : `${fmtSpeed(shownMps, otherUnit())} ${otherWord()}`;
    stTrip.textContent = fmtDist(trip.distM);
    stTop.textContent = `${fmtSpeed(trip.topMps, unit)} ${unitWord()}`;
    stMoving.textContent = fmtDur(trip.movingMs);
    stAvg.textContent = `${fmtSpeed(avgMovingMps(trip), unit)} ${unitWord()}`;
    panel.classList.toggle('sp-mirror', mirror);
  };

  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    const fix: Fix = { lat: c.latitude, lon: c.longitude, t: pos.timestamp, speed: c.speed, accuracy: c.accuracy };
    const r = addFix(trip, fix);
    trip = r.state;
    shownMps = r.speedMps;
    lastAcc = c.accuracy ?? null;
    clear(status);
    accLine.textContent = lastAcc != null && isFinite(lastAcc) ? `GPS accuracy: ± ${Math.round(lastAcc)} m${lastAcc > 30 ? ' — move into the open for a sharper fix' : ''}` : '';
    draw();
  };

  const onErr = (e: GeolocationPositionError) => {
    clear(status);
    let msg: string;
    if (e.code === e.PERMISSION_DENIED) msg = 'Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then press Start again.';
    else if (e.code === e.POSITION_UNAVAILABLE) msg = 'No GPS fix yet — go outside with a clear view of the sky. Keep trying…';
    else if (e.code === e.TIMEOUT) msg = 'The GPS is taking a while — still trying…';
    else msg = e.message || 'Location is not available.';
    status.append(note(msg, e.code === e.PERMISSION_DENIED ? 'err' : 'warn'));
  };

  const start = () => {
    if (watchId != null) return;
    clear(status);
    status.append(note('Finding the GPS… go outside for the best signal.', 'info'));
    try {
      watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch (e) {
      clear(status).append(note('Could not start location on this device.', 'err'));
      return;
    }
    wake.on();
    startBtn.hidden = true; stopBtn.hidden = false;
    draw();
  };

  const stop = () => {
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    wake.off();
    shownMps = 0;
    startBtn.hidden = false; stopBtn.hidden = true;
    clear(status);
    draw();
  };

  const reset = () => {
    trip = newTrip();
    shownMps = 0;
    draw();
  };

  const startBtn = button('Start', start, { variant: 'primary', icon: 'Play' });
  const stopBtn = button('Stop', stop, { icon: 'Square' });
  stopBtn.hidden = true;
  const resetBtn = button('Reset trip', reset, { icon: 'RotateCcw', small: true });

  const unitSeg = segmented<'kmh' | 'mph'>([['kmh', 'km/h'], ['mph', 'mph']], unit, (v) => { unit = v; draw(); });
  const mirrorTog = toggle('Mirror (for a windscreen HUD)', false, (v) => { mirror = v; draw(); });

  onLeave('speedo-watch', stop);

  // Feature detection (the owner's standing rule): no Geolocation on this device → say so plainly.
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('GPS Speedometer & Trip Meter',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs. Nearly every phone has GPS: open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => wake.dispose();
  }

  root.append(
    card(null,
      panel,
      h('div', { class: 'sp-controls' }, startBtn, stopBtn, resetBtn),
      h('div', { class: 'sp-opts' }, unitSeg, mirrorTog),
      accLine,
      status,
    ),
    card('Trip', stats),
    note('Point the phone at the sky and move with it. The speed is the GPS’s own where it gives one, else worked out from the ground you cover. A vehicle speedometer: a slow walk with a weak fix may be under-counted. Keep your eyes on the road — Mirror flips the display for a windscreen reflection.'),
  );
  draw();

  return () => { stop(); wake.dispose(); };
};

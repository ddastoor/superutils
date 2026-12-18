// Location Test (potentials #246) — how good the device's location is right now: the accuracy as it settles, each fix
// as a dot round the fixes' own centre, the time to the first fix, whether it is precise or only approximate (and where
// to switch precise on), and the speed, heading and height as reported. Geolocation only; nothing is sent. PC + mobile
// (a computer geolocates by Wi-Fi/IP — a useful check too; speed and heading then read "—", which is itself an answer).
import { h, card, button, note, clear, copy, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import {
  project, summarise, ringStep, accClass, accWords,
  fmtAcc, fmtMetres, fmtCoord, fmtSpeed, fmtHeading, fmtAlt, fmtTtff,
  type LocFix,
} from '../lib/loctest';
import './loctest.css';

export const mount: Mount = (root) => {
  let watchId: number | null = null;
  let fixes: LocFix[] = [];
  let startT = 0;
  let ttffMs: number | null = null;
  const wake = screenOn();
  const MAX = 120; // dots kept for the scatter

  // ---- readout ----
  const bigAcc = h('div', { class: 'lt-big' }, '—');
  const classLine = h('div', { class: 'lt-class' }, '');
  const panel = h('div', { class: 'lt-panel' }, bigAcc, classLine);

  const canvas = h('canvas', { class: 'lt-canvas', 'aria-hidden': 'true' }) as HTMLCanvasElement;
  const scaleLine = h('div', { class: 'lt-scale muted' }, '');

  const kv = (k: string) => { const v = h('span', { class: 'lt-v' }, '—'); return { row: h('div', { class: 'lt-kv' }, h('span', { class: 'lt-k' }, k), v), v }; };
  const rTtff = kv('Time to first fix');
  const rFixes = kv('Fixes');
  const rBest = kv('Best accuracy');
  const rSpread = kv('Jumps around by');
  const rCoord = kv('Coordinates');
  const rAlt = kv('Height');
  const rSpeed = kv('Speed');
  const rHead = kv('Heading');
  const grid = h('div', { class: 'lt-grid' }, rTtff.row, rFixes.row, rBest.row, rSpread.row, rCoord.row, rAlt.row, rSpeed.row, rHead.row);

  const status = h('div', { class: 'lt-status', role: 'status', 'aria-live': 'polite' });
  const hint = h('div', { class: 'lt-hint' });

  const copyBtn = button('Copy location', () => doCopy(), { icon: 'Copy', small: true });
  copyBtn.hidden = true;

  // ---- the scatter: each fix a dot round the centre, a translucent ring at the current accuracy, scale rings ----
  const draw = () => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cssW = canvas.clientWidth || 260;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const px = Math.round(cssW * dpr);
    if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
    const S = canvas.width;
    const cs = getComputedStyle(document.documentElement);
    const col = (n: string, fb: string) => cs.getPropertyValue(n).trim() || fb;
    const accent = col('--accent', '#2563eb'), ink = col('--text', '#1a1a1a'), muted = col('--muted', '#5d6676'), line = col('--border', '#d8dce3');
    ctx.clearRect(0, 0, S, S);
    const s = summarise(fixes);
    const cx = S / 2, cy = S / 2, pad = 10 * dpr;
    const maxR = Math.max(s ? Math.max(s.spreadM, s.lastAcc) : 0, 2); // metres that must fit
    const fit = maxR * 1.15;
    const scale = (S / 2 - pad) / fit; // px per metre
    const step = ringStep(fit);
    // scale rings
    ctx.strokeStyle = line; ctx.fillStyle = muted; ctx.lineWidth = 1 * dpr;
    ctx.font = `${11 * dpr}px system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    for (let r = step; r * scale <= S / 2 - pad + 0.5; r += step) {
      ctx.beginPath(); ctx.arc(cx, cy, r * scale, 0, Math.PI * 2); ctx.stroke();
      ctx.fillText(`${r < 1000 ? r : r / 1000 + 'k'} m`, cx + 3 * dpr, cy - r * scale - 2 * dpr);
    }
    scaleLine.textContent = s ? `Each ring is ${fmtMetres(step)}.` : '';
    if (s) {
      // the current accuracy ring (translucent accent)
      ctx.beginPath(); ctx.arc(cx, cy, s.lastAcc * scale, 0, Math.PI * 2);
      ctx.fillStyle = accent + '22'; ctx.fill();
      ctx.strokeStyle = accent; ctx.lineWidth = 1.5 * dpr; ctx.stroke();
      // dots: older faint, the latest bright
      for (let i = 0; i < fixes.length; i++) {
        const p = project(fixes[i].lat, fixes[i].lon, s.centreLat, s.centreLon);
        const x = cx + p.east * scale, y = cy - p.north * scale;
        const latest = i === fixes.length - 1;
        ctx.beginPath(); ctx.arc(x, y, (latest ? 4 : 2.2) * dpr, 0, Math.PI * 2);
        ctx.fillStyle = latest ? accent : muted; ctx.globalAlpha = latest ? 1 : 0.35 + 0.4 * (i / fixes.length);
        ctx.fill(); ctx.globalAlpha = 1;
      }
    }
    // centre crosshair
    ctx.strokeStyle = ink; ctx.lineWidth = 1 * dpr; ctx.globalAlpha = 0.5;
    ctx.beginPath(); ctx.moveTo(cx - 6 * dpr, cy); ctx.lineTo(cx + 6 * dpr, cy); ctx.moveTo(cx, cy - 6 * dpr); ctx.lineTo(cx, cy + 6 * dpr); ctx.stroke();
    ctx.globalAlpha = 1;
  };

  const render = () => {
    const s = summarise(fixes);
    const last = fixes[fixes.length - 1];
    bigAcc.textContent = s ? fmtAcc(s.lastAcc) : (watchId != null ? '…' : '—');
    if (s) {
      const c = accClass(s.lastAcc);
      classLine.textContent = accWords(c);
      classLine.className = `lt-class lt-${c}`;
    } else { classLine.textContent = watchId != null ? 'Finding the GPS…' : ''; classLine.className = 'lt-class'; }
    rTtff.v.textContent = fmtTtff(ttffMs);
    rFixes.v.textContent = s ? String(s.n) : '—';
    rBest.v.textContent = s ? fmtAcc(s.bestAcc) : '—';
    rSpread.v.textContent = s ? fmtMetres(s.spreadM) : '—';
    rCoord.v.textContent = last ? fmtCoord(last.lat, last.lon) : '—';
    rAlt.v.textContent = last ? fmtAlt(last.alt, last.altAcc) : '—';
    rSpeed.v.textContent = last ? fmtSpeed(last.speed) : '—';
    rHead.v.textContent = last ? fmtHeading(last.heading) : '—';
    copyBtn.hidden = !last;
    // the precise-location hint when the fix is only approximate
    clear(hint);
    if (s && (accClass(s.lastAcc) === 'approximate' || accClass(s.lastAcc) === 'rough')) {
      hint.append(note('Only a rough location? Switch precise location on: iPhone — Settings → Privacy & Security → Location Services → your browser → Precise Location. Android — Settings → Location → Location services → Google Location Accuracy on, and allow “Precise” for the browser. Then go outside with a clear view of the sky.', 'warn'));
    }
    draw();
  };

  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    const fix: LocFix = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, t: pos.timestamp, alt: c.altitude, altAcc: c.altitudeAccuracy, speed: c.speed, heading: c.heading };
    if (ttffMs == null) ttffMs = Math.max(0, Date.now() - startT); // wall time from Start to the first fix landing
    fixes.push(fix);
    if (fixes.length > MAX) fixes = fixes.slice(-MAX);
    if (status.querySelector('.note-warn, .note-err')) clear(status);
    render();
  };
  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      stop();
      clear(status).append(note('Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then press Start again.', 'err'));
      return;
    }
    if (fixes.length) return; // transient once a fix has arrived (the OS re-fixing)
    clear(status).append(note(e.code === e.POSITION_UNAVAILABLE ? 'No fix yet — go outside with a clear view of the sky. Keep trying…' : 'The location is taking a while — still trying…', 'warn'));
  };

  const start = () => {
    if (watchId != null) return;
    fixes = []; ttffMs = null; startT = Date.now(); // pos.timestamp is an epoch time, so measure TTFF against the same clock
    clear(status).append(note('Finding your location…', 'info'));
    try {
      watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch {
      clear(status).append(note('Could not start location on this device.', 'err'));
      return;
    }
    wake.on();
    startBtn.hidden = true; stopBtn.hidden = false;
    render();
  };
  const stop = () => {
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    wake.off();
    startBtn.hidden = false; stopBtn.hidden = true;
  };
  const restart = () => { stop(); start(); };

  const doCopy = async () => {
    const last = fixes[fixes.length - 1];
    if (!last) return;
    try { await copy(fmtCoord(last.lat, last.lon)); clear(status).append(note('Coordinates copied.', 'ok')); }
    catch { clear(status).append(note(fmtCoord(last.lat, last.lon), 'info')); }
  };

  const startBtn = button('Start', start, { variant: 'primary', icon: 'Play' });
  const stopBtn = button('Stop', stop, { icon: 'Square' });
  stopBtn.hidden = true;
  const againBtn = button('Start over', restart, { icon: 'RotateCcw', small: true });

  onLeave('loctest-watch', stop);
  const onResize = () => draw();
  addEventListener('resize', onResize);

  // feature detection (the owner's standing rule)
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Location Test',
      note('Sorry — this device doesn’t support location, which this app needs. Open it on a phone (Android Chrome or iPhone Safari) with Location switched on, or on a computer whose browser allows location.', 'warn')));
    return () => { wake.dispose(); removeEventListener('resize', onResize); };
  }

  root.append(
    card(null,
      panel,
      canvas,
      scaleLine,
      h('div', { class: 'lt-controls' }, startBtn, stopBtn, againBtn, copyBtn),
      status,
    ),
    card('What the device reports', grid),
    hint,
    note('Each dot is one fix; they cluster round their own centre and the blue ring is the current accuracy. Watch it tighten as the GPS settles. A computer or an indoor phone locates by Wi-Fi and cell towers (a wide, rough circle); go outside for a GPS fix a few metres wide. Nothing is stored or sent.'),
  );
  render();

  return () => { stop(); wake.dispose(); removeEventListener('resize', onResize); };
};

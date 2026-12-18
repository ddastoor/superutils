// Compass Darts (potentials #240) — mobile only. "Point to Tokyo!" — you turn the phone to aim and tap Drop; the dart
// lands at your heading and the game shows how many degrees off you were and how far the place is. The true bearing and
// distance are geo.wasm's (g_inverse); the targets, scoring and wording are in src/lib/compassdarts.ts. You play from a
// city of your choice (or your location). The earth's shape surprises — from Mumbai, New York lies north-north-west.
import { h, card, button, note, clear, select, errMsg, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { headingOf } from '../lib/sensors';
import {
  CITIES, pool, pickTargets, angularError, turnTo, score, rating, fmtKm, fmtBearing, turnWords,
  type Target, type Kind,
} from '../lib/compassdarts';
import './compassdarts.css';

function screenAngle(): number {
  const w = (window as any).orientation, a = typeof w === 'number' ? w : (screen.orientation?.angle ?? 0);
  return ((a % 360) + 360) % 360;
}
async function motionPermission(): Promise<boolean> {
  const D: any = (window as any).DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
  return true;
}

const ROUND = 5;

export const mount: Mount = (root) => {
  let geo: Geo | null = null;
  let from: Target = CITIES.find((c) => c.name === 'Mumbai')!;
  let kind: Kind = 'mixed';
  let targets: Target[] = [];
  let idx = 0, total = 0;
  let phase: 'setup' | 'aim' | 'result' | 'over' = 'setup';
  let heading: number | null = null;
  let tapAim: number | null = null;
  let orientOn = false, warnTimer = 0;
  let last: { target: Target; guess: number; truth: number; err: number; dist: number; points: number } | null = null;
  const wake = screenOn();
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  const loadGeo = async () => (geo ||= await geoEngine());
  const aim = (): number | null => (tapAim != null ? tapAim : heading);

  // ---- DOM ----
  const canvas = h('canvas', { class: 'cd-dial', role: 'img', 'aria-label': 'Compass dial' }) as HTMLCanvasElement;
  const prompt = h('div', { class: 'cd-prompt' });
  const sub = h('div', { class: 'cd-sub muted' });
  const feedback = h('div', { class: 'cd-feedback' });
  const scoreLine = h('div', { class: 'cd-score muted', role: 'status', 'aria-live': 'polite' });
  const compassNote = h('div', { class: 'cd-compassnote muted' });
  const status = h('div', { class: 'cd-status', role: 'status', 'aria-live': 'polite' });
  const controls = h('div', { class: 'cd-controls' });

  // ---- the dial ----
  const draw = () => {
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const cssW = canvas.clientWidth || 280;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const px = Math.round(cssW * dpr);
    if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
    const S = canvas.width, c = S / 2, r = S / 2 - 18 * dpr;
    const cs = getComputedStyle(document.documentElement);
    const col = (n: string, fb: string) => cs.getPropertyValue(n).trim() || fb;
    const accent = col('--accent', '#2563eb'), ink = col('--text', '#1a1a1a'), muted = col('--muted', '#5d6676'), line = col('--border', '#d8dce3'), ok = col('--ok', '#15803d');
    ctx.clearRect(0, 0, S, S);
    ctx.lineWidth = 1.5 * dpr; ctx.strokeStyle = line;
    ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();
    // ticks + N/E/S/W
    ctx.strokeStyle = line; ctx.fillStyle = muted; ctx.font = `${13 * dpr}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 30) {
      const a = (d - 90) * Math.PI / 180, inner = d % 90 === 0 ? r - 12 * dpr : r - 7 * dpr;
      ctx.beginPath(); ctx.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r); ctx.lineTo(c + Math.cos(a) * inner, c + Math.sin(a) * inner); ctx.stroke();
    }
    for (const [d, lab] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']] as const) {
      const a = (d - 90) * Math.PI / 180; ctx.fillStyle = d === 0 ? accent : muted;
      ctx.fillText(lab, c + Math.cos(a) * (r + 9 * dpr), c + Math.sin(a) * (r + 9 * dpr));
    }
    const needle = (deg: number, color: string, len: number, head: number) => {
      const a = (deg - 90) * Math.PI / 180;
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 3 * dpr;
      ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(c + Math.cos(a) * len, c + Math.sin(a) * len); ctx.stroke();
      ctx.beginPath(); ctx.arc(c + Math.cos(a) * len, c + Math.sin(a) * len, head, 0, Math.PI * 2); ctx.fill();
    };
    // your aim
    const av = aim();
    if (av != null) needle(av, accent, r - 10 * dpr, 5 * dpr);
    // after a drop: reveal the true bearing
    if (phase === 'result' && last) needle(last.truth, ok, r - 22 * dpr, 6 * dpr);
    // centre dot
    ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(c, c, 3 * dpr, 0, Math.PI * 2); ctx.fill();
  };

  const bearingOfTap = (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left - rect.width / 2, y = ev.clientY - rect.top - rect.height / 2;
    if (Math.hypot(x, y) < 6) return;
    tapAim = ((Math.atan2(x, -y) * 180 / Math.PI) + 360) % 360;
    draw();
  };
  canvas.addEventListener('pointerdown', (ev) => { if (phase === 'aim') { ev.preventDefault(); bearingOfTap(ev); } });

  // ---- compass ----
  const onOrient = (e: any) => {
    let hd: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360;
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    if (hd == null) return;
    const firstHeading = heading == null;
    heading = hd; clearTimeout(warnTimer); clear(compassNote);
    if (phase === 'aim') {
      if (firstHeading) sub.textContent = 'Turn to aim, then Drop the dart.'; // the hint was set before the compass woke
      if (tapAim == null) draw();
    }
  };
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { compassNote.textContent = 'No compass (motion access was denied) — tap the dial to aim instead.'; return; }
    addEventListener(evName, onOrient); orientOn = true;
    warnTimer = window.setTimeout(() => { if (heading == null) compassNote.textContent = 'No compass detected on this phone — tap the dial to aim instead.'; }, 1800);
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  // ---- game ----
  const startRound = async () => {
    try { await loadGeo(); } catch (e) { clear(status).append(note(`The maths engine could not be fetched: ${errMsg(e)}. Try again.`, 'err')); return; }
    targets = pickTargets(pool(kind), ROUND, Math.random, from.name);
    idx = 0; total = 0; last = null; phase = 'aim'; tapAim = null;
    clear(status);
    void startOrient();
    render();
  };
  const drop = () => {
    if (phase !== 'aim') return;
    const g = aim();
    if (g == null) { clear(status).append(note('Aim first — turn to point the phone, or tap the dial.', 'warn')); return; }
    const t = targets[idx];
    const inv = geo!.inverse(from.lat, from.lon, t.lat, t.lon);
    const err = angularError(g, inv.bearing);
    const pts = score(err);
    total += pts;
    last = { target: t, guess: g, truth: inv.bearing, err, dist: inv.metres, points: pts };
    phase = 'result';
    render();
  };
  const next = () => {
    tapAim = null;
    if (idx + 1 >= targets.length) { phase = 'over'; } else { idx++; phase = 'aim'; }
    render();
  };

  // ---- controls ----
  const useLocBtn = button('Use my location', () => {
    clear(status).append(note('Finding your location…', 'info'));
    navigator.geolocation?.getCurrentPosition(
      (p) => { from = { name: 'your location', lat: p.coords.latitude, lon: p.coords.longitude, kind: 'city' }; clear(status).append(note('Playing from your location.', 'ok')); render(); },
      (e) => clear(status).append(note(e.code === e.PERMISSION_DENIED ? 'Location was denied — pick a city to play from instead.' : 'No location yet — pick a city to play from.', 'warn')),
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
    );
  }, { icon: 'LocateFixed', small: true });

  const render = () => {
    clear(controls); clear(feedback);
    if (phase === 'setup') {
      prompt.textContent = 'Compass Darts';
      sub.textContent = 'Point the phone at a place on the other side of the world — and see how the globe fools you.';
      const fromSel = select(CITIES.map((c) => [c.name, c.name] as [string, string]), from.name === 'your location' ? CITIES[0].name : from.name, (v) => { from = CITIES.find((c) => c.name === v)!; render(); }, 'Play from');
      const kindSel = select([['mixed', 'Mixed'], ['city', 'Cities'], ['country', 'Countries'], ['wonder', 'Wonders']] as [Kind, string][], kind, (v) => { kind = v as Kind; }, 'Round of');
      controls.append(
        h('div', { class: 'cd-setup' },
          h('label', { class: 'cd-field' }, h('span', { class: 'muted small' }, 'Play from'), fromSel),
          h('label', { class: 'cd-field' }, h('span', { class: 'muted small' }, 'Round of'), kindSel),
          useLocBtn,
        ),
        button('Start the round', () => { void startRound(); }, { variant: 'primary', icon: 'Play' }),
      );
      scoreLine.textContent = '';
    } else if (phase === 'aim') {
      const t = targets[idx];
      prompt.textContent = `Point to ${t.name}!`;
      sub.textContent = heading != null ? 'Turn to aim, then Drop the dart.' : 'Tap the dial to aim, then Drop the dart.';
      controls.append(button('Drop the dart', drop, { variant: 'primary', icon: 'Crosshair' }));
      scoreLine.textContent = `From ${from.name} · Target ${idx + 1} of ${targets.length} · Score ${total}`;
    } else if (phase === 'result' && last) {
      prompt.textContent = last.target.name;
      sub.textContent = '';
      feedback.append(
        h('div', { class: 'cd-rating cd-r' + (last.err <= 20 ? 'good' : last.err <= 40 ? 'ok' : 'bad') }, `${rating(last.err)} · +${last.points}`),
        h('div', { class: 'cd-detail' },
          h('div', null, h('span', { class: 'cd-sw cd-sw-you' }), `You aimed ${Math.round(last.guess)}°`),
          h('div', null, h('span', { class: 'cd-sw cd-sw-true' }), `${last.target.name} is at ${fmtBearing(last.truth)} · ${fmtKm(last.dist)} away`),
          h('div', { class: 'muted' }, `Off by ${Math.round(last.err)}° (${turnWords(turnTo(last.guess, last.truth))}).`),
        ),
      );
      controls.append(button(idx + 1 >= targets.length ? 'See your score' : 'Next place', next, { variant: 'primary', icon: 'ChevronRight' }));
      scoreLine.textContent = `From ${from.name} · Target ${idx + 1} of ${targets.length} · Score ${total}`;
    } else if (phase === 'over') {
      const best = targets.length * 100;
      prompt.textContent = `Round over — ${total} of ${best}`;
      sub.textContent = total >= best * 0.8 ? 'Superb sense of direction!' : total >= best * 0.5 ? 'Not bad — the globe is tricky.' : 'The earth’s curve fools everyone. Try again!';
      controls.append(
        button('Play again', () => { void startRound(); }, { variant: 'primary', icon: 'RotateCcw' }),
        button('Change settings', () => { phase = 'setup'; render(); }, { icon: 'Settings' }),
      );
      scoreLine.textContent = '';
    }
    if (phase === 'aim' || phase === 'result') wake.on(); else wake.off();
    draw();
  };

  onLeave('compassdarts', () => { stopOrient(); });
  const onResize = () => draw();
  addEventListener('resize', onResize);

  root.append(
    card(null, prompt, sub, canvas, compassNote, feedback, controls, scoreLine, status),
    note('Pick a place to play from, then point your phone at each target and drop the dart. The dart lands at your compass heading; the green needle then shows where the place really is. No compass? Tap the dial to aim. Nothing is stored or sent.'),
  );
  render();

  return () => { stopOrient(); wake.dispose(); removeEventListener('resize', onResize); };
};

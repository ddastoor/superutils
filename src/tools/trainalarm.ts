// Train Stop Alarm (potentials #159) — mobile only. Set your stop (paste its map link, Plus Code, coordinates or DIGIPIN
// from your maps app, or type a nearby town), choose how far ahead to be warned, and relax — the phone's GPS watches you
// travel and it rings when you are nearly there. The distance and the bearing to the stop are geo.wasm's (g_inverse); the
// place-reading is the Point to Any Place tab's (resolvePlace); the speed, for the ETA, is the Speedometer's trip meter.
// Nothing leaves the device (the stop lives in the page and in a link you copy yourself).
//
// The honest limit (said in the tab): a web page cannot watch your location once the screen is locked, so this works while
// the tab is open and the screen is on (it keeps the screen on for you). Rest the phone face-up; it rings when near.
import { h, card, button, note, clear, errMsg, copy, field, input, select, type Mount } from '../ui';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { headingOf } from '../lib/sensors';
import { loadPlaces } from '../lib/digipin';
import { resolvePlace, aim, fmtRange, arrowAngle, compassPoint, encodeAt, parseAt, type Target } from '../lib/pointto';
import { newTrip, addFix, type TripState, type Fix } from '../lib/speedo';
import { arrivalPhase, smoothSpeed, etaMinutes, fmtEta, trend, TREND_WORD, rearmed, RADII, DEFAULT_RADIUS } from '../lib/trainalarm';
import './trainalarm.css';

function screenAngle(): number {
  const w = (window as any).orientation, a = typeof w === 'number' ? w : (screen.orientation?.angle ?? 0);
  return ((a % 360) + 360) % 360;
}
async function motionPermission(): Promise<boolean> {
  const D: any = (window as any).DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
  return true;
}

export const mount: Mount = (root) => {
  let geo: Geo | null = null;
  let dest: { lat: number; lon: number; label: string } | null = null;
  let radiusM = DEFAULT_RADIUS;
  let here: { lat: number; lon: number; acc: number } | null = null;
  let heading: number | null = null;
  let watchId: number | null = null;
  let orientOn = false, running = false;
  let trip: TripState = newTrip();
  let ema: number | null = null;
  let prevDist: number | null = null;
  let armed = true; // ready to ring; set false once it has rung, until you leave the stop again
  const wake = screenOn();
  const loadGeo = async () => (geo ||= await geoEngine());
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  // ---- the alarm (WebAudio + vibration), opened in the Start tap so it may sound later from a GPS callback ----
  let ac: AudioContext | null = null, alarmTimer = 0;
  const ensureAudio = () => {
    try { if (!ac) ac = new (window.AudioContext || (window as any).webkitAudioContext)(); } catch { ac = null; }
    if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
  };
  const beep = (when: number, freq: number, dur: number) => {
    if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(0.5, when + 0.02);
    g.gain.setValueAtTime(0.5, Math.max(when + 0.02, when + dur - 0.05));
    g.gain.linearRampToValueAtTime(0, when + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(when); o.stop(when + dur + 0.03);
  };
  const ring = () => {
    if (ac) { const t = ac.currentTime; beep(t, 880, 0.18); beep(t + 0.25, 880, 0.18); beep(t + 0.5, 988, 0.3); }
    try { (navigator as any).vibrate?.([400, 200, 400, 200, 600]); } catch { /* no vibration */ }
  };
  const startAlarm = () => { ensureAudio(); ring(); clearInterval(alarmTimer); alarmTimer = window.setInterval(ring, 1800); };
  const stopAlarm = () => { clearInterval(alarmTimer); alarmTimer = 0; try { (navigator as any).vibrate?.(0); } catch { /* ignore */ } };

  // ---- DOM ----
  const destInput = input({ attrs: { class: 'input ta-dest', placeholder: 'Paste the stop’s map link, Plus Code or coordinates — or type a nearby town', 'aria-label': 'Your stop' } }) as HTMLInputElement;
  const setBtn = button('Set the stop', () => setStop(), { variant: 'primary', icon: 'MapPin' });
  const setupHint = h('div', { class: 'ta-note muted' }, 'From your maps app: find your station, Share → copy the link, and paste it here. A Plus Code, coordinates (28.6139, 77.2090) or a DIGIPIN work too.');
  const setup = h('div', { class: 'ta-setup' }, field('Your stop', destInput), h('div', { class: 'ta-setrow' }, setBtn), setupHint);

  const stopInfo = h('div', { class: 'ta-stopinfo' });
  const radiusSel = select(RADII.map((r) => [String(r.m), `Warn me ${r.label} before`] as [string, string]), String(radiusM), (v) => { radiusM = Number(v); render(); }, 'Warn me this far before the stop');
  const startBtn = button('Start', () => start(), { variant: 'primary', icon: 'BellRing' });
  const stopBtn = button('Stop', () => stop(), { icon: 'Square' });
  const changeBtn = button('Change the stop', () => changeStop(), { icon: 'Pencil', small: true });
  const copyBtn = button('Copy link to this stop', () => doCopy(), { icon: 'Link', small: true });
  const controls = h('div', { class: 'ta-controls' }, field('Warning distance', radiusSel), h('div', { class: 'ta-btnrow' }, startBtn, stopBtn, changeBtn, copyBtn));

  const arrow = h('div', { class: 'ta-arrow', 'aria-hidden': 'true' }, h('div', { class: 'ta-arrow-head' }));
  const bigDist = h('div', { class: 'ta-dist' }, '—');
  const etaLine = h('div', { class: 'ta-eta' }, '');
  const dirWord = h('div', { class: 'ta-dir' }, '');
  const panel = h('div', { class: 'ta-panel' }, arrow, bigDist, etaLine, dirWord);

  const alarmBanner = h('div', { class: 'ta-alarm', role: 'alert' },
    h('div', { class: 'ta-alarm-big' }, '🔔 Your stop is near!'),
    h('div', { class: 'ta-alarm-sub' }, ''),
    button('Stop the alarm', () => { stopAlarm(); alarmBanner.hidden = true; }, { variant: 'primary', icon: 'BellOff' }));

  const compassNote = h('div', { class: 'ta-compassnote muted' });
  const status = h('div', { class: 'ta-status', role: 'status', 'aria-live': 'polite' });
  const warnNote = note('Keep this tab open and the screen on. A web page can’t watch your location once the screen is locked, so rest the phone face-up — it rings when you’re nearly there. (It keeps the screen on for you.)', 'info');

  // ---- set / change the stop ----
  const setStop = async () => {
    const text = destInput.value.trim();
    if (!text) { clear(status).append(note('Paste your stop’s map link, Plus Code or coordinates, or type a nearby town.', 'warn')); return; }
    try { await loadGeo(); } catch (e) { clear(status).append(note(`The maths engine could not be fetched: ${errMsg(e)}. Try again.`, 'err')); return; }
    const r = await resolvePlace(text, geo!, here, loadPlaces);
    if ('problem' in r) { clear(status).append(note((r as { problem: string }).problem, 'warn')); return; }
    const t = r as Target;
    dest = { lat: t.lat, lon: t.lon, label: t.label };
    clear(status).append(note(`${t.how}${t.notes.length ? ' ' + t.notes.join(' ') : ''}`, 'ok'));
    render();
  };
  const changeStop = () => { stop(); dest = null; destInput.value = ''; clear(status); render(); };

  const doCopy = async () => {
    if (!dest) return;
    const url = `${location.origin}${location.pathname}#/trainalarm?${encodeAt({ lat: dest.lat, lon: dest.lon, name: dest.label })}`;
    if ((navigator as any).share) { try { await (navigator as any).share({ title: 'My stop', url }); return; } catch { /* fall through */ } }
    try { await copy(url); clear(status).append(note('Link copied — open it to set the same stop again.', 'ok')); }
    catch { clear(status).append(note(url, 'info')); }
  };

  // ---- geolocation ----
  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    here = { lat: c.latitude, lon: c.longitude, acc: c.accuracy ?? NaN };
    if (running) {
      const fix: Fix = { lat: c.latitude, lon: c.longitude, t: pos.timestamp || Date.now(), speed: (c as any).speed, accuracy: c.accuracy ?? undefined };
      const r = addFix(trip, fix);
      trip = r.state;
      ema = smoothSpeed(ema, r.speedMps);
    }
    if (status.querySelector('.note-warn, .note-err')) clear(status);
    render();
  };
  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      stop();
      clear(status).append(note('Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then Start again.', 'err'));
      return;
    }
    if (here) return; // transient once we have a fix
    clear(status).append(note(e.code === e.POSITION_UNAVAILABLE ? 'No GPS fix yet — a seat by the window helps. Still trying…' : 'Finding the GPS is taking a while — still trying…', 'warn'));
  };
  const startWatch = async () => {
    if (watchId != null) return true;
    try { await loadGeo(); } catch (e) { clear(status).append(note(`The maths engine could not be fetched: ${errMsg(e)}. Try again.`, 'err')); return false; }
    watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    wake.on();
    return true;
  };
  const stopWatch = () => { if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; } wake.off(); };

  // ---- orientation (the compass, for the arrow) ----
  const onOrient = (e: any) => {
    let hd: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360;
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    if (hd == null) return;
    heading = hd; clear(compassNote); render();
  };
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { compassNote.textContent = 'No compass (motion access was denied) — the direction in words still guides you.'; return; }
    addEventListener(evName, onOrient); orientOn = true;
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } };

  // ---- start / stop watching ----
  const start = async () => {
    if (!dest) { clear(status).append(note('Set your stop first.', 'warn')); return; }
    ensureAudio(); // unlock sound inside this tap, so the alarm can ring later from a GPS callback
    trip = newTrip(); ema = null; prevDist = null; armed = true;
    alarmBanner.hidden = true;
    if (!(await startWatch())) return;
    running = true;
    void startOrient();
    clear(status).append(note('Watching for your stop — you can rest, it rings when near.', 'info'));
    render();
  };
  const stop = () => { running = false; stopWatch(); stopOrient(); stopAlarm(); heading = null; alarmBanner.hidden = true; render(); };

  // ---- render ----
  const render = () => {
    const have = !!dest;
    setup.hidden = have;
    stopInfo.hidden = !have;
    controls.hidden = !have;
    panel.hidden = !have || !running;
    if (!have) { clear(compassNote); return; }
    stopInfo.textContent = `Stop: ${dest!.label}`;
    startBtn.hidden = running;
    stopBtn.hidden = !running;
    changeBtn.hidden = running;
    if (!running) { clear(compassNote); return; }
    if (!here || !geo) { bigDist.textContent = '…'; etaLine.textContent = ''; dirWord.textContent = 'Finding you…'; arrow.style.visibility = 'hidden'; return; }

    const a = aim(geo, here, dest!.lat, dest!.lon);
    const m = a.metres;
    bigDist.textContent = fmtRange(m);

    // the alarm
    const phase = arrivalPhase(m, radiusM);
    if (phase === 'arrived' && armed) {
      armed = false;
      startAlarm();
      (alarmBanner.querySelector('.ta-alarm-sub') as HTMLElement).textContent = `${dest!.label} — ${fmtRange(m)} away.`;
      alarmBanner.hidden = false;
    } else if (rearmed(m, radiusM)) {
      armed = true;
    }

    // ETA + trend
    const eta = etaMinutes(m, ema ?? 0);
    const tr = trend(prevDist, m);
    prevDist = m;
    etaLine.textContent = phase === 'arrived' ? 'You’re nearly there.' : (eta != null ? `${fmtEta(eta)} away` : '');

    // the arrow (the compass) or the bearing in words
    const pt = compassPoint(a.bearing);
    if (heading != null) {
      arrow.style.visibility = 'visible';
      arrow.style.transform = `rotate(${arrowAngle(a.bearing, heading)}deg)`;
      dirWord.textContent = `${TREND_WORD[tr]} The stop is ${pt} — turn until the arrow points up.`;
    } else {
      arrow.style.visibility = 'hidden';
      dirWord.textContent = `${TREND_WORD[tr]} The stop is to your ${pt} (${Math.round(a.bearing)}°).`;
    }
  };

  onLeave('trainalarm', () => { stopWatch(); stopOrient(); stopAlarm(); });

  // ---- feature detection (the owner's standing rule) ----
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Train Stop Alarm',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs. Nearly every phone has GPS: open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => wake.dispose();
  }

  // a kept link sets the stop again
  const restored = parseAt(location.hash);
  if (restored) dest = { lat: restored.lat, lon: restored.lon, label: restored.name || `${restored.lat.toFixed(5)}, ${restored.lon.toFixed(5)}` };

  root.append(
    card(null, setup, stopInfo, controls, alarmBanner, panel, compassNote, status),
    warnNote,
    note('Good for a nap on the train, a late bus, or a long drive as a passenger. The stop and your position stay only in this page; “Copy link to this stop” keeps it for later. Nothing is stored or sent.'),
  );
  alarmBanner.hidden = true;
  render();

  return () => { stopWatch(); stopOrient(); stopAlarm(); wake.dispose(); };
};

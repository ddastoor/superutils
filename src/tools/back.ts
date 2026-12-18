// Back to My Spot (potentials #163) — mobile only. Mark where you parked or pitched the tent; an arrow and the distance
// lead you back. The distance and the bearing are geo.wasm's (g_inverse); the arrow turns to the spot given the phone's
// heading (the compass). A kept link (#/backspot?at=lat,lon) brings the spot back on a fresh visit. Nothing leaves the
// device (the spot stays in the page and in a link you copy yourself).
import { h, card, button, note, clear, errMsg, copy, type Mount } from '../ui';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { headingOf } from '../lib/sensors';
import { parseAt, encodeAt, arrowAngle, compassPoint, fmtDistance, atSpot, averageFixes, type Spot } from '../lib/backspot';
import './back.css';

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
  let spot: Spot | null = null;
  let here: { lat: number; lon: number; acc: number } | null = null;
  let heading: number | null = null;
  let watchId: number | null = null;
  let orientOn = false, guiding = false;
  let marking = false, markFixes: Array<{ lat: number; lon: number; acc: number }> = [], markTimer = 0, warnTimer = 0;
  const wake = screenOn();
  const loadGeo = async () => (geo ||= await geoEngine());
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  // ---- DOM ----
  const arrow = h('div', { class: 'bk-arrow', 'aria-hidden': 'true' }, h('div', { class: 'bk-arrow-head' }));
  const dirWord = h('div', { class: 'bk-dir' }, '');
  const bigDist = h('div', { class: 'bk-dist' }, '—');
  const guidePanel = h('div', { class: 'bk-guide' }, arrow, bigDist, dirWord);
  const spotInfo = h('div', { class: 'bk-spotinfo muted' });
  const status = h('div', { class: 'bk-status', role: 'status', 'aria-live': 'polite' });
  const compassNote = h('div', { class: 'bk-compassnote muted' });

  const markBtn = button('Mark this spot', () => startMark(), { variant: 'primary', icon: 'MapPin' });
  const guideBtn = button('Guide me back', () => startGuiding(), { variant: 'primary', icon: 'Navigation' });
  const copyBtn = button('Copy link to this spot', () => doCopy(), { icon: 'Link' });
  const clearBtn = button('Clear the spot', () => clearSpot(), { icon: 'Trash2', small: true });
  const controls = h('div', { class: 'bk-controls' }, markBtn, guideBtn, copyBtn, clearBtn);

  // ---- geolocation ----
  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    here = { lat: c.latitude, lon: c.longitude, acc: c.accuracy ?? NaN };
    if (marking) markFixes.push(here);
    if (marking && markFixes.length >= 4 && markFixes.some((f) => isFinite(f.acc) && f.acc <= 15)) finishMark();
    // a fix arrived, so any "finding the GPS" warning is stale — but keep a "Spot marked" / "Link copied" confirmation
    if (status.querySelector('.note-warn, .note-err')) clear(status);
    render();
  };
  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) { // the only fatal one: stop marking and say so
      marking = false; clearTimeout(markTimer);
      clear(status).append(note('Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then try again.', 'err'));
      return;
    }
    // POSITION_UNAVAILABLE / TIMEOUT are often transient (the OS re-fixing); once a fix has arrived, ignore them —
    // keep marking and keep guiding. Only warn while we have no fix at all.
    if (here) return;
    clear(status).append(note(e.code === e.POSITION_UNAVAILABLE ? 'No GPS fix yet — go outside with a clear view of the sky. Keep trying…' : 'Finding the GPS is taking a while — still trying…', 'warn'));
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
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360; // iPhone
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle()); // Android
    if (hd == null) return;
    heading = hd; clearTimeout(warnTimer); clear(compassNote); render();
  };
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { compassNote.textContent = 'No compass (motion access was denied) — the direction in words still guides you.'; return; }
    addEventListener(evName, onOrient); orientOn = true;
    warnTimer = window.setTimeout(() => { if (heading == null) compassNote.textContent = 'No compass on this phone — the direction in words still guides you.'; }, 1600);
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  // ---- marking ----
  const startMark = async () => {
    clear(status); status.append(note('Marking the spot — hold still for a few seconds…', 'info'));
    marking = true; markFixes = [];
    if (!(await startWatch())) { marking = false; return; }
    clearTimeout(markTimer); markTimer = window.setTimeout(finishMark, 4000);
  };
  const finishMark = () => {
    clearTimeout(markTimer);
    if (!marking) return;
    marking = false;
    const s = averageFixes(markFixes) || (here ? { lat: here.lat, lon: here.lon, acc: isFinite(here.acc) ? here.acc : null } : null);
    if (!s) { clear(status).append(note('No GPS fix yet — go outside and try again.', 'warn')); return; }
    spot = { ...s, t: Date.now() };
    guiding = true;
    clear(status).append(note(`Spot marked${spot.acc != null ? ` (± ${Math.round(spot.acc)} m)` : ''}. Walk away — the arrow leads you back.`, 'ok'));
    void startOrient();
    render();
  };

  const startGuiding = async () => { guiding = true; if (!(await startWatch())) { guiding = false; return; } void startOrient(); render(); };

  const doCopy = async () => {
    if (!spot) return;
    const url = `${location.origin}${location.pathname}#/backspot?${encodeAt(spot)}`;
    if (navigator.share) { try { await navigator.share({ title: 'My spot', url }); return; } catch { /* fall through to copy */ } }
    try { await copy(url); clear(status).append(note('Link copied — keep it to find this spot again later.', 'ok')); }
    catch { clear(status).append(note(url, 'info')); }
  };
  const clearSpot = () => { spot = null; guiding = false; stopWatch(); stopOrient(); heading = null; clear(status); render(); };

  // ---- render ----
  const HERE_HINT = 15;
  const render = () => {
    const have = !!spot;
    markBtn.hidden = have;
    guideBtn.hidden = !have || guiding;
    copyBtn.hidden = !have;
    clearBtn.hidden = !have;
    guidePanel.hidden = !have;
    spotInfo.textContent = have && spot!.name ? `Spot: ${spot!.name}` : '';
    if (!have) { clear(compassNote); return; }
    if (!guiding) { bigDist.textContent = '—'; dirWord.textContent = 'Tap “Guide me back”.'; arrow.style.visibility = 'hidden'; return; }
    if (!here || !geo) { bigDist.textContent = '…'; dirWord.textContent = 'Finding you…'; arrow.style.visibility = 'hidden'; return; }
    const r = geo.inverse(here.lat, here.lon, spot!.lat, spot!.lon);
    const m = r.metres;
    bigDist.textContent = atSpot(m) ? 'You’re here!' : fmtDistance(m);
    guidePanel.classList.toggle('bk-here', atSpot(m));
    if (atSpot(m)) { arrow.style.visibility = 'hidden'; dirWord.textContent = spot!.acc != null && (spot!.acc as number) > HERE_HINT ? '(within the GPS’s accuracy)' : ''; return; }
    const pt = compassPoint(r.bearing);
    if (heading != null) {
      arrow.style.visibility = 'visible';
      arrow.style.transform = `rotate(${arrowAngle(r.bearing, heading)}deg)`;
      dirWord.textContent = `${pt} · turn until the arrow points up`;
    } else {
      arrow.style.visibility = 'hidden';
      dirWord.textContent = `Head ${pt} (${Math.round(r.bearing)}°)`;
    }
  };

  onLeave('backspot-watch', () => { stopWatch(); stopOrient(); });

  // ---- feature detection (the owner's standing rule) ----
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Back to My Spot',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs. Nearly every phone has GPS: open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => wake.dispose();
  }

  // a kept link brings the spot back
  const restored = parseAt(location.hash);
  if (restored) spot = restored;

  root.append(
    card(null, guidePanel, controls, spotInfo, compassNote, status),
    note('Tap “Mark this spot” where you park or pitch the tent. Walk away and the arrow points back to it; hold the phone flat and turn until the arrow points up. “Copy link to this spot” keeps it for later — open the link to find the same place again. Nothing is stored or sent; the spot lives only in this page and in the link you copy.'),
  );
  render();

  return () => { stopWatch(); stopOrient(); wake.dispose(); };
};

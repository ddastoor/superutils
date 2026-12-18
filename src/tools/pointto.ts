// Point to Any Place & Find Each Other (potentials #238) — mobile only. An arrow along the great circle to any place:
// a city, coordinates, a DIGIPIN or Plus Code, a map link, a photo's EXIF location, or a friend's "I am here" link.
// The distance and the bearing are geo.wasm's (g_inverse); the arrow turns to the place given the phone's heading (the
// compass). "Share where I am" makes a #/pointto?at=lat,lon link (the fragment no server sees); opening a friend's link
// points you at them, and you can meet halfway. Nothing leaves the device.
import { h, card, button, note, clear, errMsg, copy, segmented, type Mount } from '../ui';
import { imageInput } from '../lib/imgtools';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { headingOf } from '../lib/sensors';
import { loadPlaces, mapLinks, coordText } from '../lib/digipin';
import { readPhotoTags } from '../lib/exiftool-client';
import { gpsOf } from '../lib/photoinfo';
import { resolvePlace, aim, pointLine, fmtRange, arrowAngle, compassPoint, encodeAt, parseAt, THERE_M, type Target } from '../lib/pointto';
import './pointto.css';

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
  let here: { lat: number; lon: number; acc: number } | null = null;
  let heading: number | null = null;
  let target: Target | null = null;
  let fromFriend = false; // the target came from a friend's link (so offer to meet halfway)
  let watchId: number | null = null;
  let orientOn = false;
  let mode: 'place' | 'photo' | 'friend' = 'place';
  const wake = screenOn();
  const loadGeo = async () => (geo ||= await geoEngine());
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  // ---- DOM: the arrow panel ----
  const arrow = h('div', { class: 'pt-arrow', 'aria-hidden': 'true' }, h('div', { class: 'pt-arrow-head' }));
  const bigDist = h('div', { class: 'pt-dist' }, '—');
  const dirWord = h('div', { class: 'pt-dir' }, '');
  const panel = h('div', { class: 'pt-guide', hidden: true }, arrow, bigDist, dirWord);
  const compassNote = h('div', { class: 'pt-compassnote muted' });
  const status = h('div', { class: 'pt-status', role: 'status', 'aria-live': 'polite' });

  // ---- DOM: the input rows (one per mode) ----
  const placeBox = h('input', { class: 'pt-in', type: 'text', placeholder: 'a city, coordinates, a DIGIPIN, a Plus Code, a map link', 'aria-label': 'A place to point at' }) as HTMLInputElement;
  const placeRow = h('div', { class: 'pt-row' }, placeBox, button('Point', () => pointAtPlace(), { variant: 'primary', icon: 'Navigation' }));
  const examples = h('div', { class: 'pt-eg muted' },
    'Try: ', exBtn('London'), exBtn('New York'), exBtn('28.6139, 77.2090'), exBtn('7JWVJ675+HJ'));

  const photoPick = imageInput(async (_img, file) => pointAtPhoto(file), { label: 'Choose a photo', hint: 'a photo taken with location on — it points to where it was taken' });
  const photoRow = h('div', { class: 'pt-row', hidden: true }, photoPick.el);

  const friendBox = h('input', { class: 'pt-in', type: 'text', placeholder: 'paste a friend’s “I am here” link', 'aria-label': 'A friend’s link' }) as HTMLInputElement;
  const friendRow = h('div', { class: 'pt-row', hidden: true }, friendBox, button('Point', () => pointAtFriend(), { variant: 'primary', icon: 'Navigation' }));

  const chooser = segmented<'place' | 'photo' | 'friend'>(
    [['place', 'A place'], ['photo', 'A photo'], ['friend', 'A friend’s link']], mode, (m) => { mode = m; showRows(); });
  const showRows = () => {
    placeRow.hidden = mode !== 'place'; examples.hidden = mode !== 'place';
    photoRow.hidden = mode !== 'photo'; friendRow.hidden = mode !== 'friend';
  };
  function exBtn(t: string) { return button(t, () => { mode = 'place'; chooser.value = 'place'; showRows(); placeBox.value = t; pointAtPlace(); }, { small: true }); }

  // ---- DOM: share + halfway ----
  const shareBtn = button('Share where I am', () => shareMe(), { icon: 'Share2' });
  const halfBtn = button('Meet halfway', () => meetHalfway(), { icon: 'Users', small: true });
  const shareOut = h('div', { class: 'pt-shareout muted' });

  // ---- geolocation (your location, for the arrow) ----
  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    here = { lat: c.latitude, lon: c.longitude, acc: c.accuracy ?? NaN };
    if (status.querySelector('.note-warn')) clear(status);
    render();
  };
  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      clear(status).append(note('Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then try again.', 'err'));
      return;
    }
    if (here) return;
    clear(status).append(note(e.code === e.POSITION_UNAVAILABLE ? 'No GPS fix yet — go outside with a clear view of the sky. Still trying…' : 'Finding the GPS is taking a while — still trying…', 'warn'));
  };
  const startWatch = async () => {
    try { await loadGeo(); } catch (e) { clear(status).append(note(`The maths engine could not be fetched: ${errMsg(e)}. Try again.`, 'err')); return false; }
    if (watchId == null) { watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }); wake.on(); }
    return true;
  };
  const stopWatch = () => { if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; } wake.off(); };

  // ---- the compass (to turn the arrow) ----
  const onOrient = (e: any) => {
    let hd: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360;
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    if (hd == null) return;
    heading = hd; clear(compassNote); render();
  };
  let warnTimer = 0;
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { compassNote.textContent = 'No compass (motion access was denied) — the direction in words still guides you.'; return; }
    addEventListener(evName, onOrient); orientOn = true;
    warnTimer = window.setTimeout(() => { if (heading == null) compassNote.textContent = 'No compass on this phone — the direction in words still guides you.'; }, 1600);
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  // ---- setting the target ----
  const setTarget = async (t: Target, friend: boolean) => {
    target = t; fromFriend = friend;
    clear(status);
    if (t.notes.length) status.append(note(t.notes.join(' '), 'info'));
    if (!(await startWatch())) return;
    void startOrient();
    render();
  };
  const pointAtPlace = async () => {
    const text = placeBox.value.trim();
    if (!text) { placeBox.focus(); return; }
    clear(status).append(note('Finding the place…', 'info'));
    try { await loadGeo(); } catch (e) { clear(status).append(note(`The maths engine could not be fetched: ${errMsg(e)}. Try again.`, 'err')); return; }
    const r = await resolvePlace(text, geo!, here, loadPlaces);
    if ('problem' in r) { clear(status).append(note(r.problem, 'warn')); return; }
    await setTarget(r, false);
  };
  const pointAtFriend = async () => {
    const link = friendBox.value.trim();
    const s = parseAt(link);
    if (!s) { clear(status).append(note('That is not an “I am here” link from this app. It looks like …/#/pointto?at=28.61,77.23 — paste the whole link your friend sent.', 'warn')); return; }
    await setTarget({ lat: s.lat, lon: s.lon, label: s.name || 'your friend', how: `Read from a shared link${s.name ? ` (${s.name})` : ''}.`, notes: [] }, true);
  };
  const pointAtPhoto = async (file: File) => {
    clear(status).append(note('Reading the photo…', 'info'));
    let tags; try { tags = await readPhotoTags(file); } catch (e) { clear(status).append(note(`The photo could not be read: ${errMsg(e)}.`, 'err')); return; }
    const g = gpsOf(tags);
    if (!g) { clear(status).append(note('This photo has no location in it. A photo carries its place only when the camera had location switched on when it was taken (many phones strip it when a photo is shared through a chat app).', 'warn')); return; }
    await setTarget({ lat: g.lat, lon: g.lon, label: 'where the photo was taken', how: 'Read from the photo’s location (EXIF GPS).', notes: [] }, false);
  };

  // ---- share + halfway ----
  const giveLink = async (lat: number, lon: number) => {
    const link = `${location.origin}${location.pathname}#/pointto?${encodeAt({ lat, lon, name: 'Me' })}`;
    if (navigator.share) { try { await navigator.share({ title: 'I am here', url: link }); clear(shareOut); return; } catch { /* fall through to copy */ } }
    try { await copy(link); clear(shareOut).append(note('Link copied — send it to your friend. They open it to point at you and meet you.', 'ok')); }
    catch { clear(shareOut).append(note(link, 'info')); }
  };
  const shareMe = async () => {
    // when the watch already knows where you are, copy within this tap (the clipboard needs the gesture)
    if (here) return giveLink(here.lat, here.lon);
    clear(shareOut).append(note('Finding your location…', 'info'));
    if (!(await startWatch())) return;
    navigator.geolocation.getCurrentPosition((pos) => giveLink(pos.coords.latitude, pos.coords.longitude),
      (e) => { clear(shareOut).append(note(e.code === e.PERMISSION_DENIED ? 'Location was denied — allow it to share where you are.' : 'No GPS fix yet — go outside and try again.', 'warn')); },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  };
  const meetHalfway = async () => {
    if (!geo || !here || !target) return;
    const a = aim(geo, here, target.lat, target.lon);
    const [mlat, mlon] = a.mid;
    const link = mapLinks(mlat, mlon)[0][1];
    clear(shareOut).append(
      h('div', null, h('strong', null, 'Halfway: '), coordText(mlat, mlon)),
      h('div', { class: 'pt-half-links' }, h('a', { href: link, target: '_blank', rel: 'noopener' }, 'Open the midpoint in a map'),
        ' · ', button('Copy the midpoint', async () => { try { await copy(`${coordText(mlat, mlon)}\n${link}`); } catch { /* ignore */ } }, { small: true })));
  };

  // ---- render ----
  const render = () => {
    const have = !!target;
    panel.hidden = !have;
    shareBtn.hidden = false;
    halfBtn.hidden = !(have && here);
    if (!have) { clear(compassNote); return; }
    if (!here || !geo) { bigDist.textContent = '…'; dirWord.textContent = 'Finding you…'; arrow.style.visibility = 'hidden'; return; }
    const a = aim(geo, here, target!.lat, target!.lon);
    panel.classList.toggle('pt-here', a.metres <= THERE_M);
    if (a.metres <= THERE_M) {
      arrow.style.visibility = 'hidden';
      bigDist.textContent = fromFriend ? 'You’re together!' : 'You’re here!';
      dirWord.textContent = target!.label;
      return;
    }
    bigDist.textContent = fmtRange(a.metres);
    if (heading != null) {
      arrow.style.visibility = 'visible';
      arrow.style.transform = `rotate(${arrowAngle(a.bearing, heading)}deg)`;
      dirWord.textContent = pointLine(target!.label, a) + ' · turn until the arrow points up';
    } else {
      arrow.style.visibility = 'hidden';
      dirWord.textContent = pointLine(target!.label, a);
    }
  };

  onLeave('pointto-watch', () => { stopWatch(); stopOrient(); });

  // ---- feature detection (the owner's standing rule) ----
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Point to Any Place',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs to point from where you are. Nearly every phone has GPS: open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => wake.dispose();
  }

  // a friend's link opened: point at them straight away (set up after the DOM is in place, below)
  const restored = parseAt(location.hash);
  if (restored) { mode = 'friend'; chooser.value = 'friend'; }

  placeBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pointAtPlace(); } });
  friendBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pointAtFriend(); } });

  root.append(
    card(null, panel, compassNote, status),
    card('What to point at', chooser, placeRow, examples, photoRow, friendRow),
    card('Find each other', h('div', { class: 'pt-share' }, shareBtn, halfBtn), shareOut,
      note('Send a friend your “I am here” link; each of you opens the other’s to point at them and meet. The place rides in the link’s # part, which no server ever sees — send it again when you move (a web page cannot share a live location without a server, and there is none here).')),
    note('Point your phone flat and turn until the arrow points up. Great-circle bearings run where you don’t expect — from India, New York is nearly due north, not “a bit west”. Nothing is stored or sent; your location stays in this page and in a link you send yourself.'),
  );
  showRows();

  // restore a friend's link now that friendBox exists in the DOM
  if (restored) { friendBox.value = `${location.origin}${location.pathname}#/pointto?${encodeAt(restored)}`; void pointAtFriend(); }
  render();

  return () => { stopWatch(); stopOrient(); wake.dispose(); };
};

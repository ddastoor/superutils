// Wikipedia Around Me (potentials #233) — PC + mobile. The Wikipedia articles about places near you, how far and which
// way; tap one for its summary and a link to open it. Your location is the browser's GPS (a PC locates by Wi-Fi / IP —
// rougher, but the list and bearings still help); on a phone the compass turns a live arrow to the selected place. The
// data host is en.wikipedia.org (already approved): GeoSearch for the nearby pages, the REST summary for an article.
// Only your coordinates and a title are sent; nothing is stored. The reckoning is in src/lib/wikinear.ts.
import { h, card, button, note, clear, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { geo, type Geo } from '../wasm/geo';
import { headingOf } from '../lib/sensors';
import { arrowAngle } from '../lib/backspot';
import { geosearchUrl, readGeosearch, withDistance, fmtDist, fmtBearing, compass16, type Near } from '../lib/wikinear';
import { wikiSummary } from '../lib/wikipedia';
import './wikinear.css';

function screenAngle(): number { const w = (window as any).orientation, a = typeof w === 'number' ? w : (screen.orientation?.angle ?? 0); return ((a % 360) + 360) % 360; }
async function motionPermission(): Promise<boolean> {
  const D: any = (window as any).DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
  return true;
}
const RADII: [string, number][] = [['1 km', 1000], ['2 km', 2000], ['5 km', 5000], ['10 km', 10000]];

export const mount: Mount = (root) => {
  let alive = true;
  let g: Geo | null = null;
  let lat = 0, lon = 0, located = false, radius = 2000;
  let near: Near[] = [], selected: Near | null = null;
  let heading: number | null = null, orientOn = false, warnTimer = 0;
  let reqId = 0;
  const wake = screenOn();
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Wikipedia Around Me',
      note('Sorry — this device doesn’t support location, which this app needs to find the places near you.', 'warn')));
    return () => { wake.dispose(); };
  }

  // ---- location + controls ----
  const locStatus = h('div', { class: 'wn-locstatus muted small', role: 'status', 'aria-live': 'polite' });
  const findBtn = button('Use my location', () => findLocation(), { icon: 'LocateFixed', small: true });
  const radiusSel = h('select', { class: 'wn-radius', 'aria-label': 'Search radius' },
    ...RADII.map(([lbl, m]) => h('option', { value: String(m), ...(m === radius ? { selected: '' as any } : {}) }, `within ${lbl}`))) as HTMLSelectElement;
  radiusSel.addEventListener('change', () => { radius = Number(radiusSel.value); if (located) fetchNearby(); });

  // ---- results ----
  const listStatus = h('div', { class: 'wn-liststatus muted small', role: 'status', 'aria-live': 'polite' });
  const list = h('div', { class: 'wn-list', role: 'list' });

  // ---- the selected article ----
  const detail = h('div', { class: 'wn-detail', hidden: '' as any });

  // =============================================================== nearby
  const fetchNearby = async () => {
    if (!located) return;
    const id = ++reqId;
    selected = null; (detail as HTMLElement).hidden = true;
    clear(list); clear(listStatus).append(note('Looking for places near you…', 'info'));
    let json: any;
    try {
      const res = await fetch(geosearchUrl(lat, lon, radius, 60), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (res.status === 429) throw new Error('busy');
      if (!res.ok) throw new Error(`Wikipedia answered ${res.status}`);
      json = await res.json();
    } catch (err: any) {
      if (id !== reqId || !alive) return;
      clear(listStatus).append(note(err?.message === 'busy'
        ? 'Wikipedia is busy — it limits how often it is asked. Try again in a minute.'
        : 'Couldn’t reach Wikipedia. Check the connection and try again.', 'err'));
      return;
    }
    if (id !== reqId || !alive) return;
    near = g ? withDistance(readGeosearch(json), lat, lon, (a, b, c, d) => g!.inverse(a, b, c, d)) : [];
    renderList();
  };

  const renderList = () => {
    clear(list);
    if (!near.length) { clear(listStatus).append(note('No Wikipedia places were found within this distance. Try a wider radius.', 'info')); return; }
    clear(listStatus).append(note(`${near.length} place${near.length > 1 ? 's' : ''} near you, nearest first. Tap one for a summary.`, 'ok'));
    for (const n of near) {
      const b = button(n.title, () => select(n), { variant: 'ghost' });
      b.classList.add('wn-item'); b.setAttribute('role', 'listitem');
      b.append(h('span', { class: 'wn-meta muted small' }, `${fmtDist(n.metres)} · ${fmtBearing(n.bearing)}`));
      list.append(b);
    }
  };

  // =============================================================== a selected article
  const arrowBox = h('div', { class: 'wn-arrowbox', hidden: '' as any });
  const arrow = h('div', { class: 'wn-arrow', 'aria-hidden': 'true' }, '▲');
  const arrowWord = h('div', { class: 'wn-arrowword' });
  const detailTitle = h('h3', { class: 'wn-dtitle' });
  const detailMeta = h('div', { class: 'wn-dmeta muted small' });
  const detailText = h('div', { class: 'wn-dtext' });
  const detailLink = h('div', { class: 'wn-dlink' });
  arrowBox.append(arrow, arrowWord);

  const select = async (n: Near) => {
    selected = n;
    (detail as HTMLElement).hidden = false;
    detailTitle.textContent = n.title;
    detailMeta.textContent = `${fmtDist(n.metres)} away · ${fmtBearing(n.bearing)}`;
    clear(detailText).append(h('div', { class: 'muted' }, 'Loading the summary…'));
    clear(detailLink);
    updateArrow();
    if (!orientOn) startOrient(); // on a PC no orientation events fire, so the bearing stays in words
    detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const want = n.pageid;
    let s;
    try { s = await wikiSummary(n.title); } catch { if (selected?.pageid === want) clear(detailText).append(note('Couldn’t load the summary. Open it on Wikipedia instead.', 'err')); giveLink(n); return; }
    if (!alive || selected?.pageid !== want) return;
    clear(detailText);
    if (s.kind === 'none') detailText.append(h('div', { class: 'muted' }, 'No summary — open the article on Wikipedia.'));
    else if (s.kind === 'several') detailText.append(h('div', { class: 'muted' }, 'This name has several meanings on Wikipedia — open the page to choose.'));
    else detailText.append(h('p', {}, s.text));
    giveLink(n, s.url);
  };
  const giveLink = (n: Near, url?: string) => {
    const href = url || `https://en.wikipedia.org/wiki/${encodeURIComponent(n.title.replace(/\s+/g, '_'))}`;
    clear(detailLink).append(
      h('a', { href, target: '_blank', rel: 'noopener noreferrer', class: 'wn-open' }, 'Open on Wikipedia ↗'),
      h('div', { class: 'muted small' }, 'Text from Wikipedia, CC BY-SA 4.0.'),
    );
  };
  const updateArrow = () => {
    if (!selected) return;
    if (heading == null) { (arrowBox as HTMLElement).hidden = false; arrow.style.display = 'none'; arrowWord.textContent = `It is to your ${compass16(selected.bearing)} (${Math.round(selected.bearing)}° from north).`; return; }
    (arrowBox as HTMLElement).hidden = false; arrow.style.display = '';
    const turn = arrowAngle(selected.bearing, heading);
    arrow.style.transform = `rotate(${turn}deg)`;
    arrowWord.textContent = `Turn until the arrow points up — ${selected.title} is ${compass16(selected.bearing)} of you.`;
  };

  // =============================================================== compass
  const onOrient = (e: any) => {
    let hd: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360;
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    if (hd == null) return;
    heading = hd; clearTimeout(warnTimer); updateArrow();
  };
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { heading = null; updateArrow(); return; }
    addEventListener(evName, onOrient); orientOn = true;
    warnTimer = window.setTimeout(() => { if (heading == null) updateArrow(); }, 1800); // no compass → the bearing in words
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  // =============================================================== location fetch
  const findLocation = () => {
    clear(locStatus).append(note('Finding your location…', 'info'));
    findBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        findBtn.disabled = false; located = true; lat = pos.coords.latitude; lon = pos.coords.longitude;
        findBtn.setLabel('Update my location');
        const acc = Math.round(pos.coords.accuracy);
        clear(locStatus).append(note(`At ${lat.toFixed(3)}, ${lon.toFixed(3)} (±${acc} m)${acc > 500 ? ' — a rough fix; the places may be of somewhere near you' : ''}.`, acc > 2000 ? 'warn' : 'ok'));
        if (g) fetchNearby();
      },
      (e) => {
        findBtn.disabled = false;
        clear(locStatus).append(note(e.code === e.PERMISSION_DENIED
          ? 'Location was denied. Allow it for this site (the address-bar icon; on an iPhone, Settings → Privacy → Location Services → the browser), then try again.'
          : 'Couldn’t get a location fix. Try again, or move somewhere with a clearer view of the sky.', 'err'));
      },
      { enableHighAccuracy: true, maximumAge: 300000, timeout: 20000 });
  };

  onLeave('wikinear', () => { stopOrient(); });

  root.append(
    card('Wikipedia Around Me',
      note('The Wikipedia articles about places near you — how far and which way, and a summary when you tap one. Your location and each title are sent to Wikipedia to find the articles; nothing is stored.'),
      h('div', { class: 'wn-findrow' }, findBtn, radiusSel), locStatus),
    card('Places nearby', listStatus, list),
    h('div', {}, detail),
  );
  detail.append(arrowBox, detailTitle, detailMeta, detailText, detailLink);

  (async () => {
    try { g = await geo(); } catch { clear(listStatus).append(note('The distance engine could not be fetched. Try again.', 'err')); return; }
    if (!alive) return;
    if (located) fetchNearby();
  })();
  findLocation();

  return () => { alive = false; stopOrient(); wake.dispose(); };
};

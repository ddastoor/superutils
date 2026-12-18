// True North (potentials #244) — mobile only. The magnetic declination at your location (the World Magnetic Model,
// geo.wasm's g_declination) turns the phone's magnetic compass into a true-north compass: a live dial shows which way
// is true north, and a converter turns a magnetic bearing into a true one and back. Needs the phone's GPS (declination
// depends on where you are) and, for the live dial, its compass. The maths and wording are in src/lib/truenorth.ts.
import { h, card, button, note, clear, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { headingOf } from '../lib/sensors';
import {
  trueFromMagnetic, magneticFromTrue, norm360, fmtDeclination, fmtBearing, declinationWords, decimalYear,
} from '../lib/truenorth';
import './truenorth.css';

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
  let decl: { declination: number; inclination: number; field: number; horizontal: number; inLifespan: boolean } | null = null;
  let loc: { lat: number; lon: number; acc: number } | null = null;
  let heading: number | null = null;
  let orientOn = false, warnTimer = 0;
  const year = decimalYear();
  const wake = screenOn();
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  // feature detection (the owner's standing rule): the declination needs GPS
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('True North',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs to know the magnetic declination where you are. Open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => { wake.dispose(); };
  }

  // ---- declination readout ----
  const findBtn = button('Find my location', () => findLocation(), { variant: 'primary', icon: 'LocateFixed' });
  const bigDecl = h('div', { class: 'tn-big' });
  const words = h('p', { class: 'tn-words' });
  const where = h('div', { class: 'tn-where muted' });
  const locStatus = h('div', { class: 'tn-locstatus', role: 'status', 'aria-live': 'polite' });

  // ---- live dial ----
  const canvas = h('canvas', { class: 'tn-canvas', width: '520', height: '520', role: 'img', 'aria-label': 'A compass dial showing true north' }) as HTMLCanvasElement;
  const facing = h('div', { class: 'tn-facing', role: 'status', 'aria-live': 'polite' });
  const compassNote = h('div', { class: 'tn-compassnote muted' });
  const dialCard = card('Point to true north', canvas, facing, compassNote);
  dialCard.hidden = true;

  // ---- converter ----
  const magIn = h('input', { class: 'tn-in', type: 'number', inputmode: 'decimal', min: '0', max: '360', step: '1', 'aria-label': 'Magnetic bearing in degrees' }) as HTMLInputElement;
  const trueIn = h('input', { class: 'tn-in', type: 'number', inputmode: 'decimal', min: '0', max: '360', step: '1', 'aria-label': 'True bearing in degrees' }) as HTMLInputElement;
  const magPt = h('span', { class: 'tn-pt muted' });
  const truePt = h('span', { class: 'tn-pt muted' });
  const convNote = h('div', { class: 'tn-convnote muted' }, 'Find your location first, then type a bearing to convert it.');
  const recalcFromMag = () => { if (decl) { const v = parseFloat(magIn.value); if (isFinite(v)) trueIn.value = String(Math.round(trueFromMagnetic(v, decl.declination))); updatePts(); } };
  const recalcFromTrue = () => { if (decl) { const v = parseFloat(trueIn.value); if (isFinite(v)) magIn.value = String(Math.round(magneticFromTrue(v, decl.declination))); updatePts(); } };
  magIn.oninput = recalcFromMag;
  trueIn.oninput = recalcFromTrue;
  const updatePts = () => {
    const m = parseFloat(magIn.value), t = parseFloat(trueIn.value);
    magPt.textContent = isFinite(m) ? fmtBearing(m).replace(/^\d+° /, '') : '';
    truePt.textContent = isFinite(t) ? fmtBearing(t).replace(/^\d+° /, '') : '';
  };
  const convCard = card('Convert a bearing',
    h('div', { class: 'tn-conv' },
      h('label', null, h('span', { class: 'muted small' }, 'Magnetic (compass)'), h('div', { class: 'tn-inwrap' }, magIn, h('span', { class: 'tn-deg' }, '°'), magPt)),
      h('span', { class: 'tn-eq' }, '='),
      h('label', null, h('span', { class: 'muted small' }, 'True (map)'), h('div', { class: 'tn-inwrap' }, trueIn, h('span', { class: 'tn-deg' }, '°'), truePt))),
    convNote);

  // ---- geolocation ----
  const findLocation = () => {
    clear(locStatus).append(note('Finding your location…', 'info'));
    findBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        findBtn.disabled = false;
        loc = { lat: pos.coords.latitude, lon: pos.coords.longitude, acc: pos.coords.accuracy };
        try { geo ||= await geoEngine(); } catch (e) { clear(locStatus).append(note('The magnetic-model engine could not be fetched. Try again.', 'err')); return; }
        decl = geo.declination(loc.lat, loc.lon, year);
        renderReadout();
        void startOrient();
      },
      (e) => {
        findBtn.disabled = false;
        clear(locStatus).append(note(e.code === e.PERMISSION_DENIED
          ? 'Location was denied. Allow it for this site (the icon in the address bar; on an iPhone, Settings → Privacy → Location Services → Safari), then try again.'
          : 'Couldn’t get a GPS fix — go outside with a clear view of the sky and try again.', 'err'));
      },
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 20000 });
  };

  const renderReadout = () => {
    if (!decl || !loc) return;
    clear(locStatus);
    findBtn.setLabel('Update my location');
    bigDecl.textContent = fmtDeclination(decl.declination);
    words.textContent = declinationWords(decl.declination);
    where.textContent = `${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)} · ±${Math.round(loc.acc)} m · World Magnetic Model WMM-2025, ${year.toFixed(1)}`
      + (decl.inLifespan ? '' : ' · beyond the model’s 2025–2030 span — an estimate');
    dialCard.hidden = false;
    convNote.textContent = decl.declination >= 0
      ? `Here, add ${Math.abs(decl.declination).toFixed(1)}° to a magnetic (compass) bearing to get the true (map) bearing.`
      : `Here, subtract ${Math.abs(decl.declination).toFixed(1)}° from a magnetic (compass) bearing to get the true (map) bearing.`;
    if (magIn.value) recalcFromMag();
    draw();
  };

  // ---- the dial ----
  const draw = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = canvas.clientWidth || 300;
    if (canvas.width !== Math.round(cw * dpr)) { canvas.width = canvas.height = Math.round(cw * dpr); }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const S = cw, cx = S / 2, cy = S / 2, R = S / 2 - 8;
    const css = getComputedStyle(root);
    const col = (n: string, f: string) => (css.getPropertyValue(n).trim() || f);
    ctx.clearRect(0, 0, S, S);
    const ink = col('--text', '#111'), muted = col('--muted', '#777'), accent = col('--accent', '#3b82f6'),
      ok = col('--ok', '#16a34a'), err = col('--err', '#dc2626'), surf = col('--surface-2', '#fff');
    const dec = decl ? decl.declination : 0;
    const hd = heading ?? 0;
    // the rose shows TRUE directions; the top of the screen is where the phone points (true bearing hd+dec)
    const roseTop = -(hd + dec) * Math.PI / 180; // screen angle (0 = up, clockwise +) of true north
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 2 * Math.PI); ctx.fillStyle = surf; ctx.fill(); ctx.strokeStyle = col('--border', '#ccc'); ctx.lineWidth = 1; ctx.stroke();
    const at = (ang: number, rad: number) => ({ x: cx + Math.sin(ang) * rad, y: cy - Math.cos(ang) * rad });
    // ticks + cardinal letters (true)
    for (let b = 0; b < 360; b += 15) {
      const ang = roseTop + b * Math.PI / 180;
      const a = at(ang, R), i = at(ang, R - (b % 90 === 0 ? 16 : b % 45 === 0 ? 11 : 7));
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(i.x, i.y); ctx.strokeStyle = muted; ctx.lineWidth = b % 90 === 0 ? 2 : 1; ctx.stroke();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [b, lab] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']] as [number, string][]) {
      const p = at(roseTop + b * Math.PI / 180, R - 32);
      ctx.fillStyle = b === 0 ? ok : ink; ctx.font = `bold ${b === 0 ? 22 : 16}px system-ui, sans-serif`;
      ctx.fillText(lab, p.x, p.y);
    }
    // green needle to TRUE north
    const tn = at(roseTop, R - 46);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(tn.x, tn.y); ctx.strokeStyle = ok; ctx.lineWidth = 3; ctx.stroke();
    // red marker to MAGNETIC north (where the needle of a plain compass points)
    const mn = at(-hd * Math.PI / 180, R - 20);
    ctx.beginPath(); ctx.arc(mn.x, mn.y, 5, 0, 2 * Math.PI); ctx.fillStyle = err; ctx.fill();
    ctx.fillStyle = err; ctx.font = '11px system-ui, sans-serif'; const ml = at(-hd * Math.PI / 180, R - 2); ctx.fillText('MN', ml.x, ml.y);
    // the fixed index at the top (the way you are facing)
    ctx.beginPath(); ctx.moveTo(cx, 2); ctx.lineTo(cx - 9, 18); ctx.lineTo(cx + 9, 18); ctx.closePath(); ctx.fillStyle = accent; ctx.fill();
    // hub
    ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 2 * Math.PI); ctx.fillStyle = ink; ctx.fill();
  };

  // ---- compass ----
  const onOrient = (e: any) => {
    let hd: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360;
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    if (hd == null) return;
    heading = hd; clearTimeout(warnTimer); clear(compassNote);
    if (decl) {
      const trueFacing = norm360(hd + decl.declination);
      facing.textContent = `Facing ${fmtBearing(trueFacing)} true · ${Math.round(hd)}° magnetic`;
    }
    draw();
  };
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { compassNote.textContent = 'No live dial — motion access was denied. The declination and the converter still work.'; return; }
    addEventListener(evName, onOrient); orientOn = true;
    warnTimer = window.setTimeout(() => { if (heading == null) compassNote.textContent = 'This phone has no compass, so the dial can’t show live heading. The declination above and the converter still work.'; }, 1800);
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  onLeave('truenorth', () => { stopOrient(); });

  root.append(
    card('True North',
      note('A compass needle points to magnetic north, which drifts a few degrees from true (map) north depending on where you are on Earth. This finds that difference — the magnetic declination — for your location from the World Magnetic Model, shows a dial pointing to true north, and converts bearings. Nothing is stored or sent.'),
      h('div', { class: 'tn-findrow' }, findBtn), locStatus,
      bigDecl, words, where),
    dialCard,
    convCard,
  );
  findLocation();

  return () => { stopOrient(); wake.dispose(); };
};

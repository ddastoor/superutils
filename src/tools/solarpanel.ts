// Solar Panel Helper (potentials #165) — mobile only. The best tilt and direction for a fixed solar panel where you are
// (from the sun's path over the year, mathcore's m_sun_pos), how far off a panel is when you lay the phone flat on it
// (DeviceOrientation), and the sun's path today. Needs the phone's GPS (the angles depend on your latitude) and, to
// check a panel, its motion sensors. The reckoning is in src/lib/solarpanel.ts; the sun's position is the wasm engine.
import { h, card, button, note, clear, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { mathcore, type Mathcore } from '../wasm/mathcore';
import { headingOf, panelFromDevice } from '../lib/sensors';
import {
  equatorAzimuth, ruleTilt, seasonalTilts, optimalTilt, panelCheck, dayPath,
  compass16, fmtDeg, fmtHM, type DayPath,
} from '../lib/solarpanel';
import { fmtClock } from '../lib/solar';
import './solarpanel.css';

const zoneOffsetFor = (y: number, mo: number, d: number) => -new Date(y, mo - 1, d, 12, 0, 0).getTimezoneOffset();
function screenAngle(): number { const w = (window as any).orientation, a = typeof w === 'number' ? w : (screen.orientation?.angle ?? 0); return ((a % 360) + 360) % 360; }
async function motionPermission(): Promise<boolean> {
  const D: any = (window as any).DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
  return true;
}

export const mount: Mount = (root) => {
  let alive = true;
  let m: Mathcore | null = null;
  let lat = 0, lon = 0, located = false;
  let target: { tilt: number; azimuth: number } | null = null;
  let orientOn = false, warnTimer = 0;
  let measured: { tilt: number; facing: number } | null = null;
  const wake = screenOn();
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Solar Panel Helper',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs to know your latitude. Open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => { wake.dispose(); };
  }

  // ---- location ----
  const locStatus = h('div', { class: 'sp-locstatus muted small', role: 'status', 'aria-live': 'polite' });
  const findBtn = button('Use my location', () => findLocation(), { icon: 'LocateFixed', small: true });

  // ---- best angle ----
  const bestCard = h('div', { class: 'sp-best', hidden: '' as any });
  const bigAngle = h('div', { class: 'sp-bigangle' });
  const bestRows = h('div', { class: 'sp-rows' });

  // ---- check a panel ----
  const checkStart = button('Check a panel (use the motion sensors)', () => startOrient(), { icon: 'Smartphone' });
  const checkNote = h('div', { class: 'sp-checknote muted small', role: 'status', 'aria-live': 'polite' });
  const checkLive = h('div', { class: 'sp-live', hidden: '' as any });
  const liveRead = h('div', { class: 'sp-liveread' });
  const liveAdvice = h('div', { class: 'sp-advice' });

  // ---- the sun today ----
  const sunCanvas = h('canvas', { class: 'sp-sun', role: 'img', 'aria-label': 'Solar panel optimal tilt diagram' }) as HTMLCanvasElement;
  const sunRows = h('div', { class: 'sp-rows' });

  // =============================================================== best angle
  const renderBest = () => {
    if (!m || !located) return;
    const opt = optimalTilt(m, lat, lon), az = equatorAzimuth(lat), rule = ruleTilt(lat), seas = seasonalTilts(lat);
    target = { tilt: opt.tilt, azimuth: az };
    (bestCard as HTMLElement).hidden = false;
    const faceWord = az === 180 ? 'south' : 'north';
    bigAngle.replaceChildren(
      h('div', { class: 'sp-ba-num' }, `Tilt ${fmtDeg(opt.tilt)}, facing ${faceWord}`),
      h('div', { class: 'sp-ba-sub muted' }, `${fmtDeg(opt.tilt)} up from flat, pointed due ${faceWord} (${compass16(az)}, ${Math.round(az)}°)`),
    );
    clear(bestRows);
    const row = (l: string, v: string, s?: string) => h('div', { class: 'sp-row' }, h('span', { class: 'sp-rl muted' }, l), h('span', { class: 'sp-rv' }, v), s ? h('span', { class: 'sp-rs muted small' }, s) : '');
    bestRows.append(
      row('Best all-year tilt (computed)', `${fmtDeg(opt.tilt)}`, `catches about ${Math.round((opt.gainVsFlat - 1) * 100)}% more than a flat panel`),
      row('Rule of thumb', `${fmtDeg(rule)}`, '≈ your latitude'),
      row('Summer / equinox / winter', `${fmtDeg(seas.summer)} / ${fmtDeg(seas.equinox)} / ${fmtDeg(seas.winter)}`, 'if you adjust it with the seasons'),
      row('Direction', `due ${faceWord}`, `${compass16(az)} (${Math.round(az)}° on the compass)`),
    );
  };

  // =============================================================== check a panel
  const onOrient = (e: any) => {
    let hd: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') hd = (e.webkitCompassHeading + screenAngle()) % 360;
    else if (e.absolute && e.alpha != null) hd = headingOf(e.alpha, e.beta ?? 0, e.gamma ?? 0, screenAngle());
    const tilt = panelFromDevice(0, e.beta ?? 0, e.gamma ?? 0).tilt; // the panel's slope (independent of the compass)
    if (hd == null) { // tilt still works without a compass
      measured = null; clearTimeout(warnTimer); clear(checkNote);
      renderLive(tilt, null); return;
    }
    const facing = (hd + 180) % 360; // the top points up-slope, so the panel faces down-slope
    measured = { tilt, facing }; clearTimeout(warnTimer); clear(checkNote);
    renderLive(tilt, facing);
  };
  const renderLive = (tilt: number, facing: number | null) => {
    if (!target) return;
    (checkLive as HTMLElement).hidden = false;
    const c = panelCheck(tilt, facing, target.tilt, target.azimuth);
    liveRead.textContent = facing == null
      ? `Your panel: tilt ${fmtDeg(tilt)} (no compass — direction not shown)`
      : `Your panel: tilt ${fmtDeg(tilt)}, facing ${compass16(facing)} (${Math.round(facing)}°)`;
    clear(liveAdvice);
    if (c.good) { liveAdvice.append(note('✓ Spot on — this panel is within 5° of the best angle.', 'ok')); return; }
    const parts = [h('div', { class: 'sp-adv-row' }, `Tilt: ${c.tiltAdvice}`)];
    if (facing != null) parts.push(h('div', { class: 'sp-adv-row' }, `Direction: ${c.facingAdvice}`));
    liveAdvice.append(...parts);
  };
  const startOrient = async () => {
    if (orientOn) return;
    if (!(await motionPermission())) { checkNote.textContent = 'Motion access was denied, so a panel can’t be checked. The best angle above still works.'; return; }
    addEventListener(evName, onOrient); orientOn = true;
    checkNote.textContent = 'Lay the phone flat on the panel, its top edge pointing up the slope (toward the high side).';
    // no reading within ~1.8 s (the live card is still hidden) → this phone has no motion sensors
    warnTimer = window.setTimeout(() => { if ((checkLive as HTMLElement).hidden) checkNote.textContent = 'This phone has no motion sensors, so a panel can’t be checked. The best angle above still works.'; }, 1800);
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  // =============================================================== the sun today
  const renderSun = () => {
    if (!m || !located) return;
    const [y, mo, d] = todayYmd();
    const dp = dayPath(m, y, mo, d, lat, lon, zoneOffsetFor(y, mo, d));
    drawSun(dp);
    clear(sunRows);
    const row = (l: string, v: string, s?: string) => h('div', { class: 'sp-row' }, h('span', { class: 'sp-rl muted' }, l), h('span', { class: 'sp-rv' }, v), s ? h('span', { class: 'sp-rs muted small' }, s) : '');
    if (dp.polar === 1) sunRows.append(row('Today', 'the sun stays up all day', 'polar day'));
    else if (dp.polar === -1) sunRows.append(row('Today', 'the sun stays down all day', 'polar night'));
    else {
      if (dp.riseMin != null) sunRows.append(row('Sunrise', fmtClock(dp.riseMin), `in the ${compass16(sunAzAt(dp, dp.riseMin))}`));
      sunRows.append(row('Highest (solar noon)', fmtClock(dp.noonMin), `${fmtDeg(dp.peakElev)} above the horizon, due ${equatorAzimuth(lat) === 180 ? 'south' : 'north'}`));
      if (dp.setMin != null) sunRows.append(row('Sunset', fmtClock(dp.setMin), `in the ${compass16(sunAzAt(dp, dp.setMin))}`));
      sunRows.append(row('Daylight', fmtHM(dp.daylightMin)));
    }
  };
  const sunAzAt = (dp: DayPath, minute: number): number => {
    let best = dp.samples[0]; for (const s of dp.samples) if (Math.abs(s.minute - minute) < Math.abs(best.minute - minute)) best = s;
    return best.azimuth;
  };
  const drawSun = (dp: DayPath) => {
    const cs = getComputedStyle(root), col = (n: string, f: string) => (cs.getPropertyValue(n).trim() || f);
    const accent = col('--accent', '#3f6fff'), text = col('--text', '#111'), muted = col('--muted', '#777'), border = col('--border', '#ddd');
    const W = Math.max(260, Math.min(560, (sunCanvas.parentElement?.clientWidth || 360) - 4)), H = Math.round(Math.min(220, W * 0.5));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    sunCanvas.style.width = `${W}px`; sunCanvas.style.height = `${H}px`; sunCanvas.width = Math.round(W * dpr); sunCanvas.height = Math.round(H * dpr);
    const ctx = sunCanvas.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const padL = 30, padR = 8, padT = 8, padB = 18, plotW = W - padL - padR, plotH = H - padT - padB;
    const maxEl = Math.max(10, Math.ceil(dp.peakElev / 15) * 15);
    const xOf = (mn: number) => padL + (mn / 1440) * plotW, yOf = (el: number) => padT + (1 - el / maxEl) * plotH;
    ctx.font = '10px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    ctx.strokeStyle = border; ctx.fillStyle = muted; ctx.lineWidth = 1; ctx.textAlign = 'right';
    for (let el = 0; el <= maxEl; el += maxEl / 3) { const y = yOf(el); ctx.globalAlpha = el === 0 ? 1 : 0.5; ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke(); ctx.globalAlpha = 1; ctx.fillText(`${Math.round(el)}°`, padL - 4, y); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let hh = 0; hh <= 24; hh += 6) { ctx.fillStyle = muted; ctx.fillText(hh === 24 ? '24' : String(hh), xOf(hh * 60), H - padB + 3); }
    // the daytime elevation curve
    ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.beginPath(); let started = false;
    for (const s of dp.samples) { if (s.elevation < 0) { started = false; continue; } const x = xOf(s.minute), y = yOf(s.elevation); started ? ctx.lineTo(x, y) : ctx.moveTo(x, y); started = true; }
    ctx.stroke();
    sunCanvas.setAttribute('aria-label', `The sun's height above the horizon through today where you are: it climbs to about ${fmtDeg(dp.peakElev)} at midday${dp.riseMin != null ? ` (up from ${fmtClock(dp.riseMin)} to ${fmtClock(dp.setMin || 0)})` : ''}.`);
  };

  const todayYmd = () => { const n = new Date(); return [n.getFullYear(), n.getMonth() + 1, n.getDate()] as [number, number, number]; };

  // =============================================================== location fetch
  const findLocation = () => {
    clear(locStatus).append(note('Finding your location…', 'info'));
    findBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        findBtn.disabled = false; located = true;
        lat = pos.coords.latitude; lon = pos.coords.longitude;
        findBtn.setLabel('Update my location');
        clear(locStatus).append(note(`At ${lat.toFixed(3)}, ${lon.toFixed(3)} (±${Math.round(pos.coords.accuracy)} m) — latitude ${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}.`, 'ok'));
        if (m) { renderBest(); renderSun(); if (measured) renderLive(measured.tilt, measured.facing); }
      },
      (e) => {
        findBtn.disabled = false;
        clear(locStatus).append(note(e.code === e.PERMISSION_DENIED
          ? 'Location was denied. Allow it for this site (the address-bar icon; on an iPhone, Settings → Privacy → Location Services → Safari), then try again.'
          : 'Couldn’t get a GPS fix. Go outside with a clear view of the sky and try again.', 'err'));
      },
      { enableHighAccuracy: true, maximumAge: 300000, timeout: 20000 });
  };

  onLeave('solarpanel', () => { stopOrient(); });

  root.append(
    card('Solar Panel Helper',
      note('The best angle to fix a solar panel depends on your latitude: tilt it up from flat and point it at the equator so it faces the midday sun across the year. This works it out for where you are, and — when you lay the phone flat on a panel — checks how close the panel is. Nothing is stored or sent.'),
      h('div', { class: 'sp-findrow' }, findBtn), locStatus),
    h('div', {}, bestCard),
    card('Check a panel',
      h('div', { class: 'muted small' }, 'Lay the phone flat on the panel, screen up, with its top edge pointing up the slope. The reading updates live.'),
      checkStart, checkNote, h('div', {}, checkLive)),
    card('The sun today',
      h('div', { class: 'sp-sunwrap' }, sunCanvas), sunRows),
  );
  // the best-angle card's inner structure
  bestCard.append(h('h3', { class: 'sp-h3' }, 'The best angle for your panels'), bigAngle, bestRows);
  checkLive.append(liveRead, liveAdvice);

  (async () => {
    try { m = await mathcore(); } catch { clear(locStatus).append(note('The sun engine could not be fetched. Try again.', 'err')); return; }
    if (!alive) return;
    if (located) { renderBest(); renderSun(); }
  })();
  findLocation();

  const ro = new ResizeObserver(() => { if (alive && m && located) renderSun(); });
  ro.observe(root);

  return () => { alive = false; stopOrient(); wake.dispose(); ro.disconnect(); };
};

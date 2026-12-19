// Sun Path AR (potentials #166) — mobile only. The sun's path drawn over the live back-camera view: where it rises, is
// highest and sets today and at the two solstices, with the golden and blue hours, from your GPS location, the phone's
// orientation and mathcore's m_sun_pos. The facts (times and compass bearings) are shown as text too, so the app is
// useful even without the camera or motion sensors. The reckoning and the AR projection are in src/lib/sunpath.ts.
import { h, card, button, note, clear, type Mount } from '../ui';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import { mathcore, type Mathcore } from '../wasm/mathcore';
import {
  solsticeArcs, goldenBlue, cameraBasis, projectDir, dirOf, fmtClock, compass16, fmtDeg,
  type Arcs, type DayPath, type GoldenBlue,
} from '../lib/sunpath';
import './sunpath.css';

const zoneOffsetFor = (y: number, mo: number, d: number) => -new Date(y, mo - 1, d, 12, 0, 0).getTimezoneOffset();
function screenAngle(): number { const w = (window as any).orientation, a = typeof w === 'number' ? w : (screen.orientation?.angle ?? 0); return ((a % 360) + 360) % 360; }
async function motionPermission(): Promise<boolean> {
  const D: any = (window as any).DeviceOrientationEvent;
  if (D && typeof D.requestPermission === 'function') { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
  return true;
}
const HFOV = 67; // a typical phone back-camera horizontal field of view (approximate — the overlay is a guide)

export const mount: Mount = (root) => {
  let alive = true;
  let m: Mathcore | null = null;
  let lat = 0, lon = 0, located = false, h24 = false;
  let arcs: Arcs | null = null, gb: GoldenBlue | null = null, riseAz = NaN, setAz = NaN;
  // orientation
  let ori: { a: number; b: number; g: number } | null = null, orientOn = false, warnTimer = 0;
  // camera
  let stream: MediaStream | null = null, raf = 0, arOn = false;
  const wake = screenOn();
  const evName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';

  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Sun Path AR',
      note('Sorry — your phone doesn’t support location (GPS), which this app needs to know where the sun is for your place. Open it on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => { wake.dispose(); };
  }

  // ---- location ----
  const locStatus = h('div', { class: 'sa-locstatus muted small', role: 'status', 'aria-live': 'polite' });
  const findBtn = button('Use my location', () => findLocation(), { icon: 'LocateFixed', small: true });
  const h24Btn = button('24-hour clock', () => { h24 = !h24; h24Btn.setLabel(h24 ? '12-hour clock' : '24-hour clock'); renderFacts(); }, { small: true, variant: 'ghost' });

  // ---- facts ----
  const factsCard = h('div', { class: 'sa-facts', hidden: '' as any });
  const factsBody = h('div', {});

  // ---- AR ----
  const arBtn = button('Show the sky in AR', () => toggleAr(), { icon: 'Camera' });
  const arNote = h('div', { class: 'sa-arnote muted small', role: 'status', 'aria-live': 'polite' });
  const video = h('video', { class: 'sa-video', playsinline: '' as any, muted: '' as any, 'aria-hidden': 'true' }) as HTMLVideoElement;
  video.playsInline = true; video.muted = true;
  const canvas = h('canvas', { class: 'sa-canvas', role: 'img' }) as HTMLCanvasElement;
  const arWrap = h('div', { class: 'sa-arwrap', hidden: '' as any }, video, canvas);

  // =============================================================== facts
  const renderFacts = () => {
    if (!arcs || !gb) return;
    (factsCard as HTMLElement).hidden = false;
    clear(factsBody);
    const t = arcs.today;
    const row = (l: string, v: string, s?: string) => h('div', { class: 'sa-row' }, h('span', { class: 'sa-rl muted' }, l), h('span', { class: 'sa-rv' }, v), s ? h('span', { class: 'sa-rs muted small' }, s) : '');
    const azWord = (az: number) => `${compass16(az)} · ${Math.round(az)}°`;
    if (t.polar === 1) factsBody.append(note('The sun stays up all day today (polar day).', 'info'));
    else if (t.polar === -1) factsBody.append(note('The sun stays below the horizon all day today (polar night).', 'info'));
    else {
      factsBody.append(
        h('h3', { class: 'sa-h3' }, 'Today'),
        row('Sunrise', `${fmtClock(t.riseMin, h24)}`, `rises in the ${azWord(riseAz)}`),
        row('Highest', `${fmtClock(t.noonMin, h24)}`, `${fmtDeg(t.peakElev)} above the horizon, due ${riseAz < 180 && lat >= 0 ? 'south' : lat < 0 ? 'north' : 'south'}`),
        row('Sunset', `${fmtClock(t.setMin, h24)}`, `sets in the ${azWord(setAz)}`),
      );
      const g = gb;
      factsBody.append(
        h('h3', { class: 'sa-h3' }, 'Golden & blue hour'),
        row('Morning', `${fmtClock(g.morning.blueStart, h24)} – ${fmtClock(g.morning.goldenEnd, h24)}`, `blue ${fmtClock(g.morning.blueStart, h24)}, golden to ${fmtClock(g.morning.goldenEnd, h24)}`),
        row('Evening', `${fmtClock(g.evening.goldenStart, h24)} – ${fmtClock(g.evening.blueEnd, h24)}`, `golden from ${fmtClock(g.evening.goldenStart, h24)}, blue to ${fmtClock(g.evening.blueEnd, h24)}`),
      );
    }
    // the solstices (the year's extremes)
    const solRow = (name: string, dp: DayPath) => {
      const rA = azAt(dp, dp.riseMin), sA = azAt(dp, dp.setMin);
      return row(name, dp.polar === 1 ? 'up all day' : dp.polar === -1 ? 'down all day' : `${fmtClock(dp.riseMin, h24)} – ${fmtClock(dp.setMin, h24)}`,
        dp.polar ? '' : `rises ${azWord(rA)}, sets ${azWord(sA)}, highest ${fmtDeg(dp.peakElev)}`);
    };
    factsBody.append(
      h('h3', { class: 'sa-h3' }, 'Through the year'),
      solRow('June (longest)', arcs.june),
      solRow('December (shortest)', arcs.december),
      h('div', { class: 'muted small sa-tip' }, 'The band between the June and December arcs is where the sun travels all year — handy for picking which windows catch the sun, and when.'),
    );
  };
  const azAt = (dp: DayPath, minute: number | null): number => {
    if (minute == null) return NaN;
    let best = dp.samples[0]; for (const s of dp.samples) if (Math.abs(s.minute - minute) < Math.abs(best.minute - minute)) best = s;
    return best.azimuth;
  };

  // =============================================================== AR
  const onOrient = (e: any) => {
    if (e.alpha == null && typeof e.webkitCompassHeading !== 'number') return;
    // webkitCompassHeading (iOS) gives the heading directly; fold it into alpha for the shared matrix
    let a = e.alpha ?? 0;
    if (typeof e.webkitCompassHeading === 'number') a = 360 - e.webkitCompassHeading; // iOS: alpha ≈ 360 − compass
    ori = { a, b: e.beta ?? 0, g: e.gamma ?? 0 };
    clearTimeout(warnTimer); clear(arNote);
  };
  const startOrient = async () => {
    if (orientOn) return true;
    if (!(await motionPermission())) { arNote.textContent = 'Motion access was denied, so the sky can’t be tracked. The times and bearings above still work.'; return false; }
    addEventListener(evName, onOrient); orientOn = true;
    warnTimer = window.setTimeout(() => { if (!ori) arNote.textContent = 'This phone has no motion sensors, so the AR view can’t track the sky. The times and bearings above still work.'; }, 1800);
    return true;
  };
  const stopOrient = () => { if (orientOn) { removeEventListener(evName, onOrient); orientOn = false; } clearTimeout(warnTimer); };

  const toggleAr = async () => {
    if (arOn) { stopAr(); arBtn.setLabel('Show the sky in AR'); return; }
    clear(arNote);
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    } catch (err: any) {
      const n = err?.name || '';
      arNote.textContent = n === 'NotAllowedError' ? 'Camera access was denied. Allow it for this site, then try again. The times and bearings above still work without it.'
        : n === 'NotFoundError' ? 'No camera was found. The times and bearings above still work without the AR view.'
        : 'The camera could not be started. The times and bearings above still work without it.';
      return;
    }
    if (!alive) { stream.getTracks().forEach((tk) => tk.stop()); return; }
    video.srcObject = stream;
    try { await video.play(); } catch { /* autoplay allowed (muted) */ }
    (arWrap as HTMLElement).hidden = false;
    arOn = true; arBtn.setLabel('Hide the AR view');
    await startOrient();
    loop();
  };
  const stopAr = () => {
    arOn = false; cancelAnimationFrame(raf); raf = 0; stopOrient();
    if (stream) { stream.getTracks().forEach((tk) => tk.stop()); stream = null; }
    video.srcObject = null; (arWrap as HTMLElement).hidden = true;
  };

  const loop = () => {
    if (!arOn) return;
    draw();
    raf = requestAnimationFrame(loop);
  };

  const sunNow = (): { az: number; el: number } => {
    if (!m) return { az: 0, el: -90 };
    const now = new Date();
    const p = m.sunPos(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate(),
      now.getUTCHours() * 60 + now.getUTCMinutes() + now.getUTCSeconds() / 60, lat, lon);
    return { az: p.azimuth, el: p.elevation };
  };

  const draw = () => {
    const wrap = arWrap as HTMLElement;
    const W = wrap.clientWidth || 360, H = wrap.clientHeight || 480;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    const ctx = canvas.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const aspect = W / H;
    const cam = cameraBasis(ori?.a ?? 0, ori?.b ?? 90, ori?.g ?? 0, screenAngle());
    const toPx = (az: number, el: number) => { const p = projectDir(dirOf(az, el), cam, HFOV, aspect); return { px: W / 2 + p.x * (W / 2), py: H / 2 - p.y * (H / 2), p }; };

    // the horizon (el = 0 all around) and the four cardinals
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.setLineDash([]);
    let pen = false; ctx.beginPath();
    for (let az = 0; az <= 360; az += 3) { const q = toPx(az, 0); if (q.p.infront && Math.abs(q.p.x) < 1.6 && Math.abs(q.p.y) < 1.6) { pen ? ctx.lineTo(q.px, q.py) : ctx.moveTo(q.px, q.py); pen = true; } else pen = false; }
    ctx.stroke();
    ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [az, nm] of [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']] as [number, string][]) {
      const q = toPx(az, 0); if (!q.p.infront || Math.abs(q.p.x) > 1.2) continue;
      label(ctx, nm, q.px, q.py, 'rgba(255,255,255,0.95)');
    }

    // the three day-arcs
    if (arcs) {
      drawArc(ctx, arcs.december, toPx, '#5ac8fa', 'Dec', [6, 5]);
      drawArc(ctx, arcs.june, toPx, '#ffcc44', 'Jun', [6, 5]);
      drawArc(ctx, arcs.today, toPx, '#ff6b4a', 'Today', []);
      // sunrise / sunset markers on today's arc
      if (arcs.today.riseMin != null) marker(ctx, toPx(riseAz, 0), `Sunrise ${fmtClock(arcs.today.riseMin, h24)}`);
      if (arcs.today.setMin != null) marker(ctx, toPx(setAz, 0), `Sunset ${fmtClock(arcs.today.setMin, h24)}`);
    }

    // the sun now
    const s = sunNow();
    const sp = toPx(s.az, s.el);
    if (sp.p.infront) {
      ctx.beginPath(); ctx.arc(sp.px, sp.py, 13, 0, Math.PI * 2);
      ctx.fillStyle = s.el >= 0 ? 'rgba(255,214,10,0.95)' : 'rgba(120,120,160,0.8)'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke();
      label(ctx, s.el >= 0 ? 'Sun now' : 'Sun (below)', sp.px, sp.py - 22, 'rgba(255,255,255,0.95)');
    }
    // a hook for the tests: the cardinals and the current sun in normalized screen coords
    const cp = (az: number, el: number) => { const p = projectDir(dirOf(az, el), cam, HFOV, aspect); return { x: +p.x.toFixed(4), y: +p.y.toFixed(4), infront: p.infront }; };
    canvas.dataset.ar = JSON.stringify({ cardinals: { N: cp(0, 0), E: cp(90, 0), S: cp(180, 0), W: cp(270, 0) }, sun: { ...cp(s.az, s.el), el: +s.el.toFixed(2), az: +s.az.toFixed(2) } });
    canvas.setAttribute('aria-label', `The sun's path over the live camera view. ${arcs && arcs.today.polar === 0 ? `Today the sun rises in the ${compass16(riseAz)} and sets in the ${compass16(setAz)}; it is now ${s.el >= 0 ? `${fmtDeg(s.el)} above the horizon in the ${compass16(s.az)}` : 'below the horizon'}.` : ''} The times and bearings are listed below the view.`);
  };

  const drawArc = (ctx: CanvasRenderingContext2D, dp: DayPath, toPx: (az: number, el: number) => { px: number; py: number; p: any }, color: string, name: string, dash: number[]) => {
    ctx.setLineDash(dash); ctx.lineJoin = 'round';
    // a dark halo first, then the colour, so it reads over any background
    for (const pass of [['rgba(0,0,0,0.5)', 5], [color, 2.5]] as [string, number][]) {
      ctx.strokeStyle = pass[0]; ctx.lineWidth = pass[1]; ctx.beginPath(); let pen = false; let top: { px: number; py: number } | null = null, topEl = -90;
      for (const smp of dp.samples) {
        if (smp.elevation < -1) { pen = false; continue; }
        const q = toPx(smp.azimuth, Math.max(0, smp.elevation));
        if (q.p.infront && Math.abs(q.p.x) < 1.8 && Math.abs(q.p.y) < 1.8) { pen ? ctx.lineTo(q.px, q.py) : ctx.moveTo(q.px, q.py); pen = true; if (smp.elevation > topEl) { topEl = smp.elevation; top = { px: q.px, py: q.py }; } } else pen = false;
      }
      ctx.stroke();
      if (pass[0] === color && top) label(ctx, name, top.px, top.py - 12, color);
    }
    ctx.setLineDash([]);
  };
  const marker = (ctx: CanvasRenderingContext2D, q: { px: number; py: number; p: any }, text: string) => {
    if (!q.p.infront || Math.abs(q.p.x) > 1.3) return;
    ctx.beginPath(); ctx.arc(q.px, q.py, 5, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke();
    label(ctx, text, q.px, q.py + 16, 'rgba(255,255,255,0.95)');
  };
  const label = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) => {
    ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  };

  // =============================================================== location
  const computeArcs = () => {
    if (!m || !located) return;
    const n = new Date(), y = n.getFullYear(), mo = n.getMonth() + 1, d = n.getDate();
    arcs = solsticeArcs(m, y, mo, d, lat, lon, zoneOffsetFor(y, mo, d));
    gb = goldenBlue(arcs.today);
    riseAz = azAt(arcs.today, arcs.today.riseMin); setAz = azAt(arcs.today, arcs.today.setMin);
    renderFacts();
  };
  const findLocation = () => {
    clear(locStatus).append(note('Finding your location…', 'info'));
    findBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        findBtn.disabled = false; located = true; lat = pos.coords.latitude; lon = pos.coords.longitude;
        findBtn.setLabel('Update my location');
        clear(locStatus).append(note(`At ${lat.toFixed(3)}, ${lon.toFixed(3)} (±${Math.round(pos.coords.accuracy)} m) — latitude ${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}.`, 'ok'));
        if (m) computeArcs();
      },
      (e) => {
        findBtn.disabled = false;
        clear(locStatus).append(note(e.code === e.PERMISSION_DENIED
          ? 'Location was denied. Allow it for this site (the address-bar icon; on an iPhone, Settings → Privacy → Location Services → Safari), then try again.'
          : 'Couldn’t get a GPS fix. Go outside with a clear view of the sky and try again.', 'err'));
      },
      { enableHighAccuracy: true, maximumAge: 300000, timeout: 20000 });
  };

  onLeave('sunpath', () => { stopAr(); });

  root.append(
    card('Sun Path AR',
      note('Where the sun travels across your sky — rise, high point and set, today and at the summer and winter solstices, with the golden and blue hours. Point your phone at the sky to see the path drawn over the camera. Nothing is stored or sent.'),
      h('div', { class: 'sa-findrow' }, findBtn, h24Btn), locStatus),
    h('div', {}, factsCard),
    card('Point at the sky',
      h('div', { class: 'muted small' }, 'Hold the phone up and look through the camera; the sun’s path is drawn over the view. An aid — the overlay is lined up roughly (the camera’s exact field of view isn’t known).'),
      arBtn, arNote, arWrap),
  );
  factsCard.append(h('h3', { class: 'sa-title' }, 'The sun where you are'), factsBody);

  (async () => {
    try { m = await mathcore(); } catch { clear(locStatus).append(note('The sun engine could not be fetched. Try again.', 'err')); return; }
    if (!alive) return;
    if (located) computeArcs();
  })();
  findLocation();

  return () => { alive = false; stopAr(); wake.dispose(); };
};

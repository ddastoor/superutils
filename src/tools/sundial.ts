// Solar Time & Sundial Maker (potentials #245) — PC + mobile. Civil clocks keep a time-zone's mean time; the SUN keeps
// apparent solar time, which runs ahead or behind the clock through the year (the equation of time) and shifts with your
// longitude inside the zone. This shows the sun's own time where you stand, the equation of time for today and across the
// year, and makes a printable horizontal sundial for your latitude (true-north aligned via the World Magnetic Model).
// The astronomy is mathcore's m_sun (NOAA) and geo.wasm's WMM; here is the glue, the chart and the sundial layout. No host.
import { h, card, button, note, clear, field, input, type Mount } from '../ui';
import { mathcore, type Mathcore } from '../wasm/mathcore';
import { geo as geoEngine } from '../wasm/geo';
import {
  solarDay, solarTimeMin, eotYear, hourLineAngle, sundialHours, gnomonAngle, dialNorth, dialPoor,
  fmtClock, eotWords, fmtSigned, type SolarDay,
} from '../lib/solar';
import type { Page, Layer, Word } from '../lib/vecpage';
import { paintPage } from '../lib/vecpage';
import { loadNotoBytes } from '../lib/notofont';
import './sundial.css';

// the preview is drawn with a system font (so the heavy Noto files are NOT fetched at open — they load only on Save, for
// the PDF, which is the real output); the short hour labels look the same for a preview
const PREVIEW_FONT = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';

// the device's civil UTC offset (minutes east of UTC) on a given date — handles the zone's daylight saving for that date
const zoneOffsetFor = (y: number, mo: number, d: number) => -new Date(y, mo - 1, d, 12, 0, 0).getTimezoneOffset();

export const mount: Mount = (root) => {
  let alive = true;
  let m: Mathcore | null = null;
  let lat = 28.6139, lon = 77.209; // Delhi, a live example until you type your own or use your location
  let h24 = false;
  let tick = 0;
  let geoReady: Awaited<ReturnType<typeof geoEngine>> | null = null;

  // ---- location ----
  const latIn = input({ type: 'text', value: String(lat), attrs: { inputmode: 'decimal', 'aria-label': 'Latitude', style: 'width:8rem' }, onInput: () => read() });
  const lonIn = input({ type: 'text', value: String(lon), attrs: { inputmode: 'decimal', 'aria-label': 'Longitude', style: 'width:8rem' }, onInput: () => read() });
  const locBtn = button('Use my location', () => findLocation(), { icon: 'LocateFixed', small: true });
  const locStatus = h('div', { class: 'sd-locstatus muted small', role: 'status', 'aria-live': 'polite' });
  const h24btn = button('24-hour', () => { h24 = !h24; h24btn.setLabel(h24 ? '12-hour' : '24-hour'); renderNow(); renderDay(); }, { icon: 'Clock', small: true });

  // ---- "the sun's time now" ----
  const bigSolar = h('div', { class: 'sd-big' }, '—');
  const nowCivil = h('div', { class: 'sd-nowcivil muted' }, '');
  const eotLine = h('div', { class: 'sd-eot' }, '');
  const dayRows = h('div', { class: 'sd-rows' });

  // ---- the year's equation of time ----
  const chartTitle = h('div', { class: 'sd-charttitle' }, 'The equation of time through the year');
  const chartCap = h('div', { class: 'sd-chartcap muted small' }, 'How far the sun is ahead of (above the line) or behind (below) the clock, each day.');
  const chart = h('canvas', { class: 'sd-chart', role: 'img' }) as HTMLCanvasElement;

  // ---- the sundial ----
  const dialInfo = h('div', { class: 'sd-dialinfo' });
  const dialCanvas = h('canvas', { class: 'sd-dial', role: 'img' }) as HTMLCanvasElement;
  const dialNote = h('div', { class: 'sd-dialnote muted small' });
  const saveBtn = button('Save the sundial (PDF)', () => savePdf(), { icon: 'Download' });
  const savedLine = h('div', { class: 'sd-saved', role: 'status', 'aria-live': 'polite' });

  // =============================================================== compute
  const read = () => {
    const la = parseFloat(latIn.value.trim()), lo = parseFloat(lonIn.value.trim());
    if (Number.isFinite(la) && la >= -90 && la <= 90) lat = la;
    if (Number.isFinite(lo) && lo >= -180 && lo <= 180) lon = lo;
    loadGeo(); renderNow(); renderDay(); drawDial();
  };

  // the WMM declination for the true-north note is fetched only once the reader sets a real location (edits the latitude
  // / longitude or uses their location) — it is location-specific, and this keeps geo.wasm off the tab's open download
  let geoPending = false;
  const loadGeo = () => {
    if (geoReady || geoPending) return;
    geoPending = true;
    geoEngine().then((g) => { if (alive) { geoReady = g; renderDialInfo(); } }).catch(() => { geoPending = false; });
  };

  const today = () => { const n = new Date(); return [n.getFullYear(), n.getMonth() + 1, n.getDate()] as [number, number, number]; };

  const dayFor = (): SolarDay | null => {
    if (!m) return null;
    const [y, mo, d] = today();
    return solarDay(m, y, mo, d, lat, lon, zoneOffsetFor(y, mo, d));
  };

  const renderNow = () => {
    const sd = dayFor();
    if (!sd) return;
    const n = new Date();
    const civilMin = n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60;
    const st = solarTimeMin(civilMin, sd.solarNoonCivilMin);
    bigSolar.textContent = fmtClock(st, h24);
    nowCivil.textContent = `Your clock says ${fmtClock(civilMin, h24)} · the sun says ${fmtClock(st, h24)}`;
  };

  const renderDay = () => {
    const sd = dayFor();
    clear(dayRows);
    if (!sd) return;
    eotLine.replaceChildren(h('strong', {}, eotWords(sd.eotMin)), ` (equation of time ${fmtSigned(sd.eotMin)})`);
    const row = (label: string, value: string, sub?: string) =>
      h('div', { class: 'sd-row' }, h('span', { class: 'sd-rl muted' }, label), h('span', { class: 'sd-rv' }, value), sub ? h('span', { class: 'sd-rs muted small' }, sub) : '');
    dayRows.append(row('Sun highest (solar noon)', fmtClock(sd.solarNoonCivilMin, h24), 'on your clock'));
    if (sd.polar === 1) dayRows.append(row('Sunrise / sunset', 'the sun stays up all day', 'polar day'));
    else if (sd.polar === -1) dayRows.append(row('Sunrise / sunset', 'the sun stays down all day', 'polar night'));
    else {
      const civilRise = sd.riseCivilMin, civilSet = sd.setCivilMin;
      if (civilRise != null) dayRows.append(row('Sunrise', fmtClock(civilRise, h24), `sun time ${fmtClock(solarTimeMin(civilRise, sd.solarNoonCivilMin), h24)}`));
      if (civilSet != null) dayRows.append(row('Sunset', fmtClock(civilSet, h24), `sun time ${fmtClock(solarTimeMin(civilSet, sd.solarNoonCivilMin), h24)}`));
    }
  };

  // =============================================================== the year chart (one series, dataviz)
  const drawChart = () => {
    if (!m) return;
    const yr = eotYear(m, today()[0]);
    const cs = getComputedStyle(root);
    const col = (n: string, f: string) => (cs.getPropertyValue(n).trim() || f);
    const accent = col('--accent', '#3f6fff'), text = col('--text', '#111'), muted = col('--muted', '#777'), border = col('--border', '#ddd');
    const avail = Math.max(260, Math.min(640, (chart.parentElement?.clientWidth || 480) - 4));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = avail, H = Math.round(Math.min(260, Math.max(180, W * 0.42)));
    chart.style.width = `${W}px`; chart.style.height = `${H}px`;
    chart.width = Math.round(W * dpr); chart.height = Math.round(H * dpr);
    const ctx = chart.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const padL = 36, padR = 10, padT = 10, padB = 20;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const maxMag = Math.ceil(Math.max(...yr.map((p) => Math.abs(p.eot))) / 5) * 5; // symmetric, to a 5-min step
    const gridStep = maxMag <= 20 ? 5 : 10; // whole-minute grid labels
    const xOf = (day: number) => padL + ((day - 1) / (yr.length - 1)) * plotW;
    const yOf = (eot: number) => padT + (1 - (eot + maxMag) / (2 * maxMag)) * plotH;
    ctx.font = '11px system-ui, sans-serif'; ctx.textBaseline = 'middle';
    // y grid (recessive) + labels
    ctx.strokeStyle = border; ctx.fillStyle = muted; ctx.lineWidth = 1; ctx.textAlign = 'right';
    for (let v = -maxMag; v <= maxMag + 0.001; v += gridStep) {
      const y = yOf(v); ctx.globalAlpha = v === 0 ? 1 : 0.5;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillText(`${v > 0 ? '+' : ''}${v}`, padL - 5, y);
    }
    // x month ticks
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    const mNames = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
    for (let mo = 1; mo <= 12; mo++) {
      const day = yr.find((p) => p.date[1] === mo && p.date[2] === 1)?.day || 1;
      ctx.fillStyle = muted; ctx.fillText(mNames[mo - 1], xOf(day), H - padB + 4);
    }
    // the curve (one accent line)
    ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.beginPath();
    yr.forEach((p, i) => { const x = xOf(p.day), y = yOf(p.eot); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
    chart.setAttribute('aria-label', `The equation of time across ${today()[0]}: the sun runs from about ${fmtSigned(Math.min(...yr.map((p) => p.eot)))} (behind the clock, mid-February) to ${fmtSigned(Math.max(...yr.map((p) => p.eot)))} (ahead, early November).`);
  };

  // =============================================================== the sundial
  const renderDialInfo = () => {
    clear(dialInfo);
    const g = gnomonAngle(lat), nside = dialNorth(lat);
    dialInfo.append(
      h('div', { class: 'sd-row' }, h('span', { class: 'sd-rl muted' }, 'Latitude'), h('span', { class: 'sd-rv' }, `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? 'N' : 'S'}`)),
      h('div', { class: 'sd-row' }, h('span', { class: 'sd-rl muted' }, 'Gnomon (style) angle'), h('span', { class: 'sd-rv' }, `${g.toFixed(1)}°`), h('span', { class: 'sd-rs muted small' }, 'above the dial')),
      h('div', { class: 'sd-row' }, h('span', { class: 'sd-rl muted' }, 'Aim the noon line at'), h('span', { class: 'sd-rv' }, `true ${nside}`)),
    );
    const notes: HTMLElement[] = [];
    if (dialPoor(lat)) notes.push(note('Near the equator a flat (horizontal) sundial reads poorly — the hour lines crowd together. An equatorial dial (plate tilted to your latitude) works better here.', 'warn'));
    // true-north alignment via the WMM declination
    if (geoReady) {
      try {
        const dec = geoReady.declination(lat, lon, today()[0] + 0.96);
        const d = dec.declination;
        notes.push(note(`A compass points to magnetic north. Here the declination is ${Math.abs(d).toFixed(1)}° ${d >= 0 ? 'east' : 'west'}, so turn ${Math.abs(d).toFixed(1)}° ${d >= 0 ? 'west (left)' : 'east (right)'} from the compass to face true ${nside}.`, 'info'));
      } catch { /* engine not ready */ }
    }
    if (notes.length) dialInfo.append(...notes);
  };

  // build the printable sundial Page (A4 portrait): the dial fan + the gnomon template
  const buildPage = (): Page => {
    const w = 210, pageH = 297, margin = 16;
    const ink = '#111', faint = '#999', accent = '#1d4ed8';
    const layers: Layer[] = [];
    const words: Word[] = [];
    const g = gnomonAngle(lat), south = lat < 0, nside = dialNorth(lat);
    // --- the dial ---
    const cx = w / 2, footY = 180, R = 74, Rhalf = R + 6;
    // foot + the 6am–6pm base line (east–west) + a faint arc
    const base: Layer = { color: faint, width: 0.3, lines: [margin + 6, footY, w - margin - 6, footY] };
    const arc: number[] = [];
    for (let a = -90; a <= 90; a += 3) { const rad = a * Math.PI / 180; arc.push(cx + Math.sin(rad) * Rhalf, footY - Math.cos(rad) * Rhalf); }
    base.polys = [arc];
    layers.push(base);
    // half-hour lines (thin, no label) and whole-hour lines (thicker, labelled)
    const thin: Layer = { color: '#555', width: 0.3, lines: [] };
    const thick: Layer = { color: ink, width: 0.7, lines: [] };
    for (let h2 = 12; h2 <= 36; h2++) { // half-hours from 6:00 to 18:00
      const hour = h2 / 2;
      const Hdeg = (hour - 12) * 15;
      let a = hourLineAngle(lat, Hdeg); if (south) a = -a;
      const rad = a * Math.PI / 180, ex = cx + Math.sin(rad) * R, ey = footY - Math.cos(rad) * R;
      const whole = h2 % 2 === 0;
      (whole ? thick : thin).lines!.push(cx, footY, ex, ey);
      if (whole) {
        const lx = cx + Math.sin(rad) * (R + 6), ly = footY - Math.cos(rad) * (R + 6);
        const hh = hour % 12 || 12;
        words.push({ x: lx, y: ly + 1.2, size: 3.6, text: String(hh), bold: true, align: 'c' });
      }
    }
    layers.push(thin, thick);
    // the noon line (the style sits along it) — accent, toward the pole
    layers.push({ color: accent, width: 1, lines: [cx, footY, cx, footY - R] });
    // a dot at the foot
    layers.push({ color: ink, width: 0.3, fill: true, circles: [cx, footY, 1.1] });
    // titles
    words.push({ x: cx, y: margin + 4, size: 5, text: 'Horizontal sundial', bold: true, align: 'c' });
    words.push({ x: cx, y: margin + 10, size: 3.4, text: `for latitude ${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}`, align: 'c' });
    words.push({ x: cx, y: footY - R - 5, size: 3, text: `noon line — point to true ${nside}`, color: accent, align: 'c' });
    words.push({ x: cx, y: footY + 7, size: 2.8, text: 'Lay the dial flat; stand the gnomon upright along the noon line, its point (foot) at the centre dot.', color: faint, align: 'c' });
    // --- the gnomon template (below) ---
    const gy = 232, gLeft = cx - 42, gBase = 84, gH = gBase * Math.tan(g * Math.PI / 180);
    const gHc = Math.min(gH, 46); // keep it on the page; the style angle is what matters
    const gBc = gHc / Math.tan(g * Math.PI / 180);
    // triangle: foot (gLeft, gy) → north-end (gLeft+gBc, gy) → top (gLeft+gBc, gy-gHc); hypotenuse = the style
    const triX = gLeft, triY = gy;
    layers.push({ color: ink, width: 0.7, fill: false, polys: [[triX, triY, triX + gBc, triY, triX + gBc, triY - gHc]] });
    words.push({ x: triX - 1, y: triY + 4, size: 2.6, text: 'foot (centre)', color: faint, align: 'l' });
    words.push({ x: triX + gBc * 0.45, y: triY - gHc * 0.45 - 2, size: 3, text: `style — ${g.toFixed(1)}° (points at the pole)`, align: 'c' });
    words.push({ x: triX, y: gy - gHc - 6, size: 3.4, text: 'Gnomon: cut out this triangle', bold: true, align: 'l' });
    words.push({ x: triX, y: gy - gHc - 1.5, size: 2.8, text: 'Fold up along the base and stand it on the noon line, the right-angle corner at the foot.', color: faint, align: 'l' });
    // print-scale check line (100 mm)
    layers.push({ color: faint, width: 0.3, lines: [margin, pageH - 12, margin + 100, pageH - 12] });
    layers.push({ color: faint, width: 0.3, lines: [margin, pageH - 14, margin, pageH - 10, margin + 100, pageH - 14, margin + 100, pageH - 10] });
    words.push({ x: margin + 50, y: pageH - 16.5, size: 2.6, text: 'this line should measure 100 mm — print at 100 % (“Actual size”)', color: faint, align: 'c' });
    return { w, h: pageH, layers, words }; // in millimetres; pagesPdf/paintPage convert to points
  };

  const drawDial = () => {
    renderDialInfo();
    const pg = buildPage();
    const avail = Math.max(240, Math.min(560, (dialCanvas.parentElement?.clientWidth || 420) - 4));
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const s = avail / pg.w;
    dialCanvas.style.width = `${avail}px`; dialCanvas.style.height = `${pg.h * s}px`;
    dialCanvas.width = Math.round(avail * dpr); dialCanvas.height = Math.round(pg.h * s * dpr);
    const ctx = dialCanvas.getContext('2d')!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, avail, pg.h * s);
    paintPage(ctx, pg, s, PREVIEW_FONT);
    dialCanvas.setAttribute('aria-label', `A printable horizontal sundial for latitude ${Math.abs(lat).toFixed(1)} degrees ${lat >= 0 ? 'north' : 'south'}: hour lines from 6 am to 6 pm fanning from the foot, and a gnomon template at ${gnomonAngle(lat).toFixed(1)} degrees.`);
  };

  const savePdf = async () => {
    try {
      savedLine.replaceChildren(note('Making the PDF…', 'info'));
      const { mupdf } = await import('../lib/pdf');
      const mu = await mupdf();
      const { pagesPdf } = await import('../lib/vecpage');
      const fonts = await loadNotoBytes();
      const bytes = pagesPdf(mu, [buildPage()], { title: `Sundial ${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}`, creator: 'SuperUtils Solar Time & Sundial Maker', fonts });
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const name = `sundial-${Math.abs(lat).toFixed(1)}${lat >= 0 ? 'N' : 'S'}.pdf`;
      const { downloadBlob } = await import('../ui');
      downloadBlob(blob, name);
      savedLine.replaceChildren(note(`Saved ${name}. Print it at 100 % (“Actual size”), lay it flat and point the noon line to true ${dialNorth(lat)}.`, 'ok'));
    } catch (e) {
      savedLine.replaceChildren(note('The PDF could not be made. Try again.', 'err'));
    }
  };

  // =============================================================== location
  const findLocation = () => {
    if (!('geolocation' in navigator) || !navigator.geolocation) { clear(locStatus).append(note('This device has no location (GPS). Type your latitude and longitude instead.', 'warn')); return; }
    clear(locStatus).append(note('Finding your location…', 'info'));
    locBtn.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        locBtn.disabled = false;
        lat = pos.coords.latitude; lon = pos.coords.longitude;
        latIn.value = lat.toFixed(4); lonIn.value = lon.toFixed(4);
        clear(locStatus).append(note(`Located: ${lat.toFixed(4)}, ${lon.toFixed(4)} (±${Math.round(pos.coords.accuracy)} m).`, 'ok'));
        loadGeo(); renderNow(); renderDay(); drawDial();
      },
      (e) => {
        locBtn.disabled = false;
        clear(locStatus).append(note(e.code === e.PERMISSION_DENIED
          ? 'Location was denied. Allow it for this site (the address-bar icon; on an iPhone, Settings → Privacy → Location Services → Safari), or type your latitude and longitude.'
          : 'Couldn’t get a location fix. Type your latitude and longitude instead.', 'err'));
      },
      { enableHighAccuracy: true, maximumAge: 300000, timeout: 20000 });
  };

  // =============================================================== layout
  root.append(
    card('Where you stand',
      h('div', { class: 'sd-loc' },
        field('Latitude', latIn), field('Longitude', lonIn),
        h('div', { class: 'actions inline' }, locBtn, h24btn)),
      locStatus,
      h('div', { class: 'muted small' }, 'East longitude positive; solar times use your device’s clock and time zone.')),
    card('The sun’s time now',
      bigSolar, nowCivil, eotLine, dayRows),
    card('The equation of time',
      chartTitle, chartCap, h('div', { class: 'sd-chartwrap' }, chart)),
    card('Make a sundial for your latitude',
      dialInfo,
      h('div', { class: 'sd-dialwrap' }, dialCanvas),
      dialNote,
      h('div', { class: 'actions' }, saveBtn),
      savedLine),
    card('About',
      h('div', { class: 'muted small' },
        'A sundial tells apparent solar time — the real position of the sun, which differs from the clock by the equation of time (up to about 16 minutes) and by your longitude within the time zone. ',
        'The hour-line angles follow tan θ = sin(latitude) × tan(hour angle); the gnomon (the shadow-casting edge) is tilted up at your latitude and points at the celestial pole.')),
  );
  dialNote.textContent = 'Printed on A4 at 100 %. Lay it flat, outdoors; stand the gnomon upright along the noon line.';

  // =============================================================== boot
  (async () => {
    try { m = await mathcore(); } catch { clear(locStatus).append(note('The astronomy engine could not be fetched. Try again.', 'err')); return; }
    if (!alive) return;
    renderNow(); renderDay(); drawChart(); renderDialInfo(); drawDial();
    tick = window.setInterval(() => alive && renderNow(), 1000);
  })();

  const ro = new ResizeObserver(() => { if (alive && m) { drawChart(); drawDial(); } });
  ro.observe(root);
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const onTheme = () => { if (alive && m) drawChart(); };
  mq.addEventListener('change', onTheme);

  return () => {
    alive = false;
    if (tick) clearInterval(tick);
    ro.disconnect();
    mq.removeEventListener('change', onTheme);
  };
};

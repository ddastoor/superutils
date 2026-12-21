// Altitude & Trek Helper (potentials #243) — PC + mobile.
// Live GPS height above mean sea level (correcting WGS-84 ellipsoid altitude with the public-domain EGM96 15' geoid
// grid via geo.wasm's GeographicLib 12-point bicubic engine), day's climb & descent with hysteresis and an elevation
// profile, water's boiling point & air oxygen share at your altitude, and a Wilderness Medical Society (WMS)
// acclimatisation planner + signs of altitude sickness (an aid, not medical advice).
//
// Everything runs on the device; the 2.08 MB EGM96 grid (public/models/geoid/egm96-15.pgm) is fetched lazily on first
// GPS start or geoid lookup and freed from WASM memory on tab leave.
import { h, card, button, segmented, toggle, field, input, note, clear, errMsg, type Mount } from '../ui';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import {
  ellipsoidToMsl, metresToFeet, feetToMetres, pressureHpa, oxygenPctOfSeaLevel, effectiveO2Pct,
  boilingPointC, cToF, cookingHint, altitudeBand, planAcclimatisation,
  newClimbState, addClimbFix, TREK_PRESETS, ALTITUDE_SICKNESS_SIGNS,
  fmtAlt, fmtAltOneDec, fmtDelta, fmtGeoid, type AltUnit, type ClimbState,
} from '../lib/altitude';
import './altitude.css';

const GEOID_URL = `${import.meta.env.BASE_URL}models/geoid/egm96-15.pgm`;

export const mount: Mount = (root) => {
  let geo: Geo | null = null;
  let geoidReady = false;
  let geoidLoading: Promise<Geo> | null = null;

  let unit: AltUnit = 'm';
  let applyGeoid = true;
  let watchId: number | null = null;
  let climb: ClimbState = newClimbState();
  const wake = screenOn();

  // Active live GPS reading (null when not watching or before first altitude fix)
  let gpsRawAltM: number | null = null;
  let gpsGeoidNM: number | null = null;
  let gpsLat: number | null = null;
  let gpsLon: number | null = null;
  let gpsVAccM: number | null = null;
  let gpsHAccM: number | null = null;
  let gpsGotFixNoAlt = false;

  // Manual / check altitude (used whenever live GPS has no altitude yet, or user taps a preset / types an elevation)
  let manualAltM: number | null = 3500; // Leh default for immediate usefulness on open
  let manualLabel = 'Leh (Ladakh) — example';
  let manualGeoidText = '';

  const hasGeoApi = 'geolocation' in navigator && !!navigator.geolocation;

  /** Lazily load geo.wasm and fetch the 2.08 MB EGM96 PGM grid once while the tab is open. */
  const ensureGeoid = async (): Promise<Geo> => {
    if (geo && geoidReady && geo.geoidLoaded()) return geo;
    if (geoidLoading) return geoidLoading;
    geoidLoading = (async () => {
      const g = (geo ||= await geoEngine());
      if (!g.geoidLoaded()) {
        const res = await fetch(GEOID_URL);
        if (!res.ok) throw new Error(`Could not load EGM96 geoid grid (HTTP ${res.status})`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!g.geoidLoad(bytes)) throw new Error('EGM96 geoid grid file was invalid');
      }
      geoidReady = true;
      return g;
    })();
    try {
      return await geoidLoading;
    } finally {
      geoidLoading = null;
    }
  };

  /** Current effective altitude in metres (live GPS wins while running & has altitude; otherwise manual altitude). */
  const activeAltM = (): number | null => {
    if (gpsRawAltM != null) {
      return applyGeoid && gpsGeoidNM != null ? ellipsoidToMsl(gpsRawAltM, gpsGeoidNM) : gpsRawAltM;
    }
    return manualAltM;
  };

  // ---- Card 1: Live Altitude & Day's Climb ----
  const badge = h('div', { class: 'alt-badge muted' }, '');
  const bigVal = h('div', { class: 'alt-big' }, '—');
  const bigSub = h('div', { class: 'alt-sub muted' }, '');
  const geoidDetail = h('div', { class: 'alt-geoid-detail muted' }, '');
  const hero = h('div', { class: 'alt-hero' }, badge, bigVal, bigSub, geoidDetail);

  const startBtn = button('Start GPS', () => startGps(), { variant: 'primary', icon: 'Navigation' });
  const stopBtn = button('Stop', () => stopGps(), { icon: 'Square' });
  stopBtn.hidden = true;
  const resetBtn = button('Reset climb', () => resetClimb(), { icon: 'RotateCcw', small: true });
  const unitSeg = segmented<AltUnit>([['m', 'Metres (m)'], ['ft', 'Feet (ft)']], unit, (v) => {
    unit = v;
    syncManualInputsFromM();
    render();
  });
  const geoidTog = toggle('Correct WGS-84 GPS height to sea level (EGM96 geoid)', applyGeoid, (v) => {
    applyGeoid = v;
    render();
  });

  const stAscent = h('span', null, '0 m');
  const stDescent = h('span', null, '0 m');
  const stMin = h('span', null, '—');
  const stMax = h('span', null, '—');
  const climbStats = h('div', { class: 'alt-stats' },
    h('div', { class: 'alt-stat' }, h('span', { class: 'alt-k' }, 'Day’s climb'), stAscent),
    h('div', { class: 'alt-stat' }, h('span', { class: 'alt-k' }, 'Descent'), stDescent),
    h('div', { class: 'alt-stat' }, h('span', { class: 'alt-k' }, 'Lowest'), stMin),
    h('div', { class: 'alt-stat' }, h('span', { class: 'alt-k' }, 'Highest'), stMax),
  );
  const profileCanvas = h('canvas', { class: 'alt-profile', width: '600', height: '140', role: 'img', 'aria-label': 'Elevation profile for the day’s climb' }) as HTMLCanvasElement;
  const profileWrap = h('div', { class: 'alt-profile-wrap' }, profileCanvas);
  profileWrap.hidden = true;
  const gpsStatus = h('div', { class: 'alt-status', role: 'status', 'aria-live': 'polite' });

  // ---- Card 2: Boiling Point & Oxygen ----
  const valBoil = h('div', { class: 'alt-metric-v' }, '—');
  const valBoilSub = h('div', { class: 'alt-metric-s muted' }, '');
  const valPress = h('div', { class: 'alt-metric-v' }, '—');
  const valPressSub = h('div', { class: 'alt-metric-s muted' }, 'Standard atmosphere');
  const valO2 = h('div', { class: 'alt-metric-v' }, '—');
  const valO2Sub = h('div', { class: 'alt-metric-s muted' }, '');
  const o2BarFill = h('div', { class: 'alt-o2-fill' });
  const o2Bar = h('div', { class: 'alt-o2-bar', 'aria-hidden': 'true' }, o2BarFill);
  const cookLine = h('p', { class: 'alt-cook muted' }, '');
  const physGrid = h('div', { class: 'alt-metrics' },
    h('div', { class: 'alt-metric' }, h('div', { class: 'alt-k' }, 'Water boils at'), valBoil, valBoilSub),
    h('div', { class: 'alt-metric' }, h('div', { class: 'alt-k' }, 'Air pressure'), valPress, valPressSub),
    h('div', { class: 'alt-metric' }, h('div', { class: 'alt-k' }, 'Oxygen vs sea level'), valO2, valO2Sub, o2Bar),
  );

  // ---- Card 3: Check Any Altitude or Place (Geoid & Trek Lookup) ----
  const manualAltIn = input({ attrs: { type: 'number', step: '10', min: '-500', max: '29500', class: 'input alt-num', 'aria-label': 'Altitude to check' } }) as HTMLInputElement;
  const manualAltField = field('Altitude (m)', manualAltIn);
  const manualAltLbl = manualAltField.querySelector('.field-label') as HTMLElement;
  const coordsIn = input({ attrs: { type: 'text', class: 'input alt-coords', placeholder: 'e.g. 34.1526, 77.5771 (optional)', 'aria-label': 'Latitude and longitude for EGM96 geoid lookup' } }) as HTMLInputElement;
  const lookupBtn = button('Check EGM96 geoid here', () => doGeoidLookup(), { icon: 'Compass', small: true });
  const lookupOut = h('div', { class: 'alt-lookup-out', role: 'status', 'aria-live': 'polite' });

  const presetRow = h('div', { class: 'alt-presets' },
    ...TREK_PRESETS.map((p) => {
      const b = button(`${p.name} (${p.altM.toLocaleString()} m)`, () => {
        // Picking a preset stops displaying stale live GPS if not watching, or updates check fields cleanly
        manualAltM = p.altM;
        manualLabel = `${p.name} — ${p.region}`;
        coordsIn.value = `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`;
        manualGeoidText = '';
        if (watchId == null) { gpsRawAltM = null; gpsGeoidNM = null; }
        syncManualInputsFromM();
        // Also populate planner target if preset is high
        if (p.altM >= 3000) { targetSleepIn.value = String(unit === 'ft' ? Math.round(metresToFeet(p.altM)) : p.altM); }
        render();
        void doGeoidLookup(p.lat, p.lon, p.name);
      }, { small: true });
      b.classList.add('alt-preset-btn');
      return b;
    }),
  );

  manualAltIn.addEventListener('input', () => {
    const v = parseFloat(manualAltIn.value);
    if (!Number.isFinite(v)) { manualAltM = null; manualLabel = ''; render(); return; }
    manualAltM = unit === 'ft' ? feetToMetres(v) : v;
    manualLabel = 'Entered altitude';
    if (watchId == null) { gpsRawAltM = null; gpsGeoidNM = null; }
    render();
  });

  // ---- Card 4: Wilderness Medical Society (WMS) Acclimatisation & Safety ----
  const bandBox = h('div', { class: 'alt-band-box' });
  const startSleepIn = input({ attrs: { type: 'number', step: '50', min: '-500', max: '29500', class: 'input alt-num', value: '2500', 'aria-label': 'Starting sleeping altitude' } }) as HTMLInputElement;
  const targetSleepIn = input({ attrs: { type: 'number', step: '50', min: '-500', max: '29500', class: 'input alt-num', value: '5000', 'aria-label': 'Target sleeping altitude' } }) as HTMLInputElement;
  const startSleepField = field('Start sleeping altitude (m)', startSleepIn);
  const targetSleepField = field('Target sleeping altitude (m)', targetSleepIn);
  const startSleepLbl = startSleepField.querySelector('.field-label') as HTMLElement;
  const targetSleepLbl = targetSleepField.querySelector('.field-label') as HTMLElement;
  const planOut = h('div', { class: 'alt-plan-out' });

  startSleepIn.addEventListener('input', () => renderPlan());
  targetSleepIn.addEventListener('input', () => renderPlan());

  const signsList = h('div', { class: 'alt-signs' },
    ...ALTITUDE_SICKNESS_SIGNS.map((s) =>
      h('div', { class: `alt-sign alt-sign-${s.urgency}` },
        h('div', { class: 'alt-sign-h' }, h('strong', null, s.title)),
        h('p', { class: 'alt-sign-p' }, h('strong', null, 'Signs: '), s.signs),
        h('p', { class: 'alt-sign-p' }, h('strong', null, 'Action: '), s.action),
      ),
    ),
  );
  const signsDetails = h('details', { class: 'alt-details' },
    h('summary', { class: 'alt-summary' }, 'Signs of altitude sickness (AMS, HAPE, HACE) & what to do'),
    signsList,
  );

  // ---- Helpers ----
  let lastUnit: AltUnit = unit;
  function syncManualInputsFromM() {
    manualAltLbl.textContent = `Altitude (${unit})`;
    startSleepLbl.textContent = `Start sleeping altitude (${unit})`;
    targetSleepLbl.textContent = `Target sleeping altitude (${unit})`;
    if (manualAltM != null) {
      manualAltIn.value = String(Math.round(unit === 'ft' ? metresToFeet(manualAltM) : manualAltM));
    }
    if (lastUnit !== unit) {
      const conv = (el: HTMLInputElement) => {
        const v = parseFloat(el.value);
        if (!Number.isFinite(v)) return;
        const m = lastUnit === 'ft' ? feetToMetres(v) : v;
        el.value = String(Math.round(unit === 'ft' ? metresToFeet(m) : m));
      };
      conv(startSleepIn);
      conv(targetSleepIn);
      lastUnit = unit;
    }
  }

  function parseCoordsText(raw: string): [number, number] | null {
    const m = /^\s*([+-]?\d+(?:\.\d+)?)\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)\s*$/.exec(raw);
    if (!m) return null;
    const lat = Number(m[1]), lon = Number(m[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return [lat, lon];
  }

  async function doGeoidLookup(explicitLat?: number, explicitLon?: number, label?: string) {
    let lat = explicitLat, lon = explicitLon;
    if (lat == null || lon == null) {
      const parsed = parseCoordsText(coordsIn.value);
      if (!parsed) {
        clear(lookupOut).append(note('Type latitude and longitude as two numbers, e.g. 12.9716, 77.5946 (lat −90..90, lon −180..180).', 'warn'));
        return;
      }
      [lat, lon] = parsed;
    }
    clear(lookupOut).append(note('Loading EGM96 geoid grid (2.1 MB, once per visit)…', 'info'));
    try {
      const g = await ensureGeoid();
      const n = g.geoidHeight(lat, lon, true);
      if (n == null) {
        clear(lookupOut).append(note('Coordinates out of range for the EGM96 grid.', 'warn'));
        return;
      }
      const corr = -n; // what gets added to WGS-84 to reach MSL
      const corrSign = corr >= 0 ? `adds +${corr.toFixed(1)} m` : `subtracts ${Math.abs(corr).toFixed(1)} m`;
      const where = label ? `${label} (${lat.toFixed(4)}°, ${lon.toFixed(4)}°)` : `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
      manualGeoidText = `EGM96 geoid at ${where}: N = ${fmtGeoid(n)} — converting raw WGS-84 GPS altitude to mean sea level ${corrSign}.`;
      clear(lookupOut).append(note(manualGeoidText, 'ok'));
    } catch (e) {
      clear(lookupOut).append(note(`Could not load the EGM96 geoid grid: ${errMsg(e)}.`, 'err'));
    }
  }

  function drawProfile() {
    const pts = climb.points;
    if (pts.length < 2) { profileWrap.hidden = true; return; }
    profileWrap.hidden = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(260, profileCanvas.clientWidth || 560);
    const cssH = 128;
    if (profileCanvas.width !== Math.round(cssW * dpr) || profileCanvas.height !== Math.round(cssH * dpr)) {
      profileCanvas.width = Math.round(cssW * dpr);
      profileCanvas.height = Math.round(cssH * dpr);
    }
    const ctx = profileCanvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const cs = getComputedStyle(document.documentElement);
    const accent = cs.getPropertyValue('--accent').trim() || '#2563eb';
    const muted = cs.getPropertyValue('--muted').trim() || '#64748b';
    const border = cs.getPropertyValue('--border').trim() || '#cbd5e1';

    let minA = Infinity, maxA = -Infinity;
    for (const p of pts) { if (p.altM < minA) minA = p.altM; if (p.altM > maxA) maxA = p.altM; }
    const span = Math.max(10, maxA - minA);
    const padL = 8, padR = 8, padT = 18, padB = 20;
    const plotW = cssW - padL - padR, plotH = cssH - padT - padB;
    const xOf = (i: number) => padL + (i / (pts.length - 1)) * plotW;
    const yOf = (a: number) => padT + (1 - (a - minA) / span) * plotH;

    // Baseline
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT + plotH);
    ctx.lineTo(padL + plotW, padT + plotH);
    ctx.stroke();

    // Area fill
    ctx.beginPath();
    ctx.moveTo(xOf(0), padT + plotH);
    for (let i = 0; i < pts.length; i++) ctx.lineTo(xOf(i), yOf(pts[i].altM));
    ctx.lineTo(xOf(pts.length - 1), padT + plotH);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.14;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Line
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = xOf(i), y = yOf(pts[i].altM);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Min / Max labels
    ctx.fillStyle = muted;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(`High ${fmtAlt(maxA, unit)}`, padL, 2);
    ctx.textBaseline = 'bottom';
    ctx.fillText(`Low ${fmtAlt(minA, unit)}`, padL, cssH - 2);
    ctx.restore();
  }

  function renderPlan() {
    const rawS = parseFloat(startSleepIn.value), rawT = parseFloat(targetSleepIn.value);
    if (!Number.isFinite(rawS) || !Number.isFinite(rawT)) {
      clear(planOut).append(note('Enter both starting and target sleeping altitudes to build a WMS schedule.', 'info'));
      return;
    }
    const startM = unit === 'ft' ? feetToMetres(rawS) : rawS;
    const targetM = unit === 'ft' ? feetToMetres(rawT) : rawT;
    const plan = planAcclimatisation(startM, targetM);
    clear(planOut);
    if (plan.jumpWarning) planOut.append(note(plan.jumpWarning, 'warn'));
    planOut.append(h('p', { class: 'alt-plan-sum' }, plan.summary));
    if (plan.days.length) {
      const tbody = h('tbody', null,
        ...plan.days.map((d) =>
          h('tr', { class: d.isRest ? 'alt-row-rest' : '' },
            h('td', null, `Night ${d.day}`),
            h('td', null, fmtAlt(d.sleepM, unit)),
            h('td', null, d.isRest ? 'Rest (+0)' : `+${fmtDelta(d.gainM, unit)}`),
            h('td', null, d.note),
          ),
        ),
      );
      planOut.append(
        h('div', { class: 'alt-table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Acclimatisation sleeping-altitude schedule' },
          h('table', { class: 'alt-table' },
            h('thead', null, h('tr', null, h('th', null, 'Night'), h('th', null, 'Sleep at'), h('th', null, 'Gain'), h('th', null, 'Guidance'))),
            tbody,
          ),
        ),
      );
    }
  }

  function render() {
    const m = activeAltM();
    const otherUnit: AltUnit = unit === 'm' ? 'ft' : 'm';

    if (gpsRawAltM != null && m != null) {
      badge.textContent = applyGeoid && gpsGeoidNM != null
        ? 'Live GPS · above sea level (EGM96 corrected)'
        : 'Live GPS · raw WGS-84 ellipsoid height';
      bigVal.textContent = fmtAlt(m, unit);
      bigSub.textContent = `${fmtAlt(m, otherUnit)}${gpsVAccM != null ? ` · vertical accuracy ± ${fmtDelta(gpsVAccM, unit)}` : ''}`;
      if (gpsGeoidNM != null) {
        geoidDetail.textContent = applyGeoid
          ? `WGS-84 ${fmtAltOneDec(gpsRawAltM, 'm')} − geoid N (${fmtGeoid(gpsGeoidNM)}) = ${fmtAltOneDec(m, 'm')} MSL`
          : `EGM96 geoid separation here is ${fmtGeoid(gpsGeoidNM)} (correction switched off)`;
      } else {
        geoidDetail.textContent = '';
      }
    } else if (m != null) {
      badge.textContent = watchId != null
        ? (gpsGotFixNoAlt ? 'GPS fix has no altitude yet — showing checked altitude' : 'Waiting for GPS altitude — showing checked altitude')
        : (manualLabel || 'Checked altitude');
      bigVal.textContent = fmtAlt(m, unit);
      bigSub.textContent = fmtAlt(m, otherUnit);
      geoidDetail.textContent = gpsLat != null && gpsLon != null && gpsGeoidNM != null
        ? `GPS position ${gpsLat.toFixed(4)}°, ${gpsLon.toFixed(4)}° (EGM96 geoid N = ${fmtGeoid(gpsGeoidNM)})`
        : '';
    } else {
      badge.textContent = watchId != null ? 'Finding GPS altitude…' : 'Enter an altitude or start GPS';
      bigVal.textContent = '—';
      bigSub.textContent = '';
      geoidDetail.textContent = '';
    }

    // Climb stats
    stAscent.textContent = `+${fmtDelta(climb.ascentM, unit)}`;
    stDescent.textContent = `−${fmtDelta(climb.descentM, unit)}`;
    stMin.textContent = climb.minM != null ? fmtAlt(climb.minM, unit) : '—';
    stMax.textContent = climb.maxM != null ? fmtAlt(climb.maxM, unit) : '—';
    drawProfile();

    // Boiling point, pressure & oxygen
    if (m != null) {
      const pHpa = pressureHpa(m);
      const boilC = boilingPointC(m);
      const o2Share = oxygenPctOfSeaLevel(m);
      const effO2 = effectiveO2Pct(m);
      valBoil.textContent = `${boilC.toFixed(1)} °C`;
      valBoilSub.textContent = `${cToF(boilC).toFixed(1)} °F`;
      valPress.textContent = `${Math.round(pHpa)} hPa`;
      valPressSub.textContent = `${(pHpa / 1013.25 * 100).toFixed(0)}% of sea level`;
      valO2.textContent = `${o2Share.toFixed(1)}%`;
      valO2Sub.textContent = `Like ${effO2.toFixed(1)}% O₂ at sea level`;
      o2BarFill.style.width = `${Math.max(4, Math.min(100, o2Share))}%`;
      cookLine.textContent = cookingHint(boilC);

      const b = altitudeBand(m);
      clear(bandBox).append(
        note(`${b.label} (${b.range}): ${b.summary}`, b.tone),
      );
    } else {
      valBoil.textContent = '—'; valBoilSub.textContent = '';
      valPress.textContent = '—'; valPressSub.textContent = '';
      valO2.textContent = '—'; valO2Sub.textContent = '';
      o2BarFill.style.width = '0%';
      cookLine.textContent = '';
      clear(bandBox);
    }

    renderPlan();
  }

  // ---- Geolocation watch ----
  const onPos = (pos: GeolocationPosition) => {
    const c = pos.coords;
    gpsLat = c.latitude;
    gpsLon = c.longitude;
    gpsHAccM = c.accuracy != null && Number.isFinite(c.accuracy) ? c.accuracy : null;
    gpsVAccM = c.altitudeAccuracy != null && Number.isFinite(c.altitudeAccuracy) ? c.altitudeAccuracy : null;
    if (geo && geo.geoidLoaded()) {
      gpsGeoidNM = geo.geoidHeight(c.latitude, c.longitude, true);
    }
    if (c.altitude != null && Number.isFinite(c.altitude)) {
      gpsGotFixNoAlt = false;
      gpsRawAltM = c.altitude;
      const msl = applyGeoid && gpsGeoidNM != null ? ellipsoidToMsl(c.altitude, gpsGeoidNM) : c.altitude;
      const res = addClimbFix(climb, msl, pos.timestamp || Date.now(), gpsVAccM);
      climb = res.state;
      clear(gpsStatus);
      if (gpsHAccM != null && gpsHAccM > 40) {
        gpsStatus.append(note(`GPS fix received (± ${Math.round(gpsHAccM)} m horizontal). Step into the open sky for steadier altitude.`, 'info'));
      }
    } else {
      gpsGotFixNoAlt = true;
      clear(gpsStatus).append(note('Your device returned a position but no altitude yet (common indoors or on desktop Wi-Fi). Go outside with a clear sky for satellite altitude, or use “Check any altitude or place” below.', 'warn'));
    }
    render();
  };

  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      stopGps();
      clear(gpsStatus).append(note('Location was denied. Allow it for this site in your browser settings, then press Start GPS again — or use “Check any altitude or place” below without GPS.', 'err'));
      return;
    }
    clear(gpsStatus).append(note(
      e.code === e.POSITION_UNAVAILABLE
        ? 'No GPS fix yet — step outside with a clear view of the sky. Still trying…'
        : 'Finding GPS is taking a while — still trying…',
      'warn',
    ));
  };

  async function startGps() {
    if (!hasGeoApi || watchId != null) return;
    startBtn.disabled = true;
    clear(gpsStatus).append(note('Loading EGM96 geoid grid (2.1 MB, once per visit) and starting GPS…', 'info'));
    try {
      await ensureGeoid();
    } catch (e) {
      startBtn.disabled = false;
      clear(gpsStatus).append(note(`Could not load the EGM96 geoid grid: ${errMsg(e)}. Try again.`, 'err'));
      return;
    }
    startBtn.disabled = false;
    try {
      watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch {
      clear(gpsStatus).append(note('Could not start location on this device.', 'err'));
      return;
    }
    wake.on();
    startBtn.hidden = true;
    stopBtn.hidden = false;
    clear(gpsStatus).append(note('Watching GPS altitude… go outside with an open sky for the best vertical accuracy.', 'info'));
    render();
  }

  function stopGps() {
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    wake.off();
    startBtn.hidden = false;
    stopBtn.hidden = true;
    clear(gpsStatus);
    render();
  }

  function resetClimb() {
    climb = newClimbState();
    if (gpsRawAltM != null) {
      const m = activeAltM();
      if (m != null) climb = addClimbFix(climb, m, Date.now(), gpsVAccM).state;
    }
    render();
  }

  const cleanup = () => {
    stopGps();
    if (geo && geo.geoidLoaded()) geo.geoidFree();
    geoidReady = false;
  };
  onLeave('altitude', cleanup);

  if (!hasGeoApi) {
    startBtn.disabled = true;
    gpsStatus.append(note('This browser does not expose GPS location, so live altitude tracking is unavailable — you can still use the EGM96 geoid lookup, boiling point, oxygen share and WMS acclimatisation planner below.', 'warn'));
  }

  // ---- Mount DOM ----
  syncManualInputsFromM();
  root.append(
    card('Altitude & Day’s Climb',
      hero,
      h('div', { class: 'alt-controls' }, startBtn, stopBtn, resetBtn),
      h('div', { class: 'alt-opts' }, unitSeg, geoidTog),
      gpsStatus,
      climbStats,
      profileWrap,
    ),
    card('Boiling Point & Oxygen', physGrid, cookLine),
    card('Check Any Altitude or Place',
      presetRow,
      h('div', { class: 'alt-check-grid' },
        manualAltField,
        field('Coordinates for EGM96 geoid offset', h('div', { class: 'alt-coord-row' }, coordsIn, lookupBtn)),
      ),
      lookupOut,
    ),
    card('Acclimatisation & Altitude Safety (WMS > 3,000 m)',
      bandBox,
      h('div', { class: 'alt-plan-inputs' },
        startSleepField,
        targetSleepField,
      ),
      planOut,
      signsDetails,
      note('An aid for trek planning — not medical advice. Always consult a doctor before high-altitude travel, never ascend with symptoms of altitude sickness, and descend immediately if severe symptoms appear.', 'warn'),
    ),
    note('GPS phones report height above the WGS-84 ellipsoid, which differs from sea level by up to ~107 m in the Indian Ocean and ~86 m in Bengaluru. This tab subtracts the public-domain EGM96 15′ geoid undulation (GeographicLib bicubic engine in WebAssembly) right on your device. Nothing is stored or sent.'),
  );
  render();

  return () => { cleanup(); wake.dispose(); };
};

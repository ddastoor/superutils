// Auto & Taxi Fare Meter (potentials #161) — mobile only.
// GPS trip meter with user-entered city rates (no baked, stale tariffs): measures ride distance (geo.wasm's WGS-84
// geodesic inverse) and traffic waiting time while open, calculates the live fare with base/distance/waiting/night
// surcharge/extras breakdown, and compares against the driver's physical meter. Bookmarkable #/faremeter?… links
// save your city's tariff without storing anything on a server or in browser storage.
import { h, card, button, segmented, toggle, field, input, select, note, clear, copy, errMsg, type Mount } from '../ui';
import { geo as geoEngine, type Geo } from '../wasm/geo';
import { screenOn } from '../lib/wakelock';
import { onLeave } from '../lifecycle';
import {
  DEFAULT_TARIFF, cleanTariff, computeFare, compareMeter,
  newRide, addRideFix, tickWait, encodeTariffHash, parseTariffHash,
  fmtMoney, fmtRideDist, fmtDur, buildReceiptText,
  type Tariff, type RideState, type DistUnit,
} from '../lib/faremeter';
import './faremeter.css';

export const mount: Mount = (root) => {
  let geo: Geo | null = null;
  let tariff: Tariff = parseTariffHash(location.hash) ?? { ...DEFAULT_TARIFF };
  let ride: RideState = newRide();
  let nightOn = false;
  let running = false;
  let paused = false;
  let watchId: number | null = null;
  let waitTimer = 0;
  let lastAcc: number | null = null;
  const wake = screenOn();

  const loadGeo = async () => (geo ||= await geoEngine());

  // ---- Feature detection (standing rule) ----
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    root.append(card('Auto & Taxi Fare Meter',
      note('Sorry — your phone doesn’t support location (GPS), which this fare meter needs. Open this on your phone (Android Chrome or iPhone Safari) with Location switched on.', 'warn')));
    return () => wake.dispose();
  }

  // ---- Card 1: Live Fare Meter ----
  const stateBadge = h('div', { class: 'fm-badge muted' }, 'Ready — enter your city’s rates below and press Start ride');
  const bigFare = h('div', { class: 'fm-big' }, fmtMoney(tariff.baseFare, tariff.currency));
  const nightPill = h('div', { class: 'fm-pill', hidden: true }, '');
  const hero = h('div', { class: 'fm-hero' }, stateBadge, bigFare, nightPill);

  const stDist = h('span', null, `0.00 ${tariff.unit}`);
  const stWait = h('span', null, '0 s');
  const stMove = h('span', null, '0 s');
  const stSpeed = h('span', null, '0');
  const stats = h('div', { class: 'fm-stats' },
    h('div', { class: 'fm-stat' }, h('span', { class: 'fm-k' }, 'Distance'), stDist),
    h('div', { class: 'fm-stat' }, h('span', { class: 'fm-k' }, 'Waiting'), stWait),
    h('div', { class: 'fm-stat' }, h('span', { class: 'fm-k' }, 'Moving'), stMove),
    h('div', { class: 'fm-stat' }, h('span', { class: 'fm-k' }, 'Speed'), stSpeed),
  );

  const startBtn = button('Start ride', () => void start(), { variant: 'primary', icon: 'Play' });
  const pauseBtn = button('Pause', () => togglePause(), { icon: 'Pause' });
  pauseBtn.hidden = true;
  const stopBtn = button('End ride', () => stop(), { icon: 'Square' });
  stopBtn.hidden = true;
  const resetBtn = button('Reset', () => reset(), { icon: 'RotateCcw', small: true });
  const copyReceiptBtn = button('Copy breakdown', () => void doCopyReceipt(), { icon: 'Copy', small: true });

  const nightTog = toggle(`Night fare (+${tariff.nightPct}%)`, nightOn, (v) => { nightOn = v; render(); });
  const nightLabelEl = nightTog.querySelector('.switch-label') as HTMLElement;

  const statusBox = h('div', { class: 'fm-status', role: 'status', 'aria-live': 'polite' });
  const accLine = h('div', { class: 'fm-acc muted' }, '');

  // Breakdown list
  const breakdownBox = h('div', { class: 'fm-breakdown' });

  // Compare against driver's meter
  const driverIn = input({ type: 'number', min: 0, step: '1', placeholder: 'e.g. 120', attrs: { class: 'input fm-num', 'aria-label': 'Driver’s meter reading' } }) as HTMLInputElement;
  const compareOut = h('div', { class: 'fm-compare-out', role: 'status', 'aria-live': 'polite' });
  driverIn.addEventListener('input', () => renderCompare());

  // ---- Card 2: Your City's Rate Card (user-entered, no stale baked charts) ----
  const numIn = (val: number, step: string, label: string, onVal: (n: number) => void) => {
    const el = input({
      type: 'number', value: val, min: 0, step,
      attrs: { class: 'input fm-num', 'aria-label': label },
      onInput: (s) => { const n = parseFloat(s); onVal(Number.isFinite(n) && n >= 0 ? n : 0); render(); },
    }) as HTMLInputElement;
    return el;
  };
  const nameIn = input({
    value: tariff.name, placeholder: 'e.g. My city auto / Airport cab',
    attrs: { class: 'input', maxlength: '48', 'aria-label': 'Tariff label (optional)' },
    onInput: (s) => { tariff.name = s.trim(); },
  }) as HTMLInputElement;
  const curIn = input({
    value: tariff.currency, placeholder: '₹',
    attrs: { class: 'input fm-cur', maxlength: '6', 'aria-label': 'Currency symbol' },
    onInput: (s) => { tariff.currency = s.trim() || '₹'; render(); },
  }) as HTMLInputElement;
  const unitSeg = segmented<DistUnit>([['km', 'km'], ['mi', 'miles']], tariff.unit, (v) => {
    tariff.unit = v;
    baseDistLbl.textContent = `Included in base (${v})`;
    perUnitLbl.textContent = `Rate per extra ${v}`;
    simDistLbl.textContent = `Distance (${v})`;
    render();
  });

  const baseFareIn = numIn(tariff.baseFare, '1', 'Base / minimum fare', (n) => { tariff.baseFare = n; });
  const baseDistIn = numIn(tariff.baseDist, '0.1', 'Distance included in base fare', (n) => { tariff.baseDist = n; });
  const perUnitIn = numIn(tariff.perUnit, '0.5', 'Rate per extra km or mile', (n) => { tariff.perUnit = n; });
  const waitPerMinIn = numIn(tariff.waitPerMin, '0.5', 'Waiting charge per minute', (n) => { tariff.waitPerMin = n; });
  const freeWaitIn = numIn(tariff.freeWaitMin, '1', 'Free waiting grace minutes', (n) => { tariff.freeWaitMin = n; });
  const nightPctIn = numIn(tariff.nightPct, '5', 'Night surcharge percentage', (n) => { tariff.nightPct = Math.min(500, n); });
  const extrasIn = numIn(tariff.extras, '1', 'Extras (luggage, toll, booking)', (n) => { tariff.extras = n; });
  const roundSel = select<'0' | '1' | '5' | '10'>(
    [['0', 'Exact (2 decimals)'], ['1', 'Nearest 1'], ['5', 'Nearest 5'], ['10', 'Nearest 10']],
    String(tariff.roundTo) as '0' | '1' | '5' | '10',
    (v) => { tariff.roundTo = Number(v); render(); },
    'Fare rounding',
  );

  const baseDistField = field(`Included in base (${tariff.unit})`, baseDistIn);
  const perUnitField = field(`Rate per extra ${tariff.unit}`, perUnitIn);
  const baseDistLbl = baseDistField.querySelector('.field-label') as HTMLElement;
  const perUnitLbl = perUnitField.querySelector('.field-label') as HTMLElement;

  const copyTariffBtn = button('Copy link for this tariff', () => void doCopyTariff(), { icon: 'Link', small: true });
  const tariffStatus = h('div', { class: 'fm-tariff-status', role: 'status', 'aria-live': 'polite' });

  // ---- Card 3: Quick Manual Check (optional — verify a known distance & waiting time) ----
  const simDistIn = input({ type: 'number', min: 0, step: '0.1', placeholder: 'e.g. 6.5', attrs: { class: 'input fm-num', 'aria-label': 'Check distance' } }) as HTMLInputElement;
  const simWaitIn = input({ type: 'number', min: 0, step: '1', placeholder: 'e.g. 8', attrs: { class: 'input fm-num', 'aria-label': 'Check waiting minutes' } }) as HTMLInputElement;
  const simDistField = field(`Distance (${tariff.unit})`, simDistIn);
  const simDistLbl = simDistField.querySelector('.field-label') as HTMLElement;
  const simOut = h('div', { class: 'fm-sim-out' });
  const renderSim = () => {
    const d = parseFloat(simDistIn.value);
    const w = parseFloat(simWaitIn.value);
    if (!Number.isFinite(d) && !Number.isFinite(w)) { clear(simOut); return; }
    const distM = (Number.isFinite(d) && d > 0 ? d : 0) * (tariff.unit === 'mi' ? 1609.344 : 1000);
    const waitMs = (Number.isFinite(w) && w > 0 ? w : 0) * 60000;
    const f = computeFare(tariff, distM, waitMs, nightOn);
    clear(simOut).append(
      note(`Estimated fare for ${f.distUnits.toFixed(2)} ${tariff.unit} + ${f.totalWaitMin.toFixed(0)} min waiting${nightOn ? ' (night)' : ''}: ${fmtMoney(f.total, tariff.currency)} (base ${fmtMoney(f.baseCharge, tariff.currency)} + distance ${fmtMoney(f.distanceCharge, tariff.currency)} + waiting ${fmtMoney(f.waitingCharge, tariff.currency)}${f.nightSurcharge > 0 ? ` + night ${fmtMoney(f.nightSurcharge, tariff.currency)}` : ''}${f.extrasCharge > 0 ? ` + extras ${fmtMoney(f.extrasCharge, tariff.currency)}` : ''}).`, 'ok'),
    );
  };
  simDistIn.addEventListener('input', renderSim);
  simWaitIn.addEventListener('input', renderSim);

  // ---- Actions ----
  const onPos = (pos: GeolocationPosition) => {
    if (!running || paused) return;
    const c = pos.coords;
    lastAcc = c.accuracy != null && Number.isFinite(c.accuracy) ? c.accuracy : null;
    const distFn = geo ? (a1: number, o1: number, a2: number, o2: number) => geo!.inverse(a1, o1, a2, o2).metres : undefined;
    const res = addRideFix(ride, {
      lat: c.latitude, lon: c.longitude, t: pos.timestamp || Date.now(),
      speed: (c as any).speed, accuracy: c.accuracy,
    }, distFn);
    ride = res.state;
    if (statusBox.querySelector('.note-warn, .note-err')) clear(statusBox);
    accLine.textContent = lastAcc != null
      ? `GPS accuracy: ± ${Math.round(lastAcc)} m${lastAcc > 35 ? ' — hold near a window for a cleaner track' : ''}`
      : '';
    render();
  };

  const onErr = (e: GeolocationPositionError) => {
    if (e.code === e.PERMISSION_DENIED) {
      stop();
      clear(statusBox).append(note('Location was denied. Allow it for this site (the icon in the address bar; on iPhone, Settings → Privacy → Location Services → Safari), then press Start ride again.', 'err'));
      return;
    }
    if (ride.fixes > 0) return;
    clear(statusBox).append(note(
      e.code === e.POSITION_UNAVAILABLE
        ? 'No GPS fix yet — hold the phone near a window or outdoors. Still trying…'
        : 'Finding GPS is taking a while — still trying…',
      'warn',
    ));
  };

  async function start() {
    if (running) return;
    startBtn.disabled = true;
    clear(statusBox).append(note('Starting GPS ride meter…', 'info'));
    try {
      await loadGeo();
    } catch (e) {
      startBtn.disabled = false;
      clear(statusBox).append(note(`Could not load the distance engine: ${errMsg(e)}. Try again.`, 'err'));
      return;
    }
    startBtn.disabled = false;
    try {
      watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    } catch {
      clear(statusBox).append(note('Could not start location on this device.', 'err'));
      return;
    }
    running = true;
    paused = false;
    wake.on();
    clearInterval(waitTimer);
    waitTimer = window.setInterval(() => {
      if (!running || paused) return;
      const next = tickWait(ride, Date.now());
      if (next !== ride) { ride = next; render(); }
    }, 1000);
    clear(statusBox);
    render();
  }

  function togglePause() {
    if (!running) return;
    paused = !paused;
    if (!paused && ride.lastFix) {
      // Advance lastTickT to now so paused time is not billed as waiting time
      ride = { ...ride, lastTickT: Date.now() };
    }
    render();
  }

  function stop() {
    running = false;
    paused = false;
    if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    clearInterval(waitTimer); waitTimer = 0;
    wake.off();
    render();
  }

  function reset() {
    stop();
    ride = newRide();
    lastAcc = null;
    driverIn.value = '';
    accLine.textContent = '';
    clear(statusBox);
    clear(compareOut);
    render();
  }

  async function doCopyTariff() {
    const url = `${location.origin}${location.pathname}#/faremeter?${encodeTariffHash(tariff)}`;
    try {
      await copy(url);
      clear(tariffStatus).append(note('Tariff link copied — bookmark or open it next time to restore your city’s rates.', 'ok'));
    } catch {
      clear(tariffStatus).append(note(url, 'info'));
    }
  }

  async function doCopyReceipt() {
    const drv = parseFloat(driverIn.value);
    const txt = buildReceiptText(tariff, ride, nightOn, Number.isFinite(drv) ? drv : null);
    try {
      await copy(txt);
      clear(statusBox).append(note('Fare breakdown copied.', 'ok'));
    } catch {
      clear(statusBox).append(note('Could not copy to clipboard on this browser.', 'warn'));
    }
  }

  function renderCompare() {
    const t = cleanTariff(tariff);
    const f = computeFare(t, ride.distM, ride.waitingMs, nightOn);
    const raw = driverIn.value.trim();
    if (!raw) { clear(compareOut); return; }
    const v = parseFloat(raw);
    const cmp = compareMeter(f.total, v, t.currency);
    if (!cmp) { clear(compareOut); return; }
    const kind = cmp.verdict === 'match' ? 'ok' : cmp.verdict === 'high' ? 'warn' : 'info';
    clear(compareOut).append(note(cmp.text, kind));
  }

  function render() {
    const t = cleanTariff(tariff);
    const f = computeFare(t, ride.distM, ride.waitingMs, nightOn);
    nightLabelEl.textContent = `Night fare (+${t.nightPct}%)`;

    if (running && paused) stateBadge.textContent = 'Paused — distance & waiting held';
    else if (running && ride.fixes === 0) stateBadge.textContent = 'Watching GPS — waiting for first fix…';
    else if (running && ride.status === 'moving') stateBadge.textContent = `Moving${t.name ? ` · ${t.name}` : ''}`;
    else if (running && ride.status === 'waiting') stateBadge.textContent = `Stopped / traffic waiting${t.name ? ` · ${t.name}` : ''}`;
    else if (ride.fixes > 0) stateBadge.textContent = `Ride ended${t.name ? ` · ${t.name}` : ''}`;
    else stateBadge.textContent = t.name ? `Ready · ${t.name}` : 'Ready — check your city’s rates below and press Start ride';

    bigFare.textContent = fmtMoney(f.total, t.currency);
    nightPill.hidden = !nightOn;
    if (nightOn) nightPill.textContent = `Night fare active (+${t.nightPct}%)`;

    stDist.textContent = fmtRideDist(ride.distM, t.unit);
    stWait.textContent = fmtDur(ride.waitingMs);
    stMove.textContent = fmtDur(ride.movingMs);
    const spd = t.unit === 'mi' ? ride.speedMps * 2.2369362920544 : ride.speedMps * 3.6;
    stSpeed.textContent = `${Math.round(spd)} ${t.unit === 'mi' ? 'mph' : 'km/h'}`;

    startBtn.hidden = running;
    pauseBtn.hidden = !running;
    stopBtn.hidden = !running;
    pauseBtn.setLabel(paused ? 'Resume' : 'Pause');

    const rows: [string, string][] = [
      [`Base fare (first ${t.baseDist} ${t.unit})`, fmtMoney(f.baseCharge, t.currency)],
      [`Extra distance (${f.extraDistUnits.toFixed(2)} ${t.unit} × ${fmtMoney(t.perUnit, t.currency)})`, fmtMoney(f.distanceCharge, t.currency)],
      [`Waiting (${f.billableWaitMin.toFixed(1)} min billable of ${f.totalWaitMin.toFixed(1)} min)`, fmtMoney(f.waitingCharge, t.currency)],
    ];
    if (nightOn) rows.push([`Night surcharge (+${t.nightPct}%)`, fmtMoney(f.nightSurcharge, t.currency)]);
    if (f.extrasCharge > 0) rows.push(['Extras (luggage / toll)', fmtMoney(f.extrasCharge, t.currency)]);
    clear(breakdownBox).append(
      ...rows.map(([k, v]) => h('div', { class: 'fm-row' }, h('span', null, k), h('strong', null, v))),
    );

    renderCompare();
    renderSim();
  }

  onLeave('faremeter', stop);

  // ---- Mount DOM ----
  root.append(
    card('Live Fare Meter',
      hero,
      h('div', { class: 'fm-controls' }, startBtn, pauseBtn, stopBtn, resetBtn, copyReceiptBtn),
      h('div', { class: 'fm-night-row' }, nightTog),
      accLine,
      statusBox,
      stats,
      breakdownBox,
      h('div', { class: 'fm-compare' },
        field('Compare with driver’s meter', driverIn),
        compareOut,
      ),
    ),
    card('Your City’s Rate Card',
      note('Enter your city’s official auto or taxi tariff — no baked rates that go out of date. Use “Copy link for this tariff” to bookmark your city’s chart for next time.', 'info'),
      h('div', { class: 'fm-rate-top' },
        field('Label (optional)', nameIn),
        field('Currency', curIn),
        field('Distance unit', unitSeg),
      ),
      h('div', { class: 'fm-rate-grid' },
        field('Base / minimum fare', baseFareIn),
        baseDistField,
        perUnitField,
        field('Waiting charge / min', waitPerMinIn),
        field('Free waiting (min)', freeWaitIn),
        field('Night surcharge (%)', nightPctIn),
        field('Extras (luggage / toll)', extrasIn),
        field('Rounding', roundSel),
      ),
      h('div', { class: 'fm-tariff-actions' }, copyTariffBtn),
      tariffStatus,
    ),
    card('Check a Ride by Distance & Waiting',
      h('div', { class: 'fm-sim-grid' },
        simDistField,
        field('Total waiting (min)', simWaitIn),
      ),
      simOut,
    ),
    note('Keep this tab open with the screen on during the ride (the screen wake lock stays on while running). GPS readings can vary slightly under flyovers or tall buildings — this is an independent estimate to spot obvious meter tampering, not a legally certified taximeter. Nothing is stored or sent.'),
  );
  render();

  return () => { stop(); wake.dispose(); };
};

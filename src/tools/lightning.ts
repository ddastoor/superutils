// Lightning Distance (potentials #172) — PC + mobile. Light reaches you at once, the thunder at the speed of sound:
// tap at the flash, tap at the thunder, and the gap tells you how far the strike was. A list of strikes shows whether
// the storm is coming closer or moving away; the 30-30 rule warns when it is close. Just the clock — no engine, no host.
import { h, card, button, note, clear, slider, copy, type Mount } from '../ui';
import { distanceM, fmtDist, fmtMiles, fmtGap, trend, TREND_WORD, danger, DANGER_SEC, speedOfSound, type Strike } from '../lib/lightning';
import './lightning.css';

export const mount: Mount = (root) => {
  let timing: number | null = null; // performance.now() at the flash, or null
  let raf = 0;
  let tempC = 20;
  const strikes: Strike[] = [];

  // ---- the big tap button + live gap ----
  const tapBtn = h('button', { class: 'lt-tap', type: 'button' }, h('span', { class: 'lt-tap-label' }, 'I see the flash')) as HTMLButtonElement;
  const liveGap = h('div', { class: 'lt-live', 'aria-hidden': 'true' }, '');
  const bigDist = h('div', { class: 'lt-dist' }, '—');
  const bigMiles = h('div', { class: 'lt-miles muted' }, '');
  const gapLine = h('div', { class: 'lt-gapline muted' }, 'Tap the moment you see the lightning, then again the moment you hear the thunder.');
  const dangerLine = h('div', { class: 'lt-danger', role: 'status', 'aria-live': 'polite' });
  const panel = h('div', { class: 'lt-panel' }, tapBtn, liveGap, bigDist, bigMiles, gapLine, dangerLine);

  // ---- strikes + trend ----
  const trendLine = h('div', { class: 'lt-trend', role: 'status', 'aria-live': 'polite' });
  const list = h('div', { class: 'lt-list' });
  const resetBtn = button('Start over', () => { strikes.length = 0; renderList(); }, { icon: 'RotateCcw', small: true });
  const copyBtn = button('Copy the strikes', () => doCopy(), { icon: 'Copy', small: true });

  // ---- temperature (optional, adjusts the speed of sound) ----
  const tempSlide = slider({ label: 'Air temperature', min: -20, max: 45, step: 1, value: 20, unit: ' °C', onInput: (v) => { tempC = v; speedLine.textContent = `Speed of sound: ${Math.round(speedOfSound(tempC))} m/s`; } });
  const speedLine = h('div', { class: 'lt-speed muted' }, `Speed of sound: ${Math.round(speedOfSound(20))} m/s`);

  const tick = () => {
    if (timing == null) return;
    const g = (performance.now() - timing) / 1000;
    liveGap.textContent = fmtGap(g);
    raf = requestAnimationFrame(tick);
  };
  const flash = () => { timing = performance.now(); liveGap.textContent = '0.0 s'; setBtn(); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); };
  const thunder = () => {
    if (timing == null) return;
    const gap = (performance.now() - timing) / 1000;
    timing = null; cancelAnimationFrame(raf); liveGap.textContent = '';
    const m = distanceM(gap, tempC);
    strikes.unshift({ gap, m, t: Date.now() });
    if (strikes.length > 50) strikes.length = 50;
    bigDist.textContent = fmtDist(m);
    bigMiles.textContent = fmtMiles(m);
    gapLine.textContent = `${fmtGap(gap)} between the flash and the thunder.`;
    clear(dangerLine);
    if (danger(gap)) dangerLine.append(note(`The thunder came within ${DANGER_SEC} seconds of the flash — the storm is within striking range. Go indoors now, and stay in for 30 minutes after the last thunder (the 30-30 rule).`, 'warn'));
    setBtn(); renderList();
  };
  const onTap = () => (timing == null ? flash() : thunder());
  tapBtn.addEventListener('click', onTap);

  const setBtn = () => {
    const on = timing != null;
    tapBtn.classList.toggle('lt-on', on);
    (tapBtn.querySelector('.lt-tap-label') as HTMLElement).textContent = on ? 'I hear the thunder' : 'I see the flash';
    tapBtn.setAttribute('aria-label', on ? 'I hear the thunder' : 'I see the flash');
  };

  const renderList = () => {
    clear(list);
    const tr = trend(strikes);
    trendLine.textContent = strikes.length >= 2 ? TREND_WORD[tr] : '';
    trendLine.className = `lt-trend lt-${tr}`;
    resetBtn.hidden = copyBtn.hidden = strikes.length === 0;
    for (const s of strikes) {
      list.append(h('div', { class: 'lt-row' },
        h('span', { class: 'lt-row-dist' }, fmtDist(s.m)),
        h('span', { class: 'lt-row-mi muted' }, fmtMiles(s.m)),
        h('span', { class: 'lt-row-gap muted' }, fmtGap(s.gap)),
        h('span', { class: 'lt-row-time muted' }, new Date(s.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }))));
    }
  };
  const doCopy = async () => {
    const lines = strikes.map((s) => `${fmtDist(s.m)} (${fmtMiles(s.m)}) · ${fmtGap(s.gap)} · ${new Date(s.t).toLocaleTimeString()}`);
    try { await copy(lines.join('\n')); } catch { /* ignore */ }
  };

  // keyboard: Space / Enter on the button taps; the button is already focusable
  tapBtn.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onTap(); } });

  root.append(
    card(null, panel),
    card('The strikes', trendLine, list, h('div', { class: 'lt-listbtns' }, resetBtn, copyBtn)),
    card('Air temperature (optional)', note('Sound travels a little faster in warm air. The distance uses 20 °C unless you change it.'), tempSlide, speedLine),
    note('Count the seconds between the flash and the thunder: about 3 seconds to the kilometre (5 to the mile). This is a rough guide, not a safety device — when thunder follows a flash by 30 seconds or less, lightning is close: go indoors. Nothing is stored or sent.'),
  );
  setBtn(); renderList();

  return () => { cancelAnimationFrame(raf); };
};

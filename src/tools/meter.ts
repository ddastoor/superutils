// Meter Reading Snap (potentials #126; group 1 of the suggested order — owner, 17 Dec 2026, "build out the rest"):
// photograph an electricity, water or gas meter's seven-segment display → the reading read on the device, the units used
// since a previous reading you type in, and — at a ₹/unit rate you set — the cost. The digits are read by our port of
// ssocr's seven-segment method (sevenseg.wasm); you drag a box over just the digits (as ssocr expects a cropped display),
// and can fix any misread by hand. Nothing leaves the device. PC and phones (the webcam reads a meter too).
//
// On the cost: India's electricity/water/gas tariffs are slab-based and differ by state, category and year (and carry
// fixed charges, fuel surcharges …). Baking them would go stale — the same reason this app's spec leaves out an
// income-tax calculator — so the cost here is units × a rate you enter (your own per-unit rate or average), not a baked
// state tariff. A judgement call, like the platform calls for #125/#127; documented in CLAUDE.md §3.
import { h, card, field, stack, note, button, segmented, input, progress, clear, toast, errMsg, copy, type Mount } from '../ui';
import { imageInput, cropBox } from '../lib/imgtools';
import type { Img } from '../wasm/imgproc';
import { sevenseg, type Sevenseg, type SegReading } from '../wasm/sevenseg';
import './meter.css';

const FG: Array<[string, string]> = [['-1', 'Find it'], ['1', 'Dark digits'], ['0', 'Bright digits']];
// kept while the page is open (another tab and back); not a Settings section
let keptFg = '-1', keptRate = '', keptUnit = 'kWh';
const UNITS: Array<[string, string]> = [['kWh', 'Electricity (kWh)'], ['m³', 'Gas / water (m³)'], ['kL', 'Water (kL)'], ['unit', 'Units']];

export const mount: Mount = (root, ctx) => {
  let engine: Sevenseg | null = null, seq = 0, gone = false, reads = 0;
  let src: Img | null = null, reading: SegReading | null = null, value = '';
  const srcCanvas = document.createElement('canvas');
  const work = document.createElement('canvas');
  const prog = progress();
  const status0 = h('div', { class: 'muted small', 'aria-live': 'polite' });

  const canvas = h('canvas', { class: 'meter-canvas' }) as HTMLCanvasElement;
  const crop = cropBox(canvas, () => schedule());
  const cropWrap = crop.el; cropWrap.hidden = true;

  // ---- the reading + the sums
  const readOut = h('div', { class: 'meter-reading', 'aria-live': 'polite' });
  const valueBox = input({ value: '', attrs: { 'aria-label': 'Meter reading', inputmode: 'decimal', autocomplete: 'off', placeholder: '—' } });
  valueBox.classList.add('meter-value', 'mono');
  valueBox.addEventListener('input', () => { value = valueBox.value; recompute(); });

  const prevBox = input({ type: 'number', value: '', attrs: { 'aria-label': 'Previous reading', inputmode: 'decimal', placeholder: 'optional' }, onInput: () => recompute() });
  const rateBox = input({ type: 'number', value: keptRate, attrs: { 'aria-label': 'Rate per unit in rupees', inputmode: 'decimal', min: '0', placeholder: 'optional' }, onInput: (v) => { keptRate = v; recompute(); } });
  const unitSel = segmented<string>(UNITS, keptUnit, (v) => { keptUnit = v; recompute(); });
  const sums = h('div', { class: 'meter-sums', 'aria-live': 'polite' });

  function num(s: string): number | null { const t = s.replace(/[^\d.]/g, ''); if (!t || !/\d/.test(t)) return null; const n = +t; return Number.isFinite(n) ? n : null; }
  const unitName = () => (keptUnit === 'kWh' ? 'units (kWh)' : keptUnit === 'm³' ? 'm³' : keptUnit === 'kL' ? 'kL' : 'units');

  function recompute() {
    clear(sums);
    const cur = num(value), prev = num(prevBox.value), rate = num(rateBox.value);
    if (cur == null) { sums.append(note('Point the box at just the digits, or type the reading above.', 'info')); return; }
    const rows: HTMLElement[] = [h('div', { class: 'meter-sum' }, h('span', null, 'Reading'), h('b', { class: 'mono' }, String(cur)))];
    if (prev != null) {
      if (prev > cur) rows.push(note('The previous reading is larger than this one — did the meter roll over, or is a digit misread? Check the reading above.', 'warn'));
      else {
        const used = +(cur - prev).toFixed(3);
        rows.push(h('div', { class: 'meter-sum' }, h('span', null, 'Used since last time'), h('b', { class: 'mono' }, `${used} ${unitName()}`)));
        if (rate != null && rate > 0) rows.push(h('div', { class: 'meter-sum meter-cost' }, h('span', null, `Cost at ₹${rate}/${keptUnit === 'unit' ? 'unit' : keptUnit}`), h('b', { class: 'mono' }, `₹${(used * rate).toFixed(2)}`)));
      }
    }
    sums.append(...rows);
  }

  function drawDisplay() {
    if (!src) return;
    const maxW = ctx.isMobile ? 360 : 900, scale = Math.min(1, maxW / src.width);
    canvas.width = Math.round(src.width * scale); canvas.height = Math.round(src.height * scale);
    canvas.getContext('2d')!.drawImage(srcCanvas, 0, 0, canvas.width, canvas.height);
  }

  // the cropped display → greyscale at a good height for the engine
  function cropGrey(): { grey: Uint8Array; w: number; h: number } | null {
    if (!src) return null;
    const r = crop.rect(src.width, src.height);
    if (r.w < 8 || r.h < 8) return null;
    const targetH = 160; // a good digit height for the engine; never upscale beyond 4×
    const sc = Math.min(4, targetH / r.h), w = Math.max(3, Math.round(r.w * sc)), hh = Math.max(3, Math.round(r.h * sc));
    if (w > 2000 || hh > 800) return null;
    work.width = w; work.height = hh;
    const g = work.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(srcCanvas, r.x, r.y, r.w, r.h, 0, 0, w, hh);
    const d = g.getImageData(0, 0, w, hh).data, grey = new Uint8Array(w * hh);
    for (let i = 0, j = 0; j < grey.length; i += 4, j++) grey[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
    return { grey, w, h: hh };
  }

  function showReading() {
    clear(readOut);
    if (!reading) return;
    const big = reading.text || '—';
    valueBox.value = big === '—' ? '' : reading.text;
    value = valueBox.value;
    readOut.append(h('div', { class: 'meter-read-head' }, h('span', { class: 'muted small' }, reading.digits.length ? `${reading.digits.length} digit${reading.digits.length > 1 ? 's' : ''} read` : 'no digits in the box'),
      reading.digits.length && reading.confidence < 1 ? h('span', { class: 'pill pill-warn' }, 'check it') : null));
    recompute();
  }

  async function reread() {
    if (gone || !src) return;
    if (!engine) { try { engine = await sevenseg(); } catch (e) { toast(errMsg(e), 'err'); return; } if (gone || !src) return; }
    const im = cropGrey();
    if (!im) { reading = null; showReading(); return; }
    reading = engine.read(im.grey, im.w, im.h, { foreground: +keptFg as -1 | 0 | 1, needPercent: 20 });
    showReading();
  }
  let timer = 0;
  function schedule() { clearTimeout(timer); timer = window.setTimeout(reread, 120); }

  async function run(img: Img) {
    const my = ++seq;
    src = img;
    srcCanvas.width = img.width; srcCanvas.height = img.height;
    srcCanvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    drawDisplay();
    cropWrap.hidden = false;
    displayCard.hidden = false;
    resultWrap.hidden = false;
    // default the box to a central band over the digits (ssocr-style: you frame the display); the user adjusts
    crop.setRect({ x: 0.08, y: 0.34, w: 0.84, h: 0.32 });
    if (my !== seq) return;
    status0.textContent = 'Drag the box over just the meter’s digits. Fix any wrong digit in the reading below.';
    root.dataset.reads = String(++reads);
    await reread();
  }

  const pick = imageInput((img) => { void run(img); }, { label: 'Take or choose a photo of the meter', instead: 'choose a photo instead', paste: true });

  const displayCard = card('The display', cropWrap); displayCard.hidden = true;
  const resultWrap = card('The reading',
    field('Reading', h('div', { class: 'meter-value-row' }, valueBox, button('Copy', () => copy(valueBox.value), { small: true, variant: 'ghost', icon: 'Copy' }))),
    readOut,
    h('div', { class: 'meter-controls' }, field('Digits', segmented<string>(FG, keptFg, (v) => { keptFg = v; void reread(); })), field('Kind', unitSel)),
    h('div', { class: 'meter-controls' }, field('Previous reading', prevBox), field('Rate ₹ per unit', rateBox)),
    sums);
  resultWrap.hidden = true;

  root.append(stack(
    card(null, pick.el, prog, status0,
      h('p', { class: 'muted small' }, 'Hold the camera square on and close, so the meter’s digits are large and sharp. Then drag the box over just the digits.')),
    displayCard,
    resultWrap,
    note('Everything happens on this device — the photo and the reading never leave it. The cost is your units × the rate you enter, not a state tariff (slab tariffs differ by state and year). A misread digit is easy to fix in the reading box.', 'info')));

  recompute();
  return () => { gone = true; seq++; clearTimeout(timer); pick.dispose(); };
};

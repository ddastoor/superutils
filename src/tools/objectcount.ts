// Object Counter (potentials #123; group 1 — owner, 17 Dec 2026, "build out the rest"): photograph a tray of
// similar things — pills, coins, seeds, screws, bricks, eggs — and each is counted and numbered on the picture.
// The count is by imgproc.wasm (a distance transform + non-max suppression of its peaks — count.c), which finds
// one centre per object even where they touch; it is a starting point you correct by hand — tap an empty spot to
// add one, tap a marker to remove it. Nothing leaves the device. PC and phones (a webcam works too).
import { h, card, field, stack, note, button, segmented, progress, toast, errMsg, type Mount } from '../ui';
import { imageInput } from '../lib/imgtools';
import { imgproc } from '../wasm/imgproc';
import type { Img } from '../wasm/imgproc';
import './objectcount.css';

const POLARITY: Array<[string, string]> = [['-1', 'Find it'], ['1', 'Dark on light'], ['0', 'Light on dark']];
let keptPol = '-1', keptSens = 50; // kept while the page is open (another tab and back)

export const mount: Mount = (root, ctx) => {
  let seq = 0, gone = false, reads = 0;
  let workW = 0, workH = 0;
  let workImg: Img | null = null; // the scaled photo the counter reads
  let markers: Array<{ x: number; y: number }> = []; // centres in work-image pixels
  const photoC = document.createElement('canvas'); // the scaled photo
  const view = h('canvas', { class: 'oc-canvas', tabindex: '0', role: 'img' }) as HTMLCanvasElement;
  const prog = progress();
  const status0 = h('div', { class: 'muted small', 'aria-live': 'polite' });
  const countEl = h('div', { class: 'oc-count', role: 'status', 'aria-live': 'polite' });

  const draw = () => {
    const g = view.getContext('2d')!;
    g.clearRect(0, 0, view.width, view.height);
    if (workW) g.drawImage(photoC, 0, 0);
    const r = Math.max(9, Math.round(Math.min(workW, workH) * 0.016));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${Math.round(r * 1.25)}px ui-sans-serif, system-ui, sans-serif`;
    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      g.beginPath(); g.arc(m.x, m.y, r, 0, Math.PI * 2);
      g.fillStyle = 'rgba(79,70,229,0.82)'; g.fill(); // accent, legible over any photo; the number is white with a dark outline
      g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      const label = String(i + 1);
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.55)'; g.strokeText(label, m.x, m.y);
      g.fillStyle = '#fff'; g.fillText(label, m.x, m.y);
    }
    countEl.textContent = workW ? `${markers.length} ${markers.length === 1 ? 'object' : 'objects'}` : '';
    view.setAttribute('aria-label', workW ? `${markers.length} objects counted; tap a spot to add one, tap a marker to remove it` : 'the photo will appear here');
  };

  async function detect() {
    if (!workImg || gone) return;
    const my = ++seq;
    root.setAttribute('aria-busy', 'true');
    prog.set(null, 'Counting…');
    try {
      const pts = await imgproc('countObjects', workImg, { invert: +keptPol as -1 | 0 | 1, sens: keptSens });
      if (gone || my !== seq) return;
      markers = pts.map((p) => ({ x: p.x, y: p.y }));
      prog.done();
      draw();
      status0.textContent = markers.length
        ? 'Counted. Check the picture — tap a spot to add a missing one, tap a marker to remove a wrong one.'
        : 'Nothing was counted. Try the “objects are” setting or the slider, or tap each object to count it by hand.';
    } catch (e) {
      prog.done();
      if (!gone && my === seq) { status0.textContent = `Could not count: ${errMsg(e)}.`; }
    } finally {
      if (!gone && my === seq) root.removeAttribute('aria-busy');
    }
  }

  // tap: on a marker → remove it; on an empty spot → add one
  function atEvent(e: PointerEvent): { x: number; y: number } {
    const rect = view.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * (view.width / rect.width), y: (e.clientY - rect.top) * (view.height / rect.height) };
  }
  view.addEventListener('pointerup', (e) => {
    if (!workW) return;
    const p = atEvent(e as PointerEvent);
    const hitR = Math.max(12, Math.round(Math.min(workW, workH) * 0.02));
    let best = -1, bestD = hitR * hitR;
    for (let i = 0; i < markers.length; i++) { const dx = markers[i].x - p.x, dy = markers[i].y - p.y, d = dx * dx + dy * dy; if (d <= bestD) { bestD = d; best = i; } }
    if (best >= 0) markers.splice(best, 1);
    else if (p.x >= 0 && p.y >= 0 && p.x < view.width && p.y < view.height) markers.push({ x: Math.round(p.x), y: Math.round(p.y) });
    draw();
    status0.textContent = best >= 0 ? 'Removed one.' : 'Added one.';
  });

  async function run(img: Img) {
    const my = ++seq;
    const long = Math.max(img.width, img.height);
    const scale = long > 1000 ? 1000 / long : 1;
    workW = Math.max(1, Math.round(img.width * scale));
    workH = Math.max(1, Math.round(img.height * scale));
    const full = document.createElement('canvas'); full.width = img.width; full.height = img.height;
    full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    photoC.width = workW; photoC.height = workH;
    const pg = photoC.getContext('2d', { willReadFrequently: true })!;
    pg.imageSmoothingQuality = 'high';
    pg.drawImage(full, 0, 0, workW, workH);
    workImg = { data: pg.getImageData(0, 0, workW, workH).data, width: workW, height: workH };
    view.width = workW; view.height = workH;
    view.style.maxWidth = workW + 'px';
    if (my !== seq || gone) return;
    workCard.hidden = false;
    reads++; root.dataset.reads = String(reads);
    await detect();
  }

  const pick = imageInput((img) => { void run(img); }, { label: 'Take or choose a photo of the things to count', instead: 'choose a photo instead', paste: true });

  const sens = h('input', { type: 'range', min: '0', max: '100', value: String(keptSens), class: 'oc-sens', 'aria-label': 'Sensitivity — fewer to more objects' }) as HTMLInputElement;
  let st = 0;
  sens.addEventListener('input', () => { keptSens = +sens.value; clearTimeout(st); st = window.setTimeout(() => void detect(), 160); });

  const polSeg = segmented<string>(POLARITY, keptPol, (v) => { keptPol = v; void detect(); });

  function savePng() {
    view.toBlob((b) => { if (!b) return; const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'count.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, 'image/png');
  }

  const workCard = card('The count',
    countEl,
    view,
    h('p', { class: 'muted small' }, 'Tap an object the counter missed to add it, or tap a marker to remove a wrong one.'),
    h('div', { class: 'oc-controls' },
      field('The objects are', polSeg),
      field('Sensitivity', h('div', { class: 'oc-sensrow' }, h('span', { class: 'muted small' }, 'Fewer'), sens, h('span', { class: 'muted small' }, 'More')))),
    h('div', { class: 'oc-tools' },
      button('Count again', () => void detect(), { icon: 'RotateCcw' }),
      button('Clear markers', () => { markers = []; draw(); status0.textContent = 'Cleared — tap each object to count it by hand.'; }, { icon: 'Eraser', variant: 'ghost' }),
      button('Save picture', savePng, { icon: 'Download', small: true })));
  workCard.hidden = true;

  root.append(stack(
    card(null, pick.el, prog, status0,
      h('p', { class: 'muted small' }, 'Spread the things out on a plain background (a tray, a sheet of paper) and take the photo straight down in good light, so they stand out. Each one is counted and numbered; you can fix the count by tapping.')),
    workCard,
    note('Everything happens on this device — the photo never leaves it. The automatic count is a starting point: tap to add any it missed or remove any it marked wrongly. Things that touch or overlap a lot are harder — spread them out, or correct by hand.', 'info')));

  return () => { gone = true; seq++; clearTimeout(st); pick.dispose(); };
};

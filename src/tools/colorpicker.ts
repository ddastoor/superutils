// Colour Picker & Namer (potentials #122; group 1 — owner, 17 Dec 2026, "build out the rest"): point the
// crosshair at a photo (or the webcam) and it names the colour under it ("dusty rose · #c8a2a8"), shows the
// scene's palette, matches the nearest of the paint shades you type in, says it aloud, and shows the scene the
// way colour-blind people see it. The naming is a plain argmin over a built-in colour-name table (xkcd survey,
// public domain + CSS keywords); the pick's colour maths is mathcore; the palette and the colour-blind view are
// imgproc (k-means and the Machado 2009 simulation). Nothing leaves the device. PC + mobile (a webcam too).
import { h, card, field, stack, note, button, segmented, progress, toast, copy, errMsg, type Mount } from '../ui';
import { imageInput } from '../lib/imgtools';
import { imgproc } from '../wasm/imgproc';
import type { Img } from '../wasm/imgproc';
import { mathcore } from '../wasm/mathcore';
import { colourTable, nearest, parseShades, rgbToHex, rgbString, hslString, sharePct, type NamedColour, type Shade } from '../lib/colornamer';
import './colorpicker.css';

type Cvd = 'normal' | 'protan' | 'deutan' | 'tritan';
const CVD: Array<[Cvd, string]> = [['normal', 'Normal'], ['protan', 'Protanopia'], ['deutan', 'Deuteranopia'], ['tritan', 'Tritanopia']];
const CVD_KIND: Record<Cvd, 0 | 1 | 2> = { normal: 0, protan: 0, deutan: 1, tritan: 2 };
const CVD_WORD: Record<Cvd, string> = { normal: '', protan: 'protanopia (red-blind)', deutan: 'deuteranopia (green-blind)', tritan: 'tritanopia (blue-blind)' };

let keptShades = ''; // the paint shades the user typed, kept while the page is open

interface ShadeLab extends Shade { oklab: [number, number, number]; }

export const mount: Mount = (root) => {
  let gone = false, seq = 0, reads = 0;
  let mc: Awaited<ReturnType<typeof mathcore>> | null = null;
  let workImg: Img | null = null;          // the scaled photo (true colours — picked and named from here)
  let workW = 0, workH = 0;
  const photoC = document.createElement('canvas'); // the true-colour scaled photo
  const cvdCache: Partial<Record<Cvd, HTMLCanvasElement>> = {};
  let cvd: Cvd = 'normal';
  let cx = 0, cy = 0;                        // the crosshair, in work-image pixels
  let shades: ShadeLab[] = [];
  const table: NamedColour[] = colourTable();

  const view = h('canvas', { class: 'cp-canvas', tabindex: '0', role: 'img' }) as HTMLCanvasElement;
  const prog = progress();
  const status0 = h('div', { class: 'muted small', 'aria-live': 'polite' });

  // ---- the readout
  const swatch = h('div', { class: 'cp-swatch' });
  const nameEl = h('div', { class: 'cp-name' });
  const nameHex = h('div', { class: 'cp-namehex muted small' });
  const hexV = h('span', { class: 'cp-val' }), rgbV = h('span', { class: 'cp-val' }), hslV = h('span', { class: 'cp-val' });
  const deEl = h('div', { class: 'cp-de muted small' });
  const shadeEl = h('div', { class: 'cp-shade small' });
  const sayBtn = button('Say it aloud', () => speak(), { icon: 'Volume2', small: true });

  const copyRow = (label: string, el: HTMLElement, get: () => string) =>
    h('div', { class: 'cp-row' }, h('span', { class: 'cp-rlab muted small' }, label), el,
      button('Copy', () => void copy(get()).then(() => toast('Copied', 'ok')), { icon: 'Copy', small: true, variant: 'ghost' }));

  let cur = { r: 0, g: 0, b: 0, hex: '000000', name: '', de: 0 };
  function speak() {
    const t = `${cur.name}. Hex ${cur.hex.replace(/../g, (p) => p + ' ')}`;
    try {
      if (!('speechSynthesis' in window)) { toast('This browser cannot speak', 'info'); return; }
      speechSynthesis.cancel();
      speechSynthesis.speak(new SpeechSynthesisUtterance(t));
    } catch { toast('This browser cannot speak', 'info'); }
  }

  function oklabOf(r: number, g: number, b: number): [number, number, number] {
    const [L100, C, H] = mc!.rgbToOklch(r, g, b);
    const hr = (H * Math.PI) / 180;
    return [L100 / 100, C * Math.cos(hr), C * Math.sin(hr)];
  }

  function setPick(r: number, g: number, b: number) {
    const hex = rgbToHex(r, g, b);
    const lab = oklabOf(r, g, b);
    const n = nearest(table, lab[0], lab[1], lab[2]);
    const name = n ? n.item.name : '';
    cur = { r, g, b, hex, name, de: n ? n.de : 0 };
    swatch.style.background = '#' + hex;
    nameEl.textContent = name || '—';
    nameHex.textContent = n ? `nearest name · #${n.item.hex}` : '';
    hexV.textContent = '#' + hex;
    rgbV.textContent = rgbString(r, g, b);
    const [hh, ss, ll] = mc!.rgbToHsl(r, g, b);
    hslV.textContent = hslString(hh, ss, ll);
    deEl.textContent = n ? (n.de < 2 ? 'an exact match' : n.de < 6 ? 'very close' : n.de < 12 ? 'close' : 'the nearest named colour') + ` (ΔE ${n.de.toFixed(1)})` : '';
    // nearest of the user's paint shades
    if (shades.length) {
      const s = nearest(shades, lab[0], lab[1], lab[2])!;
      shadeEl.innerHTML = '';
      shadeEl.append(
        h('span', { class: 'cp-dot', style: `background:#${s.item.hex}` }),
        h('span', null, `Nearest of your shades: `),
        h('strong', null, s.item.name),
        h('span', { class: 'muted' }, ` · #${s.item.hex} · ΔE ${s.de.toFixed(1)}`));
      shadeEl.hidden = false;
    } else shadeEl.hidden = true;
  }

  // ---- drawing the photo + crosshair
  function drawn(): HTMLCanvasElement { return cvd === 'normal' ? photoC : (cvdCache[cvd] || photoC); }
  function draw() {
    const g = view.getContext('2d')!;
    g.clearRect(0, 0, view.width, view.height);
    if (!workW) return;
    g.drawImage(drawn(), 0, 0);
    const R = Math.max(10, Math.round(Math.min(workW, workH) * 0.02));
    g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.6)';
    cross(g, R); g.stroke();
    g.lineWidth = 1.5; g.strokeStyle = '#fff'; cross(g, R); g.stroke();
    view.setAttribute('aria-label', workW ? `the photo; the crosshair is on ${cur.name || 'a colour'} (#${cur.hex}) — drag it or use the arrow keys` : 'the photo will appear here');
  }
  function cross(g: CanvasRenderingContext2D, R: number) {
    g.beginPath();
    g.moveTo(cx - R, cy); g.lineTo(cx - R * 0.3, cy); g.moveTo(cx + R * 0.3, cy); g.lineTo(cx + R, cy);
    g.moveTo(cx, cy - R); g.lineTo(cx, cy - R * 0.3); g.moveTo(cx, cy + R * 0.3); g.lineTo(cx, cy + R);
    g.arc(cx, cy, R * 0.3, 0, Math.PI * 2);
  }

  function pickAt(x: number, y: number) {
    cx = Math.max(0, Math.min(workW - 1, Math.round(x)));
    cy = Math.max(0, Math.min(workH - 1, Math.round(y)));
    // average a 3×3 of the TRUE-colour photo (steady on noise)
    const d = workImg!.data; let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = cx + dx, yy = cy + dy; if (xx < 0 || yy < 0 || xx >= workW || yy >= workH) continue;
      const i = (yy * workW + xx) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
    }
    setPick(Math.round(r / n), Math.round(g / n), Math.round(b / n));
    draw();
  }
  function evXY(e: PointerEvent) {
    const rect = view.getBoundingClientRect();
    return { x: (e.clientX - rect.left) * (view.width / rect.width), y: (e.clientY - rect.top) * (view.height / rect.height) };
  }
  let dragging = false;
  view.addEventListener('pointerdown', (e) => { if (!workW) return; dragging = true; view.setPointerCapture((e as PointerEvent).pointerId); const p = evXY(e as PointerEvent); pickAt(p.x, p.y); });
  view.addEventListener('pointermove', (e) => { if (!dragging || !workW) return; const p = evXY(e as PointerEvent); pickAt(p.x, p.y); });
  view.addEventListener('pointerup', () => { dragging = false; });
  view.addEventListener('keydown', (e) => {
    if (!workW) return;
    const step = e.shiftKey ? 10 : 1; let d = false;
    if (e.key === 'ArrowLeft') { pickAt(cx - step, cy); d = true; }
    else if (e.key === 'ArrowRight') { pickAt(cx + step, cy); d = true; }
    else if (e.key === 'ArrowUp') { pickAt(cx, cy - step); d = true; }
    else if (e.key === 'ArrowDown') { pickAt(cx, cy + step); d = true; }
    if (d) e.preventDefault();
  });

  // ---- the scene's palette
  const paletteEl = h('div', { class: 'cp-palette' });
  const paletteCard = card('The scene’s palette', paletteEl,
    h('p', { class: 'muted small' }, 'The colours the picture is mostly made of, the largest share first. Tap one to put it in the readout above.'),
    button('Copy the palette', () => void copy(palStr()).then(() => toast('Copied', 'ok')), { icon: 'Copy', small: true, variant: 'ghost' }));
  paletteCard.hidden = true;
  let pal: Array<{ r: number; g: number; b: number; count: number; name: string; hex: string }> = [];
  function palStr() { return pal.map((c) => `${c.name} #${c.hex}`).join('\n'); }
  async function buildPalette(img: Img, my: number) {
    try {
      const cs = await imgproc('palette', img, 6);
      if (gone || my !== seq) return;
      pal = cs.map((c) => { const lab = oklabOf(c.r, c.g, c.b); const n = nearest(table, lab[0], lab[1], lab[2]); return { ...c, hex: rgbToHex(c.r, c.g, c.b), name: n ? n.item.name : '' }; });
      const total = workW * workH;
      paletteEl.innerHTML = '';
      for (const c of pal) {
        const sw = h('button', { class: 'cp-pal', type: 'button' },
          h('span', { class: 'cp-palsw', style: `background:#${c.hex}` }),
          h('span', { class: 'cp-pallab' }, h('strong', null, c.name), h('span', { class: 'muted small' }, `#${c.hex} · ${sharePct(c.count, total)}%`)));
        sw.addEventListener('click', () => { setPick(c.r, c.g, c.b); draw(); });
        paletteEl.append(sw);
      }
      paletteCard.hidden = pal.length === 0;
    } catch { /* the palette is a nicety; the picker still works */ }
  }

  // ---- the colour-blind view
  async function setCvd(k: Cvd) {
    cvd = k;
    if (k !== 'normal' && !cvdCache[k] && workImg) {
      try {
        const out = await imgproc('cvd', workImg, CVD_KIND[k]);
        if (gone) return;
        const c = document.createElement('canvas'); c.width = workW; c.height = workH;
        c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(out.data), workW, workH), 0, 0);
        cvdCache[k] = c;
      } catch { toast('Could not make that view', 'info'); cvd = 'normal'; }
    }
    draw();
    cvdNote.textContent = k === 'normal' ? '' : `Showing the scene as someone with ${CVD_WORD[k]} sees it. The readout above still shows the true colour.`;
  }
  const cvdSeg = segmented<Cvd>(CVD, cvd, (v) => void setCvd(v));
  const cvdNote = h('div', { class: 'muted small', 'aria-live': 'polite' });
  const cvdCard = card('Colour-blind view', field('Show the scene as', cvdSeg), cvdNote,
    h('p', { class: 'muted small' }, 'A simulation (Machado 2009) of how the picture looks to people with each kind of colour blindness — useful when you choose colours that others must tell apart.'));
  cvdCard.hidden = true;

  // ---- the paint shades
  const shadeBox = h('textarea', { class: 'cp-shades', rows: '4', placeholder: 'Dusty Rose #C8A2A8\nAlabaster, #EDEAE0\nSky  rgb(135, 206, 235)', 'aria-label': 'Your paint shades, one a line: a name and a colour' }) as HTMLTextAreaElement;
  shadeBox.value = keptShades;
  const shadeCount = h('div', { class: 'muted small', 'aria-live': 'polite' });
  function reparseShades() {
    keptShades = shadeBox.value;
    const parsed = parseShades(shadeBox.value);
    shades = parsed.map((s) => ({ ...s, oklab: oklabOf(s.r, s.g, s.b) }));
    shadeCount.textContent = shades.length ? `${shades.length} shade${shades.length === 1 ? '' : 's'} read — the nearest to the picked colour is shown above.` : (shadeBox.value.trim() ? 'No shade read yet — put a name and a colour on each line.' : '');
    if (workW) setPick(cur.r, cur.g, cur.b);
  }
  shadeBox.addEventListener('input', reparseShades);

  async function run(img: Img) {
    const my = ++seq;
    if (!mc) mc = await mathcore();
    if (gone || my !== seq) return;
    const long = Math.max(img.width, img.height);
    const scale = long > 1400 ? 1400 / long : 1;
    workW = Math.max(1, Math.round(img.width * scale));
    workH = Math.max(1, Math.round(img.height * scale));
    const full = document.createElement('canvas'); full.width = img.width; full.height = img.height;
    full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    photoC.width = workW; photoC.height = workH;
    const pg = photoC.getContext('2d', { willReadFrequently: true })!;
    pg.imageSmoothingQuality = 'high'; pg.drawImage(full, 0, 0, workW, workH);
    workImg = { data: pg.getImageData(0, 0, workW, workH).data, width: workW, height: workH };
    for (const k of Object.keys(cvdCache) as Cvd[]) delete cvdCache[k];
    cvd = 'normal';
    view.width = workW; view.height = workH; view.style.maxWidth = workW + 'px';
    cx = Math.round(workW / 2); cy = Math.round(workH / 2);
    if (my !== seq || gone) return;
    reads++; root.dataset.reads = String(reads);
    pickCard.hidden = false; paletteCard.hidden = false; cvdCard.hidden = false;
    status0.textContent = 'Tap or drag the crosshair on the photo to name the colour under it.';
    shades = parseShades(shadeBox.value).map((s) => ({ ...s, oklab: oklabOf(s.r, s.g, s.b) }));
    pickAt(cx, cy);
    void buildPalette(workImg, my);
  }

  const pick = imageInput((img) => { void run(img); }, { label: 'Take or choose a photo', instead: 'choose a photo instead', paste: true });

  const pickCard = card('The colour under the crosshair',
    h('div', { class: 'cp-read' },
      swatch,
      h('div', { class: 'cp-readtext' }, nameEl, nameHex,
        copyRow('HEX', hexV, () => '#' + cur.hex),
        copyRow('RGB', rgbV, () => rgbString(cur.r, cur.g, cur.b)),
        copyRow('HSL', hslV, () => hslV.textContent || ''),
        deEl, shadeEl, h('div', { class: 'cp-say' }, sayBtn))),
    view,
    h('p', { class: 'muted small' }, 'Drag the crosshair, or click/tap anywhere on the photo; the arrow keys nudge it (Shift for bigger steps).'));
  pickCard.hidden = true;

  const shadeCard = card('Match your paint shades',
    h('p', { class: 'muted small' }, 'Paste the shades you have — one a line, a name and a colour (hex or rgb). The nearest of them to the picked colour is shown in the readout.'),
    shadeBox, shadeCount);

  reparseShades();

  root.append(stack(
    card(null, pick.el, prog, status0,
      h('p', { class: 'muted small' }, 'Take a photo (or use the webcam) and point the crosshair at any colour to name it, see the scene’s palette, match your own paint shades, and view the scene as colour-blind people do.')),
    pickCard, paletteCard, shadeCard, cvdCard,
    note('Everything happens on this device — the photo never leaves it. Colour names come from the xkcd colour survey (public domain) and the CSS colour keywords; the nearest is by perceptual distance, so it is the closest common name, not an exact one.', 'info')));

  return () => { gone = true; seq++; pick.dispose(); try { speechSynthesis.cancel(); } catch { /* */ } };
};

// Sudoku from a Photo (potentials #128; group 1 — owner, 17 Dec 2026, "build out the rest"): photograph a
// newspaper or book Sudoku → its 9×9 grid read on the device → solved, with the answer drawn in or one hint
// at a time. The grid is framed with a draggable box (crop-first, as the Meter tab — reliable, and the grid
// is editable so a misread digit is fixed by hand); each cell that holds a printed digit is read by
// Tesseract (single-character mode, digits only); the SOLVING is our own sudoku.wasm (backtracking + MRV),
// which also says whether the puzzle is unique (a misread digit usually makes it ambiguous). Nothing leaves
// the device. PC and phones (a webcam reads a printed Sudoku too; the editable grid works typed-only as well).
import { h, card, stack, note, button, input, progress, toast, copy, errMsg, type Mount } from '../ui';
import { imageInput, cropBox } from '../lib/imgtools';
import type { Img } from '../wasm/imgproc';
import { sudoku, type Sudoku } from '../wasm/sudoku';
import { GRID, CELLS, cellInk, cellRect, conflicts, toText, parseText, emptyCount } from '../lib/sudoku';
import './sudoku.css';

const CELL = 56, S = CELL * GRID; // the rectified grid image for the OCR (504×504)
let keptGrid = ''; // the puzzle, kept while the page is open (another tab and back)

const cellLabel = (i: number) => `row ${((i / GRID) | 0) + 1}, column ${(i % GRID) + 1}`;

export const mount: Mount = (root, ctx) => {
  let engine: Sudoku | null = null, seq = 0, gone = false, reads = 0;
  let src: Img | null = null;
  let rectified: HTMLCanvasElement | null = null; // the S×S rectified grid photo, for the answer picture
  let mode: 'edit' | 'solved' = 'edit';
  let solution: Uint8Array | null = null;
  const given: number[] = (parseText(keptGrid) ?? new Array(CELLS).fill(0)).slice();
  const hinted = new Set<number>();

  const srcCanvas = document.createElement('canvas');
  const work = document.createElement('canvas');
  const prog = progress();
  const status0 = h('div', { class: 'muted small', 'aria-live': 'polite' });
  const status1 = h('div', { class: 'muted small', 'aria-live': 'polite' });

  // ---------------------------------------------------------------- the photo + crop box
  const canvas = h('canvas', { class: 'sv-photo' }) as HTMLCanvasElement;
  const crop = cropBox(canvas);
  const cropWrap = crop.el; cropWrap.hidden = true;
  const readBtn = button('Read the grid', () => void readGrid(), { icon: 'ScanLine' });
  const photoTools = h('div', { class: 'sv-phototools' }, readBtn); photoTools.hidden = true;

  function drawPhoto() {
    if (!src) return;
    const maxW = ctx.isMobile ? 360 : 760, scale = Math.min(1, maxW / src.width);
    canvas.width = Math.round(src.width * scale); canvas.height = Math.round(src.height * scale);
    canvas.getContext('2d')!.drawImage(srcCanvas, 0, 0, canvas.width, canvas.height);
  }

  async function run(img: Img) {
    const my = ++seq;
    src = img;
    srcCanvas.width = img.width; srcCanvas.height = img.height;
    srcCanvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
    drawPhoto();
    cropWrap.hidden = false; photoCard.hidden = false; photoTools.hidden = false;
    crop.setRect({ x: 0, y: 0, w: 1, h: 1 }); // the whole image; the user drags the edges in to hold just the grid
    if (my !== seq || gone) return;
    status0.textContent = 'Drag the box’s edges so it holds just the Sudoku grid, square on — then “Read the grid”.';
  }

  // ---- rectify the crop to S×S colour, greyscale it, OCR every cell that holds a digit
  async function readGrid() {
    if (!src || gone) return;
    const my = ++seq, stale = () => gone || my !== seq;
    if (mode === 'solved') backToEdit();
    const r = crop.rect(src.width, src.height);
    if (r.w < 40 || r.h < 40) { status0.textContent = 'The box is too small — drag it over the whole grid.'; return; }
    work.width = S; work.height = S;
    const g = work.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(srcCanvas, r.x, r.y, r.w, r.h, 0, 0, S, S);
    rectified = work;
    const d = g.getImageData(0, 0, S, S).data, grey = new Uint8Array(S * S);
    for (let i = 0, j = 0; j < grey.length; i += 4, j++) grey[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
    const ink = cellInk(grey, S);
    const todo: number[] = [];
    for (let i = 0; i < CELLS; i++) if (ink.filled[i]) todo.push(i);
    if (!todo.length) { prog.done(); status0.textContent = 'No printed digits were found in the box — frame the grid tightly, square on, in good light. You can also type the puzzle below.'; return; }

    root.setAttribute('aria-busy', 'true');
    readBtn.disabled = true;
    try {
      const { ocrWorker } = await import('../lib/ocr');
      prog.set(null, 'Getting the digit reader ready…');
      const w = await ocrWorker('eng');
      if (stale()) return;
      const fresh = new Array(CELLS).fill(0);
      for (let n = 0; n < todo.length; n++) {
        if (stale()) return;
        const i = todo[n];
        prog.set((n + 1) / todo.length, `Reading the digits… ${n + 1} of ${todo.length}`);
        const cc = cellCanvas(work, i, ink.threshold);
        const blob = await new Promise<Blob | null>((res) => cc.toBlob(res));
        if (!blob || stale()) { if (stale()) return; continue; }
        try {
          const { data } = await w.recognize(blob as any, { tessedit_pageseg_mode: '10', tessedit_char_whitelist: '123456789', classify_bln_numeric_mode: '1' } as any, { text: true });
          const m = String((data as any).text || '').match(/[1-9]/);
          if (m) fresh[i] = +m[0];
        } catch { /* a cell that will not read stays empty — the grid is editable */ }
      }
      if (stale()) return;
      prog.done();
      given.splice(0, CELLS, ...fresh);
      hinted.clear();
      keptGrid = toText(given);
      syncGrid();
      validate();
      const got = CELLS - emptyCount(given);
      status0.textContent = got
        ? `Read ${got} digit${got === 1 ? '' : 's'}. Check them against the photo and fix any that are wrong, then Solve.`
        : 'The digits could not be read — frame the grid tightly and square on, or type the puzzle below.';
      root.dataset.reads = String(++reads);
    } catch (e) {
      prog.done();
      if (!stale()) { status0.textContent = `The digit reader could not start: ${errMsg(e)}. Try again, or type the puzzle below.`; }
    } finally {
      if (!stale()) { root.removeAttribute('aria-busy'); readBtn.disabled = false; }
    }
  }

  // one cell as a clean black-on-white image for the single-character OCR (inset clears the grid lines)
  function cellCanvas(from: HTMLCanvasElement, i: number, threshold: number): HTMLCanvasElement {
    const { x0, y0, x1, y1 } = cellRect(S, i);
    const cw = x1 - x0, ch = y1 - y0, box = 40, pad = 12, size = box + pad * 2;
    const cc = document.createElement('canvas'); cc.width = cc.height = size;
    const g = cc.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, size, size);
    const sc = Math.min(box / cw, box / ch), dw = cw * sc, dh = ch * sc;
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, x0, y0, cw, ch, (size - dw) / 2, (size - dh) / 2, dw, dh);
    const im = g.getImageData(0, 0, size, size), p = im.data;
    for (let k = 0; k < p.length; k += 4) { const lum = (p[k] * 299 + p[k + 1] * 587 + p[k + 2] * 114) / 1000; const v = lum <= threshold ? 0 : 255; p[k] = p[k + 1] = p[k + 2] = v; p[k + 3] = 255; }
    g.putImageData(im, 0, 0);
    return cc;
  }

  // ---------------------------------------------------------------- the 9×9 grid
  const cellInputs: HTMLInputElement[] = [];
  const gridEl = h('div', { class: 'sv-grid', role: 'group', 'aria-label': 'Sudoku grid' });
  for (let i = 0; i < CELLS; i++) {
    const inp = input({ value: given[i] ? String(given[i]) : '', attrs: { inputmode: 'numeric', maxlength: '1', 'aria-label': cellLabel(i), autocomplete: 'off', enterkeyhint: 'next' } }) as HTMLInputElement;
    inp.classList.add('sv-cell');
    const r = (i / GRID) | 0, c = i % GRID;
    if (c % 3 === 0) inp.classList.add('sv-bl');
    if (r % 3 === 0) inp.classList.add('sv-bt');
    inp.addEventListener('input', () => onCellInput(i, inp));
    inp.addEventListener('keydown', (e) => onCellKey(i, e as KeyboardEvent));
    cellInputs.push(inp);
    gridEl.append(inp);
  }

  function onCellInput(i: number, inp: HTMLInputElement) {
    const m = inp.value.match(/[1-9]/);
    const v = m ? +m[0] : 0;
    inp.value = v ? String(v) : '';
    given[i] = v;
    hinted.delete(i);
    inp.classList.remove('sv-hint');
    keptGrid = toText(given);
    validate();
    if (v && i < CELLS - 1) { const nx = cellInputs[i + 1]; nx.focus(); nx.select(); }
  }
  function onCellKey(i: number, e: KeyboardEvent) {
    if (mode === 'solved') return;
    let to = -1;
    if (e.key === 'ArrowRight') to = i + 1;
    else if (e.key === 'ArrowLeft') to = i - 1;
    else if (e.key === 'ArrowDown') to = i + GRID;
    else if (e.key === 'ArrowUp') to = i - GRID;
    else if (e.key === 'Backspace' && !cellInputs[i].value) to = i - 1;
    if (to >= 0 && to < CELLS) { e.preventDefault(); cellInputs[to].focus(); cellInputs[to].select(); }
  }

  function syncGrid() {
    gridEl.classList.remove('sv-done');
    for (let i = 0; i < CELLS; i++) {
      const inp = cellInputs[i];
      inp.readOnly = false;
      inp.value = given[i] ? String(given[i]) : '';
      inp.classList.toggle('sv-hint', hinted.has(i));
      inp.classList.remove('sv-answer');
    }
    validate();
  }

  function validate() {
    const bad = mode === 'edit' ? conflicts(given) : new Set<number>();
    for (let i = 0; i < CELLS; i++) cellInputs[i].classList.toggle('sv-bad', bad.has(i));
    const filled = CELLS - emptyCount(given);
    status1.textContent = mode === 'solved'
      ? 'Solved. The answers are shown in colour.'
      : filled
        ? `${filled} of 81 filled${bad.size ? ` · ${bad.size} clashing (highlighted — fix them to solve)` : ''}`
        : 'Type the puzzle, or read it from a photo above.';
    solveBtn.disabled = mode === 'solved';
  }

  // ---------------------------------------------------------------- solve / hint / clear
  async function ensureEngine(): Promise<Sudoku | null> {
    if (engine) return engine;
    try { engine = await sudoku(); return engine; } catch (e) { toast(errMsg(e), 'err'); return null; }
  }

  async function solve() {
    if (mode === 'solved') return;
    const eng = await ensureEngine(); if (!eng || gone) return;
    const r = eng.solve(given);
    if (r.count === 1) { solution = r.solution; enterSolved(); return; }
    if (r.count === 0) {
      const clash = conflicts(given).size;
      status1.textContent = clash
        ? 'There are clashing digits (highlighted) — a digit was misread or mistyped. Fix them, then Solve.'
        : 'No solution — a digit must be wrong somewhere. Check the grid against the photo.';
      toast(clash ? 'Clashing digits — fix the highlighted cells.' : 'No solution — check for a wrong digit.', 'err');
      return;
    }
    // r.count === 2
    status1.textContent = 'This grid has more than one solution — a digit was probably misread. Add the missing givens, or fix a wrong one.';
    toast('More than one solution — a digit may be misread.', 'info');
  }

  function enterSolved() {
    if (!solution) return;
    mode = 'solved';
    gridEl.classList.add('sv-done');
    for (let i = 0; i < CELLS; i++) {
      const inp = cellInputs[i];
      inp.readOnly = true;
      inp.classList.remove('sv-bad', 'sv-hint');
      if (given[i]) { inp.value = String(given[i]); inp.classList.remove('sv-answer'); }
      else { inp.value = String(solution[i]); inp.classList.add('sv-answer'); }
    }
    drawAnswer();
    answerCard.hidden = false;
    editBtn.hidden = false;
    validate();
    answerCard.scrollIntoView({ block: 'nearest' });
  }

  function backToEdit() {
    mode = 'edit';
    solution = null;
    answerCard.hidden = true;
    editBtn.hidden = true;
    syncGrid();
  }

  async function hint() {
    if (mode === 'solved') return;
    const eng = await ensureEngine(); if (!eng || gone) return;
    const r = eng.solve(given);
    if (r.count !== 1) { await solve(); return; } // show the right message via solve()
    let target = -1;
    for (let i = 0; i < CELLS; i++) if (!given[i]) { target = i; break; }
    if (target < 0) { status1.textContent = 'The grid is already full.'; return; }
    given[target] = r.solution[target];
    hinted.add(target);
    keptGrid = toText(given);
    syncGrid();
    cellInputs[target].focus();
    status1.textContent = `Revealed ${cellLabel(target)}. Keep going, or Solve for the whole answer.`;
  }

  function clearGrid() {
    given.splice(0, CELLS, ...new Array(CELLS).fill(0));
    hinted.clear();
    keptGrid = '';
    if (mode === 'solved') backToEdit(); else syncGrid();
    cellInputs[0].focus();
  }

  // ---------------------------------------------------------------- the answer, drawn
  const answerCanvas = h('canvas', { class: 'sv-answer-canvas' }) as HTMLCanvasElement;
  function drawAnswer() {
    if (!solution) return;
    const px = 64, pad = 6, W = px * GRID + pad * 2;
    answerCanvas.width = W; answerCanvas.height = W;
    const g = answerCanvas.getContext('2d')!;
    const accent = getComputedStyle(root).getPropertyValue('--accent').trim() || '#2563eb';
    const ink = getComputedStyle(root).getPropertyValue('--text').trim() || '#111';
    if (rectified) { g.drawImage(rectified, 0, 0, S, S, pad, pad, px * GRID, px * GRID); g.globalAlpha = 0.5; g.fillStyle = '#fff'; g.fillRect(pad, pad, px * GRID, px * GRID); g.globalAlpha = 1; }
    else { g.fillStyle = '#fff'; g.fillRect(0, 0, W, W); }
    g.strokeStyle = '#999';
    for (let k = 0; k <= GRID; k++) { const t = k % 3 === 0 ? 3 : 1; const at = pad + k * px; g.lineWidth = t; g.beginPath(); g.moveTo(pad, at); g.lineTo(W - pad, at); g.moveTo(at, pad); g.lineTo(at, W - pad); g.strokeStyle = k % 3 === 0 ? '#555' : '#bbb'; g.stroke(); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${Math.round(px * 0.62)}px ui-sans-serif, system-ui, sans-serif`;
    for (let i = 0; i < CELLS; i++) {
      const r = (i / GRID) | 0, c = i % GRID, cx = pad + c * px + px / 2, cy = pad + r * px + px / 2;
      if (given[i]) { g.fillStyle = ink; g.font = `bold ${Math.round(px * 0.6)}px ui-sans-serif, system-ui, sans-serif`; g.fillText(String(given[i]), cx, cy); }
      else { g.fillStyle = accent; g.font = `${Math.round(px * 0.58)}px ui-sans-serif, system-ui, sans-serif`; g.fillText(String(solution[i]), cx, cy); }
    }
  }
  function savePng() {
    answerCanvas.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'sudoku-solved.png'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });
  }
  const copyAnswer = () => { if (solution) copy(gridText(solution)); };
  function gridText(sol: Uint8Array): string { let s = ''; for (let r = 0; r < GRID; r++) { for (let c = 0; c < GRID; c++) s += sol[r * GRID + c]; s += r < GRID - 1 ? '\n' : ''; } return s; }

  // ---------------------------------------------------------------- buttons & layout
  const solveBtn = button('Solve', () => void solve(), { icon: 'Wand2', variant: 'primary' });
  const hintBtn = button('Hint', () => void hint(), { icon: 'Lightbulb' });
  const clearBtn = button('Clear', () => clearGrid(), { icon: 'Eraser', variant: 'ghost' });
  const editBtn = button('Back to the puzzle', () => backToEdit(), { icon: 'Pencil', variant: 'ghost' });
  editBtn.hidden = true;

  const pick = imageInput((img) => { void run(img); }, { label: 'Take or choose a photo of the Sudoku', instead: 'choose a photo instead', paste: true });

  const photoCard = card('The photo', cropWrap, photoTools, prog, status0); photoCard.hidden = true;
  const answerCard = card('The answer', answerCanvas,
    h('div', { class: 'sv-answer-tools' }, button('Save picture', savePng, { icon: 'Download', small: true }), button('Copy', copyAnswer, { icon: 'Copy', small: true, variant: 'ghost' })),
    h('p', { class: 'muted small' }, 'The puzzle in bold, the solution in colour. Over the photo when you read one.'));
  answerCard.hidden = true;

  const gridCard = card('The grid',
    gridEl,
    h('div', { class: 'sv-tools' }, solveBtn, hintBtn, editBtn, clearBtn),
    status1);

  root.append(stack(
    card(null, pick.el,
      h('p', { class: 'muted small' }, 'Photograph the Sudoku square on, so the grid fills the frame and the printed digits are sharp. Then frame it and read it — or just type the puzzle into the grid below.')),
    photoCard,
    gridCard,
    answerCard,
    note('Everything happens on this device — the photo and the puzzle never leave it. A digit the reader gets wrong is easy to fix in the grid; the solver also tells you if the grid has no answer or more than one (a sign a digit is misread).', 'info')));

  syncGrid();
  return () => { gone = true; seq++; pick.dispose(); };
};

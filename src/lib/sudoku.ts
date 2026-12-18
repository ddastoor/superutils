// Sudoku from a Photo (potentials #128) — the pure helpers, no DOM (so the unit suite runs them in Node).
// The grid is read off a photo by the OCR (Tesseract, per cell) and SOLVED by sudoku.wasm; this file does
// the grid bookkeeping (parse / serialise / conflicts) and the cell geometry + ink test that split a
// rectified grid image into its 81 cells and say which hold a printed digit (so only those are sent to
// the OCR). The pixel arithmetic here is a light per-cell loop over a small rectified grid, once per
// photo — glue around the browser's canvas (the scaling) and Tesseract (the recognition); CLAUDE.md §7.

export const GRID = 9; // 9×9
export const CELLS = GRID * GRID; // 81

/** Read a grid from text: 1–9 are givens, '.' '0' '_' or a space is an empty cell; other characters
 *  (line breaks, '|', '+') are ignored. Returns 81 numbers, or null when it is not a full grid. */
export function parseText(s: string): number[] | null {
  const cells: number[] = [];
  for (const ch of s) {
    if (ch >= '1' && ch <= '9') cells.push(ch.charCodeAt(0) - 48);
    else if (ch === '.' || ch === '0' || ch === '_') cells.push(0);
    // anything else (whitespace, separators) is skipped
  }
  return cells.length === CELLS ? cells : null;
}

/** The grid as 81 characters (1–9, '.' for empty) — one line, for Copy and the fixtures. */
export function toText(grid: ArrayLike<number>): string {
  let s = '';
  for (let i = 0; i < CELLS; i++) s += grid[i] ? String(grid[i]) : '.';
  return s;
}

/** The indices (0–80) that are part of a duplicate digit in their row, column or 3×3 box — all the
 *  offenders, so the tab can highlight every cell of a clash. Empty cells never clash. */
export function conflicts(grid: ArrayLike<number>): Set<number> {
  const bad = new Set<number>();
  const mark = (idxs: number[]) => {
    const seen = new Map<number, number[]>();
    for (const i of idxs) {
      const v = grid[i];
      if (!v) continue;
      let arr = seen.get(v);
      if (!arr) seen.set(v, (arr = []));
      arr.push(i);
    }
    for (const arr of seen.values()) if (arr.length > 1) for (const i of arr) bad.add(i);
  };
  for (let r = 0; r < GRID; r++) mark(Array.from({ length: GRID }, (_, c) => r * GRID + c));
  for (let c = 0; c < GRID; c++) mark(Array.from({ length: GRID }, (_, r) => r * GRID + c));
  for (let b = 0; b < GRID; b++) {
    const br = ((b / 3) | 0) * 3, bc = (b % 3) * 3;
    mark(Array.from({ length: GRID }, (_, k) => (br + ((k / 3) | 0)) * GRID + (bc + (k % 3))));
  }
  return bad;
}

export function emptyCount(grid: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < CELLS; i++) if (!grid[i]) n++;
  return n;
}

/** The inset rectangle of cell i (0–80) inside an S×S rectified grid image — the central part, clear of
 *  the grid lines at the cell's edges. `inset` is the fraction of a cell dropped on every side. */
export function cellRect(S: number, i: number, inset = INSET): { x0: number; y0: number; x1: number; y1: number } {
  const cell = S / GRID, ins = Math.round(cell * inset);
  const r = (i / GRID) | 0, c = i % GRID;
  return {
    x0: Math.round(c * cell) + ins,
    y0: Math.round(r * cell) + ins,
    x1: Math.round((c + 1) * cell) - ins,
    y1: Math.round((r + 1) * cell) - ins,
  };
}

export const INSET = 0.14; // drop 14 % of each cell's edges — clears thin and bold grid lines alike
// a printed digit darkens this fraction of the inset cell; below FILL_MIN the cell reads empty, above
// FILL_MAX it is a smudge or a mis-crop (not a single digit) and is left to the editable grid
const FILL_MIN = 0.03;
const FILL_MAX = 0.75;

export interface InkResult {
  /** which of the 81 cells hold a printed digit (only these are sent to the OCR) */
  filled: boolean[];
  /** each cell's dark-pixel ratio (for diagnostics / tests) */
  ratios: number[];
  /** the grey level below which a pixel counts as ink (Otsu, over the inset cell regions) */
  threshold: number;
}

/** Split an S×S rectified, greyscale grid image (one byte a pixel, row-major) into its 81 cells and say
 *  which hold a printed digit. Otsu's threshold is taken over the inset cell regions only, so the grid
 *  lines at the borders do not pull it. Pure. */
export function cellInk(grey: Uint8Array | Uint8ClampedArray, S: number, inset = INSET): InkResult {
  const rects = Array.from({ length: CELLS }, (_, i) => cellRect(S, i, inset));
  const hist = new Array(256).fill(0);
  let total = 0;
  for (const { x0, y0, x1, y1 } of rects)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) { hist[grey[y * S + x]]++; total++; }
  const threshold = otsu(hist, total);
  const filled: boolean[] = [], ratios: number[] = [];
  for (const { x0, y0, x1, y1 } of rects) {
    let dark = 0, n = 0;
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) { if (grey[y * S + x] <= threshold) dark++; n++; }
    const ratio = n ? dark / n : 0;
    ratios.push(ratio);
    filled.push(ratio >= FILL_MIN && ratio <= FILL_MAX);
  }
  return { filled, ratios, threshold };
}

/** Otsu's method: the grey level that best splits a histogram into ink and paper. */
function otsu(hist: number[], total: number): number {
  if (!total) return 128;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let wB = 0, sumB = 0, best = 0, th = 128, lo = -1, hi = -1;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; th = t; lo = t; hi = t; }
    else if (between === best && lo >= 0) hi = t; // the max-variance plateau — take its middle
  }
  return lo >= 0 ? ((lo + hi) / 2) | 0 : th;
}

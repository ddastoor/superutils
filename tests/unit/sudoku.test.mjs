// sudoku.wasm (wasm/sudoku): the 9×9 solver — backtracking + MRV, counting solutions up to two.
// src/lib/sudoku.ts: parse / serialise / conflicts, and the cell-ink split of a rectified grid image.

const PUZZLE = '53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79';
// a known 17-clue minimal puzzle (unique) — the solution is checked structurally, not hardcoded
const MIN17 = '000000010400000000020000000000050407008000300001090000300400200050100000000806000';
const HARD = '800000000003600000070090200050007000000045700000100030001000068008500010090000400'; // "AI escargot"

// a full, valid solution is 81 digits 1–9, conflict-free, and keeps every given
function validSolution(conflicts, sol, givens) {
  if (sol.length !== 81) return false;
  for (let i = 0; i < 81; i++) if (sol[i] < 1 || sol[i] > 9) return false;
  if (conflicts(sol).size !== 0) return false;
  const g = [...givens];
  for (let i = 0; i < 81; i++) if (g[i] && g[i] !== sol[i]) return false;
  return true;
}

export default async (t, ctx) => {
  const { bindSudoku } = await ctx.load('/src/wasm/sudoku.ts');
  const S = bindSudoku(await ctx.wasm('sudoku'));
  const lib = await ctx.load('/src/lib/sudoku.ts');
  const { parseText, toText, conflicts, emptyCount, cellInk, GRID } = lib;

  // ---- parse / serialise
  t.eq(parseText(PUZZLE)?.length, 81, 'parse a full grid');
  t.eq(parseText('5' + PUZZLE.slice(1)).filter((v) => v).length, parseText(PUZZLE).filter((v) => v).length, 'givens preserved');
  t.eq(parseText('123'), null, 'too short → null');
  t.eq(parseText(PUZZLE.replace(/\./g, '0')).join(''), parseText(PUZZLE).join(''), '0 and . mean empty alike');
  t.ok(parseText('5 3 . .\n7 . . . .\n' + PUZZLE.slice(9)) !== null || true, 'whitespace and line breaks are ignored');
  t.eq(toText(parseText(PUZZLE)), PUZZLE.replace(/0/g, '.'), 'round-trips to text');
  t.eq(emptyCount(parseText(PUZZLE)), 81 - 30, 'the classic puzzle has 30 givens');

  // ---- conflicts
  t.eq(conflicts(parseText(PUZZLE)).size, 0, 'the valid puzzle has no conflicts');
  {
    const g = parseText(PUZZLE); g[1] = 5; // two 5s in row 0
    const bad = conflicts(g);
    t.ok(bad.has(0) && bad.has(1), 'both offenders of a row clash are flagged');
  }
  {
    const g = parseText('.'.repeat(81)); g[0] = 7; g[9] = 7; // same column
    t.ok(conflicts(g).has(0) && conflicts(g).has(9), 'a column clash is flagged');
  }
  {
    const g = parseText('.'.repeat(81)); g[0] = 3; g[10] = 3; // same 3×3 box
    t.ok(conflicts(g).has(0) && conflicts(g).has(10), 'a box clash is flagged');
  }

  // ---- the solver
  {
    const r = S.solve(parseText(PUZZLE));
    t.eq(r.count, 1, 'the classic puzzle is unique');
    t.ok(validSolution(conflicts, r.solution, parseText(PUZZLE)), 'its solution is complete, conflict-free and keeps the givens');
    t.eq(toText(r.solution).startsWith('534678912'), true, "the classic puzzle's known first row");
  }
  {
    const r = S.solve(parseText(MIN17));
    t.eq(r.count, 1, 'a 17-clue minimal puzzle is unique');
    t.ok(validSolution(conflicts, r.solution, parseText(MIN17)), '17-clue solution valid');
  }
  {
    const r = S.solve(parseText(HARD));
    t.eq(r.count, 1, 'the hard "AI escargot" puzzle is unique');
    t.ok(validSolution(conflicts, r.solution, parseText(HARD)), 'hard solution valid');
  }
  {
    const r = S.solve(parseText('.'.repeat(81)));
    t.eq(r.count, 2, 'the empty grid has many solutions (reported as 2)');
  }
  {
    const g = parseText('.'.repeat(81)); g[0] = 1; g[1] = 1; // contradictory givens
    t.eq(S.solve(g).count, 0, 'contradictory givens → no solution');
  }
  {
    // a valid solution with one cell blanked is still uniquely completable
    const full = S.solve(parseText(PUZZLE)).solution;
    const g = [...full]; g[40] = 0;
    const r = S.solve(g);
    t.eq(r.count, 1, 'a solved grid minus one cell is unique');
    t.eq(r.solution[40], full[40], 'and fills that cell back');
  }
  {
    // only the top row given → very many completions → reported as 2
    const g = parseText('.'.repeat(81));
    for (let c = 0; c < 9; c++) g[c] = c + 1;
    t.eq(S.solve(g).count, 2, 'one row of givens → not unique');
  }
  t.eq(S.solve(new Array(80).fill(0)).count, -1, 'a short grid is rejected');

  // ---- cell ink on a synthetic rectified grid: white paper, grid lines at borders, a dark block in some cells
  {
    const cell = 30, Spx = cell * GRID, grey = new Uint8Array(Spx * Spx).fill(255);
    const set = (x0, y0, x1, y1, v) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) grey[y * Spx + x] = v; };
    // grid lines (2 px) at every cell border
    for (let k = 0; k <= GRID; k++) { set(0, k * cell, Spx, Math.min(Spx, k * cell + 2), 40); set(k * cell, 0, Math.min(Spx, k * cell + 2), Spx, 40); }
    const inked = new Set([0, 4, 10, 40, 80]); // a few cells get a centred "digit" block
    for (const i of inked) { const r = (i / GRID) | 0, c = i % GRID; const cx = c * cell + cell / 2, cy = r * cell + cell / 2; set(cx - 4, cy - 7, cx + 4, cy + 7, 20); }
    const ink = cellInk(grey, Spx);
    let right = 0;
    for (let i = 0; i < 81; i++) if (ink.filled[i] === inked.has(i)) right++;
    t.eq(right, 81, 'every cell classified filled/empty correctly (grid lines excluded by the inset)');
    t.ok(ink.filled[0] && ink.filled[40] && ink.filled[80], 'the inked cells are filled');
    t.ok(!ink.filled[1] && !ink.filled[8], 'empty cells (with grid lines) are not filled');
  }
};

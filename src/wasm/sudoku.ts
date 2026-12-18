// Wrapper for sudoku.wasm (wasm/sudoku): the 9×9 Sudoku solver for the "Sudoku from a Photo" tab (#128).
// `bindSudoku(exports)` is environment-neutral so the Node unit tests use it too. The tab hands it the grid
// (81 bytes, 0 = empty, 1..9) and gets back the first solution and how many solutions there are (up to two).
import { instantiateWasi } from './wasi';
import wasmUrl from './bin/sudoku.wasm?url';
import { lazyEngine } from '../lifecycle';

export interface SolveResult {
  /** -1 bad input, 0 no solution (or contradictory givens), 1 exactly one, 2 two or more */
  count: number;
  /** the first complete solution found (81 bytes, 1..9); all zeros when count < 1 */
  solution: Uint8Array;
}

export function bindSudoku(e: any) {
  /** grid: 81 numbers, 0 = empty, 1..9 given (row-major) */
  function solve(grid: ArrayLike<number>): SolveResult {
    if (grid.length < 81) return { count: -1, solution: new Uint8Array(81) };
    const inp = new Uint8Array(e.memory.buffer, e.su_in(), 81);
    for (let i = 0; i < 81; i++) { const v = grid[i] | 0; inp[i] = v >= 0 && v <= 9 ? v : 255; }
    const count = e.su_solve() as number;
    const solution = new Uint8Array(81);
    solution.set(new Uint8Array(e.memory.buffer, e.su_out(), 81));
    return { count, solution };
  }
  return { solve };
}

export type Sudoku = ReturnType<typeof bindSudoku>;
export const sudoku = lazyEngine('sudoku', () => instantiateWasi(wasmUrl).then((x) => bindSudoku(x.exports)));

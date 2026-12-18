// sudoku.wasm — a classic 9×9 Sudoku solver for the "Sudoku from a Photo" tab (potentials #128).
// Reading the grid off a photo is the OCR's job (Tesseract); SOLVING is an algorithm/loop, so by the
// WASM-first rule (CLAUDE.md §1, §7) it lives here in C, not in TypeScript. No open-source WebAssembly
// Sudoku solver module is published to reuse, so this is our own tiny build from the standard method:
// backtracking with the minimum-remaining-values (MRV) heuristic, counting solutions up to two so the
// tab can tell a unique puzzle from an ambiguous one (a misread digit usually makes it ambiguous or
// contradictory). Deterministic; the hardest human puzzles solve in well under a millisecond.
//
// Buffers: su_in() holds 81 bytes (row-major, 0 = empty, 1..9 given), su_out() the first solution found.
// su_solve() returns -1 bad input, 0 no solution (or contradictory givens), 1 exactly one, 2 two or more.
#include <string.h>
#define API __attribute__((visibility("default")))

static unsigned char g_in[81];
static unsigned char g_out[81];

API unsigned char *su_in(void) { return g_in; }
API unsigned char *su_out(void) { return g_out; }

// may value v (1..9) go in cell i (0..80) of board b, given the digits already placed?
static int ok(const unsigned char *b, int i, int v) {
  int r = i / 9, c = i % 9;
  for (int k = 0; k < 9; k++) {
    if (b[r * 9 + k] == v) return 0; // the row
    if (b[k * 9 + c] == v) return 0; // the column
  }
  int br = (r / 3) * 3, bc = (c / 3) * 3;
  for (int dr = 0; dr < 3; dr++)
    for (int dc = 0; dc < 3; dc++)
      if (b[(br + dr) * 9 + (bc + dc)] == v) return 0; // the 3×3 box
  return 1;
}

static unsigned char work[81];
static unsigned char first[81];
static int count;
static int limit;

// count solutions of `work`, up to `limit`, keeping the first one found in `first`
static void rec(void) {
  if (count >= limit) return;
  // pick the empty cell with the fewest candidates (MRV): prunes the search hard
  int best = -1, bestn = 10, bestmask = 0;
  for (int i = 0; i < 81; i++) {
    if (work[i]) continue;
    int mask = 0, n = 0;
    for (int v = 1; v <= 9; v++)
      if (ok(work, i, v)) { mask |= (1 << v); n++; }
    if (n == 0) return; // a dead end: this branch has no solution
    if (n < bestn) { bestn = n; best = i; bestmask = mask; if (n == 1) break; }
  }
  if (best < 0) { // no empty cell left — a complete solution
    if (count == 0) memcpy(first, work, 81);
    count++;
    return;
  }
  for (int v = 1; v <= 9; v++) {
    if (!(bestmask & (1 << v))) continue;
    work[best] = (unsigned char)v;
    rec();
    work[best] = 0;
    if (count >= limit) return;
  }
}

API int su_solve(void) {
  for (int i = 0; i < 81; i++)
    if (g_in[i] > 9) return -1; // bad input
  memcpy(work, g_in, 81);
  // the givens must not already break a rule (two of a digit in a row/column/box): then there is no solution
  for (int i = 0; i < 81; i++)
    if (work[i]) {
      int v = work[i];
      work[i] = 0;
      if (!ok(work, i, v)) { return 0; }
      work[i] = (unsigned char)v;
    }
  count = 0;
  limit = 2;
  rec();
  if (count >= 1) memcpy(g_out, first, 81);
  return count >= 2 ? 2 : count;
}

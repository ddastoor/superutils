#!/usr/bin/env bash
# Builds src/wasm/bin/sudoku.wasm — the 9×9 Sudoku solver for the "Sudoku from a Photo" tab (potentials #128).
# Backtracking + MRV, counting solutions up to two; see sudoku.c. Our own tiny build (no open-source
# WebAssembly Sudoku solver exists to reuse — CLAUDE.md §1, WASM-AUDIT 241).
#   ZIG=/path/to/zig wasm/sudoku/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; ZIG="${ZIG:-zig}"
$ZIG cc --target=wasm32-wasi -mexec-model=reactor -O2 "$HERE/sudoku.c" \
  $(grep -oE '^API [^(]*\b(su_[a-z_]+)\(' "$HERE/sudoku.c" | grep -oE 'su_[a-z_]+' | sort -u | sed 's/^/-Wl,--export=/' | tr '\n' ' ') \
  -Wl,--strip-all -Wl,-z,stack-size=262144 -o "$ROOT/src/wasm/bin/sudoku.wasm"
ls -l "$ROOT/src/wasm/bin/sudoku.wasm"

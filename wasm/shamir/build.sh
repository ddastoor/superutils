#!/usr/bin/env bash
# Builds src/wasm/bin/shamir.wasm — constant-time GF(256) Shamir's Secret Sharing + SHA-256-64 integrity verification
# for the Shamir Secret Split tab (potentials #9).
#   ZIG=/path/to/zig wasm/shamir/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; ZIG="${ZIG:-zig}"
$ZIG cc --target=wasm32-wasi -mexec-model=reactor -O3 "$HERE/shamir.c" \
  $(grep -oE '^API [^(]*\b(sh_[a-z0-9_]+)\(' "$HERE/shamir.c" | grep -oE 'sh_[a-z0-9_]+' | sort -u | sed 's/^/-Wl,--export=/' | tr '\n' ' ') \
  -Wl,--strip-all -Wl,-z,stack-size=65536 -o "$ROOT/src/wasm/bin/shamir.wasm"
ls -l "$ROOT/src/wasm/bin/shamir.wasm"

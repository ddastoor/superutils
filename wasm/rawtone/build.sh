#!/usr/bin/env bash
# Builds src/wasm/bin/rawtone.wasm — 16-bit linear RAW photo tone-mapper & histogram WASM engine for #38:
#   ZIG=/path/to/zig wasm/rawtone/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; ZIG="${ZIG:-zig}"
$ZIG cc --target=wasm32-wasi -mexec-model=reactor -O3 "$HERE/rawtone.c" -lm \
  $(grep -oE '^API [^(]*\b(rt_[a-z0-9_]+)\(' "$HERE/rawtone.c" | grep -oE 'rt_[a-z0-9_]+' | sort -u | sed 's/^/-Wl,--export=/' | tr '\n' ' ') \
  -Wl,--strip-all -Wl,-z,stack-size=65536 -o "$ROOT/src/wasm/bin/rawtone.wasm"
ls -lh "$ROOT/src/wasm/bin/rawtone.wasm"

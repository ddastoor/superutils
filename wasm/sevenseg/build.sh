#!/usr/bin/env bash
# Builds src/wasm/bin/sevenseg.wasm — the seven-segment digit recogniser for the Meter Reading Snap tab (potentials #126).
# A port of ssocr's recognition method (GPL-3.0, Erik Auerswald) reading a plain greyscale buffer; see sevenseg.c.
#   ZIG=/path/to/zig wasm/sevenseg/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; ZIG="${ZIG:-zig}"
$ZIG cc --target=wasm32-wasi -mexec-model=reactor -O2 "$HERE/sevenseg.c" \
  $(grep -oE '^API [^(]*\b(ss_[a-z_]+)\(' "$HERE/sevenseg.c" | grep -oE 'ss_[a-z_]+' | sort -u | sed 's/^/-Wl,--export=/' | tr '\n' ' ') \
  -Wl,--strip-all -Wl,-z,stack-size=131072 -o "$ROOT/src/wasm/bin/sevenseg.wasm"
ls -l "$ROOT/src/wasm/bin/sevenseg.wasm"

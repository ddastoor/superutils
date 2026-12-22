#!/usr/bin/env bash
# Builds src/wasm/bin/bpmkey.wasm — compact MIR DSP engine for BPM & Key Detector (#11):
# SuperFlux spectral-flux onset novelty + autocorrelation/comb tempogram + HPCP chromagram + 24-key correlation.
#   ZIG=/path/to/zig wasm/bpmkey/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; ZIG="${ZIG:-zig}"
$ZIG cc --target=wasm32-wasi -mexec-model=reactor -O3 "$HERE/bpmkey.c" -lm \
  $(grep -oE '^API [^(]*\b(bk_[a-z0-9_]+)\(' "$HERE/bpmkey.c" | grep -oE 'bk_[a-z0-9_]+' | sort -u | sed 's/^/-Wl,--export=/' | tr '\n' ' ') \
  -Wl,--strip-all -Wl,-z,stack-size=65536 -o "$ROOT/src/wasm/bin/bpmkey.wasm"
ls -lh "$ROOT/src/wasm/bin/bpmkey.wasm"

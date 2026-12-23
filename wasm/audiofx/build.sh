#!/usr/bin/env bash
# Builds src/wasm/bin/audiofx.wasm — Studio Audio Effects DSP engine for #42:
# RBJ 5-band EQ + Bass Boost + HPF, Stereo Chorus, Damped Ping-Pong Echo, Freeverb Reverb,
# Mid/Side Stereo Width, Raised-Cosine Fades, Peak/RMS Normalization & Soft-Knee Limiter.
#   ZIG=/path/to/zig wasm/audiofx/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; ZIG="${ZIG:-zig}"
$ZIG cc --target=wasm32-wasi -mexec-model=reactor -O3 "$HERE/audiofx.c" -lm \
  $(grep -oE '^API [^(]*\b(afx_[a-z0-9_]+)\(' "$HERE/audiofx.c" | grep -oE 'afx_[a-z0-9_]+' | sort -u | sed 's/^/-Wl,--export=/' | tr '\n' ' ') \
  -Wl,--strip-all -Wl,-z,stack-size=65536 -o "$ROOT/src/wasm/bin/audiofx.wasm"
ls -lh "$ROOT/src/wasm/bin/audiofx.wasm"

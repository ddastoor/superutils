#!/usr/bin/env bash
# Builds src/wasm/bin/stego.wasm — compact Steganography engine for Hidden Message (#37):
# O(1)-RAM cycle-walking 4-round Feistel LSB bit-scattering for RGB images & 16-bit PCM WAV audio,
# IEEE CRC-32, exact PSNR/SNR quality measurement, and LSB-plane visual inspector.
#   ZIG=/path/to/zig wasm/stego/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; ZIG="${ZIG:-zig}"
$ZIG cc --target=wasm32-wasi -mexec-model=reactor -O3 "$HERE/stego.c" -lm \
  $(grep -oE '^API [^(]*\b(st_[a-z0-9_]+)\(' "$HERE/stego.c" | grep -oE 'st_[a-z0-9_]+' | sort -u | sed 's/^/-Wl,--export=/' | tr '\n' ' ') \
  -Wl,--strip-all -Wl,-z,stack-size=65536 -o "$ROOT/src/wasm/bin/stego.wasm"
ls -lh "$ROOT/src/wasm/bin/stego.wasm"

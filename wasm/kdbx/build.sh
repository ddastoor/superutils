#!/usr/bin/env bash
# Builds src/wasm/bin/kdbx.wasm — compact supplementary WASM crypto for KeePass Vault Viewer (#68):
# NIST FIPS 197 AES-256-ECB + multi-round AES-KDF, DJB Salsa20/20, and Schneier Twofish-256-CBC.
#   ZIG=/path/to/zig wasm/kdbx/build.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; ZIG="${ZIG:-zig}"
$ZIG cc --target=wasm32-wasi -mexec-model=reactor -O3 "$HERE/kdbx.c" \
  $(grep -oE '^API [^(]*\b(kb_[a-z0-9_]+)\(' "$HERE/kdbx.c" | grep -oE 'kb_[a-z0-9_]+' | sort -u | sed 's/^/-Wl,--export=/' | tr '\n' ' ') \
  -Wl,--strip-all -Wl,-z,stack-size=65536 -o "$ROOT/src/wasm/bin/kdbx.wasm"
ls -l "$ROOT/src/wasm/bin/kdbx.wasm"

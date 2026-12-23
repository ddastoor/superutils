// Lazy loader for @lottiefiles/dotlottie-web (ThorVG C++ → WebAssembly, MIT).
// Always points DotLottie.setWasmUrl() to our self-hosted public/vendor/dotlottie/dotlottie-player.wasm
// so zero requests ever go to jsDelivr or unpkg.
import type { DotLottie as DotLottieClass } from '@lottiefiles/dotlottie-web';

let modPromise: Promise<typeof DotLottieClass> | null = null;

export async function getDotLottieClass(): Promise<typeof DotLottieClass> {
  if (!modPromise) {
    modPromise = import('@lottiefiles/dotlottie-web').then((m) => {
      const wasmUrl = new URL('vendor/dotlottie/dotlottie-player.wasm', document.baseURI).href;
      m.DotLottie.setWasmUrl(wasmUrl);
      return m.DotLottie;
    });
  }
  return modPromise;
}

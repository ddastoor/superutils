// Lazy loader for official RFC 6330 RaptorQ Rust → WebAssembly (raptorq@1.7.24, Apache-2.0, 235 KB).
// Zero WASM fetched on tab open; supports both browser fetch(?url) and Node initSync(bytes).
import init, { initSync, Encoder, Decoder, EncodingPacket } from 'raptorq/raptorq.js';
import wasmUrl from 'raptorq/raptorq_bg.wasm?url';

export interface RaptorQModule {
  Encoder: typeof Encoder;
  Decoder: typeof Decoder;
  EncodingPacket: typeof EncodingPacket;
}

let ready: Promise<RaptorQModule> | null = null;

/** Initialize synchronously from raw WASM bytes (used in Node unit tests). */
export function initRaptorQSync(wasmBytes: Uint8Array): RaptorQModule {
  initSync(wasmBytes);
  const mod: RaptorQModule = { Encoder, Decoder, EncodingPacket };
  ready = Promise.resolve(mod);
  return mod;
}

/** Lazily fetch & instantiate raptorq_bg.wasm in the browser. */
export function getRaptorQ(): Promise<RaptorQModule> {
  if (!ready) {
    ready = (async () => {
      const res = await fetch(wasmUrl);
      if (!res.ok) throw new Error(`Could not load RaptorQ WebAssembly (${res.status})`);
      await init(await res.arrayBuffer());
      return { Encoder, Decoder, EncodingPacket };
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

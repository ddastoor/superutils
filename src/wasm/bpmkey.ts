// Wrapper & lazy loader for bpmkey.wasm (wasm/bpmkey/bpmkey.c — 27 KB MIR DSP engine).
// `bindBpmKey(inst)` is environment-neutral so Node unit tests and browser workers share the exact same ABI.
import { instantiateWasi, memIO, type WasiInstance } from './wasi';
import wasmUrl from './bin/bpmkey.wasm?url';
import { lazyEngine } from '../lifecycle';

export const BK_OUT_FLOATS = 92;

export function bindBpmKey(inst: WasiInstance | any) {
  const e = inst.exports ?? inst;
  const x: WasiInstance = { exports: e, memory: inst.memory ?? e.memory };
  const io = memIO(x, 'bk_alloc', 'bk_free');

  return {
    /** Analyze mono Float32 PCM samples at `sampleRate` Hz; returns the 92-float DSP result vector. */
    analyzeRaw(mono: Float32Array, sampleRate: number): Float32Array {
      if (!mono.length) throw new Error('Audio buffer is empty.');
      const byteLen = mono.length * 4;
      const inPtr = io.alloc(byteLen);
      const outPtr = io.alloc(BK_OUT_FLOATS * 4);
      try {
        new Float32Array(x.memory.buffer, inPtr, mono.length).set(mono);
        const rc = e.bk_analyze(inPtr, mono.length, Math.round(sampleRate), outPtr);
        if (rc === -1) throw new Error('Audio clip is too short to analyze (need at least 512 samples).');
        if (rc === -2) throw new Error(`Unsupported audio sample rate: ${sampleRate} Hz.`);
        if (rc !== 0) throw new Error(`Audio analysis failed (code ${rc}).`);
        return new Float32Array(x.memory.buffer.slice(outPtr, outPtr + BK_OUT_FLOATS * 4));
      } finally {
        io.free(inPtr);
        io.free(outPtr);
      }
    },
  };
}

export type BpmKeyEngine = ReturnType<typeof bindBpmKey>;

export const getBpmKey = lazyEngine<BpmKeyEngine>('bpmkey', async () =>
  bindBpmKey(await instantiateWasi(wasmUrl)),
);

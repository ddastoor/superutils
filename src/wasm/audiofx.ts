// Wrapper & lazy loader for audiofx.wasm (wasm/audiofx/audiofx.c — 35 KB studio DSP engine).
// `bindAudioFx(inst)` is environment-neutral so Node unit tests and browser share the exact same ABI.
import { instantiateWasi, memIO, type WasiInstance } from './wasi';
import wasmUrl from './bin/audiofx.wasm?url';
import { lazyEngine } from '../lifecycle';

export interface AudioFxMetrics {
  inRmsDb: number;
  inPeakDb: number;
  outRmsDb: number;
  outPeakDb: number;
  limiterReductionDb: number;
}

export function bindAudioFx(inst: WasiInstance | any) {
  const e = inst.exports ?? inst;
  const x: WasiInstance = { exports: e, memory: inst.memory ?? e.memory };
  const io = memIO(x, 'afx_alloc', 'afx_free');

  return {
    /** Process mono or stereo planar Float32 channels through the 24-param studio DSP chain. */
    process(
      channels: Float32Array[],
      sampleRate: number,
      params24: Float32Array,
      extraFrames = 0,
    ): { channels: Float32Array[]; metrics: AudioFxMetrics } {
      if (!channels.length || !channels[0].length) throw new Error('Audio buffer is empty.');
      const nch = Math.min(2, channels.length);
      const inFrames = channels[0].length;
      const outFrames = inFrames + Math.max(0, Math.round(extraFrames));
      if (params24.length !== 24) throw new Error('params24 must have 24 floats.');

      const inPtr = io.alloc(nch * inFrames * 4);
      const outPtr = io.alloc(nch * outFrames * 4);
      const pPtr = io.alloc(24 * 4);
      const mPtr = io.alloc(8 * 4);
      try {
        for (let c = 0; c < nch; c++) {
          new Float32Array(x.memory.buffer, inPtr + c * inFrames * 4, inFrames).set(channels[c]);
        }
        new Float32Array(x.memory.buffer, pPtr, 24).set(params24);
        const rc = e.afx_process(inPtr, outPtr, inFrames, outFrames, nch, Math.round(sampleRate), pPtr, mPtr);
        if (rc === -3) throw new Error(`Unsupported sample rate: ${sampleRate} Hz.`);
        if (rc !== 0) throw new Error(`Audio effects processing failed (code ${rc}).`);

        const outChs: Float32Array[] = [];
        for (let c = 0; c < nch; c++) {
          const byteOff = outPtr + c * outFrames * 4;
          outChs.push(new Float32Array(x.memory.buffer.slice(byteOff, byteOff + outFrames * 4)));
        }
        const m = new Float32Array(x.memory.buffer.slice(mPtr, mPtr + 8 * 4));
        return {
          channels: outChs,
          metrics: {
            inRmsDb: Math.round(m[0] * 10) / 10,
            inPeakDb: Math.round(m[1] * 10) / 10,
            outRmsDb: Math.round(m[2] * 10) / 10,
            outPeakDb: Math.round(m[3] * 10) / 10,
            limiterReductionDb: Math.round(m[4] * 10) / 10,
          },
        };
      } finally {
        io.free(inPtr);
        io.free(outPtr);
        io.free(pPtr);
        io.free(mPtr);
      }
    },

    /** Compute `bins` peak envelope bars (0..1) for waveform preview. */
    peaks(channels: Float32Array[], bins = 96): Float32Array {
      if (!channels.length || !channels[0].length) return new Float32Array(bins);
      const nch = Math.min(2, channels.length);
      const frames = channels[0].length;
      const inPtr = io.alloc(nch * frames * 4);
      const outPtr = io.alloc(bins * 4);
      try {
        for (let c = 0; c < nch; c++) {
          new Float32Array(x.memory.buffer, inPtr + c * frames * 4, frames).set(channels[c]);
        }
        const rc = e.afx_peaks(inPtr, frames, nch, outPtr, bins);
        if (rc !== 0) return new Float32Array(bins);
        return new Float32Array(x.memory.buffer.slice(outPtr, outPtr + bins * 4));
      } finally {
        io.free(inPtr);
        io.free(outPtr);
      }
    },
  };
}

export type AudioFxEngine = ReturnType<typeof bindAudioFx>;

export const getAudioFx = lazyEngine<AudioFxEngine>('audiofx', async () =>
  bindAudioFx(await instantiateWasi(wasmUrl)),
);

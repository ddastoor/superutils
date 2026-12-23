// Exhaustive unit tests for Audio Effects (#/audiofx, potentials #42):
// Mathematically verifies every DSP stage of audiofx.wasm directly in Node (zero ffmpeg dependency):
//  - Flat passthrough, High-Pass filter attenuation, Bass Boost shelf gain, 5-band EQ treble cut
//  - Stereo Ping-Pong Echo impulse timing & tail preservation, Freeverb stereo decorrelated reverb tail
//  - Stereo Quadrature Chorus modulation, Mid/Side Stereo Width (0% mono cancellation & 150% widen)
//  - Raised-cosine Fade In & Fade Out endpoints, Peak Normalize (-1 dBFS), RMS Loudness Normalize & Soft-Knee Limiter
//  - All 8 presets, waveform peaks extractor, and error paths (empty buffer, invalid sample rate)
export default async (t, { load, wasm }) => {
  const { bindAudioFx } = await load('/src/wasm/audiofx.ts');
  const fx = await load('/src/lib/audiofx.ts');
  const engine = bindAudioFx(await wasm('audiofx'));

  const SR = 44100;
  const sine = (hz, sec, amp = 0.5, sr = SR) =>
    Float32Array.from({ length: Math.round(sr * sec) }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr));
  const rmsRange = (a, s, e) => {
    let q = 0;
    for (let i = s; i < e; i++) q += a[i] * a[i];
    return Math.sqrt(q / Math.max(1, e - s));
  };
  const db = (x) => (x > 1e-9 ? 20 * Math.log10(x) : -180);

  // ---- 1. Flat passthrough preserves signal cleanly ----
  {
    const src = sine(1000, 0.5, 0.5);
    const res = fx.applyAudioFx(engine, [src], SR, { ...fx.DEFAULT_AUDIOFX, limiter: false });
    t.eq(res.channels.length, 1, 'mono stays mono');
    t.eq(res.channels[0].length, src.length, 'flat passthrough keeps exact frame count');
    let maxDiff = 0;
    for (let i = 0; i < src.length; i++) maxDiff = Math.max(maxDiff, Math.abs(res.channels[0][i] - src[i]));
    t.ok(maxDiff < 1e-5, `flat passthrough bit-accurate (maxDiff=${maxDiff})`);
    t.eq(res.beforePeaks.length, 80, 'returns 80 before waveform peaks');
    t.eq(res.afterPeaks.length, 80, 'returns 80 after waveform peaks');
  }

  // ---- 2. High-Pass Rumble Filter (200 Hz) cuts 40 Hz rumble, keeps 2000 Hz ----
  {
    const rumble = sine(40, 0.5, 0.5);
    const voice = sine(2000, 0.5, 0.5);
    const cfg = { ...fx.DEFAULT_AUDIOFX, highpassHz: 200, limiter: false };
    const rOut = fx.applyAudioFx(engine, [rumble], SR, cfg).channels[0];
    const vOut = fx.applyAudioFx(engine, [voice], SR, cfg).channels[0];
    const cutDb = db(rmsRange(rOut, 4000, rOut.length) / rmsRange(rumble, 4000, rumble.length));
    const passDb = db(rmsRange(vOut, 4000, vOut.length) / rmsRange(voice, 4000, voice.length));
    t.ok(cutDb < -20, `200 Hz HPF strongly cuts 40 Hz rumble (${cutDb.toFixed(1)} dB)`);
    t.ok(Math.abs(passDb) < 0.5, `200 Hz HPF leaves 2000 Hz transparent (${passDb.toFixed(2)} dB)`);
  }

  // ---- 3. Bass Boost (+10 dB @ 80 Hz) lifts 55 Hz bass, leaves 4000 Hz flat ----
  {
    const low = sine(55, 0.5, 0.15);
    const hi = sine(4000, 0.5, 0.15);
    const cfg = { ...fx.DEFAULT_AUDIOFX, bassBoostDb: 10, limiter: false };
    const lOut = fx.applyAudioFx(engine, [low], SR, cfg).channels[0];
    const hOut = fx.applyAudioFx(engine, [hi], SR, cfg).channels[0];
    const boostDb = db(rmsRange(lOut, 4000, lOut.length) / rmsRange(low, 4000, low.length));
    const hiDb = db(rmsRange(hOut, 4000, hOut.length) / rmsRange(hi, 4000, hi.length));
    t.ok(boostDb > 6.5 && boostDb < 11, `Bass Boost lifts 55 Hz by ~7-10 dB (got +${boostDb.toFixed(1)} dB)`);
    t.ok(Math.abs(hiDb) < 0.5, `Bass Boost leaves 4000 Hz untouched (${hiDb.toFixed(2)} dB)`);
  }

  // ---- 4. 5-Band EQ Treble cut (-12 dB @ 8.5 kHz) attenuates 10 kHz, keeps 400 Hz ----
  {
    const mid = sine(400, 0.4, 0.4);
    const air = sine(10000, 0.4, 0.4);
    const cfg = { ...fx.DEFAULT_AUDIOFX, eqTrebleDb: -12, limiter: false };
    const mOut = fx.applyAudioFx(engine, [mid], SR, cfg).channels[0];
    const aOut = fx.applyAudioFx(engine, [air], SR, cfg).channels[0];
    const cutDb = db(rmsRange(aOut, 2000, aOut.length) / rmsRange(air, 2000, air.length));
    const midDb = db(rmsRange(mOut, 2000, mOut.length) / rmsRange(mid, 2000, mid.length));
    t.ok(cutDb < -7, `Treble -12 dB cuts 10 kHz (${cutDb.toFixed(1)} dB)`);
    t.ok(Math.abs(midDb) < 0.5, `Treble -12 dB keeps 400 Hz flat (${midDb.toFixed(2)} dB)`);
  }

  // ---- 5. Stereo Ping-Pong Echo produces delayed repeats + tail on opposite channel ----
  {
    const len = SR; // 1.0 s
    const L = new Float32Array(len);
    const R = new Float32Array(len);
    for (let i = 0; i < 400; i++) L[i] = 0.8 * Math.sin((2 * Math.PI * 1000 * i) / SR); // short pulse on Left only
    const cfg = { ...fx.DEFAULT_AUDIOFX, echoMix: 60, echoDelayMs: 200, echoFeedback: 50, echoPingPong: true, keepTail: true };
    const res = fx.applyAudioFx(engine, [L, R], SR, cfg);
    t.ok(res.channels[0].length > len, `echo keepTail extends output length (${res.channels[0].length} > ${len})`);
    const tap1L = rmsRange(res.channels[0], Math.round(0.2 * SR), Math.round(0.21 * SR));
    const tap2R = rmsRange(res.channels[1], Math.round(0.4 * SR), Math.round(0.41 * SR));
    t.ok(tap1L > 0.05 && tap2R > 0.02, `ping-pong echo repeats on L@200ms (${tap1L.toFixed(3)}) and bounces to R@400ms (${tap2R.toFixed(3)})`);
  }

  // ---- 6. Freeverb Stereo Reverb produces decorrelated decay tail ----
  {
    const len = Math.round(SR * 0.5);
    const L = new Float32Array(len);
    const R = new Float32Array(len);
    for (let i = 0; i < 600; i++) {
      const v = 0.7 * Math.sin((2 * Math.PI * 800 * i) / SR);
      L[i] = v; R[i] = v;
    }
    const cfg = { ...fx.DEFAULT_AUDIOFX, reverbMix: 50, reverbRoom: 80, reverbDamp: 30, keepTail: true };
    const res = fx.applyAudioFx(engine, [L, R], SR, cfg);
    t.ok(res.channels[0].length > len + SR, 'reverb keepTail appends decay tail');
    const tailL = rmsRange(res.channels[0], len + 1000, len + 20000);
    const tailR = rmsRange(res.channels[1], len + 1000, len + 20000);
    let diffLR = 0;
    for (let i = len; i < len + 10000; i++) diffLR += Math.abs(res.channels[0][i] - res.channels[1][i]);
    t.ok(tailL > 0.005 && tailR > 0.005, `reverb tail has audible decay (L=${tailL.toFixed(4)}, R=${tailR.toFixed(4)})`);
    t.ok(diffLR > 1.0, `Freeverb stereo spread decorrelates L & R tails (sumDiff=${diffLR.toFixed(2)})`);
  }

  // ---- 7. Stereo Chorus & Mid/Side Stereo Width ----
  {
    const s = sine(440, 0.5, 0.4);
    const neg = Float32Array.from(s, (v) => -v);
    const monoRes = fx.applyAudioFx(engine, [s, neg], SR, { ...fx.DEFAULT_AUDIOFX, stereoWidth: 0 });
    t.ok(rmsRange(monoRes.channels[0], 0, s.length) < 1e-5, '0% stereo width collapses anti-phase side signal to silence');
    const chRes = fx.applyAudioFx(engine, [s, s], SR, { ...fx.DEFAULT_AUDIOFX, chorusMix: 60, chorusRateHz: 1.5, chorusDepthMs: 4 });
    let diff = 0;
    for (let i = 2000; i < 12000; i++) diff += Math.abs(chRes.channels[0][i] - chRes.channels[1][i]);
    t.ok(diff > 10, `quadrature stereo chorus widens mono-in-stereo (L/R diff=${diff.toFixed(1)})`);
  }

  // ---- 8. Raised-Cosine Fade In & Fade Out ----
  {
    const dc = new Float32Array(SR * 2).fill(0.5);
    const res = fx.applyAudioFx(engine, [dc], SR, { ...fx.DEFAULT_AUDIOFX, fadeInSec: 0.5, fadeOutSec: 0.5, limiter: false });
    const y = res.channels[0];
    t.ok(Math.abs(y[0]) < 1e-4, 'fade-in starts at 0');
    t.near(y[Math.round(SR * 0.25)], 0.25, 0.01, 'raised-cosine fade-in hits 50% at midpoint');
    t.near(y[SR], 0.5, 1e-4, 'middle untouched by fades');
    t.ok(Math.abs(y[y.length - 1]) < 0.01, 'fade-out ends near 0');
  }

  // ---- 9. Peak Normalize, RMS Loudness Normalize & Soft-Knee Limiter ----
  {
    const quiet = sine(1000, 0.5, 0.05); // ~-26 dBFS peak, -29 dBFS RMS
    const pkRes = fx.applyAudioFx(engine, [quiet], SR, { ...fx.DEFAULT_AUDIOFX, normalize: 'peak', normalizeTargetDb: -1, limiter: false });
    t.near(pkRes.metrics.outPeakDb, -1.0, 0.2, `Peak normalize hits -1.0 dBFS (got ${pkRes.metrics.outPeakDb})`);

    const rmsRes = fx.applyAudioFx(engine, [quiet], SR, { ...fx.DEFAULT_AUDIOFX, normalize: 'rms', normalizeTargetDb: -14, limiter: true });
    t.near(rmsRes.metrics.outRmsDb, -14.0, 0.5, `RMS normalize hits -14.0 dBFS (got ${rmsRes.metrics.outRmsDb})`);

    const hot = sine(1000, 0.3, 0.9);
    const limRes = fx.applyAudioFx(engine, [hot], SR, { ...fx.DEFAULT_AUDIOFX, gainDb: 12, limiter: true });
    t.ok(limRes.metrics.outPeakDb <= 0.0 && limRes.metrics.limiterReductionDb > 5, `soft-knee limiter tames +12 dB overload (peak=${limRes.metrics.outPeakDb}, GR=${limRes.metrics.limiterReductionDb} dB)`);
  }

  // ---- 10. All 8 presets, summary helper & error paths ----
  const stereo = [sine(300, 0.3, 0.3), sine(600, 0.3, 0.3)];
  for (const pr of fx.AUDIOFX_PRESETS) {
    const cfg = fx.presetSettings(pr.id);
    const r = fx.applyAudioFx(engine, stereo, SR, cfg);
    t.ok(r.channels[0].every((v) => Number.isFinite(v) && Math.abs(v) <= 1.001), `preset "${pr.name}" outputs finite bounded audio`);
  }
  t.ok(fx.activeEffectsSummary(fx.presetSettings('podcast')).includes('HPF 85 Hz'), 'activeEffectsSummary lists active modules');
  t.eq(fx.formatDb(-120), '−∞ dBFS', 'formatDb formats silence as −∞ dBFS');
  t.throws(() => engine.process([], SR, new Float32Array(24)), 'empty channel list throws');
  t.throws(() => engine.process([new Float32Array(0)], SR, new Float32Array(24)), '0-frame buffer throws');
  t.throws(() => engine.process([sine(440, 0.1)], 1000, new Float32Array(24)), 'unsupported sample rate throws');
};

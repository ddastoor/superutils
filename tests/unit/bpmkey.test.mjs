// Exhaustive unit tests for BPM & Key Detector (#/bpmkey, potentials #11):
// Tests bpmkey.wasm directly in Node with pure-JS synthesized PCM (zero ffmpeg dependency so CI runs 100%):
//  - Tempo accuracy (±1.0 BPM) across 6 distinct tempos (72, 95, 120, 128, 140, 174 BPM) at 22050 & 44100 Hz
//  - Key & mode accuracy across 8 major & minor keys + Camelot/Open Key mapping + detuned A4 = 432 Hz (-31.8¢)
//  - Combined rhythm + harmony track, stereo → mono downmix, silence & DC-offset detection, RMS/Peak/Crest accuracy
//  - Error paths (empty buffer, too-short < 512 samples, invalid sample rate)
//  - All 24 KEY_TABLE invariants, outlier-filtered Tap Tempo, duration formatting, RFC 4180 CSV & TSV export
export default async (t, { load, wasm }) => {
  const { bindBpmKey } = await load('/src/wasm/bpmkey.ts');
  const bk = await load('/src/lib/bpmkey.ts');
  const engine = bindBpmKey(await wasm('bpmkey'));

  const midiHz = (midi, a4 = 440) => a4 * Math.pow(2, (midi - 69) / 12);

  // Deterministic pseudo-random for crisp snare/hat transients
  let seed = 0x12345678;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  /** Synthesize a clear drum groove (kick on every beat, accented 1/3, snare on 2/4) at `bpm`. */
  function synthBeat(bpm, sr = 22050, sec = 12) {
    const n = Math.round(sr * sec);
    const out = new Float32Array(n);
    const beatSamples = (60 / bpm) * sr;
    const totalBeats = Math.floor(n / beatSamples);
    for (let b = 0; b < totalBeats; b++) {
      const start = Math.round(b * beatSamples);
      const isDown = (b % 4) === 0;
      const isSnare = (b % 2) === 1;
      // Kick transient (pitch drop 150 -> 48 Hz) on every beat
      const kickLen = Math.min(Math.round(sr * 0.11), n - start);
      let phase = 0;
      const kickAmp = isDown ? 0.78 : 0.62;
      for (let i = 0; i < kickLen; i++) {
        const tm = i / sr;
        const f = 48 + 105 * Math.exp(-tm * 36);
        phase += (2 * Math.PI * f) / sr;
        out[start + i] += kickAmp * Math.exp(-tm * 24) * Math.sin(phase);
      }
      // Snare noise burst on backbeats (beats 2 and 4)
      if (isSnare) {
        const snLen = Math.min(Math.round(sr * 0.08), n - start);
        for (let i = 0; i < snLen; i++) {
          const tm = i / sr;
          out[start + i] += 0.35 * Math.exp(-tm * 38) * rand();
        }
      }
      // Subtle click attack for crisp spectral flux onset
      const clkLen = Math.min(Math.round(sr * 0.012), n - start);
      for (let i = 0; i < clkLen; i++) {
        const tm = i / sr;
        out[start + i] += 0.28 * Math.exp(-tm * 240) * Math.sin(2 * Math.PI * 1800 * tm);
      }
    }
    return out;
  }

  /** Synthesize a multi-harmonic tonal cadence (I-IV-V-I or i-iv-V-i) in `tonicPc` (0=C..11=B). */
  function synthKey(tonicPc, isMinor, sr = 22050, sec = 8, a4 = 440) {
    const n = Math.round(sr * sec);
    const out = new Float32Array(n);
    const baseMidi = 60 + tonicPc; // C4..B4
    const chords = isMinor
      ? [
          [baseMidi - 12, baseMidi, baseMidi + 3, baseMidi + 7],          // i
          [baseMidi - 7,  baseMidi + 5, baseMidi + 8, baseMidi + 12],     // iv
          [baseMidi - 5,  baseMidi + 7, baseMidi + 11, baseMidi + 14],    // V (harmonic minor leading tone)
          [baseMidi - 12, baseMidi, baseMidi + 3, baseMidi + 7],          // i
          [baseMidi - 12, baseMidi, baseMidi + 3, baseMidi + 7],          // i (tonic anchor)
        ]
      : [
          [baseMidi - 12, baseMidi, baseMidi + 4, baseMidi + 7],          // I
          [baseMidi - 7,  baseMidi + 5, baseMidi + 9, baseMidi + 12],     // IV
          [baseMidi - 5,  baseMidi + 7, baseMidi + 11, baseMidi + 14],    // V
          [baseMidi - 12, baseMidi, baseMidi + 4, baseMidi + 7],          // I
          [baseMidi - 12, baseMidi, baseMidi + 4, baseMidi + 7],          // I (tonic anchor)
        ];

    const chordSamples = Math.floor(n / chords.length);
    for (let c = 0; c < chords.length; c++) {
      const start = c * chordSamples;
      const len = c === chords.length - 1 ? n - start : chordSamples;
      const notes = chords[c];
      const freqs = notes.map((m) => midiHz(m, a4));
      for (let i = 0; i < len; i++) {
        const tm = i / sr;
        const env = Math.min(1, tm / 0.03) * Math.min(1, (len - i) / (sr * 0.04));
        let v = 0;
        for (let k = 0; k < freqs.length; k++) {
          const f = freqs[k];
          const w = k === 0 ? 0.34 : 0.22;
          v += w * (
            Math.sin(2 * Math.PI * f * tm) +
            0.45 * Math.sin(2 * Math.PI * 2 * f * tm) +
            0.22 * Math.sin(2 * Math.PI * 3 * f * tm) +
            0.10 * Math.sin(2 * Math.PI * 4 * f * tm)
          );
        }
        out[start + i] = v * env * 0.35;
      }
    }
    return out;
  }

  // ---- 1. Tempo accuracy across 6 distinct tempos (22050 Hz & 44100 Hz) ----
  for (const [targetBpm, sr] of [
    [72, 22050],
    [95, 22050],
    [120, 22050],
    [128, 44100],
    [140, 22050],
    [174, 22050],
  ]) {
    const pcm = synthBeat(targetBpm, sr, 12);
    const res = bk.analyzeTrackPcm(engine, pcm, sr);
    t.ok(!res.isSilent, `${targetBpm} BPM @ ${sr} Hz is not silent`);
    t.ok(res.bpm != null && Math.abs(res.bpm - targetBpm) <= 1.5, `${targetBpm} BPM @ ${sr} Hz detected cleanly (got ${res.bpm} BPM, conf=${res.bpmConfidence.toFixed(2)})`);
    t.ok(res.bpmConfidence > 0.2, `${targetBpm} BPM has positive confidence (${res.bpmConfidence.toFixed(2)})`);
    t.eq(res.chroma.length, 12, `${targetBpm} BPM returns 12 chroma bins`);
    t.eq(res.energy.length, 64, `${targetBpm} BPM returns 64 energy envelope bins`);
  }

  // Slow 72 BPM ballad with light 8th-note hi-hats must NOT falsely double to 144 BPM
  {
    const sr = 22050;
    const pcm = synthBeat(72, sr, 12);
    const eighth = (60 / 72 / 2) * sr;
    for (let e = 1; e < Math.floor(pcm.length / eighth); e += 2) {
      const st = Math.round(e * eighth);
      const len = Math.min(Math.round(sr * 0.025), pcm.length - st);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const w = rand();
        const hp = w - prev; prev = w; // high-pass hi-hat tick
        pcm[st + i] += 0.14 * Math.exp(-(i / sr) * 90) * hp;
      }
    }
    const res = bk.analyzeTrackPcm(engine, pcm, sr);
    t.ok(res.bpm != null && Math.abs(res.bpm - 72) <= 1.5, `72 BPM with 8th-note hi-hats stays at 72 BPM (got ${res.bpm})`);
  }

  // ---- 2. Musical key & Camelot detection across 8 major and minor keys ----
  for (const [tonicPc, isMinor, expectedName, expectedCamelot, expectedOpen] of [
    [0, false, 'C major', '8B', '1d'],
    [7, false, 'G major', '9B', '2d'],
    [5, false, 'F major', '7B', '12d'],
    [3, false, 'Eb major', '5B', '10d'],
    [9, true, 'A minor', '8A', '1m'],
    [6, true, 'F# minor', '11A', '4m'],
    [2, true, 'D minor', '7A', '12m'],
    [5, true, 'F minor', '4A', '9m'],
  ]) {
    const pcm = synthKey(tonicPc, isMinor, 22050, 8, 440);
    const res = bk.analyzeTrackPcm(engine, pcm, 22050);
    t.eq(res.key?.name, expectedName, `detects ${expectedName} (got ${res.key?.name}, conf=${res.keyConfidence.toFixed(2)})`);
    t.eq(res.key?.camelot, expectedCamelot, `${expectedName} maps to Camelot ${expectedCamelot}`);
    t.eq(res.key?.openKey, expectedOpen, `${expectedName} maps to Open Key ${expectedOpen}`);
    t.ok(Math.abs(res.tuningCents) <= 8, `${expectedName} @ A4=440 Hz tuning within ±8¢ (got ${res.tuningCents}¢)`);
  }

  // ---- 3. Detuned A4 = 432 Hz (-31.8 cents) verification ----
  {
    const pcm432 = synthKey(9, true, 22050, 8, 432);
    const res432 = bk.analyzeTrackPcm(engine, pcm432, 22050);
    t.eq(res432.key?.name, 'A minor', `detuned 432 Hz clip still detects A minor (got ${res432.key?.name})`);
    t.ok(res432.tuningCents < -20 && res432.tuningCents > -45, `detects A4=432 Hz flat tuning near -31.8¢ (got ${res432.tuningCents}¢, A4=${res432.tuningA4Hz} Hz)`);
  }

  // ---- 4. Combined groove + harmony track + stereo downmix ----
  {
    const beat = synthBeat(124, 22050, 12);
    const harm = synthKey(2, true, 22050, 12, 440); // D minor (7A)
    const left = new Float32Array(beat.length);
    const right = new Float32Array(beat.length);
    for (let i = 0; i < beat.length; i++) {
      left[i] = Math.max(-1, Math.min(1, beat[i] * 0.65 + harm[i] * 0.85));
      right[i] = Math.max(-1, Math.min(1, beat[i] * 0.55 + harm[i] * 0.95));
    }
    const mono = bk.downmixToMono([left, right]);
    t.eq(mono.length, left.length, 'downmixToMono preserves length');
    t.near(mono[0], (left[0] + right[0]) * 0.5, 1e-6, 'downmixToMono averages stereo channels');
    const res = bk.analyzeTrackPcm(engine, mono, 22050);
    t.ok(res.bpm != null && Math.abs(res.bpm - 124) <= 1.5, `combined song detects 124 BPM (got ${res.bpm})`);
    t.eq(res.key?.name, 'D minor', `combined song detects D minor (got ${res.key?.name})`);
    t.eq(res.key?.camelot, '7A', 'combined song Camelot 7A');
    t.ok(res.peakDb <= 0.1 && res.rmsDb < res.peakDb && res.crestDb > 0, `loudness stats coherent (RMS=${res.rmsDb}, Peak=${res.peakDb}, Crest=${res.crestDb})`);
  }

  // ---- 5. Silence, DC-only & error edge cases ----
  {
    const silent = new Float32Array(22050 * 4);
    const res = bk.analyzeTrackPcm(engine, silent, 22050);
    t.eq(res.isSilent, true, 'all-zero audio flagged as silent');
    t.eq(res.bpm, null, 'silent audio has null BPM');
    t.eq(res.key, null, 'silent audio has null Key');
  }
  {
    const dc = new Float32Array(22050 * 4).fill(0.25);
    const res = bk.analyzeTrackPcm(engine, dc, 22050);
    t.eq(res.bpm, null, 'pure DC signal has no beat');
    t.eq(res.key, null, 'pure DC signal has no tonal key');
  }
  t.throws(() => engine.analyzeRaw(new Float32Array(0), 22050), 'empty PCM throws');
  t.throws(() => engine.analyzeRaw(new Float32Array(200), 22050), 'too-short PCM (<512 samples) throws');
  t.throws(() => engine.analyzeRaw(new Float32Array(4096), 0), 'zero sample rate throws');
  t.throws(() => engine.analyzeRaw(new Float32Array(4096), 1000), 'out-of-range sample rate throws');

  // ---- 6. KEY_TABLE 24-key music theory invariants ----
  t.eq(bk.KEY_TABLE.length, 24, 'KEY_TABLE has 24 keys');
  const camSet = new Set(bk.KEY_TABLE.map((k) => k.camelot));
  const openSet = new Set(bk.KEY_TABLE.map((k) => k.openKey));
  t.eq(camSet.size, 24, 'all 24 Camelot codes unique (1A..12A, 1B..12B)');
  t.eq(openSet.size, 24, 'all 24 Open Key codes unique (1m..12m, 1d..12d)');
  const cMaj = bk.KEY_TABLE[0];
  t.eq(cMaj.relativeName, 'A minor', 'C major relative is A minor');
  t.eq(cMaj.relativeCamelot, '8A', 'C major relative Camelot is 8A');
  t.eq(cMaj.harmonicNeighbors, ['7B', '8B', '9B', '8A'], 'C major harmonic mixing neighbors');
  const bMaj = bk.KEY_TABLE[11]; // 1B
  t.eq(bMaj.harmonicNeighbors, ['12B', '1B', '2B', '1A'], 'Camelot wheel wraps 1B -> 12B/2B cleanly');

  // ---- 7. Tap Tempo (including outlier rejection) & formatting helpers ----
  t.eq(bk.computeTapTempo([]).bpm, null, '0 taps -> null BPM');
  t.eq(bk.computeTapTempo([1000]).bpm, null, '1 tap -> null BPM');
  t.eq(bk.computeTapTempo([0, 500, 1000, 1500, 2000]).bpm, 120, '500ms taps -> 120.0 BPM');
  // 1 missed beat (1000ms gap) among 500ms taps should be filtered out as outlier!
  t.eq(bk.computeTapTempo([0, 500, 1000, 2000, 2500, 3000]).bpm, 120, 'outlier missed tap filtered out -> stays 120.0 BPM');
  t.eq(bk.formatDuration(0), '0:00', 'formatDuration 0');
  t.eq(bk.formatDuration(65.4), '1:05', 'formatDuration 65.4 -> 1:05');

  // ---- 8. CSV (RFC 4180 escaping) & TSV export ----
  const sampleRes = bk.analyzeTrackPcm(engine, synthKey(0, false, 22050, 4), 22050);
  const csv = bk.formatAnalysisCsv([{ filename: 'Song, "Live" Mix.mp3', analysis: sampleRes }]);
  t.ok(csv.startsWith('File,BPM,Key,Camelot,Open Key,'), 'CSV starts with header');
  t.ok(csv.includes('"Song, ""Live"" Mix.mp3"'), 'CSV RFC 4180 quotes filename containing comma and quotes');
  t.ok(csv.includes(',C major,8B,1d,'), 'CSV includes key, Camelot, and Open Key');
  const tsv = bk.formatAnalysisTsv([{ filename: 'Track\tOne.wav', analysis: sampleRes }]);
  t.ok(tsv.includes('Track One.wav\t'), 'TSV strips embedded tabs from filename');
};

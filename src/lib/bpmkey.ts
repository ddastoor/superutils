// BPM & Key Detector core (potentials #11 — Media, PC + mobile).
// Music-theory lookup tables (24 Major/Minor keys, Camelot Wheel, Open Key, harmonic mixing neighbors),
// PCM downmix helper, structured WASM result parser, outlier-filtered Tap Tempo calculator, and CSV/TSV export.
import type { BpmKeyEngine } from '../wasm/bpmkey';

export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export interface KeyDescriptor {
  index: number;     // 0..11 Major, 12..23 Minor
  tonic: number;     // 0..11 (C..B)
  mode: 'major' | 'minor';
  name: string;      // e.g. "A minor"
  short: string;     // e.g. "Am"
  camelot: string;   // e.g. "8A"
  openKey: string;   // e.g. "1m"
  relativeName: string;
  relativeCamelot: string;
  parallelName: string;
  harmonicNeighbors: string[]; // Camelot codes compatible for DJ mixing
  scaleNotes: number[];        // Pitch classes 0..11 belonging to this key's diatonic scale
}

const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const MAJOR_CAMELOT_NUM = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
const MINOR_CAMELOT_NUM = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];
const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10];

function wrap12(n: number): number {
  return ((n - 1 + 12) % 12) + 1;
}

export const KEY_TABLE: KeyDescriptor[] = Array.from({ length: 24 }, (_, idx) => {
  const isMinor = idx >= 12;
  const tonic = idx % 12;
  const mode: 'major' | 'minor' = isMinor ? 'minor' : 'major';
  const rootName = isMinor ? MINOR_NAMES[tonic] : MAJOR_NAMES[tonic];
  const camNum = isMinor ? MINOR_CAMELOT_NUM[tonic] : MAJOR_CAMELOT_NUM[tonic];
  const camLetter = isMinor ? 'A' : 'B';
  const otherLetter = isMinor ? 'B' : 'A';
  const openNum = wrap12(camNum - 7);
  const openLetter = isMinor ? 'm' : 'd';

  const relTonic = isMinor ? (tonic + 3) % 12 : (tonic + 9) % 12;
  const relName = isMinor ? `${MAJOR_NAMES[relTonic]} major` : `${MINOR_NAMES[relTonic]} minor`;
  const parName = isMinor ? `${MAJOR_NAMES[tonic]} major` : `${MINOR_NAMES[tonic]} minor`;
  const intervals = isMinor ? MINOR_INTERVALS : MAJOR_INTERVALS;

  return {
    index: idx,
    tonic,
    mode,
    name: `${rootName} ${mode}`,
    short: isMinor ? `${rootName}m` : rootName,
    camelot: `${camNum}${camLetter}`,
    openKey: `${openNum}${openLetter}`,
    relativeName: relName,
    relativeCamelot: `${camNum}${otherLetter}`,
    parallelName: parName,
    harmonicNeighbors: [
      `${wrap12(camNum - 1)}${camLetter}`,
      `${camNum}${camLetter}`,
      `${wrap12(camNum + 1)}${camLetter}`,
      `${camNum}${otherLetter}`,
    ],
    scaleNotes: intervals.map((d) => (tonic + d) % 12),
  };
});

export interface BpmCandidate {
  bpm: number;
  relativeScore: number; // 0..1
}

export interface KeyCandidate {
  key: KeyDescriptor;
  correlation: number;   // -1..1
}

export interface TrackAnalysis {
  durationSec: number;
  sampleRate: number;
  isSilent: boolean;
  bpm: number | null;
  bpmRounded: number | null;
  bpmConfidence: number; // 0..1
  halfTimeBpm: number | null;
  doubleTimeBpm: number | null;
  bpmAlts: BpmCandidate[];
  key: KeyDescriptor | null;
  keyConfidence: number; // 0..1
  keyAlts: KeyCandidate[];
  tuningCents: number;
  tuningA4Hz: number;
  rmsDb: number;
  peakDb: number;
  crestDb: number;
  chroma: number[];      // length 12, peak-normalized 0..1
  energy: number[];      // length 64, peak-normalized 0..1
}

export const AUDIO_ACCEPT = '.mp3,.wav,.flac,.m4a,.m4b,.ogg,.oga,.opus,.aac,.webm,.mp4,audio/*';

/** Downmix planar channels to mono Float32Array. */
export function downmixToMono(channels: Float32Array[]): Float32Array {
  if (!channels.length) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const n = channels[0].length;
  const out = new Float32Array(n);
  const inv = 1 / channels.length;
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    for (let i = 0; i < n; i++) out[i] += ch[i] * inv;
  }
  return out;
}

/** Run bpmkey.wasm on mono Float32 PCM and parse structured tempo, key, tuning, loudness & chromagram results. */
export function analyzeTrackPcm(engine: BpmKeyEngine, mono: Float32Array, sampleRate: number): TrackAnalysis {
  const raw = engine.analyzeRaw(mono, sampleRate);
  const durationSec = mono.length / sampleRate;
  const rmsDb = raw[13];
  const peakDb = raw[14];
  const crestDb = raw[15];
  const isSilent = rmsDb <= -95;

  const bpmRaw = raw[0];
  const bpm = bpmRaw >= 40 && bpmRaw <= 260 ? Math.round(bpmRaw * 10) / 10 : null;
  const bpmAlts: BpmCandidate[] = [];
  if (raw[2] >= 40 && raw[2] <= 260) bpmAlts.push({ bpm: Math.round(raw[2] * 10) / 10, relativeScore: Math.max(0, Math.min(1, raw[3])) });
  if (raw[4] >= 40 && raw[4] <= 260) bpmAlts.push({ bpm: Math.round(raw[4] * 10) / 10, relativeScore: Math.max(0, Math.min(1, raw[5])) });

  const keyIdx = Math.round(raw[6]);
  const key = keyIdx >= 0 && keyIdx < 24 ? KEY_TABLE[keyIdx] : null;
  const keyAlts: KeyCandidate[] = [];
  const k1 = Math.round(raw[8]);
  const k2 = Math.round(raw[10]);
  if (k1 >= 0 && k1 < 24) keyAlts.push({ key: KEY_TABLE[k1], correlation: raw[9] });
  if (k2 >= 0 && k2 < 24) keyAlts.push({ key: KEY_TABLE[k2], correlation: raw[11] });

  const tuningCents = Math.round(raw[12] * 10) / 10;
  const tuningA4Hz = Math.round(440 * Math.pow(2, tuningCents / 1200) * 10) / 10;

  return {
    durationSec,
    sampleRate,
    isSilent,
    bpm,
    bpmRounded: bpm != null ? Math.round(bpm) : null,
    bpmConfidence: bpm != null ? Math.max(0, Math.min(1, raw[1])) : 0,
    halfTimeBpm: bpm != null ? Math.round((bpm / 2) * 10) / 10 : null,
    doubleTimeBpm: bpm != null ? Math.round((bpm * 2) * 10) / 10 : null,
    bpmAlts,
    key,
    keyConfidence: key != null ? Math.max(0, Math.min(1, raw[7])) : 0,
    keyAlts,
    tuningCents,
    tuningA4Hz,
    rmsDb: Math.round(rmsDb * 10) / 10,
    peakDb: Math.round(peakDb * 10) / 10,
    crestDb: Math.round(crestDb * 10) / 10,
    chroma: Array.from(raw.subarray(16, 28)),
    energy: Array.from(raw.subarray(28, 92)),
  };
}

/** Rolling outlier-filtered Tap Tempo calculator from tap timestamps (ms). */
export function computeTapTempo(tapsMs: number[]): { bpm: number | null; count: number } {
  if (tapsMs.length < 2) return { bpm: null, count: tapsMs.length };
  const gaps: number[] = [];
  for (let i = 1; i < tapsMs.length; i++) {
    const dt = tapsMs[i] - tapsMs[i - 1];
    if (dt >= 180 && dt <= 2500) gaps.push(dt);
  }
  if (!gaps.length) return { bpm: null, count: tapsMs.length };
  const sorted = [...gaps].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  // Keep intervals within 35% of median so a missed beat doesn't drag the average down
  const clean = gaps.filter((g) => Math.abs(g - med) <= med * 0.35);
  const avg = (clean.length ? clean : gaps).reduce((s, x) => s + x, 0) / (clean.length || gaps.length);
  return { bpm: Math.round((60000 / avg) * 10) / 10, count: tapsMs.length };
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface ExportRow {
  filename: string;
  analysis: TrackAnalysis;
}

function csvCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function formatAnalysisCsv(rows: ExportRow[]): string {
  const head = ['File', 'BPM', 'Key', 'Camelot', 'Open Key', 'BPM Confidence %', 'Key Confidence %', 'Duration', 'RMS (dBFS)', 'Tuning (A4 Hz)'];
  const lines = [head.join(',')];
  for (const r of rows) {
    const a = r.analysis;
    lines.push([
      r.filename,
      a.bpm != null ? a.bpm.toFixed(1) : '',
      a.key?.name || '',
      a.key?.camelot || '',
      a.key?.openKey || '',
      String(Math.round(a.bpmConfidence * 100)),
      String(Math.round(a.keyConfidence * 100)),
      formatDuration(a.durationSec),
      a.rmsDb.toFixed(1),
      a.tuningA4Hz.toFixed(1),
    ].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function formatAnalysisTsv(rows: ExportRow[]): string {
  const head = ['File', 'BPM', 'Key', 'Camelot', 'Duration'];
  const lines = [head.join('\t')];
  for (const r of rows) {
    const a = r.analysis;
    lines.push([
      r.filename.replace(/[\t\r\n]/g, ' '),
      a.bpm != null ? a.bpm.toFixed(1) : '—',
      a.key?.name || '—',
      a.key?.camelot || '—',
      formatDuration(a.durationSec),
    ].join('\t'));
  }
  return lines.join('\n');
}

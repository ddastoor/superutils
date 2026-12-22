// BPM & Key Detector (potentials #11 — Media, PC + mobile).
// Detects song tempo (BPM), musical key & mode, Camelot Wheel / Open Key harmonic mixing codes,
// tuning deviation (A4 Hz), loudness/dynamics, and 12-note Chromagram locally via `bpmkey.wasm` (27 KB).
// Includes batch multi-song analysis with CSV/TSV export, click-track verification, and an interactive Tap Tempo pad.
import type { BpmKeyEngine } from '../wasm/bpmkey';
import {
  h, card, stack, grid2, note, button, filePicker, progress, downloadBlob, copy, toast, errMsg,
  type Mount,
} from '../ui';
import {
  AUDIO_ACCEPT, NOTE_NAMES, downmixToMono, analyzeTrackPcm, computeTapTempo,
  formatDuration, formatAnalysisCsv, formatAnalysisTsv,
  type TrackAnalysis,
} from '../lib/bpmkey';
import './bpmkey.css';

interface AnalyzedTrack {
  id: number;
  file: File;
  analysis: TrackAnalysis;
}

export const mount: Mount = (root) => {
  let enginePromise: Promise<BpmKeyEngine> | null = null;
  const loadEngine = () => (enginePromise ||= import('../wasm/bpmkey').then((m) => m.getBpmKey()));

  let nextId = 1;
  let tracks: AnalyzedTrack[] = [];
  let activeId: number | null = null;
  let audioUrl: string | null = null;

  // WebAudio metronome click-track verifier
  let metroTimer = 0;
  let metroCtx: AudioContext | null = null;
  let metroRunning = false;

  // Tap tempo state
  let tapTimes: number[] = [];

  const revokeAudioUrl = () => { if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; } };

  const stopMetronome = () => {
    if (metroTimer) { clearInterval(metroTimer); metroTimer = 0; }
    metroRunning = false;
    metroBtn.setLabel('Play click track');
    metroBtn.setAttribute('aria-pressed', 'false');
    if (metroCtx) { metroCtx.close().catch(() => {}); metroCtx = null; }
  };

  const playClick = (ctx: AudioContext, accent: boolean) => {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(accent ? 1200 : 880, now);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  };

  const prog = progress();
  const live = h('div', { class: 'bk-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  const picker = filePicker({
    accept: AUDIO_ACCEPT,
    multiple: true,
    label: 'Choose songs or audio recordings',
    hint: 'MP3, WAV, FLAC, M4A, OGG, Opus, WebM — batch analyze locally in WebAssembly',
    onFiles: (files) => analyzeFiles(files),
  });

  // ---- Active Track Hero & Visualizations
  const bpmBigVal = h('div', { class: 'bk-hero-val' }, '—');
  const bpmSub = h('div', { class: 'bk-hero-sub muted small' });
  const keyBigVal = h('div', { class: 'bk-hero-val' }, '—');
  const keySub = h('div', { class: 'bk-hero-sub muted small' });
  const camelotRow = h('div', { class: 'bk-badges' });
  const techRow = h('div', { class: 'bk-badges' });
  const altBox = h('div', { class: 'bk-alts muted small' });
  const audioEl = h('audio', { class: 'bk-audio', controls: true, preload: 'metadata' }) as HTMLAudioElement;
  const activeNameEl = h('strong', { class: 'bk-active-name' });

  const metroBtn = button('Play click track', () => {
    if (metroRunning) { stopMetronome(); return; }
    const tr = activeTrack();
    if (!tr?.analysis.bpm) return;
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) { toast('Web Audio is unavailable in this browser', 'err'); return; }
    metroCtx = new Ctx();
    let beat = 0;
    const intervalMs = Math.round(60000 / tr.analysis.bpm);
    playClick(metroCtx, true);
    beat = 1;
    metroTimer = window.setInterval(() => {
      if (!metroCtx) return;
      playClick(metroCtx, beat % 4 === 0);
      beat++;
    }, intervalMs);
    metroRunning = true;
    metroBtn.setLabel('Stop click track');
    metroBtn.setAttribute('aria-pressed', 'true');
  }, { icon: 'Volume2', small: true });

  const copySummaryBtn = button('Copy BPM & Key', () => {
    const tr = activeTrack();
    if (!tr) return;
    const a = tr.analysis;
    const line = `${tr.file.name} — ${a.bpm != null ? `${a.bpm.toFixed(1)} BPM` : 'No beat'} · ${a.key ? `${a.key.name} (${a.key.camelot})` : 'No tonal key'}`;
    void copy(line);
  }, { icon: 'Copy', small: true });

  const chromaEl = h('div', { class: 'bk-chroma', role: 'img', 'aria-label': '12-note pitch class energy chart' });
  const envEl = h('div', { class: 'bk-energy', role: 'img', 'aria-label': 'Track loudness envelope' });
  const silentNotice = h('div');

  const detailCard = card('Analysis Result', stack(
    h('div', { class: 'bk-head-row' }, activeNameEl, h('div', { class: 'bk-head-actions' }, metroBtn, copySummaryBtn)),
    silentNotice,
    grid2(
      h('div', { class: 'bk-hero-box' }, h('div', { class: 'bk-hero-lbl muted small' }, 'Tempo (BPM)'), bpmBigVal, bpmSub),
      h('div', { class: 'bk-hero-box' }, h('div', { class: 'bk-hero-lbl muted small' }, 'Musical Key'), keyBigVal, keySub),
    ),
    camelotRow,
    techRow,
    altBox,
    audioEl,
    h('div', { class: 'bk-viz-label muted small' }, 'Pitch Class Profile (Chromagram — highlighted bars are in the detected scale)'),
    chromaEl,
    h('div', { class: 'bk-viz-label muted small' }, 'Energy Envelope'),
    envEl,
  ));
  detailCard.hidden = true;

  // ---- Batch Table
  const exportCsvBtn = button('Export CSV', () => {
    if (!tracks.length) return;
    const csv = formatAnalysisCsv(tracks.map((t) => ({ filename: t.file.name, analysis: t.analysis })));
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'bpm-key-analysis.csv');
    toast('Exported bpm-key-analysis.csv', 'ok');
  }, { variant: 'primary', icon: 'Download', small: true });

  const copyTsvBtn = button('Copy table', () => {
    if (!tracks.length) return;
    void copy(formatAnalysisTsv(tracks.map((t) => ({ filename: t.file.name, analysis: t.analysis }))));
  }, { icon: 'Copy', small: true });

  const clearBtn = button('Clear all', () => {
    stopMetronome();
    tracks = [];
    activeId = null;
    revokeAudioUrl();
    audioEl.removeAttribute('src');
    audioEl.load();
    renderAll();
    announce('Cleared all tracks.');
  }, { variant: 'ghost', icon: 'Trash2', small: true });

  const tableBody = h('tbody');
  const tableWrap = h('div', { class: 'scroll-x bk-table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Analyzed tracks table' },
    h('table', { class: 'tbl' },
      h('thead', null, h('tr', null,
        h('th', null, 'Track'),
        h('th', { class: 'num' }, 'BPM'),
        h('th', null, 'Key'),
        h('th', null, 'Camelot'),
        h('th', { class: 'num' }, 'Length'),
      )),
      tableBody,
    ),
  );
  const batchCard = card('Analyzed Tracks', stack(
    h('div', { class: 'bk-batch-actions' }, exportCsvBtn, copyTsvBtn, clearBtn),
    tableWrap,
  ));
  batchCard.hidden = true;

  // ---- Interactive Tap Tempo Pad (works immediately with zero audio upload)
  const tapReadout = h('div', { class: 'bk-tap-val' }, 'Tap to measure');
  const tapMeta = h('div', { class: 'muted small' }, 'Tap along to any song in the room (resets after 3 s pause).');
  const tapBtn = button('Tap beat', () => {
    const now = performance.now();
    if (tapTimes.length && now - tapTimes[tapTimes.length - 1] > 3000) tapTimes = [];
    tapTimes.push(now);
    if (tapTimes.length > 16) tapTimes = tapTimes.slice(-16);
    const res = computeTapTempo(tapTimes);
    if (res.bpm != null) {
      tapReadout.textContent = `${res.bpm.toFixed(1)} BPM`;
      tapMeta.textContent = `${res.count} taps · ½× ${(res.bpm / 2).toFixed(1)} · 2× ${(res.bpm * 2).toFixed(1)}`;
    } else {
      tapReadout.textContent = 'Keep tapping…';
      tapMeta.textContent = '1 tap recorded';
    }
  }, { variant: 'primary', icon: 'Activity' });
  const tapResetBtn = button('Reset', () => {
    tapTimes = [];
    tapReadout.textContent = 'Tap to measure';
    tapMeta.textContent = 'Tap along to any song in the room (resets after 3 s pause).';
  }, { variant: 'ghost', small: true });

  const tapCard = card('Tap Tempo', h('div', { class: 'bk-tap-row' },
    h('div', { class: 'bk-tap-info' }, tapReadout, tapMeta),
    h('div', { class: 'bk-tap-btns' }, tapBtn, tapResetBtn),
  ));

  function activeTrack(): AnalyzedTrack | null {
    return tracks.find((t) => t.id === activeId) ?? null;
  }

  function renderActive() {
    const tr = activeTrack();
    stopMetronome();
    revokeAudioUrl();
    if (!tr) {
      detailCard.hidden = true;
      return;
    }
    detailCard.hidden = false;
    const a = tr.analysis;
    activeNameEl.textContent = tr.file.name;

    silentNotice.replaceChildren();
    if (a.isSilent) {
      silentNotice.append(note('This recording appears to be silent (RMS below −95 dBFS), so no tempo or key could be detected.', 'warn'));
    }

    bpmBigVal.textContent = a.bpm != null ? `${a.bpm.toFixed(1)} BPM` : 'No steady beat';
    bpmSub.textContent = a.bpm != null
      ? `Confidence ${Math.round(a.bpmConfidence * 100)}% · ½× ${a.halfTimeBpm} · 2× ${a.doubleTimeBpm}`
      : 'Rhythm too sparse or short for tempo lock';
    metroBtn.disabled = a.bpm == null;

    keyBigVal.textContent = a.key ? a.key.name : 'Unpitched';
    keySub.textContent = a.key
      ? `Confidence ${Math.round(a.keyConfidence * 100)}% · Relative: ${a.key.relativeName}`
      : 'No clear tonal center detected';

    const camBadges: HTMLElement[] = [];
    if (a.key) {
      camBadges.push(h('span', { class: 'bk-badge bk-badge-accent' }, `Camelot ${a.key.camelot}`));
      camBadges.push(h('span', { class: 'bk-badge' }, `Open Key ${a.key.openKey}`));
      camBadges.push(h('span', { class: 'bk-badge' }, `Harmonic mix: ${a.key.harmonicNeighbors.join(' · ')}`));
      camBadges.push(h('span', { class: 'bk-badge' }, `Parallel: ${a.key.parallelName}`));
    }
    camelotRow.replaceChildren(...camBadges);

    const tuneSign = a.tuningCents > 0 ? '+' : '';
    techRow.replaceChildren(
      h('span', { class: 'bk-badge' }, `Duration ${formatDuration(a.durationSec)}`),
      h('span', { class: 'bk-badge' }, `A4 ≈ ${a.tuningA4Hz.toFixed(1)} Hz (${tuneSign}${a.tuningCents.toFixed(0)}¢)`),
      h('span', { class: 'bk-badge' }, `RMS ${a.rmsDb.toFixed(1)} dBFS`),
      h('span', { class: 'bk-badge' }, `Peak ${a.peakDb.toFixed(1)} dBFS`),
      h('span', { class: 'bk-badge' }, `Dynamics ${a.crestDb.toFixed(1)} dB`),
    );

    const altParts: string[] = [];
    if (a.bpmAlts.length) altParts.push(`Other tempo candidates: ${a.bpmAlts.map((x) => `${x.bpm} BPM`).join(', ')}`);
    if (a.keyAlts.length) altParts.push(`Other key candidates: ${a.keyAlts.map((x) => `${x.key.name} (${x.key.camelot})`).join(', ')}`);
    altBox.textContent = altParts.join(' · ');

    audioUrl = URL.createObjectURL(tr.file);
    audioEl.src = audioUrl;

    const scaleSet = new Set(a.key?.scaleNotes ?? []);
    const tonic = a.key?.tonic ?? -1;
    chromaEl.replaceChildren(...NOTE_NAMES.map((name, i) => {
      const pct = Math.max(4, Math.round((a.chroma[i] || 0) * 100));
      const cls = i === tonic ? 'is-tonic' : scaleSet.has(i) ? 'is-scale' : '';
      return h('div', { class: 'bk-chroma-col', title: `${name}: ${Math.round((a.chroma[i] || 0) * 100)}%` },
        h('div', { class: 'bk-chroma-track' }, h('div', { class: ['bk-chroma-bar', cls], style: { height: `${pct}%` } })),
        h('span', { class: ['bk-chroma-lbl', i === tonic && 'is-tonic-lbl'] }, name),
      );
    }));

    envEl.replaceChildren(...a.energy.map((v) =>
      h('div', { class: 'bk-energy-bar', style: { height: `${Math.max(4, Math.round(v * 100))}%` } }),
    ));
  }

  function renderTable() {
    batchCard.hidden = tracks.length === 0;
    tableBody.replaceChildren(...tracks.map((tr) => {
      const a = tr.analysis;
      const isSel = tr.id === activeId;
      return h('tr', { class: isSel ? 'bk-row-on' : '' },
        h('td', null, h('button', {
          type: 'button',
          class: 'bk-row-btn',
          'aria-pressed': String(isSel),
          onclick: () => { activeId = tr.id; renderActive(); renderTable(); },
        }, tr.file.name)),
        h('td', { class: 'num mono' }, a.bpm != null ? a.bpm.toFixed(1) : '—'),
        h('td', null, a.key ? a.key.name : '—'),
        h('td', { class: 'mono' }, a.key ? a.key.camelot : '—'),
        h('td', { class: 'num mono' }, formatDuration(a.durationSec)),
      );
    }));
  }

  function renderAll() {
    renderTable();
    renderActive();
  }

  async function analyzeFiles(files: File[]) {
    if (!files.length) return;
    announce(`Analyzing ${files.length} audio ${files.length === 1 ? 'file' : 'files'}…`);
    let engine: BpmKeyEngine;
    let decodeAudioFn: (d: ArrayBuffer | Blob, at?: number) => Promise<AudioBuffer>;
    let channelsOfFn: (b: AudioBuffer) => Float32Array[];
    try {
      const [eng, ac] = await Promise.all([loadEngine(), import('../lib/audio-client')]);
      engine = eng;
      decodeAudioFn = ac.decodeAudio;
      channelsOfFn = ac.channelsOf;
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(`Error loading audio engine: ${errMsg(e)}`);
      return;
    }

    let okCount = 0;
    const errs: string[] = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        prog.set(i / files.length, `Analyzing ${file.name} (${i + 1}/${files.length})…`);
        try {
          if (!file.size) throw new Error('File is empty (0 bytes).');
          const buf = await decodeAudioFn(file, 22050);
          const mono = downmixToMono(channelsOfFn(buf));
          const analysis = analyzeTrackPcm(engine, mono, buf.sampleRate);
          const item: AnalyzedTrack = { id: nextId++, file, analysis };
          tracks.push(item);
          activeId = item.id;
          okCount++;
        } catch (e) {
          errs.push(`${file.name}: ${errMsg(e)}`);
        }
      }
    } finally {
      prog.done();
    }

    if (okCount > 0) {
      picker.classList.add('drop-compact');
      const strong = picker.querySelector('strong');
      if (strong) strong.textContent = 'Add more songs';
      renderAll();
      toast(`Analyzed ${okCount} ${okCount === 1 ? 'track' : 'tracks'}`, 'ok');
      announce(`Analyzed ${okCount} ${okCount === 1 ? 'track' : 'tracks'}.`);
    }
    if (errs.length) {
      toast(errs[0], 'err');
      if (okCount === 0) announce(errs[0]);
    }
  }

  root.replaceChildren(
    card(null, stack(picker, prog, live)),
    detailCard,
    batchCard,
    tapCard,
  );

  return () => {
    stopMetronome();
    revokeAudioUrl();
  };
};

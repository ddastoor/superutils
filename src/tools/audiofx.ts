// Audio Effects (potentials #42 — Media, PC + mobile).
// Studio audio effects chain in WebAssembly (audiofx.wasm, 35 KB): 5-band Equalizer, Bass Boost, High-Pass filter,
// Stereo Chorus, Damped Ping-Pong Echo, Freeverb Reverb, Stereo Width, Raised-Cosine Fades, Peak/RMS Normalization,
// and Soft-Knee Limiter — with instant A/B Original vs Processed listening and MP3 / WAV export via audio.wasm.
import type { AudioFxEngine } from '../wasm/audiofx';
import {
  h, card, stack, grid2, field, row, segmented, slider, select, toggle, button, filePicker,
  downloadBlob, toast, fmtTime, fmtBytes, errMsg,
  type Mount,
} from '../ui';
import {
  AUDIOFX_ACCEPT, AUDIOFX_PRESETS, DEFAULT_AUDIOFX, presetSettings, applyAudioFx, activeEffectsSummary, formatDb,
  type AudioFxSettings, type AudioFxResult, type NormalizeMode,
} from '../lib/audiofx';
import './audiofx.css';

type ExportFmt = 'mp3' | 'wav';

const stemOf = (name: string) => name.replace(/\.[^.]+$/, '') || 'audio';

export const mount: Mount = (root) => {
  let fxEnginePromise: Promise<AudioFxEngine> | null = null;
  const loadFx = () => (fxEnginePromise ||= import('../wasm/audiofx').then((m) => m.getAudioFx()));

  let cfg: AudioFxSettings = { ...DEFAULT_AUDIOFX };
  let srcFile: File | null = null;
  let srcChannels: Float32Array[] | null = null;
  let srcRate = 44100;
  let lastResult: AudioFxResult | null = null;
  let exportFmt: ExportFmt = 'mp3';
  let exportBitrate = 192;
  let abView: 'processed' | 'original' = 'processed';

  let origUrl: string | null = null;
  let procUrl: string | null = null;
  const revokeOrig = () => { if (origUrl) { URL.revokeObjectURL(origUrl); origUrl = null; } };
  const revokeProc = () => { if (procUrl) { URL.revokeObjectURL(procUrl); procUrl = null; } };

  const live = h('div', { class: 'afx-live', role: 'status', 'aria-live': 'polite' });
  const announce = (msg: string) => { live.textContent = msg; };

  const fileBadges = h('div', { class: 'afx-badges' });
  const picker = filePicker({
    accept: AUDIOFX_ACCEPT,
    label: 'Choose an audio file',
    hint: 'MP3, WAV, FLAC, M4A, OGG, Opus, WebM — processed locally in WebAssembly',
    onFiles: (files) => files[0] && loadFile(files[0]),
  });

  // ---- Sliders registry so clicking a preset syncs every control cleanly
  const syncFns: Array<() => void> = [];
  const makeSlider = (
    label: string,
    key: keyof AudioFxSettings,
    min: number,
    max: number,
    step: number,
    fmt: (v: number) => string,
  ) => {
    const sl = slider({
      label,
      min,
      max,
      step,
      value: cfg[key] as number,
      fmt,
      onInput: (v) => { (cfg as any)[key] = v; syncSummary(); },
    });
    syncFns.push(() => { sl.value = cfg[key] as number; });
    return sl;
  };

  // ---- 1. Studio Presets
  const presetBtns = AUDIOFX_PRESETS.map((pr) =>
    button(pr.name, () => {
      cfg = presetSettings(pr.id);
      syncAllControls();
      toast(`Preset: ${pr.name}`, 'ok');
      announce(`Applied preset ${pr.name}.`);
    }, { small: true, variant: 'ghost', title: pr.desc }),
  );
  const presetsCard = card('Quick Presets', h('div', { class: 'afx-presets' }, ...presetBtns));

  // ---- 2. Equalizer & Bass Boost
  const sBassBoost = makeSlider('Bass Boost (80 Hz)', 'bassBoostDb', 0, 12, 0.5, (v) => `+${v.toFixed(1)} dB`);
  const sHpf = makeSlider('Rumble Filter (HPF)', 'highpassHz', 0, 400, 5, (v) => (v < 20 ? 'Off' : `${Math.round(v)} Hz`));
  const sEqBass = makeSlider('Bass (100 Hz)', 'eqBassDb', -12, 12, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`);
  const sEqLowMid = makeSlider('Low-Mid (320 Hz)', 'eqLowMidDb', -12, 12, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`);
  const sEqMid = makeSlider('Mid (1 kHz)', 'eqMidDb', -12, 12, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`);
  const sEqHighMid = makeSlider('Presence (3.2 kHz)', 'eqHighMidDb', -12, 12, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`);
  const sEqTreble = makeSlider('Treble (8.5 kHz)', 'eqTrebleDb', -12, 12, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`);
  const eqCard = card('Equalizer & Bass Boost', stack(
    grid2(sBassBoost, sHpf),
    grid2(sEqBass, sEqLowMid),
    grid2(sEqMid, sEqHighMid),
    sEqTreble,
  ));

  // ---- 3. Reverb, Echo & Chorus
  const sRevMix = makeSlider('Reverb Mix', 'reverbMix', 0, 100, 1, (v) => `${Math.round(v)}%`);
  const sRevRoom = makeSlider('Room Size', 'reverbRoom', 10, 95, 1, (v) => `${Math.round(v)}%`);
  const sRevDamp = makeSlider('Reverb Damping', 'reverbDamp', 0, 90, 1, (v) => `${Math.round(v)}%`);
  const sEchoMix = makeSlider('Echo Mix', 'echoMix', 0, 100, 1, (v) => `${Math.round(v)}%`);
  const sEchoDelay = makeSlider('Echo Delay', 'echoDelayMs', 40, 1200, 10, (v) => `${Math.round(v)} ms`);
  const sEchoFb = makeSlider('Echo Feedback', 'echoFeedback', 0, 80, 1, (v) => `${Math.round(v)}%`);
  const tPingPong = toggle('Stereo ping-pong echo', cfg.echoPingPong, (v) => { cfg.echoPingPong = v; });
  syncFns.push(() => { tPingPong.checked = cfg.echoPingPong; });

  const sChMix = makeSlider('Chorus Mix', 'chorusMix', 0, 100, 1, (v) => `${Math.round(v)}%`);
  const sChRate = makeSlider('Chorus Rate', 'chorusRateHz', 0.2, 6, 0.1, (v) => `${v.toFixed(1)} Hz`);
  const sChDepth = makeSlider('Chorus Depth', 'chorusDepthMs', 0.5, 8, 0.1, (v) => `${v.toFixed(1)} ms`);
  const sWidth = makeSlider('Stereo Width', 'stereoWidth', 0, 200, 5, (v) => (v === 0 ? '0% (Mono)' : `${Math.round(v)}%`));
  const tKeepTail = toggle('Keep reverb / echo decay tail at end', cfg.keepTail, (v) => { cfg.keepTail = v; });
  syncFns.push(() => { tKeepTail.checked = cfg.keepTail; });

  const spaceCard = card('Reverb, Echo & Chorus', stack(
    grid2(sRevMix, sRevRoom),
    grid2(sRevDamp, sWidth),
    grid2(sEchoMix, sEchoDelay),
    grid2(sEchoFb, sChMix),
    grid2(sChRate, sChDepth),
    row(tPingPong, tKeepTail),
  ));

  // ---- 4. Fades, Gain & Normalization
  const sFadeIn = makeSlider('Fade In', 'fadeInSec', 0, 10, 0.1, (v) => (v === 0 ? 'Off' : `${v.toFixed(1)} s`));
  const sFadeOut = makeSlider('Fade Out', 'fadeOutSec', 0, 10, 0.1, (v) => (v === 0 ? 'Off' : `${v.toFixed(1)} s`));
  const sGain = makeSlider('Output Gain', 'gainDb', -18, 18, 0.5, (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`);
  const normSeg = segmented<NormalizeMode>(
    [['off', 'Off'], ['peak', 'Peak (−1 dBFS)'], ['rms', 'Loudness (RMS)']],
    cfg.normalize,
    (v) => {
      cfg.normalize = v;
      if (v === 'peak' && cfg.normalizeTargetDb < -6) cfg.normalizeTargetDb = -1;
      if (v === 'rms' && cfg.normalizeTargetDb > -6) cfg.normalizeTargetDb = -14;
      sNormTarget.value = cfg.normalizeTargetDb;
      normTargetWrap.hidden = v === 'off';
      syncSummary();
    },
  );
  syncFns.push(() => { normSeg.value = cfg.normalize; normTargetWrap.hidden = cfg.normalize === 'off'; });
  const sNormTarget = makeSlider('Normalize Target', 'normalizeTargetDb', -24, -0.5, 0.5, (v) => `${v.toFixed(1)} dBFS`);
  const normTargetWrap = h('div', null, sNormTarget);
  normTargetWrap.hidden = true;
  const tLimiter = toggle('Soft-knee safety limiter (prevents clipping)', cfg.limiter, (v) => { cfg.limiter = v; syncSummary(); });
  syncFns.push(() => { tLimiter.checked = cfg.limiter; });

  const activeSummaryEl = h('div', { class: 'afx-badges' });
  const applyBtn = button('Apply effects', () => void runApply(), { variant: 'primary', icon: 'Wand2' });
  applyBtn.disabled = true;
  const resetBtn = button('Reset all', () => {
    cfg = { ...DEFAULT_AUDIOFX };
    syncAllControls();
    announce('Reset all audio effects to flat.');
  }, { variant: 'ghost', icon: 'RotateCcw' });

  const dynCard = card('Fades, Loudness & Apply', stack(
    grid2(sFadeIn, sFadeOut),
    sGain,
    field('Normalize', normSeg),
    normTargetWrap,
    tLimiter,
    activeSummaryEl,
    row(applyBtn, resetBtn),
  ));

  // ---- 5. Result & A/B Compare Card
  const metricsRow = h('div', { class: 'afx-badges' });
  const waveBeforeEl = h('div', { class: 'afx-wave', role: 'img', 'aria-label': 'Original waveform envelope' });
  const waveAfterEl = h('div', { class: 'afx-wave afx-wave-after', role: 'img', 'aria-label': 'Processed waveform envelope' });
  const audioEl = h('audio', { class: 'afx-audio', controls: true }) as HTMLAudioElement;
  const abSeg = segmented<'processed' | 'original'>(
    [['processed', 'Listen: Processed'], ['original', 'Listen: Original']],
    'processed',
    (v) => {
      abView = v;
      syncAbPlayer();
    },
  );
  const fmtSeg = segmented<ExportFmt>([['mp3', 'MP3'], ['wav', 'WAV (16-bit)']], 'mp3', (v) => {
    exportFmt = v;
    brField.hidden = v === 'wav';
  });
  const brSel = select<string>(
    [['128', '128 kbps'], ['192', '192 kbps'], ['320', '320 kbps']],
    '192',
    (v) => { exportBitrate = +v; },
    'MP3 bitrate',
  );
  const brField = field('MP3 bitrate', brSel);
  const saveBtn = button('Download processed audio', () => void runExport(), { variant: 'primary', icon: 'Download' });

  const resultCard = card('Result & A/B Compare', stack(
    metricsRow,
    h('div', { class: 'afx-waves' },
      h('div', { class: 'afx-wave-box' }, h('div', { class: 'muted small' }, 'Before'), waveBeforeEl),
      h('div', { class: 'afx-wave-box' }, h('div', { class: 'muted small' }, 'After'), waveAfterEl),
    ),
    abSeg,
    audioEl,
    grid2(field('Export format', fmtSeg), brField),
    row(saveBtn),
  ));
  resultCard.hidden = true;

  const controlsSection = stack(presetsCard, eqCard, spaceCard, dynCard);
  controlsSection.hidden = true;

  function syncSummary() {
    const items = activeEffectsSummary(cfg);
    activeSummaryEl.replaceChildren(
      ...(items.length
        ? items.map((x) => h('span', { class: 'afx-badge' }, x))
        : [h('span', { class: 'muted small' }, 'All effects bypassed (flat passthrough).')]),
    );
  }

  function syncAllControls() {
    for (const fn of syncFns) fn();
    syncSummary();
  }

  function syncAbPlayer() {
    const targetUrl = abView === 'processed' ? procUrl : origUrl;
    if (!targetUrl) return;
    const t = audioEl.currentTime;
    const wasPlaying = !audioEl.paused;
    audioEl.src = targetUrl;
    audioEl.currentTime = Math.min(t, lastResult?.durationSec || t);
    if (wasPlaying) void audioEl.play().catch(() => {});
  }

  function paintWave(el: HTMLElement, peaks: number[]) {
    el.replaceChildren(...peaks.map((v) =>
      h('div', { class: 'afx-wbar', style: { height: `${Math.max(5, Math.round(v * 100))}%` } }),
    ));
  }

  async function loadFile(file: File) {
    announce(`Decoding ${file.name}…`);
    try {
      if (!file.size) throw new Error('Audio file is empty (0 bytes).');
      const { decodeAudio, channelsOf } = await import('../lib/audio-client');
      const buf = await decodeAudio(file);
      const chs = channelsOf(buf);
      if (!chs.length || !chs[0].length) throw new Error('Audio file contains no samples.');
      srcFile = file;
      srcChannels = chs;
      srcRate = buf.sampleRate;
      lastResult = null;
      revokeOrig();
      revokeProc();
      origUrl = URL.createObjectURL(file);
      resultCard.hidden = true;
      controlsSection.hidden = false;
      applyBtn.disabled = false;
      picker.classList.add('drop-compact');
      const strong = picker.querySelector('strong');
      if (strong) strong.textContent = 'Choose another audio file';

      fileBadges.replaceChildren(
        h('span', { class: 'afx-badge' }, file.name),
        h('span', { class: 'afx-badge' }, `${fmtTime(buf.duration)} · ${buf.sampleRate.toLocaleString()} Hz · ${chs.length === 1 ? 'Mono' : `${chs.length} ch`}`),
        h('span', { class: 'afx-badge' }, fmtBytes(file.size)),
      );
      toast(`Loaded ${file.name}`, 'ok');
      announce(`Loaded ${file.name} (${fmtTime(buf.duration)}). Choose a preset or tweak controls, then click Apply effects.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    }
  }

  async function runApply() {
    if (!srcChannels || !srcFile) return;
    applyBtn.disabled = true;
    announce('Applying audio effects in WebAssembly…');
    try {
      const [fx, ac] = await Promise.all([loadFx(), import('../lib/audio-client')]);
      const t0 = performance.now();
      const res = applyAudioFx(fx, srcChannels, srcRate, cfg);
      const wavBytes = await ac.audio('wav', res.channels, res.sampleRate, 16, await ac.int16Asymmetric());
      const ms = Math.round(performance.now() - t0);

      revokeProc();
      procUrl = URL.createObjectURL(new Blob([wavBytes as BlobPart], { type: 'audio/wav' }));
      lastResult = res;
      abView = 'processed';
      abSeg.value = 'processed';
      audioEl.src = procUrl;

      const m = res.metrics;
      metricsRow.replaceChildren(
        h('span', { class: 'afx-badge afx-badge-ok' }, `Processed in ${ms} ms`),
        h('span', { class: 'afx-badge' }, `RMS ${formatDb(m.inRmsDb)} → ${formatDb(m.outRmsDb)}`),
        h('span', { class: 'afx-badge' }, `Peak ${formatDb(m.inPeakDb)} → ${formatDb(m.outPeakDb)}`),
        ...(m.limiterReductionDb > 0.1 ? [h('span', { class: 'afx-badge' }, `Limiter −${m.limiterReductionDb.toFixed(1)} dB`)] : []),
        h('span', { class: 'afx-badge' }, `Length ${fmtTime(res.durationSec)}`),
      );
      paintWave(waveBeforeEl, res.beforePeaks);
      paintWave(waveAfterEl, res.afterPeaks);
      resultCard.hidden = false;
      toast(`Effects applied in ${ms} ms`, 'ok');
      announce(`Effects applied. Output peak ${formatDb(m.outPeakDb)}.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    } finally {
      applyBtn.disabled = false;
    }
  }

  async function runExport() {
    if (!lastResult || !srcFile) return;
    saveBtn.disabled = true;
    announce(`Encoding ${exportFmt.toUpperCase()}…`);
    try {
      const ac = await import('../lib/audio-client');
      const bytes = exportFmt === 'wav'
        ? await ac.audio('wav', lastResult.channels, lastResult.sampleRate, 16, await ac.int16Asymmetric())
        : await ac.audio('mp3', lastResult.channels, lastResult.sampleRate, { rate: exportBitrate });
      const outName = `${stemOf(srcFile.name)}-fx.${exportFmt}`;
      const mime = exportFmt === 'wav' ? 'audio/wav' : 'audio/mpeg';
      downloadBlob(new Blob([bytes as BlobPart], { type: mime }), outName);
      toast(`Saved ${outName} (${fmtBytes(bytes.length)})`, 'ok');
      announce(`Saved ${outName}.`);
    } catch (e) {
      toast(errMsg(e), 'err');
      announce(errMsg(e));
    } finally {
      saveBtn.disabled = false;
    }
  }

  syncSummary();
  root.replaceChildren(
    card(null, stack(picker, fileBadges, live)),
    controlsSection,
    resultCard,
  );

  return () => {
    revokeOrig();
    revokeProc();
  };
};

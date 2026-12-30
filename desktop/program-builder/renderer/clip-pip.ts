// Independent Floating Bottom-Right Picture-in-Picture (PiP) Mini Clip Preview Player
// Used by ALL YouTube & Local Video Clip Lists to review a single clip OR preview an entire
// Clip List sequence (#1 -> #2 -> #3) at the EXACT clip length WITHOUT ever disturbing, seeking,
// or reloading the main big working player where the user is picking timestamps!
//
// Invariant: The pop-up preview player's timeline length ALWAYS equals the EXACT length of the clip
// (never the full 2-hour source YouTube video!). For YouTube clips whose exact times haven't been
// built on disk yet, `openClipPipNeedsBuildNotice` clearly tells the user to build first (with a
// 1-click Build Segment Now button) so preview playback is 100% honest, exact, and offline-ready.
import { formatClipClock } from '../../../src/lib/program';
import { el } from './app-ctx';

export interface PipClipEntry {
  clipIndex: number;
  label: string;
  /** 'local-video' plays HTML5 <video>; 'built-audio' plays exact built .mp3 with concert poster card. */
  sourceKind: 'local-video' | 'built-audio';
  /** Local media URL (`su-local://project/...`) for the built clip or local PC video. */
  localUrl: string;
  /** Start offset inside `localUrl` (0 for standalone built clip files; clip Start for local PC videos). */
  startSec: number;
  /** Explicit end offset inside `localUrl`, or null to play to end of `localUrl`. */
  endSec: number | null;
  /** Known duration in seconds (exact built file duration or full local file duration). */
  sourceDurationSec?: number | null;
  /** Optional original source range label shown in the subtitle (e.g. "4:12 → 34:29"). */
  sourceRangeLabel?: string;
  /** Optional thumbnail / poster image URL shown behind built audio clips. */
  posterUrl?: string;
}

export interface OpenClipPipOpts {
  title: string;
  entries: PipClipEntry[];
  startEntryIdx?: number;
  mode: 'single' | 'sequence';
  /** Called right before playing so the main player can gently pause its audio WITHOUT moving its playhead! */
  onWillPlay?: () => void;
  /** Optional callback to highlight the active row during review (null when closed). */
  onActiveClipChange?: (clipIndex: number | null) => void;
}

export interface ClipPipNeedsBuildItem {
  clipIndex: number;
  label?: string;
  rangeLabel: string;
  durationLabel?: string;
}

export interface OpenClipPipNeedsBuildOpts {
  segmentTitle: string;
  missingClips: ClipPipNeedsBuildItem[];
  onBuildNow: () => void;
  onClose?: () => void;
}

let activePipRoot: HTMLElement | null = null;
let activePipCleanup: (() => void) | null = null;
let activeOnClipChange: ((clipIndex: number | null) => void) | null = null;

export function isClipPipOpen(): boolean {
  return Boolean(activePipRoot && activePipRoot.isConnected);
}

export function closeClipPipPreview(): void {
  const cb = activeOnClipChange;
  activeOnClipChange = null;
  try { activePipCleanup?.(); } catch { /* ignore */ }
  activePipCleanup = null;
  activePipRoot?.remove();
  activePipRoot = null;
  cb?.(null);
}

/**
 * Opens a clear, friendly bottom-right notice when a user clicks Review on a YouTube clip
 * (or Clip List) whose current Start/End times haven't been built onto disk yet.
 * Never touches or disturbs the main embedded YouTube player!
 */
export function openClipPipNeedsBuildNotice(opts: OpenClipPipNeedsBuildOpts): void {
  closeClipPipPreview();
  const single = opts.missingClips.length === 1 ? opts.missingClips[0] : null;
  const heading = single
    ? `Build First to Preview — Clip #${single.clipIndex + 1}`
    : `Build First to Preview (${opts.missingClips.length} Clips)`;
  const durHint = single?.durationLabel ? ` (${single.durationLabel})` : '';
  const bodyCopy = single
    ? `Clip #${single.clipIndex + 1} (${single.rangeLabel}${single.durationLabel ? ` · ${single.durationLabel}` : ''}) hasn’t been built with these times yet. Please build this segment first so the preview player plays this exact clip at its true length${durHint}.`
    : `These clip times haven’t been built yet. Please build this segment first so the preview player plays each exact clip at its true length.`;

  const listEl = opts.missingClips.length > 1
    ? el('ul', { class: 'clip-pip-missing-list' },
        ...opts.missingClips.slice(0, 6).map((c) =>
          el('li', null, `Clip #${c.clipIndex + 1}${c.label ? ` (${c.label})` : ''}: ${c.rangeLabel}${c.durationLabel ? ` · ${c.durationLabel}` : ''}`),
        ),
        opts.missingClips.length > 6 && el('li', null, `…and ${opts.missingClips.length - 6} more clip(s)`),
      )
    : null;

  const closeAndNotify = () => {
    closeClipPipPreview();
    opts.onClose?.();
  };

  const card = el('aside', {
    id: 'pb-clip-pip',
    class: 'clip-pip-card',
    role: 'dialog',
    'aria-label': 'Build First to Preview Clip',
    'data-clip-pip': '1',
    'data-pip-mode': 'needs-build',
  },
    el('div', { class: 'clip-pip-head' },
      el('div', { class: 'col', style: 'gap:1px;min-width:0;flex:1' },
        el('strong', { class: 'clip-pip-title', 'data-pip-title': '1' }, heading),
        el('span', { class: 'clip-pip-sub', 'data-pip-sub': '1' }, opts.segmentTitle),
      ),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-pip-close': '1',
        'aria-label': 'Close preview notice',
        'data-tip': 'Close this notice (or press Escape) — your main player stays untouched.',
        onclick: closeAndNotify,
      }, '✕'),
    ),
    el('div', { class: 'clip-pip-needs-build', 'data-pip-needs-build-body': '1' },
      el('p', { style: 'margin:0;line-height:1.45' }, bodyCopy),
      listEl,
      el('div', { class: 'row', style: 'gap:8px;margin-top:4px;justify-content:flex-end' },
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-pip-close-btn': '1',
          'data-tip': 'Close this notice and keep adjusting clip times first.',
          onclick: closeAndNotify,
        }, 'Close'),
        el('button', {
          type: 'button',
          class: 'btn sm ok',
          'data-pip-build-now': '1',
          'data-tip': 'Build this segment now so you can immediately preview every clip at its exact built length!',
          onclick: () => {
            closeClipPipPreview();
            opts.onBuildNow();
          },
        }, 'Build Segment Now'),
      ),
    ),
  );

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && activePipRoot?.isConnected) {
      ev.preventDefault();
      ev.stopPropagation();
      closeAndNotify();
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  activePipRoot = card;
  activePipCleanup = () => {
    window.removeEventListener('keydown', onKeyDown, true);
  };
  document.body.append(card);
}

/**
 * Opens (or cleanly replaces) the single floating bottom-right PiP Mini Clip Preview Player.
 * Plays ONLY exact built clips (YouTube) or strictly window-scoped local video files so the
 * preview player's length ALWAYS equals the clip's exact duration!
 * Strictly read-only — never mutates any segment or project inputs and never invalidates Merkle DAG status!
 */
export function openClipPipPreview(opts: OpenClipPipOpts): void {
  closeClipPipPreview();
  if (!opts.entries.length) return;

  activeOnClipChange = opts.onActiveClipChange || null;
  let curEntryIdx = Math.max(0, Math.min(opts.entries.length - 1, opts.startEntryIdx ?? 0));
  let isPlaying = true;
  let isMuted = false;
  let relTimeSec = 0;
  let draggingSlider = false;
  let activeCleanupMedia: (() => void) | null = null;
  let mediaPlay: (() => void) | null = null;
  let mediaPause: (() => void) | null = null;
  let mediaSeekAbs: ((absSec: number, autoPlay: boolean) => void) | null = null;
  let mediaSetMuted: ((muted: boolean) => void) | null = null;

  const titleEl = el('strong', { class: 'clip-pip-title', 'data-pip-title': '1' });
  const subEl = el('span', { class: 'clip-pip-sub', 'data-pip-sub': '1' });
  const stageHost = el('div', { class: 'clip-pip-stage', 'data-pip-stage': '1' });
  const playPauseBtn = el('button', {
    type: 'button',
    class: 'btn sm primary',
    'data-pip-play-pause': '1',
    'data-tip': 'Play or pause this exact clip preview (your main big player stays parked right where you left it!).',
  }, '⏸ Pause') as HTMLButtonElement;
  const restartBtn = el('button', {
    type: 'button',
    class: 'btn sm',
    'data-pip-restart': '1',
    'data-tip': 'Jump straight back to 0:00 (the beginning of this clip).',
  }, '⏮ Start') as HTMLButtonElement;
  const muteBtn = el('button', {
    type: 'button',
    class: 'btn sm',
    'data-pip-mute': '1',
    'aria-label': 'Mute or unmute mini preview',
    'data-tip': 'Mute or unmute sound in this mini clip preview.',
  }, '🔊') as HTMLButtonElement;
  const slider = el('input', {
    type: 'range',
    min: '0',
    max: '60',
    step: '0.1',
    value: '0',
    class: 'clip-pip-slider',
    'data-pip-slider': '1',
    'aria-label': 'Review clip position',
    'data-tip': 'Drag to scrub anywhere strictly inside this clip’s exact length (0:00 to clip end).',
  }) as HTMLInputElement;
  const clockEl = el('span', { class: 'clip-pip-clock', 'data-pip-clock': '1' }, '0:00 / 0:00');
  const closeBtn = el('button', {
    type: 'button',
    class: 'btn sm',
    'data-pip-close': '1',
    'aria-label': 'Close mini clip preview',
    'data-tip': 'Close this mini preview player (or press Escape) — your main player is untouched.',
    onclick: () => closeClipPipPreview(),
  }, '✕');

  const getEntryDur = (e: PipClipEntry): number => {
    if (e.endSec !== null && e.endSec > e.startSec) return e.endSec - e.startSec;
    if (e.sourceDurationSec && e.sourceDurationSec > e.startSec) return e.sourceDurationSec - e.startSec;
    return 1;
  };

  const syncControlsUi = () => {
    const e = opts.entries[curEntryIdx];
    if (!e) return;
    const dur = Math.max(0.25, getEntryDur(e));
    const clamped = Math.max(0, Math.min(dur, relTimeSec));
    slider.max = String(Math.round(dur * 100) / 100);
    if (!draggingSlider) slider.value = String(clamped);
    const hasExactDur = (e.endSec !== null && e.endSec > e.startSec) || Boolean(e.sourceDurationSec && e.sourceDurationSec > e.startSec);
    clockEl.textContent = `${formatClipClock(clamped)} / ${hasExactDur ? formatClipClock(dur) : 'End'}`;
    playPauseBtn.textContent = isPlaying ? '⏸ Pause' : '▶ Play';
    muteBtn.textContent = isMuted ? '🔇' : '🔊';
    stageHost.classList.toggle('is-playing', isPlaying);
  };

  const handleClipReachedEnd = () => {
    if (opts.mode === 'sequence' && curEntryIdx + 1 < opts.entries.length) {
      mountEntry(curEntryIdx + 1, true);
      return;
    }
    isPlaying = false;
    mediaPause?.();
    const e = opts.entries[curEntryIdx];
    if (e) relTimeSec = getEntryDur(e);
    syncControlsUi();
  };

  const togglePlayPause = () => {
    if (isPlaying) mediaPause?.();
    else mediaPlay?.();
  };

  const mountEntry = (idx: number, autoPlay: boolean) => {
    try { activeCleanupMedia?.(); } catch { /* ignore */ }
    activeCleanupMedia = null;
    mediaPlay = null;
    mediaPause = null;
    mediaSeekAbs = null;
    mediaSetMuted = null;

    curEntryIdx = idx;
    const entry = opts.entries[idx];
    if (!entry) return;
    relTimeSec = 0;
    isPlaying = autoPlay;
    opts.onActiveClipChange?.(entry.clipIndex);

    const exactDur = getEntryDur(entry);
    const rangeTxt = entry.sourceRangeLabel
      ? `${entry.sourceRangeLabel} · Exact length ${formatClipClock(exactDur)}`
      : `${formatClipClock(entry.startSec)} → ${entry.endSec !== null ? formatClipClock(entry.endSec) : formatClipClock(exactDur)}`;
    titleEl.textContent = opts.mode === 'sequence'
      ? `Sequence · Clip #${entry.clipIndex + 1} of ${opts.entries.length}${entry.label ? ` — ${entry.label}` : ''}`
      : `Reviewing Clip #${entry.clipIndex + 1}${entry.label ? ` — ${entry.label}` : ''}`;
    subEl.textContent = `${opts.title} · ${rangeTxt}`;

    if (autoPlay) opts.onWillPlay?.();

    const isAudioOnly = entry.sourceKind === 'built-audio';
    const mediaEl = (isAudioOnly
      ? el('audio', {
          src: entry.localUrl,
          preload: 'auto',
          'data-pip-audio': '1',
        })
      : el('video', {
          src: entry.localUrl,
          preload: 'auto',
          playsinline: true,
          class: 'clip-pip-media',
          'data-pip-video': '1',
        })) as HTMLMediaElement;
    mediaEl.muted = isMuted;

    const onMeta = () => {
      if (Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
        entry.sourceDurationSec = mediaEl.duration;
        const dNow = getEntryDur(entry);
        const rTxt = entry.sourceRangeLabel
          ? `${entry.sourceRangeLabel} · Exact length ${formatClipClock(dNow)}`
          : `Exact length ${formatClipClock(dNow)}`;
        subEl.textContent = `${opts.title} · ${rTxt}`;
      }
      if (entry.startSec > 0) {
        try { mediaEl.currentTime = Math.max(0, entry.startSec); } catch { /* ignore */ }
      }
      relTimeSec = 0;
      syncControlsUi();
      if (autoPlay) void mediaEl.play().catch(() => { isPlaying = false; syncControlsUi(); });
    };
    const onTime = () => {
      const t = mediaEl.currentTime || 0;
      if (entry.startSec > 0 && t < entry.startSec - 0.25) {
        try { mediaEl.currentTime = entry.startSec; } catch { /* ignore */ }
        relTimeSec = 0;
        syncControlsUi();
        return;
      }
      if (entry.endSec !== null && t >= entry.endSec - 0.08) {
        handleClipReachedEnd();
        return;
      }
      relTimeSec = Math.max(0, t - entry.startSec);
      syncControlsUi();
    };
    const onPlay = () => { isPlaying = true; syncControlsUi(); };
    const onPause = () => { isPlaying = false; syncControlsUi(); };
    const onEnded = () => handleClipReachedEnd();

    mediaEl.addEventListener('loadedmetadata', onMeta);
    mediaEl.addEventListener('timeupdate', onTime);
    mediaEl.addEventListener('play', onPlay);
    mediaEl.addEventListener('pause', onPause);
    mediaEl.addEventListener('ended', onEnded);

    mediaPlay = () => {
      opts.onWillPlay?.();
      const dur = getEntryDur(entry);
      if (relTimeSec >= dur - 0.15) {
        try { mediaEl.currentTime = Math.max(0, entry.startSec); } catch { /* ignore */ }
        relTimeSec = 0;
      }
      void mediaEl.play().catch(() => { isPlaying = false; syncControlsUi(); });
    };
    mediaPause = () => mediaEl.pause();
    mediaSeekAbs = (absSec, playAfter) => {
      const minT = Math.max(0, entry.startSec);
      const maxT = entry.endSec !== null ? entry.endSec : (entry.sourceDurationSec || minT + 1);
      const clampedAbs = Math.max(minT, Math.min(maxT, absSec));
      try { mediaEl.currentTime = clampedAbs; } catch { /* ignore */ }
      relTimeSec = Math.max(0, clampedAbs - entry.startSec);
      syncControlsUi();
      if (playAfter) { opts.onWillPlay?.(); void mediaEl.play().catch(() => {}); }
    };
    mediaSetMuted = (m) => { mediaEl.muted = m; };
    activeCleanupMedia = () => {
      mediaEl.pause();
      mediaEl.removeAttribute('src');
      mediaEl.load();
    };

    if (isAudioOnly) {
      const audioCard = el('div', {
        class: 'clip-pip-audio-stage',
        style: entry.posterUrl ? `--pip-poster:url('${entry.posterUrl.replace(/'/g, '%27')}')` : '',
        onclick: togglePlayPause,
      },
        el('div', { class: 'clip-pip-audio-scrim' }),
        el('div', { class: 'clip-pip-audio-content' },
          el('span', { class: 'clip-pip-audio-pill' }, 'Built Audio Clip · Exact Length'),
          el('strong', { class: 'clip-pip-audio-name' }, entry.label || `Clip #${entry.clipIndex + 1}`),
          entry.sourceRangeLabel && el('span', { class: 'clip-pip-audio-range' }, `Cut from ${entry.sourceRangeLabel}`),
        ),
        mediaEl,
      );
      stageHost.replaceChildren(audioCard);
    } else {
      const clickShield = el('div', {
        class: 'clip-pip-click-shield',
        onclick: togglePlayPause,
      });
      stageHost.replaceChildren(mediaEl, clickShield);
    }

    syncControlsUi();
  };

  playPauseBtn.onclick = togglePlayPause;

  restartBtn.onclick = () => {
    const e = opts.entries[curEntryIdx];
    if (!e) return;
    if (opts.mode === 'sequence' && curEntryIdx !== 0) {
      mountEntry(0, true);
    } else {
      mediaSeekAbs?.(e.startSec, true);
    }
  };

  muteBtn.onclick = () => {
    isMuted = !isMuted;
    mediaSetMuted?.(isMuted);
    syncControlsUi();
  };

  slider.oninput = () => {
    draggingSlider = true;
    relTimeSec = Number(slider.value) || 0;
    syncControlsUi();
  };
  slider.onchange = () => {
    draggingSlider = false;
    const e = opts.entries[curEntryIdx];
    if (!e) return;
    const nextRel = Math.max(0, Math.min(getEntryDur(e), Number(slider.value) || 0));
    mediaSeekAbs?.(e.startSec + nextRel, isPlaying);
  };

  const card = el('aside', {
    id: 'pb-clip-pip',
    class: 'clip-pip-card',
    role: 'dialog',
    'aria-label': 'Mini Clip Preview Player',
    'data-clip-pip': '1',
    'data-pip-mode': opts.mode,
  },
    el('div', { class: 'clip-pip-head' },
      el('div', { class: 'col', style: 'gap:1px;min-width:0;flex:1' }, titleEl, subEl),
      closeBtn,
    ),
    stageHost,
    el('div', { class: 'clip-pip-controls' },
      playPauseBtn,
      restartBtn,
      muteBtn,
      slider,
      clockEl,
    ),
  );

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && activePipRoot?.isConnected) {
      ev.preventDefault();
      ev.stopPropagation();
      closeClipPipPreview();
    }
  };
  window.addEventListener('keydown', onKeyDown, true);

  activePipRoot = card;
  activePipCleanup = () => {
    window.removeEventListener('keydown', onKeyDown, true);
    try { activeCleanupMedia?.(); } catch { /* ignore */ }
    activeCleanupMedia = null;
  };
  document.body.append(card);
  mountEntry(curEntryIdx, true);
}

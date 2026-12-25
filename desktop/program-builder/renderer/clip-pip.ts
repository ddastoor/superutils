// Independent Floating Bottom-Right Picture-in-Picture (PiP) Mini Video Player
// Used by ALL YouTube & Local Video Clip Lists to review a single clip (Start -> End) OR
// preview an entire Clip List sequence (#1 -> #2 -> #3) WITHOUT ever disturbing, seeking, or
// reloading the main big working player where the user is picking timestamps!
import { formatClipClock } from '../../../src/lib/program';
import { el } from './app-ctx';

export interface PipClipEntry {
  clipIndex: number;
  label: string;
  sourceKind: 'youtube' | 'local-video';
  /** YouTube 11-char video ID (when sourceKind === 'youtube'). */
  videoId?: string;
  /** Optional direct playable stream URL fallback for YouTube. */
  directStreamUrl?: string;
  /** Local media URL (su-local://project/...) when sourceKind === 'local-video'. */
  localUrl?: string;
  startSec: number;
  /** Explicit end in seconds, or null if open-ended (to end of source). */
  endSec: number | null;
  /** Known full source duration in seconds (used for open-ended slider range). */
  sourceDurationSec?: number | null;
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
 * Opens (or cleanly replaces) the single floating bottom-right PiP Mini Video Preview Player.
 * Strictly read-only — never mutates any segment or project inputs and never invalidates Merkle DAG status!
 */
export function openClipPipPreview(opts: OpenClipPipOpts): void {
  closeClipPipPreview();
  if (!opts.entries.length) return;

  activeOnClipChange = opts.onActiveClipChange || null;
  let curEntryIdx = Math.max(0, Math.min(opts.entries.length - 1, opts.startEntryIdx ?? 0));
  let isPlaying = true;
  let relTimeSec = 0;
  let draggingSlider = false;
  let activeCleanupMedia: (() => void) | null = null;
  let mediaPlay: (() => void) | null = null;
  let mediaPause: (() => void) | null = null;
  let mediaSeekAbs: ((absSec: number, autoPlay: boolean) => void) | null = null;

  const titleEl = el('strong', { class: 'clip-pip-title', 'data-pip-title': '1' });
  const subEl = el('span', { class: 'clip-pip-sub', 'data-pip-sub': '1' });
  const stageHost = el('div', { class: 'clip-pip-stage', 'data-pip-stage': '1' });
  const playPauseBtn = el('button', {
    type: 'button',
    class: 'btn sm primary',
    'data-pip-play-pause': '1',
    'data-tip': 'Play or pause this mini clip preview (your main big player stays parked right where you left it!).',
  }, '⏸ Pause') as HTMLButtonElement;
  const restartBtn = el('button', {
    type: 'button',
    class: 'btn sm',
    'data-pip-restart': '1',
    'data-tip': 'Jump straight back to the beginning (Start) of this clip.',
  }, '⏮ Start') as HTMLButtonElement;
  const slider = el('input', {
    type: 'range',
    min: '0',
    max: '60',
    step: '0.25',
    value: '0',
    class: 'clip-pip-slider',
    'data-pip-slider': '1',
    'aria-label': 'Review clip position',
    'data-tip': 'Drag to scrub anywhere strictly inside this clip’s Start → End range.',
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
    return 60;
  };

  const syncControlsUi = () => {
    const e = opts.entries[curEntryIdx];
    if (!e) return;
    const dur = Math.max(0.5, getEntryDur(e));
    const clamped = Math.max(0, Math.min(dur, relTimeSec));
    slider.max = String(dur);
    if (!draggingSlider) slider.value = String(clamped);
    const hasExactDur = (e.endSec !== null && e.endSec > e.startSec) || Boolean(e.sourceDurationSec && e.sourceDurationSec > e.startSec);
    clockEl.textContent = `${formatClipClock(clamped)} / ${hasExactDur ? formatClipClock(dur) : 'End'}`;
    playPauseBtn.textContent = isPlaying ? '⏸ Pause' : '▶ Play';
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

  const mountEntry = (idx: number, autoPlay: boolean) => {
    try { activeCleanupMedia?.(); } catch { /* ignore */ }
    activeCleanupMedia = null;
    mediaPlay = null;
    mediaPause = null;
    mediaSeekAbs = null;

    curEntryIdx = idx;
    const entry = opts.entries[idx];
    if (!entry) return;
    relTimeSec = 0;
    isPlaying = autoPlay;
    opts.onActiveClipChange?.(entry.clipIndex);

    const rangeTxt = `${formatClipClock(entry.startSec)} → ${entry.endSec !== null ? formatClipClock(entry.endSec) : 'End'}`;
    titleEl.textContent = opts.mode === 'sequence'
      ? `Sequence · Clip #${entry.clipIndex + 1} of ${opts.entries.length}${entry.label ? ` — ${entry.label}` : ''}`
      : `Reviewing Clip #${entry.clipIndex + 1}${entry.label ? ` — ${entry.label}` : ''}`;
    subEl.textContent = `${opts.title} · ${rangeTxt}`;

    if (autoPlay) opts.onWillPlay?.();

    const useHtmlVideo = entry.sourceKind === 'local-video' || Boolean(entry.directStreamUrl);
    if (useHtmlVideo) {
      const srcUrl = entry.sourceKind === 'local-video' ? (entry.localUrl || '') : (entry.directStreamUrl || '');
      const v = el('video', {
        src: srcUrl,
        preload: 'auto',
        playsinline: true,
        class: 'clip-pip-media',
        'data-pip-video': '1',
      }) as HTMLVideoElement;

      const onMeta = () => {
        if (Number.isFinite(v.duration) && v.duration > 0) {
          entry.sourceDurationSec = v.duration;
        }
        try { v.currentTime = Math.max(0, entry.startSec); } catch { /* ignore */ }
        relTimeSec = 0;
        syncControlsUi();
        if (autoPlay) void v.play().catch(() => { isPlaying = false; syncControlsUi(); });
      };
      const onTime = () => {
        const t = v.currentTime || 0;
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

      v.addEventListener('loadedmetadata', onMeta);
      v.addEventListener('timeupdate', onTime);
      v.addEventListener('play', onPlay);
      v.addEventListener('pause', onPause);
      v.addEventListener('ended', onEnded);

      mediaPlay = () => {
        opts.onWillPlay?.();
        const dur = getEntryDur(entry);
        if (relTimeSec >= dur - 0.15) {
          try { v.currentTime = Math.max(0, entry.startSec); } catch { /* ignore */ }
          relTimeSec = 0;
        }
        void v.play().catch(() => {});
      };
      mediaPause = () => v.pause();
      mediaSeekAbs = (absSec, playAfter) => {
        try { v.currentTime = Math.max(0, absSec); } catch { /* ignore */ }
        relTimeSec = Math.max(0, absSec - entry.startSec);
        syncControlsUi();
        if (playAfter) { opts.onWillPlay?.(); void v.play().catch(() => {}); }
      };
      activeCleanupMedia = () => {
        v.pause();
        v.removeAttribute('src');
        v.load();
      };
      stageHost.replaceChildren(v);
      syncControlsUi();
      return;
    }

    // Separate YouTube Embedded IFrame strictly for this mini preview (never disturbs main iframe!)
    const vidId = entry.videoId || '';
    const startInt = Math.max(0, Math.floor(entry.startSec));
    const endParam = entry.endSec !== null && entry.endSec > startInt ? `&end=${Math.ceil(entry.endSec)}` : '';
    const autoParam = autoPlay ? '&autoplay=1' : '';
    const ifr = el('iframe', {
      class: 'clip-pip-media',
      'data-pip-yt-iframe': vidId,
      src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vidId)}?enablejsapi=1&rel=0&modestbranding=1&start=${startInt}${endParam}${autoParam}`,
      allow: 'autoplay; encrypted-media; picture-in-picture',
      referrerpolicy: 'strict-origin-when-cross-origin',
      allowfullscreen: true,
    }) as HTMLIFrameElement;

    const sendYt = (func: string, args: any[] = []) => {
      ifr.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
    };

    const onMsg = (ev: MessageEvent) => {
      if (!ifr.isConnected) { window.removeEventListener('message', onMsg); return; }
      if (ev.source !== ifr.contentWindow) return;
      if (typeof ev.data !== 'string' || (!ev.data.includes('currentTime') && !ev.data.includes('duration') && !ev.data.includes('playerState'))) return;
      try {
        const msg = JSON.parse(ev.data);
        const d = msg?.info?.duration;
        if (typeof d === 'number' && Number.isFinite(d) && d > 0 && !entry.sourceDurationSec) {
          entry.sourceDurationSec = d;
        }
        const t = msg?.info?.currentTime;
        if (typeof t === 'number' && Number.isFinite(t)) {
          if (entry.endSec !== null && t >= entry.endSec - 0.1) {
            handleClipReachedEnd();
            return;
          }
          relTimeSec = Math.max(0, t - entry.startSec);
          syncControlsUi();
        }
        const st = msg?.info?.playerState;
        if (st === 1) { isPlaying = true; syncControlsUi(); }
        else if (st === 2) { isPlaying = false; syncControlsUi(); }
        else if (st === 0) { handleClipReachedEnd(); }
      } catch { /* ignore */ }
    };
    window.addEventListener('message', onMsg);
    ifr.onload = () => {
      ifr.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: `pip_${vidId}_${idx}` }), '*');
      if (autoPlay) sendYt('playVideo');
    };

    mediaPlay = () => {
      opts.onWillPlay?.();
      const dur = getEntryDur(entry);
      if (relTimeSec >= dur - 0.2) {
        sendYt('seekTo', [entry.startSec, true]);
        relTimeSec = 0;
      }
      sendYt('playVideo');
      isPlaying = true;
      syncControlsUi();
    };
    mediaPause = () => {
      sendYt('pauseVideo');
      isPlaying = false;
      syncControlsUi();
    };
    mediaSeekAbs = (absSec, playAfter) => {
      sendYt('seekTo', [Math.max(0, absSec), true]);
      relTimeSec = Math.max(0, absSec - entry.startSec);
      if (playAfter) { opts.onWillPlay?.(); sendYt('playVideo'); isPlaying = true; }
      syncControlsUi();
    };
    activeCleanupMedia = () => {
      window.removeEventListener('message', onMsg);
      try { sendYt('pauseVideo'); } catch { /* ignore */ }
    };
    stageHost.replaceChildren(ifr);
    syncControlsUi();
  };

  playPauseBtn.onclick = () => {
    if (isPlaying) mediaPause?.();
    else mediaPlay?.();
  };

  restartBtn.onclick = () => {
    const e = opts.entries[curEntryIdx];
    if (!e) return;
    if (opts.mode === 'sequence' && curEntryIdx !== 0) {
      mountEntry(0, true);
    } else {
      mediaSeekAbs?.(e.startSec, true);
    }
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

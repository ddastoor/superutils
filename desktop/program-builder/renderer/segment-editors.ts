// Focused UI Editors, 4-Group Segment Picker Menus, and Bold INPUT -> OUTPUT Banners
// for all 27 independent single-clip Input -> Output segment types in Program Builder Desktop.
import {
  defaultCountdownConfig,
  defaultCurtainCard,
  defaultVisualEnhance,
  formatClipClock,
  getEffectiveLocalClips,
  getSingleLocalClip,
  isPlayableKind,
  makeLocalClipRow,
  swapClipEndpoints,
  syncLegacyLocalFieldsFromClips,
  unmarkClipEndpoint,
  validateYouTubeClip,
  type ClipMode,
  type ConcertVisualTheme,
  type CurtainAudioMode,
  type LocalClipRow,
  type ProgramItem,
  type SceneryPresetId,
  type VisualizerStyleId,
} from '../../../src/lib/program';
import {
  CONCERT_VISUAL_THEMES,
  getSegmentTypeMeta,
  SCENERY_PRESETS,
  SEGMENT_TYPE_CATALOG,
  VISUALIZER_STYLES,
  wouldCreateSegmentCycle,
  type SegmentBuildEval,
  type SegmentGroupId,
  type SegmentTypeId,
} from '../../../src/lib/program-desktop';
import { fmtMinSec } from '../../../src/lib/program-notes';
import { el, type AppCtx } from './app-ctx';
import { openClipPipPreview, type PipClipEntry } from './clip-pip';

// Cached file durations for instant single-clip preview windows (`${dir}::${file}` -> durationSec)
const localFileDurCache = new Map<string, number>();

/** Renders the clean, plain-English popover listing all dedicated segment types inside one of the 4 toolbar groups. */
export function renderSegmentGroupMenu(
  groupId: SegmentGroupId,
  onSelect: (typeId: SegmentTypeId) => void,
  extraAttrs: Record<string, string> = {},
): HTMLElement {
  const specs = SEGMENT_TYPE_CATALOG.filter((s) => s.group === groupId);
  const nodes: HTMLElement[] = [];
  let lastSub = '';

  for (const spec of specs) {
    if (spec.subGroup && spec.subGroup !== lastSub) {
      lastSub = spec.subGroup;
      nodes.push(el('div', { class: 'seg-menu-subhead' }, spec.subGroup));
    }
    nodes.push(
      el('button', {
        type: 'button',
        class: 'menu-item',
        role: 'menuitem',
        'data-add-seg-type': spec.id,
        'data-tip': `INPUT: ${spec.inputLabel} → OUTPUT: ${spec.outputLabel}. ${spec.description}`,
        onclick: () => onSelect(spec.id),
      },
        el('div', { class: 'row-between', style: 'width:100%;gap:8px' },
          el('strong', null, spec.name),
          el('span', { class: 'seg-menu-pill' }, spec.pill),
        ),
        el('span', null, spec.description),
      ),
    );
  }
  return el('div', { class: 'menu-pop seg-menu-pop', role: 'menu', ...extraAttrs }, ...nodes);
}

/**
 * Renders the prominent, unmistakable `INPUT: ... → OUTPUT: ...` 1-line title strip right at the top
 * of every opened segment card — strictly necessary & sufficient (NO type switchers or distractions!),
 * with the contextual `▶ Watch Guide` tutorial pill on the right!
 */
export function renderSegmentIoBanner(ctx: AppCtx, item: ProgramItem): HTMLElement {
  const spec = getSegmentTypeMeta(item);
  const guideBtn = el('button', {
    type: 'button',
    class: 'howto-link',
    'data-howto-lesson': spec.tutorialId,
    'data-tip': `Watch the short narrated video guide made specifically for "${spec.name}" (${spec.pill}).`,
    onclick: () => ctx.openQuickGuideModal(spec.tutorialId),
  }, '▶ Watch Guide');

  return el('div', { class: 'seg-io-banner', 'data-seg-io-banner': spec.id },
    el('div', { class: 'seg-io-flow' },
      el('span', { class: 'seg-io-tag' }, el('span', { class: 'lbl' }, 'INPUT'), spec.inputLabel),
      el('span', { class: 'seg-io-arrow', 'aria-hidden': 'true' }, '→'),
      el('span', { class: 'seg-io-tag' }, el('span', { class: 'lbl' }, 'OUTPUT'), spec.outputLabel),
    ),
    guideBtn,
  );
}

/**
 * Clean Single-Clip Local PC-File Workspace across all 7 Local PC Audio & Video Segment Types.
 * Strictly 1 Segment = 1 Clip (defaults immediately to Whole file; optional simple Start/End trim
 * + independent ▶ Review preview; ZERO clip lists, ZERO + Add Clip, ZERO Split Here, ZERO Undo!).
 * Every edit stays strictly wired into the Super Makefile DAG.
 */
export function renderLocalMediaClipWorkspace(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  mediaKind: 'audio' | 'video',
  opts: {
    outputFileLabel: string;
    onMutate: (reRender?: boolean) => void;
    onSyncDag: () => void;
  },
): HTMLElement {
  const getLiveItem = (): ProgramItem =>
    ctx.loaded?.project.items.find((x) => x.id === item.id) || item;

  const ensureSingleClip = (): LocalClipRow | null => {
    const live = getLiveItem();
    if (Array.isArray(live.localClips) && live.localClips.length >= 1 && live.localClips[0]?.file) {
      if (live.localClips.length > 1) live.localClips = [live.localClips[0]];
      return live.localClips[0];
    }
    const existing = getSingleLocalClip(live);
    if (existing) {
      live.localClips = [existing];
      syncLegacyLocalFieldsFromClips(live);
      return live.localClips[0];
    }
    const primary = (live.uploadedMediaFile || '').trim();
    if (!primary) return null;
    const fresh = makeLocalClipRow(`${live.id}_lc1`, { file: primary, mode: 'whole' });
    live.localClips = [fresh];
    syncLegacyLocalFieldsFromClips(live);
    return fresh;
  };

  const singleRow0 = ensureSingleClip();
  const isAudioPick = mediaKind === 'audio';
  const pickLabel = isAudioPick ? 'Audio' : 'Video';
  const uploadKindForSingle =
    item.kind === 'mp3' && item.mp3Source === 'video-extract'
      ? 'video-extract'
      : isAudioPick
        ? 'mp3'
        : 'mp4';

  const box = el('div', { class: 'col', 'data-local-clip-workspace': item.id, style: 'gap:10px' });

  // Joined standalone badge when this file came from joining segments via the Program Order rail
  if (item.joinedFromLabels && item.joinedFromLabels.length >= 2) {
    box.append(
      el('div', { class: 'whisper-banner', 'data-joined-from-banner': item.id, style: 'background:var(--ok-bg);border-color:var(--ok);color:var(--ink)' },
        `Joined standalone ${item.kind === 'mp4' ? 'MP4 video' : 'MP3 audio'} from: ${item.joinedFromLabels.join(' + ')}`,
      ),
    );
  }

  // Empty source state: single unmistakable file picker button when NO file is loaded yet
  if (!singleRow0) {
    box.append(
      el('div', { class: 'card col', style: 'padding:14px 16px;background:var(--surface-2);gap:10px' },
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn primary',
            'data-local-pick-initial': item.id,
            'data-tip': `Pick ${isAudioPick ? 'an MP3 / WAV / M4A audio' : 'an MP4 / MOV / MKV video'} file from your computer — uses the whole file automatically, or optionally mark one Start & End range.`,
            onclick: async () => {
              try {
                const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, uploadKindForSingle);
                if (res) {
                  ctx.loaded = res.state;
                  if (res.durationSec > 0) localFileDurCache.set(`${dir}::${res.copiedFile}`, res.durationSec);
                  ctx.toast(`Loaded "${res.copiedFile}" (Whole file ready to build)!`, 'ok');
                  ctx.render();
                }
              } catch (e: any) {
                ctx.toast(e?.message || `Could not load ${pickLabel.toLowerCase()} file.`, 'err');
              }
            },
          }, `Choose ${pickLabel} File from PC…`),
        ),
        el('p', { class: 'muted', style: 'margin:0;font-size:0.92em' },
          `Pick one ${pickLabel.toLowerCase()} file above — it defaults to Whole file ready to build immediately, or you can optionally mark one Start & End range right here.`,
        ),
      ),
    );
    return box;
  }

  const activeFile = singleRow0.file;
  let liveTimeSec = 0;

  const mediaUrlFor = (relFile: string) =>
    ctx.bridge.getProjectMediaUrl(dir, `_program_data/uploads/${relFile}`);

  const mediaEl = el(mediaKind === 'video' ? 'video' : 'audio', {
    src: mediaUrlFor(activeFile),
    controls: true,
    preload: 'metadata',
    'data-local-shared-player': item.id,
    style: mediaKind === 'video'
      ? 'width:100%;max-height:310px;border-radius:10px;background:#000'
      : 'width:100%',
  }) as HTMLMediaElement;

  const getKnownDur = (file: string): number | null => {
    const cached = localFileDurCache.get(`${dir}::${file}`);
    if (cached && Number.isFinite(cached) && cached > 0) return cached;
    if (file === activeFile && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
      localFileDurCache.set(`${dir}::${file}`, mediaEl.duration);
      return mediaEl.duration;
    }
    return null;
  };

  const getClipWindow = (row: LocalClipRow): { startSec: number; endSec: number | null; durSec: number } => {
    const chk = validateYouTubeClip(row);
    const known = getKnownDur(row.file);
    const startSec = row.mode === 'range' ? (chk.startSec ?? 0) : 0;
    const endSec = row.mode === 'range'
      ? chk.endSec
      : (row.mode === 'from-start' ? chk.endSec : known);
    const durSec = endSec !== null && endSec > startSec
      ? endSec - startSec
      : (known && known > startSec ? known - startSec : 60);
    return { startSec, endSec, durSec: Math.max(0.5, durSec) };
  };

  // ---- Independent Isolated Mini Audio Preview (for Local Audio single clip) ----
  const miniAudioEl = mediaKind === 'audio' ? new Audio() : null;
  if (miniAudioEl) miniAudioEl.preload = 'metadata';
  let miniPlaying = false;
  let miniFileLoaded = '';
  let miniRelSec = 0;
  let miniRefs: {
    wrap: HTMLElement;
    playBtn: HTMLButtonElement;
    slider: HTMLInputElement;
    clock: HTMLElement;
  } | null = null;

  const syncMiniAudioDom = () => {
    const row = ensureSingleClip();
    if (!miniRefs || !row) return;
    const win = getClipWindow(row);
    const rel = Math.max(0, Math.min(win.durSec, miniRelSec));
    miniRefs.slider.max = String(win.durSec);
    miniRefs.slider.value = String(rel);
    miniRefs.playBtn.textContent = miniPlaying ? '⏸' : '▶';
    miniRefs.wrap.classList.toggle('is-playing', miniPlaying);
    const hasKnown = win.endSec !== null || Boolean(getKnownDur(row.file));
    miniRefs.clock.textContent = `${formatClipClock(rel)} / ${hasKnown ? formatClipClock(win.durSec) : 'End'}`;
  };

  const pauseMiniAudio = () => {
    if (miniAudioEl) miniAudioEl.pause();
    miniPlaying = false;
    syncMiniAudioDom();
  };

  const startMiniReview = (restartFromZero = false) => {
    const row = ensureSingleClip();
    if (!row || !miniAudioEl) return;
    const chk = validateYouTubeClip(row);
    if (!chk.valid) {
      ctx.toast(
        chk.unmarked
          ? 'Mark a Start or End time above, or switch back to Whole file before previewing.'
          : `Fix your time range first: ${chk.error}`,
        'err',
      );
      return;
    }
    const win = getClipWindow(row);
    if (!restartFromZero && miniPlaying) {
      pauseMiniAudio();
      return;
    }
    let rel = restartFromZero ? 0 : miniRelSec;
    if (rel >= win.durSec - 0.15) rel = 0;
    miniRelSec = rel;
    mediaEl.pause();
    const absSeek = win.startSec + rel;
    if (miniFileLoaded !== row.file || !miniAudioEl.src) {
      miniFileLoaded = row.file;
      miniAudioEl.src = mediaUrlFor(row.file);
      miniAudioEl.load();
      miniAudioEl.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(miniAudioEl.duration) && miniAudioEl.duration > 0) {
          localFileDurCache.set(`${dir}::${row.file}`, miniAudioEl.duration);
        }
        try { miniAudioEl.currentTime = Math.max(0, absSeek); } catch { /* ignore */ }
        miniPlaying = true;
        void miniAudioEl.play().catch(() => { miniPlaying = false; syncMiniAudioDom(); });
        syncMiniAudioDom();
      }, { once: true });
      miniPlaying = true;
      syncMiniAudioDom();
    } else {
      try { miniAudioEl.currentTime = Math.max(0, absSeek); } catch { /* ignore */ }
      miniPlaying = true;
      void miniAudioEl.play().catch(() => { miniPlaying = false; syncMiniAudioDom(); });
      syncMiniAudioDom();
    }
  };

  if (miniAudioEl) {
    miniAudioEl.addEventListener('timeupdate', () => {
      if (!box.isConnected) { miniAudioEl.pause(); return; }
      const row = ensureSingleClip();
      if (!row) return;
      const win = getClipWindow(row);
      const t = miniAudioEl.currentTime || 0;
      if (win.endSec !== null && t >= win.endSec - 0.08) {
        miniRelSec = win.durSec;
        pauseMiniAudio();
        return;
      }
      miniRelSec = Math.max(0, t - win.startSec);
      syncMiniAudioDom();
    });
    miniAudioEl.addEventListener('ended', () => pauseMiniAudio());
    miniAudioEl.addEventListener('pause', () => { miniPlaying = false; syncMiniAudioDom(); });
    miniAudioEl.addEventListener('play', () => { miniPlaying = true; syncMiniAudioDom(); });
  }
  mediaEl.addEventListener('play', () => { if (miniPlaying) pauseMiniAudio(); });

  const openVideoReviewPip = () => {
    const row = ensureSingleClip();
    if (!row) return;
    const chk = validateYouTubeClip(row);
    if (!chk.valid) {
      ctx.toast(
        chk.unmarked
          ? 'Mark a Start or End time above, or switch to Whole file before previewing.'
          : `Fix your time range first: ${chk.error}`,
        'err',
      );
      return;
    }
    const win = getClipWindow(row);
    const entry: PipClipEntry = {
      clipIndex: 0,
      label: getLiveItem().title || row.file,
      sourceKind: 'local-video',
      localUrl: mediaUrlFor(row.file),
      startSec: win.startSec,
      endSec: win.endSec,
      sourceDurationSec: getKnownDur(row.file),
    };
    openClipPipPreview({
      title: getLiveItem().title || 'Video Clip',
      entries: [entry],
      startEntryIdx: 0,
      mode: 'single',
      onWillPlay: () => { mediaEl.pause(); },
    });
  };

  // ---- Dynamic Hosts (zero-reload DOM updates) ----
  const timeReadout = el('span', { class: 'badge ok', 'data-local-time-readout': '1' }, 'Current time: 0:00');
  const clipControlsHost = el('div');
  const invalidHost = el('div');

  const setStartBtn = el('button', {
    type: 'button',
    class: 'btn sm primary',
    'data-local-mark-start': '1',
    'data-tip': 'Mark the player’s current time as Start for this segment (click again at the same second to unmark Start).',
  }, 'Mark Start Here (0:00)') as HTMLButtonElement;

  const setEndBtn = el('button', {
    type: 'button',
    class: 'btn sm primary',
    'data-local-mark-end': '1',
    'data-tip': 'Mark the player’s current time as End for this segment (click again at the same second to unmark End).',
  }, 'Mark End Here (0:00)') as HTMLButtonElement;

  const updatePlayheadUi = () => {
    const lbl = formatClipClock(liveTimeSec);
    timeReadout.textContent = `Current time: ${lbl}`;
    const row = ensureSingleClip();
    const startMatchesNow = Boolean(row && row.mode === 'range' && (row.startText || '').trim() === lbl);
    const endMatchesNow = Boolean(row && row.mode === 'range' && (row.endText || '').trim() === lbl);
    setStartBtn.textContent = startMatchesNow ? `✓ Unmark Start (${lbl})` : `Mark Start Here (${lbl})`;
    setEndBtn.textContent = endMatchesNow ? `✓ Unmark End (${lbl})` : `Mark End Here (${lbl})`;
  };

  mediaEl.addEventListener('loadedmetadata', () => {
    if (activeFile && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
      localFileDurCache.set(`${dir}::${activeFile}`, mediaEl.duration);
      renderSingleClipBar();
      syncMiniAudioDom();
    }
  });
  mediaEl.addEventListener('timeupdate', () => {
    liveTimeSec = Math.max(0, mediaEl.currentTime || 0);
    updatePlayheadUi();
  });
  mediaEl.addEventListener('pause', () => {
    liveTimeSec = Math.max(0, mediaEl.currentTime || 0);
    updatePlayheadUi();
  });

  const seekBy = (delta: number) => {
    const dur = Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? mediaEl.duration : Infinity;
    const target = Math.max(0, Math.min(dur, (mediaEl.currentTime || liveTimeSec) + delta));
    try { mediaEl.currentTime = target; } catch { /* ignore */ }
    liveTimeSec = target;
    updatePlayheadUi();
  };

  const renderInvalidBanner = (row: LocalClipRow) => {
    const chk = validateYouTubeClip(row);
    if (chk.valid || chk.unmarked) {
      invalidHost.replaceChildren();
      return;
    }
    invalidHost.replaceChildren(
      el('div', { class: 'yt-picker-summary is-invalid', 'data-local-row-invalid': '0' },
        el('div', { class: 'row-between', style: 'gap:8px' },
          el('span', null, `⚠ ${chk.error}`),
          el('div', { class: 'row', style: 'gap:6px' },
            el('button', {
              type: 'button', class: 'btn sm', 'data-local-fix-clear-end': '1',
              'data-tip': 'Clear the earlier End time so you can keep playing forward and mark a later End.',
              onclick: () => {
                unmarkClipEndpoint(row, 'end');
                syncLegacyLocalFieldsFromClips(getLiveItem());
                refreshAllInPlace(true);
              },
            }, '✕ Clear End'),
            chk.canSwap && el('button', {
              type: 'button', class: 'btn sm primary', 'data-local-fix-swap': '1',
              'data-tip': `Swap Start & End cleanly to ${row.endText} → ${row.startText}.`,
              onclick: () => {
                swapClipEndpoints(row);
                syncLegacyLocalFieldsFromClips(getLiveItem());
                ctx.toast(`Swapped range to ${row.startText} → ${row.endText}!`, 'ok');
                refreshAllInPlace(true);
              },
            }, `⇄ Swap (${row.endText} → ${row.startText})`),
          ),
        ),
      ),
    );
  };

  const renderSingleClipBar = () => {
    const live = getLiveItem();
    const row = ensureSingleClip();
    if (!row) return;
    const chk = validateYouTubeClip(row);
    const knownDur = getKnownDur(row.file);
    const durBadgeEl = el('span', {
      class: chk.unmarked ? 'yt-clip-unmarked-pill' : 'badge ok',
      style: (chk.valid && (chk.durationSec !== null || (row.mode === 'whole' && knownDur))) || chk.unmarked ? '' : 'display:none',
      'data-local-single-dur': '1',
    }, chk.unmarked
      ? 'Not marked yet'
      : chk.durationSec !== null
        ? `Length: ${fmtMinSec(chk.durationSec)}`
        : (row.mode === 'whole' && knownDur ? `Length: ${fmtMinSec(knownDur)}` : ''));

    const syncValidityInPlace = () => {
      const c = validateYouTubeClip(row);
      if (c.unmarked) {
        durBadgeEl.className = 'yt-clip-unmarked-pill';
        durBadgeEl.textContent = 'Not marked yet';
        durBadgeEl.style.display = '';
      } else if (c.valid && c.durationSec !== null) {
        durBadgeEl.className = 'badge ok';
        durBadgeEl.textContent = `Length: ${fmtMinSec(c.durationSec)}`;
        durBadgeEl.style.display = '';
      } else {
        durBadgeEl.style.display = 'none';
      }
      renderInvalidBanner(row);
      updatePlayheadUi();
      syncMiniAudioDom();
      syncLegacyLocalFieldsFromClips(live);
      opts.onSyncDag();
    };

    const modeSel = el('select', {
      class: 'select',
      'data-local-clip-mode': '0',
      'data-tip': 'Use the whole file, the first N seconds, or a single Start → End range.',
      onchange: (e: Event) => {
        row.mode = (e.target as HTMLSelectElement).value as ClipMode;
        if (row.mode === 'whole') { row.startText = ''; row.endText = ''; }
        syncLegacyLocalFieldsFromClips(live);
        refreshAllInPlace(true);
      },
    },
      el('option', { value: 'whole', selected: row.mode === 'whole' }, 'Whole file'),
      el('option', { value: 'from-start', selected: row.mode === 'from-start' }, 'First N seconds'),
      el('option', { value: 'range', selected: row.mode === 'range' }, 'Start → End range'),
    );

    const startIn = el('input', {
      class: 'input',
      style: 'width:98px;padding:6px 9px',
      placeholder: '0:00',
      value: row.startText || '',
      'data-local-clip-start': '0',
      'data-tip': 'Optional Start timestamp (e.g. 0:15 or 1:10). Leave blank to start from 0:00.',
      oninput: (e: Event) => {
        row.startText = (e.target as HTMLInputElement).value;
        row.mode = 'range';
        syncValidityInPlace();
        opts.onMutate(false);
      },
    }) as HTMLInputElement;

    const endIn = el('input', {
      class: 'input',
      style: 'width:98px;padding:6px 9px',
      placeholder: 'End',
      value: row.endText || '',
      'data-local-clip-end': '0',
      'data-tip': 'Optional End timestamp (e.g. 2:45). Leave blank to play to the end of the file.',
      oninput: (e: Event) => {
        row.endText = (e.target as HTMLInputElement).value;
        row.mode = 'range';
        syncValidityInPlace();
        opts.onMutate(false);
      },
    }) as HTMLInputElement;

    const rangeControls = row.mode === 'range'
      ? el('div', { class: 'row', style: 'gap:6px' },
          el('label', { class: 'row', style: 'gap:5px' }, 'Start:', startIn),
          row.startText?.trim() && el('button', {
            type: 'button', class: 'yt-mark-chip-x', 'aria-label': 'Clear Start',
            'data-local-clear-start': '1',
            'data-tip': 'Clear Start timestamp (reverts to Whole file if End is also blank).',
            onclick: () => { unmarkClipEndpoint(row, 'start'); syncLegacyLocalFieldsFromClips(live); refreshAllInPlace(true); },
          }, '✕'),
          el('label', { class: 'row', style: 'gap:5px' }, 'End:', endIn),
          row.endText?.trim() && el('button', {
            type: 'button', class: 'yt-mark-chip-x', 'aria-label': 'Clear End',
            'data-local-clear-end': '1',
            'data-tip': 'Clear End timestamp (reverts to Whole file if Start is also blank).',
            onclick: () => { unmarkClipEndpoint(row, 'end'); syncLegacyLocalFieldsFromClips(live); refreshAllInPlace(true); },
          }, '✕'),
          durBadgeEl,
        )
      : row.mode === 'from-start'
        ? el('label', { class: 'row', style: 'gap:6px' },
            'Seconds:',
            el('input', {
              class: 'input', type: 'number', min: 1, max: 7200, style: 'width:98px;padding:6px 9px', value: row.firstSeconds,
              'data-tip': 'How many seconds from the beginning of this file to include.',
              oninput: (e: Event) => {
                row.firstSeconds = Math.max(1, Number((e.target as HTMLInputElement).value) || 60);
                syncValidityInPlace();
                opts.onMutate(false);
              },
            }),
          )
        : el('div', { class: 'row', style: 'gap:8px' },
            el('span', { class: 'muted', style: 'font-size:0.9em' }, 'Uses the entire file — click Build Segment above whenever ready.'),
            durBadgeEl,
          );

    // Single inline mini audio player (Audio) OR floating PiP Review button (Video)
    let reviewEl: HTMLElement;
    if (mediaKind === 'audio') {
      const win0 = getClipWindow(row);
      const rel0 = Math.max(0, Math.min(win0.durSec, miniRelSec));
      const mPlayBtn = el('button', {
        type: 'button',
        class: 'btn sm primary',
        'data-local-mini-play': '0',
        'data-tip': 'Play or pause ONLY your selected Start → End clip without moving the main player above.',
        onclick: () => startMiniReview(false),
      }, miniPlaying ? '⏸' : '▶') as HTMLButtonElement;
      const mRestartBtn = el('button', {
        type: 'button',
        class: 'btn sm',
        'data-local-mini-restart': '0',
        'data-tip': 'Jump back to this clip’s Start and play ONLY your selected clip.',
        onclick: () => startMiniReview(true),
      }, '⏮');
      const mSlider = el('input', {
        type: 'range',
        min: '0',
        max: String(win0.durSec),
        step: '0.25',
        value: String(rel0),
        class: 'clip-mini-slider',
        'data-local-mini-slider': '0',
        'aria-label': 'Clip preview position',
        'data-tip': 'Scrub strictly inside your selected Start → End clip.',
        oninput: (e: Event) => {
          miniRelSec = Number((e.target as HTMLInputElement).value) || 0;
          const curWin = getClipWindow(row);
          if (miniAudioEl && miniFileLoaded === row.file) {
            try { miniAudioEl.currentTime = curWin.startSec + miniRelSec; } catch { /* ignore */ }
          }
          syncMiniAudioDom();
        },
      }) as HTMLInputElement;
      const mClock = el('span', { class: 'clip-mini-clock', 'data-local-mini-clock': '0' },
        `${formatClipClock(rel0)} / ${formatClipClock(win0.durSec)}`,
      );
      const mWrap = el('div', {
        class: `clip-mini-audio${miniPlaying ? ' is-playing' : ''}`,
        'data-local-mini-player': '0',
      }, mPlayBtn, mRestartBtn, mSlider, mClock);
      miniRefs = { wrap: mWrap, playBtn: mPlayBtn, slider: mSlider, clock: mClock };
      reviewEl = mWrap;
    } else {
      miniRefs = null;
      reviewEl = el('button', {
        type: 'button',
        class: 'btn sm ok',
        'data-local-review-clip': '0',
        'data-tip': 'Preview ONLY your selected Start → End clip in a floating bottom-right mini video window without moving the main player.',
        onclick: () => openVideoReviewPip(),
      }, '▶ Review Clip');
    }

    clipControlsHost.replaceChildren(
      el('div', { class: 'single-clip-bar', 'data-local-single-clip': '1' },
        el('div', { class: 'row-between', style: 'gap:8px;flex-wrap:wrap' },
          el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, modeSel, rangeControls),
          reviewEl,
        ),
      ),
    );
    renderInvalidBanner(row);
    syncMiniAudioDom();
  };

  function refreshAllInPlace(shouldSave = true): void {
    updatePlayheadUi();
    renderSingleClipBar();
    opts.onSyncDag();
    if (shouldSave) opts.onMutate(false);
  }

  setStartBtn.onclick = () => {
    const live = getLiveItem();
    const row = ensureSingleClip();
    if (!row) return;
    const lbl = formatClipClock(liveTimeSec);
    if (row.mode === 'range' && (row.startText || '').trim() === lbl) {
      unmarkClipEndpoint(row, 'start');
      ctx.toast('Cleared Start time', 'info');
    } else {
      row.mode = 'range';
      row.startText = lbl;
      const chk = validateYouTubeClip(row);
      if (!chk.valid) ctx.toast(`${chk.error} — click Clear End or Swap!`, 'err');
      else ctx.toast(`Marked Start at ${lbl} — keep playing to pick End!`, 'ok');
    }
    syncLegacyLocalFieldsFromClips(live);
    refreshAllInPlace(true);
  };

  setEndBtn.onclick = () => {
    const live = getLiveItem();
    const row = ensureSingleClip();
    if (!row) return;
    const lbl = formatClipClock(liveTimeSec);
    if (row.mode === 'range' && (row.endText || '').trim() === lbl) {
      unmarkClipEndpoint(row, 'end');
      ctx.toast('Cleared End time', 'info');
    } else {
      row.mode = 'range';
      row.endText = lbl;
      const chk = validateYouTubeClip(row);
      if (!chk.valid) ctx.toast(`${chk.error} — click Clear End or Swap!`, 'err');
      else ctx.toast(`Marked End at ${lbl}!`, 'ok');
    }
    syncLegacyLocalFieldsFromClips(live);
    refreshAllInPlace(true);
  };

  const playerCard = el('div', { class: 'yt-picker-box', 'data-local-player-box': item.id },
    el('div', { class: 'row-between', style: 'gap:8px' },
      el('div', { class: 'row', style: 'gap:8px;min-width:0' },
        el('strong', { style: 'color:var(--accent);font-size:0.95em' }, activeFile),
        el('span', { class: 'muted', style: 'font-size:0.86em' }, `→ ${opts.outputFileLabel}`),
      ),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-local-replace-file': item.id,
        'data-tip': `Replace this ${pickLabel.toLowerCase()} file with a different file from your computer.`,
        onclick: async () => {
          const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, uploadKindForSingle);
          if (res) {
            ctx.loaded = res.state;
            if (res.durationSec > 0) localFileDurCache.set(`${dir}::${res.copiedFile}`, res.durationSec);
            ctx.toast(`Loaded "${res.copiedFile}"!`, 'ok');
            ctx.render();
          }
        },
      }, `Change ${pickLabel} File…`),
    ),
    mediaEl,
    el('div', { class: 'row', style: 'gap:6px' },
      timeReadout,
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Jump back 5 seconds in this file.', onclick: () => seekBy(-5) }, '−5s'),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Step back 1 second for fine timing.', onclick: () => seekBy(-1) }, '−1s'),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Step forward 1 second for fine timing.', onclick: () => seekBy(1) }, '+1s'),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Jump forward 5 seconds in this file.', onclick: () => seekBy(5) }, '+5s'),
      setStartBtn,
      setEndBtn,
    ),
    clipControlsHost,
    invalidHost,
  );

  updatePlayheadUi();
  renderSingleClipBar();
  box.append(playerCard);
  return box;
}

/** Background music bed selector for `Voice over Soft Music` & `My Voice over Soft Music`. */
export function renderBgMusicBedBox(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const curVol = item.bgMusicVolume ?? 0.16;
  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row-between' },
      el('strong', null, 'Soft Background Music Track (Fades Gently Under Voice)'),
      item.bgMusicFile && el('span', { class: 'badge ok' }, item.bgMusicFile),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn sm primary',
        'data-tip': 'Choose a gentle instrumental MP3 or WAV file from your computer to play softly beneath your voice (automatically fades in before speech and out after speech).',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'bg-music');
          if (res) {
            ctx.loaded = res.state;
            ctx.toast(`Loaded background music "${res.copiedFile}"!`, 'ok');
            ctx.render();
          }
        },
      }, item.bgMusicFile ? 'Change Background Music…' : 'Choose Background Music (.mp3 / .wav)…'),
      el('label', { class: 'row', 'data-tip': 'Choose how softly the background music plays underneath the voice.' },
        'Music loudness:',
        el('select', {
          class: 'select',
          'data-bg-music-vol': item.id,
          onchange: (e: Event) => {
            item.bgMusicVolume = Number((e.target as HTMLSelectElement).value);
            onMutate(false);
          },
        },
          el('option', { value: '0.07', selected: curVol < 0.11 }, 'Very Soft Whisper (7%)'),
          el('option', { value: '0.16', selected: curVol >= 0.11 && curVol < 0.23 }, 'Gentle Radio Bed (16% · Recommended)'),
          el('option', { value: '0.28', selected: curVol >= 0.23 }, 'Rich Background (28%)'),
        ),
      ),
      item.bgMusicFile && el('button', {
        type: 'button',
        class: 'btn sm danger',
        'data-tip': 'Remove the background music track from this segment.',
        onclick: () => {
          delete item.bgMusicFile;
          onMutate(true);
        },
      }, 'Remove Music'),
    ),
  );
}

/** Multi-file picker & reorderable queue for `Join Local Audio Files → MP3`, `Extract & Join PC Videos → MP3`, and `Join Local Video Files → MP4`. */
export function renderMultiLocalFilesEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  pickKind: 'audio' | 'video',
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const files = (item.uploadedMediaFiles ||= []);
  const box = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' });

  box.append(
    el('div', { class: 'row-between' },
      el('strong', null, `${pickKind === 'video' ? 'Local Video Files' : 'Local Audio Files'} to Join in Order (${files.length})`),
      el('button', {
        type: 'button',
        class: 'btn sm primary',
        'data-tip': `Pick one or more ${pickKind === 'video' ? 'MP4 / MOV / MKV video' : 'MP3 / WAV / M4A audio'} files from your computer to append to this join list.`,
        onclick: async () => {
          const res = await ctx.bridge.importMultipleMediaForItem(dir, item.id, pickKind);
          if (res) {
            ctx.loaded = res.state;
            ctx.toast(`Added ${res.copiedFiles.length} file${res.copiedFiles.length === 1 ? '' : 's'}!`, 'ok');
            ctx.render();
          }
        },
      }, `+ Add ${pickKind === 'video' ? 'Video' : 'Audio'} Files from PC…`),
    ),
  );

  if (files.length < 2) {
    box.append(el('p', { class: 'muted', style: 'margin:0' }, `Add at least 2 ${pickKind} files above, arrange their order, and click Build Segment at the top to stitch them cleanly into one numbered ${item.kind.toUpperCase()} file.`));
  }

  files.forEach((f, idx) => {
    box.append(
      el('div', { class: 'combine-src-row' },
        el('div', { class: 'row', style: 'min-width:0;flex:1' },
          el('span', { class: 'badge' }, String(idx + 1)),
          el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, f),
        ),
        el('div', { class: 'row', style: 'gap:4px' },
          el('button', {
            type: 'button', class: 'btn sm', disabled: idx === 0,
            'data-tip': 'Move this file earlier in the joined output.',
            onclick: () => { const [m] = files.splice(idx, 1); files.splice(idx - 1, 0, m); onMutate(true); },
          }, '↑'),
          el('button', {
            type: 'button', class: 'btn sm', disabled: idx === files.length - 1,
            'data-tip': 'Move this file later in the joined output.',
            onclick: () => { const [m] = files.splice(idx, 1); files.splice(idx + 1, 0, m); onMutate(true); },
          }, '↓'),
          el('button', {
            type: 'button', class: 'btn sm danger',
            'data-tip': 'Remove this file from the join list.',
            onclick: () => { files.splice(idx, 1); onMutate(true); },
          }, 'Remove'),
        ),
      ),
    );
  });

  if (item.kind === 'mp3') {
    box.append(renderAudioJoinSelect(item, onMutate));
  }
  return box;
}

/** Shared Audio Clip Join transition selector (Clean join / Smooth crossfade / Quiet gap). */
export function renderAudioJoinSelect(item: ProgramItem, onMutate: (reRender?: boolean) => void): HTMLElement {
  const cf = Number(item.audioPolish.crossfadeSeconds) || 0;
  const gp = Number(item.audioPolish.gapSeconds) || 0;
  const curVal = cf >= 1.5 ? 'cf2' : cf > 0 ? 'cf1' : gp >= 1.5 ? 'gap2' : gp > 0 ? 'gap1' : 'clean';
  return el('label', { class: 'row', 'data-tip': 'Choose how multiple audio clips or files transition into one another when stitched together.' },
    'Audio clip join:',
    el('select', {
      class: 'select',
      'data-audio-clip-join': item.id,
      onchange: (e: Event) => {
        const v = (e.target as HTMLSelectElement).value;
        item.audioPolish.crossfadeSeconds = v === 'cf2' ? 2 : v === 'cf1' ? 1 : 0;
        item.audioPolish.gapSeconds = v === 'gap2' ? 2 : v === 'gap1' ? 1 : 0;
        item.audioPolishEnabled = true;
        onMutate(false);
      },
    },
      el('option', { value: 'clean', selected: curVal === 'clean' }, 'Clean join (no gap)'),
      el('option', { value: 'cf1', selected: curVal === 'cf1' }, 'Smooth 1s crossfade'),
      el('option', { value: 'cf2', selected: curVal === 'cf2' }, 'Smooth 2s crossfade'),
      el('option', { value: 'gap1', selected: curVal === 'gap1' }, '1s quiet gap between clips'),
      el('option', { value: 'gap2', selected: curVal === 'gap2' }, '2s quiet gap between clips'),
    ),
  );
}

/** Editor for `Photo Tribute Video` (`mp4 · photos`). */
export function renderPhotoTributeEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const slides = (item.photoSlides ||= []);
  const ve = (item.visualEnhance ||= defaultVisualEnhance());
  const box = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:12px' });

  box.append(
    el('div', { class: 'row-between' },
      el('strong', null, `Photo Tribute Slides (${slides.length} photo${slides.length === 1 ? '' : 's'})`),
      el('div', { class: 'row' },
        el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-tip': 'Pick one or more photos from your computer to include in this crossfading 1080p tribute video.',
          onclick: async () => {
            const added = await ctx.bridge.pickAndStoreImages(dir, 'card_images');
            if (added.length) {
              for (const img of added) {
                slides.push({ id: `ps_${Date.now().toString(36)}_${slides.length}`, imageFile: img.relFile });
              }
              ctx.toast(`Added ${added.length} photo${added.length === 1 ? '' : 's'}!`, 'ok');
              onMutate(true);
            }
          },
        }, '+ Add Photos from PC…'),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-tip': 'Search Wikipedia & Wikimedia Commons for composer or musician portraits to add straight into this Photo Tribute.',
          onclick: () => {
            ctx.openWikiModal({
              bucket: 'card_images',
              onInsert: ({ title, relFile }) => {
                if (relFile) {
                  slides.push({ id: `ps_${Date.now().toString(36)}_${slides.length}`, imageFile: relFile, caption: title });
                  ctx.toast(`Added portrait "${title}"!`, 'ok');
                  onMutate(true);
                }
              },
            });
          },
        }, 'Wikipedia Portrait…'),
      ),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', 'data-tip': 'Choose the warm concert backdrop color behind your framed photos.' },
        'Frame theme:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { ve.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
        },
          ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: ve.theme === t.id }, t.name)),
        ),
      ),
      el('label', { class: 'row', 'data-tip': 'Choose whether photos space evenly across your background music or each show for a fixed number of seconds.' },
        'Timing:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { item.photoTimingMode = (e.target as HTMLSelectElement).value as 'fit-audio' | 'fixed'; onMutate(true); },
        },
          el('option', { value: 'fit-audio', selected: (item.photoTimingMode || 'fit-audio') === 'fit-audio' }, 'Fit photos evenly to audio length'),
          el('option', { value: 'fixed', selected: item.photoTimingMode === 'fixed' }, 'Fixed seconds per photo'),
        ),
      ),
      el('label', { class: 'row', 'data-tip': 'Default seconds each photo stays on screen (used when silent or in Fixed mode).' },
        'Sec / photo:',
        el('input', {
          class: 'input', type: 'number', min: 2, max: 60, style: 'width:76px',
          value: item.photoSlideDefaultSec || 5,
          oninput: (e: Event) => { item.photoSlideDefaultSec = Math.max(2, Math.min(60, Number((e.target as HTMLInputElement).value) || 5)); onMutate(false); },
        }),
      ),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Optionally add a background MP3/WAV music or voice track to play during this Photo Tribute video.',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'photo-audio');
          if (res) { ctx.loaded = res.state; ctx.toast(`Added background audio "${res.copiedFile}"!`, 'ok'); ctx.render(); }
        },
      }, item.photoAudioFile ? 'Change Background Audio…' : '+ Add Optional Background Music (.mp3 / .wav)…'),
      item.photoAudioFile && el('span', { class: 'badge ok' }, item.photoAudioFile),
      item.photoAudioFile && el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Remove the background audio track (creates a silent visual tribute).',
        onclick: () => { delete item.photoAudioFile; onMutate(true); },
      }, 'Remove Audio'),
    ),
  );

  if (slides.length) {
    const grid = el('div', { class: 'photo-slide-grid' });
    slides.forEach((sl, sIdx) => {
      const url = ctx.bridge.getProjectMediaUrl(dir, `_program_data/card_images/${sl.imageFile}`);
      grid.append(
        el('div', { class: 'photo-slide-tile' },
          el('img', { src: url, alt: sl.caption || `Photo ${sIdx + 1}` }),
          el('input', {
            class: 'input',
            placeholder: `Optional caption for photo ${sIdx + 1}`,
            'data-tip': 'Optional title shown below this photo in the tribute video.',
            value: sl.caption || '',
            oninput: (e: Event) => { sl.caption = (e.target as HTMLInputElement).value; onMutate(false); },
          }),
          el('div', { class: 'row-between' },
            el('div', { class: 'row', style: 'gap:4px' },
              el('button', {
                type: 'button', class: 'btn sm', disabled: sIdx === 0, 'data-tip': 'Move photo earlier.',
                onclick: () => { const [m] = slides.splice(sIdx, 1); slides.splice(sIdx - 1, 0, m); onMutate(true); },
              }, '←'),
              el('button', {
                type: 'button', class: 'btn sm', disabled: sIdx === slides.length - 1, 'data-tip': 'Move photo later.',
                onclick: () => { const [m] = slides.splice(sIdx, 1); slides.splice(sIdx + 1, 0, m); onMutate(true); },
              }, '→'),
            ),
            el('button', {
              type: 'button', class: 'btn sm danger', 'data-tip': 'Remove this photo from the Photo Tribute.',
              onclick: () => { slides.splice(sIdx, 1); onMutate(true); },
            }, 'Remove'),
          ),
        ),
      );
    });
    box.append(grid);
  } else {
    box.append(el('p', { class: 'muted', style: 'margin:0' }, 'Click "+ Add Photos from PC…" or "Wikipedia Portrait…" above to start your crossfading 1080p Photo Tribute video.'));
  }

  return box;
}

/** Editor for `Title / Curtain Card Video` (`mp4 · title-card`). */
export function renderTitleCurtainEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const cfg = (item.curtainCard ||= defaultCurtainCard(item.title, 'Welcome — Please relax and enjoy the music'));
  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row' },
      el('label', { class: 'col', style: 'flex:2;min-width:220px;gap:4px' },
        el('strong', null, 'Main Curtain Headline:'),
        el('input', {
          class: 'input',
          placeholder: 'e.g. Evening with Beethoven · Part Two · Thank You for Coming!',
          'data-curtain-headline': item.id,
          'data-tip': 'Large centered headline shown on the 1080p curtain video.',
          value: cfg.headline,
          oninput: (e: Event) => { cfg.headline = (e.target as HTMLInputElement).value; onMutate(false); },
        }),
      ),
      el('label', { class: 'col', style: 'flex:2;min-width:220px;gap:4px' },
        el('strong', null, 'Subtitle (Optional):'),
        el('input', {
          class: 'input',
          placeholder: 'e.g. Community Music Appreciation Evening',
          'data-tip': 'Calm supporting sentence displayed beneath the main headline.',
          value: cfg.subtitle,
          oninput: (e: Event) => { cfg.subtitle = (e.target as HTMLInputElement).value; onMutate(false); },
        }),
      ),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', 'data-tip': 'Choose the concert-hall visual palette for this curtain card.' },
        'Theme:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { cfg.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
        },
          ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: cfg.theme === t.id }, t.name)),
        ),
      ),
      el('label', { class: 'row', 'data-tip': 'How many seconds this curtain card stays on screen (between 2 and 30 seconds).' },
        'Duration:',
        el('input', {
          class: 'input', type: 'number', min: 2, max: 30, style: 'width:82px', value: cfg.durationSec,
          oninput: (e: Event) => { cfg.durationSec = Math.max(2, Math.min(30, Number((e.target as HTMLInputElement).value) || 7)); onMutate(false); },
        }),
        'sec',
      ),
      el('label', { class: 'row', 'data-tip': 'Choose a soft built-in concert chime, calm silence, or your own uploaded chime/music file.' },
        'Sound:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { cfg.audioMode = (e.target as HTMLSelectElement).value as CurtainAudioMode; onMutate(true); },
        },
          el('option', { value: 'chime', selected: cfg.audioMode === 'chime' }, 'Gentle Concert Chime (Built-in)'),
          el('option', { value: 'silence', selected: cfg.audioMode === 'silence' }, 'Calm Silence'),
          el('option', { value: 'upload', selected: cfg.audioMode === 'upload' }, 'Custom Chime / Audio File'),
        ),
      ),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button', class: 'btn sm',
        'data-tip': 'Optionally add a portrait or venue photo centered above the curtain headline.',
        onclick: async () => {
          const picked = await ctx.bridge.pickAndStoreImage(dir, 'card_images');
          if (picked) { cfg.imageFile = picked.relFile; onMutate(true); }
        },
      }, cfg.imageFile ? 'Change Curtain Photo…' : '+ Optional Photo…'),
      cfg.imageFile && el('span', { class: 'badge ok' }, cfg.imageFile),
      cfg.imageFile && el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Remove the photo from this curtain card.',
        onclick: () => { delete cfg.imageFile; onMutate(true); },
      }, 'Remove Photo'),
      cfg.audioMode === 'upload' && el('button', {
        type: 'button', class: 'btn sm primary',
        'data-tip': 'Choose a custom short audio or chime MP3/WAV file for this curtain video.',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'curtain-audio');
          if (res) { ctx.loaded = res.state; ctx.render(); }
        },
      }, cfg.audioFile ? `Chime: ${cfg.audioFile}` : 'Choose Chime Audio…'),
    ),
  );
}

/** Editor for `Intermission Countdown Video` (`mp4 · countdown`). */
export function renderCountdownEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const cfg = (item.countdownConfig ||= defaultCountdownConfig());
  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row' },
      el('label', { class: 'col', style: 'flex:2;min-width:220px;gap:4px' },
        el('strong', null, 'Countdown Screen Title:'),
        el('input', {
          class: 'input',
          placeholder: 'e.g. Tea & Conversation Intermission',
          'data-countdown-headline': item.id,
          'data-tip': 'Headline shown above the big warm-gold ticking countdown clock.',
          value: cfg.headline,
          oninput: (e: Event) => { cfg.headline = (e.target as HTMLInputElement).value; onMutate(false); },
        }),
      ),
      el('label', { class: 'col', style: 'flex:2;min-width:220px;gap:4px' },
        el('strong', null, 'Bottom Message:'),
        el('input', {
          class: 'input',
          placeholder: 'e.g. Part Two begins shortly — please take your seats',
          'data-tip': 'Calm note displayed beneath the ticking clock.',
          value: cfg.subtitle,
          oninput: (e: Event) => { cfg.subtitle = (e.target as HTMLInputElement).value; onMutate(false); },
        }),
      ),
    ),
    el('div', { class: 'row' },
      el('strong', null, 'Length:'),
      ...([60, 180, 300, 600, 900] as const).map((sec) =>
        el('button', {
          type: 'button',
          class: `btn sm ${cfg.durationSec === sec ? 'primary' : ''}`,
          'data-tip': `Set this countdown timer video to ${sec / 60} minute${sec === 60 ? '' : 's'}.`,
          onclick: () => { cfg.durationSec = sec; onMutate(true); },
        }, `${sec / 60} min`),
      ),
      el('label', { class: 'row', 'data-tip': 'Or enter any exact countdown duration in seconds (3–3600s).' },
        'Custom:',
        el('input', {
          class: 'input', type: 'number', min: 3, max: 3600, style: 'width:90px',
          'data-countdown-sec': item.id,
          value: cfg.durationSec,
          oninput: (e: Event) => { cfg.durationSec = Math.max(3, Math.min(3600, Number((e.target as HTMLInputElement).value) || 60)); onMutate(false); },
        }),
        'sec',
      ),
    ),
    el('div', { class: 'row' },
      el('label', { class: 'row', 'data-tip': 'Choose the backdrop theme for the countdown screen.' },
        'Theme:',
        el('select', {
          class: 'select',
          onchange: (e: Event) => { cfg.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
        },
          ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: cfg.theme === t.id }, t.name)),
        ),
      ),
      el('label', { class: 'row', 'data-tip': 'Sound a gentle warm concert chime right as the countdown reaches 00:00.' },
        el('input', {
          type: 'checkbox', checked: cfg.endChime !== false,
          onchange: (e: Event) => { cfg.endChime = (e.target as HTMLInputElement).checked; onMutate(false); },
        }),
        'Play gentle chime at end',
      ),
      el('button', {
        type: 'button', class: 'btn sm',
        'data-tip': 'Optionally loop a gentle instrumental audio file softly during the countdown.',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'countdown-music');
          if (res) { ctx.loaded = res.state; ctx.toast(`Added countdown music "${res.copiedFile}"!`, 'ok'); ctx.render(); }
        },
      }, cfg.musicFile ? 'Change Soft Music…' : '+ Optional Looping Music…'),
      cfg.musicFile && el('span', { class: 'badge ok' }, cfg.musicFile),
      cfg.musicFile && el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Remove looping music from this countdown.',
        onclick: () => { delete cfg.musicFile; onMutate(true); },
      }, 'Remove'),
    ),
  );
}

/** Focused editors for the Audio -> Visual enhancement controls (`audio-scenery`, `audio-visualizer`, `audio-lyrics`, `audio-portrait`, `tts-portrait`, `yt-visual`). */
export function renderVisualEnhanceControls(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const ve = (item.visualEnhance ||= defaultVisualEnhance());
  const src = item.mp4Source;
  const box = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' });

  const isYtVisual = src === 'yt-visual' || src === 'yt-visual-chapters';
  if (isYtVisual) {
    box.append(
      el('div', { class: 'row' },
        el('strong', null, 'Visual style behind YouTube audio:'),
        ...([
          ['scenery', 'Built-in Concert Scenery'],
          ['visualizer', 'Live Music Visualizer'],
          ['portrait', 'Composer Portrait / Photo'],
        ] as const).map(([vk, lbl]) =>
          el('button', {
            type: 'button',
            class: `btn sm ${ve.ytVisualKind === vk ? 'primary' : ''}`,
            'data-tip': `Render ${lbl} as the crisp 1080p visual behind your extracted YouTube audio.`,
            onclick: () => { ve.ytVisualKind = vk; onMutate(true); },
          }, lbl),
        ),
      ),
    );
  }

  const showScenery = src === 'audio-scenery' || (isYtVisual && ve.ytVisualKind === 'scenery');
  const showVis = src === 'audio-visualizer' || (isYtVisual && ve.ytVisualKind === 'visualizer');
  const showPortrait = src === 'audio-portrait' || src === 'tts-portrait' || (isYtVisual && ve.ytVisualKind === 'portrait');
  const showLyrics = src === 'audio-lyrics';

  if (showScenery) {
    box.append(
      el('div', { class: 'row' },
        el('label', { class: 'row', 'data-tip': 'Choose one of 6 serene, offline 1080p concert-hall & nature scenes.' },
          'Backdrop Scenery:',
          el('select', {
            class: 'select',
            'data-scenery-preset': item.id,
            onchange: (e: Event) => { ve.sceneryPreset = (e.target as HTMLSelectElement).value as SceneryPresetId; onMutate(false); },
          },
            ...SCENERY_PRESETS.map((p) => el('option', { value: p.id, selected: ve.sceneryPreset === p.id }, `${p.name} — ${p.desc}`)),
          ),
        ),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'row', 'data-tip': 'Show the piece title & composer elegantly over the lower left of the scenery.' },
          el('input', {
            type: 'checkbox', checked: ve.showTitleOverlay !== false,
            onchange: (e: Event) => { ve.showTitleOverlay = (e.target as HTMLInputElement).checked; onMutate(false); },
          }),
          'Show piece title & composer overlay',
        ),
        el('label', { class: 'row', 'data-tip': 'Add a subtle, peaceful slow zoom drift across the scenery (best for shorter pieces).' },
          el('input', {
            type: 'checkbox', checked: ve.gentleMotion !== false,
            onchange: (e: Event) => { ve.gentleMotion = (e.target as HTMLInputElement).checked; onMutate(false); },
          }),
          'Gentle slow Ken Burns drift',
        ),
      ),
    );
  }

  if (showVis) {
    box.append(
      el('div', { class: 'row' },
        el('label', { class: 'row', 'data-tip': 'Choose how the live animated music visualizer reacts to your audio.' },
          'Visualizer Style:',
          el('select', {
            class: 'select',
            'data-visualizer-style': item.id,
            onchange: (e: Event) => { ve.visualizerStyle = (e.target as HTMLSelectElement).value as VisualizerStyleId; onMutate(false); },
          },
            ...VISUALIZER_STYLES.map((v) => el('option', { value: v.id, selected: ve.visualizerStyle === v.id }, `${v.name}`)),
          ),
        ),
        el('label', { class: 'row', 'data-tip': 'Choose the concert backdrop color around the live sound wave.' },
          'Theme:',
          el('select', {
            class: 'select',
            onchange: (e: Event) => { ve.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
          },
            ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: ve.theme === t.id }, t.name)),
          ),
        ),
      ),
    );
  }

  if (showPortrait) {
    const imgUrl = ve.portraitImageFile ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/card_images/${ve.portraitImageFile}`) : '';
    box.append(
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'btn sm primary',
          'data-tip': 'Choose a composer portrait, musician photo, or album cover from your computer.',
          onclick: async () => {
            const picked = await ctx.bridge.pickAndStoreImage(dir, 'card_images');
            if (picked) { ve.portraitImageFile = picked.relFile; onMutate(true); }
          },
        }, ve.portraitImageFile ? 'Change Portrait Photo…' : 'Choose Portrait / Cover Photo…'),
        el('button', {
          type: 'button', class: 'btn sm',
          'data-tip': 'Search Wikipedia & Wikimedia Commons to grab a high-resolution composer portrait automatically.',
          onclick: () => {
            ctx.openWikiModal({
              bucket: 'card_images',
              onInsert: ({ title, relFile }) => {
                if (relFile) { ve.portraitImageFile = relFile; if (!ve.portraitCaption) ve.portraitCaption = title; onMutate(true); }
              },
            });
          },
        }, 'Wikipedia Portrait…'),
        el('label', { class: 'row', 'data-tip': 'Choose the framed backdrop theme around the portrait.' },
          'Theme:',
          el('select', {
            class: 'select',
            onchange: (e: Event) => { ve.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
          },
            ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: ve.theme === t.id }, t.name)),
          ),
        ),
        ve.portraitImageFile && el('button', {
          type: 'button', class: 'btn sm danger', 'data-tip': 'Remove the selected portrait photo.',
          onclick: () => { delete ve.portraitImageFile; onMutate(true); },
        }, 'Remove Photo'),
      ),
    );
    if (ve.portraitImageFile) {
      box.append(
        el('div', { class: 'row' },
          el('img', { src: imgUrl, alt: ve.portraitCaption || '', style: 'width:110px;height:74px;object-fit:cover;border-radius:8px;border:1.5px solid var(--border)' }),
          el('input', {
            class: 'input', style: 'flex:1', placeholder: 'Optional caption beneath portrait (e.g. Ludwig van Beethoven, 1820)',
            'data-tip': 'Optional caption displayed neatly beneath the portrait.',
            value: ve.portraitCaption || '',
            oninput: (e: Event) => { ve.portraitCaption = (e.target as HTMLInputElement).value; onMutate(false); },
          }),
        ),
      );
    }
  }

  if (showLyrics) {
    box.append(
      el('div', { class: 'row' },
        el('label', { class: 'row', 'data-tip': 'Show the entire lyrics/guide on one crisp formatted page, OR smoothly auto-scroll top-to-bottom in sync with the audio!' },
          'Display Mode:',
          el('select', {
            class: 'select',
            'data-lyrics-mode': item.id,
            onchange: (e: Event) => { ve.lyricsMode = (e.target as HTMLSelectElement).value as 'page' | 'scroll'; onMutate(false); },
          },
            el('option', { value: 'scroll', selected: ve.lyricsMode === 'scroll' }, 'Gentle Auto-Scroll synced to audio length'),
            el('option', { value: 'page', selected: ve.lyricsMode === 'page' }, 'Calm Formatted Single Page'),
          ),
        ),
        el('label', { class: 'row', 'data-tip': 'Choose the color theme for the lyrics / listening guide screen.' },
          'Theme:',
          el('select', {
            class: 'select',
            onchange: (e: Event) => { ve.theme = (e.target as HTMLSelectElement).value as ConcertVisualTheme; onMutate(false); },
          },
            ...CONCERT_VISUAL_THEMES.map((t) => el('option', { value: t.id, selected: ve.theme === t.id }, t.name)),
          ),
        ),
      ),
      el('textarea', {
        class: 'textarea',
        style: 'min-height:150px',
        'data-lyrics-text': item.id,
        placeholder: 'Paste song lyrics, English translation, poem, or listening guide notes here…',
        'data-tip': 'Type or paste the lyrics, poem, translation, or listening notes to display on screen while the music plays.',
        value: ve.lyricsText || '',
        oninput: (e: Event) => { ve.lyricsText = (e.target as HTMLTextAreaElement).value; onMutate(false); },
      }),
    );
  }

  return box;
}

/** Editor for `Swap Video's Sound Track` (`mp4 · video-swap-audio`). */
export function renderVideoSwapAudioEditor(
  ctx: AppCtx,
  dir: string,
  item: ProgramItem,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  return el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px' },
    el('div', { class: 'row' },
      el('button', {
        type: 'button', class: 'btn primary',
        'data-tip': 'Step 1: Choose the video file whose picture you want to keep.',
        onclick: async () => {
          const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, 'mp4');
          if (res) { ctx.loaded = res.state; ctx.toast(`Selected video "${res.copiedFile}"!`, 'ok'); ctx.render(); }
        },
      }, item.uploadedMediaFile ? 'Change Video (Picture)…' : '1. Choose Video File (Picture)…'),
      item.uploadedMediaFile && el('span', { class: 'badge ok' }, item.uploadedMediaFile),
    ),
    el('div', { class: 'row' },
      el('button', {
        type: 'button', class: 'btn primary',
        'data-tip': 'Step 2: Choose the clean MP3 or WAV audio recording to replace the video’s original soundtrack.',
        onclick: async () => {
          const res = await ctx.bridge.importExtraAudioForItem(dir, item.id, 'swap-audio');
          if (res) { ctx.loaded = res.state; ctx.toast(`Selected clean audio "${res.copiedFile}"!`, 'ok'); ctx.render(); }
        },
      }, item.bgMusicFile ? 'Change Clean Audio (Sound)…' : '2. Choose Better Audio Track (Sound)…'),
      item.bgMusicFile && el('span', { class: 'badge ok' }, item.bgMusicFile),
      item.bgMusicFile && el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Remove the replacement audio selection.',
        onclick: () => { delete item.bgMusicFile; onMutate(true); },
      }, 'Remove'),
    ),
  );
}

/** Editor for `Combine Existing Segments → MP3 / MP4` (true live multi-level topological Makefile DAG!). */
export function renderCombineSegmentsEditor(
  ctx: AppCtx,
  item: ProgramItem,
  getDagEval: (it: ProgramItem) => SegmentBuildEval,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const project = ctx.loaded!.project;
  const srcIds = (item.sourceSegmentIds ||= []);
  const byId = new Map(project.items.map((x) => [x.id, x]));
  const box = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2);gap:10px', 'data-combine-editor': item.id });

  const hideSources = item.combineHideSources === true;
  box.append(
    el('label', {
      class: 'row',
      style: 'cursor:pointer;font-weight:700',
      'data-tip': 'Recommended: keeps referenced source segments editable in Program Order (marked with a SOURCE badge) while excluding them from numbered 01_/02_ playback & USB so guests only hear this combined segment once!',
    },
      el('input', {
        type: 'checkbox',
        checked: hideSources,
        'data-combine-hide-sources': item.id,
        onchange: (e: Event) => {
          item.combineHideSources = (e.target as HTMLInputElement).checked;
          onMutate(true);
        },
      }),
      'Use source segments as building blocks only (play ONLY this combined file)',
    ),
    el('p', { class: 'muted', style: 'margin:0;font-size:0.9em' },
      item.kind === 'mp3'
        ? 'Live Makefile DAG: pick any Audio, Video (audio extracted automatically!), or Quiet Pause segments below. Editing any source segment automatically marks this combined MP3 Needs Rebuild and rebuilds dependencies first!'
        : 'Live Makefile DAG: pick any Video, Visual, Audio (automatically paired with a classy Aged Oak title slate!), or Quiet Pause segments below. Editing any source segment automatically marks this combined MP4 Needs Rebuild!',
    ),
  );

  // Ordered chosen source list
  if (srcIds.length) {
    box.append(el('strong', null, `Included Segments in Order (${srcIds.length}):`));
    srcIds.forEach((sid, idx) => {
      const src = byId.get(sid);
      const ev = src ? getDagEval(src) : null;
      const spec = src ? getSegmentTypeMeta(src) : null;
      const built = ctx.loaded?.built[sid];
      box.append(
        el('div', { class: 'combine-src-row', 'data-combine-selected': sid },
          el('div', { class: 'row', style: 'flex:1;min-width:0' },
            el('span', { class: 'badge' }, String(idx + 1)),
            el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, src ? src.title : `(Removed segment ${sid})`),
            spec && el('span', { class: 'seg-menu-pill' }, spec.shortLabel),
            ev && el('span', { class: `badge ${ev.status === 'ready' ? 'ok' : 'warn'}` }, ev.status === 'ready' ? `Ready ✓${built?.durationSec ? ` · ${fmtMinSec(built.durationSec)}` : ''}` : 'Needs Build'),
          ),
          el('div', { class: 'row', style: 'gap:4px' },
            el('button', {
              type: 'button', class: 'btn sm', disabled: idx === 0,
              'data-tip': 'Play this source segment earlier in the combined output.',
              onclick: () => { const [m] = srcIds.splice(idx, 1); srcIds.splice(idx - 1, 0, m); onMutate(true); },
            }, '↑'),
            el('button', {
              type: 'button', class: 'btn sm', disabled: idx === srcIds.length - 1,
              'data-tip': 'Play this source segment later in the combined output.',
              onclick: () => { const [m] = srcIds.splice(idx, 1); srcIds.splice(idx + 1, 0, m); onMutate(true); },
            }, '↓'),
            el('button', {
              type: 'button', class: 'btn sm danger',
              'data-tip': 'Remove this source segment from the combined output (does not delete the segment itself).',
              onclick: () => { srcIds.splice(idx, 1); onMutate(true); },
            }, 'Remove'),
          ),
        ),
      );
    });
  } else {
    box.append(el('div', { class: 'whisper-banner' }, 'Choose at least 2 segments from the list below to combine together.'));
  }

  // Available non-cyclic playable segments in this concert
  const candidates = project.items.filter(
    (cand) => isPlayableKind(cand.kind) && !srcIds.includes(cand.id) && !wouldCreateSegmentCycle(project.items, item.id, cand.id),
  );
  if (candidates.length) {
    const sel = el('select', {
      class: 'select',
      style: 'flex:1;min-width:220px',
      'data-combine-add-select': item.id,
      'data-tip': 'Choose another playable segment from this concert to append to this combined file (cyclic references are automatically excluded).',
    },
      el('option', { value: '' }, 'Pick a segment from this concert to add…'),
      ...candidates.map((c) => {
        const sp = getSegmentTypeMeta(c);
        return el('option', { value: c.id }, `${c.title} (${sp.shortLabel})`);
      }),
    ) as HTMLSelectElement;

    box.append(
      el('div', { class: 'row' },
        sel,
        el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-combine-add-btn': item.id,
          'data-tip': 'Append the chosen segment to this combined output.',
          onclick: () => {
            if (!sel.value) return;
            srcIds.push(sel.value);
            onMutate(true);
          },
        }, '+ Add Segment'),
      ),
    );
  }

  if (item.kind === 'mp3') {
    box.append(renderAudioJoinSelect(item, onMutate));
  }
  return box;
}

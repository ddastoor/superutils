// Focused UI Editors, 5-Group Segment Picker Menus, and Bold INPUT -> OUTPUT Banners
// for all 31 independent Input -> Output segment types in Program Builder Desktop.
import {
  computeClipListStats,
  defaultCountdownConfig,
  defaultCurtainCard,
  defaultVisualEnhance,
  duplicateMediaClip,
  formatClipClock,
  getEffectiveLocalClips,
  isPlayableKind,
  makeLocalClipRow,
  removeLocalClip,
  reorderLocalClips,
  splitMediaClipAtTime,
  swapClipEndpoints,
  syncLegacyLocalFieldsFromClips,
  unmarkClipEndpoint,
  validateYouTubeClip,
  type ClipMode,
  type ConcertVisualTheme,
  type CurtainAudioMode,
  type LocalClipRow,
  type MediaClipBase,
  type ProgramItem,
  type SceneryPresetId,
  type VisualizerStyleId,
} from '../../../src/lib/program';
import {
  CONCERT_VISUAL_THEMES,
  getSegmentTypeId,
  getSegmentTypeMeta,
  SCENERY_PRESETS,
  SEGMENT_TYPE_CATALOG,
  VISUALIZER_STYLES,
  wouldCreateSegmentCycle,
  type MultiClipBetweenMode,
  type SegmentBuildEval,
  type SegmentGroupId,
  type SegmentTypeId,
} from '../../../src/lib/program-desktop';
import { fmtMinSec } from '../../../src/lib/program-notes';
import { el, type AppCtx } from './app-ctx';
import { openClipPipPreview, type PipClipEntry } from './clip-pip';

// Ephemeral per-item state for the unified Local PC-File Clip Workspace (survives re-renders cleanly!)
const localActiveClipId = new Map<string, string>();
const localUndoStack = new Map<string, Array<{ clips: LocalClipRow[]; activeId: string; desc: string }>>();
const localDeletedClipUndo = new Map<string, { clip: LocalClipRow; index: number; timer: number | null }>();
const localCheckedClipIds = new Map<string, Set<string>>();
const localCopyCardsChoice = new Map<string, boolean>();
const localCopyNotesChoice = new Map<string, boolean>();
const localSplitBetweenMode = new Map<string, MultiClipBetweenMode>();
const localFileDurCache = new Map<string, number>(); // `${dir}::${file}` -> durationSec

export interface TimelineBlockSpec {
  clipIdx: number;
  startSec: number;
  endSec: number;
  label: string;
  isActive: boolean;
  isSeqPlaying: boolean;
}

/**
 * Shared Slim Visual Timeline Strip (~26px) used beneath BOTH the YouTube and Local PC-File players!
 * Shows every marked clip from the currently loaded source as labeled clickable blocks (#1, #2, #3)
 * plus a crisp moving playhead needle.
 */
export function renderClipTimelineStrip(opts: {
  durationSec: number;
  currentTimeSec: number;
  blocks: readonly TimelineBlockSpec[];
  onSelectClip: (clipIdx: number) => void;
  onSeekTo: (sec: number) => void;
}): HTMLElement {
  const dur = Math.max(1, opts.durationSec);
  const headPct = Math.max(0, Math.min(100, (Math.max(0, opts.currentTimeSec) / dur) * 100));
  const playhead = el('div', {
    class: 'clip-timeline-playhead',
    'data-clip-timeline-playhead': '1',
    style: `left:${headPct.toFixed(2)}%`,
  });

  const track = el('div', {
    class: 'clip-timeline-track',
    'data-clip-timeline': '1',
    'data-tip': 'Visual map of all clips from this source: click any numbered block to select & jump to that clip, or click anywhere on the bar to jump to that moment.',
    onclick: (e: MouseEvent) => {
      if ((e.target as HTMLElement)?.closest('[data-timeline-block]')) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      opts.onSeekTo(frac * dur);
    },
  },
    ...opts.blocks.map((b) => {
      const leftPct = Math.max(0, Math.min(98, (b.startSec / dur) * 100));
      const rightPct = Math.max(leftPct + 1.5, Math.min(100, (b.endSec / dur) * 100));
      const widthPct = Math.max(1.5, rightPct - leftPct);
      const cls = `clip-timeline-block${b.isActive ? ' is-active' : ''}${b.isSeqPlaying ? ' is-seq-playing' : ''}`;
      return el('button', {
        type: 'button',
        class: cls,
        'data-timeline-block': String(b.clipIdx),
        style: `left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%`,
        'data-tip': `Clip #${b.clipIdx + 1}${b.label ? ` (${b.label})` : ''}: ${formatClipClock(b.startSec)} → ${formatClipClock(b.endSec)}. Click to select and jump straight to its Start.`,
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          opts.onSelectClip(b.clipIdx);
        },
      }, `#${b.clipIdx + 1}`);
    }),
    playhead,
  );

  return el('div', { class: 'clip-timeline-wrap', 'data-clip-timeline-wrap': '1' },
    el('div', { class: 'clip-timeline-meta' },
      el('span', null, '0:00'),
      el('span', null, `${opts.blocks.length} clip${opts.blocks.length === 1 ? '' : 's'} shown on this source`),
      el('span', null, formatClipClock(dur)),
    ),
    track,
  );
}

/** Builds timeline block descriptors for all valid clips sharing `activeSourceKey`. */
export function buildTimelineBlocks<T extends MediaClipBase>(
  clips: readonly T[],
  activeSourceKey: string,
  sourceDurSec: number,
  activeClipIdx: number,
  seqPlayingIdx: number | null,
  getSourceKey: (clip: T, idx: number) => string,
): TimelineBlockSpec[] {
  if (!activeSourceKey || !Number.isFinite(sourceDurSec) || sourceDurSec <= 0) return [];
  const blocks: TimelineBlockSpec[] = [];
  for (let i = 0; i < clips.length; i++) {
    if (getSourceKey(clips[i], i) !== activeSourceKey) continue;
    const chk = validateYouTubeClip(clips[i]);
    if (!chk.valid) continue;
    const s = clips[i].mode === 'range' ? (chk.startSec ?? 0) : 0;
    const e = clips[i].mode === 'range'
      ? (chk.endSec ?? sourceDurSec)
      : (clips[i].mode === 'from-start' ? Math.min(sourceDurSec, chk.endSec ?? sourceDurSec) : sourceDurSec);
    if (e > s) {
      blocks.push({
        clipIdx: i,
        startSec: s,
        endSec: Math.min(sourceDurSec, e),
        label: clips[i].label || '',
        isActive: i === activeClipIdx,
        isSeqPlaying: seqPlayingIdx === i,
      });
    }
  }
  return blocks;
}

/** Renders the clean, plain-English popover listing all dedicated segment types inside one of the 5 toolbar groups. */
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
 * Unified Single-Player Interactive Clip List Workspace across ALL 10 Local PC-File Segment Types
 * (6 Primary Audio-Input + 4 Primary Video-Input types)!
 * Identical mistake-proof UX to the YouTube Clip List, plus all 5 Studio Upgrades:
 *   1. ▶ Preview Sequence (All N Clips) / ■ Stop Sequence
 *   2. ✂ Split Clip Here (M:SS)
 *   3. Slim Visual Timeline Strip (clickable #1/#2/#3 blocks + live playhead)
 *   4. Live Total Combined Length + Gentle Overlap Whisper
 *   5. ⧉ Duplicate Clip button
 * Every edit stays strictly wired to the Super Makefile DAG!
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
    onSplitSegments: (
      between: MultiClipBetweenMode,
      andBuildAll: boolean,
      splitOpts?: { selectedClipIds?: string[]; copyConcertCards?: boolean; copyPrintableNotes?: boolean },
    ) => Promise<void>;
  },
): HTMLElement {
  const getLiveItem = (): ProgramItem =>
    ctx.loaded?.project.items.find((x) => x.id === item.id) || item;

  const ensureLocalClips = (): LocalClipRow[] => {
    const live = getLiveItem();
    if (!Array.isArray(live.localClips)) {
      const derived = getEffectiveLocalClips(live);
      live.localClips = derived;
      if (derived.length > 0) syncLegacyLocalFieldsFromClips(live);
    }
    return live.localClips;
  };

  const clips0 = ensureLocalClips();
  const primaryLoadedFile = (getLiveItem().uploadedMediaFile || clips0[0]?.file || '').trim();
  const isAudioPick = mediaKind === 'audio';
  const pickLabel = isAudioPick ? 'Audio' : 'Video';
  const uploadKindForSingle =
    item.kind === 'mp3' && (item.mp3Source === 'video-extract' || item.mp3Source === 'multi-video-extract')
      ? 'video-extract'
      : isAudioPick
        ? 'mp3'
        : 'mp4';
  const isAudioOutputOrVisual =
    item.kind === 'mp3'
    || item.mp4Source === 'audio-scenery'
    || item.mp4Source === 'audio-visualizer'
    || item.mp4Source === 'audio-lyrics'
    || item.mp4Source === 'audio-portrait';
  // Strict Single-Source vs. Multi-Source Purity: only Stitch/Join segment types show "+ Add Clip from Another File"!
  const isMultiSourceType =
    (item.kind === 'mp3' && (item.mp3Source === 'multi-upload' || item.mp3Source === 'multi-video-extract'))
    || (item.kind === 'mp4' && item.mp4Source === 'multi-upload');

  const box = el('div', { class: 'col', 'data-local-clip-workspace': item.id, style: 'gap:10px' });

  // Empty source state: single unmistakable file picker button when NO file is loaded yet!
  if (clips0.length === 0 && !primaryLoadedFile) {
    box.append(
      el('div', { class: 'card col', style: 'padding:14px 16px;background:var(--surface-2);gap:10px' },
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn primary',
            'data-local-pick-initial': item.id,
            'data-tip': isMultiSourceType
              ? `Pick one or more ${isAudioPick ? 'MP3 / WAV / M4A audio' : 'MP4 / MOV / MKV video'} files from your computer to start your Clip List.`
              : `Pick ${isAudioPick ? 'an MP3 / WAV / M4A audio' : 'an MP4 / MOV / MKV video'} file from your computer — then optionally clip multiple parts from this file and reorder them.`,
            onclick: async () => {
              try {
                if (isMultiSourceType) {
                  const res = await ctx.bridge.importMultipleMediaForItem(dir, item.id, mediaKind);
                  if (res) {
                    ctx.loaded = res.state;
                    ctx.toast(`Loaded ${res.copiedFiles.length} ${pickLabel.toLowerCase()} file${res.copiedFiles.length === 1 ? '' : 's'}!`, 'ok');
                    ctx.render();
                  }
                } else {
                  const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, uploadKindForSingle);
                  if (res) {
                    ctx.loaded = res.state;
                    if (res.durationSec > 0) localFileDurCache.set(`${dir}::${res.copiedFile}`, res.durationSec);
                    ctx.toast(`Selected "${res.copiedFile}"!`, 'ok');
                    ctx.render();
                  }
                }
              } catch (e: any) {
                ctx.toast(e?.message || `Could not load ${pickLabel.toLowerCase()} file.`, 'err');
              }
            },
          }, isMultiSourceType ? `+ Choose ${pickLabel} Files from PC…` : `Choose ${pickLabel} File from PC…`),
        ),
        el('p', { class: 'muted', style: 'margin:0;font-size:0.92em' },
          isMultiSourceType
            ? `Pick your PC ${pickLabel.toLowerCase()} files above — once loaded, you can play them, mark Start & End clips, add clips from other files, review each clip independently, reorder ↑/↓, and Build Segment.`
            : `Pick a ${pickLabel.toLowerCase()} file above — once loaded, you can play it right here, mark one or more Start & End clips from this file, review each clip independently, reorder ↑/↓, and Build Segment.`,
        ),
      ),
    );
    return box;
  }

  // ---- Active Player & Clip List State ----
  const getPrimaryLocalFile = (): string => {
    const live = getLiveItem();
    return (live.uploadedMediaFile || ensureLocalClips()[0]?.file || '').trim();
  };

  const getActiveIdx = (): number => {
    const liveClips = ensureLocalClips();
    if (liveClips.length === 0) {
      localActiveClipId.delete(item.id);
      return -1;
    }
    const wanted = localActiveClipId.get(item.id);
    const idx = wanted ? liveClips.findIndex((c) => c.id === wanted) : -1;
    const safeIdx = idx >= 0 ? idx : 0;
    if (liveClips[safeIdx]) localActiveClipId.set(item.id, liveClips[safeIdx].id);
    return safeIdx;
  };

  const pushUndoSnapshot = (desc: string) => {
    const liveClips = ensureLocalClips();
    const stack = localUndoStack.get(item.id) || [];
    stack.push({
      clips: liveClips.map((c) => ({ ...c })),
      activeId: localActiveClipId.get(item.id) || liveClips[0]?.id || '',
      desc,
    });
    if (stack.length > 30) stack.shift();
    localUndoStack.set(item.id, stack);
  };

  // Keep the chosen segment type badge calm & intact (never auto-switch segment type names behind the scenes!)
  const syncBannerIfUpgraded = () => {
    // Intentionally preserves `item.mp3Source` / `item.mp4Source`; clip count shows cleanly as "N clips → 1 MP3/MP4" in the Clip List header!
  };

  const initIdx = getActiveIdx();
  let activeFile = (initIdx >= 0 ? ensureLocalClips()[initIdx]?.file : '') || getPrimaryLocalFile();
  let liveTimeSec = 0;
  let seqPlayingIdx: number | null = null;

  const mediaUrlFor = (relFile: string) =>
    ctx.bridge.getProjectMediaUrl(dir, `_program_data/uploads/${relFile}`);

  const mediaEl = el(mediaKind === 'video' ? 'video' : 'audio', {
    src: activeFile ? mediaUrlFor(activeFile) : '',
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

  // ---- Independent Isolated Mini Audio Controller (for Local Audio Clip Lists!) ----
  // NEVER touches, seeks, or alters `mediaEl.currentTime`! Strictly read-only for Merkle DAG!
  const miniAudioEl = mediaKind === 'audio' ? new Audio() : null;
  if (miniAudioEl) miniAudioEl.preload = 'metadata';
  let miniMode: 'idle' | 'clip' | 'sequence' = 'idle';
  let miniClipId: string | null = null;
  let miniSeqIdx = 0;
  let miniPlaying = false;
  let miniFileLoaded = '';
  const miniRowRelSec = new Map<string, number>(); // clipId -> relative progress inside that clip's Start..End window

  type MiniRowDomRefs = {
    wrap: HTMLElement;
    playBtn: HTMLButtonElement;
    slider: HTMLInputElement;
    clock: HTMLElement;
    row: LocalClipRow;
  };
  const miniRowRefs = new Map<string, MiniRowDomRefs>();
  let miniSeqRefs: {
    wrap: HTMLElement;
    playBtn: HTMLButtonElement;
    slider: HTMLInputElement;
    clock: HTMLElement;
    entries: Array<{ row: LocalClipRow; idx: number; startSec: number; endSec: number | null; durSec: number; offsetSec: number }>;
    totalSec: number;
  } | null = null;

  const syncMiniAudioDom = () => {
    for (const [cid, ref] of miniRowRefs.entries()) {
      const win = getClipWindow(ref.row);
      const isThis = miniMode === 'clip' && miniClipId === cid;
      const rel = Math.max(0, Math.min(win.durSec, miniRowRelSec.get(cid) ?? 0));
      ref.slider.max = String(win.durSec);
      ref.slider.value = String(rel);
      ref.playBtn.textContent = isThis && miniPlaying ? '⏸' : '▶';
      ref.wrap.classList.toggle('is-playing', isThis && miniPlaying);
      const hasKnown = win.endSec !== null || Boolean(getKnownDur(ref.row.file));
      ref.clock.textContent = `${formatClipClock(rel)} / ${hasKnown ? formatClipClock(win.durSec) : 'End'}`;
    }
    if (miniSeqRefs) {
      const activeEntry = miniSeqRefs.entries[miniSeqIdx];
      const curRel = activeEntry ? (miniRowRelSec.get(`seq:${activeEntry.row.id}`) ?? 0) : 0;
      const totalCur = miniMode === 'sequence' && activeEntry
        ? Math.min(miniSeqRefs.totalSec, activeEntry.offsetSec + curRel)
        : 0;
      miniSeqRefs.slider.max = String(Math.max(0.5, miniSeqRefs.totalSec));
      miniSeqRefs.slider.value = String(totalCur);
      miniSeqRefs.playBtn.textContent = miniMode === 'sequence' && miniPlaying
        ? `⏸ Pause (#${miniSeqIdx + 1}/${miniSeqRefs.entries.length})`
        : `▶ Review All ${miniSeqRefs.entries.length} Clips`;
      miniSeqRefs.wrap.classList.toggle('is-playing', miniMode === 'sequence' && miniPlaying);
      miniSeqRefs.clock.textContent = `${formatClipClock(totalCur)} / ${formatClipClock(miniSeqRefs.totalSec)}`;
    }
  };

  const pauseMiniAudio = (resetMode = false) => {
    if (miniAudioEl) miniAudioEl.pause();
    miniPlaying = false;
    if (resetMode) {
      miniMode = 'idle';
      miniClipId = null;
      seqPlayingIdx = null;
    }
    syncMiniAudioDom();
  };

  const loadMiniAudioAndPlay = (relFile: string, absSeekSec: number, autoPlay: boolean) => {
    if (!miniAudioEl) return;
    if (autoPlay) mediaEl.pause(); // Gently pause main working player WITHOUT changing mediaEl.currentTime!
    const needLoad = miniFileLoaded !== relFile || !miniAudioEl.src;
    if (!needLoad) {
      try { miniAudioEl.currentTime = Math.max(0, absSeekSec); } catch { /* ignore */ }
      if (autoPlay) {
        miniPlaying = true;
        void miniAudioEl.play().catch(() => { miniPlaying = false; syncMiniAudioDom(); });
      }
      syncMiniAudioDom();
      return;
    }
    miniFileLoaded = relFile;
    miniAudioEl.pause();
    miniAudioEl.src = mediaUrlFor(relFile);
    miniAudioEl.load();
    miniAudioEl.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(miniAudioEl.duration) && miniAudioEl.duration > 0) {
        localFileDurCache.set(`${dir}::${relFile}`, miniAudioEl.duration);
      }
      try { miniAudioEl.currentTime = Math.max(0, absSeekSec); } catch { /* ignore */ }
      if (autoPlay) {
        miniPlaying = true;
        void miniAudioEl.play().catch(() => { miniPlaying = false; syncMiniAudioDom(); });
      }
      syncMiniAudioDom();
    }, { once: true });
    if (autoPlay) miniPlaying = true;
    syncMiniAudioDom();
  };

  const startMiniClip = (cIdx: number, restartFromZero = false) => {
    const liveClips = ensureLocalClips();
    const row = liveClips[cIdx];
    if (!row || !miniAudioEl) return;
    const chk = validateYouTubeClip(row);
    if (!chk.valid) {
      ctx.toast(
        chk.unmarked
          ? `Clip #${cIdx + 1} has no Start or End marked yet — mark its times above, switch it to Whole file, or remove it.`
          : `Fix Clip #${cIdx + 1} first: ${chk.error}`,
        'err',
      );
      return;
    }
    const win = getClipWindow(row);
    if (!restartFromZero && miniMode === 'clip' && miniClipId === row.id && miniPlaying) {
      pauseMiniAudio(false);
      return;
    }
    let rel = restartFromZero ? 0 : (miniRowRelSec.get(row.id) ?? 0);
    if (rel >= win.durSec - 0.15) rel = 0;
    miniRowRelSec.set(row.id, rel);
    miniMode = 'clip';
    miniClipId = row.id;
    seqPlayingIdx = null;
    loadMiniAudioAndPlay(row.file, win.startSec + rel, true);
  };

  const startMiniSequenceAt = (entryIdx: number, relOffset = 0, autoPlay = true) => {
    if (!miniSeqRefs || !miniAudioEl) return;
    const entry = miniSeqRefs.entries[entryIdx];
    if (!entry) {
      pauseMiniAudio(true);
      refreshClipListDom();
      return;
    }
    miniMode = 'sequence';
    miniClipId = entry.row.id;
    miniSeqIdx = entryIdx;
    seqPlayingIdx = entry.idx;
    miniRowRelSec.set(`seq:${entry.row.id}`, Math.max(0, relOffset));
    loadMiniAudioAndPlay(entry.row.file, entry.startSec + Math.max(0, relOffset), autoPlay);
    refreshClipListDom();
  };

  if (miniAudioEl) {
    const finishMiniWindow = () => {
      if (miniMode === 'sequence' && miniSeqRefs) {
        const next = miniSeqIdx + 1;
        if (next < miniSeqRefs.entries.length) {
          startMiniSequenceAt(next, 0, true);
        } else {
          pauseMiniAudio(true);
          refreshClipListDom();
        }
        return;
      }
      if (miniMode === 'clip' && miniClipId) {
        const ref = miniRowRefs.get(miniClipId);
        if (ref) miniRowRelSec.set(miniClipId, getClipWindow(ref.row).durSec);
      }
      pauseMiniAudio(false);
    };
    miniAudioEl.addEventListener('timeupdate', () => {
      if (!box.isConnected) { miniAudioEl.pause(); return; }
      const t = miniAudioEl.currentTime || 0;
      if (miniMode === 'clip' && miniClipId) {
        const ref = miniRowRefs.get(miniClipId);
        if (!ref) return;
        const win = getClipWindow(ref.row);
        if (win.endSec !== null && t >= win.endSec - 0.08) {
          finishMiniWindow();
          return;
        }
        miniRowRelSec.set(miniClipId, Math.max(0, t - win.startSec));
        syncMiniAudioDom();
      } else if (miniMode === 'sequence' && miniSeqRefs) {
        const entry = miniSeqRefs.entries[miniSeqIdx];
        if (!entry) return;
        if (entry.endSec !== null && t >= entry.endSec - 0.08) {
          finishMiniWindow();
          return;
        }
        miniRowRelSec.set(`seq:${entry.row.id}`, Math.max(0, t - entry.startSec));
        syncMiniAudioDom();
      }
    });
    miniAudioEl.addEventListener('ended', finishMiniWindow);
    miniAudioEl.addEventListener('pause', () => { miniPlaying = false; syncMiniAudioDom(); });
    miniAudioEl.addEventListener('play', () => { miniPlaying = true; syncMiniAudioDom(); });
  }

  // Gently pause mini audio if Dad presses Play on the main big working player (zero playhead interference!)
  mediaEl.addEventListener('play', () => {
    if (miniPlaying) pauseMiniAudio(false);
  });

  // ---- Local Video Independent Floating PiP Mini Preview Helper ----
  const openLocalVideoPip = (mode: 'single' | 'sequence', startClipIdx: number) => {
    const liveClips = ensureLocalClips();
    const targetList = mode === 'single' ? [liveClips[startClipIdx]].filter(Boolean) : liveClips;
    const entries: PipClipEntry[] = [];
    for (let i = 0; i < targetList.length; i++) {
      const r = targetList[i];
      const realIdx = mode === 'single' ? startClipIdx : i;
      const chk = validateYouTubeClip(r);
      if (!chk.valid) {
        ctx.toast(
          chk.unmarked
            ? `Clip #${realIdx + 1} has no Start or End marked yet — mark its times above, switch it to Whole file, or remove it.`
            : `Fix Clip #${realIdx + 1} first: ${chk.error}`,
          'err',
        );
        return;
      }
      const win = getClipWindow(r);
      entries.push({
        clipIndex: realIdx,
        label: r.label || r.file,
        sourceKind: 'local-video',
        localUrl: mediaUrlFor(r.file),
        startSec: win.startSec,
        endSec: win.endSec,
        sourceDurationSec: getKnownDur(r.file),
      });
    }
    if (!entries.length) return;
    openClipPipPreview({
      title: getLiveItem().title || 'Video Clip',
      entries,
      startEntryIdx: 0,
      mode,
      onWillPlay: () => { mediaEl.pause(); }, // Never moves mediaEl.currentTime!
      onActiveClipChange: (ci) => {
        seqPlayingIdx = ci;
        refreshClipListDom();
      },
    });
  };

  const loadFileIntoPlayer = (relFile: string, seekSec: number | null, autoPlay: boolean) => {
    const sameFile = relFile === activeFile;
    if (sameFile) {
      if (seekSec !== null) {
        try { mediaEl.currentTime = Math.max(0, seekSec); } catch { /* ignore */ }
        liveTimeSec = Math.max(0, seekSec);
      }
      if (autoPlay) void mediaEl.play().catch(() => {});
      updatePlayheadUi();
      return;
    }
    activeFile = relFile;
    mediaEl.pause();
    mediaEl.src = relFile ? mediaUrlFor(relFile) : '';
    mediaEl.load();
    const finishSeek = () => {
      if (Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 && activeFile) {
        localFileDurCache.set(`${dir}::${activeFile}`, mediaEl.duration);
      }
      if (seekSec !== null) {
        try { mediaEl.currentTime = Math.max(0, seekSec); } catch { /* ignore */ }
        liveTimeSec = Math.max(0, seekSec);
      }
      if (autoPlay) void mediaEl.play().catch(() => {});
      refreshPlayerUi();
      refreshClipListHeaderDom();
      syncMiniAudioDom();
    };
    mediaEl.addEventListener('loadedmetadata', finishSeek, { once: true });
  };

  // ---- Dynamic Hosts (zero-reload DOM updates!) ----
  const activeBadgeEl = el('strong', { style: 'color:var(--accent);font-size:0.95em', 'data-local-active-badge': '1' });
  const timeReadout = el('span', { class: 'badge ok', 'data-local-time-readout': '1' }, 'Current time: 0:00');
  const timelineHost = el('div');
  const activeSummaryHost = el('div');
  const clipListHeaderHost = el('div');
  const clipListHost = el('div', { class: 'col', style: 'gap:10px' });
  const multiBarHost = el('div', { class: 'col', style: 'gap:8px' });

  const setStartBtn = el('button', {
    type: 'button',
    class: 'btn sm primary',
    'data-local-mark-start': '1',
    'data-tip': 'Mark the player’s current time as Start for the selected clip (click again at the exact same second to toggle/unmark Start!).',
  }, 'Mark Start Here (0:00)') as HTMLButtonElement;

  const setEndBtn = el('button', {
    type: 'button',
    class: 'btn sm primary',
    'data-local-mark-end': '1',
    'data-tip': 'Mark the player’s current time as End for the selected clip (click again at the exact same second to toggle/unmark End!).',
  }, 'Mark End Here (0:00)') as HTMLButtonElement;

  const splitHereBtn = el('button', {
    type: 'button',
    class: 'btn sm',
    'data-local-split-here': '1',
    'data-tip': 'Cut the selected clip cleanly into two back-to-back clips right at the current player time (with 1-click Undo!).',
  }, '✂ Split Here (0:00)') as HTMLButtonElement;

  const undoMarkBtn = el('button', {
    type: 'button',
    class: 'btn sm',
    'data-local-undo-mark': '1',
    'data-tip': 'Undo your last Start/End mark, unmark, swap, split, or duplicate on this segment in one click — never reloads the player!',
    onclick: () => {
      const stack = localUndoStack.get(item.id);
      if (!stack || !stack.length) return;
      const snap = stack.pop()!;
      const live = getLiveItem();
      live.localClips = snap.clips.map((c) => ({ ...c }));
      syncLegacyLocalFieldsFromClips(live);
      if (snap.activeId) localActiveClipId.set(item.id, snap.activeId);
      ctx.toast(`Undid "${snap.desc}" cleanly`, 'info');
      refreshAllInPlace(true);
    },
  }, '↺ Undo Last Action') as HTMLButtonElement;

  const updatePlayheadUi = () => {
    const lbl = formatClipClock(liveTimeSec);
    timeReadout.textContent = `Current time: ${lbl}`;
    const liveClips = ensureLocalClips();
    const aIdx = getActiveIdx();
    const row = aIdx >= 0 ? liveClips[aIdx] : undefined;
    const startMatchesNow = Boolean(row && row.mode === 'range' && (row.startText || '').trim() === lbl);
    const endMatchesNow = Boolean(row && row.mode === 'range' && (row.endText || '').trim() === lbl);
    setStartBtn.textContent = startMatchesNow ? `✓ Unmark Start (${lbl})` : `Mark Start Here (${lbl})`;
    setEndBtn.textContent = endMatchesNow ? `✓ Unmark End (${lbl})` : `Mark End Here (${lbl})`;
    splitHereBtn.textContent = `✂ Split Here (${lbl})`;

    const dur = activeFile ? getKnownDur(activeFile) : null;
    const head = timelineHost.querySelector('[data-clip-timeline-playhead]') as HTMLElement | null;
    if (head && dur && dur > 0) {
      head.style.left = `${Math.max(0, Math.min(100, (liveTimeSec / dur) * 100)).toFixed(2)}%`;
    }
  };

  mediaEl.addEventListener('loadedmetadata', () => {
    if (activeFile && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
      localFileDurCache.set(`${dir}::${activeFile}`, mediaEl.duration);
      refreshPlayerUi();
      refreshClipListHeaderDom();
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

  const refreshPlayerUi = () => {
    const liveClips = ensureLocalClips();
    const idx = getActiveIdx();
    const row = idx >= 0 ? liveClips[idx] : undefined;
    const undoLen = localUndoStack.get(item.id)?.length || 0;
    undoMarkBtn.disabled = undoLen === 0;

    if (!row) {
      setStartBtn.disabled = true;
      setEndBtn.disabled = true;
      splitHereBtn.disabled = true;
      setStartBtn.setAttribute('data-tip', 'Click "+ Add Clip" below first to create a clip, then mark its Start time here.');
      setEndBtn.setAttribute('data-tip', 'Click "+ Add Clip" below first to create a clip, then mark its End time here.');
      splitHereBtn.setAttribute('data-tip', 'Click "+ Add Clip" below first before splitting a clip.');
      activeBadgeEl.textContent = `Clip List is empty · ${activeFile || getPrimaryLocalFile()}`;
      updatePlayheadUi();
      timelineHost.replaceChildren();
      activeSummaryHost.replaceChildren(
        el('div', { class: 'yt-picker-summary', 'data-local-clip-summary': '1', 'data-clip-empty-notice': '1' },
          el('div', { class: 'yt-mark-chips' },
            el('span', { class: 'yt-clip-unmarked-pill' }, '0 clips'),
            el('span', { class: 'muted' }, 'Play above, then click "+ Add Clip" below to mark Start & End — or click "+ Use Whole File".'),
          ),
        ),
      );
      return;
    }

    setStartBtn.disabled = false;
    setEndBtn.disabled = false;
    splitHereBtn.disabled = false;
    setStartBtn.setAttribute('data-tip', 'Mark the current playback time as Start for the active clip (click again at the exact same second to toggle/unmark Start!).');
    setEndBtn.setAttribute('data-tip', 'Mark the current playback time as End for the active clip (click again at the exact same second to toggle/unmark End!).');
    splitHereBtn.setAttribute('data-tip', 'Cut the active clip cleanly into two back-to-back clips right at the current playback time (with 1-click Undo!).');
    const chk = validateYouTubeClip(row);

    const firstFile = liveClips[0]?.file || '';
    const srcNote = idx === 0
      ? row.file
      : (row.file === firstFile ? `Same file (${row.file})` : row.file);
    activeBadgeEl.textContent = `Picking for Clip #${idx + 1} of ${liveClips.length} · ${srcNote}`;
    updatePlayheadUi();

    // Visual Timeline Strip whenever active file's duration is known!
    const dur = getKnownDur(activeFile || row.file);
    if (dur && dur > 0) {
      const blocks = buildTimelineBlocks(
        liveClips,
        activeFile || row.file,
        dur,
        idx,
        seqPlayingIdx,
        (c) => c.file,
      );
      timelineHost.replaceChildren(
        renderClipTimelineStrip({
          durationSec: dur,
          currentTimeSec: liveTimeSec,
          blocks,
          onSelectClip: (ci) => selectClipRow(ci, { seekToStart: true }),
          onSeekTo: (sec) => {
            try { mediaEl.currentTime = Math.max(0, sec); } catch { /* ignore */ }
            liveTimeSec = Math.max(0, sec);
            updatePlayheadUi();
          },
        }),
      );
    } else {
      timelineHost.replaceChildren();
    }

    // Active clip mistake-proof summary chip bar
    const isHardInvalid = !chk.valid && !chk.unmarked;
    const summaryBox = el('div', {
      class: `yt-picker-summary${isHardInvalid ? ' is-invalid' : ''}`,
      'data-local-clip-summary': '1',
      'data-clip-valid': chk.valid ? '1' : '0',
      ...(chk.unmarked ? { 'data-clip-unmarked': '1' } : {}),
    });
    if (chk.unmarked) {
      summaryBox.append(
        el('div', { class: 'yt-mark-chips' },
          el('strong', null, `Clip #${idx + 1}:`),
          el('span', { class: 'yt-clip-unmarked-pill' }, 'Not marked yet'),
          el('span', { class: 'muted' }, 'Pause above and click Mark Start Here / Mark End Here (or switch to Whole file below).'),
        ),
      );
    } else if (!chk.valid) {
      summaryBox.append(
        el('div', null, `⚠ Clip #${idx + 1}: ${chk.error}`),
        el('div', { class: 'yt-mark-chips' },
          row.startText?.trim() && el('span', { class: 'yt-mark-chip' },
            `Start: ${row.startText}`,
            el('button', {
              type: 'button', class: 'yt-mark-chip-x', 'aria-label': 'Unmark Start', 'data-local-clear-start': '1',
              'data-tip': 'Unmark/clear this Start timestamp immediately.',
              onclick: () => { pushUndoSnapshot(`Clear Clip #${idx + 1} Start`); unmarkClipEndpoint(row, 'start'); refreshAllInPlace(true); },
            }, '✕'),
          ),
          row.endText?.trim() && el('span', { class: 'yt-mark-chip' },
            `End: ${row.endText}`,
            el('button', {
              type: 'button', class: 'yt-mark-chip-x', 'aria-label': 'Unmark End', 'data-local-clear-end': '1',
              'data-tip': 'Unmark/clear this End timestamp immediately.',
              onclick: () => { pushUndoSnapshot(`Clear Clip #${idx + 1} End`); unmarkClipEndpoint(row, 'end'); refreshAllInPlace(true); },
            }, '✕'),
          ),
          el('button', {
            type: 'button', class: 'btn sm', 'data-local-fix-clear-end': '1',
            'data-tip': 'Clear the earlier End time so you can keep playing forward and mark a later End.',
            onclick: () => { pushUndoSnapshot(`Clear Clip #${idx + 1} End`); unmarkClipEndpoint(row, 'end'); ctx.toast('Cleared End — keep playing to mark a later End!', 'info'); refreshAllInPlace(true); },
          }, '✕ Clear End'),
          chk.canSwap && el('button', {
            type: 'button', class: 'btn sm primary', 'data-local-fix-swap': '1',
            'data-tip': `Swap Start & End cleanly so this clip runs ${row.endText} → ${row.startText}.`,
            onclick: () => { pushUndoSnapshot(`Swap Clip #${idx + 1} Start ↔ End`); swapClipEndpoints(row); ctx.toast(`Swapped Clip #${idx + 1} to ${row.startText} → ${row.endText}!`, 'ok'); refreshAllInPlace(true); },
          }, `⇄ Swap (${row.endText} → ${row.startText})`),
        ),
      );
    } else if (row.mode === 'range') {
      summaryBox.append(
        el('div', { class: 'yt-mark-chips' },
          el('strong', null, `Clip #${idx + 1}:`),
          row.startText?.trim()
            ? el('span', { class: 'yt-mark-chip' },
                `Start: ${row.startText}`,
                el('button', {
                  type: 'button', class: 'yt-mark-chip-x', 'aria-label': 'Unmark Start', 'data-local-clear-start': '1',
                  'data-tip': 'Unmark/clear this Start timestamp (keeps End, or reverts to Whole file if End is also cleared).',
                  onclick: () => { pushUndoSnapshot(`Unmark Clip #${idx + 1} Start`); unmarkClipEndpoint(row, 'start'); refreshAllInPlace(true); },
                }, '✕'),
              )
            : el('span', { class: 'muted' }, 'Start: 0:00 (beginning)'),
          el('span', null, '→'),
          row.endText?.trim()
            ? el('span', { class: 'yt-mark-chip' },
                `End: ${row.endText}`,
                el('button', {
                  type: 'button', class: 'yt-mark-chip-x', 'aria-label': 'Unmark End', 'data-local-clear-end': '1',
                  'data-tip': 'Unmark/clear this End timestamp (keeps Start, or reverts to Whole file if Start is also cleared).',
                  onclick: () => { pushUndoSnapshot(`Unmark Clip #${idx + 1} End`); unmarkClipEndpoint(row, 'end'); refreshAllInPlace(true); },
                }, '✕'),
              )
            : el('span', { class: 'muted' }, 'End: end of file'),
          chk.durationSec !== null && el('span', { class: 'badge ok' }, `Length: ${fmtMinSec(chk.durationSec)}`),
        ),
      );
    } else if (row.mode === 'from-start') {
      summaryBox.append(el('div', null, `Clip #${idx + 1}: First ${row.firstSeconds || 60} seconds from start`));
    } else {
      summaryBox.append(el('div', null, `Clip #${idx + 1}: Whole file (play above and click Mark Start / Mark End / ✂ Split Here anytime!)`));
    }
    activeSummaryHost.replaceChildren(summaryBox);
  };

  const refreshClipListHeaderDom = () => {
    const liveClips = ensureLocalClips();
    const stats = computeClipListStats(liveClips, (c) => c.file, (f) => getKnownDur(f));
    const totalLbl = stats.totalDurationSec > 0
      ? `${stats.hasUnknownDuration ? '~' : ''}${fmtMinSec(stats.totalDurationSec)}${stats.hasUnknownDuration ? '+' : ''}`
      : (stats.hasUnknownDuration ? 'Full file' : '0:00');
    const outLabel = opts.outputFileLabel || (item.kind === 'mp4' ? '1 MP4' : '1 MP3');
    const countLabel = liveClips.length === 0
      ? `Clip List (0 clips → Output: ${outLabel})`
      : liveClips.length >= 2
        ? `Clip List (${liveClips.length} clips → Joins into 1 file: ${outLabel})`
        : `Clip List (1 clip → Output: ${outLabel})`;

    miniSeqRefs = null;
    let seqReviewControl: HTMLElement | null = null;
    if (liveClips.length >= 2) {
      if (mediaKind === 'audio') {
        const entries: Array<{ row: LocalClipRow; idx: number; startSec: number; endSec: number | null; durSec: number; offsetSec: number }> = [];
        let acc = 0;
        liveClips.forEach((r, idx) => {
          const w = getClipWindow(r);
          entries.push({ row: r, idx, startSec: w.startSec, endSec: w.endSec, durSec: w.durSec, offsetSec: acc });
          acc += w.durSec;
        });
        const checkAllSeqValid = (): boolean => {
          const cur = ensureLocalClips();
          for (let i = 0; i < cur.length; i++) {
            const c = validateYouTubeClip(cur[i]);
            if (!c.valid) {
              ctx.toast(
                c.unmarked
                  ? `Clip #${i + 1} has no Start or End marked yet — mark its times above, switch it to Whole file, or remove it.`
                  : `Fix Clip #${i + 1} first: ${c.error}`,
                'err',
              );
              return false;
            }
          }
          return true;
        };
        const seqPlayBtn = el('button', {
          type: 'button',
          class: 'btn sm ok',
          'data-local-preview-seq': '1',
          'data-tip': `Review all ${liveClips.length} audio clips back-to-back in this independent mini player (your main player stays parked where you left it!).`,
          onclick: () => {
            if (!checkAllSeqValid()) return;
            if (miniMode === 'sequence' && miniPlaying) {
              pauseMiniAudio(false);
            } else if (miniMode === 'sequence' && !miniPlaying && miniSeqRefs) {
              const curE = miniSeqRefs.entries[miniSeqIdx];
              const curRel = curE ? (miniRowRelSec.get(`seq:${curE.row.id}`) ?? 0) : 0;
              startMiniSequenceAt(miniSeqIdx, curRel, true);
            } else {
              startMiniSequenceAt(0, 0, true);
            }
          },
        }, `▶ Review All ${liveClips.length} Clips`) as HTMLButtonElement;
        const seqRestartBtn = el('button', {
          type: 'button',
          class: 'btn sm',
          'data-local-seq-restart': '1',
          'data-tip': 'Restart the whole Clip List sequence from Clip #1 Start.',
          onclick: () => { if (!checkAllSeqValid()) return; startMiniSequenceAt(0, 0, true); },
        }, '⏮');
        const seqSlider = el('input', {
          type: 'range',
          min: '0',
          max: String(Math.max(0.5, acc)),
          step: '0.25',
          value: '0',
          class: 'clip-mini-slider',
          'data-local-seq-slider': '1',
          'aria-label': 'Clip list sequence review position',
          'data-tip': 'Drag to jump anywhere across the whole audio Clip List sequence without moving the main big player.',
          oninput: (e: Event) => {
            const target = Number((e.target as HTMLInputElement).value) || 0;
            const foundIdx = entries.findIndex((en) => target < en.offsetSec + en.durSec);
            const useIdx = foundIdx >= 0 ? foundIdx : Math.max(0, entries.length - 1);
            const en = entries[useIdx];
            if (!en) return;
            startMiniSequenceAt(useIdx, Math.max(0, target - en.offsetSec), miniPlaying);
          },
        }) as HTMLInputElement;
        const seqClock = el('span', { class: 'clip-mini-clock', 'data-local-seq-clock': '1' }, `0:00 / ${formatClipClock(acc)}`);
        const seqWrap = el('div', { class: 'clip-mini-audio is-seq', 'data-local-seq-bar': '1' },
          seqPlayBtn, seqRestartBtn, seqSlider, seqClock,
        );
        miniSeqRefs = { wrap: seqWrap, playBtn: seqPlayBtn, slider: seqSlider, clock: seqClock, entries, totalSec: acc };
        seqReviewControl = seqWrap;
      } else {
        seqReviewControl = el('button', {
          type: 'button',
          class: 'btn sm ok',
          'data-local-preview-seq': '1',
          'data-tip': `Open the floating bottom-right mini video player to watch all ${liveClips.length} clips back-to-back (your main working video player stays untouched!).`,
          onclick: () => openLocalVideoPip('sequence', 0),
        }, `▶ Review All ${liveClips.length} Clips`);
      }
    }

    const nodes: HTMLElement[] = [
      el('div', { class: 'clip-list-header', 'data-local-clip-stats': '1' },
        el('div', { class: 'row', style: 'gap:8px' },
          el('strong', { 'data-local-clip-count': String(liveClips.length) }, countLabel),
          el('span', { class: `badge ${stats.hasInvalid ? 'warn' : 'ok'}`, 'data-local-total-dur': '1' }, `Total: ${totalLbl}`),
        ),
        el('div', { class: 'row', style: 'gap:6px' },
          seqReviewControl,
          liveClips.length <= 1 && el('button', {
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
      ),
    ];
    if (stats.overlaps.length > 0) {
      const ov = stats.overlaps[0];
      const extra = stats.overlaps.length > 1 ? ` (+${stats.overlaps.length - 1} more)` : '';
      const ovDur = ov.overlapSec ? ` by ${ov.overlapSec}s` : '';
      nodes.push(
        el('div', { class: 'clip-overlap-whisper', 'data-local-overlap-whisper': '1' },
          `Note: Clip #${ov.clipBIdx + 1} overlaps Clip #${ov.clipAIdx + 1}${ovDur} (same file) — intentional repeat, or tweak the times below?${extra}`,
        ),
      );
    }
    clipListHeaderHost.replaceChildren(...nodes);
    syncMiniAudioDom();
  };

  const syncActiveClipHighlightDom = () => {
    const liveClips = ensureLocalClips();
    const curActiveId = localActiveClipId.get(item.id) || liveClips[0]?.id || '';
    clipListHost.querySelectorAll<HTMLElement>('[data-local-clip-id]').forEach((elRow) => {
      const on = elRow.dataset.localClipId === curActiveId;
      elRow.classList.toggle('is-active', on);
      const badge = elRow.querySelector<HTMLElement>('[data-clip-active-pill]');
      if (badge) badge.style.display = on ? '' : 'none';
    });
  };

  const selectClipRow = (cIdx: number, opts?: { seekToStart?: boolean }) => {
    const liveClips = ensureLocalClips();
    const row = liveClips[cIdx];
    if (!row) return;
    const alreadyActive = localActiveClipId.get(item.id) === row.id;
    const fileChanged = row.file !== activeFile;
    localActiveClipId.set(item.id, row.id);
    if (fileChanged || opts?.seekToStart) {
      const chk = validateYouTubeClip(row);
      const targetSeek = row.mode === 'range' && chk.startSec !== null ? chk.startSec : null;
      loadFileIntoPlayer(row.file, targetSeek, false);
    }
    if (!alreadyActive || fileChanged || opts?.seekToStart) {
      syncActiveClipHighlightDom();
      refreshPlayerUi();
    }
  };

  const addClipFromSameFile = (mode: 'range' | 'whole' = 'range') => {
    const live = getLiveItem();
    const liveClips = ensureLocalClips();
    const activeIdx = getActiveIdx();
    const activeRow = activeIdx >= 0 ? liveClips[activeIdx] : liveClips[0];
    const targetFile = activeRow?.file || activeFile || getPrimaryLocalFile();
    if (!targetFile) return;
    pushUndoSnapshot(mode === 'whole' ? 'Use Whole File' : 'Add Another Clip');
    const newRow = makeLocalClipRow(`${live.id}_lc${Date.now().toString(36).slice(-4)}`, {
      file: targetFile,
      mode,
      startText: '',
      endText: '',
    });
    liveClips.push(newRow);
    syncLegacyLocalFieldsFromClips(live);
    localActiveClipId.set(item.id, newRow.id);
    syncBannerIfUpgraded();
    ctx.toast(
      mode === 'whole'
        ? `Added Whole File ("${targetFile}") as Clip #${liveClips.length}!`
        : `Added Clip #${liveClips.length} (Active) — pause above and click Mark Start Here / Mark End Here!`,
      'ok',
    );
    refreshAllInPlace(true);
  };

  const addClipFromAnotherFile = async () => {
    try {
      const res = await ctx.bridge.importMultipleMediaForItem(dir, item.id, mediaKind);
      if (!res) return;
      ctx.loaded = res.state;
      const updated = ctx.loaded.project.items.find((x) => x.id === item.id);
      const lastClip = updated?.localClips?.[updated.localClips.length - 1];
      if (lastClip) localActiveClipId.set(item.id, lastClip.id);
      ctx.toast(`Added ${res.copiedFiles.length} clip${res.copiedFiles.length === 1 ? '' : 's'} from your PC!`, 'ok');
      ctx.render();
    } catch (e: any) {
      ctx.toast(e?.message || `Could not add ${pickLabel.toLowerCase()} file.`, 'err');
    }
  };

  setStartBtn.onclick = () => {
    const live = getLiveItem();
    const liveClips = ensureLocalClips();
    const idx = getActiveIdx();
    const row = liveClips[idx];
    if (!row) return;
    const lbl = formatClipClock(liveTimeSec);
    if (row.mode === 'range' && (row.startText || '').trim() === lbl) {
      pushUndoSnapshot(`Unmark Clip #${idx + 1} Start (${lbl})`);
      unmarkClipEndpoint(row, 'start');
      ctx.toast(`Unmarked Clip #${idx + 1} Start`, 'info');
    } else {
      pushUndoSnapshot(`Mark Clip #${idx + 1} Start (${lbl})`);
      row.mode = 'range';
      row.startText = lbl;
      const chk = validateYouTubeClip(row);
      if (!chk.valid) ctx.toast(`Clip #${idx + 1}: ${chk.error} — click Clear End or Swap!`, 'err');
      else ctx.toast(`Marked Clip #${idx + 1} Start at ${lbl} — keep playing to pick End!`, 'ok');
    }
    syncLegacyLocalFieldsFromClips(live);
    refreshAllInPlace(true);
  };

  setEndBtn.onclick = () => {
    const live = getLiveItem();
    const liveClips = ensureLocalClips();
    const idx = getActiveIdx();
    const row = liveClips[idx];
    if (!row) return;
    const lbl = formatClipClock(liveTimeSec);
    if (row.mode === 'range' && (row.endText || '').trim() === lbl) {
      pushUndoSnapshot(`Unmark Clip #${idx + 1} End (${lbl})`);
      unmarkClipEndpoint(row, 'end');
      ctx.toast(`Unmarked Clip #${idx + 1} End`, 'info');
    } else {
      pushUndoSnapshot(`Mark Clip #${idx + 1} End (${lbl})`);
      row.mode = 'range';
      row.endText = lbl;
      const chk = validateYouTubeClip(row);
      if (!chk.valid) ctx.toast(`Clip #${idx + 1}: ${chk.error} — click Clear End or Swap!`, 'err');
      else ctx.toast(`Marked Clip #${idx + 1} End at ${lbl}!`, 'ok');
    }
    syncLegacyLocalFieldsFromClips(live);
    refreshAllInPlace(true);
  };

  splitHereBtn.onclick = () => {
    const live = getLiveItem();
    const liveClips = ensureLocalClips();
    const idx = getActiveIdx();
    const row = liveClips[idx];
    if (!row) return;
    const dur = getKnownDur(row.file);
    const res = splitMediaClipAtTime(liveClips, idx, liveTimeSec, dur);
    if (!res.nextClips) {
      ctx.toast(res.error, 'err');
      return;
    }
    pushUndoSnapshot(`Split Clip #${idx + 1} at ${res.splitClock}`);
    live.localClips = res.nextClips;
    syncLegacyLocalFieldsFromClips(live);
    localActiveClipId.set(item.id, res.second.id);
    syncBannerIfUpgraded();
    ctx.toast(`Split Clip #${idx + 1} cleanly at ${res.splitClock} into two back-to-back clips!`, 'ok');
    refreshAllInPlace(true);
  };

  function refreshAllInPlace(shouldSave = true): void {
    refreshPlayerUi();
    refreshClipListHeaderDom();
    refreshClipListDom();
    refreshMultiBarDom();
    opts.onSyncDag();
    if (shouldSave) opts.onMutate(false);
  }

  function refreshClipListDom(): void {
    const live = getLiveItem();
    const liveClips = ensureLocalClips();
    const activeIdx = getActiveIdx();
    const firstFile = liveClips[0]?.file || '';
    const delUndo = localDeletedClipUndo.get(item.id);
    const nodes: HTMLElement[] = [];

    if (delUndo) {
      nodes.push(
        el('div', { class: 'whisper-banner row-between', 'data-local-undo-remove-clip': '1' },
          el('span', null, `Removed Clip #${delUndo.index + 1} (${delUndo.clip.label || delUndo.clip.file}).`),
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-tip': 'Put the deleted clip right back into this segment’s Clip List in its exact original spot.',
            onclick: () => {
              if (delUndo.timer) window.clearTimeout(delUndo.timer);
              localDeletedClipUndo.delete(item.id);
              const insIdx = Math.max(0, Math.min(liveClips.length, delUndo.index));
              liveClips.splice(insIdx, 0, delUndo.clip);
              syncLegacyLocalFieldsFromClips(live);
              localActiveClipId.set(item.id, delUndo.clip.id);
              syncBannerIfUpgraded();
              ctx.toast(`Restored Clip #${insIdx + 1} cleanly!`, 'ok');
              refreshAllInPlace(true);
            },
          }, '↺ Undo Remove Clip'),
        ),
      );
    }

    const listWrap = el('div', { class: 'yt-clip-list', 'data-local-clip-list': '1' });
    miniRowRefs.clear();
    const checkedSet = localCheckedClipIds.get(item.id) || new Set<string>();
    const liveIds = new Set(liveClips.map((c) => c.id));
    for (const oldId of [...checkedSet]) {
      if (!liveIds.has(oldId)) checkedSet.delete(oldId);
    }
    localCheckedClipIds.set(item.id, checkedSet);

    liveClips.forEach((row, cIdx) => {
      const isActive = cIdx === activeIdx;
      const isSeqNow = seqPlayingIdx === cIdx;
      const initChk = validateYouTubeClip(row);
      const isSameFile = cIdx > 0 && row.file === firstFile;

      const isRowHardInvalid = !initChk.valid && !initChk.unmarked;
      const rowEl = el('div', {
        class: `yt-clip-row${isActive ? ' is-active' : ''}${isRowHardInvalid ? ' is-invalid' : ''}${isSeqNow ? ' is-seq-playing' : ''}`,
        'data-local-clip-row': String(cIdx),
        'data-local-clip-id': row.id,
        onclick: (e: MouseEvent) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('[data-local-clip-cb],[data-local-clip-remove],[data-local-clip-up],[data-local-clip-down],[data-local-clip-dup],[data-local-review-clip],.clip-mini-audio')) {
            return;
          }
          selectClipRow(cIdx);
        },
      });

      const rowDurHost = el('span', {
        class: initChk.unmarked ? 'yt-clip-unmarked-pill' : 'badge ok',
        style: (initChk.valid && initChk.durationSec !== null) || initChk.unmarked ? '' : 'display:none',
        ...(initChk.unmarked ? { 'data-local-row-unmarked': String(cIdx) } : {}),
      }, initChk.unmarked ? 'Not marked yet' : (initChk.durationSec !== null ? fmtMinSec(initChk.durationSec) : ''));
      const rowInvalidHost = el('div');

      const syncRowValidityInPlace = () => {
        const chk = validateYouTubeClip(row);
        rowEl.classList.toggle('is-invalid', !chk.valid && !chk.unmarked);
        if (chk.unmarked) {
          rowDurHost.className = 'yt-clip-unmarked-pill';
          rowDurHost.style.display = '';
          rowDurHost.textContent = 'Not marked yet';
          rowDurHost.setAttribute('data-local-row-unmarked', String(cIdx));
        } else if (chk.valid && chk.durationSec !== null) {
          rowDurHost.className = 'badge ok';
          rowDurHost.style.display = '';
          rowDurHost.textContent = fmtMinSec(chk.durationSec);
          rowDurHost.removeAttribute('data-local-row-unmarked');
        } else {
          rowDurHost.style.display = 'none';
          rowDurHost.removeAttribute('data-local-row-unmarked');
        }
        if (!chk.valid && !chk.unmarked) {
          rowInvalidHost.replaceChildren(
            el('div', { class: 'yt-picker-summary is-invalid', 'data-local-row-invalid': String(cIdx) },
              el('div', { class: 'row-between', style: 'gap:8px' },
                el('span', null, `⚠ ${chk.error}`),
                el('div', { class: 'row', style: 'gap:6px' },
                  el('button', {
                    type: 'button', class: 'btn sm',
                    'data-tip': 'Clear End time on this clip so you can pick a later End.',
                    onclick: () => { pushUndoSnapshot(`Clear Clip #${cIdx + 1} End`); unmarkClipEndpoint(row, 'end'); refreshAllInPlace(true); },
                  }, '✕ Clear End'),
                  chk.canSwap && el('button', {
                    type: 'button', class: 'btn sm primary',
                    'data-tip': `Swap Start & End cleanly to ${row.endText} → ${row.startText}.`,
                    onclick: () => { pushUndoSnapshot(`Swap Clip #${cIdx + 1}`); swapClipEndpoints(row); refreshAllInPlace(true); },
                  }, `⇄ Swap (${row.endText} → ${row.startText})`),
                ),
              ),
            ),
          );
        } else {
          rowInvalidHost.replaceChildren();
        }
      };
      syncRowValidityInPlace();

      const modeSel = el('select', {
        class: 'select',
        'data-local-clip-mode': String(cIdx),
        'data-tip': 'Choose whether this clip uses the whole file, first N seconds, or a specific Start → End time range.',
        onfocus: () => selectClipRow(cIdx),
        onchange: (e: Event) => {
          pushUndoSnapshot(`Change Clip #${cIdx + 1} mode`);
          row.mode = (e.target as HTMLSelectElement).value as ClipMode;
          localActiveClipId.set(item.id, row.id);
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
        'data-local-clip-start': String(cIdx),
        'data-tip': 'Start timestamp for this clip (e.g. 0:15 or 1:10). Leave blank to start from 0:00.',
        onfocus: () => selectClipRow(cIdx),
        oninput: (e: Event) => {
          row.startText = (e.target as HTMLInputElement).value;
          row.mode = 'range';
          selectClipRow(cIdx);
          syncRowValidityInPlace();
          refreshPlayerUi();
          refreshClipListHeaderDom();
          opts.onSyncDag();
          opts.onMutate(false);
        },
      }) as HTMLInputElement;

      const endIn = el('input', {
        class: 'input',
        style: 'width:98px;padding:6px 9px',
        placeholder: 'End',
        value: row.endText || '',
        'data-local-clip-end': String(cIdx),
        'data-tip': 'End timestamp for this clip (e.g. 2:45). Leave blank to play to the end of the file.',
        onfocus: () => selectClipRow(cIdx),
        oninput: (e: Event) => {
          row.endText = (e.target as HTMLInputElement).value;
          row.mode = 'range';
          selectClipRow(cIdx);
          syncRowValidityInPlace();
          refreshPlayerUi();
          refreshClipListHeaderDom();
          opts.onSyncDag();
          opts.onMutate(false);
        },
      }) as HTMLInputElement;

      const rangeControls = row.mode === 'range'
        ? el('div', { class: 'row', style: 'gap:6px' },
            el('label', { class: 'row', style: 'gap:5px' }, 'Start:', startIn),
            row.startText?.trim() && el('button', {
              type: 'button', class: 'yt-mark-chip-x', 'aria-label': `Clear Clip ${cIdx + 1} Start`,
              'data-local-row-clear-start': String(cIdx),
              'data-tip': `Unmark/clear Clip #${cIdx + 1} Start timestamp.`,
              onclick: () => { pushUndoSnapshot(`Unmark Clip #${cIdx + 1} Start`); unmarkClipEndpoint(row, 'start'); refreshAllInPlace(true); },
            }, '✕'),
            el('label', { class: 'row', style: 'gap:5px' }, 'End:', endIn),
            row.endText?.trim() && el('button', {
              type: 'button', class: 'yt-mark-chip-x', 'aria-label': `Clear Clip ${cIdx + 1} End`,
              'data-local-row-clear-end': String(cIdx),
              'data-tip': `Unmark/clear Clip #${cIdx + 1} End timestamp.`,
              onclick: () => { pushUndoSnapshot(`Unmark Clip #${cIdx + 1} End`); unmarkClipEndpoint(row, 'end'); refreshAllInPlace(true); },
            }, '✕'),
            rowDurHost,
          )
        : row.mode === 'from-start'
          ? el('label', { class: 'row', style: 'gap:6px' },
              'Seconds:',
              el('input', {
                class: 'input', type: 'number', min: 1, max: 7200, style: 'width:98px;padding:6px 9px', value: row.firstSeconds,
                'data-tip': 'How many seconds from the beginning of this file to include.',
                oninput: (e: Event) => {
                  row.firstSeconds = Math.max(1, Number((e.target as HTMLInputElement).value) || 60);
                  refreshPlayerUi();
                  refreshClipListHeaderDom();
                  opts.onSyncDag();
                  opts.onMutate(false);
                },
              }),
            )
          : el('span', { class: 'muted', style: 'font-size:0.88em' }, `Full file (${row.file})`);

      const clipLabelIn = liveClips.length > 1
        ? el('input', {
            class: 'input',
            style: 'max-width:210px;min-width:130px;flex:0 1 190px;padding:5px 9px;font-size:0.92em',
            placeholder: `Label (e.g. Part ${cIdx + 1})`,
            'data-local-clip-label': String(cIdx),
            'data-tip': 'Optional short title for this clip — used automatically as the segment name if you split into separate numbered segments.',
            value: row.label || '',
            onfocus: () => selectClipRow(cIdx),
            oninput: (e: Event) => {
              row.label = (e.target as HTMLInputElement).value;
              opts.onSyncDag();
              opts.onMutate(false);
            },
          })
        : null;

      // Build inline Per-Clip Mini Audio Player for Local Audio, or Floating PiP "▶ Review" button for Local Video!
      let inlineMiniAudio: HTMLElement | null = null;
      if (mediaKind === 'audio') {
        const win0 = getClipWindow(row);
        const rel0 = Math.max(0, Math.min(win0.durSec, miniRowRelSec.get(row.id) ?? 0));
        const mPlayBtn = el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-local-mini-play': String(cIdx),
          'data-tip': `Play or pause ONLY Clip #${cIdx + 1} (${formatClipClock(win0.startSec)} → ${win0.endSec !== null ? formatClipClock(win0.endSec) : 'End'}) right here without moving your main player above!`,
          onclick: () => startMiniClip(cIdx, false),
        }, miniMode === 'clip' && miniClipId === row.id && miniPlaying ? '⏸' : '▶') as HTMLButtonElement;
        const mRestartBtn = el('button', {
          type: 'button',
          class: 'btn sm',
          'data-local-mini-restart': String(cIdx),
          'data-tip': `Jump straight back to Clip #${cIdx + 1}’s Start and play ONLY this clip (your main player stays untouched!).`,
          onclick: () => startMiniClip(cIdx, true),
        }, '⏮');
        const mSlider = el('input', {
          type: 'range',
          min: '0',
          max: String(win0.durSec),
          step: '0.25',
          value: String(rel0),
          class: 'clip-mini-slider',
          'data-local-mini-slider': String(cIdx),
          'aria-label': `Clip ${cIdx + 1} mini player position`,
          'data-tip': `Scrub anywhere strictly inside Clip #${cIdx + 1}’s Start → End window without touching the main player.`,
          oninput: (e: Event) => {
            const nextRel = Number((e.target as HTMLInputElement).value) || 0;
            miniRowRelSec.set(row.id, nextRel);
            const curWin = getClipWindow(row);
            if (miniMode === 'clip' && miniClipId === row.id && miniAudioEl) {
              try { miniAudioEl.currentTime = curWin.startSec + nextRel; } catch { /* ignore */ }
            }
            syncMiniAudioDom();
          },
        }) as HTMLInputElement;
        const mClock = el('span', { class: 'clip-mini-clock', 'data-local-mini-clock': String(cIdx) },
          `${formatClipClock(rel0)} / ${formatClipClock(win0.durSec)}`,
        );
        const mWrap = el('div', {
          class: `clip-mini-audio${miniMode === 'clip' && miniClipId === row.id && miniPlaying ? ' is-playing' : ''}`,
          'data-local-mini-player': String(cIdx),
        }, mPlayBtn, mRestartBtn, mSlider, mClock);
        miniRowRefs.set(row.id, { wrap: mWrap, playBtn: mPlayBtn, slider: mSlider, clock: mClock, row });
        inlineMiniAudio = mWrap;
      }

      rowEl.append(
        el('div', { class: 'row-between', style: 'gap:8px' },
          el('div', { class: 'row', style: 'gap:8px;flex:1;min-width:0' },
            liveClips.length >= 2 && el('input', {
              type: 'checkbox',
              checked: checkedSet.has(row.id),
              'aria-label': `Select Clip #${cIdx + 1} to extract into its own separate segment`,
              'data-local-clip-cb': String(cIdx),
              'data-tip': `Tick Clip #${cIdx + 1} to spin ONLY checked clips out into separate numbered segments below while keeping unchecked clips right here in this segment.`,
              onchange: (e: Event) => {
                if ((e.target as HTMLInputElement).checked) checkedSet.add(row.id);
                else checkedSet.delete(row.id);
                refreshMultiBarDom();
              },
            }),
            el('button', {
              type: 'button',
              class: 'yt-clip-num-btn',
              'data-local-select-clip': String(cIdx),
              'data-tip': `Make Clip #${cIdx + 1} the active clip for Mark Start Here / Mark End Here above (you can also click anywhere on this clip card!).`,
              onclick: () => selectClipRow(cIdx),
            }, `#${cIdx + 1}`),
            el('span', {
              class: 'yt-clip-active-pill',
              'data-clip-active-pill': String(cIdx),
              style: isActive ? '' : 'display:none',
            }, '● Active'),
            el('span', { class: 'yt-clip-src-pill' }, isSameFile ? 'Same file as Clip #1' : row.file),
            clipLabelIn,
          ),
          el('div', { class: 'row', style: 'gap:5px' },
            mediaKind === 'video' && el('button', {
              type: 'button',
              class: 'btn sm ok',
              'data-local-review-clip': String(cIdx),
              'data-tip': `Open Clip #${cIdx + 1} in an independent floating bottom-right mini video player (Start → End) without moving your main big video player!`,
              onclick: () => openLocalVideoPip('single', cIdx),
            }, '▶ Review'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-local-clip-dup': String(cIdx),
              'data-tip': `Make a quick copy of Clip #${cIdx + 1} right below it so you can repeat a phrase or tweak another excerpt from the same file.`,
              onclick: () => {
                const res = duplicateMediaClip(liveClips, cIdx);
                if (!res) return;
                pushUndoSnapshot(`Duplicate Clip #${cIdx + 1}`);
                live.localClips = res.nextClips;
                syncLegacyLocalFieldsFromClips(live);
                localActiveClipId.set(item.id, res.inserted.id);
                syncBannerIfUpgraded();
                ctx.toast(`Duplicated Clip #${cIdx + 1} as Clip #${res.insertedIndex + 1}!`, 'ok');
                refreshAllInPlace(true);
              },
            }, '⧉'),
            liveClips.length > 1 && el('button', {
              type: 'button',
              class: 'btn sm',
              disabled: cIdx === 0,
              'data-local-clip-up': String(cIdx),
              'data-tip': `Move Clip #${cIdx + 1} earlier in this segment’s playback order (updates the Super Makefile DAG automatically!).`,
              onclick: () => {
                const activeBefore = localActiveClipId.get(item.id);
                live.localClips = reorderLocalClips(liveClips, cIdx, cIdx - 1);
                syncLegacyLocalFieldsFromClips(live);
                if (activeBefore) localActiveClipId.set(item.id, activeBefore);
                ctx.toast(`Moved Clip #${cIdx + 1} up to #${cIdx}`, 'info');
                refreshAllInPlace(true);
              },
            }, '↑'),
            liveClips.length > 1 && el('button', {
              type: 'button',
              class: 'btn sm',
              disabled: cIdx === liveClips.length - 1,
              'data-local-clip-down': String(cIdx),
              'data-tip': `Move Clip #${cIdx + 1} later in this segment’s playback order (updates the Super Makefile DAG automatically!).`,
              onclick: () => {
                const activeBefore = localActiveClipId.get(item.id);
                live.localClips = reorderLocalClips(liveClips, cIdx, cIdx + 1);
                syncLegacyLocalFieldsFromClips(live);
                if (activeBefore) localActiveClipId.set(item.id, activeBefore);
                ctx.toast(`Moved Clip #${cIdx + 1} down to #${cIdx + 2}`, 'info');
                refreshAllInPlace(true);
              },
            }, '↓'),
            el('button', {
              type: 'button',
              class: 'btn sm danger',
              'data-local-clip-remove': String(cIdx),
              'data-tip': `Remove Clip #${cIdx + 1} from this segment (keeps your loaded file open, with 1-click Undo Remove Clip!).`,
              onclick: () => {
                const res = removeLocalClip(liveClips, cIdx, true);
                if (!res) return;
                if (miniClipId === res.removed.id) pauseMiniAudio(true);
                const prevUndo = localDeletedClipUndo.get(item.id);
                if (prevUndo?.timer) window.clearTimeout(prevUndo.timer);
                live.localClips = res.nextClips;
                syncLegacyLocalFieldsFromClips(live);
                const timer = window.setTimeout(() => { localDeletedClipUndo.delete(item.id); refreshClipListDom(); }, 15_000);
                localDeletedClipUndo.set(item.id, { clip: res.removed, index: res.removedIndex, timer });
                if (localActiveClipId.get(item.id) === res.removed.id) {
                  const nextActive = live.localClips[Math.min(cIdx, live.localClips.length - 1)];
                  if (nextActive) {
                    localActiveClipId.set(item.id, nextActive.id);
                    loadFileIntoPlayer(nextActive.file, null, false);
                  } else {
                    localActiveClipId.delete(item.id);
                  }
                }
                ctx.toast(`Removed Clip #${cIdx + 1} — click Undo Remove Clip anytime to restore`, 'info');
                refreshAllInPlace(true);
              },
            }, 'Remove Clip'),
          ),
        ),
        el('div', { class: 'row-between', style: 'gap:8px;flex-wrap:wrap' },
          el('div', { class: 'row', style: 'gap:8px' }, modeSel, rangeControls),
          inlineMiniAudio,
        ),
        rowInvalidHost,
      );

      listWrap.append(rowEl);
    });

    if (liveClips.length === 0) {
      nodes.push(
        el('div', { class: 'yt-clip-empty', 'data-local-clip-empty': '1' },
          `No clips added yet for "${activeFile || getPrimaryLocalFile()}". Click "+ Add Clip" below to mark Start & End times, or "+ Use Whole File" to keep the entire track.`,
        ),
      );
    } else {
      nodes.push(listWrap);
    }

    nodes.push(
      el('div', { class: 'row-between', style: 'gap:8px' },
        el('div', { class: 'row', style: 'gap:8px' },
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-local-add-same-clip': '1',
            'data-tip': liveClips.length === 0
              ? `Create Clip #1 (Active) from this ${pickLabel.toLowerCase()} file so you can pause above and click Mark Start Here / Mark End Here!`
              : `Add a new blank clip from THIS same ${pickLabel.toLowerCase()} file right into the Clip List — then pause above and click Mark Start Here / Mark End Here!`,
            onclick: () => addClipFromSameFile('range'),
          }, liveClips.length === 0 ? '+ Add Clip' : '+ Add Another Clip'),
          liveClips.length === 0 && el('button', {
            type: 'button',
            class: 'btn sm',
            'data-local-use-whole': '1',
            'data-tip': `Add the entire ${pickLabel.toLowerCase()} file as Clip #1 in one click (no trimming needed).`,
            onclick: () => addClipFromSameFile('whole'),
          }, '+ Use Whole File'),
          isMultiSourceType && el('button', {
            type: 'button',
            class: 'btn sm',
            'data-local-add-other-file': '1',
            'data-tip': `Choose one or more OTHER ${isAudioPick ? 'MP3 / WAV / M4A audio' : 'MP4 / MOV / MKV video'} files from your PC to append into this same ordered Clip List.`,
            onclick: () => void addClipFromAnotherFile(),
          }, `+ Add Clip from Another ${pickLabel} File…`),
        ),
        isAudioOutputOrVisual && liveClips.length >= 2
          ? renderAudioJoinSelect(live, (rr) => { opts.onSyncDag(); opts.onMutate(rr); })
          : el('span', { class: 'muted', style: 'font-size:0.88em' }, liveClips.length >= 2 ? 'Reorder clips ↑/↓ anytime — Build Segment stitches them in this exact order.' : 'Click Build Segment at the top whenever ready.'),
      ),
    );

    clipListHost.replaceChildren(...nodes);
    syncMiniAudioDom();
  }

  function refreshMultiBarDom(): void {
    const live = getLiveItem();
    const liveClips = ensureLocalClips();
    if (liveClips.length < 2) {
      multiBarHost.replaceChildren();
      return;
    }
    const splitBetween = localSplitBetweenMode.get(item.id) || 'none';
    const nClips = liveClips.length;
    const checkedSet = localCheckedClipIds.get(item.id) || new Set<string>();
    const validSelectedIds = liveClips.filter((c) => checkedSet.has(c.id)).map((c) => c.id);
    const selCount = validSelectedIds.length;
    const keepCount = nClips - selCount;
    const allChecked = selCount >= nClips;

    const firstFile = liveClips[0]?.file || '';
    const allSameSource = liveClips.every((c) => c.file === firstFile);
    const hasConcertCards = (live.displayCards?.length || 0) > 0;
    const hasPrintableNote = Boolean(live.programNoteHtml && live.programNoteHtml.replace(/<[^>]+>/g, '').trim());
    const copyCardsVal = localCopyCardsChoice.has(item.id) ? Boolean(localCopyCardsChoice.get(item.id)) : allSameSource;
    const copyNotesVal = localCopyNotesChoice.has(item.id) ? Boolean(localCopyNotesChoice.get(item.id)) : false;

    const headline = allChecked
      ? el('span', { style: 'font-size:0.94em;color:#8f1d14', 'data-local-all-checked-warn': '1' },
          el('strong', null, `All ${nClips} clips are checked. `),
          `Leave at least 1 clip unchecked to stay in this segment — or click Clear Selection to Split All ${nClips} into separate segments.`,
        )
      : selCount > 0
        ? el('span', { style: 'font-size:0.94em' },
            el('strong', null, `${selCount} of ${nClips} clip${selCount === 1 ? '' : 's'} checked: `),
            `extract ${selCount === 1 ? 'it' : 'them'} into separate numbered segment${selCount === 1 ? '' : 's'} below while keeping the ${keepCount} unchecked clip${keepCount === 1 ? '' : 's'} right here!`,
          )
        : el('span', { style: 'font-size:0.94em' },
            el('strong', null, `Or make separate numbered files (01_, 02_, 03_…): `),
            `Build Segment above joins all ${nClips} clips into 1 file — or tick specific checkboxes to extract only those clips into separate segments below:`,
          );

    const primaryLabel = selCount > 0 && !allChecked
      ? `Extract ${selCount} Selected into Separate Segment${selCount === 1 ? '' : 's'} (Keep ${keepCount} Here)`
      : `Split All ${nClips} into Separate Segments`;
    const buildLabel = selCount > 0 && !allChecked
      ? `Extract & Build All Affected (${selCount} New + Original)`
      : `Split & Build All ${nClips}`;

    const spilloverRow = (hasConcertCards || hasPrintableNote)
      ? el('div', { class: 'row', style: 'gap:14px;font-size:0.9em' },
          hasConcertCards && el('label', {
            class: 'row', style: 'cursor:pointer;gap:6px',
            'data-tip': 'Copy this segment’s live Concert Cards (on-screen slides) onto each newly created segment (checked automatically when all clips come from the same file!).',
          },
            el('input', {
              type: 'checkbox',
              checked: copyCardsVal,
              'data-local-copy-cards': '1',
              onchange: (e: Event) => { localCopyCardsChoice.set(item.id, (e.target as HTMLInputElement).checked); },
            }),
            'Copy Concert Cards to new segments',
          ),
          hasPrintableNote && el('label', {
            class: 'row', style: 'cursor:pointer;gap:6px',
            'data-tip': 'Optionally copy this segment’s Printable Note Card (booklet write-up) onto each newly created segment as a starting template (off by default so printed booklets stay concise).',
          },
            el('input', {
              type: 'checkbox',
              checked: copyNotesVal,
              'data-local-copy-notes': '1',
              onchange: (e: Event) => { localCopyNotesChoice.set(item.id, (e.target as HTMLInputElement).checked); },
            }),
            'Copy Printable Note Cards to new segments',
          ),
        )
      : null;

    const triggerSplit = (andBuild: boolean) => {
      const ids = selCount > 0 ? [...validSelectedIds] : undefined;
      const curCopyCards = hasConcertCards
        ? (localCopyCardsChoice.has(item.id) ? Boolean(localCopyCardsChoice.get(item.id)) : allSameSource)
        : false;
      const curCopyNotes = hasPrintableNote ? Boolean(localCopyNotesChoice.get(item.id)) : false;
      checkedSet.clear();
      void opts.onSplitSegments(localSplitBetweenMode.get(item.id) || 'none', andBuild, {
        selectedClipIds: ids,
        copyConcertCards: curCopyCards,
        copyPrintableNotes: curCopyNotes,
      });
    };

    multiBarHost.replaceChildren(
      el('div', { class: 'multi-clip-bar', 'data-local-multi-clip-bar': '1' },
        el('div', { class: 'row-between', style: 'gap:10px' },
          headline,
          el('label', { class: 'row', style: 'font-size:0.9em;flex-shrink:0', 'data-tip': 'Optionally place a Quiet Pause MP3 or a Concert Auto-Pause between each newly created segment.' },
            'Between clips:',
            el('select', {
              class: 'select',
              'data-local-split-between': '1',
              onchange: (e: Event) => {
                localSplitBetweenMode.set(item.id, (e.target as HTMLSelectElement).value as MultiClipBetweenMode);
              },
            },
              el('option', { value: 'none', selected: splitBetween === 'none' }, 'Insert nothing'),
              el('option', { value: 'pause', selected: splitBetween === 'pause' }, `Quiet Pause (${ctx.settings.defaultPauseSeconds || 5}s MP3)`),
              el('option', { value: 'stop', selected: splitBetween === 'stop' }, 'Concert Auto-Pause'),
            ),
          ),
        ),
        spilloverRow,
        el('div', { class: 'row', style: 'gap:8px' },
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            disabled: allChecked,
            'data-local-split-clips': '1',
            'data-tip': allChecked
              ? 'Leave at least 1 clip unchecked to stay inside this segment, or click Clear Selection to split all clips.'
              : selCount > 0
                ? `Spawn the ${selCount} checked clip${selCount === 1 ? '' : 's'} into separate numbered segments directly below while keeping the ${keepCount} unchecked clip${keepCount === 1 ? '' : 's'} here (with 1-click Undo!).`
                : `Keep Clip #1 in THIS segment and insert Clips #2–#${nClips} as separate editable numbered segments directly below (with 1-click Undo!).`,
            onclick: () => triggerSplit(false),
          }, primaryLabel),
          el('button', {
            type: 'button',
            class: 'btn sm ok',
            disabled: allChecked,
            'data-local-split-build': '1',
            'data-tip': allChecked
              ? 'Leave at least 1 clip unchecked to stay inside this segment, or click Clear Selection to split all clips.'
              : 'Extract/split into separate numbered segments directly below AND immediately build every affected segment cleanly.',
            onclick: () => triggerSplit(true),
          }, buildLabel),
          selCount > 0 && el('button', {
            type: 'button',
            class: 'btn sm',
            'data-local-clear-sel': '1',
            'data-tip': 'Uncheck all clip checkboxes in this segment.',
            onclick: () => {
              checkedSet.clear();
              refreshClipListDom();
              refreshMultiBarDom();
            },
          }, 'Clear Selection'),
        ),
      ),
    );
  }

  // Assemble Main Working Player Box + Clip List (independent per-clip mini players live right in the Clip List below!)
  const playerCard = el('div', { class: 'yt-picker-box', 'data-local-player-box': item.id },
    el('div', { class: 'row-between', style: 'gap:8px' },
      activeBadgeEl,
      el('span', { class: 'muted', style: 'font-size:0.86em' }, mediaKind === 'audio' ? 'Main player stays parked while you review clips below' : 'Main player stays parked while you open floating ▶ Review'),
    ),
    mediaEl,
    timelineHost,
    el('div', { class: 'row', style: 'gap:6px' },
      timeReadout,
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Jump back 5 seconds in this file.', onclick: () => seekBy(-5) }, '−5s'),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Step back 1 second for fine timing.', onclick: () => seekBy(-1) }, '−1s'),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Step forward 1 second for fine timing.', onclick: () => seekBy(1) }, '+1s'),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Jump forward 5 seconds in this file.', onclick: () => seekBy(5) }, '+5s'),
    ),
    el('div', { class: 'row', style: 'gap:6px' }, setStartBtn, setEndBtn, splitHereBtn, undoMarkBtn),
    activeSummaryHost,
  );

  refreshPlayerUi();
  refreshClipListHeaderDom();
  refreshClipListDom();
  refreshMultiBarDom();

  box.append(playerCard, clipListHeaderHost, clipListHost, multiBarHost);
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

  if (src === 'yt-visual') {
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

  const showScenery = src === 'audio-scenery' || (src === 'yt-visual' && ve.ytVisualKind === 'scenery');
  const showVis = src === 'audio-visualizer' || (src === 'yt-visual' && ve.ytVisualKind === 'visualizer');
  const showPortrait = src === 'audio-portrait' || src === 'tts-portrait' || (src === 'yt-visual' && ve.ytVisualKind === 'portrait');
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

  const hideSources = item.combineHideSources !== false;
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

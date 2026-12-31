// Tab 1 ("Audio & Video") — Self-contained numbered segments (01_intro.mp3, 02_Pause_5s.mp3, ...),
// sticky Left Program Order rail with Insert-Between & Move Up/Down, two-stage Makefile input-fingerprint DAG
// with a single consistent Build Segment button per playable segment, Spoken Script Mini Preview Player
// (Play / Pause / From Start + instant zero-wait Build reuse), Record My Own Voice Studio, native YouTube
// clips with Chapters & Playlist checklist picker + Watch & Pick Times player, Colorful On-Screen Display Cards,
// independent Printed Program Booklet Notes, Private Speaking Notes, Already Played Before? whisper badge,
// Pre-Show Check, and Balance Volume Across Whole Show.
import {
  countNarrationWords,
  estimateNarrationSeconds,
  getBuildingBlockSourceIds,
  getEffectiveLocalClips,
  getPrimaryYouTubeUrl,
  getSingleYouTubeClip,
  isCombineSegment,
  isLocalClipSegment,
  isPlayableKind,
  isYouTubeWithChaptersSegment,
  makeClipRow,
  PAUSE_PRESETS,
  richHtmlToNarration,
  supportsOnScreenDisplayCards,
  supportsPrintedBookletNote,
  swapClipEndpoints,
  unmarkClipEndpoint,
  validateItemLocalClips,
  validateItemYouTubeClips,
  validateYouTubeClip,
  type ClipMode,
  type ProgramItem,
  type SoundPreset,
  type VideoLook,
  type VideoResolution,
  type VideoTransition,
  type YtClipRow,
} from '../../../src/lib/program';
import { parseLink } from '../../../src/lib/ytclip';
import { formatPauseSeconds, normalizePauseSeconds } from '../../../src/lib/voices';
import {
  applyPronunciationRules,
  computeJoinedOutputKind,
  computeYouTubeClipFilename,
  createItemOfSegmentType,
  DESKTOP_ACCENT_WARMTHS,
  desktopVoiceById,
  evaluateSegmentBuildStatus,
  explodeYouTubeChaptersOneTime,
  getSegmentTypeId,
  getSegmentTypeMeta,
  getTopologicalBuildOrder,
  seedLegacyBuildHashes,
  SEGMENT_GROUP_META,
  validateYouTubeMetaForSegment,
  type PastShowMatch,
  type SegmentBuildEval,
  type SegmentGroupId,
  type SegmentTypeId,
  type YtVideoMeta,
} from '../../../src/lib/program-desktop';
import { computeContiguousSerialPlan, fmtMinSec, stripHtmlToPlain } from '../../../src/lib/program-notes';
import { renderDisplayCardsSection } from './card-editor';
import { closeClipPipPreview, openClipPipNeedsBuildNotice, openClipPipPreview, type ClipPipNeedsBuildItem, type PipClipEntry } from './clip-pip';
import { createSyncedPaceControl, el, svgIcon, type AppCtx, type TabViewParts } from './app-ctx';
import { hasOpenModal, positionPopoverMenu } from './modals';
import { hideTooltipNow } from './tooltips';
import {
  renderAudioJoinSelect,
  renderBgMusicBedBox,
  renderCombineSegmentsEditor,
  renderCountdownEditor,
  renderLocalMediaClipWorkspace,
  renderPhotoTributeEditor,
  renderSegmentGroupMenu,
  renderSegmentIoBanner,
  renderTitleCurtainEditor,
  renderVideoSwapAudioEditor,
  renderVisualEnhanceControls,
} from './segment-editors';

type FilterMode = 'all' | 'todo' | 'ready';

const DEFAULT_VOICE_SAMPLE = 'Good evening, dear friends. Welcome to our music appreciation gathering.';

// Ephemeral UI state persisted across re-renders within the session
let filterMode: FilterMode = 'all';
let lastRenderedProjectDir = '';
let insertSlotOpen: number | null = null;
let openInsertMenuGroup: SegmentGroupId | null = null;
let undoDeleted: { item: ProgramItem; index: number } | null = null;
let busyItemId: string | null = null;
let audioSaveTimer: number | null = null;
const railJoinSelectedIds = new Set<string>();
const ytMetaCache = new Map<string, YtVideoMeta>();
const ytWorkspaceCollapsed = new Set<string>(); // itemId -> user explicitly collapsed main embedded YouTube player
const ytCheckingUrl = new Map<string, string>(); // itemId -> URL currently being fetched/validated
const ytFallbackStream = new Map<string, string>(); // videoId -> direct mp4 stream URL
const ytChapterChecked = new Map<string, Set<number>>(); // cacheKey -> selected chapter indices (one-time picker)
const ytVideoDurCache = new Map<string, number>(); // videoId -> durationSec from ytMetaCache or player
const ytAutoTitledItems = new Set<string>(); // itemIds whose default title was auto-filled by YouTube meta fetch
const alreadyPlayedCache = new Map<string, PastShowMatch[]>(); // itemId -> matches
const ytLoginNeededItems = new Set<string>();

export function clearRailJoinSelection(): void {
  railJoinSelectedIds.clear();
}

// Spoken Script Mini Preview Player state (survives autosave/re-render; reused in 0ms by Build Segment!)
interface TtsPreviewState {
  itemId: string;
  cacheKey: string;
  blob: Blob;
  url: string;
  audio: HTMLAudioElement;
  durationSec: number;
  isSampleFallback: boolean;
}
let ttsPreview: TtsPreviewState | null = null;
let previewBusyItemId: string | null = null;
let previewAbortCtrl: AbortController | null = null;
let previewAbortItemId: string | null = null;
let previewRefreshTimer: number | null = null;

// Ephemeral microphone recorder state (Record My Own Voice)
let recItemId: string | null = null;
let recStatus: 'idle' | 'recording' | 'paused' | 'recorded' = 'idle';
let recElapsedSec = 0;
let recChunks: Blob[] = [];
let recBlob: Blob | null = null;
let recTakeToken = '';
let recMimeExt = 'webm';
let recPreviewUrl: string | null = null;
let recRecorder: MediaRecorder | null = null;
let recStream: MediaStream | null = null;
let recTimer: number | null = null;
let recAudioCtx: AudioContext | null = null;
let recRaf: number | null = null;
let recErrorMsg = '';

// Ephemeral webcam recorder state (Record Video Message)
let camItemId: string | null = null;
let camStatus: 'idle' | 'recording' | 'paused' | 'recorded' = 'idle';
let camElapsedSec = 0;
let camChunks: Blob[] = [];
let camBlob: Blob | null = null;
let camTakeToken = '';
let camMimeExt = 'webm';
let camPreviewUrl: string | null = null;
let camRecorder: MediaRecorder | null = null;
let camStream: MediaStream | null = null;
let camTimer: number | null = null;
let camErrorMsg = '';

// Single global dismissal binding for + Insert Segment Here bar, its 5 segment-group menus & click-to-edit breath pause popover
let avDismissBound = false;
let latestAvCtx: AppCtx | null = null;
let activePausePopover: HTMLElement | null = null;

const BREATH_PAUSE_PRESETS = [0.2, 0.3, 0.5, 1, 2, 3] as const;

function closePauseChipPopover(): void {
  if (activePausePopover) {
    activePausePopover.remove();
    activePausePopover = null;
    hideTooltipNow();
  }
}

function ensureAvDismissHandlers(): void {
  if (avDismissBound) return;
  avDismissBound = true;

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || hasOpenModal()) return;
    if (activePausePopover) {
      e.preventDefault();
      closePauseChipPopover();
      return;
    }
    let changed = false;
    if (openInsertMenuGroup !== null) { openInsertMenuGroup = null; changed = true; }
    if (insertSlotOpen !== null) { insertSlotOpen = null; changed = true; }
    if (changed) {
      e.preventDefault();
      hideTooltipNow();
      latestAvCtx?.render();
    }
  });

  document.addEventListener('pointerdown', (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (activePausePopover && !target?.closest('[data-pause-popover]') && !target?.closest('.pb-inline-pause')) {
      closePauseChipPopover();
    }
    let changed = false;
    if (openInsertMenuGroup !== null && !target?.closest('[data-insert-group-wrap]')) { openInsertMenuGroup = null; changed = true; }
    if (insertSlotOpen !== null && !target?.closest('[data-insert-slot-open]')) { insertSlotOpen = null; openInsertMenuGroup = null; changed = true; }
    if (changed) {
      hideTooltipNow();
      latestAvCtx?.render();
    }
  }, true);

  window.addEventListener('resize', () => {
    closePauseChipPopover();
    if (openInsertMenuGroup) {
      positionPopoverMenu(
        document.querySelector(`[data-insert-group-pop="${openInsertMenuGroup}"]`) as HTMLElement | null,
        document.querySelector(`[data-insert-group-btn="${openInsertMenuGroup}"]`) as HTMLElement | null,
      );
    }
  });
}

export function stopTtsPreviewAudio(): void {
  if (previewRefreshTimer) { window.clearTimeout(previewRefreshTimer); previewRefreshTimer = null; }
  if (previewAbortCtrl) {
    try { previewAbortCtrl.abort(); } catch { /* ignore */ }
    previewAbortCtrl = null;
    previewAbortItemId = null;
    previewBusyItemId = null;
  }
  if (!ttsPreview) return;
  try {
    ttsPreview.audio.pause();
    ttsPreview.audio.src = '';
  } catch { /* ignore */ }
  try { URL.revokeObjectURL(ttsPreview.url); } catch { /* ignore */ }
  ttsPreview = null;
}

function teardownMicHardware(): void {
  if (recTimer) { window.clearInterval(recTimer); recTimer = null; }
  if (recRaf) { window.cancelAnimationFrame(recRaf); recRaf = null; }
  if (recAudioCtx) { try { void recAudioCtx.close(); } catch { /* ignore */ } recAudioCtx = null; }
  if (recStream) {
    for (const tr of recStream.getTracks()) tr.stop();
    recStream = null;
  }
  recRecorder = null;
}

function resetVoiceRecorder(keepItemId?: string | null): void {
  teardownMicHardware();
  if (recPreviewUrl) { URL.revokeObjectURL(recPreviewUrl); recPreviewUrl = null; }
  recItemId = keepItemId ?? null;
  recStatus = 'idle';
  recElapsedSec = 0;
  recChunks = [];
  recBlob = null;
  recTakeToken = '';
  recErrorMsg = '';
}

function teardownWebcamHardware(): void {
  if (camTimer) { window.clearInterval(camTimer); camTimer = null; }
  if (camStream) {
    for (const tr of camStream.getTracks()) tr.stop();
    camStream = null;
  }
  camRecorder = null;
}

function resetWebcamRecorder(keepItemId?: string | null): void {
  teardownWebcamHardware();
  if (camPreviewUrl) { URL.revokeObjectURL(camPreviewUrl); camPreviewUrl = null; }
  camItemId = keepItemId ?? null;
  camStatus = 'idle';
  camElapsedSec = 0;
  camChunks = [];
  camBlob = null;
  camTakeToken = '';
  camErrorMsg = '';
}

function fmtSecClock(s: number): string {
  const n = Math.max(0, Math.floor(Number(s) || 0));
  const m = Math.floor(n / 60);
  const rem = n % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function createPauseChipElement(seconds: number): HTMLSpanElement {
  const lbl = formatPauseSeconds(seconds);
  const sp = document.createElement('span');
  sp.className = 'pb-inline-pause';
  sp.setAttribute('data-pause', lbl);
  sp.setAttribute('contenteditable', 'false');
  sp.setAttribute('data-tip', `Exact ${lbl}s absolute breath pause (independent of speaking pace) — click to change duration or remove.`);
  sp.textContent = `${lbl}s pause`;
  return sp;
}

function getEffectiveTtsInput(item: ProgramItem, ctx: AppCtx) {
  const rawNarration = richHtmlToNarration(item.ttsHtml);
  const isSampleFallback = !rawNarration.trim();
  const narration = isSampleFallback ? DEFAULT_VOICE_SAMPLE : rawNarration;
  const spokenText = applyPronunciationRules(
    narration,
    ctx.settings.pronunciationRules,
    ctx.settings.pronunciationEnabled,
  );
  const vSpec = desktopVoiceById(item.voiceId) || desktopVoiceById('in_ananya')!;
  const speed = item.speed || 0.96;
  const accentWarmth = item.accentWarmth ?? vSpec.blend?.weight ?? 0.16;
  const cacheKey = `${item.id}|${vSpec.id}|${speed.toFixed(3)}|${accentWarmth.toFixed(3)}|${isSampleFallback ? 'S' : 'F'}|${spokenText}`;
  return { rawNarration, spokenText, isSampleFallback, vSpec, speed, accentWarmth, cacheKey };
}

function syncTtsPreviewDom(item: ProgramItem, ctx: AppCtx): void {
  const bar = document.querySelector(`[data-tts-preview-bar="${item.id}"]`);
  if (!bar) return;
  const playBtn = bar.querySelector('[data-tts-play-btn]') as HTMLButtonElement | null;
  const restartBtn = bar.querySelector('[data-tts-restart-btn]') as HTMLButtonElement | null;
  const scrub = bar.querySelector('[data-tts-scrub]') as HTMLInputElement | null;
  const timeEl = bar.querySelector('[data-tts-time]') as HTMLElement | null;

  const isBusy = previewBusyItemId === item.id || busyItemId === item.id;
  const input = getEffectiveTtsInput(item, ctx);
  const active = ttsPreview && ttsPreview.itemId === item.id && ttsPreview.cacheKey === input.cacheKey ? ttsPreview : null;
  const isPlaying = Boolean(active && !active.audio.paused && !active.audio.ended);

  if (playBtn) {
    playBtn.disabled = isBusy;
    playBtn.className = `btn sm ${isPlaying ? 'primary' : ''}`;
    playBtn.replaceChildren(
      isBusy ? 'Preparing…' : svgIcon(isPlaying ? 'pause' : 'play'),
      isBusy ? '' : (isPlaying ? 'Pause' : 'Play'),
    );
    playBtn.setAttribute(
      'data-tip',
      isPlaying
        ? 'Pause the spoken script preview right here — click Play anytime to continue from this exact spot.'
        : input.isSampleFallback
          ? 'Listen to a quick sample greeting in the chosen voice (once you type your script below, Play reads your entire text box including breath pauses!).'
          : 'Play everything in your text box aloud (including all breath pauses and Pronunciation Helper rules) using the selected voice, accent, and pace.',
    );
  }
  if (restartBtn) {
    restartBtn.disabled = isBusy;
    restartBtn.setAttribute(
      'data-tip',
      'Jump straight back to 0:00 and play your spoken script from the very beginning (instant when already loaded!).',
    );
  }
  if (scrub && timeEl) {
    if (active) {
      const dur = Math.max(0.1, Number.isFinite(active.audio.duration) && active.audio.duration > 0 ? active.audio.duration : active.durationSec);
      const cur = Math.min(dur, Math.max(0, active.audio.currentTime || 0));
      scrub.disabled = false;
      scrub.max = dur.toFixed(2);
      scrub.value = cur.toFixed(2);
      timeEl.textContent = `${fmtSecClock(cur)} / ${fmtSecClock(dur)}`;
    } else {
      scrub.disabled = true;
      scrub.max = '1';
      scrub.value = '0';
      timeEl.textContent = '0:00';
    }
  }
}

export function getPendingMicInfo(): { itemId: string | null; token: string } {
  if (recItemId && recStatus === 'recorded' && recBlob && recTakeToken) {
    return { itemId: recItemId, token: recTakeToken };
  }
  if (camItemId && camStatus === 'recorded' && camBlob && camTakeToken) {
    return { itemId: camItemId, token: camTakeToken };
  }
  return { itemId: null, token: '' };
}

export async function flushPendingAudioSave(ctx: AppCtx): Promise<void> {
  if (audioSaveTimer) { window.clearTimeout(audioSaveTimer); audioSaveTimer = null; }
  if (ctx.loaded) await ctx.saveProjectNow();
}

function getDagEvalForCtx(ctx: AppCtx, it: ProgramItem): SegmentBuildEval {
  const pendingMap = new Map<string, string>();
  if (recItemId && recStatus === 'recorded' && recBlob && recTakeToken) pendingMap.set(recItemId, recTakeToken);
  if (camItemId && camStatus === 'recorded' && camBlob && camTakeToken) pendingMap.set(camItemId, camTakeToken);
  return evaluateSegmentBuildStatus(
    it,
    ctx.loaded?.built[it.id],
    ctx.loaded?.rawBuilt?.[it.id],
    {
      pronunciationEnabled: ctx.settings.pronunciationEnabled,
      pronunciationRules: ctx.settings.pronunciationRules,
      pendingMicTokens: pendingMap,
      pendingMicToken: pendingMap.get(it.id) || '',
    },
    ctx.loaded?.project.items,
    ctx.loaded?.built,
    ctx.loaded?.rawBuilt,
  );
}

function attachPreviewAudioForCtx(
  ctx: AppCtx,
  item: ProgramItem,
  cacheKey: string,
  blob: Blob,
  durationSec: number,
  isSampleFallback: boolean,
): TtsPreviewState {
  stopTtsPreviewAudio();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  const st: TtsPreviewState = { itemId: item.id, cacheKey, blob, url, audio, durationSec, isSampleFallback };
  ttsPreview = st;
  const refresh = () => {
    const live = ctx.loaded?.project.items.find((x) => x.id === item.id) || item;
    syncTtsPreviewDom(live, ctx);
  };
  audio.addEventListener('timeupdate', refresh);
  audio.addEventListener('play', refresh);
  audio.addEventListener('pause', refresh);
  audio.addEventListener('ended', refresh);
  audio.addEventListener('loadedmetadata', refresh);
  return st;
}

/** Updates Ready/Needs Build badges, header Build Segment button, Left Rail, Stale Preview & top Project DAG in-place (zero scroll jump!). */
export function syncBuildStatusDomForCtx(ctx: AppCtx, changedItemId?: string): void {
  const liveProj = ctx.loaded?.project;
  if (!liveProj) return;
  let totalPlayable = 0;
  let readyPlayable = 0;

  for (const it of liveProj.items) {
    const ev = getDagEvalForCtx(ctx, it);
    const ready = ev.status === 'ready';
    const builtInfo = ctx.loaded?.built[it.id];
    if (isPlayableKind(it.kind)) {
      totalPlayable++;
      if (ready) readyPlayable++;
    }

    // 1. Left Rail item badge & subtitle
    const railBadge = document.querySelector(`[data-rail-badge="${it.id}"]`);
    if (railBadge) {
      railBadge.className = `badge ${ready ? 'ok' : 'warn'}`;
      railBadge.textContent = ready ? '✓' : '…';
    }
    const railSub = document.querySelector(`[data-rail-sub="${it.id}"]`);
    if (railSub && isPlayableKind(it.kind)) {
      const sp = getSegmentTypeMeta(it);
      railSub.textContent = ready && builtInfo?.durationSec
        ? `${sp.shortLabel} · ${fmtMinSec(builtInfo.durationSec)}`
        : `${sp.shortLabel} · ${builtInfo ? 'Needs Rebuild' : 'Needs Build'}`;
    }

    // 2. Expanded/collapsed header status badge & unified Build Segment button (always refresh dependent Combine segments too!)
    if (!changedItemId || changedItemId === it.id || isCombineSegment(it)) {
      const statusEl = document.querySelector(`[data-panel-status="${it.id}"]`);
      if (statusEl && isPlayableKind(it.kind)) {
        statusEl.className = `badge ${ready ? 'ok' : 'warn'}`;
        statusEl.textContent = ready
          ? `Ready ✓${builtInfo?.durationSec ? ` · ${fmtMinSec(builtInfo.durationSec)}` : ''}`
          : (builtInfo ? 'Needs Rebuild' : 'Needs Build');
        statusEl.setAttribute('data-tip', ev.reason);
      }
      const buildBtn = document.querySelector(`[data-build-segment-btn="${it.id}"]`) as HTMLButtonElement | null;
      if (buildBtn && isPlayableKind(it.kind)) {
        const isBusy = busyItemId === it.id;
        buildBtn.disabled = isBusy || ready;
        buildBtn.className = `btn sm ${isBusy || ready ? '' : 'ok'}`;
        buildBtn.textContent = isBusy ? 'Building…' : 'Build Segment';
        buildBtn.setAttribute(
          'data-tip',
          ready
            ? 'This segment’s output file is already built and up to date — automatically activates whenever you change any input.'
            : ev.reason,
        );
      }
      const staleBanner = document.querySelector(`[data-preview-stale-banner="${it.id}"]`) as HTMLElement | null;
      if (staleBanner) {
        staleBanner.style.display = !ready && builtInfo ? '' : 'none';
        staleBanner.textContent = `Outdated preview — ${ev.reason}.`;
      }
    }
  }

  const pendingCount = totalPlayable - readyPlayable;
  const readyCountEl = document.querySelector('[data-rail-ready-count]');
  if (readyCountEl) readyCountEl.textContent = `${readyPlayable}/${totalPlayable} ready`;
  const pillTodo = document.querySelector('[data-rail-pill="todo"]');
  if (pillTodo) pillTodo.textContent = `Needs Build (${pendingCount})`;
  const pillReady = document.querySelector('[data-rail-pill="ready"]');
  if (pillReady) pillReady.textContent = `Ready (${readyPlayable})`;

  const railPendingBtn = document.querySelector('[data-rail-build-pending="1"]') as HTMLButtonElement | null;
  if (railPendingBtn) {
    const canBuildPending = pendingCount > 0 && !ctx.projectBuilding;
    railPendingBtn.disabled = !canBuildPending;
    railPendingBtn.className = `btn sm ${canBuildPending ? 'ok' : ''}`;
    railPendingBtn.textContent = ctx.projectBuilding ? 'Building…' : `Build Pending (${pendingCount})`;
    railPendingBtn.setAttribute(
      'data-tip',
      pendingCount > 0
        ? `Build all ${pendingCount} pending or modified segment${pendingCount === 1 ? '' : 's'} (skipping already-ready segments) and finalize the whole project.`
        : 'All playable segments are already built and up to date.',
    );
  }
  const railRebuildAllBtn = document.querySelector('[data-rail-rebuild-all="1"]') as HTMLButtonElement | null;
  if (railRebuildAllBtn) {
    railRebuildAllBtn.disabled = ctx.projectBuilding || totalPlayable === 0;
    railRebuildAllBtn.setAttribute(
      'data-tip',
      totalPlayable > 0
        ? `Force a clean rebuild of ALL ${totalPlayable} playable segment${totalPlayable === 1 ? '' : 's'} from scratch (even ones already marked Ready ✓) and finalize the whole project.`
        : 'Add at least one Audio, Video, or Quiet Pause segment first.',
    );
  }

  // Cascade segment DAG status up to the persistent top-bar Project DAG indicator & Build Project button!
  ctx.syncProjectDagDom();
}

/** Unified Makefile DAG single-segment builder — callable from any segment card OR whole-project Build Project / Rebuild All! */
export async function buildSegmentForCtx(
  ctx: AppCtx,
  itemId: string,
  opts: { quiet?: boolean; skipRender?: boolean; force?: boolean } = {},
): Promise<boolean> {
  if (!ctx.loaded) return false;
  if (busyItemId && busyItemId !== itemId && !opts.quiet) {
    ctx.toast('Another segment is currently building — wait for it to finish or click Cancel in the top bar.', 'info');
    return false;
  }
  const dir = ctx.loaded.dir;
  const getLive = (id: string) => ctx.loaded?.project.items.find((x) => x.id === id);
  const initialItem = getLive(itemId);
  if (!initialItem || !isPlayableKind(initialItem.kind)) return true;

  await flushPendingAudioSave(ctx);
  const liveItem = getLive(itemId) || initialItem;
  const ev = getDagEvalForCtx(ctx, liveItem);

  if (!opts.force && ev.status === 'ready') {
    if (!opts.quiet) ctx.toast(`"${liveItem.title}" is already built and up to date!`, 'info');
    return true;
  }

  const stampBuiltHashesAndSave = async (id: string, rawHash: string, finalHash: string) => {
    const liveProj = ctx.loaded?.project;
    if (!liveProj) return;
    const liveIt = liveProj.items.find((x) => x.id === id);
    if (liveIt) {
      liveIt.builtRawHash = rawHash;
      liveIt.builtFinalHash = finalHash;
      if (liveProj.builtProjectHash === undefined) liveProj.builtProjectHash = '';
      ctx.loaded = await ctx.bridge.saveProject(dir, liveProj);
    }
  };

  // Fast Path (Real Makefile DAG!): Stage 1 raw output is already fresh — ONLY bake/update Stage 2 Display Cards!
  if (!opts.force && ev.needsCardBakeOnly) {
    busyItemId = liveItem.id;
    ctx.setLocalProgress(
      { jobId: `cards_${Date.now()}`, kind: 'ffmpeg', title: `Updating Display Cards for "${liveItem.title}"…`, detail: 'Reusing existing audio/video (no re-download needed!)', pct: 15, cancellable: true },
      { itemId: liveItem.id },
    );
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      ctx.loaded = await ctx.bridge.bakeDisplayCardsForItem(dir, ctx.loaded!.project, liveItem.id);
      await stampBuiltHashesAndSave(liveItem.id, ev.rawHash, ev.finalHash);
      if (!opts.quiet) ctx.toast(`Updated Display Cards for "${liveItem.title}" cleanly!`, 'ok');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Could not apply display cards.', 'err');
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  if (liveItem.kind === 'pause') {
    busyItemId = liveItem.id;
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      ctx.loaded = await ctx.bridge.buildSilenceItem(dir, ctx.loaded!.project, liveItem.id, liveItem.pauseSeconds);
      const postItem = getLive(liveItem.id) || liveItem;
      const postEv = getDagEvalForCtx(ctx, postItem);
      await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
      if (!opts.quiet) ctx.toast(`Built ${liveItem.pauseSeconds}s quiet pause!`, 'ok');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Could not create pause file.', 'err');
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  // ---- Topological Multi-Level DAG Auto-Build for `Combine Existing Segments -> MP3 / MP4` ----
  if (isCombineSegment(liveItem)) {
    const srcIds = (liveItem.sourceSegmentIds || []).filter((id) => id && id !== liveItem.id);
    if (srcIds.length < 2) {
      ctx.toast(`Please add at least 2 source segments inside "${liveItem.title}" before building.`, 'err');
      return false;
    }
    const topoDeps = getTopologicalBuildOrder(ctx.loaded!.project.items, [liveItem.id]).filter((id) => id !== liveItem.id);
    for (let i = 0; i < topoDeps.length; i++) {
      const dep = getLive(topoDeps[i]);
      if (!dep) continue;
      const depEv = getDagEvalForCtx(ctx, dep);
      if (opts.force || depEv.status !== 'ready') {
        const depOk = await buildSegmentForCtx(ctx, dep.id, { quiet: true, skipRender: true, force: opts.force });
        if (!depOk) return false;
      }
    }
    busyItemId = liveItem.id;
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      ctx.loaded = await ctx.bridge.buildCombinedSegmentsItem(dir, ctx.loaded!.project, liveItem.id);
      const postItem = getLive(liveItem.id) || liveItem;
      const postEv = getDagEvalForCtx(ctx, postItem);
      await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
      if (!opts.quiet) ctx.toast(`Built combined segment "${liveItem.title}"!`, 'ok');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Could not combine segments.', 'err');
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  // ---- Spoken TTS Types (`mp3:tts`, `mp3:docx-tts`, `mp3:tts-music`, `mp4:tts-portrait`) ----
  const isTtsBased =
    (liveItem.kind === 'mp3' && (liveItem.mp3Source === 'tts' || liveItem.mp3Source === 'docx-tts' || liveItem.mp3Source === 'tts-music'))
    || (liveItem.kind === 'mp4' && liveItem.mp4Source === 'tts-portrait');

  if (isTtsBased) {
    const input = getEffectiveTtsInput(liveItem, ctx);
    if (input.isSampleFallback) {
      ctx.toast(`Please enter (or load) words for "${liveItem.title}" before building.`, 'err');
      return false;
    }
    if (liveItem.kind === 'mp3' && liveItem.mp3Source === 'tts-music' && !liveItem.bgMusicFile) {
      ctx.toast(`Please choose a soft background music file for "${liveItem.title}" first.`, 'err');
      return false;
    }
    const vStatus = ctx.voices.find((v) => v.id === input.vSpec.id);
    if (vStatus && !vStatus.installed) {
      ctx.toast(`"${input.vSpec.label}" is not downloaded yet—opening Voice Manager…`, 'info');
      ctx.openVoiceManagerModal();
      return false;
    }

    if (previewAbortCtrl) {
      try { previewAbortCtrl.abort(); } catch { /* ignore */ }
      previewAbortCtrl = null;
      previewAbortItemId = null;
      previewBusyItemId = null;
    }
    busyItemId = liveItem.id;
    const jobId = `tts_build_${Date.now().toString(36)}`;
    const ac = new AbortController();
    const jobTitle = `Building Spoken Audio (${liveItem.title})…`;
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      let mp3Blob: Blob;
      let durationSec: number;
      let reusedPreview = false;

      if (!opts.force && ttsPreview && ttsPreview.itemId === liveItem.id && ttsPreview.cacheKey === input.cacheKey && !ttsPreview.isSampleFallback) {
        ttsPreview.audio.pause();
        mp3Blob = ttsPreview.blob;
        durationSec = ttsPreview.durationSec;
        reusedPreview = true;
        ctx.setLocalProgress({ jobId, kind: 'tts', title: jobTitle, detail: 'Reusing your fresh preview audio…', pct: 80 }, { itemId: liveItem.id });
      } else {
        ctx.setLocalProgress(
          { jobId, kind: 'tts', title: jobTitle, detail: 'Starting voice engine…', pct: 5, cancellable: true },
          { itemId: liveItem.id, onCancel: () => ac.abort() },
        );
        const { synthesizeNarrationMp3 } = await import('../../../src/lib/program-media');
        const res = await synthesizeNarrationMp3(input.spokenText, {
          voiceId: input.vSpec.id,
          speed: input.speed,
          accentWarmth: input.accentWarmth,
          baseUrl: ctx.bridge.modelBaseUrl,
          signal: ac.signal,
          onProgress: (frac, label) => {
            ctx.setLocalProgress(
              { jobId, kind: 'tts', title: jobTitle, detail: label, pct: Math.max(5, Math.min(82, Math.round(frac * 82))), cancellable: true },
              { itemId: liveItem.id, onCancel: () => ac.abort() },
            );
          },
          voiceOverride: {
            engine: input.vSpec.engine,
            lang: input.vSpec.lang,
            speaker: input.vSpec.speaker,
            blend: input.vSpec.blend,
            localPiperKey: input.vSpec.piper?.key,
          },
        });
        mp3Blob = res.blob;
        durationSec = res.durationSec;
        attachPreviewAudioForCtx(ctx, liveItem, input.cacheKey, mp3Blob, durationSec, false);
      }

      const bytes = new Uint8Array(await mp3Blob.arrayBuffer());
      await flushPendingAudioSave(ctx);
      if (liveItem.kind === 'mp3' && liveItem.mp3Source === 'tts-music') {
        ctx.setLocalProgress({ jobId, kind: 'ffmpeg', title: jobTitle, detail: 'Mixing voice smoothly over soft background music…', pct: 88 }, { itemId: liveItem.id });
        ctx.loaded = await ctx.bridge.buildTtsWithMusicItem(dir, ctx.loaded!.project, liveItem.id, bytes);
      } else if (liveItem.kind === 'mp4' && liveItem.mp4Source === 'tts-portrait') {
        ctx.setLocalProgress({ jobId, kind: 'ffmpeg', title: jobTitle, detail: 'Rendering 1080p narrated story portrait video…', pct: 88 }, { itemId: liveItem.id });
        ctx.loaded = await ctx.bridge.buildTtsPortraitItem(dir, ctx.loaded!.project, liveItem.id, bytes);
      } else {
        ctx.setLocalProgress({ jobId, kind: 'tts', title: jobTitle, detail: 'Saving numbered file into your program folder…', pct: 95 }, { itemId: liveItem.id });
        ctx.loaded = await ctx.bridge.saveBuiltItemBytes(dir, liveItem.id, bytes, 'mp3', true);
      }
      const postItem = getLive(liveItem.id) || liveItem;
      const postEv = getDagEvalForCtx(ctx, postItem);
      await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
      if (!opts.quiet) {
        ctx.setLocalProgress({ jobId, kind: 'tts', title: `Built "${liveItem.title}" (${fmtMinSec(durationSec)})!`, detail: reusedPreview ? 'Reused preview audio' : '', pct: 100, done: true }, { itemId: null });
        ctx.toast(`Built "${liveItem.title}" (${fmtMinSec(durationSec)})!`, 'ok');
      }
      return true;
    } catch (e: any) {
      const msg = e?.message || 'Could not create spoken voice.';
      ctx.setLocalProgress({ jobId, kind: 'tts', title: 'Voice build stopped', detail: msg, pct: 100, done: true, error: msg }, { itemId: null });
      if (!/abort/i.test(msg)) ctx.toast(msg, 'err');
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  // ---- Microphone Voice Recording (`mp3:record`, `mp3:record-music`) ----
  if (liveItem.kind === 'mp3' && (liveItem.mp3Source === 'record' || liveItem.mp3Source === 'record-music')) {
    const hasNewTake = recItemId === liveItem.id && recStatus === 'recorded' && recBlob;
    if (!hasNewTake && !liveItem.uploadedMediaFile) {
      ctx.toast(`Please record your voice for "${liveItem.title}" first, then build.`, 'err');
      return false;
    }
    if (liveItem.mp3Source === 'record-music' && !liveItem.bgMusicFile) {
      ctx.toast(`Please choose a soft background music file for "${liveItem.title}" first.`, 'err');
      return false;
    }
    busyItemId = liveItem.id;
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      if (hasNewTake && recBlob) {
        const bytes = new Uint8Array(await recBlob.arrayBuffer());
        ctx.loaded = await ctx.bridge.saveRecordedVoiceForItem(dir, ctx.loaded!.project, liveItem.id, bytes, recMimeExt);
        resetVoiceRecorder(null);
      } else {
        ctx.loaded = await ctx.bridge.buildAudioOrVideoUploadItem(dir, ctx.loaded!.project, liveItem.id);
      }
      const postItem = getLive(liveItem.id) || liveItem;
      const postEv = getDagEvalForCtx(ctx, postItem);
      await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
      if (!opts.quiet) ctx.toast(`Built polished voice recording for "${liveItem.title}"!`, 'ok');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Could not build voice recording.', 'err');
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  // ---- Webcam Recording (`mp4:webcam`) ----
  if (liveItem.kind === 'mp4' && liveItem.mp4Source === 'webcam') {
    const hasNewCam = camItemId === liveItem.id && camStatus === 'recorded' && camBlob;
    if (!hasNewCam && !liveItem.uploadedMediaFile) {
      ctx.toast(`Please record your webcam video for "${liveItem.title}" first, then build.`, 'err');
      return false;
    }
    busyItemId = liveItem.id;
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      if (hasNewCam && camBlob) {
        const bytes = new Uint8Array(await camBlob.arrayBuffer());
        ctx.loaded = await ctx.bridge.saveRecordedWebcamForItem(dir, ctx.loaded!.project, liveItem.id, bytes, camMimeExt);
        resetWebcamRecorder(null);
      } else {
        ctx.loaded = await ctx.bridge.buildAudioOrVideoUploadItem(dir, ctx.loaded!.project, liveItem.id);
      }
      const postItem = getLive(liveItem.id) || liveItem;
      const postEv = getDagEvalForCtx(ctx, postItem);
      await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
      if (!opts.quiet) ctx.toast(`Built webcam video for "${liveItem.title}"!`, 'ok');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Could not build webcam video.', 'err');
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  // ---- YouTube Types (Strict Single-Clip: No-Chapters + Exploded With-Chapters + Legacy Stitch) ----
  const isYtBased =
    (liveItem.kind === 'mp3' && (liveItem.mp3Source === 'youtube' || liveItem.mp3Source === 'youtube-chapters' || liveItem.mp3Source === 'youtube-stitch'))
    || (liveItem.kind === 'mp4' && (liveItem.mp4Source === 'youtube' || liveItem.mp4Source === 'youtube-chapters' || liveItem.mp4Source === 'youtube-stitch' || liveItem.mp4Source === 'yt-visual' || liveItem.mp4Source === 'yt-visual-chapters'));

  if (isYtBased) {
    if (!getPrimaryYouTubeUrl(liveItem)) {
      ctx.toast(`Please paste a YouTube link for "${liveItem.title}" before building.`, 'err');
      return false;
    }
    if (isYouTubeWithChaptersSegment(liveItem) && !liveItem.youtubeChaptersExploded) {
      ctx.toast(`Please select one or more chapters for "${liveItem.title}" and click Use Selected Chapter / Create Separate Segments first.`, 'err');
      return false;
    }
    if (!Array.isArray(liveItem.clips) || liveItem.clips.length === 0) {
      ctx.toast(`Please check your YouTube link for "${liveItem.title}" first before building.`, 'err');
      return false;
    }
    const invalidClip = validateItemYouTubeClips(liveItem);
    if (invalidClip) {
      ctx.toast(
        invalidClip.check.unmarked
          ? `Mark a Start or End time for "${liveItem.title}", or switch back to Whole video before building.`
          : `"${liveItem.title}" has an invalid time range: ${invalidClip.check.error}. Clear or swap Start & End first!`,
        'err',
      );
      return false;
    }
    busyItemId = liveItem.id;
    ytLoginNeededItems.delete(liveItem.id);
    ctx.setLocalProgress(
      { jobId: `yt_pre_${Date.now()}`, kind: 'youtube', title: `Building "${liveItem.title}"…`, detail: 'Connecting to YouTube…', pct: -1, cancellable: true },
      { itemId: liveItem.id },
    );
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      ctx.loaded = await ctx.bridge.buildYouTubeItem(dir, ctx.loaded!.project, liveItem.id);
      const postItem = getLive(liveItem.id) || liveItem;
      const postEv = getDagEvalForCtx(ctx, postItem);
      await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
      if (!opts.quiet) ctx.toast(`Built "${liveItem.title}" successfully!`, 'ok');
      return true;
    } catch (e: any) {
      ctx.setLocalProgress(null);
      const msg = String(e?.message || e);
      if (msg.includes('YOUTUBE_LOGIN_NEEDED')) {
        ytLoginNeededItems.add(liveItem.id);
        ctx.toast('YouTube asked for sign-in—use the 1-click Edge/Chrome button in this card.', 'err');
      } else {
        ctx.toast(msg, 'err');
      }
      return false;
    } finally {
      if (ctx.activeJob?.jobId?.startsWith('yt_pre_')) ctx.setLocalProgress(null);
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  // ---- Local PC-File Empty & Invalid-Range Pre-Build Guard ----
  if (isLocalClipSegment(liveItem)) {
    const lClipsNow = getEffectiveLocalClips(liveItem).filter((c) => Boolean(c.file));
    if (lClipsNow.length === 0) {
      ctx.toast(`Please choose an audio or video file for "${liveItem.title}" first.`, 'err');
      return false;
    }
    const invalidLocal = validateItemLocalClips(liveItem);
    if (invalidLocal) {
      ctx.toast(
        invalidLocal.check.unmarked
          ? `Mark a Start or End time for "${liveItem.title}", or switch back to Whole file before building.`
          : `"${liveItem.title}" has an invalid time range: ${invalidLocal.check.error}. Clear or swap Start & End first!`,
        'err',
      );
      return false;
    }
  }

  // ---- Multi-File Local Stitchers (`mp3:multi-upload`, `mp3:multi-video-extract`, `mp4:multi-upload`) ----
  if (
    (liveItem.kind === 'mp3' && (liveItem.mp3Source === 'multi-upload' || liveItem.mp3Source === 'multi-video-extract'))
    || (liveItem.kind === 'mp4' && liveItem.mp4Source === 'multi-upload')
  ) {
    const lClips = getEffectiveLocalClips(liveItem).filter((c) => Boolean(c.file));
    if (lClips.length < 1) {
      ctx.toast(`Please choose at least 1 file for "${liveItem.title}" before building.`, 'err');
      return false;
    }
    busyItemId = liveItem.id;
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      ctx.loaded = await ctx.bridge.buildMultiUploadItem(dir, ctx.loaded!.project, liveItem.id);
      const postItem = getLive(liveItem.id) || liveItem;
      const postEv = getDagEvalForCtx(ctx, postItem);
      await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
      if (!opts.quiet) ctx.toast(`Built "${liveItem.title}"!`, 'ok');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Could not join files.', 'err');
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  // ---- Creative & Visual-Enhanced MP4 Builders (`photos`, `title-card`, `countdown`, `audio-scenery/visualizer/lyrics/portrait`, `video-swap-audio`) ----
  if (liveItem.kind === 'mp4') {
    const src = liveItem.mp4Source;
    if (src === 'photos' || src === 'title-card' || src === 'countdown' || src === 'audio-scenery' || src === 'audio-visualizer' || src === 'audio-lyrics' || src === 'audio-portrait' || src === 'video-swap-audio') {
      if ((src === 'audio-scenery' || src === 'audio-visualizer' || src === 'audio-lyrics' || src === 'audio-portrait') && getEffectiveLocalClips(liveItem).filter((c) => Boolean(c.file)).length < 1) {
        ctx.toast(`Please choose an audio file for "${liveItem.title}" before building.`, 'err');
        return false;
      }
      busyItemId = liveItem.id;
      syncBuildStatusDomForCtx(ctx, liveItem.id);
      try {
        if (src === 'photos') ctx.loaded = await ctx.bridge.buildPhotoTributeItem(dir, ctx.loaded!.project, liveItem.id);
        else if (src === 'title-card') ctx.loaded = await ctx.bridge.buildTitleCurtainItem(dir, ctx.loaded!.project, liveItem.id);
        else if (src === 'countdown') ctx.loaded = await ctx.bridge.buildCountdownItem(dir, ctx.loaded!.project, liveItem.id);
        else if (src === 'video-swap-audio') ctx.loaded = await ctx.bridge.buildVideoSwapAudioItem(dir, ctx.loaded!.project, liveItem.id);
        else ctx.loaded = await ctx.bridge.buildVisualEnhanceItem(dir, ctx.loaded!.project, liveItem.id);
        const postItem = getLive(liveItem.id) || liveItem;
        const postEv = getDagEvalForCtx(ctx, postItem);
        await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
        if (!opts.quiet) ctx.toast(`Built "${liveItem.title}"!`, 'ok');
        return true;
      } catch (e: any) {
        ctx.toast(e?.message || `Could not build "${liveItem.title}".`, 'err');
        return false;
      } finally {
        busyItemId = null;
        ctx.activeItemProgressId = null;
        if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
      }
    }
  }

  // ---- Single Uploaded Local Audio / Local Video / Extract Audio from PC Video (1..N clips in Clip List!) ----
  if (liveItem.uploadedMediaFile || getEffectiveLocalClips(liveItem).some((c) => Boolean(c.file))) {
    busyItemId = liveItem.id;
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      ctx.loaded = await ctx.bridge.buildAudioOrVideoUploadItem(dir, ctx.loaded!.project, liveItem.id);
      const postItem = getLive(liveItem.id) || liveItem;
      const postEv = getDagEvalForCtx(ctx, postItem);
      await stampBuiltHashesAndSave(liveItem.id, postEv.rawHash, postEv.finalHash);
      if (!opts.quiet) ctx.toast(`Built "${liveItem.title}"!`, 'ok');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Could not build uploaded file.', 'err');
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  ctx.toast(`Please add the required input for "${liveItem.title}" first before building.`, 'err');
  return false;
}

export function renderAudioVideoTab(ctx: AppCtx): TabViewParts {
  ensureAvDismissHandlers();
  closePauseChipPopover();
  latestAvCtx = ctx;
  const loaded = ctx.loaded;
  if (!loaded) return { content: el('div', { class: 'card' }, 'Loading program…') };
  const project = loaded.project;
  const dir = loaded.dir;
  if (lastRenderedProjectDir !== dir) {
    lastRenderedProjectDir = dir;
    filterMode = 'all';
    insertSlotOpen = null;
    openInsertMenuGroup = null;
    railJoinSelectedIds.clear();
    closeClipPipPreview();
  }
  const simple = ctx.settings.simpleMode;
  const serialPlan = computeContiguousSerialPlan(project.items, true);

  // Baseline any legacy pre-v1.0.13 already-built segments ONCE on open so they start calmly Ready ✓
  // and immediately flip to Needs Rebuild on the very first input edit (Accent, Pace, Voice, Script, etc.)!
  const seededLegacy = seedLegacyBuildHashes(project, loaded.built, {
    pronunciationEnabled: ctx.settings.pronunciationEnabled,
    pronunciationRules: ctx.settings.pronunciationRules,
  });

  // Stop any playing preview if user switched to a different segment
  if (ttsPreview && ttsPreview.itemId !== ctx.activeItemId) {
    stopTtsPreviewAudio();
  }

  const getDagEval = (it: ProgramItem): SegmentBuildEval => getDagEvalForCtx(ctx, it);

  const isItemReady = (it: ProgramItem): boolean => getDagEval(it).status === 'ready';

  const getLiveItem = (itemId: string): ProgramItem | undefined =>
    ctx.loaded?.project.items.find((x) => x.id === itemId);

  const syncBuildStatusDom = (changedItemId?: string) => syncBuildStatusDomForCtx(ctx, changedItemId);

  const scheduleSave = (reRender = false, changedItemId?: string) => {
    if (reRender) ctx.render();
    else syncBuildStatusDom(changedItemId);
    if (audioSaveTimer) window.clearTimeout(audioSaveTimer);
    audioSaveTimer = window.setTimeout(() => { audioSaveTimer = null; void ctx.saveProjectNow(); }, 450);
  };

  if (seededLegacy) {
    if (audioSaveTimer) window.clearTimeout(audioSaveTimer);
    audioSaveTimer = window.setTimeout(() => { audioSaveTimer = null; void ctx.saveProjectNow(); }, 120);
  }

  const flushSaveNow = () => flushPendingAudioSave(ctx);

  const checkAlreadyPlayed = async (item: ProgramItem) => {
    const urls = (item.clips || []).map((c) => c.url).filter(Boolean);
    if (!urls.length && (item.title || '').trim().length < 5) return;
    try {
      const hits = await ctx.bridge.findAlreadyPlayed(dir, { urls, title: item.title });
      alreadyPlayedCache.set(item.id, hits);
      if (hits.length) ctx.render();
    } catch { /* non-fatal */ }
  };

  const addItemOfType = async (typeId: SegmentTypeId, atIndex?: number) => {
    const s = ctx.settings;
    const it = createItemOfSegmentType(typeId, project.nextPanelNum++, {
      voiceId: s.defaultVoiceId || 'in_ananya',
      speed: s.defaultSpeed || 0.96,
      accentWarmth: s.defaultAccentWarmth ?? 0.16,
      pauseSeconds: s.defaultPauseSeconds || 5,
      evenVolume: s.defaultEvenVolume,
      fadeInOut: s.defaultFadeInOut,
      videoResolution: s.defaultVideoResolution,
      transition: s.defaultTransition,
    });

    const idx = atIndex !== undefined ? Math.max(0, Math.min(project.items.length, atIndex)) : project.items.length;
    project.items.splice(idx, 0, it);
    ctx.activeItemId = it.id;
    openInsertMenuGroup = null;
    insertSlotOpen = null;
    undoDeleted = null;
    if (filterMode === 'ready') filterMode = 'all';

    ctx.loaded = await ctx.bridge.saveProject(dir, project, `Added "${it.title}"`);
    ctx.render();

    window.setTimeout(() => {
      document.querySelector(`[data-panel-id="${it.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const moveItem = async (idx: number, delta: -1 | 1) => {
    const next = idx + delta;
    if (next < 0 || next >= project.items.length) return;
    const [moved] = project.items.splice(idx, 1);
    project.items.splice(next, 0, moved);
    ctx.loaded = await ctx.bridge.saveProject(dir, project, `Moved "${moved.title}"`);
    ctx.render();
    const spec = computeContiguousSerialPlan(ctx.loaded.project.items, true).get(moved.id);
    if (spec) ctx.toast(`Moved to ${spec.fileName}`, 'info');
  };

  const removeItemById = async (itemId: string) => {
    if (audioSaveTimer) { window.clearTimeout(audioSaveTimer); audioSaveTimer = null; }
    if (ttsPreview?.itemId === itemId) stopTtsPreviewAudio();
    if (recItemId === itemId) resetVoiceRecorder(null);
    const liveProj = ctx.loaded?.project;
    if (!liveProj) return;
    const liveIdx = liveProj.items.findIndex((x) => x.id === itemId);
    if (liveIdx < 0) return;
    const item = liveProj.items[liveIdx];
    await ctx.bridge.stashDeletedItem(dir, item.id);
    liveProj.items.splice(liveIdx, 1);
    undoDeleted = { item, index: liveIdx };
    if (ctx.activeItemId === item.id) ctx.activeItemId = liveProj.items[Math.min(liveIdx, liveProj.items.length - 1)]?.id || null;
    ctx.loaded = await ctx.bridge.saveProject(dir, liveProj, `Removed "${item.title}"`);
    ctx.render();
  };

  const restoreUndo = async () => {
    if (!undoDeleted) return;
    const { item, index } = undoDeleted;
    undoDeleted = null;
    project.items.splice(Math.min(index, project.items.length), 0, item);
    ctx.activeItemId = item.id;
    ctx.loaded = await ctx.bridge.restoreStashedItem(dir, item.id, project);
    ctx.toast(`Restored "${item.title}"`, 'ok');
    ctx.render();
  };

  // ---- Spoken Script Mini Preview Player (Play / Pause / From Start + instant caching!) ----
  const attachPreviewAudio = (
    item: ProgramItem,
    cacheKey: string,
    blob: Blob,
    durationSec: number,
    isSampleFallback: boolean,
  ): TtsPreviewState => attachPreviewAudioForCtx(ctx, item, cacheKey, blob, durationSec, isSampleFallback);

  const playOrPauseTtsPreview = async (
    item: ProgramItem,
    fromStart = false,
    opts: { autoPlay?: boolean; forceSynthesize?: boolean } = {},
  ) => {
    const liveItem = getLiveItem(item.id) || item;
    const autoPlay = opts.autoPlay !== false;
    const input = getEffectiveTtsInput(liveItem, ctx);
    const vSpec = input.vSpec;
    const vStatus = ctx.voices.find((v) => v.id === vSpec.id);
    if (vStatus && !vStatus.installed) {
      ctx.toast(`"${vSpec.label}" is not downloaded yet—opening Voice Manager…`, 'info');
      ctx.openVoiceManagerModal();
      return;
    }

    // 0ms instant Play / Pause / From Start when audio matches current script & voice settings!
    if (!opts.forceSynthesize && ttsPreview && ttsPreview.itemId === liveItem.id && ttsPreview.cacheKey === input.cacheKey) {
      if (fromStart) {
        ttsPreview.audio.currentTime = 0;
        if (autoPlay) await ttsPreview.audio.play().catch(() => {});
      } else if (!ttsPreview.audio.paused && !ttsPreview.audio.ended) {
        ttsPreview.audio.pause();
      } else {
        if (ttsPreview.audio.ended) ttsPreview.audio.currentTime = 0;
        if (autoPlay) await ttsPreview.audio.play().catch(() => {});
      }
      syncTtsPreviewDom(liveItem, ctx);
      return;
    }

    // Abort any earlier in-flight preview synthesis cleanly before starting a fresh one!
    if (previewAbortCtrl) {
      try { previewAbortCtrl.abort(); } catch { /* ignore */ }
    }
    const ac = new AbortController();
    previewAbortCtrl = ac;
    previewAbortItemId = liveItem.id;
    previewBusyItemId = liveItem.id;
    const jobId = `tts_prev_${Date.now().toString(36)}`;
    const voiceShort = vSpec.label.split('—')[0].trim();
    const jobTitle = input.isSampleFallback ? `Previewing Voice (${voiceShort})…` : `Preparing Spoken Preview (${voiceShort})…`;
    ctx.setLocalProgress(
      { jobId, kind: 'tts', title: jobTitle, detail: 'Starting voice engine…', pct: 5, cancellable: true },
      { itemId: liveItem.id, onCancel: () => ac.abort() },
    );
    syncTtsPreviewDom(liveItem, ctx);
    syncBuildStatusDom(liveItem.id);
    try {
      const { synthesizeNarrationMp3 } = await import('../../../src/lib/program-media');
      const res = await synthesizeNarrationMp3(input.spokenText, {
        voiceId: vSpec.id,
        speed: input.speed,
        accentWarmth: input.accentWarmth,
        baseUrl: ctx.bridge.modelBaseUrl,
        signal: ac.signal,
        onProgress: (frac, label) => {
          if (ac.signal.aborted) return;
          ctx.setLocalProgress(
            { jobId, kind: 'tts', title: jobTitle, detail: label, pct: Math.max(5, Math.min(99, Math.round(frac * 100))), cancellable: true },
            { itemId: liveItem.id, onCancel: () => ac.abort() },
          );
        },
        voiceOverride: {
          engine: vSpec.engine,
          lang: vSpec.lang,
          speaker: vSpec.speaker,
          blend: vSpec.blend,
          localPiperKey: vSpec.piper?.key,
        },
      });
      if (ac.signal.aborted || previewAbortCtrl !== ac) return;
      const latestItem = getLiveItem(liveItem.id) || liveItem;
      const latestInput = getEffectiveTtsInput(latestItem, ctx);
      if (latestInput.cacheKey !== input.cacheKey) return;
      const st = attachPreviewAudio(latestItem, input.cacheKey, res.blob, res.durationSec, input.isSampleFallback);
      ctx.setLocalProgress(
        {
          jobId,
          kind: 'tts',
          title: autoPlay ? `Playing preview (${voiceShort})` : `Preview updated (${voiceShort})`,
          detail: fmtMinSec(res.durationSec),
          pct: 100,
          done: true,
        },
        { itemId: null },
      );
      previewBusyItemId = null;
      if (autoPlay) await st.audio.play().catch(() => {});
      syncTtsPreviewDom(latestItem, ctx);
      syncBuildStatusDom(latestItem.id);
    } catch (e: any) {
      if (ac.signal.aborted || previewAbortCtrl !== ac) return;
      const msg = e?.message || 'Could not preview voice.';
      ctx.setLocalProgress({ jobId, kind: 'tts', title: 'Voice preview stopped', detail: msg, pct: 100, done: true, error: msg }, { itemId: null });
      if (!/abort/i.test(msg)) ctx.toast(msg, 'err');
    } finally {
      if (previewAbortCtrl === ac) {
        previewAbortCtrl = null;
        previewAbortItemId = null;
        previewBusyItemId = null;
        ctx.activeItemProgressId = null;
        const latestItem = getLiveItem(liveItem.id) || liveItem;
        syncTtsPreviewDom(latestItem, ctx);
        syncBuildStatusDom(latestItem.id);
      }
    }
  };

  // ---- Unified Makefile DAG Builder (delegates to exported module-level builder) ----
  const buildSegment = (item: ProgramItem): Promise<boolean> => buildSegmentForCtx(ctx, item.id);

  // ---- Strict Single-Clip YouTube Workspace (Clean Separation: No Chapters vs. One-Time With Chapters) ----
  function renderYouTubeSection(item: ProgramItem, outputFileLabel: string): HTMLElement {
    const getCurItem = (): ProgramItem => getLiveItem(item.id) || item;
    const box = el('div', { class: 'col', 'data-yt-section': item.id });
    const isChaptersType = isYouTubeWithChaptersSegment(item);
    const isExploded = Boolean(item.youtubeChaptersExploded);
    const isChapterPickerPhase = isChaptersType && !isExploded;

    const getPrimaryUrl = (): string => getPrimaryYouTubeUrl(getCurItem());
    const ensureSingleClip = (): YtClipRow | null => {
      const live = getCurItem();
      const u = getPrimaryYouTubeUrl(live);
      if (!u) return null;
      if (live.clips && live.clips.length > 0) {
        const first = live.clips[0];
        if (!first.url?.trim()) first.url = u;
        if (live.clips.length > 1) live.clips = [first];
        return first;
      }
      const fresh = makeClipRow(`${live.id}_c1`, { url: u, mode: 'whole' });
      live.clips = [fresh];
      return fresh;
    };

    const getKnownDurForUrl = (rawUrl: string): number | null => {
      const m = rawUrl ? ytMetaCache.get(rawUrl) : undefined;
      if (m && m.durationSec > 0) return m.durationSec;
      const lk = parseLink(rawUrl);
      if (lk && lk.kind === 'video') {
        const cached = ytVideoDurCache.get(lk.id);
        if (cached && cached > 0) return cached;
      }
      return null;
    };

    const firstUrl = getPrimaryUrl();
    const firstMeta = firstUrl ? ytMetaCache.get(firstUrl) : undefined;
    if (firstMeta && firstMeta.durationSec > 0) {
      const flk = parseLink(firstUrl);
      if (flk && flk.kind === 'video') ytVideoDurCache.set(flk.id, firstMeta.durationSec);
    }

    let autoCheckTimer: number | null = null;

    const inspectYouTubeLink = async (rawUrl: string) => {
      if (autoCheckTimer) { window.clearTimeout(autoCheckTimer); autoCheckTimer = null; }
      const u = rawUrl.trim();
      if (!u) return;
      const parsed = parseLink(u);
      if (!parsed || (parsed.kind !== 'video' && parsed.kind !== 'playlist')) {
        ctx.toast('Please paste a valid YouTube link.', 'err');
        return;
      }
      if (ytCheckingUrl.get(item.id) === u) return;
      ytCheckingUrl.set(item.id, u);
      const live = getCurItem();
      void checkAlreadyPlayed(live);
      ctx.render();
      try {
        const meta = await ctx.bridge.fetchYouTubeMeta(u);
        const curLive = getCurItem();
        if (!curLive || (curLive.youtubeUrl || '').trim() !== u) return;

        const val = validateYouTubeMetaForSegment(curLive, meta);
        if (!val.ok) {
          curLive.youtubeUrl = '';
          curLive.clips = [];
          ytMetaCache.delete(u);
          ytCheckingUrl.delete(item.id);
          await ctx.saveProjectNow();
          ctx.render();
          await ctx.alert(val.title || 'Incompatible YouTube Link', val.message || 'This YouTube link does not match this segment type.');
          return;
        }

        ytMetaCache.set(u, meta);
        if (parsed.kind === 'video' && meta.durationSec > 0) ytVideoDurCache.set(parsed.id, meta.durationSec);
        if (!meta.isPlaylist && /^(Audio|Video|YouTube\b.*|Stitch\s+YouTube\b.*)\s+\d+$/i.test(curLive.title)) {
          curLive.title = meta.title.slice(0, 64);
          ytAutoTitledItems.add(curLive.id);
        }

        if (!isYouTubeWithChaptersSegment(curLive)) {
          if (!curLive.clips || curLive.clips.length === 0) {
            curLive.clips = [makeClipRow(`${curLive.id}_c1`, { url: u, mode: 'whole' })];
          } else {
            curLive.clips = [curLive.clips[0]];
            curLive.clips[0].url = u;
          }
          ytWorkspaceCollapsed.delete(curLive.id);
        } else if (!curLive.youtubeChaptersExploded) {
          const selKey = `${curLive.id}:${meta.url}`;
          if (!ytChapterChecked.has(selKey)) ytChapterChecked.set(selKey, new Set());
        }

        ytCheckingUrl.delete(item.id);
        scheduleSave(true, curLive.id);
      } catch (e: any) {
        ytCheckingUrl.delete(item.id);
        ctx.toast(e?.message || 'Could not read YouTube link details.', 'err');
        ctx.render();
      } finally {
        if (ytCheckingUrl.get(item.id) === u) ytCheckingUrl.delete(item.id);
      }
    };

    const checkingNow = ytCheckingUrl.has(item.id);

    // =========================================================================
    // BRANCH A: "YouTube Video (With Chapters)" BEFORE one-time chapter selection
    // Clean checkbox list ONLY — ZERO preview boxes, ZERO embedded player, ZERO Undo!
    // =========================================================================
    if (isChapterPickerPhase) {
      const primaryUrlIn = el('input', {
        class: 'input',
        style: 'flex:1;min-width:240px',
        placeholder: 'Paste a YouTube video link that has built-in chapters…',
        'data-yt-primary-url': item.id,
        'data-tip': 'Paste a YouTube video link that has built-in chapters — this lists all chapters cleanly with checkboxes so you can pick 1 or more in a single step.',
        value: firstUrl,
        oninput: (e: Event) => {
          const val = (e.target as HTMLInputElement).value.trim();
          const live = getCurItem();
          live.youtubeUrl = val;
          syncBuildStatusDom(item.id);
          scheduleSave(false, item.id);
          if (autoCheckTimer) window.clearTimeout(autoCheckTimer);
          const p = parseLink(val);
          if (p && (p.kind === 'video' || p.kind === 'playlist') && !ytMetaCache.has(val)) {
            autoCheckTimer = window.setTimeout(() => void inspectYouTubeLink(val), 220);
          }
        },
        onchange: (e: Event) => {
          if (autoCheckTimer) { window.clearTimeout(autoCheckTimer); autoCheckTimer = null; }
          const val = (e.target as HTMLInputElement).value.trim();
          const live = getCurItem();
          live.youtubeUrl = val;
          if (val && !ytMetaCache.has(val)) void inspectYouTubeLink(val);
        },
      }) as HTMLInputElement;

      box.append(
        el('div', { class: 'row' },
          primaryUrlIn,
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            disabled: checkingNow,
            'data-yt-check-link': '1',
            'data-tip': 'Verify this YouTube link has built-in chapters and load its chapter checklist.',
            onclick: () => void inspectYouTubeLink(primaryUrlIn.value || getPrimaryUrl()),
          }, checkingNow ? 'Checking…' : 'Check Link & Chapters'),
        ),
      );

      if (checkingNow) {
        box.append(el('div', { class: 'whisper-banner', 'data-yt-checking': '1' }, 'Checking YouTube link and reading chapters…'));
      } else if (firstMeta && firstMeta.chapters && firstMeta.chapters.length > 0) {
        const chapters = firstMeta.chapters;
        const selKey = `${item.id}:${firstMeta.url}`;
        if (!ytChapterChecked.has(selKey)) ytChapterChecked.set(selKey, new Set());
        const checked = ytChapterChecked.get(selKey)!;
        const selCount = checked.size;

        box.append(
          el('div', { class: 'yt-meta-oneline', 'data-yt-meta-strip': '1' },
            el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, firstMeta.title),
            el('span', { class: 'muted', style: 'flex-shrink:0' },
              `${firstMeta.channel || 'YouTube'} · Length: ${fmtMinSec(firstMeta.durationSec)} · ${chapters.length} chapters found ✓`,
            ),
          ),
        );

        const runOneTimeExplode = async () => {
          const indices = [...checked].sort((a, b) => a - b);
          if (!indices.length) {
            ctx.toast('Please tick at least 1 chapter first.', 'err');
            return;
          }
          const liveProj = ctx.loaded?.project;
          if (!liveProj) return;
          const curIdx = liveProj.items.findIndex((x) => x.id === item.id);
          if (curIdx < 0) return;

          const res = explodeYouTubeChaptersOneTime(liveProj.items, curIdx, firstMeta, indices, liveProj.nextPanelNum);
          if (!res) return;
          liveProj.items = res.nextItems;
          liveProj.nextPanelNum = res.nextPanelNum;
          ytChapterChecked.delete(selKey);
          ctx.activeItemId = res.activeItemId;
          ctx.loaded = await ctx.bridge.saveProject(
            dir,
            liveProj,
            res.createdCount === 1
              ? `Selected chapter "${chapters[indices[0]].title}"`
              : `Created ${res.createdCount} chapter segments`,
          );
          ctx.toast(
            res.createdCount === 1
              ? `Ready! Segment set to chapter "${chapters[indices[0]].title}". Click Build Segment whenever ready.`
              : `Created ${res.createdCount} separate numbered segments — one per selected chapter!`,
            'ok',
          );
          ctx.render();
        };

        const rows = chapters.map((ch, idx) => {
          const durSec = Math.max(0, ch.endSec - ch.startSec);
          return el('label', {
            class: 'chapter-only-row',
            'data-yt-chapter-row': String(idx),
            'data-tip': `Select chapter "${ch.title}" (${fmtSecClock(ch.startSec)} – ${fmtSecClock(ch.endSec)}).`,
          },
            el('input', {
              type: 'checkbox',
              checked: checked.has(idx),
              'data-yt-chapter-cb': String(idx),
              onchange: (e: Event) => {
                if ((e.target as HTMLInputElement).checked) checked.add(idx);
                else checked.delete(idx);
                ctx.render();
              },
            }),
            el('strong', { style: 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, ch.title),
            el('span', { class: 'muted', style: 'font-size:0.88em;flex-shrink:0' }, `${fmtSecClock(ch.startSec)} – ${fmtSecClock(ch.endSec)} (${fmtMinSec(durSec)})`),
          );
        });

        box.append(
          el('div', { class: 'card col chapter-only-list', 'data-yt-chapters-picker': '1' },
            el('div', { class: 'row-between' },
              el('div', { class: 'row', style: 'gap:8px' },
                el('strong', null, `Select Chapter(s) — One-Time Step (${selCount} of ${chapters.length} checked)`),
              ),
              el('div', { class: 'row', style: 'gap:6px' },
                el('button', {
                  type: 'button', class: 'btn sm', 'data-yt-chapters-all': '1',
                  'data-tip': 'Check every chapter in this video.',
                  onclick: () => { for (let i = 0; i < chapters.length; i++) checked.add(i); ctx.render(); },
                }, 'Select All'),
                el('button', {
                  type: 'button', class: 'btn sm', 'data-yt-chapters-none': '1',
                  'data-tip': 'Clear all chapter checkboxes.',
                  onclick: () => { checked.clear(); ctx.render(); },
                }, 'Clear All'),
              ),
            ),
            el('div', { class: 'col', style: 'gap:6px;max-height:290px;overflow-y:auto;padding-right:4px' }, ...rows),
            el('div', { class: 'row-between', style: 'gap:10px' },
              el('button', {
                type: 'button',
                class: 'btn primary',
                disabled: selCount === 0,
                'data-yt-explode-chapters': '1',
                'data-tip': selCount === 1
                  ? 'One-time step: set THIS segment permanently to your 1 selected chapter.'
                  : `One-time step: turn these ${selCount} checked chapters into ${selCount} separate numbered segments right here.`,
                onclick: () => void runOneTimeExplode(),
              }, selCount === 0
                ? 'Select 1 or More Chapters Above'
                : selCount === 1
                  ? 'Use 1 Selected Chapter'
                  : `Create ${selCount} Separate Segments`),
              el('span', { class: 'muted', style: 'font-size:0.86em' }, 'One-time operation — each chosen chapter becomes its own single-clip segment.'),
            ),
          ),
        );
      } else {
        box.append(
          el('p', { class: 'muted', style: 'margin:0;font-size:0.92em' },
            'Paste a YouTube video link that has built-in chapters above, then tick the chapter(s) you want in one step.',
          ),
        );
      }

      return box;
    }

    // =========================================================================
    // BRANCH B: Strict Single-Clip YouTube Editor ("No Chapters" OR already-exploded chapter)
    // Defaults to Whole video (or chapter's pre-filled Start -> End); ZERO clip lists, ZERO Undo!
    // =========================================================================
    const primaryLink = parseLink(firstUrl);
    const hasPrimaryVideo = Boolean(primaryLink && primaryLink.kind === 'video');
    const isValidatedReady = Boolean(
      hasPrimaryVideo && (isExploded || ytMetaCache.has(firstUrl) || Boolean(loaded!.built[item.id]) || Boolean(item.clips.length > 0 && item.clips[0]?.url === firstUrl && !checkingNow)),
    );
    const isPlayerExpanded = () => isValidatedReady && !ytWorkspaceCollapsed.has(item.id);

    const togglePickerBtn = el('button', {
      type: 'button',
      'data-yt-picker-btn': '1',
      class: `btn sm ${isPlayerExpanded() ? 'primary' : ''}`,
      disabled: !isValidatedReady,
      'data-tip': 'Show or hide the embedded YouTube video player to mark a Start and End time.',
      onclick: () => {
        if (!isValidatedReady) return;
        if (ytWorkspaceCollapsed.has(item.id)) ytWorkspaceCollapsed.delete(item.id);
        else ytWorkspaceCollapsed.add(item.id);
        togglePickerBtn.className = `btn sm ${isPlayerExpanded() ? 'primary' : ''}`;
        togglePickerBtn.textContent = isPlayerExpanded() ? '▾ Hide Video Player' : '▸ Show Video Player';
        mountOrUpdateMainPlayer(false);
      },
    }, isPlayerExpanded() ? '▾ Hide Video Player' : '▸ Show Video Player') as HTMLButtonElement;

    if (isExploded) {
      box.append(
        el('div', { class: 'yt-meta-oneline', 'data-yt-exploded-source': '1' },
          el('span', { class: 'muted', style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' },
            `YouTube chapter source: ${firstUrl}`,
          ),
          togglePickerBtn,
        ),
      );
    } else {
      const primaryUrlIn = el('input', {
        class: 'input',
        style: 'flex:1;min-width:240px',
        placeholder: 'Paste a YouTube video link (without chapters)…',
        'data-yt-primary-url': item.id,
        'data-tip': 'Paste a YouTube video link without chapters — opens the video player cleanly so you can use the whole video or mark one Start & End range.',
        value: firstUrl,
        oninput: (e: Event) => {
          const val = (e.target as HTMLInputElement).value.trim();
          const live = getCurItem();
          live.youtubeUrl = val;
          if (!val) live.clips = [];
          syncBuildStatusDom(item.id);
          scheduleSave(false, item.id);
          if (autoCheckTimer) window.clearTimeout(autoCheckTimer);
          const p = parseLink(val);
          if (p && (p.kind === 'video' || p.kind === 'playlist') && !ytMetaCache.has(val)) {
            autoCheckTimer = window.setTimeout(() => void inspectYouTubeLink(val), 220);
          }
        },
        onchange: (e: Event) => {
          if (autoCheckTimer) { window.clearTimeout(autoCheckTimer); autoCheckTimer = null; }
          const val = (e.target as HTMLInputElement).value.trim();
          const live = getCurItem();
          live.youtubeUrl = val;
          if (val && !ytMetaCache.has(val)) void inspectYouTubeLink(val);
        },
      }) as HTMLInputElement;

      box.append(
        el('div', { class: 'row' },
          primaryUrlIn,
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            disabled: checkingNow,
            'data-yt-check-link': '1',
            'data-tip': 'Verify this YouTube link (ensures it has no chapters) and load the video player.',
            onclick: () => void inspectYouTubeLink(primaryUrlIn.value || getPrimaryUrl()),
          }, checkingNow ? 'Checking…' : 'Check Link'),
          togglePickerBtn,
        ),
      );
    }

    if (checkingNow) {
      box.append(el('div', { class: 'whisper-banner', 'data-yt-checking': '1' }, 'Checking YouTube link…'));
    }

    if (firstMeta && !isExploded) {
      box.append(
        el('div', { class: 'yt-meta-oneline', 'data-yt-meta-strip': '1' },
          el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, firstMeta.title),
          el('span', { class: 'muted', style: 'flex-shrink:0' }, `${firstMeta.channel || 'YouTube'} · Length: ${fmtMinSec(firstMeta.durationSec)}`),
        ),
      );
    }

    // ---- Built Clip Lookup for Exact-Length Floating PiP Review ----
    const getBuiltClipInfo = (liveItem: ProgramItem): { fileName: string; durationSec: number } | null => {
      const fileName = computeYouTubeClipFilename(liveItem, 0);
      if (!fileName) return null;
      const hit = ctx.loaded?.builtClipFiles?.[fileName];
      return hit ? { fileName, durationSec: hit.durationSec } : null;
    };

    const describeClipRange = (row: YtClipRow, chk: ReturnType<typeof validateYouTubeClip>): { rangeLabel: string; durationLabel?: string } => {
      if (row.mode === 'from-start') {
        const dur = Math.max(1, Number(row.firstSeconds) || 60);
        return { rangeLabel: `0:00 → ${fmtMinSec(dur)}`, durationLabel: fmtMinSec(dur) };
      }
      if (row.mode === 'range') {
        const sLbl = chk.startSec !== null ? fmtMinSec(chk.startSec) : '0:00';
        const eLbl = chk.endSec !== null ? fmtMinSec(chk.endSec) : 'End';
        return { rangeLabel: `${sLbl} → ${eLbl}`, durationLabel: chk.durationSec !== null ? fmtMinSec(chk.durationSec) : undefined };
      }
      return { rangeLabel: 'Whole video' };
    };

    let mountedVidId = '';
    let liveTimeSec = 0;
    let playerPause: (() => void) | null = null;
    let updatePlayheadUi: (() => void) | null = null;

    const playerSlot = el('div', { 'data-yt-player-slot': item.id });
    const singleBarHost = el('div');
    const invalidHost = el('div');

    const openExactClipReview = () => {
      const liveItem = getCurItem();
      const row = ensureSingleClip();
      if (!row) return;
      const chk = validateYouTubeClip(row);
      if (!chk.valid) {
        ctx.toast(
          chk.unmarked
            ? 'Mark a Start or End time above, or switch to Whole video first.'
            : `Fix your time range first: ${chk.error}`,
          'err',
        );
        return;
      }
      const desc = describeClipRange(row, chk);
      const builtHit = getBuiltClipInfo(liveItem);
      if (!builtHit) {
        const missing: ClipPipNeedsBuildItem[] = [{
          clipIndex: 0,
          label: liveItem.title || undefined,
          rangeLabel: desc.rangeLabel,
          durationLabel: desc.durationLabel,
        }];
        openClipPipNeedsBuildNotice({
          segmentTitle: liveItem.title || 'YouTube Segment',
          missingClips: missing,
          onBuildNow: () => { void buildSegment(getCurItem()); },
        });
        return;
      }
      const isAudioOut = liveItem.kind === 'mp3' || (liveItem.kind === 'mp4' && (liveItem.mp4Source === 'yt-visual' || liveItem.mp4Source === 'yt-visual-chapters'));
      const clipUrl = ctx.bridge.getProjectMediaUrl(ctx.loaded!.dir, `_program_data/clips/${builtHit.fileName}`);
      const posterUrl = ytMetaCache.get(firstUrl)?.thumbnailUrl || '';
      const entry: PipClipEntry = {
        clipIndex: 0,
        label: liveItem.title || '',
        sourceKind: isAudioOut ? 'built-audio' : 'local-video',
        localUrl: clipUrl,
        startSec: 0,
        endSec: null,
        sourceDurationSec: builtHit.durationSec > 0 ? builtHit.durationSec : (chk.durationSec ?? null),
        sourceRangeLabel: desc.rangeLabel,
        posterUrl,
      };
      openClipPipPreview({
        title: liveItem.title || 'YouTube Clip',
        entries: [entry],
        startEntryIdx: 0,
        mode: 'single',
        onWillPlay: () => { playerPause?.(); },
      });
    };

    const renderInvalidBanner = (row: YtClipRow) => {
      const chk = validateYouTubeClip(row);
      if (chk.valid || chk.unmarked) {
        invalidHost.replaceChildren();
        return;
      }
      invalidHost.replaceChildren(
        el('div', { class: 'yt-picker-summary is-invalid', 'data-yt-row-invalid': '0' },
          el('div', { class: 'row-between', style: 'gap:8px' },
            el('span', null, `⚠ ${chk.error}`),
            el('div', { class: 'row', style: 'gap:6px' },
              el('button', {
                type: 'button', class: 'btn sm', 'data-yt-fix-clear-end': '1',
                'data-tip': 'Clear the earlier End time so you can keep playing forward and mark a later End.',
                onclick: () => { unmarkClipEndpoint(row, 'end'); refreshSingleInPlace(true); },
              }, '✕ Clear End'),
              chk.canSwap && el('button', {
                type: 'button', class: 'btn sm primary', 'data-yt-fix-swap': '1',
                'data-tip': `Swap Start & End cleanly to ${row.endText} → ${row.startText}.`,
                onclick: () => { swapClipEndpoints(row); ctx.toast(`Swapped range to ${row.startText} → ${row.endText}!`, 'ok'); refreshSingleInPlace(true); },
              }, `⇄ Swap (${row.endText} → ${row.startText})`),
            ),
          ),
        ),
      );
    };

    const renderSingleClipBar = () => {
      if (!isValidatedReady) {
        singleBarHost.replaceChildren(
          !checkingNow
            ? el('p', { class: 'muted', style: 'margin:0;font-size:0.92em' }, 'Paste a YouTube video link (without chapters) above to load it here.')
            : el('span'),
        );
        invalidHost.replaceChildren();
        return;
      }
      const row = ensureSingleClip();
      if (!row) return;
      const chk = validateYouTubeClip(row);
      const knownDur = getKnownDurForUrl(firstUrl);

      const durBadgeEl = el('span', {
        class: chk.unmarked ? 'yt-clip-unmarked-pill' : 'badge ok',
        style: (chk.valid && (chk.durationSec !== null || (row.mode === 'whole' && knownDur))) || chk.unmarked ? '' : 'display:none',
        'data-yt-single-dur': '1',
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
        updatePlayheadUi?.();
        syncBuildStatusDom(item.id);
      };

      const modeSel = el('select', {
        class: 'select',
        'data-yt-clip-mode': '0',
        'data-tip': 'Use the whole YouTube video, the first N seconds, or a single Start → End range.',
        onchange: (e: Event) => {
          row.mode = (e.target as HTMLSelectElement).value as ClipMode;
          if (row.mode === 'whole') { row.startText = ''; row.endText = ''; }
          refreshSingleInPlace(true);
        },
      },
        el('option', { value: 'whole', selected: row.mode === 'whole' }, 'Whole video'),
        el('option', { value: 'from-start', selected: row.mode === 'from-start' }, 'First N seconds'),
        el('option', { value: 'range', selected: row.mode === 'range' }, 'Start → End range'),
      );

      const startIn = el('input', {
        class: 'input',
        style: 'width:98px;padding:6px 9px',
        placeholder: '0:00',
        value: row.startText || '',
        'data-yt-clip-start': '0',
        'data-tip': 'Optional Start timestamp (e.g. 0:30 or 1:15). Leave blank to start from 0:00.',
        oninput: (e: Event) => {
          row.startText = (e.target as HTMLInputElement).value;
          row.mode = 'range';
          syncValidityInPlace();
          scheduleSave(false, item.id);
        },
      }) as HTMLInputElement;

      const endIn = el('input', {
        class: 'input',
        style: 'width:98px;padding:6px 9px',
        placeholder: 'End',
        value: row.endText || '',
        'data-yt-clip-end': '0',
        'data-tip': 'Optional End timestamp (e.g. 2:45). Leave blank to play to the end of the video.',
        oninput: (e: Event) => {
          row.endText = (e.target as HTMLInputElement).value;
          row.mode = 'range';
          syncValidityInPlace();
          scheduleSave(false, item.id);
        },
      }) as HTMLInputElement;

      const rangeControls = row.mode === 'range'
        ? el('div', { class: 'row', style: 'gap:6px' },
            el('label', { class: 'row', style: 'gap:5px' }, 'Start:', startIn),
            row.startText?.trim() && el('button', {
              type: 'button', class: 'yt-mark-chip-x', 'aria-label': 'Clear Start', 'data-yt-clear-start': '1',
              'data-tip': 'Clear Start timestamp (reverts to Whole video if End is also blank).',
              onclick: () => { unmarkClipEndpoint(row, 'start'); refreshSingleInPlace(true); },
            }, '✕'),
            el('label', { class: 'row', style: 'gap:5px' }, 'End:', endIn),
            row.endText?.trim() && el('button', {
              type: 'button', class: 'yt-mark-chip-x', 'aria-label': 'Clear End', 'data-yt-clear-end': '1',
              'data-tip': 'Clear End timestamp (reverts to Whole video if Start is also blank).',
              onclick: () => { unmarkClipEndpoint(row, 'end'); refreshSingleInPlace(true); },
            }, '✕'),
            durBadgeEl,
          )
        : row.mode === 'from-start'
          ? el('label', { class: 'row', style: 'gap:6px' },
              'Seconds:',
              el('input', {
                class: 'input', type: 'number', min: 1, max: 7200, style: 'width:98px;padding:6px 9px', value: row.firstSeconds,
                'data-tip': 'How many seconds from the start of the video to include.',
                oninput: (e: Event) => {
                  row.firstSeconds = Math.max(1, Number((e.target as HTMLInputElement).value) || 60);
                  syncValidityInPlace();
                  scheduleSave(false, item.id);
                },
              }),
            )
          : el('div', { class: 'row', style: 'gap:8px' },
              el('span', { class: 'muted', style: 'font-size:0.9em' }, `Uses whole video → ${outputFileLabel}`),
              durBadgeEl,
            );

      const clipBuilt = Boolean(getBuiltClipInfo(getCurItem()));
      const reviewBtn = el('button', {
        type: 'button',
        class: `btn sm${clipBuilt ? ' ok' : ''}`,
        'data-yt-review-clip': '0',
        'data-yt-clip-built': clipBuilt ? '1' : '0',
        'data-tip': clipBuilt
          ? 'Play your exact built clip in a floating bottom-right mini preview window (exact clip length only!).'
          : 'Build this segment first so you can preview the exact built clip length (clicking now reminds you with 1-click Build).',
        onclick: () => openExactClipReview(),
      }, '▶ Review');

      singleBarHost.replaceChildren(
        el('div', { class: 'single-clip-bar', 'data-yt-single-clip': '1' },
          el('div', { class: 'row-between', style: 'gap:8px;flex-wrap:wrap' },
            el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, modeSel, rangeControls),
            reviewBtn,
          ),
        ),
      );
      renderInvalidBanner(row);
    };

    const refreshSingleInPlace = (shouldSave = true) => {
      updatePlayheadUi?.();
      renderSingleClipBar();
      syncBuildStatusDom(item.id);
      if (shouldSave) scheduleSave(false, item.id);
    };

    const mountOrUpdateMainPlayer = (forceRemount = false) => {
      const vidId = primaryLink && primaryLink.kind === 'video' ? primaryLink.id : '';
      if (!isPlayerExpanded() || !vidId) {
        if (playerSlot.childElementCount > 0) playerSlot.replaceChildren();
        mountedVidId = '';
        playerPause = null;
        updatePlayheadUi = null;
        return;
      }
      if (!forceRemount && mountedVidId === vidId && playerSlot.childElementCount > 0) {
        updatePlayheadUi?.();
        return;
      }
      mountedVidId = vidId;
      const directStream = ytFallbackStream.get(vidId);
      const row0 = ensureSingleClip();
      const initialSeek = row0 && row0.mode === 'range' ? (validateYouTubeClip(row0).startSec ?? 0) : 0;
      liveTimeSec = initialSeek;

      const timeReadout = el('span', { class: 'badge ok', 'data-yt-time-readout': '1' }, `Current time: ${fmtSecClock(liveTimeSec)}`);
      const setStartBtn = el('button', {
        type: 'button', class: 'btn sm primary', 'data-yt-mark-start': '1',
        'data-tip': 'Mark the video’s current time as Start for this segment (click again at the same second to clear Start).',
      }, `Mark Start Here (${fmtSecClock(liveTimeSec)})`) as HTMLButtonElement;
      const setEndBtn = el('button', {
        type: 'button', class: 'btn sm primary', 'data-yt-mark-end': '1',
        'data-tip': 'Mark the video’s current time as End for this segment (click again at the same second to clear End).',
      }, `Mark End Here (${fmtSecClock(liveTimeSec)})`) as HTMLButtonElement;

      const syncTimeUi = (sec?: number) => {
        if (typeof sec === 'number') liveTimeSec = Math.max(0, sec);
        const lbl = fmtSecClock(liveTimeSec);
        timeReadout.textContent = `Current time: ${lbl}`;
        const r = ensureSingleClip();
        const sMatch = Boolean(r && r.mode === 'range' && (r.startText || '').trim() === lbl);
        const eMatch = Boolean(r && r.mode === 'range' && (r.endText || '').trim() === lbl);
        setStartBtn.textContent = sMatch ? `✓ Unmark Start (${lbl})` : `Mark Start Here (${lbl})`;
        setEndBtn.textContent = eMatch ? `✓ Unmark End (${lbl})` : `Mark End Here (${lbl})`;
      };
      updatePlayheadUi = () => syncTimeUi();

      const playerHost = el('div', { class: 'yt-embed-wrap' });
      let seekBy: (d: number) => void = () => {};

      if (directStream) {
        const v = el('video', { src: directStream, controls: true, preload: 'metadata' }) as HTMLVideoElement;
        v.addEventListener('loadedmetadata', () => {
          if (Number.isFinite(v.duration) && v.duration > 0) {
            ytVideoDurCache.set(vidId, v.duration);
            renderSingleClipBar();
          }
          if (initialSeek > 0) { v.currentTime = initialSeek; syncTimeUi(initialSeek); }
        }, { once: true });
        v.ontimeupdate = () => syncTimeUi(v.currentTime || 0);
        v.onpause = () => syncTimeUi(v.currentTime || 0);
        seekBy = (d) => { v.currentTime = Math.max(0, (v.currentTime || 0) + d); syncTimeUi(v.currentTime); };
        playerPause = () => v.pause();
        playerHost.append(v);
      } else {
        const startParam = initialSeek > 0 ? `&start=${Math.floor(initialSeek)}` : '';
        const ifr = el('iframe', {
          src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vidId)}?enablejsapi=1&rel=0&modestbranding=1${startParam}`,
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
          if (typeof ev.data !== 'string' || (!ev.data.includes('currentTime') && !ev.data.includes('duration'))) return;
          try {
            const msg = JSON.parse(ev.data);
            const d = msg?.info?.duration;
            if (typeof d === 'number' && Number.isFinite(d) && d > 0 && !ytVideoDurCache.has(vidId)) {
              ytVideoDurCache.set(vidId, d);
              renderSingleClipBar();
            }
            const t = msg?.info?.currentTime;
            if (typeof t === 'number' && Number.isFinite(t)) syncTimeUi(t);
          } catch { /* ignore */ }
        };
        window.addEventListener('message', onMsg);
        ifr.onload = () => { ifr.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: `${item.id}:${vidId}` }), '*'); };
        seekBy = (d) => { const target = Math.max(0, liveTimeSec + d); sendYt('seekTo', [target, true]); syncTimeUi(target); };
        playerPause = () => sendYt('pauseVideo');
        playerHost.append(ifr);
      }

      setStartBtn.onclick = () => {
        const row = ensureSingleClip();
        if (!row) return;
        const lbl = fmtSecClock(liveTimeSec);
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
        refreshSingleInPlace(true);
      };

      setEndBtn.onclick = () => {
        const row = ensureSingleClip();
        if (!row) return;
        const lbl = fmtSecClock(liveTimeSec);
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
        refreshSingleInPlace(true);
      };

      const fallbackBtn = el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'If YouTube says "Video unavailable" inside the embedded box, click here to load a direct playable stream instead.',
        onclick: async () => {
          try {
            ctx.toast('Loading direct playable stream…', 'info');
            const res = await ctx.bridge.resolveYouTubeStreamUrl(firstUrl);
            ytFallbackStream.set(vidId, res.streamUrl);
            mountOrUpdateMainPlayer(true);
          } catch (e: any) {
            ctx.toast(e?.message || 'Could not load direct stream.', 'err');
          }
        },
      }, directStream ? 'Reload Direct Stream' : 'Video blocked? Stream Directly');

      syncTimeUi();

      playerSlot.replaceChildren(
        el('div', { class: 'yt-picker-box', 'data-yt-workspace': item.id },
          playerHost,
          el('div', { class: 'row', style: 'gap:6px' },
            timeReadout,
            el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Jump back 5 seconds in the video.', onclick: () => seekBy(-5) }, '−5s'),
            el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Step back 1 second for fine timing.', onclick: () => seekBy(-1) }, '−1s'),
            el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Step forward 1 second for fine timing.', onclick: () => seekBy(1) }, '+1s'),
            el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Jump forward 5 seconds in the video.', onclick: () => seekBy(5) }, '+5s'),
            setStartBtn,
            setEndBtn,
            fallbackBtn,
          ),
        ),
      );
    };

    mountOrUpdateMainPlayer(true);
    renderSingleClipBar();
    box.append(playerSlot, singleBarHost, invalidHost);

    if (ytLoginNeededItems.has(item.id)) {
      const browserName = ctx.bridge.platform === 'windows' ? 'Microsoft Edge' : 'Google Chrome';
      const browserVal = ctx.bridge.platform === 'windows' ? 'edge' : 'chrome';
      box.append(
        el('div', { class: 'whisper-banner row-between' },
          el('span', null, `YouTube asked to confirm sign-in for this video. Turn on ${browserName} login and retry?`),
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-tip': `Allow Program Builder to use your existing ${browserName} YouTube sign-in and immediately retry building this segment.`,
            onclick: async () => {
              ctx.settings = await ctx.bridge.saveSettings({ ytCookiesBrowser: browserVal });
              ytLoginNeededItems.delete(item.id);
              await buildSegment(item);
            },
          }, `Use my ${browserName} Login & Retry`),
        ),
      );
    }

    return box;
  }

  const hiddenSourceIds = getBuildingBlockSourceIds(project.items);

  // ---- Render Individual Self-Contained Segment Card ----
  function renderPanelCard(item: ProgramItem, idx: number): HTMLElement {
    const plan = serialPlan.get(item.id);
    const isNonFile = item.kind === 'slide' || item.kind === 'stop';
    const isHiddenSource = hiddenSourceIds.has(item.id);
    const segMeta = getSegmentTypeMeta(item);
    const fileLabel = isHiddenSource
      ? `${item.title} (Building-Block Source)`
      : plan
        ? plan.fileName
        : item.kind === 'stop'
          ? 'Concert Auto-Pause (No File Created)'
          : 'Intermission / Live Talk Slide';
    const serialBadge = isHiddenSource ? 'SOURCE' : (plan ? plan.serialLabel : (item.kind === 'stop' ? 'PAUSE' : 'SLIDE'));
    const badgeClass = `rail-num ${isHiddenSource ? 'source' : item.kind === 'stop' ? 'stop' : item.kind === 'slide' ? 'slide' : ''}`;
    const built = loaded!.built[item.id];
    const dag = getDagEval(item);
    const ready = dag.status === 'ready';
    const isBusy = previewBusyItemId === item.id || busyItemId === item.id;
    const expanded = ctx.activeItemId === item.id;

    const statusBadge = item.kind === 'stop'
      ? el('span', { class: 'badge ok', 'data-tip': 'This Concert Auto-Pause needs no audio file — Concert Mode automatically pauses here until you click PLAY.' }, 'Auto-Pause Ready ✓')
      : item.kind === 'slide'
        ? el('span', { class: 'badge ok', 'data-tip': 'Displayed cleanly in Concert Mode without creating a numbered audio file.' }, 'Slide Ready')
        : el('span', {
            class: `badge ${ready ? 'ok' : 'warn'}`,
            'data-panel-status': item.id,
            'data-tip': dag.reason,
          }, ready
            ? `Ready ✓${built?.durationSec ? ` · ${fmtMinSec(built.durationSec)}` : ''}`
            : (built ? 'Needs Rebuild' : 'Needs Build'));

    // Consistent single Makefile Build button right in the header of every playable segment!
    // ALWAYS labeled "Build Segment": bright green & clickable when Needs Build, automatically grayed out when Ready ✓!
    const buildHeaderBtn = !isNonFile
      ? el('button', {
          type: 'button',
          class: `btn sm ${isBusy || ready ? '' : 'ok'}`,
          disabled: isBusy || ready,
          'data-build-segment-btn': item.id,
          'data-tip': ready
            ? 'This segment’s output file is already built and up to date — automatically activates whenever you change any input.'
            : dag.reason,
          onclick: () => void buildSegment(getLiveItem(item.id) || item),
        }, isBusy ? 'Building…' : 'Build Segment')
      : null;

    // Collapsed view: crisp single row showing exact NN_filename + status + Build Segment + Move Up/Down + Edit!
    if (!expanded) {
      return el('article', { class: 'card panel-card', 'data-panel-id': item.id },
        el('div', { class: 'panel-head' },
          el('div', { class: 'row', style: 'flex:1;min-width:0' },
            el('span', { class: badgeClass }, serialBadge),
            el('div', { class: 'col', style: 'gap:2px;min-width:0' },
              el('strong', { style: 'font-size:1.06em' }, fileLabel),
              el('span', { class: 'muted' }, [item.title, item.artist, built?.durationSec ? fmtMinSec(built.durationSec) : ''].filter(Boolean).join(' · ')),
            ),
          ),
          el('div', { class: 'row' },
            statusBadge,
            buildHeaderBtn,
            el('button', { type: 'button', class: 'btn sm', disabled: idx === 0, 'data-tip': 'Move this segment earlier in the concert order (all 01_, 02_, 03_ numbers update automatically).', onclick: () => void moveItem(idx, -1) }, '↑ Up'),
            el('button', { type: 'button', class: 'btn sm', disabled: idx === project.items.length - 1, 'data-tip': 'Move this segment later in the concert order (all 01_, 02_, 03_ numbers update automatically).', onclick: () => void moveItem(idx, 1) }, '↓ Down'),
            el('button', { type: 'button', class: 'btn sm primary', 'data-tip': 'Expand this segment to edit its script, YouTube link, Display Cards, or Printed Booklet Note.', onclick: () => { closeClipPipPreview(); ctx.activeItemId = item.id; ctx.render(); } }, 'Edit Segment'),
          ),
        ),
      );
    }

    // Expanded Self-Contained Segment Editor
    const card = el('article', { class: 'card panel-card active', 'data-panel-id': item.id });

    const headerSub = item.kind === 'stop'
      ? 'Independent Concert Auto-Pause segment: automatically activates PAUSE in Concert & Rehearsal Mode until someone clicks PLAY or presses Spacebar. Creates no MP3 file and is omitted when copying files to USB or a folder.'
      : item.kind === 'slide'
        ? 'Displays cleanly during Concert Mode (never breaks 01_/02_ numbering)'
        : isHiddenSource
          ? 'Building-block source for a Combine Existing Segments track — stays editable here, auto-rebuilds combined output on change, and does not play twice!'
          : `${segMeta.name} (${segMeta.pill}) · Changing any input marks this segment Needs Build`;
    card.append(
      el('div', { class: 'panel-head', style: 'border-bottom:1.5px solid var(--border);padding-bottom:12px' },
        el('div', { class: 'row' },
          el('span', { class: badgeClass, style: 'font-size:1.05em;padding:5px 11px' }, serialBadge),
          el('div', { class: 'col', style: 'gap:2px' },
            el('strong', { 'data-panel-filename': item.id, style: 'font-size:1.15em;color:var(--accent)' }, fileLabel),
            el('span', { class: 'muted' }, headerSub),
          ),
        ),
        el('div', { class: 'row' },
          statusBadge,
          buildHeaderBtn,
          el('button', { type: 'button', class: 'btn sm', disabled: idx === 0, 'data-tip': 'Move this segment up one place in the concert order (automatically renumbers all files on disk without rebuilding).', onclick: () => void moveItem(idx, -1) }, '↑ Move Up'),
          el('button', { type: 'button', class: 'btn sm', disabled: idx === project.items.length - 1, 'data-tip': 'Move this segment down one place in the concert order (automatically renumbers all files on disk without rebuilding).', onclick: () => void moveItem(idx, 1) }, '↓ Move Down'),
          el('button', { type: 'button', class: 'btn sm danger', 'data-tip': 'Remove this segment from the program (you can Undo Remove right away if clicked by mistake).', onclick: () => void removeItemById(item.id) }, 'Remove'),
        ),
      ),
    );

    const body = el('div', { class: 'panel-body' });

    // Name (after underscore!) & Optional Composer/Artist or Screen Message
    const titleInput = el('input', {
      class: 'input',
      style: 'flex:2;min-width:220px;font-weight:700',
      placeholder: item.kind === 'stop'
        ? 'Pause label (e.g. Pause & Introduce Chopin, Q&A Break, Tea Break)'
        : 'Name after the number (e.g. Intro, Moonlight Sonata, Blank 5s)',
      'data-tip': item.kind === 'stop'
        ? 'Give this Concert Auto-Pause a clear name so you recognize it in the Program Order list.'
        : 'The name of this segment (forms the part of the filename after 01_ and appears in your printed Program Notes and Concert Mode title bar).',
      value: item.title,
      oninput: (e: Event) => {
        item.title = (e.target as HTMLInputElement).value;
        ytAutoTitledItems.delete(item.id);
        const livePlan = computeContiguousSerialPlan(project.items, true).get(item.id);
        const fnEl = card.querySelector(`[data-panel-filename="${item.id}"]`);
        if (fnEl && livePlan) fnEl.textContent = livePlan.fileName;
        scheduleSave(false, item.id);
      },
      onblur: () => {
        void checkAlreadyPlayed(item);
        void ctx.saveProjectNow();
      },
    });
    const artistInput = item.kind !== 'pause'
      ? el('input', {
          class: 'input',
          style: 'flex:1;min-width:180px',
          placeholder: item.kind === 'stop'
            ? 'Optional on-screen message while paused (leave blank for Program Title)'
            : item.kind === 'slide'
              ? 'Subtitle (e.g. Refreshments for 10 min)'
              : 'Composer / Artist (optional)',
          'data-tip': item.kind === 'stop'
            ? 'Optional calm headline shown on the audience projector while paused (if blank, displays your Concert Title).'
            : 'Optional composer or performer name shown on printed Program Notes and the Concert Mode video title bar.',
          value: isNonFile ? (item.slideSubtitle || '') : (item.artist || ''),
          oninput: (e: Event) => {
            const val = (e.target as HTMLInputElement).value;
            if (isNonFile) item.slideSubtitle = val; else item.artist = val;
            scheduleSave(false, item.id);
          },
        })
      : null;

    body.append(renderSegmentIoBanner(ctx, item));

    body.append(el('div', { class: 'row' }, el('strong', null, item.kind === 'stop' ? 'Label:' : 'Name:'), titleInput, artistInput));

    const pastHits = alreadyPlayedCache.get(item.id) || [];
    if (pastHits.length > 0) {
      const h0 = pastHits[0];
      body.append(
        el('div', { class: 'whisper-banner' },
          `Note: You played "${h0.itemTitle}" before in "${h0.projectTitle}"${h0.eventDate ? ` (${h0.eventDate})` : ''}.`,
        ),
      );
    }

    // ---- Shared Reusable Focused Sub-Editors ----
    const renderTtsScriptBox = (targetItem: ProgramItem): HTMLElement => {
      const box = el('div', { class: 'col', style: 'gap:10px' });
      const installedVoices = ctx.voices.filter((v) => v.installed);
      const voiceOptions = installedVoices.length ? installedVoices : ctx.voices.filter((v) => v.starter);
      const invalidatePreviewAndStatus = (opts?: { autoRefresh?: boolean; debounceMs?: number }) => {
        const live = getLiveItem(targetItem.id) || targetItem;
        const hadLoadedPreview = Boolean(
          (ttsPreview && ttsPreview.itemId === live.id)
          || previewAbortItemId === live.id
          || previewRefreshTimer !== null,
        );
        const wasPlaying = Boolean(ttsPreview && ttsPreview.itemId === live.id && !ttsPreview.audio.paused && !ttsPreview.audio.ended);
        if (ttsPreview?.itemId === live.id || previewAbortItemId === live.id) {
          stopTtsPreviewAudio();
        } else if (previewRefreshTimer) {
          window.clearTimeout(previewRefreshTimer);
          previewRefreshTimer = null;
        }
        syncTtsPreviewDom(live, ctx);
        syncBuildStatusDom(live.id);
        if (opts?.autoRefresh && hadLoadedPreview) {
          const delay = Math.max(0, opts.debounceMs ?? 0);
          const runRefresh = () => {
            previewRefreshTimer = null;
            const cur = getLiveItem(live.id);
            if (!cur) return;
            void playOrPauseTtsPreview(cur, true, { autoPlay: wasPlaying, forceSynthesize: true });
          };
          if (delay > 0) previewRefreshTimer = window.setTimeout(runRefresh, delay);
          else runRefresh();
        }
      };

      const voiceSel = el('select', {
        class: 'select',
        style: 'flex:1;min-width:260px',
        'data-tip': 'Choose which English announcer voice reads your script aloud (Indian, British, or American studio voices).',
        onchange: (e: Event) => {
          const live = getLiveItem(targetItem.id) || targetItem;
          live.voiceId = (e.target as HTMLSelectElement).value;
          invalidatePreviewAndStatus({ autoRefresh: true, debounceMs: 50 });
          scheduleSave(true);
        },
      }, ...voiceOptions.map((v) => el('option', { value: v.id, selected: targetItem.voiceId === v.id }, v.label)));

      const curV = desktopVoiceById(targetItem.voiceId);
      const curWarmth = targetItem.accentWarmth ?? 0.16;
      const warmthMatchesStd = DESKTOP_ACCENT_WARMTHS.some(([val]) => Math.abs(curWarmth - Number(val)) < 0.03);
      const warmthOptions: Array<[string, string]> = warmthMatchesStd
        ? DESKTOP_ACCENT_WARMTHS
        : [...DESKTOP_ACCENT_WARMTHS, [curWarmth.toFixed(2), `Saved (${Math.round(curWarmth * 100)}%)`]];
      const warmthSel = curV?.blend
        ? el('select', {
            class: 'select',
            'data-accent-select': '1',
            'data-tip': 'Fine-tune how subtle or warm the Indian English cadence sounds (16% Ultra-subtle Studio is recommended; 35% and 60% give a noticeably warmer Indian tone).',
            onchange: (e: Event) => {
              const live = getLiveItem(targetItem.id) || targetItem;
              live.accentWarmth = Number((e.target as HTMLSelectElement).value);
              invalidatePreviewAndStatus({ autoRefresh: true, debounceMs: 0 });
              scheduleSave(false, live.id);
            },
          }, ...warmthOptions.map(([val, lbl]) => el('option', { value: val, selected: Math.abs(curWarmth - Number(val)) < 0.03 }, `Accent: ${lbl}`)))
        : null;

      const speedControl = createSyncedPaceControl({
        value: targetItem.speed || 0.96,
        onChange: (sp) => {
          const live = getLiveItem(targetItem.id) || targetItem;
          live.speed = sp;
          invalidatePreviewAndStatus({ autoRefresh: true, debounceMs: 350 });
          scheduleSave(false, live.id);
        },
      });

      const ttsInput = getEffectiveTtsInput(targetItem, ctx);
      const curPrev = ttsPreview && ttsPreview.itemId === targetItem.id && ttsPreview.cacheKey === ttsInput.cacheKey ? ttsPreview : null;
      const prevPlaying = Boolean(curPrev && !curPrev.audio.paused && !curPrev.audio.ended);
      const prevDur = curPrev ? Math.max(0.1, Number.isFinite(curPrev.audio.duration) && curPrev.audio.duration > 0 ? curPrev.audio.duration : curPrev.durationSec) : 1;
      const prevCur = curPrev ? Math.min(prevDur, Math.max(0, curPrev.audio.currentTime || 0)) : 0;
      const isPrevBusy = previewBusyItemId === targetItem.id || isBusy;

      const previewBar = el('div', { class: 'tts-preview-bar', 'data-tts-preview-bar': targetItem.id },
        el('button', {
          type: 'button',
          class: `btn sm ${prevPlaying ? 'primary' : ''}`,
          disabled: isPrevBusy,
          'data-tts-play-btn': '1',
          'data-tip': prevPlaying
            ? 'Pause the spoken script preview right here — click Play anytime to continue from this exact spot.'
            : 'Play everything in your text box aloud (including all breath pauses) using your chosen voice, accent, and pace.',
          onclick: () => void playOrPauseTtsPreview(getLiveItem(targetItem.id) || targetItem, false),
        }, isPrevBusy ? 'Preparing…' : svgIcon(prevPlaying ? 'pause' : 'play'), isPrevBusy ? '' : (prevPlaying ? 'Pause' : 'Play')),
        el('button', {
          type: 'button',
          class: 'btn sm',
          disabled: isPrevBusy,
          'data-tts-restart-btn': '1',
          'data-tip': 'Jump straight back to 0:00 and play your spoken script from the very beginning.',
          onclick: () => void playOrPauseTtsPreview(getLiveItem(targetItem.id) || targetItem, true),
        }, svgIcon('restart'), 'From Start'),
        el('input', {
          type: 'range',
          class: 'tts-scrub',
          min: '0',
          max: curPrev ? prevDur.toFixed(2) : '1',
          step: '0.1',
          value: curPrev ? prevCur.toFixed(2) : '0',
          disabled: !curPrev,
          'aria-label': 'Spoken preview position',
          'data-tts-scrub': '1',
          'data-tip': 'Drag to jump to any spot in your spoken script preview.',
          oninput: (e: Event) => {
            if (ttsPreview && ttsPreview.itemId === targetItem.id) {
              ttsPreview.audio.currentTime = Number((e.target as HTMLInputElement).value) || 0;
              syncTtsPreviewDom(targetItem, ctx);
            }
          },
        }),
        el('span', { class: 'tts-time', 'data-tts-time': '1' }, curPrev ? `${fmtSecClock(prevCur)} / ${fmtSecClock(prevDur)}` : '0:00'),
      );

      box.append(
        el('div', { class: 'row' }, voiceSel, warmthSel, speedControl),
        el('div', { class: 'row' },
          previewBar,
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Download additional British, American, or Indian English voices to keep permanently offline on your computer.',
            onclick: () => ctx.openVoiceManagerModal(),
          }, 'Get More Voices…'),
        ),
      );

      const nar0 = richHtmlToNarration(targetItem.ttsHtml);
      const paceInfo = el('span', { class: 'muted' }, `Estimated speech time: ~${fmtMinSec(estimateNarrationSeconds(nar0, targetItem.speed))} (${countNarrationWords(nar0)} words)`);
      const rte = el('div', {
        class: 'rte-area',
        contenteditable: 'true',
        html: targetItem.ttsHtml || '',
      });

      const syncScriptChanges = () => {
        targetItem.ttsHtml = rte.innerHTML;
        const n = richHtmlToNarration(targetItem.ttsHtml);
        paceInfo.textContent = `Estimated speech time: ~${fmtMinSec(estimateNarrationSeconds(n, targetItem.speed))} (${countNarrationWords(n)} words)`;
        invalidatePreviewAndStatus();
        scheduleSave(false, targetItem.id);
      };

      // Preserve exact caret range inside `rte` even when clicking the Custom pause input on the toolbar!
      let savedRange: Range | null = null;
      const captureCaret = () => {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const r = sel.getRangeAt(0);
          if (rte.contains(r.commonAncestorContainer)) {
            savedRange = r.cloneRange();
          }
        }
      };
      rte.addEventListener('input', () => { captureCaret(); syncScriptChanges(); });
      rte.addEventListener('keyup', captureCaret);
      rte.addEventListener('mouseup', captureCaret);
      rte.addEventListener('blur', captureCaret);

      // Ensure any pre-existing pause chips in loaded HTML carry a helpful click-to-edit tooltip
      rte.querySelectorAll<HTMLElement>('.pb-inline-pause').forEach((chip) => {
        const lbl = formatPauseSeconds(Number(chip.getAttribute('data-pause')) || 0.5);
        chip.setAttribute('data-pause', lbl);
        chip.setAttribute('contenteditable', 'false');
        if (!chip.getAttribute('data-tip')) {
          chip.setAttribute('data-tip', `Exact ${lbl}s absolute breath pause (independent of speaking pace) — click to change duration or remove.`);
        }
      });

      const openPauseChipPopover = (chipEl: HTMLElement) => {
        closePauseChipPopover();
        const curSec = normalizePauseSeconds(Number(chipEl.getAttribute('data-pause')) || 0.5);
        const curLbl = formatPauseSeconds(curSec);

        const applyDuration = (raw: number) => {
          const next = normalizePauseSeconds(raw);
          const nextLbl = formatPauseSeconds(next);
          chipEl.setAttribute('data-pause', nextLbl);
          chipEl.setAttribute('data-tip', `Exact ${nextLbl}s absolute breath pause (independent of speaking pace) — click to change duration or remove.`);
          chipEl.textContent = `${nextLbl}s pause`;
          syncScriptChanges();
          closePauseChipPopover();
          ctx.toast(`Updated breath pause to ${nextLbl}s`, 'info');
        };

        const popInput = el('input', {
          type: 'number',
          class: 'input rte-pause-input',
          min: '0.1',
          max: '30',
          step: '0.1',
          value: curLbl,
          'aria-label': 'Edit breath pause seconds',
          'data-pause-pop-input': '1',
          'data-tip': 'Type any exact silence duration in absolute seconds (0.1 to 30s) and press Enter or click Apply.',
          onkeydown: (ev: KeyboardEvent) => {
            if (ev.key === 'Enter') {
              ev.preventDefault();
              const v = Number(popInput.value);
              if (!Number.isFinite(v) || v < 0.1 || v > 30) {
                ctx.toast('Please enter a pause between 0.1 and 30 seconds.', 'err');
                return;
              }
              applyDuration(v);
            }
          },
        }) as HTMLInputElement;

        const pop = el('div', {
          id: 'pb-pause-popover',
          class: 'pb-pause-popover',
          role: 'dialog',
          'aria-label': 'Adjust breath pause',
          'data-pause-popover': '1',
        },
          el('div', { class: 'row-between', style: 'gap:8px' },
            el('strong', { style: 'font-size:0.9em' }, 'Breath Pause (exact seconds)'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'aria-label': 'Close pause editor',
              'data-tip': 'Close this pause adjuster.',
              onclick: () => closePauseChipPopover(),
            }, '✕'),
          ),
          el('div', { class: 'row', style: 'gap:5px;flex-wrap:wrap' },
            ...BREATH_PAUSE_PRESETS.map((s) =>
              el('button', {
                type: 'button',
                class: `btn sm ${Math.abs(curSec - s) < 0.005 ? 'primary' : ''}`,
                'data-pause-pop-preset': String(s),
                'data-tip': `Change this breath pause to an exact ${s}-second silence.`,
                onclick: () => applyDuration(s),
              }, `${s}s`),
            ),
          ),
          el('div', { class: 'row', style: 'gap:6px' },
            el('span', { class: 'muted', style: 'font-size:0.86em' }, 'Custom:'),
            popInput,
            el('span', { class: 'muted', style: 'font-size:0.86em' }, 's'),
            el('button', {
              type: 'button',
              class: 'btn sm primary',
              'data-pause-pop-apply': '1',
              'data-tip': 'Apply your custom exact-second duration to this breath pause chip.',
              onclick: () => {
                const v = Number(popInput.value);
                if (!Number.isFinite(v) || v < 0.1 || v > 30) {
                  ctx.toast('Please enter a pause between 0.1 and 30 seconds.', 'err');
                  return;
                }
                applyDuration(v);
              },
            }, 'Apply'),
            el('button', {
              type: 'button',
              class: 'btn sm danger',
              'data-pause-pop-remove': '1',
              'data-tip': 'Remove this breath pause chip from your script.',
              onclick: () => {
                chipEl.remove();
                syncScriptChanges();
                closePauseChipPopover();
                ctx.toast('Removed breath pause', 'info');
              },
            }, 'Remove'),
          ),
        );

        document.body.append(pop);
        activePausePopover = pop;

        // Clamp popover neatly above or below the clicked chip inside the live viewport
        const ar = chipEl.getBoundingClientRect();
        const pr = pop.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const pad = 12;
        const left = Math.max(pad, Math.min(vw - pr.width - pad, ar.left));
        const spaceBelow = vh - ar.bottom - pad;
        const top = spaceBelow >= pr.height + 6 || spaceBelow >= ar.top - pad
          ? Math.min(vh - pr.height - pad, ar.bottom + 6)
          : Math.max(pad, ar.top - pr.height - 6);
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
      };

      rte.addEventListener('click', (e: MouseEvent) => {
        const chip = (e.target as HTMLElement | null)?.closest('.pb-inline-pause') as HTMLElement | null;
        if (chip && rte.contains(chip)) {
          e.preventDefault();
          e.stopPropagation();
          openPauseChipPopover(chip);
        }
      });

      const execRte = (c: string) => {
        rte.focus();
        document.execCommand(c);
        targetItem.ttsHtml = rte.innerHTML;
        scheduleSave(false, targetItem.id);
      };

      const insertPause = (rawSec: number) => {
        const sec = normalizePauseSeconds(rawSec);
        closePauseChipPopover();
        rte.focus();
        const sel = window.getSelection();
        let range: Range;
        if (savedRange && rte.contains(savedRange.commonAncestorContainer)) {
          range = savedRange.cloneRange();
        } else if (sel && sel.rangeCount > 0 && rte.contains(sel.getRangeAt(0).commonAncestorContainer)) {
          range = sel.getRangeAt(0).cloneRange();
        } else {
          range = document.createRange();
          range.selectNodeContents(rte);
          range.collapse(false);
        }
        range.deleteContents();
        const beforeSp = document.createTextNode(' ');
        const chip = createPauseChipElement(sec);
        const afterSp = document.createTextNode(' ');
        const frag = document.createDocumentFragment();
        frag.append(beforeSp, chip, afterSp);
        range.insertNode(frag);

        const nextRange = document.createRange();
        nextRange.setStartAfter(afterSp);
        nextRange.collapse(true);
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(nextRange);
        }
        savedRange = nextRange.cloneRange();
        syncScriptChanges();
      };

      const customPauseInput = el('input', {
        type: 'number',
        class: 'input rte-pause-input',
        min: '0.1',
        max: '30',
        step: '0.1',
        value: '0.4',
        'aria-label': 'Custom breath pause seconds',
        'data-pause-custom-input': '1',
        'data-tip': 'Type any exact breath pause in absolute seconds (0.1 to 30s — completely independent of speaking speed), then press Enter or click + Add.',
        onkeydown: (ev: KeyboardEvent) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            submitCustomPause();
          }
        },
      }) as HTMLInputElement;

      const submitCustomPause = () => {
        const val = Number(customPauseInput.value);
        if (!Number.isFinite(val) || val < 0.1 || val > 30) {
          ctx.toast('Please enter a custom pause between 0.1 and 30 seconds.', 'err');
          customPauseInput.focus();
          return;
        }
        insertPause(val);
      };

      const rteBar = el('div', { class: 'rte-bar' },
        el('button', { type: 'button', class: 'btn sm', onmousedown: (e: MouseEvent) => e.preventDefault(), 'data-tip': 'Make selected words Bold in your reading script.', onclick: () => execRte('bold') }, el('strong', null, 'B')),
        el('button', { type: 'button', class: 'btn sm', onmousedown: (e: MouseEvent) => e.preventDefault(), 'data-tip': 'Make selected words Italic in your reading script.', onclick: () => execRte('italic') }, el('em', null, 'I')),
        el('span', { class: 'muted', style: 'margin-left:6px' }, 'Add breath pause:'),
        ...BREATH_PAUSE_PRESETS.map((s) =>
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-pause-preset': String(s),
            onmousedown: (e: MouseEvent) => e.preventDefault(),
            'data-tip': `Insert an exact ${s}-second silent breath pause at your cursor (absolute seconds, unaffected by speaking pace).`,
            onclick: () => insertPause(s),
          }, `+ ${s}s`),
        ),
        el('span', { class: 'rte-custom-pause' },
          customPauseInput,
          el('span', { class: 'muted', style: 'font-size:0.88em' }, 's'),
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-pause-custom-add': '1',
            'data-tip': 'Insert your custom exact-second breath pause right at your cursor position in the script.',
            onclick: () => submitCustomPause(),
          }, '+ Add'),
        ),
      );
      box.append(el('div', null, rteBar, rte));
      box.append(
        el('div', { class: 'row-between' },
          paceInfo,
          el('span', { class: 'muted', style: 'font-size:0.9em' }, 'Click Play above to preview, then click Build Segment at the top to save.'),
        ),
      );
      return box;
    };

    const renderMicRecorderBox = (targetItem: ProgramItem): HTMLElement => {
      const isThisRec = recItemId === targetItem.id;
      const st = isThisRec ? recStatus : 'idle';
      const recBox = el('div', { class: 'card col', style: 'background:var(--surface-2);padding:14px 16px;gap:12px' });

      const startMicRecording = async () => {
        resetVoiceRecorder(targetItem.id);
        try {
          if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone recording is not available on this device.');
          const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
          recStream = stream;
          const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find(
            (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
          ) || '';
          recMimeExt = preferredMime.includes('ogg') ? 'ogg' : 'webm';
          const mr = preferredMime ? new MediaRecorder(stream, { mimeType: preferredMime }) : new MediaRecorder(stream);
          recRecorder = mr;
          recChunks = [];
          mr.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) recChunks.push(ev.data); };
          mr.onstop = () => {
            recBlob = new Blob(recChunks, { type: mr.mimeType || 'audio/webm' });
            recTakeToken = `take_${Date.now().toString(36)}`;
            if (recPreviewUrl) URL.revokeObjectURL(recPreviewUrl);
            recPreviewUrl = URL.createObjectURL(recBlob);
            recStatus = 'recorded';
            teardownMicHardware();
            ctx.render();
          };
          mr.start(250);
          recStatus = 'recording';
          recElapsedSec = 0;
          recTimer = window.setInterval(() => {
            if (recStatus === 'recording') {
              recElapsedSec++;
              const clk = document.querySelector(`[data-rec-clock="${targetItem.id}"]`);
              if (clk) clk.textContent = fmtSecClock(recElapsedSec);
            }
          }, 1000);
          try {
            const AC = window.AudioContext || (window as any).webkitAudioContext;
            if (AC) {
              const ac: AudioContext = new AC();
              recAudioCtx = ac;
              const src = ac.createMediaStreamSource(stream);
              const an = ac.createAnalyser();
              an.fftSize = 256;
              src.connect(an);
              const data = new Uint8Array(an.frequencyBinCount);
              const tickMeter = () => {
                if (recStatus === 'recording') {
                  an.getByteTimeDomainData(data);
                  let peak = 0;
                  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128));
                  const pct = Math.min(100, Math.round((peak / 90) * 100));
                  const bar = document.querySelector(`[data-mic-meter="${targetItem.id}"]`) as HTMLElement | null;
                  if (bar) bar.style.width = `${Math.max(4, pct)}%`;
                }
                if (recStatus === 'recording' || recStatus === 'paused') recRaf = window.requestAnimationFrame(tickMeter);
              };
              recRaf = window.requestAnimationFrame(tickMeter);
            }
          } catch { /* meter optional */ }
          ctx.render();
        } catch (err: any) {
          teardownMicHardware();
          recItemId = targetItem.id;
          recStatus = 'idle';
          recErrorMsg = err?.message || 'Could not access your microphone. Please check that a microphone is plugged in.';
          ctx.toast(recErrorMsg, 'err');
          ctx.render();
        }
      };

      recBox.append(
        el('p', { class: 'muted', style: 'margin:0' },
          'Speak naturally into your computer’s microphone. You can Pause anytime to turn a page, Listen Back, and then click Build Segment at the top to remove room hum & balance concert volume!',
        ),
      );
      if (isThisRec && recErrorMsg) recBox.append(el('div', { class: 'whisper-banner' }, recErrorMsg));
      if (st === 'idle') {
        recBox.append(
          el('div', { class: 'row' },
            el('button', { type: 'button', class: 'btn primary', disabled: isBusy, 'data-tip': 'Begin recording your own voice from your computer’s microphone.', onclick: () => void startMicRecording() }, '● Start Recording'),
            targetItem.uploadedMediaFile && el('span', { class: 'badge ok' }, `Saved capture: ${targetItem.uploadedMediaFile}`),
          ),
        );
      } else if (st === 'recording' || st === 'paused') {
        recBox.append(
          el('div', { class: 'row' },
            el('span', { class: `badge ${st === 'recording' ? 'err' : 'warn'}`, style: 'font-size:0.96em;padding:6px 14px' }, st === 'recording' ? '● Recording Live' : '⏸ Recording Paused'),
            el('strong', { 'data-rec-clock': targetItem.id, style: 'font-size:1.25em;min-width:60px' }, fmtSecClock(recElapsedSec)),
            el('div', { class: 'progress-track', style: 'flex:1;min-width:140px' }, el('div', { class: 'progress-fill', 'data-mic-meter': targetItem.id, style: 'width:8%' })),
          ),
          el('div', { class: 'row' },
            el('button', {
              type: 'button', class: 'btn',
              'data-tip': st === 'recording' ? 'Pause recording quietly while you turn a page.' : 'Resume recording right where you paused.',
              onclick: () => {
                if (!recRecorder) return;
                if (recStatus === 'recording' && recRecorder.state === 'recording') { recRecorder.pause(); recStatus = 'paused'; }
                else if (recStatus === 'paused' && recRecorder.state === 'paused') { recRecorder.resume(); recStatus = 'recording'; }
                ctx.render();
              },
            }, st === 'recording' ? '⏸ Pause (Turn Page)' : '▶ Resume Recording'),
            el('button', { type: 'button', class: 'btn ok', 'data-tip': 'Finish recording so you can listen back and click Build Segment at the top.', onclick: () => { if (recRecorder && recRecorder.state !== 'inactive') recRecorder.stop(); } }, '■ Stop & Review'),
            el('button', { type: 'button', class: 'btn sm danger', 'data-tip': 'Cancel and discard this recording.', onclick: () => { resetVoiceRecorder(null); ctx.render(); } }, 'Cancel'),
          ),
        );
      } else if (st === 'recorded' && recBlob && recPreviewUrl) {
        recBox.append(
          el('strong', null, `Preview Your Recording (${fmtSecClock(recElapsedSec)}) — click Build Segment at the top to polish & save:`),
          el('audio', { src: recPreviewUrl, controls: true, style: 'width:100%;max-width:520px' }),
          el('div', { class: 'row' },
            el('button', { type: 'button', class: 'btn', disabled: isBusy, 'data-tip': 'Discard this take and record again.', onclick: () => void startMicRecording() }, '↺ Record Again'),
            el('button', { type: 'button', class: 'btn sm danger', disabled: isBusy, 'data-tip': 'Discard this new take.', onclick: () => { resetVoiceRecorder(null); ctx.render(); } }, 'Discard Take'),
          ),
        );
      }
      return recBox;
    };

    const renderWebcamRecorderBox = (targetItem: ProgramItem): HTMLElement => {
      const isThisCam = camItemId === targetItem.id;
      const st = isThisCam ? camStatus : 'idle';
      const camBox = el('div', { class: 'card col', style: 'background:var(--surface-2);padding:14px 16px;gap:12px', 'data-webcam-box': targetItem.id });

      const startWebcam = async () => {
        resetWebcamRecorder(targetItem.id);
        try {
          if (!navigator.mediaDevices?.getUserMedia) throw new Error('Webcam recording is not available on this computer.');
          const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } });
          camStream = stream;
          const preferred = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(
            (m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
          ) || '';
          camMimeExt = 'webm';
          const mr = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
          camRecorder = mr;
          camChunks = [];
          mr.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) camChunks.push(ev.data); };
          mr.onstop = () => {
            camBlob = new Blob(camChunks, { type: mr.mimeType || 'video/webm' });
            camTakeToken = `cam_${Date.now().toString(36)}`;
            if (camPreviewUrl) URL.revokeObjectURL(camPreviewUrl);
            camPreviewUrl = URL.createObjectURL(camBlob);
            camStatus = 'recorded';
            teardownWebcamHardware();
            ctx.render();
          };
          mr.start(250);
          camStatus = 'recording';
          camElapsedSec = 0;
          camTimer = window.setInterval(() => {
            if (camStatus === 'recording') {
              camElapsedSec++;
              const clk = document.querySelector(`[data-cam-clock="${targetItem.id}"]`);
              if (clk) clk.textContent = fmtSecClock(camElapsedSec);
            }
          }, 1000);
          ctx.render();
        } catch (err: any) {
          teardownWebcamHardware();
          camItemId = targetItem.id;
          camStatus = 'idle';
          camErrorMsg = err?.message || 'Could not access your webcam & microphone. Please check camera permissions.';
          ctx.toast(camErrorMsg, 'err');
          ctx.render();
        }
      };

      camBox.append(el('p', { class: 'muted', style: 'margin:0' }, 'Record a warm face-to-camera greeting or tribute directly on your laptop webcam, review it, and click Build Segment at the top to save a crisp HD MP4!'));
      if (isThisCam && camErrorMsg) camBox.append(el('div', { class: 'whisper-banner' }, camErrorMsg));
      if (st === 'idle') {
        camBox.append(
          el('div', { class: 'row' },
            el('button', { type: 'button', class: 'btn primary', disabled: isBusy, 'data-tip': 'Turn on your laptop webcam and begin recording your video message.', onclick: () => void startWebcam() }, '● Start Webcam Recording'),
            targetItem.uploadedMediaFile && el('span', { class: 'badge ok' }, `Saved capture: ${targetItem.uploadedMediaFile}`),
          ),
        );
      } else if (st === 'recording' || st === 'paused') {
        const liveVid = el('video', { class: 'webcam-preview', autoplay: true, muted: true, playsinline: true }) as HTMLVideoElement;
        if (camStream) liveVid.srcObject = camStream;
        camBox.append(
          liveVid,
          el('div', { class: 'row' },
            el('span', { class: `badge ${st === 'recording' ? 'err' : 'warn'}` }, st === 'recording' ? '● Recording Webcam' : '⏸ Paused'),
            el('strong', { 'data-cam-clock': targetItem.id, style: 'font-size:1.2em' }, fmtSecClock(camElapsedSec)),
            el('button', {
              type: 'button', class: 'btn sm',
              'data-tip': st === 'recording' ? 'Pause webcam recording briefly.' : 'Resume webcam recording.',
              onclick: () => {
                if (!camRecorder) return;
                if (camStatus === 'recording' && camRecorder.state === 'recording') { camRecorder.pause(); camStatus = 'paused'; }
                else if (camStatus === 'paused' && camRecorder.state === 'paused') { camRecorder.resume(); camStatus = 'recording'; }
                ctx.render();
              },
            }, st === 'recording' ? '⏸ Pause' : '▶ Resume'),
            el('button', { type: 'button', class: 'btn sm ok', 'data-tip': 'Stop recording so you can review your webcam greeting and click Build Segment.', onclick: () => { if (camRecorder && camRecorder.state !== 'inactive') camRecorder.stop(); } }, '■ Stop & Review'),
            el('button', { type: 'button', class: 'btn sm danger', 'data-tip': 'Cancel webcam recording.', onclick: () => { resetWebcamRecorder(null); ctx.render(); } }, 'Cancel'),
          ),
        );
      } else if (st === 'recorded' && camBlob && camPreviewUrl) {
        camBox.append(
          el('strong', null, `Review Your Webcam Message (${fmtSecClock(camElapsedSec)}) — click Build Segment at the top to save HD MP4:`),
          el('video', { class: 'webcam-preview', src: camPreviewUrl, controls: true }),
          el('div', { class: 'row' },
            el('button', { type: 'button', class: 'btn', disabled: isBusy, 'data-tip': 'Discard this take and record again.', onclick: () => void startWebcam() }, '↺ Record Again'),
            el('button', { type: 'button', class: 'btn sm danger', disabled: isBusy, 'data-tip': 'Discard this take.', onclick: () => { resetWebcamRecorder(null); ctx.render(); } }, 'Discard Take'),
          ),
        );
      }
      return camBox;
    };

    // ---- Dedicated Single-Purpose Editor Dispatch for ALL 27 Single-Clip Segment Types ----
    const segTypeId = getSegmentTypeId(item);
    const makeLocalWorkspace = (mediaKind: 'audio' | 'video'): HTMLElement =>
      renderLocalMediaClipWorkspace(ctx, dir, item, mediaKind, {
        outputFileLabel: fileLabel,
        onMutate: (rr) => scheduleSave(rr, item.id),
        onSyncDag: () => syncBuildStatusDom(item.id),
      });

    if (segTypeId === 'pause') {
      const presetRow = el('div', { class: 'row' },
        ...PAUSE_PRESETS.map((sec) =>
          el('button', {
            type: 'button',
            class: `btn sm ${item.pauseSeconds === sec ? 'primary' : ''}`,
            'data-tip': `Set this silent pause track to ${sec} seconds (then click Build Segment at the top to generate the MP3).`,
            onclick: () => {
              item.pauseSeconds = sec;
              if (/^(Pause|Blank)/i.test(item.title)) item.title = `Pause ${sec}s`;
              scheduleSave(true);
            },
          }, `${sec} sec`),
        ),
        el('label', { class: 'row', 'data-tip': 'Type any custom pause length in seconds (between 1 and 600).' },
          'Custom:',
          el('input', {
            class: 'input', type: 'number', min: 1, max: 600, style: 'width:92px', value: item.pauseSeconds,
            oninput: (e: Event) => {
              item.pauseSeconds = Math.max(1, Math.min(600, Number((e.target as HTMLInputElement).value) || 5));
              scheduleSave(false, item.id);
            },
          }),
          'sec',
        ),
      );
      body.append(presetRow);
    } else if (segTypeId === 'mp3:tts') {
      body.append(renderTtsScriptBox(item));
    } else if (segTypeId === 'mp3:docx-tts') {
      body.append(
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn primary',
            'data-tip': 'Choose a Microsoft Word (.docx) or text (.txt) file from your computer — its text loads straight into the script box below ready to be read aloud!',
            onclick: async () => {
              try {
                const res = await ctx.bridge.importDocxForTtsItem(dir, item.id);
                if (!res) return;
                item.docxSourceFile = res.fileName;
                item.ttsHtml = res.html;
                ctx.toast(`Loaded text from "${res.fileName}" — preview or click Build Segment!`, 'ok');
                scheduleSave(true);
              } catch (e: any) { ctx.toast(e?.message || 'Could not read document.', 'err'); }
            },
          }, item.docxSourceFile ? 'Choose Different Word / Text File…' : 'Choose Word (.docx) or Text File…'),
          item.docxSourceFile && el('span', { class: 'badge ok' }, `Loaded: ${item.docxSourceFile}`),
        ),
        renderTtsScriptBox(item),
      );
    } else if (segTypeId === 'mp3:tts-music') {
      body.append(
        renderBgMusicBedBox(ctx, dir, item, (rr) => scheduleSave(rr, item.id)),
        renderTtsScriptBox(item),
      );
    } else if (segTypeId === 'mp3:record') {
      body.append(renderMicRecorderBox(item));
    } else if (segTypeId === 'mp3:record-music') {
      body.append(
        renderBgMusicBedBox(ctx, dir, item, (rr) => scheduleSave(rr, item.id)),
        renderMicRecorderBox(item),
      );
    } else if (segTypeId === 'mp3:youtube' || segTypeId === 'mp3:youtube-chapters' || segTypeId === 'mp4:youtube' || segTypeId === 'mp4:youtube-chapters') {
      body.append(renderYouTubeSection(item, fileLabel));
    } else if (segTypeId === 'mp3:upload') {
      body.append(makeLocalWorkspace('audio'));
    } else if (segTypeId === 'mp3:video-extract' || segTypeId === 'mp4:upload') {
      body.append(makeLocalWorkspace('video'));
    } else if (segTypeId === 'mp4:photos') {
      body.append(renderPhotoTributeEditor(ctx, dir, item, (rr) => scheduleSave(rr, item.id)));
    } else if (segTypeId === 'mp4:title-card') {
      body.append(renderTitleCurtainEditor(ctx, dir, item, (rr) => scheduleSave(rr, item.id)));
    } else if (segTypeId === 'mp4:countdown') {
      body.append(renderCountdownEditor(ctx, dir, item, (rr) => scheduleSave(rr, item.id)));
    } else if (segTypeId === 'mp4:webcam') {
      body.append(renderWebcamRecorderBox(item));
    } else if (segTypeId === 'mp4:audio-scenery' || segTypeId === 'mp4:audio-visualizer' || segTypeId === 'mp4:audio-lyrics' || segTypeId === 'mp4:audio-portrait') {
      body.append(
        makeLocalWorkspace('audio'),
        renderVisualEnhanceControls(ctx, dir, item, (rr) => scheduleSave(rr, item.id)),
      );
    } else if (segTypeId === 'mp4:tts-portrait') {
      body.append(
        renderVisualEnhanceControls(ctx, dir, item, (rr) => scheduleSave(rr, item.id)),
        renderTtsScriptBox(item),
      );
    } else if (segTypeId === 'mp4:yt-visual' || segTypeId === 'mp4:yt-visual-chapters') {
      body.append(
        renderYouTubeSection(item, fileLabel),
        renderVisualEnhanceControls(ctx, dir, item, (rr) => scheduleSave(rr, item.id)),
      );
    } else if (segTypeId === 'mp4:video-swap-audio') {
      body.append(renderVideoSwapAudioEditor(ctx, dir, item, (rr) => scheduleSave(rr, item.id)));
    } else if (segTypeId === 'mp3:combine-segments' || segTypeId === 'mp4:combine-segments') {
      body.append(renderCombineSegmentsEditor(ctx, item, getDagEval, (rr) => scheduleSave(rr, item.id)));
    }

    // ---- Built Output File Preview (always cache-busted by finalHash + clear amber Outdated badge when stale!) ----
    if (built && !isNonFile) {
      const cacheBust = encodeURIComponent(item.builtFinalHash || String(built.sizeBytes || 0));
      const mediaUrl = `${ctx.bridge.getProjectMediaUrl(dir, built.diskFile)}?v=${cacheBust}`;
      const isVidFile = /\.mp4$/i.test(built.diskFile);
      const player = el(isVidFile ? 'video' : 'audio', {
        src: mediaUrl,
        controls: true,
        'data-built-preview-media': item.id,
        style: isVidFile ? 'width:100%;max-width:560px;max-height:315px;border-radius:10px;background:#000' : 'width:100%;max-width:560px',
      }) as HTMLMediaElement;

      const previewBox = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2)' },
        el('div', { class: 'row-between' },
          el('strong', null, `Ready File Preview: ${built.diskFile}`),
          el('span', { class: 'muted' }, `${fmtMinSec(built.durationSec)} · ${(built.sizeBytes / 1048576).toFixed(1)} MB`),
        ),
        el('div', {
          class: 'whisper-banner',
          'data-preview-stale-banner': item.id,
          style: !ready ? '' : 'display:none',
        }, `Outdated preview — ${dag.reason}.`),
        player,
      );

      body.append(previewBox);
    }

    // ---- Optional Sections (Card Visibility Matrix: Booklet Notes on 26 piece types, On-Screen Cards ONLY on 12 Audio + 7 Motion Video types!) ----
    if (item.kind === 'mp3' || item.kind === 'mp4') {
      // 0. Printed Program Booklet Note for This Segment (shown on all 26 music/story/visual/combined pieces; hidden on Countdown, Curtain, Pauses & Slides!)
      if (supportsPrintedBookletNote(item)) {
        const toSegNoteDisplay = (rawHtml: string): string =>
          (rawHtml || '').replace(
            /src=["']notes-img:\/\/([^"']+)["']/gi,
            (_m, f) => `src="${ctx.bridge.getProjectMediaUrl(dir, `_program_data/notes_images/${decodeURIComponent(f)}`)}" data-notes-img="${f}"`,
          );
        const fromSegNoteDisplay = (domHtml: string): string => {
          const tmp = document.createElement('div');
          tmp.innerHTML = domHtml;
          for (const img of tmp.querySelectorAll('img[data-notes-img]')) {
            const f = img.getAttribute('data-notes-img') || '';
            img.setAttribute('src', `notes-img://${f}`);
            img.removeAttribute('data-notes-img');
          }
          return tmp.innerHTML;
        };
        const hasSegNoteContent = (html: string) => stripHtmlToPlain(html).length > 0 || /<img\b/i.test(html);
        const segNoteBadge = el(
          'span',
          { class: hasSegNoteContent(item.programNoteHtml || '') ? 'badge ok' : 'muted', 'data-seg-note-badge': item.id },
          hasSegNoteContent(item.programNoteHtml || '') ? 'Booklet note added ✓' : 'For Printed Handout Only — Not on Screen',
        );
        const segNoteDet = el('details', {
          class: 'collapsible',
          'data-details-key': `${item.id}:booklet-note`,
          'data-seg-note-section': item.id,
          open: hasSegNoteContent(item.programNoteHtml || ''),
        },
          el('summary', { 'data-tip': 'Write a detailed story with photos for your audience’s printed Program Notes booklet — completely separate from short on-screen TV cards and never changes your MP3/MP4 file.' },
            el('span', null, 'Printed Program Booklet Note for This Segment (Optional)'),
            segNoteBadge,
          ),
        );
        const segEditor = el('div', {
          class: 'rte-area',
          contenteditable: 'true',
          'data-seg-note-editor': item.id,
          style: 'min-height:150px;background:var(--surface)',
          html: toSegNoteDisplay(item.programNoteHtml || ''),
        });
        const persistSegNote = () => {
          const live = getLiveItem(item.id) || item;
          const clean = fromSegNoteDisplay(segEditor.innerHTML);
          const hasAny = hasSegNoteContent(clean);
          live.programNoteHtml = hasAny ? clean : undefined;
          segNoteBadge.className = hasAny ? 'badge ok' : 'muted';
          segNoteBadge.textContent = hasAny ? 'Booklet note added ✓' : 'For Printed Handout Only — Not on Screen';
          scheduleSave(false, item.id);
        };
        segEditor.addEventListener('input', persistSegNote);
        const segCmd = (c: string, val?: string) => {
          segEditor.focus();
          document.execCommand(c, false, val);
          persistSegNote();
        };
        const segBar = el('div', { class: 'rte-bar' },
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Make selected booklet note text Bold.', onclick: () => segCmd('bold') }, el('strong', null, 'B')),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Make selected booklet note text Italic.', onclick: () => segCmd('italic') }, el('em', null, 'I')),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Underline selected booklet note text.', onclick: () => segCmd('underline') }, el('u', null, 'U')),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Format the current line as a Subheading.', onclick: () => segCmd('formatBlock', 'h3') }, 'Subheading'),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Change back to normal paragraph text.', onclick: () => segCmd('formatBlock', 'p') }, 'Normal'),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Add a bulleted list to this booklet note.', onclick: () => segCmd('insertUnorderedList') }, '• List'),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Format the current paragraph as a quotation.', onclick: () => segCmd('formatBlock', 'blockquote') }, '“ Quote'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Choose a photo from your computer to print inside this segment’s booklet note.',
            onclick: async () => {
              const picked = await ctx.bridge.pickAndStoreImage(dir, 'notes_images');
              if (!picked) return;
              segCmd('insertHTML', `<figure><img src="${picked.url}" data-notes-img="${encodeURIComponent(picked.relFile)}" alt="" /><figcaption>Photo caption</figcaption></figure><p></p>`);
              ctx.toast('Inserted photo into this segment’s printed booklet note!', 'ok');
            },
          }, '+ Insert Photo…'),
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-tip': 'Search Wikipedia & Wikimedia Commons to insert a composer biography and portrait photo right into this segment’s printed booklet note.',
            onclick: () => {
              ctx.openWikiModal({
                bucket: 'notes_images',
                onInsert: ({ title, extract, relFile, url }) => {
                  const imgHtml = relFile && url
                    ? `<figure><img src="${url}" data-notes-img="${encodeURIComponent(relFile)}" alt="${title}" /><figcaption>${title} (Wikimedia Commons)</figcaption></figure>`
                    : '';
                  segCmd('insertHTML', `${imgHtml}<p>${extract}</p><p></p>`);
                  ctx.toast(`Inserted "${title}" into this segment’s printed booklet note!`, 'ok');
                },
              });
            },
          }, 'Wikipedia Bio & Portrait…'),
          el('button', {
            type: 'button',
            class: 'btn sm danger',
            'data-tip': 'Erase this segment’s printed Program Booklet Note.',
            onclick: () => {
              segEditor.innerHTML = '';
              persistSegNote();
              ctx.toast('Cleared this segment’s printed booklet note.', 'info');
            },
          }, 'Clear Note'),
        );
        segNoteDet.append(
          el('div', { class: 'collapsible-body' },
            el('div', { class: 'row-between', style: 'gap:8px' },
              el('p', { class: 'muted', style: 'margin:0;font-size:0.93em;flex:1' },
                'Write as detailed a story, biography, and add as many photos as you like for your audience’s printed Program Notes booklet. Appears automatically in concert order under this segment’s name — completely separate from on-screen TV/projector cards, and never changes your MP3/MP4 file.',
              ),
              el('button', {
                type: 'button',
                class: 'howto-link',
                'data-howto-lesson': '05_two_card_types',
                'data-tip': 'Watch Guided Video: How Per-Segment Printed Program Booklet Notes and On-Screen TV Display Cards work together.',
                onclick: () => ctx.openQuickGuideModal('05_two_card_types'),
              }, '▶ Watch Guide'),
            ),
            el('div', { class: 'card col', style: 'padding:0;overflow:hidden;background:var(--surface-2)' },
              segBar,
              el('div', { style: 'padding:10px 12px' }, segEditor),
            ),
          ),
        );
        body.append(segNoteDet);
      }

      // 1. Colorful On-Screen TV / Projector Display Card(s) — ONLY shown on the 12 Audio types + 7 Real Motion Video types!
      if (supportsOnScreenDisplayCards(item) && (!simple || (item.displayCards?.length || 0) > 0)) {
        const hasBaseMedia = Boolean(built || loaded!.rawBuilt?.[item.id]);
        body.append(renderDisplayCardsSection(ctx, item, serialBadge, hasBaseMedia, (rr) => scheduleSave(rr, item.id)));
      }

      // 2. Private Speaking Notes (clean plain notes only — Concert Auto-Pause is strictly an independent segment type!)
      if (!simple || Boolean(item.speakingNotes?.trim())) {
        const notesDet = el('details', {
          class: 'collapsible',
          'data-details-key': `${item.id}:notes`,
          open: Boolean(item.speakingNotes?.trim()),
        },
          el('summary', { 'data-tip': 'Jot down private presenter reminders just for yourself — shown only on your 16pt Presenter Cue Sheet, Rehearsal Mode, and Phone Remote.' },
            el('span', { 'data-notes-summary-title': item.id }, 'Optional: My Private Speaking Notes'),
            el('span', { class: 'muted' }, 'Printed only on your Presenter Cue Sheet'),
          ),
        );
        notesDet.append(
          el('div', { class: 'collapsible-body' },
            el('textarea', {
              class: 'textarea',
              placeholder: 'Private notes just for you (appears on your 16pt Presenter Cue Sheet, Rehearsal Mode, and Phone Remote—never printed on the audience handout).',
              value: item.speakingNotes || '',
              oninput: (e: Event) => {
                const live = getLiveItem(item.id) || item;
                live.speakingNotes = (e.target as HTMLTextAreaElement).value;
                scheduleSave(false, item.id);
              },
            }),
          ),
        );
        body.append(notesDet);
      }

      // 3. Optional Sound / Video Polish & Transitions
      if (!simple) {
        const polDet = el('details', { class: 'collapsible', 'data-details-key': `${item.id}:polish` },
          el('summary', { 'data-tip': 'Fine-tune volume leveling, gentle fades, sound warmth, video HD quality, and transitions between clips (any change marks this segment Needs Build).' },
            el('span', null, 'Optional: Sound / Video Polish & Transitions'),
            el('span', { class: 'muted' }, 'Volume, fades, picture quality'),
          ),
        );
        const pBody = el('div', { class: 'collapsible-body' });
        if (item.kind === 'mp3') {
          pBody.append(
            el('div', { class: 'row' },
              el('label', { class: 'row', 'data-tip': 'Automatically level the loudness of this audio track for a concert hall.' }, el('input', { type: 'checkbox', checked: item.audioPolish.evenVolume, onchange: (e: Event) => { item.audioPolish.evenVolume = (e.target as HTMLInputElement).checked; item.audioPolishEnabled = true; scheduleSave(false, item.id); } }), 'Even out volume'),
              el('label', { class: 'row', 'data-tip': 'Add a gentle fade-in at the start and fade-out at the end so the audio never cuts sharply.' }, el('input', { type: 'checkbox', checked: item.audioPolish.fadeInOut, onchange: (e: Event) => { item.audioPolish.fadeInOut = (e.target as HTMLInputElement).checked; item.audioPolishEnabled = true; scheduleSave(false, item.id); } }), 'Gentle fade in & out'),
              el('select', {
                class: 'select',
                'data-tip': 'Choose an optional concert hall tonal polish for this audio track.',
                onchange: (e: Event) => { item.audioPolish.soundPreset = (e.target as HTMLSelectElement).value as SoundPreset; item.audioPolishEnabled = true; scheduleSave(false, item.id); },
              },
                el('option', { value: 'none', selected: item.audioPolish.soundPreset === 'none' }, 'Sound tone: Natural'),
                el('option', { value: 'warm', selected: item.audioPolish.soundPreset === 'warm' }, 'Sound tone: Warm Concert'),
                el('option', { value: 'voice', selected: item.audioPolish.soundPreset === 'voice' }, 'Sound tone: Clear Voice'),
                el('option', { value: 'music', selected: item.audioPolish.soundPreset === 'music' }, 'Sound tone: Full Music'),
              ),
              item.mp3Source === 'combine-segments'
                && renderAudioJoinSelect(item, (rr) => scheduleSave(rr, item.id)),
            ),
          );
        } else {
          pBody.append(
            el('div', { class: 'row' },
              el('label', { class: 'row', 'data-tip': 'Automatically balance audio volume on this video for consistent hall playback.' }, el('input', { type: 'checkbox', checked: item.videoPolish.evenVolume, onchange: (e: Event) => { item.videoPolish.evenVolume = (e.target as HTMLInputElement).checked; item.videoPolishEnabled = true; scheduleSave(false, item.id); } }), 'Even out volume'),
              el('label', { class: 'row', 'data-tip': 'Add a smooth gentle fade-in and fade-out at the start and end of the video.' }, el('input', { type: 'checkbox', checked: item.videoPolish.fadeInOut, onchange: (e: Event) => { item.videoPolish.fadeInOut = (e.target as HTMLInputElement).checked; item.videoPolishEnabled = true; scheduleSave(false, item.id); } }), 'Gentle fade in & out'),
              el('select', {
                class: 'select',
                'data-tip': 'Choose video sharpness: 720p Clear HD is fast and crisp on most projectors; 1080p gives Full HD.',
                onchange: (e: Event) => { item.videoPolish.resolution = (e.target as HTMLSelectElement).value as VideoResolution; item.videoPolishEnabled = true; scheduleSave(false, item.id); },
              },
                el('option', { value: '720', selected: item.videoPolish.resolution === '720' }, 'Picture: Clear HD (720p)'),
                el('option', { value: '1080', selected: item.videoPolish.resolution === '1080' }, 'Picture: Full HD (1080p)'),
                el('option', { value: 'keep', selected: item.videoPolish.resolution === 'keep' }, 'Picture: Keep Original'),
              ),
              el('select', {
                class: 'select',
                'data-tip': 'Choose how multiple clips in this segment join together (Smooth blend, Fade through black, or Clean cut).',
                onchange: (e: Event) => { item.videoPolish.transition = (e.target as HTMLSelectElement).value as VideoTransition; item.videoPolishEnabled = true; scheduleSave(false, item.id); },
              },
                el('option', { value: 'crossfade', selected: item.videoPolish.transition === 'crossfade' }, 'Clip join: Smooth blend'),
                el('option', { value: 'fadeblack', selected: item.videoPolish.transition === 'fadeblack' }, 'Clip join: Fade through black'),
                el('option', { value: 'cut', selected: item.videoPolish.transition === 'cut' }, 'Clip join: Clean cut'),
              ),
              el('select', {
                class: 'select',
                'data-tip': 'Apply an optional warm or bright visual color mood to this video.',
                onchange: (e: Event) => { item.videoPolish.look = (e.target as HTMLSelectElement).value as VideoLook; item.videoPolishEnabled = true; scheduleSave(false, item.id); },
              },
                el('option', { value: 'none', selected: item.videoPolish.look === 'none' }, 'Look: Original'),
                el('option', { value: 'warm', selected: item.videoPolish.look === 'warm' }, 'Look: Warm Hall'),
                el('option', { value: 'bright', selected: item.videoPolish.look === 'bright' }, 'Look: Crisp & Bright'),
                el('option', { value: 'cinema', selected: item.videoPolish.look === 'cinema' }, 'Look: Concert Cinema'),
              ),
            ),
          );
        }
        polDet.append(pBody);
        body.append(polDet);
      }

      if (simple) {
        body.append(
          el('button', {
            type: 'button',
            class: 'btn sm',
            style: 'align-self:flex-start',
            'data-tip': 'Unlock All Features (Colorful On-Screen Display Cards, Private Speaking Notes, and Sound/Video Polish).',
            onclick: async () => {
              ctx.settings = await ctx.bridge.saveSettings({ simpleMode: false });
              ctx.render();
            },
          }, 'More options (Display Cards, Speaking Notes, Polish) ▸'),
        );
      }
    } else if (item.kind === 'stop') {
      body.append(
        el('div', { class: 'card col', style: 'background:var(--warn-bg);border-color:var(--warn);padding:12px 14px;gap:6px' },
          el('strong', { style: 'color:var(--warn)' }, '⏸ Independent Concert Auto-Pause Segment (Zero MP3 File)'),
          el('span', { class: 'muted' },
            'When the previous piece finishes in Concert Mode or Rehearsal Mode, the show automatically stops here and activates the Big PAUSE button until someone clicks PLAY (or presses Spacebar). Creates no MP3 file and is omitted when copying files to USB or a folder.',
          ),
        ),
        el('textarea', {
          class: 'textarea',
          placeholder: 'Optional private speaking note for yourself during this pause (appears on your operator screen, Phone Remote & 16pt Presenter Cue Sheet — never on the audience handout)…',
          value: item.speakingNotes || '',
          oninput: (e: Event) => {
            const live = getLiveItem(item.id) || item;
            live.speakingNotes = (e.target as HTMLTextAreaElement).value;
            scheduleSave(false, item.id);
          },
        }),
      );
    } else if (item.kind === 'slide') {
      body.append(
        el('textarea', {
          class: 'textarea',
          placeholder: 'Optional speaking note for yourself during this live talk or tea intermission…',
          value: item.speakingNotes || '',
          oninput: (e: Event) => { item.speakingNotes = (e.target as HTMLTextAreaElement).value; scheduleSave(false, item.id); },
        }),
      );
    }

    card.append(body);
    return card;
  }

  // ---- Unified Insert-Between Helper Bar (All 4 Input -> Output Menus + Positional "Reuse from Past Show…") ----
  function renderInsertBar(atIdx: number): HTMLElement {
    const isOpen = insertSlotOpen === atIdx;
    const wrap = el('div', { class: 'insert-slot', 'data-insert-slot': String(atIdx), ...(isOpen ? { 'data-insert-slot-open': '1' } : {}) });
    if (!isOpen) {
      wrap.append(
        el('button', {
          type: 'button',
          class: 'insert-btn',
          'data-insert-trigger': String(atIdx),
          'data-tip': 'Insert any of the 27 Audio, Video, Audio → Visual, or Pause / Stage segment types—or reuse a piece from a past show—right at this exact spot (all 01_, 02_, 03_ numbers shift cleanly!).',
          onclick: () => { insertSlotOpen = atIdx; openInsertMenuGroup = null; ctx.render(); },
        }, '+ Insert Segment Here'),
      );
      return wrap;
    }

    const groupButtons = SEGMENT_GROUP_META.map((grp) => {
      const grpOpen = openInsertMenuGroup === grp.id;
      const btn = el('button', {
        type: 'button',
        class: `btn sm ${grp.primary ? 'primary' : ''}`,
        'data-insert-group-btn': grp.id,
        'aria-expanded': String(grpOpen),
        'data-tip': grp.tip,
        onclick: () => {
          openInsertMenuGroup = grpOpen ? null : grp.id;
          ctx.render();
        },
      }, grp.shortButtonLabel);
      const pop = grpOpen
        ? renderSegmentGroupMenu(grp.id, (typeId) => void addItemOfType(typeId, atIdx), { 'data-insert-group-pop': grp.id })
        : null;
      if (grpOpen && pop) {
        window.requestAnimationFrame(() => positionPopoverMenu(pop, btn));
      }
      return el('div', { class: 'menu-wrap', 'data-insert-group-wrap': grp.id }, btn, pop);
    });

    wrap.append(
      el('div', { class: 'row card', style: 'padding:8px 12px' },
        el('span', { class: 'muted' }, 'Insert here:'),
        ...groupButtons,
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-insert-reuse-btn': '1',
          'data-tip': 'Search all your previous concerts and copy any spoken intro, song, video, Concert Card, or Printable Note Card directly into this exact spot!',
          onclick: () => {
            insertSlotOpen = null;
            openInsertMenuGroup = null;
            if (filterMode !== 'all') filterMode = 'all';
            ctx.render();
            ctx.openReuseModal({ insertAtIndex: atIdx });
          },
        }, 'Reuse from Past Show…'),
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Close this insert bar (or press Escape / click outside).', onclick: () => { insertSlotOpen = null; openInsertMenuGroup = null; ctx.render(); } }, 'Cancel'),
      ),
    );
    return wrap;
  }

  // ---- Main Tab Layout (Zero redundant top helper strip — maximum vertical workspace!) ----
  const root = el('div', { class: 'col' });

  const totalPlayable = project.items.filter((it) => isPlayableKind(it.kind)).length;
  const readyPlayable = project.items.filter((it) => isPlayableKind(it.kind) && isItemReady(it)).length;
  const pendingCount = totalPlayable - readyPlayable;

  if (undoDeleted) {
    root.append(
      el('div', { class: 'whisper-banner row-between' },
        el('span', null, `Removed "${undoDeleted.item.title}" and updated all file numbers cleanly.`),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'btn sm primary', 'data-tip': 'Put the removed segment right back where it was (including its audio/video file!).', onclick: () => void restoreUndo() }, 'Undo Remove'),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Hide this undo notice.', onclick: () => { undoDeleted = null; ctx.render(); } }, 'Dismiss'),
        ),
      ),
    );
  }

  if (!project.items.length) {
    root.append(
      el('div', { class: 'empty-slate', 'data-empty-program-slate': '1' },
        renderInsertBar(0),
        el('p', { class: 'empty-slate-hint' },
          'Your concert program is a blank slate — click + Insert Segment Here above to add any Audio, Video, Audio → Visual, or Pause / Stage segment, or reuse a piece from a past show. Every segment creates 1 clean numbered file automatically (01_, 02_, 03_…).',
        ),
        el('div', { class: 'row', style: 'justify-content:center;gap:10px' },
          el('button', { type: 'button', class: 'howto-link', 'data-howto-lesson': '01_start_to_finish', 'data-tip': 'Watch the 1-minute Overall Program Structure & Intent video guide.', onclick: () => ctx.openQuickGuideModal('01_start_to_finish') }, '▶ Watch Overview Video'),
        ),
      ),
    );
    return { content: root };
  }

  // Prune stale rail join selections against current playable non-hidden segments
  const joinableIdSet = new Set(
    project.items.filter((x) => isPlayableKind(x.kind) && !hiddenSourceIds.has(x.id)).map((x) => x.id),
  );
  for (const id of [...railJoinSelectedIds]) {
    if (!joinableIdSet.has(id)) railJoinSelectedIds.delete(id);
  }
  const selectedJoinItems = project.items.filter((x) => railJoinSelectedIds.has(x.id));
  const joinedPreviewKind = selectedJoinItems.length >= 2 ? computeJoinedOutputKind(selectedJoinItems) : null;

  // Two-column layout: Sticky Left Program Order Rail + Right Segment Cards
  const rail = el('aside', { class: 'card rail order-rail', 'aria-label': 'Program order list' },
    el('div', { class: 'row-between' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, 'Program Order'),
      el('div', { class: 'row', style: 'gap:6px' },
        el('span', { class: 'muted', 'data-rail-ready-count': '1' }, `${readyPlayable}/${totalPlayable} ready`),
        el('button', {
          type: 'button',
          class: 'howto-link',
          style: 'padding:2px 7px;font-size:0.78em',
          'data-howto-lesson': '04_pauses_reordering',
          'data-tip': 'Watch Guided Video: Program Order, Inserting Segments, Joining Segments & Automatic 01_ Renumbering.',
          onclick: () => ctx.openQuickGuideModal('04_pauses_reordering'),
        }, '▶ Guide'),
      ),
    ),
    el('div', { class: 'rail-filters' },
      ...([
        ['all', `All (${project.items.length})`, 'Show every segment in your concert.'],
        ['todo', `Needs Build (${pendingCount})`, 'Show only segments that still need to be built or rebuilt after changes.'],
        ['ready', `Ready (${readyPlayable})`, 'Show only segments that are completely built and up to date.'],
      ] as Array<[FilterMode, string, string]>).map(([m, lbl, tip]) =>
        el('button', {
          type: 'button',
          class: `rail-pill ${filterMode === m ? 'on' : ''}`,
          'data-rail-pill': m,
          'data-tip': tip,
          onclick: () => { filterMode = m; ctx.render(); },
        }, lbl),
      ),
    ),
    el('div', { class: 'rail-actions', 'data-rail-actions': '1' },
      el('button', {
        type: 'button',
        class: `btn sm ${pendingCount > 0 && !ctx.projectBuilding ? 'ok' : ''}`,
        disabled: ctx.projectBuilding || pendingCount === 0,
        'data-rail-build-pending': '1',
        'data-tip': pendingCount > 0
          ? `Build all ${pendingCount} pending or modified segment${pendingCount === 1 ? '' : 's'} (in topological dependency order, skipping already-ready segments) and finalize the whole project.`
          : 'All playable segments are already built and up to date.',
        onclick: () => void ctx.buildProjectNow({ forceRebuildAll: false }),
      }, ctx.projectBuilding ? 'Building…' : `Build Pending (${pendingCount})`),
      el('button', {
        type: 'button',
        class: 'btn sm',
        disabled: ctx.projectBuilding || totalPlayable === 0,
        'data-rail-rebuild-all': '1',
        'data-tip': totalPlayable > 0
          ? `Force a clean rebuild of ALL ${totalPlayable} playable segment${totalPlayable === 1 ? '' : 's'} from scratch (in topological dependency order) and finalize the whole project.`
          : 'Add at least one Audio, Video, or Quiet Pause segment first.',
        onclick: () => void ctx.buildProjectNow({ forceRebuildAll: true }),
      }, 'Rebuild All'),
    ),
    selectedJoinItems.length >= 2 && el('div', { class: 'rail-join-bar', 'data-rail-join-bar': '1' },
      el('div', { class: 'row-between', style: 'gap:4px;flex-wrap:wrap;min-width:0' },
        el('strong', { style: 'font-size:0.8em;min-width:0;line-height:1.25', 'data-rail-join-summary': '1' },
          `${selectedJoinItems.length} → ${joinedPreviewKind === 'mp4' ? 'MP4 Video' : 'MP3 Audio'}`,
        ),
        el('button', {
          type: 'button',
          class: 'btn sm',
          style: 'min-height:24px;padding:2px 7px;font-size:0.75em;flex-shrink:0',
          'data-rail-join-clear': '1',
          'data-tip': 'Clear all segment checkboxes in Program Order.',
          onclick: () => { railJoinSelectedIds.clear(); ctx.render(); },
        }, 'Clear'),
      ),
      el('button', {
        type: 'button',
        class: 'btn sm primary',
        style: 'width:100%',
        'data-rail-join-btn': '1',
        'data-tip': joinedPreviewKind === 'mp4'
          ? `Join these ${selectedJoinItems.length} segments into one MP4 video (audio tracks automatically get a clean concert title slate!).`
          : `Join these ${selectedJoinItems.length} audio/pause segments into one seamless MP3 file.`,
        onclick: () => ctx.openJoinSegmentsModal(selectedJoinItems.map((x) => x.id)),
      }, `Join ${selectedJoinItems.length} Segments…`),
    ),
  );

  project.items.forEach((it) => {
    const ready = isItemReady(it);
    if (filterMode === 'todo' && ready) return;
    if (filterMode === 'ready' && !ready) return;
    const isHiddenSrc = hiddenSourceIds.has(it.id);
    const canJoin = isPlayableKind(it.kind) && !isHiddenSrc;
    const spec = serialPlan.get(it.id);
    const segMeta = getSegmentTypeMeta(it);
    const built = loaded.built[it.id];
    const subText = it.kind === 'stop'
      ? 'Concert Auto-Pause (No File)'
      : it.kind === 'slide'
        ? 'Intermission Slide (No File)'
        : ready && built?.durationSec
          ? `${segMeta.shortLabel} · ${fmtMinSec(built.durationSec)}`
          : `${segMeta.shortLabel} · ${built ? 'Needs Rebuild' : 'Needs Build'}`;

    const itemBtn = el('button', {
      type: 'button',
      class: `rail-item ${ctx.activeItemId === it.id ? 'active' : ''}`,
      'data-rail-item': it.id,
      'data-tip': isHiddenSrc
        ? `Open source segment "${it.title}" (${segMeta.pill}). Used inside a joined segment — edits auto-trigger DAG rebuild!`
        : `Open "${it.title}" (${spec ? spec.fileName : segMeta.name}) for editing.`,
      onclick: () => {
        closeClipPipPreview();
        ctx.activeItemId = it.id;
        ctx.render();
        document.querySelector(`[data-panel-id="${it.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      },
    },
      el('span', { class: `rail-num ${isHiddenSrc ? 'source' : it.kind === 'stop' ? 'stop' : it.kind === 'slide' ? 'slide' : ''}` }, isHiddenSrc ? 'SOURCE' : (spec ? spec.serialLabel : (it.kind === 'stop' ? 'PAUSE' : 'SLIDE'))),
      el('div', { class: 'rail-text' },
        el('div', { class: 'rail-name' }, isHiddenSrc ? it.title : (spec ? spec.fileName : it.title)),
        el('div', { class: 'rail-sub', 'data-rail-sub': it.id }, subText),
      ),
      el('span', { class: `badge ${ready ? 'ok' : 'warn'}`, 'data-rail-badge': it.id }, ready ? '✓' : '…'),
    );

    if (canJoin) {
      rail.append(
        el('div', { class: `rail-item-row${railJoinSelectedIds.has(it.id) ? ' is-join-checked' : ''}` },
          el('input', {
            type: 'checkbox',
            class: 'rail-join-cb',
            checked: railJoinSelectedIds.has(it.id),
            'aria-label': `Select "${it.title}" to join with other segments`,
            'data-rail-join-cb': it.id,
            'data-tip': 'Tick 2 or more audio, video, or pause segments to join them together into one seamless file.',
            onchange: (e: Event) => {
              if ((e.target as HTMLInputElement).checked) railJoinSelectedIds.add(it.id);
              else railJoinSelectedIds.delete(it.id);
              ctx.render();
            },
          }),
          itemBtn,
        ),
      );
    } else {
      rail.append(itemBtn);
    }
  });

  const stack = el('div', { class: 'panel-stack' });
  if (filterMode === 'all') stack.append(renderInsertBar(0));
  project.items.forEach((it, idx) => {
    const ready = isItemReady(it);
    if (filterMode === 'todo' && ready) return;
    if (filterMode === 'ready' && !ready) return;
    stack.append(renderPanelCard(it, idx));
    if (filterMode === 'all') stack.append(renderInsertBar(idx + 1));
  });
  // Filter-safe bottom "+ Insert Segment Here" pill so Dad can still add segments even while filtered to Needs Build / Ready!
  if (filterMode !== 'all') {
    stack.append(renderInsertBar(project.items.length));
  }

  root.append(el('div', { class: 'av-grid' }, rail, stack));
  return { content: root };
}

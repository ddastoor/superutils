// Tab 1 ("Audio & Video") — Self-contained numbered segments (01_intro.mp3, 02_Pause_5s.mp3, ...),
// sticky Left Program Order rail with Insert-Between & Move Up/Down, two-stage Makefile input-fingerprint DAG
// with a single consistent Build Segment button per playable segment, Spoken Script Mini Preview Player
// (Play / Pause / From Start + instant zero-wait Build reuse), Record My Own Voice Studio, native YouTube
// clips with Chapters & Playlist checklist picker + Watch & Pick Times player, Colorful On-Screen Display Cards,
// independent Printed Program Booklet Notes, Private Speaking Notes, Already Played Before? whisper badge,
// Pre-Show Check, and Balance Volume Across Whole Show.
import {
  countNarrationWords,
  createItem,
  effectiveClipUrl,
  estimateNarrationSeconds,
  isPlayableKind,
  makeClipRow,
  PAUSE_PRESETS,
  richHtmlToNarration,
  type ClipMode,
  type ItemKind,
  type ProgramItem,
  type SoundPreset,
  type VideoLook,
  type VideoResolution,
  type VideoTransition,
} from '../../../src/lib/program';
import { parseLink } from '../../../src/lib/ytclip';
import {
  applyPronunciationRules,
  DESKTOP_ACCENT_WARMTHS,
  desktopVoiceById,
  evaluateSegmentBuildStatus,
  expandMultiClipSegment,
  seedLegacyBuildHashes,
  undoExpandedMultiClipSegment,
  type MultiClipBetweenMode,
  type MultiClipExpandUndo,
  type PastShowMatch,
  type SegmentBuildEval,
  type YtVideoMeta,
} from '../../../src/lib/program-desktop';
import { computeContiguousSerialPlan, fmtMinSec, stripHtmlToPlain } from '../../../src/lib/program-notes';
import { renderDisplayCardsSection } from './card-editor';
import { createSyncedPaceControl, el, svgIcon, type AppCtx, type TabViewParts } from './app-ctx';
import { hasOpenModal, positionPopoverMenu } from './modals';
import { hideTooltipNow } from './tooltips';

type FilterMode = 'all' | 'todo' | 'ready';
type BetweenChaptersKind = 'none' | 'pause' | 'stop';

const DEFAULT_VOICE_SAMPLE = 'Good evening, dear friends. Welcome to our music appreciation gathering.';

// Ephemeral UI state persisted across re-renders within the session
let filterMode: FilterMode = 'all';
let insertSlotOpen: number | null = null;
let undoDeleted: { item: ProgramItem; index: number } | null = null;
let undoSplit: { undo: MultiClipExpandUndo; segmentCount: number; timer: number | null } | null = null;
let busyItemId: string | null = null;
let showCheckMenuOpen = false;
let audioSaveTimer: number | null = null;
const ytMetaCache = new Map<string, YtVideoMeta>();
const ytPickerOpen = new Set<string>(); // key = `${itemId}:${clipIdx}`
const ytPickerSeekOnOpen = new Map<string, number>(); // key = `${itemId}:${clipIdx}` -> seek seconds
const ytFallbackStream = new Map<string, string>(); // videoId -> direct mp4 stream URL
const ytChapterChecked = new Map<string, Set<number>>(); // cacheKey -> selected indices
const ytBetweenPauseMode = new Map<string, BetweenChaptersKind>(); // itemId -> between-chapters pause choice
const ytSplitBetweenMode = new Map<string, MultiClipBetweenMode>(); // itemId -> between-clips split pause choice
const ytAutoTitledItems = new Set<string>(); // itemIds whose default title was auto-filled by YouTube meta fetch
const alreadyPlayedCache = new Map<string, PastShowMatch[]>(); // itemId -> matches
const ytLoginNeededItems = new Set<string>();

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

// Single global dismissal binding for Check & Balance menu + Insert Segment bar
let avDismissBound = false;
let latestAvCtx: AppCtx | null = null;

function ensureAvDismissHandlers(): void {
  if (avDismissBound) return;
  avDismissBound = true;

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || hasOpenModal()) return;
    let changed = false;
    if (showCheckMenuOpen) {
      showCheckMenuOpen = false;
      changed = true;
    }
    if (insertSlotOpen !== null) {
      insertSlotOpen = null;
      changed = true;
    }
    if (changed) {
      e.preventDefault();
      hideTooltipNow();
      latestAvCtx?.render();
    }
  });

  document.addEventListener('pointerdown', (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    let changed = false;
    if (showCheckMenuOpen && !target?.closest('[data-check-menu-wrap]')) {
      showCheckMenuOpen = false;
      changed = true;
    }
    if (insertSlotOpen !== null && !target?.closest('[data-insert-slot-open]')) {
      insertSlotOpen = null;
      changed = true;
    }
    if (changed) {
      hideTooltipNow();
      latestAvCtx?.render();
    }
  }, true);

  window.addEventListener('resize', () => {
    if (!showCheckMenuOpen) return;
    positionPopoverMenu(
      document.querySelector('[data-check-menu-pop]') as HTMLElement | null,
      document.querySelector('[data-check-menu-btn]') as HTMLElement | null,
    );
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

function fmtSecClock(s: number): string {
  const n = Math.max(0, Math.floor(Number(s) || 0));
  const m = Math.floor(n / 60);
  const rem = n % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function makePauseChipHtml(seconds: number): string {
  return ` <span class="pb-inline-pause" data-pause="${seconds}" contenteditable="false">${seconds}s pause</span> `;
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
  return { itemId: null, token: '' };
}

export async function flushPendingAudioSave(ctx: AppCtx): Promise<void> {
  if (audioSaveTimer) { window.clearTimeout(audioSaveTimer); audioSaveTimer = null; }
  if (ctx.loaded) await ctx.saveProjectNow();
}

function getDagEvalForCtx(ctx: AppCtx, it: ProgramItem): SegmentBuildEval {
  return evaluateSegmentBuildStatus(
    it,
    ctx.loaded?.built[it.id],
    ctx.loaded?.rawBuilt?.[it.id],
    {
      pronunciationEnabled: ctx.settings.pronunciationEnabled,
      pronunciationRules: ctx.settings.pronunciationRules,
      pendingMicToken: recItemId === it.id && recStatus === 'recorded' && recBlob ? recTakeToken : '',
    },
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
      railSub.textContent = ready && builtInfo?.durationSec
        ? fmtMinSec(builtInfo.durationSec)
        : (builtInfo ? 'Needs Rebuild' : 'Needs Build');
    }

    // 2. Expanded/collapsed header status badge & unified Build Segment button
    if (!changedItemId || changedItemId === it.id) {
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
      await stampBuiltHashesAndSave(liveItem.id, ev.rawHash, ev.finalHash);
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

  if (liveItem.kind === 'mp3' && liveItem.mp3Source === 'tts') {
    const input = getEffectiveTtsInput(liveItem, ctx);
    if (input.isSampleFallback) {
      ctx.toast(`Please type some words for "${liveItem.title}" before building.`, 'err');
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
        ctx.setLocalProgress({ jobId, kind: 'tts', title: jobTitle, detail: 'Reusing your fresh preview audio — saving numbered MP3…', pct: 88 }, { itemId: liveItem.id });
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
              { jobId, kind: 'tts', title: jobTitle, detail: label, pct: Math.max(5, Math.min(96, Math.round(frac * 100))), cancellable: true },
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

      ctx.setLocalProgress({ jobId, kind: 'tts', title: jobTitle, detail: 'Saving numbered file into your program folder…', pct: 97 }, { itemId: liveItem.id });
      const bytes = new Uint8Array(await mp3Blob.arrayBuffer());
      await flushPendingAudioSave(ctx);
      ctx.loaded = await ctx.bridge.saveBuiltItemBytes(dir, liveItem.id, bytes, 'mp3', true);
      await stampBuiltHashesAndSave(liveItem.id, ev.rawHash, ev.finalHash);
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

  if (liveItem.kind === 'mp3' && liveItem.mp3Source === 'record') {
    const hasNewTake = recItemId === liveItem.id && recStatus === 'recorded' && recBlob;
    if (!hasNewTake && !liveItem.uploadedMediaFile) {
      ctx.toast(`Please record your voice for "${liveItem.title}" first, then build.`, 'err');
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

  if ((liveItem.kind === 'mp4' && liveItem.mp4Source === 'youtube') || (liveItem.kind === 'mp3' && liveItem.mp3Source === 'youtube')) {
    if (!effectiveClipUrl(liveItem.clips, 0)) {
      ctx.toast(`Please paste a YouTube link for "${liveItem.title}" before building.`, 'err');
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
      await stampBuiltHashesAndSave(liveItem.id, ev.rawHash, ev.finalHash);
      if (!opts.quiet) ctx.toast(`Built "${liveItem.title}" successfully!`, 'ok');
      return true;
    } catch (e: any) {
      const msg = String(e?.message || e);
      if (msg.includes('YOUTUBE_LOGIN_NEEDED')) {
        ytLoginNeededItems.add(liveItem.id);
        ctx.toast('YouTube asked for sign-in—use the 1-click Edge/Chrome button in this card.', 'err');
      } else {
        ctx.toast(msg, 'err');
      }
      return false;
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      if (!opts.skipRender) ctx.render(); else syncBuildStatusDomForCtx(ctx, liveItem.id);
    }
  }

  if (liveItem.uploadedMediaFile) {
    busyItemId = liveItem.id;
    syncBuildStatusDomForCtx(ctx, liveItem.id);
    try {
      ctx.loaded = await ctx.bridge.buildAudioOrVideoUploadItem(dir, ctx.loaded!.project, liveItem.id);
      await stampBuiltHashesAndSave(liveItem.id, ev.rawHash, ev.finalHash);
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

  ctx.toast(`Choose an audio or video file (or enter content) for "${liveItem.title}" first before building.`, 'err');
  return false;
}

export function renderAudioVideoTab(ctx: AppCtx): TabViewParts {
  ensureAvDismissHandlers();
  latestAvCtx = ctx;
  const loaded = ctx.loaded;
  if (!loaded) return { content: el('div', { class: 'card' }, 'Loading program…') };
  const project = loaded.project;
  const dir = loaded.dir;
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

  const addItem = async (kind: ItemKind, atIndex?: number) => {
    const s = ctx.settings;
    const it = createItem(kind, project.nextPanelNum++, {
      voiceId: s.defaultVoiceId || 'in_ananya',
      speed: s.defaultSpeed || 0.96,
      accentWarmth: s.defaultAccentWarmth ?? 0.16,
      pauseSeconds: s.defaultPauseSeconds || 5,
    });
    it.audioPolish.evenVolume = s.defaultEvenVolume;
    it.audioPolish.fadeInOut = s.defaultFadeInOut;
    it.videoPolish.evenVolume = s.defaultEvenVolume;
    it.videoPolish.fadeInOut = s.defaultFadeInOut;
    it.videoPolish.resolution = s.defaultVideoResolution;
    it.videoPolish.transition = s.defaultTransition;

    const idx = atIndex !== undefined ? Math.max(0, Math.min(project.items.length, atIndex)) : project.items.length;
    project.items.splice(idx, 0, it);
    ctx.activeItemId = it.id;
    insertSlotOpen = null;
    undoDeleted = null;
    if (filterMode === 'ready') filterMode = 'all';

    // Strict Makefile consistency: new playable segments (including Quiet Pause) start as "Needs Build" until user clicks Build Segment / Build All Pending!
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

  // ---- Optional Embedded YouTube "Watch & Pick Times" Mini-Player ----
  function renderYtTimePicker(
    item: ProgramItem,
    clipIdx: number,
    rawUrl: string,
    syncRangeInputs: () => void,
  ): HTMLElement {
    const link = parseLink(rawUrl);
    const key = `${item.id}:${clipIdx}`;
    const open = ytPickerOpen.has(key);
    const row = item.clips[clipIdx];

    const wrap = el('div', { class: 'col', style: 'gap:8px;margin-top:6px' });
    wrap.append(
      el('div', { class: 'row' },
        el('button', {
          type: 'button',
          'data-yt-picker-btn': '1',
          class: `btn sm ${open ? 'primary' : ''}`,
          disabled: !link || link.kind !== 'video',
          'data-tip': 'Open a built-in YouTube video preview right here so you can play, pause, and click Mark Start Here / Mark End Here without typing timestamps by hand.',
          onclick: () => {
            const liveLink = parseLink(effectiveClipUrl(item.clips, clipIdx));
            if (!liveLink || liveLink.kind !== 'video') return;
            if (open) ytPickerOpen.delete(key); else ytPickerOpen.add(key);
            ctx.render();
          },
        }, open ? '▾ Hide Video Time Picker' : '▸ Watch & Pick Times (Optional)'),
      ),
    );
    if (!open || !link || link.kind !== 'video') return wrap;

    const vidId = link.id;
    const directStream = ytFallbackStream.get(vidId);
    const pickerBox = el('div', { class: 'yt-picker-box' });
    const initialSeek = ytPickerSeekOnOpen.get(key) ?? 0;
    if (ytPickerSeekOnOpen.has(key)) ytPickerSeekOnOpen.delete(key);
    let liveTimeSec = initialSeek;
    const timeReadout = el('span', { class: 'badge ok' }, `Current time: ${fmtSecClock(liveTimeSec)}`);

    let setStartBtn: HTMLButtonElement;
    let setEndBtn: HTMLButtonElement;

    const formatClipSummary = () => {
      if (row.mode === 'range') {
        return `Clip ${clipIdx + 1}: Start ${row.startText || '0:00'} → End ${row.endText || 'end of video'}`;
      }
      if (row.mode === 'from-start') {
        return `Clip ${clipIdx + 1}: First ${row.firstSeconds || 60} seconds from start`;
      }
      return `Clip ${clipIdx + 1}: Whole video (click Mark Start / End to trim)`;
    };
    const clipSummaryPill = el('div', { class: 'yt-picker-summary', 'data-clip-summary': '1' }, formatClipSummary());

    const updateTimeUi = (sec: number) => {
      liveTimeSec = Math.max(0, sec);
      const lbl = fmtSecClock(liveTimeSec);
      timeReadout.textContent = `Current time: ${lbl}`;
      setStartBtn.textContent = `Mark Start Here (${lbl})`;
      setEndBtn.textContent = `Mark End Here (${lbl})`;
    };

    const playerHost = el('div', { class: 'yt-embed-wrap' });
    let seekBy: (delta: number) => void = () => {};

    if (directStream) {
      const v = el('video', { src: directStream, controls: true, preload: 'metadata' }) as HTMLVideoElement;
      if (initialSeek > 0) {
        v.addEventListener('loadedmetadata', () => { v.currentTime = initialSeek; updateTimeUi(initialSeek); }, { once: true });
      }
      v.ontimeupdate = () => updateTimeUi(v.currentTime || 0);
      v.onpause = () => updateTimeUi(v.currentTime || 0);
      seekBy = (d) => { v.currentTime = Math.max(0, (v.currentTime || 0) + d); updateTimeUi(v.currentTime); };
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
        if (typeof ev.data !== 'string' || !ev.data.includes('currentTime')) return;
        try {
          const msg = JSON.parse(ev.data);
          const t = msg?.info?.currentTime;
          if (typeof t === 'number' && Number.isFinite(t)) updateTimeUi(t);
        } catch { /* ignore */ }
      };
      window.addEventListener('message', onMsg);
      ifr.onload = () => {
        ifr.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: key }), '*');
      };
      seekBy = (d) => {
        const target = Math.max(0, liveTimeSec + d);
        sendYt('seekTo', [target, true]);
        updateTimeUi(target);
      };
      playerHost.append(ifr);
    }

    setStartBtn = el('button', {
      type: 'button',
      class: 'btn sm primary',
      'data-tip': 'Save the video’s current paused time as the Start of this clip — the video stays paused right here so you can keep playing to pick the End.',
      onclick: () => {
        row.mode = 'range';
        row.startText = fmtSecClock(liveTimeSec);
        syncRangeInputs();
        clipSummaryPill.textContent = formatClipSummary();
        ctx.toast(`Marked Clip ${clipIdx + 1} Start at ${row.startText} — keep playing to pick the End!`, 'ok');
        scheduleSave(false, item.id);
      },
    }, `Mark Start Here (${fmtSecClock(liveTimeSec)})`) as HTMLButtonElement;

    setEndBtn = el('button', {
      type: 'button',
      class: 'btn sm primary',
      'data-tip': 'Save the video’s current paused time as the End of this clip (then click Build Segment at the top when ready!).',
      onclick: () => {
        row.mode = 'range';
        row.endText = fmtSecClock(liveTimeSec);
        syncRangeInputs();
        clipSummaryPill.textContent = formatClipSummary();
        ctx.toast(`Marked Clip ${clipIdx + 1} End at ${row.endText}!`, 'ok');
        scheduleSave(false, item.id);
      },
    }, `Mark End Here (${fmtSecClock(liveTimeSec)})`) as HTMLButtonElement;

    const fallbackBtn = el('button', {
      type: 'button',
      class: 'btn sm',
      'data-tip': 'If YouTube says "Video unavailable" inside the embedded box (some music labels restrict embedding), click here to load a direct playable stream instead.',
      onclick: async () => {
        try {
          ctx.toast('Loading direct playable stream…', 'info');
          const res = await ctx.bridge.resolveYouTubeStreamUrl(rawUrl);
          ytFallbackStream.set(vidId, res.streamUrl);
          ctx.render();
        } catch (e: any) {
          ctx.toast(e?.message || 'Could not load direct stream.', 'err');
        }
      },
    }, directStream ? 'Reload Direct Stream' : 'Video blocked? Stream Directly');

    const leftCol = el('div', { class: 'yt-picker-left' },
      playerHost,
      el('div', { class: 'row' },
        timeReadout,
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Jump back 5 seconds in the video.', onclick: () => seekBy(-5) }, '−5s'),
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Step back 1 second for fine timing.', onclick: () => seekBy(-1) }, '−1s'),
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Step forward 1 second for fine timing.', onclick: () => seekBy(1) }, '+1s'),
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Jump forward 5 seconds in the video.', onclick: () => seekBy(5) }, '+5s'),
      ),
      el('div', { class: 'row' }, setStartBtn, setEndBtn, fallbackBtn),
    );

    const guideCard = el('aside', { class: 'yt-picker-guide', 'aria-label': 'How to pick clip times' },
      el('h4', null, 'How to Pick Your Clip (3 Easy Steps)'),
      el('ol', { class: 'yt-picker-steps' },
        el('li', null, el('strong', null, 'Play & pause at the Start: '), 'Play the video on the left and pause right where you want this clip to begin (use −5s / −1s / +1s / +5s to adjust). Click ', el('strong', null, 'Mark Start Here'), '.'),
        el('li', null, el('strong', null, 'Play & pause at the End: '), 'Keep playing and pause where you want this clip to stop. Click ', el('strong', null, 'Mark End Here'), '. Your video stays paused right where you left it!'),
        el('li', null, el('strong', null, 'Join multiple clips into ONE file: '), 'Need another part of this same video (or a different YouTube video)? Click the button below—all clips in this segment join seamlessly into one numbered file when you click Build Segment.'),
      ),
      clipSummaryPill,
      el('button', {
        type: 'button',
        class: 'btn sm primary',
        style: 'align-self:flex-start',
        'data-tip': 'Add a second clip row from this same YouTube video so both parts join seamlessly into ONE single numbered file.',
        onclick: () => {
          const newIdx = item.clips.length;
          item.clips.push(makeClipRow(`${item.id}_c${newIdx + 1}`, { url: '', mode: 'range', startText: row.endText || '' }));
          ytPickerOpen.add(`${item.id}:${newIdx}`);
          ctx.toast(`Added Clip ${newIdx + 1} (uses this same YouTube video unless you paste a different link!)`, 'ok');
          scheduleSave(true);
        },
      }, '+ Add Next Clip from This Video'),
    );

    pickerBox.append(el('div', { class: 'yt-picker-grid' }, leftCol, guideCard));
    wrap.append(pickerBox);
    return wrap;
  }

  // ---- YouTube Chapters & Playlist Optional Checklist Card ----
  function renderYtChaptersOrPlaylistCard(item: ProgramItem, meta: YtVideoMeta): HTMLElement | null {
    const isPlaylist = Boolean(meta.isPlaylist && meta.playlistEntries && meta.playlistEntries.length > 0);
    const chapters = !isPlaylist && meta.chapters && meta.chapters.length >= 2 ? meta.chapters : null;
    const entries = isPlaylist ? meta.playlistEntries! : null;
    if (!chapters && !entries) return null;

    const totalCount = chapters ? chapters.length : entries!.length;
    const selKey = `${item.id}:${meta.url}`;
    if (!ytChapterChecked.has(selKey)) {
      // Pre-check all items initially (up to 15 so playlists stay clean & intentional!)
      const init = new Set<number>();
      for (let i = 0; i < Math.min(totalCount, 15); i++) init.add(i);
      ytChapterChecked.set(selKey, init);
    }
    const checked = ytChapterChecked.get(selKey)!;
    const betweenMode: BetweenChaptersKind = ytBetweenPauseMode.get(item.id) || 'none';

    const createFromChecked = async () => {
      const indices = [...checked].sort((a, b) => a - b);
      if (!indices.length) {
        ctx.toast('Check at least one section or video first.', 'err');
        return;
      }
      const liveProj = ctx.loaded?.project;
      if (!liveProj) return;
      const curIdx = liveProj.items.findIndex((x) => x.id === item.id);
      if (curIdx < 0) return;

      const s = ctx.settings;
      const curBetween: BetweenChaptersKind = ytBetweenPauseMode.get(item.id) || 'none';
      const kind: 'mp3' | 'mp4' = item.kind === 'mp4' ? 'mp4' : 'mp3';
      const hasBuiltFile = Boolean(ctx.loaded?.built[item.id]);
      const isDefaultEmptyTitle = /^(Audio|Video)\s+\d+$/i.test((item.title || '').trim()) || !item.title.trim();
      const replaceCurrent = !hasBuiltFile && (isDefaultEmptyTitle || ytAutoTitledItems.has(item.id)) && item.clips.length <= 1;

      const builtNewItems: ProgramItem[] = [];
      indices.forEach((ci, pos) => {
        const seg = createItem(kind, liveProj.nextPanelNum++, {
          voiceId: s.defaultVoiceId || 'in_ananya',
          speed: s.defaultSpeed || 0.96,
          accentWarmth: s.defaultAccentWarmth ?? 0.16,
          pauseSeconds: s.defaultPauseSeconds || 5,
        });
        seg.audioPolish.evenVolume = s.defaultEvenVolume;
        seg.audioPolish.fadeInOut = s.defaultFadeInOut;
        seg.videoPolish.evenVolume = s.defaultEvenVolume;
        seg.videoPolish.fadeInOut = s.defaultFadeInOut;
        seg.videoPolish.resolution = s.defaultVideoResolution;
        seg.videoPolish.transition = s.defaultTransition;

        if (chapters) {
          const ch = chapters[ci];
          seg.title = ch.title.slice(0, 80);
          seg.artist = meta.channel || item.artist || '';
          if (kind === 'mp3') seg.mp3Source = 'youtube'; else seg.mp4Source = 'youtube';
          seg.clips = [
            makeClipRow(`${seg.id}_c1`, {
              url: meta.url,
              mode: 'range',
              startText: fmtSecClock(ch.startSec),
              endText: fmtSecClock(ch.endSec),
              label: ch.title,
            }),
          ];
        } else if (entries) {
          const pl = entries[ci];
          seg.title = pl.title.slice(0, 80);
          seg.artist = pl.channel || '';
          if (kind === 'mp3') seg.mp3Source = 'youtube'; else seg.mp4Source = 'youtube';
          seg.clips = [makeClipRow(`${seg.id}_c1`, { url: pl.url, mode: 'whole', label: pl.title })];
        }
        builtNewItems.push(seg);

        // Optional pause between created sections
        if (curBetween !== 'none' && pos < indices.length - 1) {
          const pItem = createItem(curBetween, liveProj.nextPanelNum++, {
            pauseSeconds: s.defaultPauseSeconds || 5,
          });
          if (curBetween === 'stop') {
            const nextTitle = chapters ? chapters[indices[pos + 1]].title : entries![indices[pos + 1]].title;
            pItem.title = `Pause before ${nextTitle.slice(0, 42)}`;
          }
          builtNewItems.push(pItem);
        }
      });

      if (replaceCurrent) {
        ytAutoTitledItems.delete(item.id);
        liveProj.items.splice(curIdx, 1, ...builtNewItems);
      } else {
        liveProj.items.splice(curIdx + 1, 0, ...builtNewItems);
      }
      ctx.activeItemId = builtNewItems[0]?.id || ctx.activeItemId;
      ctx.loaded = await ctx.bridge.saveProject(dir, liveProj, `Created ${indices.length} segments from YouTube`);
      ctx.toast(
        `Created ${indices.length} separate ${kind.toUpperCase()} segment${indices.length === 1 ? '' : 's'}${curBetween !== 'none' ? ' with pauses between them' : ''} — click Build Segment or Build All Pending!`,
        'ok',
      );
      ctx.render();
    };

    const joinIntoThisSegment = () => {
      if (!chapters) return;
      const indices = [...checked].sort((a, b) => a - b);
      if (!indices.length) {
        ctx.toast('Check at least one chapter first.', 'err');
        return;
      }
      item.clips = indices.map((ci, idx) => {
        const ch = chapters[ci];
        return makeClipRow(`${item.id}_c${idx + 1}`, {
          url: idx === 0 ? meta.url : '',
          mode: 'range',
          startText: fmtSecClock(ch.startSec),
          endText: fmtSecClock(ch.endSec),
          label: ch.title,
        });
      });
      if (/^(Audio|Video)\s+\d+$/i.test((item.title || '').trim())) {
        item.title = (indices.length === 1 ? chapters[indices[0]].title : meta.title).slice(0, 72);
      }
      ctx.toast(`Loaded ${indices.length} chapter${indices.length === 1 ? '' : 's'} into THIS segment — click Build Segment at the top to join them into one file!`, 'ok');
      scheduleSave(true);
    };

    const headerLabel = isPlaylist
      ? `Found ${totalCount} Videos in This YouTube Playlist ("${meta.playlistTitle || meta.title}")`
      : `Found ${totalCount} Sections / Chapters in This Video${meta.chapterSource === 'description' ? ' (from video description)' : ''}`;

    const rowsList = el('div', { class: 'col', style: 'gap:6px;max-height:270px;overflow-y:auto;padding-right:4px' },
      ...(chapters
        ? chapters.map((ch, idx) => {
            const durSec = Math.max(0, ch.endSec - ch.startSec);
            return el('div', { class: 'row-between', style: 'padding:6px 10px;border-radius:8px;background:var(--surface);border:1px solid var(--border);gap:10px' },
              el('label', { class: 'row', style: 'cursor:pointer;flex:1;min-width:0' },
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
                el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, ch.title),
                el('span', { class: 'muted', style: 'font-size:0.86em;flex-shrink:0' }, `${fmtSecClock(ch.startSec)} – ${fmtSecClock(ch.endSec)} (${fmtMinSec(durSec)})`),
              ),
              el('button', {
                type: 'button',
                class: 'btn sm',
                'data-tip': `Open Watch & Pick Times and jump straight to ${fmtSecClock(ch.startSec)} ("${ch.title}") to listen before selecting it.`,
                onclick: () => {
                  const key = `${item.id}:0`;
                  ytPickerOpen.add(key);
                  ytPickerSeekOnOpen.set(key, ch.startSec);
                  ctx.toast(`Jumped preview to "${ch.title}" (${fmtSecClock(ch.startSec)})`, 'info');
                  ctx.render();
                },
              }, '▶ Preview'),
            );
          })
        : entries!.map((pl, idx) =>
            el('div', { class: 'row-between', style: 'padding:6px 10px;border-radius:8px;background:var(--surface);border:1px solid var(--border);gap:10px' },
              el('label', { class: 'row', style: 'cursor:pointer;flex:1;min-width:0' },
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
                el('strong', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, `${idx + 1}. ${pl.title}`),
                pl.durationSec > 0 && el('span', { class: 'muted', style: 'font-size:0.86em;flex-shrink:0' }, fmtMinSec(pl.durationSec)),
              ),
            ),
          )),
    );

    const selCount = checked.size;
    return el('details', { class: 'collapsible', 'data-yt-chapters-card': '1', 'data-details-key': `${item.id}:yt-chapters`, open: true },
      el('summary', { 'data-tip': 'This YouTube link contains built-in sections or playlist videos — check the ones you want and create separate numbered files or join them in one click!' },
        el('span', null, headerLabel),
        el('span', { class: 'badge ok' }, `${selCount} of ${totalCount} selected`),
      ),
      el('div', { class: 'collapsible-body' },
        el('div', { class: 'row-between' },
          el('div', { class: 'row' },
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-tip': 'Tick every section/video in this list.',
              onclick: () => {
                for (let i = 0; i < totalCount; i++) checked.add(i);
                ctx.render();
              },
            }, 'Select All'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-tip': 'Uncheck all sections so you can pick only the exact few you want.',
              onclick: () => { checked.clear(); ctx.render(); },
            }, 'Clear All'),
          ),
          el('label', { class: 'row', style: 'font-size:0.92em', 'data-tip': 'Optionally place a Quiet Pause or a Concert Auto-Pause automatically between each created segment.' },
            'Between sections:',
            el('select', {
              class: 'select',
              'data-yt-between-pause': '1',
              onchange: (e: Event) => {
                ytBetweenPauseMode.set(item.id, (e.target as HTMLSelectElement).value as BetweenChaptersKind);
              },
            },
              el('option', { value: 'none', selected: betweenMode === 'none' }, 'Insert nothing'),
              el('option', { value: 'pause', selected: betweenMode === 'pause' }, `Insert Quiet Pause (${ctx.settings.defaultPauseSeconds || 5}s MP3)`),
              el('option', { value: 'stop', selected: betweenMode === 'stop' }, 'Insert Concert Auto-Pause'),
            ),
          ),
        ),
        rowsList,
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn primary',
            disabled: selCount === 0,
            'data-yt-create-separate': '1',
            'data-tip': `Create ${selCount} separate numbered ${item.kind.toUpperCase()} segment${selCount === 1 ? '' : 's'} — each named after its section with exact Start & End times pre-filled.`,
            onclick: () => void createFromChecked(),
          }, `Create ${selCount} Separate ${item.kind.toUpperCase()} Segment${selCount === 1 ? '' : 's'}`),
          chapters && el('button', {
            type: 'button',
            class: 'btn',
            disabled: selCount === 0,
            'data-yt-join-checked': '1',
            'data-tip': 'Keep all checked sections inside THIS single segment so clicking Build Segment joins them into ONE combined MP3 or MP4 file.',
            onclick: joinIntoThisSegment,
          }, `Join ${selCount} Checked into THIS One Segment`),
        ),
      ),
    );
  }

  // ---- YouTube Source Section (Zero Terminal!) ----
  function renderYouTubeSection(item: ProgramItem): HTMLElement {
    const box = el('div', { class: 'col' });
    const firstUrl = effectiveClipUrl(item.clips, 0);
    const firstMeta = firstUrl ? ytMetaCache.get(firstUrl) : undefined;

    const inspectYouTubeLink = async (rawUrl: string) => {
      const u = rawUrl.trim();
      const parsed = parseLink(u);
      if (!parsed || (parsed.kind !== 'video' && parsed.kind !== 'playlist')) return;
      void checkAlreadyPlayed(item);
      try {
        const meta = await ctx.bridge.fetchYouTubeMeta(u);
        ytMetaCache.set(u, meta);
        if (!meta.isPlaylist && /^(Audio|Video)\s+\d+$/i.test(item.title)) {
          item.title = meta.title.slice(0, 64);
          ytAutoTitledItems.add(item.id);
        }
        scheduleSave(true);
      } catch (e: any) {
        ctx.toast(e?.message || 'Could not read YouTube link details.', 'err');
      }
    };

    if (firstMeta) {
      box.append(
        el('div', { class: 'yt-preview-box' },
          firstMeta.thumbnailUrl && el('img', { src: firstMeta.thumbnailUrl, alt: '' }),
          el('div', { class: 'col', style: 'gap:3px;flex:1' },
            el('strong', null, firstMeta.isPlaylist ? `Playlist: ${firstMeta.playlistTitle || firstMeta.title}` : firstMeta.title),
            el('span', { class: 'muted' }, [
              firstMeta.channel || 'YouTube',
              firstMeta.isPlaylist
                ? `${firstMeta.playlistEntries?.length || 0} videos`
                : `Length: ${fmtMinSec(firstMeta.durationSec)}`,
              firstMeta.chapters?.length ? `${firstMeta.chapters.length} sections found ✓` : '',
            ].filter(Boolean).join(' · ')),
            !firstMeta.isPlaylist && firstMeta.playlistId && el('button', {
              type: 'button',
              class: 'btn sm',
              style: 'align-self:flex-start;margin-top:4px',
              'data-tip': 'This video link belongs to a YouTube playlist — click to load all videos in that playlist as a selectable checklist.',
              onclick: () => void inspectYouTubeLink(`https://www.youtube.com/playlist?list=${firstMeta.playlistId}`),
            }, 'Load All Videos in This YouTube Playlist…'),
          ),
        ),
      );

      const chaptersCard = renderYtChaptersOrPlaylistCard(item, firstMeta);
      if (chaptersCard) box.append(chaptersCard);
    }

    item.clips.forEach((row, cIdx) => {
      const effUrl = effectiveClipUrl(item.clips, cIdx);
      const clipCard = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2)' });

      const urlIn = el('input', {
        class: 'input',
        style: 'flex:1;min-width:240px',
        placeholder: cIdx === 0 ? 'Paste YouTube video or playlist link here (e.g. https://www.youtube.com/watch?v=...)' : 'Leave blank to use the same YouTube link above, or paste another link',
        'data-tip': cIdx === 0
          ? 'Paste any YouTube video or playlist link here. If the video has chapters or is a playlist, a handy checklist of sections appears automatically!'
          : 'Leave blank to take another section from the same YouTube video above, or paste a different YouTube video link to join together.',
        value: row.url,
        oninput: (e: Event) => {
          row.url = (e.target as HTMLInputElement).value.trim();
          const btn = clipCard.querySelector('[data-yt-picker-btn]') as HTMLButtonElement | null;
          if (btn) btn.disabled = parseLink(effectiveClipUrl(item.clips, cIdx))?.kind !== 'video';
          scheduleSave(false, item.id);
        },
        onchange: async (e: Event) => {
          row.url = (e.target as HTMLInputElement).value.trim();
          scheduleSave(false, item.id);
          const u = effectiveClipUrl(item.clips, cIdx);
          if (u && !ytMetaCache.has(u)) {
            await inspectYouTubeLink(u);
          }
        },
      }) as HTMLInputElement;

      const modeSel = el('select', {
        class: 'select',
        'data-tip': 'Choose whether to use the entire YouTube video, just the first N seconds, or a specific Start → End time range.',
        onchange: (e: Event) => {
          row.mode = (e.target as HTMLSelectElement).value as ClipMode;
          scheduleSave(true);
        },
      },
        el('option', { value: 'whole', selected: row.mode === 'whole' }, 'Whole YouTube video'),
        el('option', { value: 'from-start', selected: row.mode === 'from-start' }, 'First N seconds from start'),
        el('option', { value: 'range', selected: row.mode === 'range' }, 'Specific Start → End time'),
      ) as HTMLSelectElement;

      const startIn = el('input', {
        class: 'input', style: 'width:110px', placeholder: '0:30', value: row.startText,
        'data-tip': 'Starting timestamp for this clip (for example, 0:30 or 1:15).',
        oninput: (e: Event) => { row.startText = (e.target as HTMLInputElement).value; scheduleSave(false, item.id); },
      }) as HTMLInputElement;
      const endIn = el('input', {
        class: 'input', style: 'width:110px', placeholder: '2:45', value: row.endText,
        'data-tip': 'Ending timestamp for this clip (for example, 2:45 or 5:10).',
        oninput: (e: Event) => { row.endText = (e.target as HTMLInputElement).value; scheduleSave(false, item.id); },
      }) as HTMLInputElement;
      const rangeRow = el('div', { class: 'row', style: row.mode === 'range' ? '' : 'display:none' },
        el('label', { class: 'row' }, 'Start:', startIn),
        el('label', { class: 'row' }, 'End:', endIn),
      );
      const fromStartRow = el('label', { class: 'row', style: row.mode === 'from-start' ? '' : 'display:none' },
        'Seconds:',
        el('input', {
          class: 'input', type: 'number', min: 1, max: 7200, style: 'width:110px', value: row.firstSeconds,
          'data-tip': 'How many seconds from the start of the video to include.',
          oninput: (e: Event) => { row.firstSeconds = Math.max(1, Number((e.target as HTMLInputElement).value) || 60); scheduleSave(false, item.id); },
        }),
      );

      const syncRangeInputs = () => {
        modeSel.value = row.mode;
        rangeRow.style.display = row.mode === 'range' ? '' : 'none';
        fromStartRow.style.display = row.mode === 'from-start' ? '' : 'none';
        startIn.value = row.startText || '';
        endIn.value = row.endText || '';
      };

      const clipLabelIn = item.clips.length > 1
        ? el('input', {
            class: 'input',
            style: 'max-width:260px;min-width:160px;flex:0 1 240px;padding:6px 10px',
            placeholder: `Optional name (e.g. Part ${cIdx + 1})`,
            'data-yt-clip-label': String(cIdx),
            'data-tip': 'Optional short title for this clip — automatically used as the segment name if you split these clips into separate numbered segments.',
            value: row.label || '',
            oninput: (e: Event) => {
              row.label = (e.target as HTMLInputElement).value;
              scheduleSave(false, item.id);
            },
          })
        : null;

      clipCard.append(
        el('div', { class: 'row-between' },
          el('div', { class: 'row', style: 'gap:8px;flex:1;min-width:0' },
            el('strong', null, item.clips.length > 1 ? `YouTube Clip ${cIdx + 1}` : 'YouTube Link & Section'),
            clipLabelIn,
          ),
          item.clips.length > 1 && el('button', {
            type: 'button',
            class: 'btn sm danger',
            'data-tip': 'Remove this extra clip row from this segment.',
            onclick: () => {
              const live = getLiveItem(item.id) || item;
              if (live.clips.length <= 1) return;
              const ci = live.clips.findIndex((c) => c.id === row.id);
              if (ci >= 0) live.clips.splice(ci, 1);
              else if (cIdx < live.clips.length) live.clips.splice(cIdx, 1);
              for (const k of [...ytPickerOpen]) {
                if (k.startsWith(`${live.id}:`)) ytPickerOpen.delete(k);
              }
              ctx.toast('Removed YouTube clip', 'info');
              ctx.render();
              void flushSaveNow();
            },
          }, 'Remove Clip'),
        ),
        el('div', { class: 'row' },
          urlIn,
          cIdx === 0 && el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Read this YouTube video’s title, length, and any built-in Chapters or Playlist sections right now.',
            onclick: () => void inspectYouTubeLink(urlIn.value || effUrl),
          }, 'Check Link & Chapters'),
          cIdx === 0 && el('button', {
            type: 'button',
            class: 'howto-link',
            'data-howto-lesson': '03_video_youtube_clips',
            'data-tip': 'Watch Lesson 3 (~1 min): Using YouTube Chapters, Playlists, Watch & Pick Times, and stitching vs. splitting clips.',
            onclick: () => ctx.openQuickGuideModal('03_video_youtube_clips'),
          }, '▶ How-to'),
        ),
        el('div', { class: 'row' }, modeSel, fromStartRow, rangeRow),
        renderYtTimePicker(item, cIdx, effUrl, syncRangeInputs),
      );
      box.append(clipCard);
    });

    const runSplitMultiClips = async (andBuildAll: boolean) => {
      const liveProj = ctx.loaded?.project;
      if (!liveProj) return;
      const between = ytSplitBetweenMode.get(item.id) || 'none';
      const res = expandMultiClipSegment(liveProj.items, item.id, {
        nextPanelNum: liveProj.nextPanelNum,
        between,
        pauseSeconds: ctx.settings.defaultPauseSeconds || 5,
        defaultVoiceId: ctx.settings.defaultVoiceId || 'in_ananya',
        defaultSpeed: ctx.settings.defaultSpeed || 0.96,
        defaultAccentWarmth: ctx.settings.defaultAccentWarmth ?? 0.16,
      });
      if (!res) {
        ctx.toast('Add at least 2 YouTube clips first to split into separate segments.', 'err');
        return;
      }
      liveProj.items = res.nextItems;
      liveProj.nextPanelNum = res.nextPanelNum;
      if (undoSplit?.timer) window.clearTimeout(undoSplit.timer);
      const timer = window.setTimeout(() => { undoSplit = null; ctx.render(); }, 15_000);
      undoSplit = { undo: res.undoSnapshot, segmentCount: res.segmentIds.length, timer };
      ctx.loaded = await ctx.bridge.saveProject(dir, liveProj, `Split into ${res.segmentIds.length} separate segments`);
      ctx.activeItemId = res.segmentIds[0] || item.id;
      ctx.toast(
        `Split into ${res.segmentIds.length} separate numbered segments${between !== 'none' ? ' with pauses between them' : ''}! Click Undo Split anytime if you change your mind.`,
        'ok',
      );
      ctx.render();

      if (andBuildAll) {
        let builtOk = 0;
        for (let i = 0; i < res.buildableIds.length; i++) {
          const target = getLiveItem(res.buildableIds[i]);
          if (!target) continue;
          ctx.setLocalProgress({
            jobId: `split_build_${i}`,
            kind: 'youtube',
            title: `Building split segment ${i + 1} of ${res.buildableIds.length}: ${target.title}`,
            detail: 'Downloading & building numbered file…',
            pct: Math.round((i / res.buildableIds.length) * 100),
          });
          if (await buildSegment(target)) builtOk++;
        }
        ctx.setLocalProgress({
          jobId: 'split_build_done',
          kind: 'youtube',
          title: `Built ${builtOk} of ${res.buildableIds.length} split segments!`,
          detail: '',
          pct: 100,
          done: true,
        });
      }
    };

    box.append(
      el('div', { class: 'row-between' },
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-tip': 'Add another clip from this same video (or a different YouTube video) — stitch them into ONE file with Build Segment, or split them into separate numbered segments below.',
          onclick: () => {
            item.clips.push(makeClipRow(`${item.id}_c${item.clips.length + 1}`, { url: '' }));
            scheduleSave(true);
          },
        }, '+ Add Another Clip to Join Together'),
        el('span', { class: 'muted', style: 'font-size:0.9em' }, 'Click Build Segment at the top of this card whenever ready.'),
      ),
    );

    if (item.clips.length >= 2) {
      const splitBetween = ytSplitBetweenMode.get(item.id) || 'none';
      const nClips = item.clips.length;
      box.append(
        el('div', { class: 'multi-clip-bar', 'data-yt-multi-clip-bar': '1' },
          el('div', { class: 'row-between', style: 'gap:10px' },
            el('span', { style: 'font-size:0.94em' },
              el('strong', null, `You have ${nClips} YouTube clips here. `),
              'Click Build Segment above to stitch them into ONE file — or expand them into separate numbered segments below:',
            ),
            el('label', { class: 'row', style: 'font-size:0.9em;flex-shrink:0', 'data-tip': 'Optionally place a Quiet Pause MP3 or a Concert Auto-Pause between each newly split segment.' },
              'Between clips:',
              el('select', {
                class: 'select',
                'data-yt-split-between': '1',
                onchange: (e: Event) => {
                  ytSplitBetweenMode.set(item.id, (e.target as HTMLSelectElement).value as MultiClipBetweenMode);
                },
              },
                el('option', { value: 'none', selected: splitBetween === 'none' }, 'Insert nothing'),
                el('option', { value: 'pause', selected: splitBetween === 'pause' }, `Quiet Pause (${ctx.settings.defaultPauseSeconds || 5}s MP3)`),
                el('option', { value: 'stop', selected: splitBetween === 'stop' }, 'Concert Auto-Pause'),
              ),
            ),
          ),
          el('div', { class: 'row' },
            el('button', {
              type: 'button',
              class: 'btn sm primary',
              'data-yt-split-clips': '1',
              'data-tip': `Keep Clip 1 in THIS segment and insert Clips 2–${nClips} as separate numbered segments directly below (automatically copies the YouTube link onto every new segment, with 1-click Undo Split).`,
              onclick: () => void runSplitMultiClips(false),
            }, `Split into ${nClips} Separate Segments`),
            el('button', {
              type: 'button',
              class: 'btn sm ok',
              'data-yt-split-build': '1',
              'data-tip': `Split these ${nClips} clips into separate numbered segments directly below AND immediately download and build every one of them.`,
              onclick: () => void runSplitMultiClips(true),
            }, `Split & Build All ${nClips}`),
          ),
        ),
      );
    }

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

  // ---- Render Individual Self-Contained Segment Card ----
  function renderPanelCard(item: ProgramItem, idx: number): HTMLElement {
    const plan = serialPlan.get(item.id);
    const isNonFile = item.kind === 'slide' || item.kind === 'stop';
    const fileLabel = plan
      ? plan.fileName
      : item.kind === 'stop'
        ? 'Concert Auto-Pause (No File Created)'
        : 'Intermission / Live Talk Slide';
    const serialBadge = plan ? plan.serialLabel : (item.kind === 'stop' ? 'PAUSE' : 'SLIDE');
    const badgeClass = `rail-num ${item.kind === 'stop' ? 'stop' : item.kind === 'slide' ? 'slide' : ''}`;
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
            el('button', { type: 'button', class: 'btn sm primary', 'data-tip': 'Expand this segment to edit its script, YouTube link, Display Cards, or Printed Booklet Note.', onclick: () => { ctx.activeItemId = item.id; ctx.render(); } }, 'Edit Segment'),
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
        : 'Serial prefix updates automatically on reorder · Changing any input marks this segment Needs Build';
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

    // ---- Kind-Specific Source Editor ----
    if (item.kind === 'pause') {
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
    } else if (item.kind === 'mp3') {
      // Audio Source Tabs
      const srcTips: Record<'tts' | 'record' | 'youtube' | 'upload', string> = {
        tts: 'Type your announcement words and let a warm natural studio voice read them aloud with optional breath pauses.',
        record: 'Use your computer’s microphone to record your own voice directly (with Pause to turn a page and automatic hall sound polish).',
        youtube: 'Paste a YouTube video or playlist link to extract clean MP3 music audio (with optional chapter checklist & time picker).',
        upload: 'Choose an existing MP3, WAV, or M4A audio file already saved on your computer.',
      };
      const srcTabs = el('div', { class: 'row' },
        ...([
          ['tts', 'Read Text Aloud (Voice)'],
          ['record', 'Record My Own Voice'],
          ['youtube', 'Sound from YouTube'],
          ['upload', 'Ready-Made Audio File'],
        ] as const).map(([src, lbl]) =>
          el('button', {
            type: 'button',
            class: `btn sm ${item.mp3Source === src ? 'primary' : ''}`,
            'data-tip': srcTips[src],
            onclick: () => {
              if (item.mp3Source === 'tts' && src !== 'tts' && ttsPreview?.itemId === item.id) stopTtsPreviewAudio();
              if (item.mp3Source === 'record' && src !== 'record' && recItemId === item.id) resetVoiceRecorder(null);
              item.mp3Source = src;
              scheduleSave(true);
            },
          }, src === 'record' ? svgIcon('mic') : false, lbl),
        ),
      );
      body.append(srcTabs);

      if (item.mp3Source === 'tts') {
        const installedVoices = ctx.voices.filter((v) => v.installed);
        const voiceOptions = installedVoices.length ? installedVoices : ctx.voices.filter((v) => v.starter);
        const invalidatePreviewAndStatus = (opts?: { autoRefresh?: boolean; debounceMs?: number }) => {
          const live = getLiveItem(item.id) || item;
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
              if (!cur || cur.mp3Source !== 'tts') return;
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
            const live = getLiveItem(item.id) || item;
            live.voiceId = (e.target as HTMLSelectElement).value;
            invalidatePreviewAndStatus({ autoRefresh: true, debounceMs: 50 });
            scheduleSave(true);
          },
        },
          ...voiceOptions.map((v) =>
            el('option', { value: v.id, selected: item.voiceId === v.id }, v.label),
          ),
        );
        const curV = desktopVoiceById(item.voiceId);
        const curWarmth = item.accentWarmth ?? 0.16;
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
                const live = getLiveItem(item.id) || item;
                live.accentWarmth = Number((e.target as HTMLSelectElement).value);
                invalidatePreviewAndStatus({ autoRefresh: true, debounceMs: 0 });
                scheduleSave(false, live.id);
              },
            },
              ...warmthOptions.map(([val, lbl]) =>
                el('option', { value: val, selected: Math.abs(curWarmth - Number(val)) < 0.03 }, `Accent: ${lbl}`),
              ),
            )
          : null;

        const speedControl = createSyncedPaceControl({
          value: item.speed || 0.96,
          onChange: (sp) => {
            const live = getLiveItem(item.id) || item;
            live.speed = sp;
            invalidatePreviewAndStatus({ autoRefresh: true, debounceMs: 350 });
            scheduleSave(false, live.id);
          },
        });

        // Spoken Script Mini Preview Player (replaces single-sentence "Test Voice"!)
        const ttsInput = getEffectiveTtsInput(item, ctx);
        const curPrev = ttsPreview && ttsPreview.itemId === item.id && ttsPreview.cacheKey === ttsInput.cacheKey ? ttsPreview : null;
        const prevPlaying = Boolean(curPrev && !curPrev.audio.paused && !curPrev.audio.ended);
        const prevDur = curPrev ? Math.max(0.1, Number.isFinite(curPrev.audio.duration) && curPrev.audio.duration > 0 ? curPrev.audio.duration : curPrev.durationSec) : 1;
        const prevCur = curPrev ? Math.min(prevDur, Math.max(0, curPrev.audio.currentTime || 0)) : 0;

        const isPrevBusy = previewBusyItemId === item.id || isBusy;
        const previewBar = el('div', { class: 'tts-preview-bar', 'data-tts-preview-bar': item.id },
          el('button', {
            type: 'button',
            class: `btn sm ${prevPlaying ? 'primary' : ''}`,
            disabled: isPrevBusy,
            'data-tts-play-btn': '1',
            'data-tip': prevPlaying
              ? 'Pause the spoken script preview right here — click Play anytime to continue from this exact spot.'
              : 'Play everything in your text box aloud (including all breath pauses) using your chosen voice, accent, and pace. If the box is empty, plays a short sample greeting.',
            onclick: () => void playOrPauseTtsPreview(getLiveItem(item.id) || item, false),
          }, isPrevBusy ? 'Preparing…' : svgIcon(prevPlaying ? 'pause' : 'play'), isPrevBusy ? '' : (prevPlaying ? 'Pause' : 'Play')),
          el('button', {
            type: 'button',
            class: 'btn sm',
            disabled: isPrevBusy,
            'data-tts-restart-btn': '1',
            'data-tip': 'Jump straight back to 0:00 and play your spoken script from the very beginning (instant once loaded!).',
            onclick: () => void playOrPauseTtsPreview(getLiveItem(item.id) || item, true),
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
              if (ttsPreview && ttsPreview.itemId === item.id) {
                ttsPreview.audio.currentTime = Number((e.target as HTMLInputElement).value) || 0;
                syncTtsPreviewDom(item, ctx);
              }
            },
          }),
          el('span', { class: 'tts-time', 'data-tts-time': '1' }, curPrev ? `${fmtSecClock(prevCur)} / ${fmtSecClock(prevDur)}` : '0:00'),
        );

        body.append(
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

        // Rich Text Announcement Editor + Inline Breath Pauses
        const nar0 = richHtmlToNarration(item.ttsHtml);
        const paceInfo = el('span', { class: 'muted' }, `Estimated speech time: ~${fmtMinSec(estimateNarrationSeconds(nar0, item.speed))} (${countNarrationWords(nar0)} words)`);

        const rte = el('div', {
          class: 'rte-area',
          contenteditable: 'true',
          html: item.ttsHtml || '',
          oninput: () => {
            item.ttsHtml = rte.innerHTML;
            const n = richHtmlToNarration(item.ttsHtml);
            paceInfo.textContent = `Estimated speech time: ~${fmtMinSec(estimateNarrationSeconds(n, item.speed))} (${countNarrationWords(n)} words)`;
            invalidatePreviewAndStatus();
            scheduleSave(false, item.id);
          },
        });
        const execRte = (c: string) => {
          rte.focus();
          document.execCommand(c);
          item.ttsHtml = rte.innerHTML;
          scheduleSave(false, item.id);
        };
        const insertPause = (sec: number) => {
          rte.focus();
          document.execCommand('insertHTML', false, makePauseChipHtml(sec));
          item.ttsHtml = rte.innerHTML;
          const n = richHtmlToNarration(item.ttsHtml);
          paceInfo.textContent = `Estimated speech time: ~${fmtMinSec(estimateNarrationSeconds(n, item.speed))} (${countNarrationWords(n)} words)`;
          invalidatePreviewAndStatus();
          scheduleSave(false, item.id);
        };

        const rteBar = el('div', { class: 'rte-bar' },
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Make selected words Bold in your reading script (visual emphasis while reading).', onclick: () => execRte('bold') }, el('strong', null, 'B')),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Make selected words Italic in your reading script.', onclick: () => execRte('italic') }, el('em', null, 'I')),
          el('span', { class: 'muted', style: 'margin-left:6px' }, 'Add breath pause:'),
          ...([0.5, 1, 2, 3] as const).map((s) =>
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-tip': `Insert a natural ${s}-second silent breath pause right at your cursor so the speaker slows down gently.`,
              onclick: () => insertPause(s),
            }, `+ ${s}s`),
          ),
        );
        body.append(el('div', null, rteBar, rte));
        body.append(
          el('div', { class: 'row-between' },
            paceInfo,
            el('span', { class: 'muted', style: 'font-size:0.9em' }, 'Click Play above to preview, then click Build Segment at the top to save the MP3.'),
          ),
        );
      } else if (item.mp3Source === 'record') {
        const isThisRec = recItemId === item.id;
        const st = isThisRec ? recStatus : 'idle';
        const recBox = el('div', { class: 'card col', style: 'background:var(--surface-2);padding:14px 16px;gap:12px' });

        const startMicRecording = async () => {
          resetVoiceRecorder(item.id);
          try {
            if (!navigator.mediaDevices?.getUserMedia) {
              throw new Error('Microphone recording is not available on this device.');
            }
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
                const clk = document.querySelector(`[data-rec-clock="${item.id}"]`);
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
                    const bar = document.querySelector(`[data-mic-meter="${item.id}"]`) as HTMLElement | null;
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
            recItemId = item.id;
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

        if (isThisRec && recErrorMsg) {
          recBox.append(el('div', { class: 'whisper-banner' }, recErrorMsg));
        }

        if (st === 'idle') {
          recBox.append(
            el('div', { class: 'row' },
              el('button', {
                type: 'button',
                class: 'btn primary',
                disabled: isBusy,
                'data-tip': 'Begin recording your own voice from your computer’s microphone (you can pause anytime to turn a page).',
                onclick: () => void startMicRecording(),
              }, '● Start Recording'),
              item.uploadedMediaFile && el('span', { class: 'badge ok' }, `Saved capture: ${item.uploadedMediaFile}`),
            ),
          );
        } else if (st === 'recording' || st === 'paused') {
          recBox.append(
            el('div', { class: 'row' },
              el('span', { class: `badge ${st === 'recording' ? 'err' : 'warn'}`, style: 'font-size:0.96em;padding:6px 14px' },
                st === 'recording' ? '● Recording Live' : '⏸ Recording Paused',
              ),
              el('strong', { 'data-rec-clock': item.id, style: 'font-size:1.25em;min-width:60px' }, fmtSecClock(recElapsedSec)),
              el('div', { class: 'progress-track', style: 'flex:1;min-width:140px' },
                el('div', { class: 'progress-fill', 'data-mic-meter': item.id, style: 'width:8%' }),
              ),
            ),
            el('div', { class: 'row' },
              el('button', {
                type: 'button',
                class: 'btn',
                'data-tip': st === 'recording'
                  ? 'Pause recording quietly while you turn a page or catch your breath — resume cleanly into the same take.'
                  : 'Resume recording right where you paused.',
                onclick: () => {
                  if (!recRecorder) return;
                  if (recStatus === 'recording' && recRecorder.state === 'recording') {
                    recRecorder.pause();
                    recStatus = 'paused';
                  } else if (recStatus === 'paused' && recRecorder.state === 'paused') {
                    recRecorder.resume();
                    recStatus = 'recording';
                  }
                  ctx.render();
                },
              }, st === 'recording' ? '⏸ Pause (Turn Page)' : '▶ Resume Recording'),
              el('button', {
                type: 'button',
                class: 'btn ok',
                'data-tip': 'Finish recording so you can listen back and click Build Segment at the top to save & polish.',
                onclick: () => {
                  if (recRecorder && recRecorder.state !== 'inactive') recRecorder.stop();
                },
              }, '■ Stop & Review'),
              el('button', {
                type: 'button',
                class: 'btn sm danger',
                'data-tip': 'Cancel and discard this recording without changing your segment.',
                onclick: () => { resetVoiceRecorder(null); ctx.render(); },
              }, 'Cancel'),
            ),
          );
        } else if (st === 'recorded' && recBlob && recPreviewUrl) {
          recBox.append(
            el('strong', null, `Preview Your Recording (${fmtSecClock(recElapsedSec)}) — click Build Segment at the top to polish & save:`),
            el('audio', { src: recPreviewUrl, controls: true, style: 'width:100%;max-width:520px' }),
            el('div', { class: 'row' },
              el('button', {
                type: 'button',
                class: 'btn',
                disabled: isBusy,
                'data-tip': 'Discard this take and record your voice again from scratch.',
                onclick: () => void startMicRecording(),
              }, '↺ Record Again'),
              el('button', {
                type: 'button',
                class: 'btn sm danger',
                disabled: isBusy,
                'data-tip': 'Discard this new take and go back to idle.',
                onclick: () => { resetVoiceRecorder(null); ctx.render(); },
              }, 'Discard Take'),
            ),
          );
        }

        body.append(recBox);
      } else if (item.mp3Source === 'youtube') {
        body.append(renderYouTubeSection(item));
      } else {
        body.append(
          el('div', { class: 'row' },
            el('button', {
              type: 'button',
              class: 'btn primary',
              'data-tip': 'Pick an MP3, WAV, or M4A audio file from your computer to copy into this concert folder (then click Build Segment at the top).',
              onclick: async () => {
                try {
                  const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, 'mp3');
                  if (res) {
                    ctx.loaded = res.state;
                    ctx.toast(`Selected "${res.copiedFile}" — click Build Segment at the top to build this file!`, 'ok');
                    ctx.render();
                  }
                } catch (e: any) {
                  ctx.toast(e?.message || 'Could not load audio file.', 'err');
                }
              },
            }, item.uploadedMediaFile ? 'Choose Different Audio File…' : 'Choose Audio File (.mp3 / .wav)…'),
            item.uploadedMediaFile && el('span', { class: 'badge ok' }, `Selected file: ${item.uploadedMediaFile}`),
          ),
        );
      }
    } else if (item.kind === 'mp4') {
      const srcTabs = el('div', { class: 'row' },
        ...([
          ['youtube', 'Video from YouTube', 'Paste a YouTube video or playlist link to download HD video clips (with optional Chapter checklist & Time Picker).'],
          ['upload', 'Ready-Made Video File', 'Choose an existing MP4, MKV, or MOV video file already saved on your computer.'],
        ] as const).map(([src, lbl, tip]) =>
          el('button', {
            type: 'button',
            class: `btn sm ${item.mp4Source === src ? 'primary' : ''}`,
            'data-tip': tip,
            onclick: () => { item.mp4Source = src; scheduleSave(true); },
          }, lbl),
        ),
      );
      body.append(srcTabs);
      if (item.mp4Source === 'youtube') {
        body.append(renderYouTubeSection(item));
      } else {
        body.append(
          el('div', { class: 'row' },
            el('button', {
              type: 'button',
              class: 'btn primary',
              'data-tip': 'Pick an MP4 or MOV video file from your computer to copy into this concert folder (then click Build Segment at the top).',
              onclick: async () => {
                try {
                  const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, 'mp4');
                  if (res) {
                    ctx.loaded = res.state;
                    ctx.toast(`Selected "${res.copiedFile}" — click Build Segment at the top to build this video!`, 'ok');
                    ctx.render();
                  }
                } catch (e: any) {
                  ctx.toast(e?.message || 'Could not load video file.', 'err');
                }
              },
            }, item.uploadedMediaFile ? 'Choose Different Video File…' : 'Choose Video File (.mp4)…'),
            item.uploadedMediaFile && el('span', { class: 'badge ok' }, `Selected file: ${item.uploadedMediaFile}`),
          ),
        );
      }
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

      if (!simple && item.kind === 'mp4' && item.mp4Source === 'upload') {
        previewBox.append(
          el('div', { class: 'row' },
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-tip': 'Trim the beginning of this uploaded video to start at the current paused time (then click Build Segment at the top).',
              onclick: () => {
                item.videoPolish.trimStartSec = Math.round(player.currentTime || 0);
                item.videoPolishEnabled = true;
                ctx.toast(`Marked Trim Start at ${fmtSecClock(item.videoPolish.trimStartSec)}`, 'ok');
                scheduleSave(true);
              },
            }, 'Mark Trim Start Here'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-tip': 'Trim the end of this uploaded video to finish at the current paused time (then click Build Segment at the top).',
              onclick: () => {
                item.videoPolish.trimEndSec = Math.round(player.currentTime || 0);
                item.videoPolishEnabled = true;
                ctx.toast(`Marked Trim End at ${fmtSecClock(item.videoPolish.trimEndSec)}`, 'ok');
                scheduleSave(true);
              },
            }, 'Mark Trim End Here'),
          ),
        );
      }
      body.append(previewBox);
    }

    // ---- Optional Sections (Audio & Video Segments Only) ----
    if (item.kind === 'mp3' || item.kind === 'mp4') {
      // 0. Printed Program Booklet Note for This Segment (completely separate from on-screen Display Cards; never marks segment Needs Build!)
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
          el('p', { class: 'muted', style: 'margin:0;font-size:0.93em' },
            'Write as detailed a story, biography, and add as many photos as you like for your audience’s printed Program Notes booklet. Appears automatically in concert order under this segment’s name — completely separate from on-screen TV/projector cards, and never changes your MP3/MP4 file.',
          ),
          el('div', { class: 'card col', style: 'padding:0;overflow:hidden;background:var(--surface-2)' },
            segBar,
            el('div', { style: 'padding:10px 12px' }, segEditor),
          ),
        ),
      );
      body.append(segNoteDet);

      // 1. Colorful On-Screen TV / Projector Display Card(s)
      if (!simple || (item.displayCards?.length || 0) > 0) {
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

  // ---- Insert-Between Helper Bar (dismisses on Escape or clicking outside!) ----
  function renderInsertBar(atIdx: number): HTMLElement {
    const isOpen = insertSlotOpen === atIdx;
    const wrap = el('div', { class: 'insert-slot', ...(isOpen ? { 'data-insert-slot-open': '1' } : {}) });
    if (!isOpen) {
      wrap.append(
        el('button', {
          type: 'button',
          class: 'insert-btn',
          'data-tip': 'Insert a new Audio, Video, Quiet Pause, or Concert Auto-Pause segment right at this exact spot (all 01_, 02_, 03_ numbers shift cleanly!).',
          onclick: () => { insertSlotOpen = atIdx; ctx.render(); },
        }, '+ Insert Segment Here'),
      );
      return wrap;
    }
    wrap.append(
      el('div', { class: 'row card', style: 'padding:8px 12px' },
        el('span', { class: 'muted' }, 'Insert here:'),
        el('button', { type: 'button', class: 'btn sm primary', 'data-tip': 'Insert a new numbered Audio (.mp3) segment at this exact position.', onclick: () => void addItem('mp3', atIdx) }, '+ Audio (MP3)'),
        el('button', { type: 'button', class: 'btn sm primary', 'data-tip': 'Insert a new numbered Video (.mp4) segment at this exact position.', onclick: () => void addItem('mp4', atIdx) }, '+ Video (MP4)'),
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Insert a timed silent MP3 pause file (e.g. 5 seconds) at this position.', onclick: () => void addItem('pause', atIdx) }, '+ Quiet Pause (MP3)'),
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Insert an independent Concert Auto-Pause (pauses Concert Mode automatically until you click PLAY — creates zero MP3 file).', onclick: () => void addItem('stop', atIdx) }, '+ Concert Auto-Pause'),
        el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Close this insert bar (or press Escape / click outside).', onclick: () => { insertSlotOpen = null; ctx.render(); } }, 'Cancel'),
      ),
    );
    return wrap;
  }

  // ---- Main Tab Layout ----
  const root = el('div', { class: 'col' });

  const totalPlayable = project.items.filter((it) => isPlayableKind(it.kind)).length;
  const readyPlayable = project.items.filter((it) => isPlayableKind(it.kind) && isItemReady(it)).length;
  const pendingCount = totalPlayable - readyPlayable;

  const checkMenuBtn = el('button', {
    type: 'button',
    class: 'btn',
    'data-check-menu-btn': '1',
    'aria-expanded': String(showCheckMenuOpen),
    'data-tip': 'Open final concert polish checks: verify every numbered file plays cleanly, or automatically match volume evenly across the whole show.',
    onclick: () => { showCheckMenuOpen = !showCheckMenuOpen; ctx.render(); },
  }, 'Check & Balance Show ▾');

  const checkMenuPop = showCheckMenuOpen
    ? el('div', { class: 'menu-pop', 'data-check-menu-pop': '1', role: 'menu' },
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-tip': 'Inspect every numbered audio and video file in this concert to verify nothing is missing or unbuilt before guests arrive.',
          onclick: async () => {
            showCheckMenuOpen = false;
            const report = await ctx.bridge.runPreShowCheck(dir, project);
            const summary = report.ok
              ? `All ${report.readyCount} files verified and ready (${fmtMinSec(report.totalDurationSec)} total)!`
              : `${report.readyCount} of ${report.totalPlayable} ready — ${report.issues.filter((i) => i.level === 'error').length} segment(s) need attention.`;
            ctx.toast(summary, report.ok ? 'ok' : 'err');
            await ctx.confirm(
              'Pre-Show Readiness Check',
              report.issues.map((i) => `${i.level === 'ok' ? '✓' : i.level === 'warn' ? '!' : '✗'} ${i.serial ? `${i.serial}. ` : ''}${i.title}: ${i.message}`).join('\n'),
              'Got It',
            );
            ctx.render();
          },
        }, el('strong', null, 'Pre-Show Readiness Check'), el('span', null, 'Verify every 01_–30_ file plays cleanly before guests arrive')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-tip': 'Automatically equalize loudness across all your spoken announcements, YouTube pieces, and uploads so you never need to touch the speaker volume knob.',
          onclick: async () => {
            showCheckMenuOpen = false;
            try {
              ctx.loaded = await ctx.bridge.balanceVolumeWholeShow(dir, project);
              ctx.toast('Volume balanced evenly across the entire show!', 'ok');
              ctx.render();
            } catch (e: any) { ctx.toast(e?.message || 'Volume balance failed.', 'err'); }
          },
        }, el('strong', null, 'Balance Volume Across Whole Show'), el('span', null, 'Make spoken intros, YouTube songs & uploads match hall loudness')),
      )
    : null;

  const checkMenuWrap = el('div', { class: 'menu-wrap', 'data-check-menu-wrap': '1' }, checkMenuBtn, checkMenuPop);

  if (showCheckMenuOpen && checkMenuPop) {
    window.requestAnimationFrame(() => positionPopoverMenu(checkMenuPop, checkMenuBtn));
  }

  const avToolbar = el('div', { class: 'av-toolbar', 'data-av-toolbar': '1' },
    el('div', { class: 'row' },
      el('button', { type: 'button', class: 'btn primary', 'data-tip': 'Add a new numbered Audio (.mp3) segment — choose Spoken Voice, Record My Own Voice, Sound from YouTube, or an existing MP3.', onclick: () => void addItem('mp3') }, '+ Add Audio (MP3)'),
      el('button', { type: 'button', class: 'btn primary', 'data-tip': 'Add a new numbered Video (.mp4) segment from YouTube (supports Chapters & Playlists!) or an MP4 file on your PC.', onclick: () => void addItem('mp4') }, '+ Add Video (MP4)'),
      el('button', { type: 'button', class: 'btn', 'data-tip': 'Add a timed silent MP3 breathing pause (e.g. 5 seconds) between pieces — creates an actual numbered silent MP3 file for USB players too.', onclick: () => void addItem('pause') }, '+ Add Quiet Pause (MP3)'),
      el('button', { type: 'button', class: 'btn', 'data-tip': 'Add an independent Concert Auto-Pause — automatically stops and activates Big PAUSE in Concert Mode until you click PLAY (creates zero MP3 file, never copied to USB).', onclick: () => void addItem('stop') }, '+ Add Concert Auto-Pause'),
      el('button', { type: 'button', class: 'btn', 'data-tip': 'Search all your previous concerts and copy any spoken intro, song, video, Display Card, or booklet note straight into today’s show!', onclick: () => ctx.openReuseModal() }, 'Reuse from Past Show…'),
    ),
    el('div', { class: 'row' },
      checkMenuWrap,
    ),
  );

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

  if (undoSplit) {
    const snap = undoSplit;
    root.append(
      el('div', { class: 'whisper-banner row-between', 'data-undo-split-banner': '1' },
        el('span', null, `Split "${snap.undo.originalItem.title}" into ${snap.segmentCount} separate numbered segments directly below.`),
        el('div', { class: 'row' },
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            'data-undo-split-btn': '1',
            'data-tip': 'Undo the split and restore your original multi-clip segment exactly as it was before.',
            onclick: async () => {
              const liveProj = ctx.loaded?.project;
              if (!liveProj) return;
              if (snap.timer) window.clearTimeout(snap.timer);
              liveProj.items = undoExpandedMultiClipSegment(liveProj.items, snap.undo);
              liveProj.nextPanelNum = snap.undo.prevNextPanelNum;
              ctx.activeItemId = snap.undo.originalItem.id;
              undoSplit = null;
              ctx.loaded = await ctx.bridge.saveProject(dir, liveProj, 'Undid multi-clip split');
              ctx.toast(`Restored "${snap.undo.originalItem.title}" with all ${snap.undo.originalItem.clips.length} clips intact!`, 'ok');
              ctx.render();
            },
          }, 'Undo Split'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            'data-tip': 'Hide this undo notice.',
            onclick: () => { if (snap.timer) window.clearTimeout(snap.timer); undoSplit = null; ctx.render(); },
          }, 'Dismiss'),
        ),
      ),
    );
  }

  if (!project.items.length) {
    root.append(
      el('div', { class: 'card col', style: 'align-items:center;text-align:center;padding:42px 24px' },
        el('h2', { style: 'font-family:var(--font-serif);margin:0' }, 'Your Concert Program Starts Here'),
        el('p', { class: 'muted', style: 'max-width:560px;margin:0' },
          'Add your spoken announcements, YouTube videos or songs, ready-made MP3/MP4 files, quiet pauses, and Concert Auto-Pauses in the order you want them played. Every file is numbered automatically (01_, 02_, 03_…).',
        ),
        el('div', { class: 'row', style: 'margin-top:8px' },
          el('button', { type: 'button', class: 'btn primary', 'data-tip': 'Add your first spoken announcement, recording, or music audio segment.', onclick: () => void addItem('mp3') }, '+ Add First Audio / Announcement'),
          el('button', { type: 'button', class: 'btn primary', 'data-tip': 'Add your first YouTube or local video segment.', onclick: () => void addItem('mp4') }, '+ Add First Video'),
          el('button', { type: 'button', class: 'btn', 'data-tip': 'Copy a piece you already prepared in an earlier concert.', onclick: () => ctx.openReuseModal() }, 'Reuse from a Past Program'),
        ),
      ),
    );
    return { toolbar: avToolbar, content: root };
  }

  // Two-column layout: Sticky Left Program Order Rail + Right Segment Cards
  const rail = el('aside', { class: 'card rail order-rail', 'aria-label': 'Program order list' },
    el('div', { class: 'row-between' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, 'Program Order'),
      el('span', { class: 'muted', 'data-rail-ready-count': '1' }, `${readyPlayable}/${totalPlayable} ready`),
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
          ? `Build all ${pendingCount} pending or modified segment${pendingCount === 1 ? '' : 's'} (skipping already-ready segments) and finalize the whole project.`
          : 'All playable segments are already built and up to date.',
        onclick: () => void ctx.buildProjectNow({ forceRebuildAll: false }),
      }, ctx.projectBuilding ? 'Building…' : `Build Pending (${pendingCount})`),
      el('button', {
        type: 'button',
        class: 'btn sm',
        disabled: ctx.projectBuilding || totalPlayable === 0,
        'data-rail-rebuild-all': '1',
        'data-tip': totalPlayable > 0
          ? `Force a clean rebuild of ALL ${totalPlayable} playable segment${totalPlayable === 1 ? '' : 's'} from scratch (even ones already marked Ready ✓) and finalize the whole project.`
          : 'Add at least one Audio, Video, or Quiet Pause segment first.',
        onclick: () => void ctx.buildProjectNow({ forceRebuildAll: true }),
      }, 'Rebuild All'),
    ),
  );

  project.items.forEach((it) => {
    const ready = isItemReady(it);
    if (filterMode === 'todo' && ready) return;
    if (filterMode === 'ready' && !ready) return;
    const spec = serialPlan.get(it.id);
    const built = loaded.built[it.id];
    const subText = it.kind === 'stop'
      ? 'Concert Auto-Pause (No File)'
      : it.kind === 'slide'
        ? 'Intermission Slide'
        : ready && built?.durationSec
          ? fmtMinSec(built.durationSec)
          : (built ? 'Needs Rebuild' : 'Needs Build');

    rail.append(
      el('button', {
        type: 'button',
        class: `rail-item ${ctx.activeItemId === it.id ? 'active' : ''}`,
        'data-rail-item': it.id,
        'data-tip': `Open "${it.title}" (${spec ? spec.fileName : it.kind === 'stop' ? 'Concert Auto-Pause' : 'Slide'}) for editing.`,
        onclick: () => {
          ctx.activeItemId = it.id;
          ctx.render();
          document.querySelector(`[data-panel-id="${it.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        },
      },
        el('span', { class: `rail-num ${it.kind === 'stop' ? 'stop' : it.kind === 'slide' ? 'slide' : ''}` }, spec ? spec.serialLabel : (it.kind === 'stop' ? 'PAUSE' : 'SLIDE')),
        el('div', { class: 'rail-text' },
          el('div', { class: 'rail-name' }, spec ? spec.fileName : it.title),
          el('div', { class: 'rail-sub', 'data-rail-sub': it.id }, subText),
        ),
        el('span', { class: `badge ${ready ? 'ok' : 'warn'}`, 'data-rail-badge': it.id }, ready ? '✓' : '…'),
      ),
    );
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

  root.append(el('div', { class: 'av-grid' }, rail, stack));
  return { toolbar: avToolbar, content: root };
}

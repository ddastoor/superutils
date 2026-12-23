// Tab 1 ("Audio & Video") — Self-contained numbered panels (01_intro.mp3, 07_Pause_5s.mp3, ...),
// sticky Left Program Order rail with Insert-Between & Move Up/Down, spoken announcements with
// ultra-thin studio voices & Pronunciation Helper, native zero-terminal YouTube clips with optional
// embedded "Watch & Pick Times" player (+ yt-dlp stream fallback), visual Mark Start/End trimmer,
// Colorful Display Cards, Speaking Notes & Pause Markers, Already Played Before? whisper badge,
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
  type PastShowMatch,
  type YtVideoMeta,
} from '../../../src/lib/program-desktop';
import { computeContiguousSerialPlan, fmtMinSec, stripHtmlToPlain } from '../../../src/lib/program-notes';
import { renderDisplayCardsSection } from './card-editor';
import { el, renderInlineProgress, svgIcon, type AppCtx } from './app-ctx';

type FilterMode = 'all' | 'todo' | 'ready';

// Ephemeral UI state persisted across re-renders within the session
let filterMode: FilterMode = 'all';
let insertSlotOpen: number | null = null;
let undoDeleted: { item: ProgramItem; index: number } | null = null;
let busyItemId: string | null = null;
let showCheckMenuOpen = false;
let audioSaveTimer: number | null = null;
const ytMetaCache = new Map<string, YtVideoMeta>();
const ytPickerOpen = new Set<string>(); // key = `${itemId}:${clipIdx}`
const ytFallbackStream = new Map<string, string>(); // videoId -> direct mp4 stream URL
const alreadyPlayedCache = new Map<string, PastShowMatch[]>(); // itemId -> matches
const ytLoginNeededItems = new Set<string>();

// Ephemeral microphone recorder state (#4 Record My Own Voice)
let recItemId: string | null = null;
let recStatus: 'idle' | 'recording' | 'paused' | 'recorded' = 'idle';
let recElapsedSec = 0;
let recChunks: Blob[] = [];
let recBlob: Blob | null = null;
let recMimeExt = 'webm';
let recPreviewUrl: string | null = null;
let recRecorder: MediaRecorder | null = null;
let recStream: MediaStream | null = null;
let recTimer: number | null = null;
let recAudioCtx: AudioContext | null = null;
let recRaf: number | null = null;
let recErrorMsg = '';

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

export function renderAudioVideoTab(ctx: AppCtx): HTMLElement {
  const loaded = ctx.loaded;
  if (!loaded) return el('div', { class: 'card' }, 'Loading program…');
  const project = loaded.project;
  const dir = loaded.dir;
  const simple = ctx.settings.simpleMode;
  const serialPlan = computeContiguousSerialPlan(project.items, true);

  const scheduleSave = (reRender = false) => {
    if (reRender) ctx.render();
    if (audioSaveTimer) window.clearTimeout(audioSaveTimer);
    audioSaveTimer = window.setTimeout(() => { audioSaveTimer = null; void ctx.saveProjectNow(); }, 450);
  };

  const flushSaveNow = () => {
    if (audioSaveTimer) { window.clearTimeout(audioSaveTimer); audioSaveTimer = null; }
    return ctx.saveProjectNow();
  };

  const getLiveItem = (itemId: string): ProgramItem | undefined =>
    ctx.loaded?.project.items.find((x) => x.id === itemId);

  const buildTalkMarkerRows = (itemId: string): HTMLElement[] => {
    const cur = getLiveItem(itemId);
    const list = cur ? (cur.talkMarkers ||= []) : [];
    return list.map((mk) => {
      const markerId = mk.id;
      return el('div', { class: 'row', 'data-talk-marker-row': markerId },
        el('input', {
          class: 'input',
          style: 'width:105px',
          value: fmtSecClock(mk.timeSec),
          onchange: (e: Event) => {
            const p = (e.target as HTMLInputElement).value.trim().split(':').map(Number);
            mk.timeSec = p.length === 2 ? p[0] * 60 + p[1] : Math.max(0, Number(p[0]) || 0);
            scheduleSave(false);
          },
        }),
        el('input', {
          class: 'input',
          style: 'flex:1',
          placeholder: 'What you plan to explain here…',
          value: mk.note,
          oninput: (e: Event) => { mk.note = (e.target as HTMLInputElement).value; scheduleSave(false); },
        }),
        el('button', {
          type: 'button',
          class: 'btn sm danger',
          onclick: () => {
            const live = getLiveItem(itemId);
            if (!live) return;
            const liveMarkers = (live.talkMarkers ||= []);
            const mIdx = liveMarkers.findIndex((m) => m.id === markerId);
            if (mIdx >= 0) liveMarkers.splice(mIdx, 1);
            refreshTalkMarkersInDom(itemId);
            ctx.toast('Removed talk pause marker', 'info');
            void flushSaveNow();
          },
        }, 'Remove'),
      );
    });
  };

  const refreshTalkMarkersInDom = (itemId: string, ensureOpen = false): boolean => {
    const cur = getLiveItem(itemId);
    const count = cur?.talkMarkers?.length || 0;
    const listEl = document.querySelector(`[data-talk-markers-list="${itemId}"]`);
    const summaryEl = document.querySelector(`[data-notes-summary-title="${itemId}"]`);
    const detEl = document.querySelector(`details[data-details-key="${itemId}:notes"]`) as HTMLDetailsElement | null;
    if (!listEl) return false;
    listEl.replaceChildren(...buildTalkMarkerRows(itemId));
    if (summaryEl) {
      summaryEl.textContent = `Optional: My Private Speaking Notes & Pause Markers${count ? ` (${count} marker${count === 1 ? '' : 's'})` : ''}`;
    }
    if (ensureOpen && detEl) detEl.open = true;
    return true;
  };

  const isItemReady = (it: ProgramItem): boolean => {
    if (it.kind === 'slide' || it.kind === 'stop') return true;
    return Boolean(loaded.built[it.id]);
  };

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

    // Immediately reconcile serial numbers on disk (e.g. inserting at #3 shifts #3..#9 -> #4..#10 cleanly!)
    ctx.loaded = await ctx.bridge.saveProject(dir, project, `Added "${it.title}"`);
    ctx.render();

    if (kind === 'pause') {
      try {
        ctx.loaded = await ctx.bridge.buildSilenceItem(dir, ctx.loaded.project, it.id, it.pauseSeconds);
        ctx.toast(`Created ${it.pauseSeconds}s quiet pause!`, 'ok');
        ctx.render();
      } catch (e: any) {
        ctx.toast(e?.message || 'Could not create pause file.', 'err');
      }
    }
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

  // ---- Spoken TTS Synthesis (using shared Kokoro/Piper WASM worker backed by local disk models!) ----
  const synthesizeSpoken = async (item: ProgramItem, testOneSentence = false) => {
    const rawNarration = richHtmlToNarration(item.ttsHtml);
    const narration = testOneSentence
      ? (rawNarration.split(/[.!?\n]/).find((s) => s.trim().length > 4)?.trim() || 'Good evening, dear friends. Welcome to our music appreciation gathering.')
      : rawNarration;
    if (!narration.trim()) {
      ctx.toast('Please type or upload some words for this spoken announcement first.', 'err');
      return;
    }

    const spokenText = applyPronunciationRules(narration, ctx.settings.pronunciationRules, ctx.settings.pronunciationEnabled);
    const vSpec = desktopVoiceById(item.voiceId) || desktopVoiceById('in_ananya')!;
    const vStatus = ctx.voices.find((v) => v.id === vSpec.id);
    if (vStatus && !vStatus.installed) {
      ctx.toast(`"${vSpec.label}" is not downloaded yet—opening Voice Manager…`, 'info');
      ctx.openVoiceManagerModal();
      return;
    }

    busyItemId = item.id;
    const jobId = `tts_${Date.now().toString(36)}`;
    const ac = new AbortController();
    const jobTitle = testOneSentence ? `Testing Voice (${vSpec.label.split('—')[0].trim()})…` : `Creating Spoken Audio (${item.title})…`;
    ctx.setLocalProgress(
      { jobId, kind: 'tts', title: jobTitle, detail: 'Starting voice engine…', pct: 5, cancellable: true },
      { itemId: item.id, onCancel: () => ac.abort() },
    );
    ctx.render();
    try {
      const { synthesizeNarrationMp3 } = await import('../../../src/lib/program-media');
      const res = await synthesizeNarrationMp3(spokenText, {
        voiceId: vSpec.id,
        speed: item.speed || 0.96,
        accentWarmth: item.accentWarmth ?? vSpec.blend?.weight ?? 0.16,
        baseUrl: ctx.bridge.modelBaseUrl,
        signal: ac.signal,
        onProgress: (frac, label) => {
          ctx.setLocalProgress(
            { jobId, kind: 'tts', title: jobTitle, detail: label, pct: Math.max(5, Math.min(99, Math.round(frac * 100))), cancellable: true },
            { itemId: item.id, onCancel: () => ac.abort() },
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
      if (testOneSentence) {
        ctx.setLocalProgress({ jobId, kind: 'tts', title: 'Playing voice preview!', detail: vSpec.label.split('—')[0].trim(), pct: 100, done: true }, { itemId: null });
        const url = URL.createObjectURL(res.blob);
        const a = new Audio(url);
        a.onended = () => URL.revokeObjectURL(url);
        void a.play();
        ctx.toast(`Playing quick voice test (${vSpec.label.split('—')[0].trim()})`, 'ok');
      } else {
        ctx.setLocalProgress({ jobId, kind: 'tts', title: jobTitle, detail: 'Saving numbered MP3 into your program folder…', pct: 97 }, { itemId: item.id });
        const bytes = new Uint8Array(await res.blob.arrayBuffer());
        await ctx.saveProjectNow();
        ctx.loaded = await ctx.bridge.saveBuiltItemBytes(dir, item.id, bytes, 'mp3', true);
        ctx.setLocalProgress({ jobId, kind: 'tts', title: `Spoken audio ready (${fmtMinSec(res.durationSec)})!`, detail: item.title, pct: 100, done: true }, { itemId: null });
        ctx.toast(`Created spoken announcement (${fmtMinSec(res.durationSec)})!`, 'ok');
      }
    } catch (e: any) {
      const msg = e?.message || 'Could not create spoken voice.';
      ctx.setLocalProgress({ jobId, kind: 'tts', title: 'Voice creation stopped', detail: msg, pct: 100, done: true, error: msg }, { itemId: null });
      ctx.toast(msg, 'err');
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      ctx.render();
    }
  };

  // ---- Build YouTube / Upload / Batch ----
  const buildYouTubePanel = async (item: ProgramItem) => {
    busyItemId = item.id;
    ytLoginNeededItems.delete(item.id);
    ctx.setLocalProgress(
      { jobId: `yt_pre_${Date.now()}`, kind: 'youtube', title: `Downloading "${item.title}"…`, detail: 'Connecting to YouTube…', pct: -1, cancellable: true },
      { itemId: item.id },
    );
    ctx.render();
    try {
      ctx.loaded = await ctx.bridge.buildYouTubeItem(dir, project, item.id);
      ctx.toast(`Built "${item.title}" successfully!`, 'ok');
    } catch (e: any) {
      const msg = String(e?.message || e);
      if (msg.includes('YOUTUBE_LOGIN_NEEDED')) {
        ytLoginNeededItems.add(item.id);
        ctx.toast('YouTube asked for sign-in—use the 1-click Edge/Chrome button in this card.', 'err');
      } else {
        ctx.toast(msg, 'err');
      }
    } finally {
      busyItemId = null;
      ctx.activeItemProgressId = null;
      ctx.render();
    }
  };

  const buildAllPending = async () => {
    const pending = project.items.filter((it) => isPlayableKind(it.kind) && !isItemReady(it));
    if (!pending.length) { ctx.toast('All segments in this program are already ready!', 'ok'); return; }
    for (let i = 0; i < pending.length; i++) {
      const it = pending[i];
      ctx.setLocalProgress(
        { jobId: `batch_${i}`, kind: 'ffmpeg', title: `Building segment ${i + 1} of ${pending.length}: ${it.title}`, detail: 'Preparing…', pct: Math.round((i / pending.length) * 100) },
        { itemId: it.id },
      );
      if (it.kind === 'pause') {
        ctx.loaded = await ctx.bridge.buildSilenceItem(dir, project, it.id, it.pauseSeconds);
      } else if (it.kind === 'mp3' && it.mp3Source === 'tts' && richHtmlToNarration(it.ttsHtml)) {
        await synthesizeSpoken(it, false);
      } else if ((it.kind === 'mp4' && it.mp4Source === 'youtube') || (it.kind === 'mp3' && it.mp3Source === 'youtube')) {
        if (effectiveClipUrl(it.clips, 0)) await buildYouTubePanel(it);
      } else if (it.uploadedMediaFile) {
        ctx.loaded = await ctx.bridge.buildAudioOrVideoUploadItem(dir, project, it.id);
      }
    }
    ctx.setLocalProgress({ jobId: 'batch_done', kind: 'ffmpeg', title: `Finished all ${pending.length} pending segments!`, detail: '', pct: 100, done: true }, { itemId: null });
    ctx.toast('Finished building pending segments!', 'ok');
    ctx.render();
  };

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
    const timeReadout = el('span', { class: 'badge ok' }, 'Current time: 0:00');
    let liveTimeSec = 0;

    let setStartBtn: HTMLButtonElement;
    let setEndBtn: HTMLButtonElement;
    let addMarkerBtn: HTMLButtonElement;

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
      addMarkerBtn.textContent = `Pause to Talk Here (${lbl})`;
    };

    const playerHost = el('div', { class: 'yt-embed-wrap' });
    let seekBy: (delta: number) => void = () => {};

    if (directStream) {
      // Native HTML5 <video> fallback (works even on music-label videos that disable iframe embedding!)
      const v = el('video', { src: directStream, controls: true, preload: 'metadata' }) as HTMLVideoElement;
      v.ontimeupdate = () => updateTimeUi(v.currentTime || 0);
      v.onpause = () => updateTimeUi(v.currentTime || 0);
      seekBy = (d) => { v.currentTime = Math.max(0, (v.currentTime || 0) + d); updateTimeUi(v.currentTime); };
      playerHost.append(v);
    } else {
      // Embedded YouTube IFrame Player with postMessage currentTime listener
      const ifr = el('iframe', {
        src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vidId)}?enablejsapi=1&rel=0&modestbranding=1`,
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

    // ZERO-RELOAD MARKING: updates Start/End boxes & summary pill in place without destroying the YouTube iframe!
    setStartBtn = el('button', {
      type: 'button',
      class: 'btn sm primary',
      onclick: () => {
        row.mode = 'range';
        row.startText = fmtSecClock(liveTimeSec);
        syncRangeInputs();
        clipSummaryPill.textContent = formatClipSummary();
        ctx.toast(`Marked Clip ${clipIdx + 1} Start at ${row.startText} — keep playing to pick the End!`, 'ok');
        scheduleSave(false);
      },
    }, 'Mark Start Here (0:00)') as HTMLButtonElement;

    setEndBtn = el('button', {
      type: 'button',
      class: 'btn sm primary',
      onclick: () => {
        row.mode = 'range';
        row.endText = fmtSecClock(liveTimeSec);
        syncRangeInputs();
        clipSummaryPill.textContent = formatClipSummary();
        ctx.toast(`Marked Clip ${clipIdx + 1} End at ${row.endText}!`, 'ok');
        scheduleSave(false);
      },
    }, 'Mark End Here (0:00)') as HTMLButtonElement;

    addMarkerBtn = el('button', {
      type: 'button',
      class: 'btn sm',
      onclick: () => {
        const live = getLiveItem(item.id) || item;
        const list = (live.talkMarkers ||= []);
        list.push({ id: `tm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`, timeSec: Math.round(liveTimeSec), note: 'Pause & explain to audience' });
        const updatedInPlace = refreshTalkMarkersInDom(live.id, true);
        ctx.toast(`Saved Concert Talk Pause at ${fmtSecClock(liveTimeSec)} (video stays ready here)`, 'ok');
        if (!updatedInPlace) ctx.render();
        void flushSaveNow();
      },
    }, 'Pause to Talk Here (0:00)') as HTMLButtonElement;

    const fallbackBtn = el('button', {
      type: 'button',
      class: 'btn sm',
      title: 'Use this if YouTube says "Video unavailable" inside the embedded player',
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
        el('button', { type: 'button', class: 'btn sm', title: 'Jump back 5 seconds', onclick: () => seekBy(-5) }, '−5s'),
        el('button', { type: 'button', class: 'btn sm', title: 'Jump back 1 second', onclick: () => seekBy(-1) }, '−1s'),
        el('button', { type: 'button', class: 'btn sm', title: 'Jump forward 1 second', onclick: () => seekBy(1) }, '+1s'),
        el('button', { type: 'button', class: 'btn sm', title: 'Jump forward 5 seconds', onclick: () => seekBy(5) }, '+5s'),
      ),
      el('div', { class: 'row' }, setStartBtn, setEndBtn, addMarkerBtn, fallbackBtn),
    );

    // Friendly plain-English side guide right beside the video!
    const guideCard = el('aside', { class: 'yt-picker-guide', 'aria-label': 'How to pick clip times' },
      el('h4', null, 'How to Pick Your Clip (3 Easy Steps)'),
      el('ol', { class: 'yt-picker-steps' },
        el('li', null, el('strong', null, 'Play & pause at the Start: '), 'Play the video on the left and pause right where you want this clip to begin (use −5s / −1s / +1s / +5s to adjust). Click ', el('strong', null, 'Mark Start Here'), '.'),
        el('li', null, el('strong', null, 'Play & pause at the End: '), 'Keep playing and pause where you want this clip to stop. Click ', el('strong', null, 'Mark End Here'), '. Your video stays paused right where you left it!'),
        el('li', null, el('strong', null, 'Join multiple clips into ONE file: '), 'Need another part of this same video (or a different YouTube video)? Click the button below—all clips in this segment join seamlessly into one numbered file.'),
      ),
      clipSummaryPill,
      el('p', { class: 'yt-picker-note' },
        el('strong', null, 'Pause to Talk Here (optional): '),
        'Marks a spot where Concert Mode pauses automatically so you can stand up and explain the music to your audience.',
      ),
      el('button', {
        type: 'button',
        class: 'btn sm primary',
        style: 'align-self:flex-start',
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

  // ---- YouTube Source Section (Zero Terminal!) ----
  function renderYouTubeSection(item: ProgramItem): HTMLElement {
    const box = el('div', { class: 'col' });
    const firstUrl = effectiveClipUrl(item.clips, 0);
    const firstMeta = firstUrl ? ytMetaCache.get(firstUrl) : undefined;

    if (firstMeta) {
      box.append(
        el('div', { class: 'yt-preview-box' },
          el('img', { src: firstMeta.thumbnailUrl, alt: '' }),
          el('div', { class: 'col', style: 'gap:3px;flex:1' },
            el('strong', null, firstMeta.title),
            el('span', { class: 'muted' }, `${firstMeta.channel || 'YouTube'} · Length: ${fmtMinSec(firstMeta.durationSec)}`),
          ),
        ),
      );
    }

    item.clips.forEach((row, cIdx) => {
      const effUrl = effectiveClipUrl(item.clips, cIdx);
      const clipCard = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2)' });

      const urlIn = el('input', {
        class: 'input',
        style: 'flex:1;min-width:240px',
        placeholder: cIdx === 0 ? 'Paste YouTube video link here (e.g. https://www.youtube.com/watch?v=...)' : 'Leave blank to use the same YouTube link above, or paste another link',
        value: row.url,
        oninput: (e: Event) => {
          row.url = (e.target as HTMLInputElement).value.trim();
          const btn = clipCard.querySelector('[data-yt-picker-btn]') as HTMLButtonElement | null;
          if (btn) btn.disabled = !parseLink(effectiveClipUrl(item.clips, cIdx));
          scheduleSave(false);
        },
        onchange: async (e: Event) => {
          row.url = (e.target as HTMLInputElement).value.trim();
          scheduleSave(false);
          const u = effectiveClipUrl(item.clips, cIdx);
          if (u && parseLink(u)?.kind === 'video') {
            void checkAlreadyPlayed(item);
            if (!ytMetaCache.has(u)) {
              try {
                const meta = await ctx.bridge.fetchYouTubeMeta(u);
                ytMetaCache.set(u, meta);
                if (/^(Audio|Video)\s+\d+$/i.test(item.title)) {
                  item.title = meta.title.slice(0, 64);
                }
                scheduleSave(true);
              } catch { /* ignore preview fail; user can still build */ }
            }
          }
        },
      });

      const modeSel = el('select', {
        class: 'select',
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
        oninput: (e: Event) => { row.startText = (e.target as HTMLInputElement).value; scheduleSave(false); },
      }) as HTMLInputElement;
      const endIn = el('input', {
        class: 'input', style: 'width:110px', placeholder: '2:45', value: row.endText,
        oninput: (e: Event) => { row.endText = (e.target as HTMLInputElement).value; scheduleSave(false); },
      }) as HTMLInputElement;
      const rangeRow = el('div', { class: 'row', style: row.mode === 'range' ? '' : 'display:none' },
        el('label', { class: 'row' }, 'Start:', startIn),
        el('label', { class: 'row' }, 'End:', endIn),
      );
      const fromStartRow = el('label', { class: 'row', style: row.mode === 'from-start' ? '' : 'display:none' },
        'Seconds:',
        el('input', {
          class: 'input', type: 'number', min: 1, max: 7200, style: 'width:110px', value: row.firstSeconds,
          oninput: (e: Event) => { row.firstSeconds = Math.max(1, Number((e.target as HTMLInputElement).value) || 60); scheduleSave(false); },
        }),
      );

      const syncRangeInputs = () => {
        modeSel.value = row.mode;
        rangeRow.style.display = row.mode === 'range' ? '' : 'none';
        fromStartRow.style.display = row.mode === 'from-start' ? '' : 'none';
        startIn.value = row.startText || '';
        endIn.value = row.endText || '';
      };

      clipCard.append(
        el('div', { class: 'row-between' },
          el('strong', null, item.clips.length > 1 ? `YouTube Clip ${cIdx + 1}` : 'YouTube Link & Section'),
          item.clips.length > 1 && el('button', {
            type: 'button',
            class: 'btn sm danger',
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
        el('div', { class: 'row' }, urlIn),
        el('div', { class: 'row' }, modeSel, fromStartRow, rangeRow),
        renderYtTimePicker(item, cIdx, effUrl, syncRangeInputs),
      );
      box.append(clipCard);
    });

    const isBusy = busyItemId === item.id;
    box.append(
      el('div', { class: 'row' },
        el('button', {
          type: 'button', class: 'btn sm', onclick: () => {
            item.clips.push(makeClipRow(`${item.id}_c${item.clips.length + 1}`, { url: '' }));
            scheduleSave(true);
          },
        }, '+ Add Another Clip to Join Together'),
        el('button', {
          type: 'button',
          class: 'btn ok',
          disabled: isBusy,
          onclick: () => void buildYouTubePanel(item),
        }, isBusy ? 'Downloading & Building…' : (item.kind === 'mp4' ? 'Download & Build Video' : 'Download & Build Audio')),
      ),
    );

    if (ytLoginNeededItems.has(item.id)) {
      const browserName = ctx.bridge.platform === 'windows' ? 'Microsoft Edge' : 'Google Chrome';
      const browserVal = ctx.bridge.platform === 'windows' ? 'edge' : 'chrome';
      box.append(
        el('div', { class: 'whisper-banner row-between' },
          el('span', null, `YouTube asked to confirm sign-in for this video. Turn on ${browserName} login and retry?`),
          el('button', {
            type: 'button',
            class: 'btn sm primary',
            onclick: async () => {
              ctx.settings = await ctx.bridge.saveSettings({ ytCookiesBrowser: browserVal });
              ytLoginNeededItems.delete(item.id);
              await buildYouTubePanel(item);
            },
          }, `Use my ${browserName} Login & Retry`),
        ),
      );
    }

    return box;
  }

  // ---- Render Individual Self-Contained Panel Card ----
  function renderPanelCard(item: ProgramItem, idx: number): HTMLElement {
    const plan = serialPlan.get(item.id);
    const isNonFile = item.kind === 'slide' || item.kind === 'stop';
    const fileLabel = plan
      ? plan.fileName
      : item.kind === 'stop'
        ? 'Concert Auto-Pause Marker (No File Created)'
        : 'Intermission / Live Talk Slide';
    const serialBadge = plan ? plan.serialLabel : (item.kind === 'stop' ? 'PAUSE' : 'SLIDE');
    const badgeClass = `rail-num ${item.kind === 'stop' ? 'stop' : item.kind === 'slide' ? 'slide' : ''}`;
    const built = loaded!.built[item.id];
    const expanded = ctx.activeItemId === item.id;

    // Collapsed view: crisp single row showing exact NN_filename + status + Move Up/Down + Open!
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
            built
              ? el('span', { class: 'badge ok' }, 'Ready ✓')
              : item.kind === 'stop'
                ? el('span', { class: 'badge ok' }, 'Auto-Pause Ready ✓')
                : item.kind === 'slide'
                  ? el('span', { class: 'badge ok' }, 'Slide Ready')
                  : el('span', { class: 'badge warn' }, 'Needs Build'),
            el('button', { type: 'button', class: 'btn sm', disabled: idx === 0, onclick: () => void moveItem(idx, -1) }, '↑ Up'),
            el('button', { type: 'button', class: 'btn sm', disabled: idx === project.items.length - 1, onclick: () => void moveItem(idx, 1) }, '↓ Down'),
            el('button', { type: 'button', class: 'btn sm primary', onclick: () => { ctx.activeItemId = item.id; ctx.render(); } }, 'Edit Segment'),
          ),
        ),
      );
    }

    // Expanded Self-Contained Panel Editor
    const card = el('article', { class: 'card panel-card active', 'data-panel-id': item.id });

    // Prominent Top Header: LIVE SERIAL FILENAME (`01_intro.mp3`, `07_Pause_5s.mp3`, etc.) or `PAUSE` marker!
    const headerSub = item.kind === 'stop'
      ? 'Automatically pauses Concert & Rehearsal Mode here until someone presses Spacebar or Continue. Creates no MP3 file and is omitted when copying files to USB or a folder.'
      : item.kind === 'slide'
        ? 'Displays cleanly during Concert Mode (never breaks 01_/02_ numbering)'
        : 'Serial prefix updates automatically whenever you reorder or insert segments';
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
          built
            ? el('span', { class: 'badge ok' }, `Ready ✓${built.durationSec ? ` · ${fmtMinSec(built.durationSec)}` : ''}`)
            : item.kind === 'stop'
              ? el('span', { class: 'badge ok' }, 'Auto-Pause Ready ✓')
              : (!isNonFile && el('span', { class: 'badge warn' }, 'Needs Build')),
          el('button', { type: 'button', class: 'btn sm', disabled: idx === 0, onclick: () => void moveItem(idx, -1) }, '↑ Move Up'),
          el('button', { type: 'button', class: 'btn sm', disabled: idx === project.items.length - 1, onclick: () => void moveItem(idx, 1) }, '↓ Move Down'),
          el('button', { type: 'button', class: 'btn sm danger', onclick: () => void removeItemById(item.id) }, 'Remove'),
        ),
      ),
    );

    const body = el('div', { class: 'panel-body' });

    // Title (the name after the underscore!) & Optional Composer/Artist or Screen Message
    const titleInput = el('input', {
      class: 'input',
      style: 'flex:2;min-width:220px;font-weight:700',
      placeholder: item.kind === 'stop'
        ? 'Pause label (e.g. Pause & Introduce Chopin, Q&A Break, Tea Break)'
        : 'Name after the number (e.g. Intro, Moonlight Sonata, Blank 5s)',
      value: item.title,
      oninput: (e: Event) => {
        item.title = (e.target as HTMLInputElement).value;
        // Live update the header filename immediately!
        const livePlan = computeContiguousSerialPlan(project.items, true).get(item.id);
        const fnEl = card.querySelector(`[data-panel-filename="${item.id}"]`);
        if (fnEl && livePlan) fnEl.textContent = livePlan.fileName;
        scheduleSave(false);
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
          value: isNonFile ? (item.slideSubtitle || '') : (item.artist || ''),
          oninput: (e: Event) => {
            const val = (e.target as HTMLInputElement).value;
            if (isNonFile) item.slideSubtitle = val; else item.artist = val;
            scheduleSave(false);
          },
        })
      : null;

    body.append(el('div', { class: 'row' }, el('strong', null, item.kind === 'stop' ? 'Label:' : 'Name:'), titleInput, artistInput));

    // "Already Played Before?" whisper badge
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
            onclick: async () => {
              item.pauseSeconds = sec;
              if (/^(Pause|Blank)/i.test(item.title)) item.title = `Pause ${sec}s`;
              busyItemId = item.id;
              ctx.activeItemProgressId = item.id;
              ctx.render();
              try {
                ctx.loaded = await ctx.bridge.buildSilenceItem(dir, project, item.id, sec);
                ctx.toast(`Updated quiet pause to ${sec} seconds`, 'ok');
              } catch (e: any) { ctx.toast(e?.message || 'Could not create pause.', 'err'); }
              finally { busyItemId = null; ctx.activeItemProgressId = null; ctx.render(); }
            },
          }, `${sec} seconds`),
        ),
        el('label', { class: 'row' },
          'Custom:',
          el('input', {
            class: 'input', type: 'number', min: 1, max: 600, style: 'width:92px', value: item.pauseSeconds,
            onchange: async (e: Event) => {
              const sec = Math.max(1, Math.min(600, Number((e.target as HTMLInputElement).value) || 5));
              item.pauseSeconds = sec;
              if (/^(Pause|Blank)/i.test(item.title)) item.title = `Pause ${sec}s`;
              ctx.loaded = await ctx.bridge.buildSilenceItem(dir, project, item.id, sec);
              ctx.toast(`Updated quiet pause to ${sec} seconds`, 'ok');
              ctx.render();
            },
          }),
          'sec',
        ),
      );
      body.append(presetRow);
    } else if (item.kind === 'mp3') {
      // Audio Source Tabs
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
            onclick: () => {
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
        const voiceSel = el('select', {
          class: 'select',
          style: 'flex:1;min-width:260px',
          onchange: (e: Event) => { item.voiceId = (e.target as HTMLSelectElement).value; scheduleSave(true); },
        },
          ...voiceOptions.map((v) =>
            el('option', { value: v.id, selected: item.voiceId === v.id }, v.label),
          ),
        );
        const curV = desktopVoiceById(item.voiceId);
        const warmthSel = curV?.blend
          ? el('select', {
              class: 'select',
              onchange: (e: Event) => { item.accentWarmth = Number((e.target as HTMLSelectElement).value); scheduleSave(false); },
            },
              ...DESKTOP_ACCENT_WARMTHS.map(([val, lbl]) =>
                el('option', { value: val, selected: Math.abs((item.accentWarmth ?? 0.16) - Number(val)) < 0.03 }, `Accent: ${lbl}`),
              ),
            )
          : null;

        const speedSel = el('select', {
          class: 'select',
          onchange: (e: Event) => { item.speed = Number((e.target as HTMLSelectElement).value); scheduleSave(false); },
        },
          ...([0.85, 0.92, 0.96, 1.0, 1.08, 1.15] as const).map((sp) =>
            el('option', { value: String(sp), selected: Math.abs((item.speed || 0.96) - sp) < 0.02 }, `Pace: ${sp === 0.96 ? 'Calm Concert (0.96×)' : `${sp}×`}`),
          ),
        );

        body.append(
          el('div', { class: 'row' },
            voiceSel,
            warmthSel,
            speedSel,
            el('button', { type: 'button', class: 'btn sm', disabled: busyItemId === item.id, onclick: () => void synthesizeSpoken(item, true) }, '▶ Test Voice'),
            el('button', { type: 'button', class: 'btn sm', onclick: () => ctx.openVoiceManagerModal() }, 'Get More Voices…'),
          ),
        );

        // Rich Text Announcement Editor + Inline Speech Pauses
        const rte = el('div', {
          class: 'rte-area',
          contenteditable: 'true',
          html: item.ttsHtml || '',
          oninput: () => {
            item.ttsHtml = rte.innerHTML;
            const n = richHtmlToNarration(item.ttsHtml);
            paceInfo.textContent = `Estimated speech time: ~${fmtMinSec(estimateNarrationSeconds(n, item.speed))} (${countNarrationWords(n)} words)`;
            scheduleSave(false);
          },
        });
        const execRte = (c: string) => { rte.focus(); document.execCommand(c); item.ttsHtml = rte.innerHTML; scheduleSave(false); };
        const insertPause = (sec: number) => {
          rte.focus();
          document.execCommand('insertHTML', false, makePauseChipHtml(sec));
          item.ttsHtml = rte.innerHTML;
          scheduleSave(false);
        };
        const nar0 = richHtmlToNarration(item.ttsHtml);
        const paceInfo = el('span', { class: 'muted' }, `Estimated speech time: ~${fmtMinSec(estimateNarrationSeconds(nar0, item.speed))} (${countNarrationWords(nar0)} words)`);

        const rteBar = el('div', { class: 'rte-bar' },
          el('button', { type: 'button', class: 'btn sm', onclick: () => execRte('bold') }, el('strong', null, 'B')),
          el('button', { type: 'button', class: 'btn sm', onclick: () => execRte('italic') }, el('em', null, 'I')),
          el('span', { class: 'muted', style: 'margin-left:6px' }, 'Add breath pause:'),
          ...([0.5, 1, 2, 3] as const).map((s) => el('button', { type: 'button', class: 'btn sm', onclick: () => insertPause(s) }, `+ ${s}s`)),
        );
        body.append(el('div', null, rteBar, rte));
        body.append(
          el('div', { class: 'row-between' },
            paceInfo,
            el('button', {
              type: 'button',
              class: 'btn ok',
              disabled: busyItemId === item.id,
              onclick: () => void synthesizeSpoken(item, false),
            }, busyItemId === item.id ? 'Creating Spoken Audio…' : 'Create Spoken Announcement'),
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

            // Live mic volume meter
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
            'Speak naturally into your computer’s microphone. You can Pause anytime to turn a page, Listen Back before saving, and we automatically remove room hum & balance the concert volume!',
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
                disabled: busyItemId === item.id,
                onclick: () => void startMicRecording(),
              }, '● Start Recording'),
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
                onclick: () => {
                  if (recRecorder && recRecorder.state !== 'inactive') recRecorder.stop();
                },
              }, '■ Stop & Review'),
              el('button', {
                type: 'button',
                class: 'btn sm danger',
                onclick: () => { resetVoiceRecorder(null); ctx.render(); },
              }, 'Cancel'),
            ),
          );
        } else if (st === 'recorded' && recBlob && recPreviewUrl) {
          recBox.append(
            el('strong', null, `Preview Your Recording (${fmtSecClock(recElapsedSec)}):`),
            el('audio', { src: recPreviewUrl, controls: true, style: 'width:100%;max-width:520px' }),
            el('div', { class: 'row' },
              el('button', {
                type: 'button',
                class: 'btn ok',
                disabled: busyItemId === item.id,
                onclick: async () => {
                  if (!recBlob) return;
                  busyItemId = item.id;
                  ctx.activeItemProgressId = item.id;
                  ctx.render();
                  try {
                    const bytes = new Uint8Array(await recBlob.arrayBuffer());
                    ctx.loaded = await ctx.bridge.saveRecordedVoiceForItem(dir, project, item.id, bytes, recMimeExt);
                    resetVoiceRecorder(null);
                    ctx.toast(`Saved polished voice recording for "${item.title}"!`, 'ok');
                  } catch (err: any) {
                    ctx.toast(err?.message || 'Could not save voice recording.', 'err');
                  } finally {
                    busyItemId = null;
                    ctx.activeItemProgressId = null;
                    ctx.render();
                  }
                },
              }, busyItemId === item.id ? 'Polishing & Saving…' : '✓ Save Recording as Segment'),
              el('button', {
                type: 'button',
                class: 'btn',
                disabled: busyItemId === item.id,
                onclick: () => void startMicRecording(),
              }, '↺ Record Again'),
              el('button', {
                type: 'button',
                class: 'btn sm danger',
                disabled: busyItemId === item.id,
                onclick: () => { resetVoiceRecorder(null); ctx.render(); },
              }, 'Discard'),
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
              onclick: async () => {
                busyItemId = item.id;
                ctx.activeItemProgressId = item.id;
                ctx.render();
                try {
                  const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, 'mp3');
                  if (res) {
                    ctx.loaded = res.state;
                    ctx.toast(`Loaded "${res.copiedFile}" into this program!`, 'ok');
                  }
                } catch (e: any) {
                  ctx.toast(e?.message || 'Could not load audio file.', 'err');
                } finally {
                  busyItemId = null;
                  ctx.activeItemProgressId = null;
                  ctx.render();
                }
              },
            }, item.uploadedMediaFile ? 'Choose Different Audio File…' : 'Choose Audio File (.mp3 / .wav)…'),
            item.uploadedMediaFile && el('span', { class: 'badge ok' }, `Saved in folder: ${item.uploadedMediaFile}`),
          ),
        );
      }
    } else if (item.kind === 'mp4') {
      const srcTabs = el('div', { class: 'row' },
        ...([
          ['youtube', 'Video from YouTube'],
          ['upload', 'Ready-Made Video File'],
        ] as const).map(([src, lbl]) =>
          el('button', {
            type: 'button',
            class: `btn sm ${item.mp4Source === src ? 'primary' : ''}`,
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
              onclick: async () => {
                busyItemId = item.id;
                ctx.activeItemProgressId = item.id;
                ctx.render();
                try {
                  const res = await ctx.bridge.importUploadedMediaForItem(dir, item.id, 'mp4');
                  if (res) {
                    ctx.loaded = res.state;
                    ctx.toast(`Loaded "${res.copiedFile}" into this program!`, 'ok');
                  }
                } catch (e: any) {
                  ctx.toast(e?.message || 'Could not load video file.', 'err');
                } finally {
                  busyItemId = null;
                  ctx.activeItemProgressId = null;
                  ctx.render();
                }
              },
            }, item.uploadedMediaFile ? 'Choose Different Video File…' : 'Choose Video File (.mp4)…'),
            item.uploadedMediaFile && el('span', { class: 'badge ok' }, `Saved in folder: ${item.uploadedMediaFile}`),
          ),
        );
      }
    }

    // ---- Inline Live Progress Bar Right Inside This Panel Whenever Busy! ----
    if (busyItemId === item.id || (ctx.activeItemProgressId === item.id && ctx.activeJob && !ctx.activeJob.done)) {
      body.append(
        renderInlineProgress(
          ctx.activeJob || { jobId: 'working', kind: 'ffmpeg', title: `Working on "${item.title}"…`, detail: 'Please wait…', pct: -1 },
          () => ctx.cancelActiveJob(),
        ),
      );
    }

    // ---- Built Preview Player + Visual "Listen & Mark Start / End / Talk Pause" ----
    if (built && item.kind !== 'slide' && item.kind !== 'stop') {
      const mediaUrl = ctx.bridge.getProjectMediaUrl(dir, built.diskFile);
      const isVidFile = /\.mp4$/i.test(built.diskFile);
      const player = el(isVidFile ? 'video' : 'audio', {
        src: mediaUrl,
        controls: true,
        style: isVidFile ? 'width:100%;max-width:560px;max-height:315px;border-radius:10px;background:#000' : 'width:100%;max-width:560px',
      }) as HTMLMediaElement;

      const previewBox = el('div', { class: 'card col', style: 'padding:12px 14px;background:var(--surface-2)' },
        el('div', { class: 'row-between' },
          el('strong', null, `Ready File Preview: ${built.diskFile}`),
          el('span', { class: 'muted' }, `${fmtMinSec(built.durationSec)} · ${(built.sizeBytes / 1048576).toFixed(1)} MB`),
        ),
        player,
      );

      if (!simple && item.kind !== 'pause') {
        previewBox.append(
          el('div', { class: 'row' },
            el('button', {
              type: 'button', class: 'btn sm', onclick: () => {
                const live = getLiveItem(item.id) || item;
                const list = (live.talkMarkers ||= []);
                list.push({ id: `tm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`, timeSec: Math.round(player.currentTime || 0), note: 'Pause & explain to audience' });
                const updatedInPlace = refreshTalkMarkersInDom(live.id, true);
                ctx.toast(`Marked Talk Pause at ${fmtSecClock(player.currentTime || 0)}`, 'ok');
                if (!updatedInPlace) ctx.render();
                void flushSaveNow();
              },
            }, '+ Mark Talk Pause Here'),
            item.kind === 'mp4' && item.mp4Source === 'upload' && el('button', {
              type: 'button', class: 'btn sm', onclick: () => {
                item.videoPolish.trimStartSec = Math.round(player.currentTime || 0);
                item.videoPolishEnabled = true;
                ctx.toast(`Marked Trim Start at ${fmtSecClock(item.videoPolish.trimStartSec)}`, 'ok');
                scheduleSave(true);
              },
            }, 'Mark Trim Start Here'),
            item.kind === 'mp4' && item.mp4Source === 'upload' && el('button', {
              type: 'button', class: 'btn sm', onclick: () => {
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

    // ---- Optional Sections ----
    if (item.kind === 'mp3' || item.kind === 'mp4') {
      // 0. Printed Program Booklet Note for This Segment (Optional — ALWAYS visible in Simple View & All Features, 100% separate from On-Screen TV/Projector Display Cards!)
      const toSegNoteDisplay = (rawHtml: string): string =>
        (rawHtml || '').replace(
          /src=["']notes-img:\/\/([^"']+)["']/gi,
          (_m, f) => `src="${ctx.bridge.getProjectMediaUrl(dir, `_program_data/notes_images/${decodeURIComponent(f)}`)}" data-notes-img="${f}"`,
        );
      const fromSegNoteDisplay = (domHtml: string): string => {
        const tmp = document.createElement('div');
        tmp.innerHTML = domHtml;
        tmp.querySelectorAll('img[data-notes-img]').forEach((img) => {
          const f = img.getAttribute('data-notes-img') || '';
          img.setAttribute('src', `notes-img://${f}`);
          img.removeAttribute('data-notes-img');
        });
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
        el('summary', null,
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
        scheduleSave(false);
      };
      segEditor.addEventListener('input', persistSegNote);
      const segCmd = (c: string, val?: string) => {
        segEditor.focus();
        document.execCommand(c, false, val);
        persistSegNote();
      };
      const segBar = el('div', { class: 'rte-bar' },
        el('button', { type: 'button', class: 'btn sm', onclick: () => segCmd('bold') }, el('strong', null, 'B')),
        el('button', { type: 'button', class: 'btn sm', onclick: () => segCmd('italic') }, el('em', null, 'I')),
        el('button', { type: 'button', class: 'btn sm', onclick: () => segCmd('underline') }, el('u', null, 'U')),
        el('button', { type: 'button', class: 'btn sm', onclick: () => segCmd('formatBlock', 'h3') }, 'Subheading'),
        el('button', { type: 'button', class: 'btn sm', onclick: () => segCmd('formatBlock', 'p') }, 'Normal'),
        el('button', { type: 'button', class: 'btn sm', onclick: () => segCmd('insertUnorderedList') }, '• List'),
        el('button', { type: 'button', class: 'btn sm', onclick: () => segCmd('formatBlock', 'blockquote') }, '“ Quote'),
        el('button', {
          type: 'button', class: 'btn sm', onclick: async () => {
            const picked = await ctx.bridge.pickAndStoreImage(dir, 'notes_images');
            if (!picked) return;
            segCmd('insertHTML', `<figure><img src="${picked.url}" data-notes-img="${encodeURIComponent(picked.relFile)}" alt="" /><figcaption>Photo caption</figcaption></figure><p></p>`);
            ctx.toast('Inserted photo into this segment’s printed booklet note!', 'ok');
          },
        }, '+ Insert Photo…'),
        el('button', {
          type: 'button', class: 'btn sm primary', onclick: () => {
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
          type: 'button', class: 'btn sm danger', onclick: () => {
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
        body.append(renderDisplayCardsSection(ctx, item, serialBadge, hasBaseMedia, (rr) => scheduleSave(rr)));
      }

      // 2. Private Speaking Notes & Mid-Track Pause Markers
      const markers = (item.talkMarkers ||= []);
      if (!simple || Boolean(item.speakingNotes?.trim()) || markers.length > 0) {
        const notesDet = el('details', {
          class: 'collapsible',
          'data-details-key': `${item.id}:notes`,
          open: Boolean(item.speakingNotes?.trim()) || markers.length > 0,
        },
          el('summary', null,
            el('span', { 'data-notes-summary-title': item.id }, `Optional: My Private Speaking Notes & Pause Markers${markers.length ? ` (${markers.length} marker${markers.length === 1 ? '' : 's'})` : ''}`),
            el('span', { class: 'muted' }, 'Printed only on your Presenter Cue Sheet'),
          ),
        );
        const markersListEl = el('div', { class: 'col', style: 'gap:8px', 'data-talk-markers-list': item.id }, ...buildTalkMarkerRows(item.id));
        const nBody = el('div', { class: 'collapsible-body' },
          el('textarea', {
            class: 'textarea',
            placeholder: 'Private notes just for you (appears on your 16pt Presenter Cue Sheet, Rehearsal Mode, and Phone Remote—never printed on the audience handout).',
            value: item.speakingNotes || '',
            oninput: (e: Event) => {
              const live = getLiveItem(item.id) || item;
              live.speakingNotes = (e.target as HTMLTextAreaElement).value;
              scheduleSave(false);
            },
          }),
          el('div', { class: 'col', style: 'gap:8px' },
            el('strong', null, 'Mid-Track Auto-Pause / Talk Markers (Concert Mode gently pauses right on cue!):'),
            markersListEl,
            el('button', {
              type: 'button', class: 'btn sm', onclick: () => {
                const live = getLiveItem(item.id) || item;
                (live.talkMarkers ||= []).push({ id: `tm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`, timeSec: 60, note: '' });
                refreshTalkMarkersInDom(live.id, true);
                void flushSaveNow();
              },
            }, '+ Add Mid-Track Pause Marker'),
          ),
        );
        notesDet.append(nBody);
        body.append(notesDet);
      }

      // 3. Optional Sound / Video Polish & Transitions
      if (!simple) {
        const polDet = el('details', { class: 'collapsible', 'data-details-key': `${item.id}:polish` },
          el('summary', null, el('span', null, 'Optional: Sound / Video Polish & Transitions'), el('span', { class: 'muted' }, 'Volume, fades, picture quality')),
        );
        const pBody = el('div', { class: 'collapsible-body' });
        if (item.kind === 'mp3') {
          pBody.append(
            el('div', { class: 'row' },
              el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: item.audioPolish.evenVolume, onchange: (e: Event) => { item.audioPolish.evenVolume = (e.target as HTMLInputElement).checked; item.audioPolishEnabled = true; scheduleSave(false); } }), 'Even out volume'),
              el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: item.audioPolish.fadeInOut, onchange: (e: Event) => { item.audioPolish.fadeInOut = (e.target as HTMLInputElement).checked; item.audioPolishEnabled = true; scheduleSave(false); } }), 'Gentle fade in & out'),
              el('select', {
                class: 'select',
                onchange: (e: Event) => { item.audioPolish.soundPreset = (e.target as HTMLSelectElement).value as SoundPreset; item.audioPolishEnabled = true; scheduleSave(false); },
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
              el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: item.videoPolish.evenVolume, onchange: (e: Event) => { item.videoPolish.evenVolume = (e.target as HTMLInputElement).checked; item.videoPolishEnabled = true; scheduleSave(false); } }), 'Even out volume'),
              el('label', { class: 'row' }, el('input', { type: 'checkbox', checked: item.videoPolish.fadeInOut, onchange: (e: Event) => { item.videoPolish.fadeInOut = (e.target as HTMLInputElement).checked; item.videoPolishEnabled = true; scheduleSave(false); } }), 'Gentle fade in & out'),
              el('select', {
                class: 'select',
                onchange: (e: Event) => { item.videoPolish.resolution = (e.target as HTMLSelectElement).value as VideoResolution; item.videoPolishEnabled = true; scheduleSave(false); },
              },
                el('option', { value: '720', selected: item.videoPolish.resolution === '720' }, 'Picture: Clear HD (720p)'),
                el('option', { value: '1080', selected: item.videoPolish.resolution === '1080' }, 'Picture: Full HD (1080p)'),
                el('option', { value: 'keep', selected: item.videoPolish.resolution === 'keep' }, 'Picture: Keep Original'),
              ),
              el('select', {
                class: 'select',
                onchange: (e: Event) => { item.videoPolish.transition = (e.target as HTMLSelectElement).value as VideoTransition; item.videoPolishEnabled = true; scheduleSave(false); },
              },
                el('option', { value: 'crossfade', selected: item.videoPolish.transition === 'crossfade' }, 'Clip join: Smooth blend'),
                el('option', { value: 'fadeblack', selected: item.videoPolish.transition === 'fadeblack' }, 'Clip join: Fade through black'),
                el('option', { value: 'cut', selected: item.videoPolish.transition === 'cut' }, 'Clip join: Clean cut'),
              ),
              el('select', {
                class: 'select',
                onchange: (e: Event) => { item.videoPolish.look = (e.target as HTMLSelectElement).value as VideoLook; item.videoPolishEnabled = true; scheduleSave(false); },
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
            onclick: async () => {
              ctx.settings = await ctx.bridge.saveSettings({ simpleMode: false });
              ctx.render();
            },
          }, 'More options (Display Cards, Pause Markers, Polish) ▸'),
        );
      }
    } else if (item.kind === 'stop') {
      body.append(
        el('div', { class: 'card col', style: 'background:var(--warn-bg);border-color:var(--warn);padding:12px 14px;gap:6px' },
          el('strong', { style: 'color:var(--warn)' }, '⏸ Concert Auto-Pause Marker (Manual Continue — Zero MP3 File)'),
          el('span', { class: 'muted' },
            'When the previous piece finishes in Concert Mode or Rehearsal Mode, the show automatically stops and waits here until someone presses Spacebar, clicks Continue, or taps Play on the Phone Remote. No MP3 file is created, so copying ready files to a USB stick or folder leaves only your real numbered 01_, 02_, 03_ tracks.',
          ),
        ),
        el('textarea', {
          class: 'textarea',
          placeholder: 'Optional private speaking note for yourself during this pause (appears on your operator screen, Phone Remote & 16pt Presenter Cue Sheet — never on the audience handout)…',
          value: item.speakingNotes || '',
          oninput: (e: Event) => {
            const live = getLiveItem(item.id) || item;
            live.speakingNotes = (e.target as HTMLTextAreaElement).value;
            scheduleSave(false);
          },
        }),
      );
    } else if (item.kind === 'slide') {
      body.append(
        el('textarea', {
          class: 'textarea',
          placeholder: 'Optional speaking note for yourself during this live talk or tea intermission…',
          value: item.speakingNotes || '',
          oninput: (e: Event) => { item.speakingNotes = (e.target as HTMLTextAreaElement).value; scheduleSave(false); },
        }),
      );
    }

    card.append(body);
    return card;
  }

  // ---- Insert-Between Helper Bar ----
  function renderInsertBar(atIdx: number): HTMLElement {
    const isOpen = insertSlotOpen === atIdx;
    const wrap = el('div', { class: 'insert-slot' });
    if (!isOpen) {
      wrap.append(
        el('button', {
          type: 'button',
          class: 'insert-btn',
          onclick: () => { insertSlotOpen = atIdx; ctx.render(); },
        }, '+ Insert Segment Here'),
      );
      return wrap;
    }
    wrap.append(
      el('div', { class: 'row card', style: 'padding:8px 12px' },
        el('span', { class: 'muted' }, 'Insert here:'),
        el('button', { type: 'button', class: 'btn sm primary', onclick: () => void addItem('mp3', atIdx) }, '+ Audio (MP3)'),
        el('button', { type: 'button', class: 'btn sm primary', onclick: () => void addItem('mp4', atIdx) }, '+ Video (MP4)'),
        el('button', { type: 'button', class: 'btn sm', onclick: () => void addItem('pause', atIdx) }, '+ Quiet Pause (MP3)'),
        el('button', { type: 'button', class: 'btn sm', onclick: () => void addItem('stop', atIdx) }, '+ Concert Auto-Pause'),
        el('button', { type: 'button', class: 'btn sm', onclick: () => { insertSlotOpen = null; ctx.render(); } }, 'Cancel'),
      ),
    );
    return wrap;
  }

  // ---- Main Tab Layout ----
  const root = el('div', { class: 'col' });

  // Top Action Toolbar
  const pendingCount = project.items.filter((it) => isPlayableKind(it.kind) && !isItemReady(it)).length;
  const checkMenuWrap = el('div', { class: 'menu-wrap' },
    el('button', {
      type: 'button',
      class: 'btn',
      onclick: () => { showCheckMenuOpen = !showCheckMenuOpen; ctx.render(); },
    }, 'Check & Balance Show ▾'),
    showCheckMenuOpen && el('div', { class: 'menu-pop' },
      el('button', {
        type: 'button', class: 'menu-item', onclick: async () => {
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
        type: 'button', class: 'menu-item', onclick: async () => {
          showCheckMenuOpen = false;
          try {
            ctx.loaded = await ctx.bridge.balanceVolumeWholeShow(dir, project);
            ctx.toast('Volume balanced evenly across the entire show!', 'ok');
            ctx.render();
          } catch (e: any) { ctx.toast(e?.message || 'Volume balance failed.', 'err'); }
        },
      }, el('strong', null, 'Balance Volume Across Whole Show'), el('span', null, 'Make spoken intros, YouTube songs & uploads match hall loudness')),
    ),
  );

  root.append(
    el('div', { class: 'av-toolbar' },
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'btn primary', onclick: () => void addItem('mp3') }, '+ Add Audio (MP3)'),
        el('button', { type: 'button', class: 'btn primary', onclick: () => void addItem('mp4') }, '+ Add Video (MP4)'),
        el('button', { type: 'button', class: 'btn', onclick: () => void addItem('pause') }, '+ Add Quiet Pause (MP3)'),
        el('button', { type: 'button', class: 'btn', onclick: () => void addItem('stop') }, '+ Add Concert Auto-Pause'),
        el('button', { type: 'button', class: 'btn', onclick: () => ctx.openReuseModal() }, 'Reuse from Past Show…'),
      ),
      el('div', { class: 'row' },
        pendingCount > 0 && el('button', { type: 'button', class: 'btn ok', onclick: () => void buildAllPending() }, `Build All Pending (${pendingCount})`),
        checkMenuWrap,
      ),
    ),
  );

  if (undoDeleted) {
    root.append(
      el('div', { class: 'whisper-banner row-between' },
        el('span', null, `Removed "${undoDeleted.item.title}" and updated all file numbers cleanly.`),
        el('div', { class: 'row' },
          el('button', { type: 'button', class: 'btn sm primary', onclick: () => void restoreUndo() }, 'Undo Remove'),
          el('button', { type: 'button', class: 'btn sm', onclick: () => { undoDeleted = null; ctx.render(); } }, 'Dismiss'),
        ),
      ),
    );
  }

  if (!project.items.length) {
    root.append(
      el('div', { class: 'card col', style: 'align-items:center;text-align:center;padding:42px 24px' },
        el('h2', { style: 'font-family:var(--font-serif);margin:0' }, 'Your Concert Program Starts Here'),
        el('p', { class: 'muted', style: 'max-width:560px;margin:0' },
          'Add your spoken announcements, YouTube videos or songs, ready-made MP3/MP4 files, and quiet pauses in the order you want them played. Every file is numbered automatically (01_, 02_, 03_…).',
        ),
        el('div', { class: 'row', style: 'margin-top:8px' },
          el('button', { type: 'button', class: 'btn primary', onclick: () => void addItem('mp3') }, '+ Add First Audio / Announcement'),
          el('button', { type: 'button', class: 'btn primary', onclick: () => void addItem('mp4') }, '+ Add First Video'),
          el('button', { type: 'button', class: 'btn', onclick: () => ctx.openReuseModal() }, 'Reuse from a Past Program'),
        ),
      ),
    );
    return root;
  }

  // Two-column layout: Sticky Left Program Order Rail + Right Panel Cards
  const totalPlayable = project.items.filter((it) => isPlayableKind(it.kind)).length;
  const readyPlayable = project.items.filter((it) => isPlayableKind(it.kind) && isItemReady(it)).length;
  const todoPlayable = totalPlayable - readyPlayable;

  const rail = el('aside', { class: 'card rail', 'aria-label': 'Program order list' },
    el('div', { class: 'row-between' },
      el('strong', { style: 'font-family:var(--font-serif);font-size:1.08em' }, 'Program Order'),
      el('span', { class: 'muted' }, `${readyPlayable}/${totalPlayable} ready`),
    ),
    el('div', { class: 'rail-filters' },
      ...([
        ['all', `All (${project.items.length})`],
        ['todo', `Needs Build (${todoPlayable})`],
        ['ready', `Ready (${readyPlayable})`],
      ] as Array<[FilterMode, string]>).map(([m, lbl]) =>
        el('button', {
          type: 'button',
          class: `rail-pill ${filterMode === m ? 'on' : ''}`,
          onclick: () => { filterMode = m; ctx.render(); },
        }, lbl),
      ),
    ),
  );

  project.items.forEach((it) => {
    const ready = isItemReady(it);
    if (filterMode === 'todo' && ready) return;
    if (filterMode === 'ready' && !ready) return;
    const spec = serialPlan.get(it.id);
    const built = loaded.built[it.id];
    rail.append(
      el('button', {
        type: 'button',
        class: `rail-item ${ctx.activeItemId === it.id ? 'active' : ''}`,
        onclick: () => {
          ctx.activeItemId = it.id;
          ctx.render();
          document.querySelector(`[data-panel-id="${it.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        },
      },
        el('span', { class: `rail-num ${it.kind === 'stop' ? 'stop' : it.kind === 'slide' ? 'slide' : ''}` }, spec ? spec.serialLabel : (it.kind === 'stop' ? 'PAUSE' : 'SLIDE')),
        el('div', { class: 'rail-text' },
          el('div', { class: 'rail-name' }, spec ? spec.fileName : it.title),
          el('div', { class: 'rail-sub' }, built?.durationSec ? fmtMinSec(built.durationSec) : (it.kind === 'stop' ? 'Concert Auto-Pause (No File)' : it.kind === 'slide' ? 'Intermission Slide' : 'Needs Build')),
        ),
        el('span', { class: `badge ${ready ? 'ok' : 'warn'}` }, ready ? '✓' : '…'),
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
  return root;
}

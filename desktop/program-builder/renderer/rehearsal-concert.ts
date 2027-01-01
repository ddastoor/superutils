// Dedicated Rehearsal Mode (home practice with exact 16:9 audience preview, private speaking notes,
// live elapsed/total clock, quick-jump bar, and 1-click "Edit This Segment" -> "Resume Rehearsal Here")
// AND Full-Screen Concert Mode (automatic Dual-Screen Projector + Single-Screen fallback, Lobby Welcome
// Screen, Thank You Closing Curtain Slide, raised tactile console buttons mounted persistently for zero
// tooltip flashing and 100% reliable clicks, race-free Big PLAY & Big PAUSE with smooth audio fades,
// 100% user-controlled seamless Full Screen toggle, pure pitch-black visual Black Screen curtain that
// NEVER pauses audio/video, Quiet Pause previous-screen hold, independent Concert Auto-Pause segments,
// 1-tap Rewind 5s & Resume, Wait-for-Spacebar toggle, live Video Side-Card & Title Bar toggles,
// USB slide clicker keys, prevent-display-sleep, and Internet Cloud Concert Relay (Dad's Operator Remote + Audience Live Cards)!
import { getBuildingBlockSourceIds, supportsOnScreenDisplayCards, type ProgramItem } from '../../../src/lib/program';
import { formatFriendlyDate, type RelayLiveStatus, type RelayRoomPrepared } from '../../../src/lib/program-desktop';
import {
  computeCardSlideSchedule,
  computeContiguousSerialPlan,
  fitDisplayCardDocument,
  fmtMinSec,
  renderDisplayCardDocument,
} from '../../../src/lib/program-notes';
import { el, svgIcon, type AppCtx } from './app-ctx';
import { hasOpenModal } from './modals';
import { refreshTooltipForElement } from './tooltips';

export interface StageControllerOpts {
  mode: 'rehearsal' | 'concert';
  startIndex?: number;
  onClose(editItemId?: string): void;
}

export function mountStageOverlay(ctx: AppCtx, opts: StageControllerOpts): HTMLElement {
  const loaded = ctx.loaded!;
  const project = loaded.project;
  const dir = loaded.dir;
  const serialPlan = computeContiguousSerialPlan(project.items, true);
  const hiddenSources = getBuildingBlockSourceIds(project.items);
  const items = project.items.filter((it) => !hiddenSources.has(it.id));

  // Stage indices: -1 = Lobby Welcome Screen (Concert Mode), 0..items.length-1 = Program items, items.length = Thank You Curtain Slide
  let curIndex = opts.startIndex !== undefined ? opts.startIndex : (opts.mode === 'concert' ? -1 : 0);
  let playing = false;
  let blackout = false;
  let waitBetween = Boolean(ctx.settings.defaultConcertWaitBetween);
  let dualScreenActive = false;
  let cardIndex = 0;
  let showSideCardLive = true;
  let showVideoTitleBar = true;
  // 100% user-controlled unified Full Screen toggle (hides Operator Notes + enters OS Full Screen together; never auto-flips between segments)
  let fullScreenMode = false;
  let mediaEl: HTMLMediaElement | null = null;
  let activeCardIframe: HTMLIFrameElement | null = null;
  let hasHeldStageVisual = false; // tracks whether stageContentHost currently holds a valid segment visual (for Quiet Pause hold)

  // Live collapsible Right-Hand Video Side-Card Slideshow state (ZERO video reload or stutter when toggled!)
  let videoSplitEl: HTMLElement | null = null;
  let videoSidePaneEl: HTMLElement | null = null;
  let videoSideIframes: [HTMLIFrameElement, HTMLIFrameElement] | null = null;
  let videoSideFrontIdx: 0 | 1 = 0;
  let videoSideCardIdx = 0;
  let videoSideResizeObs: ResizeObserver | null = null;
  let activeVideoSideCards: NonNullable<ProgramItem['displayCards']> = [];

  // Monotonic generation counter to eliminate all async smoothPlay / smoothPause fade race conditions
  let playbackGen = 0;
  let fadingToPause = false;

  // Unified Master Volume (starts at 80%, 5% steps), Mute, Talk-Over Duck (20%), & Live Hall Notice
  let masterVolumePct = 80;
  let masterMuted = false;
  let talkDuckActive = false;
  let hallNoticeText = '';
  let stageToolsOpen = false;
  let volumeRampGen = 0;
  let soundCheckMasterGain: GainNode | null = null;

  const HALL_NOTICE_PRESETS: Array<{ label: string; text: string }> = [
    { label: '🔇 Silence Phones', text: '🔇 Please Silence Mobile Phones' },
    { label: '☕ Tea Break (10m)', text: '☕ Tea & Coffee Break — Resuming in 10 Minutes' },
    { label: '♪ Intermission', text: '♪ Brief Intermission — Please Return Soon' },
    { label: '★ Encore!', text: '★ Special Encore Coming Up!' },
  ];

  const effectiveMasterGain = (): number =>
    masterMuted ? 0 : Math.max(0, Math.min(1, (masterVolumePct / 100) * (talkDuckActive ? 0.2 : 1)));

  const applyLobbyVolume = (): void => {
    if (!lobbyAudioEl) return;
    lobbyAudioEl.volume = Math.max(0, Math.min(1, lobbyMusicVol * effectiveMasterGain()));
  };

  const applySoundCheckGain = (rampSec = 0.05): void => {
    if (!soundCheckCtx || !soundCheckMasterGain) return;
    try {
      const now = soundCheckCtx.currentTime;
      soundCheckMasterGain.gain.cancelScheduledValues(now);
      soundCheckMasterGain.gain.setTargetAtTime(effectiveMasterGain(), now, Math.max(0.012, rampSec / 3));
    } catch { /* ignore */ }
  };

  const applyMasterVolumeSmooth = (rampMs = 50): void => {
    applyLobbyVolume();
    applySoundCheckGain(rampMs / 1000);
    const m = mediaEl;
    if (!m || fadingToPause) return;
    const target = effectiveMasterGain();
    const myGen = ++volumeRampGen;
    if (rampMs <= 0 || m.paused) {
      m.volume = target;
      return;
    }
    const startVol = m.volume;
    if (Math.abs(startVol - target) < 0.002) {
      m.volume = target;
      return;
    }
    const steps = rampMs >= 200 ? 12 : 4;
    const stepMs = Math.max(12, Math.round(rampMs / steps));
    void (async () => {
      for (let i = 1; i <= steps; i++) {
        if (cleanedUp || myGen !== volumeRampGen || mediaEl !== m || fadingToPause) return;
        m.volume = Math.max(0, Math.min(1, startVol + ((target - startVol) * i) / steps));
        await new Promise((r) => setTimeout(r, stepMs));
      }
      if (!cleanedUp && myGen === volumeRampGen && mediaEl === m && !fadingToPause) {
        m.volume = target;
      }
    })();
  };

  let relayStatus: RelayLiveStatus = { state: 'disconnected', audienceCount: 0, maxAudience: project.relayRoom?.maxAudience || 50, operatorCount: 0 };
  let relayStateSeq = 0;
  let showLobbyAudienceQr = false;
  let lobbyPreparedQr: RelayRoomPrepared | null = null;
  let lastPublicRelayStage: {
    stageMode: 'waiting' | 'lobby' | 'card' | 'title' | 'slide' | 'curtain' | 'blackout';
    kicker: string;
    serialLabel: string;
    itemTitle: string;
    artist: string;
    slideSubtitle: string;
    coverAssetHash?: string;
    card: any;
  } | null = null;
  let pauseCueBanner = '';
  let offRelayStatus: (() => void) | null = null;
  let offRelayCmd: (() => void) | null = null;
  let offFullScreenChange: (() => void) | null = null;
  let tickTimer: number | null = null;
  let cleanedUp = false;

  // #1 Hall Sound & Screen Check state
  let soundCheckActive = false;
  let soundCheckTimer: number | null = null;
  let soundCheckCtx: AudioContext | null = null;

  // #2 Soft Lobby Music state (loops softly on Lobby screen, fades out over 2s on Begin Program!)
  let lobbyAudioEl: HTMLAudioElement | null = null;
  let lobbyMusicPlaying = false;
  let lobbyMusicVol = project.lobbyMusicVolume ?? 0.25;

  const totalShowSec = items.reduce(
    (s, it) => s + (loaded.built[it.id]?.durationSec || (it.kind === 'pause' ? it.pauseSeconds : 0)),
    0,
  );
  const elapsedBefore = (idx: number) => {
    let acc = 0;
    for (let i = 0; i < Math.min(idx, items.length); i++) {
      acc += loaded.built[items[i].id]?.durationSec || (items[i].kind === 'pause' ? items[i].pauseSeconds : 0);
    }
    return acc;
  };

  const computeRemainingSec = (): number => {
    if (curIndex === -1) return totalShowSec;
    if (curIndex >= items.length) return 0;
    const curIt = items[curIndex];
    const curDur =
      (mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? mediaEl.duration : 0) ||
      (curIt ? loaded.built[curIt.id]?.durationSec || (curIt.kind === 'pause' ? curIt.pauseSeconds : 0) : 0);
    const curLeft = Math.max(0, curDur - (mediaEl?.currentTime || 0));
    let future = 0;
    for (let i = curIndex + 1; i < items.length; i++) {
      future += loaded.built[items[i].id]?.durationSec || (items[i].kind === 'pause' ? items[i].pauseSeconds : 0);
    }
    return Math.round(curLeft + future);
  };

  const formatEstimatedFinish = (remSec: number): string => {
    if (remSec <= 0) return '';
    const eta = new Date(Date.now() + remSec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const mins = Math.max(1, Math.round(remSec / 60));
    return `Est. Finish: ${eta} (${mins}m left)`;
  };

  const isAutoPausedSegment = (): boolean => {
    if (curIndex < 0 || curIndex >= items.length) return true;
    const k = items[curIndex]?.kind;
    return k === 'stop' || k === 'slide';
  };

  const overlay = el('div', { class: 'stage-overlay', tabindex: '-1' });

  // Prevent laptop display sleep while rehearsing or presenting!
  void ctx.bridge.setKeepAwake(true, opts.mode);
  if (opts.mode === 'concert') {
    void ctx.bridge.openAudienceStageWindow().then((r) => {
      if (cleanedUp) return;
      dualScreenActive = r.dualScreen;
      headerTitleEl.textContent = getHeaderTitle();
      syncExternalDisplays();
    });
  }

  // Keep renderer synced if the user toggles OS fullscreen via F11 or OS window manager shortcut
  offFullScreenChange = ctx.bridge.onConcertFullScreenChanged((isFs) => {
    if (cleanedUp || isFs === fullScreenMode) return;
    fullScreenMode = isFs;
    overlay.classList.toggle('full-stage', fullScreenMode);
    updateControlsInPlace();
  });

  // ---- Smooth, Race-Free Audio Fade Engine ----
  const fadeAudio = async (m: HTMLMediaElement, targetVolFn: () => number, ms: number, gen: number): Promise<boolean> => {
    const startVol = m.volume;
    const steps = 10;
    const stepMs = Math.max(12, Math.round(ms / steps));
    for (let i = 1; i <= steps; i++) {
      if (cleanedUp || gen !== playbackGen || mediaEl !== m) return false;
      const curTarget = targetVolFn();
      m.volume = Math.max(0, Math.min(1, startVol + ((curTarget - startVol) * i) / steps));
      await new Promise((r) => setTimeout(r, stepMs));
    }
    if (cleanedUp || gen !== playbackGen || mediaEl !== m) return false;
    m.volume = Math.max(0, Math.min(1, targetVolFn()));
    return true;
  };

  const smoothPause = async (): Promise<void> => {
    const m = mediaEl;
    const gen = ++playbackGen;
    ++volumeRampGen;
    if (!m) {
      playing = false;
      fadingToPause = false;
      updateAllUI();
      syncExternalDisplays();
      return;
    }
    if (m.paused && !playing) {
      fadingToPause = false;
      updateAllUI();
      syncExternalDisplays();
      return;
    }
    playing = false;
    fadingToPause = true;
    updateAllUI();
    syncExternalDisplays();
    const completed = await fadeAudio(m, () => Math.min(m.volume, 0.02), 240, gen);
    if (!completed || cleanedUp || gen !== playbackGen || mediaEl !== m) return;
    m.pause();
    m.volume = effectiveMasterGain();
    fadingToPause = false;
    updateAllUI();
    syncExternalDisplays();
  };

  const smoothPlay = async (): Promise<void> => {
    const m = mediaEl;
    const gen = ++playbackGen;
    ++volumeRampGen;
    fadingToPause = false;
    pauseCueBanner = '';
    if (!m) {
      playing = false;
      updateAllUI();
      syncExternalDisplays();
      return;
    }
    playing = true;
    updateAllUI();
    syncExternalDisplays();

    if (m.paused) {
      const targetNow = effectiveMasterGain();
      m.volume = targetNow > 0 ? Math.min(targetNow, 0.08) : 0;
      try {
        await m.play();
      } catch {
        if (gen === playbackGen && mediaEl === m) {
          m.volume = effectiveMasterGain();
          playing = false;
          updateAllUI();
          syncExternalDisplays();
        }
        return;
      }
    }
    if (cleanedUp || gen !== playbackGen || mediaEl !== m) return;
    const completed = await fadeAudio(m, effectiveMasterGain, 220, gen);
    if (completed && gen === playbackGen && mediaEl === m) {
      m.volume = effectiveMasterGain();
    }
  };

  /** Dedicated Big PLAY action: resumes a paused file at exact timestamp, continues past a Concert Auto-Pause, or starts from Lobby; never deadlocks! */
  const pressPlay = () => {
    if (curIndex === -1) { goTo(0, true); return; }
    if (curIndex >= items.length) { cleanup(); opts.onClose(); return; }
    if (items[curIndex]?.kind === 'slide' || items[curIndex]?.kind === 'stop') { goTo(curIndex + 1, true); return; }
    if (mediaEl?.ended) { goTo(curIndex + 1, true); return; }
    // Anti-deadlock: only no-op if playback is truly live and unpaused
    if (playing && !fadingToPause && mediaEl && !mediaEl.paused) return;
    void smoothPlay();
  };

  /** Dedicated Big PAUSE action: temporarily pauses any playing audio/video cleanly; safe no-op when already paused or at a Concert Auto-Pause. */
  const pressPause = () => {
    if (isAutoPausedSegment()) return;
    if (!playing && (!mediaEl || mediaEl.paused)) return;
    pauseCueBanner = 'Temporarily paused — press PLAY (or Spacebar) to continue right from this spot.';
    void smoothPause();
  };

  const togglePlayPause = () => {
    if (curIndex === -1) { pressPlay(); return; }
    if (curIndex >= items.length) { cleanup(); opts.onClose(); return; }
    if (items[curIndex]?.kind === 'slide' || items[curIndex]?.kind === 'stop') { pressPlay(); return; }
    if (playing && !fadingToPause && mediaEl && !mediaEl.paused) pressPause();
    else pressPlay();
  };

  const rewind5AndResume = () => {
    if (!mediaEl) return;
    mediaEl.currentTime = Math.max(0, (mediaEl.currentTime || 0) - 5);
    void smoothPlay();
  };

  const forward10AndKeep = () => {
    if (!mediaEl) return;
    const dur = Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? mediaEl.duration : 0;
    const nextT = (mediaEl.currentTime || 0) + 10;
    mediaEl.currentTime = dur > 0 ? Math.min(Math.max(0, dur - 0.5), nextT) : nextT;
    updateClockInPlace();
    updateSideNotesClocksOnly();
    syncExternalDisplays();
  };

  const restartTrackFromZero = () => {
    if (!mediaEl) return;
    mediaEl.currentTime = 0;
    cardIndex = 0;
    const it = items[curIndex];
    if (activeCardIframe && it) {
      activeCardIframe.srcdoc = buildCardHtml(it, 0, false);
    }
    if (activeVideoSideCards.length > 0 && it) {
      setVideoSideCardSlide(it, 0, true);
    }
    void smoothPlay();
    updateClockInPlace();
    updateSideNotesClocksOnly();
    syncExternalDisplays();
  };

  const seekToFraction = (frac: number) => {
    if (!mediaEl) return;
    const dur = Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? mediaEl.duration : 0;
    if (dur <= 0) return;
    mediaEl.currentTime = Math.max(0, Math.min(0.995, frac)) * dur;
    updateClockInPlace();
    updateSideNotesClocksOnly();
    syncExternalDisplays();
  };

  const stepVolume = (deltaPct: number) => {
    if (masterMuted) {
      masterMuted = false;
      if (deltaPct < 0 || masterVolumePct < 100) {
        masterVolumePct = Math.max(0, Math.min(100, Math.round((masterVolumePct + deltaPct) / 5) * 5));
      }
    } else {
      masterVolumePct = Math.max(0, Math.min(100, Math.round((masterVolumePct + deltaPct) / 5) * 5));
    }
    applyMasterVolumeSmooth(50);
    updateControlsInPlace();
    syncExternalDisplays();
  };

  const toggleMute = () => {
    masterMuted = !masterMuted;
    if (!masterMuted && masterVolumePct === 0) masterVolumePct = 50;
    applyMasterVolumeSmooth(50);
    updateControlsInPlace();
    syncExternalDisplays();
  };

  const toggleTalkDuck = () => {
    talkDuckActive = !talkDuckActive;
    applyMasterVolumeSmooth(350);
    updateControlsInPlace();
    syncExternalDisplays();
  };

  const setStageToolsOpen = (open: boolean) => {
    stageToolsOpen = Boolean(open);
    stageToolsPop.hidden = !stageToolsOpen;
    btnStageTools.classList.toggle('is-active', stageToolsOpen || Boolean(hallNoticeText));
    btnStageTools.setAttribute('aria-expanded', String(stageToolsOpen));
  };

  const setHallNotice = (text: string) => {
    const cleaned = String(text || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
    hallNoticeText = cleaned;
    hallNoticeTextEl.textContent = cleaned;
    hallNoticeBanner.hidden = !cleaned;
    if (!cleaned) {
      customNoticeInput.value = '';
    } else if (!HALL_NOTICE_PRESETS.some((p) => p.text === cleaned)) {
      customNoticeInput.value = cleaned;
    }
    updateToolsPopoverState();
    updateControlsInPlace();
    if (dualScreenActive) {
      void ctx.bridge.sendStageState({ mode: 'notice-toggle', hallNotice: hallNoticeText });
    }
    syncExternalDisplays();
  };

  // ---- Pure Visual-Only Black Screen Curtain (NEVER pauses audio or destroys media!) ----
  const setBlackout = (active: boolean) => {
    blackout = Boolean(active);
    blackoutCurtain.classList.toggle('is-active', blackout);
    blackoutCurtain.setAttribute('aria-hidden', String(!blackout));
    updateControlsInPlace();
    if (dualScreenActive) {
      void ctx.bridge.sendStageState({ mode: 'blackout-toggle', blackout });
    }
  };

  const toggleBlackout = () => setBlackout(!blackout);

  // ---- 100% User-Controlled Unified Full Screen Toggle (NEVER pauses audio or destroys media!) ----
  const setFullScreen = (active: boolean) => {
    const next = Boolean(active);
    fullScreenMode = next;
    overlay.classList.toggle('full-stage', fullScreenMode);
    void ctx.bridge.setConcertFullScreen(fullScreenMode);
    updateControlsInPlace();
  };

  const toggleFullScreen = () => setFullScreen(!fullScreenMode);

  // ---- Sound & Screen Check Overlay (Persistent Layer — NEVER destroys live media!) ----
  const stopSoundCheck = (refresh = true) => {
    soundCheckActive = false;
    if (soundCheckTimer) { window.clearTimeout(soundCheckTimer); soundCheckTimer = null; }
    soundCheckMasterGain = null;
    if (soundCheckCtx) { try { void soundCheckCtx.close(); } catch { /* ignore */ } soundCheckCtx = null; }
    soundCheckLayer.hidden = true;
    if (refresh) {
      syncExternalDisplays();
      updateControlsInPlace();
    }
  };

  const startSoundCheck = () => {
    stopSoundCheck(false);
    soundCheckActive = true;
    soundCheckLayer.hidden = false;
    syncExternalDisplays();
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (AC) {
        const ac: AudioContext = new AC();
        soundCheckCtx = ac;
        const masterGain = ac.createGain();
        masterGain.gain.setValueAtTime(effectiveMasterGain(), ac.currentTime);
        masterGain.connect(ac.destination);
        soundCheckMasterGain = masterGain;
        const notes: Array<[number, number, number]> = [
          [523.25, 0.05, -0.7], // C5 Left
          [659.25, 0.75, 0.7],  // E5 Right
          [783.99, 1.45, 0],    // G5 Center
          [1046.5, 2.15, 0],    // C6 Warm concert chime
          [523.25, 2.15, 0],    // C5 harmony
        ];
        for (const [freq, startOff, pan] of notes) {
          const osc = ac.createOscillator();
          const gain = ac.createGain();
          osc.type = 'triangle';
          osc.frequency.value = freq;
          const t0 = ac.currentTime + startOff;
          gain.gain.setValueAtTime(0.0001, t0);
          gain.gain.exponentialRampToValueAtTime(0.24, t0 + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.4);
          osc.connect(gain);
          if (typeof ac.createStereoPanner === 'function') {
            const p = ac.createStereoPanner();
            p.pan.value = pan;
            gain.connect(p);
            p.connect(masterGain);
          } else {
            gain.connect(masterGain);
          }
          osc.start(t0);
          osc.stop(t0 + 1.45);
        }
      }
    } catch { /* audio device unavailable in headless env; visual brackets still verify screen! */ }
    soundCheckTimer = window.setTimeout(() => stopSoundCheck(true), 4800);
  };

  // ---- Soft Lobby Music ----
  const stopLobbyMusicImmediate = () => {
    if (lobbyAudioEl) {
      lobbyAudioEl.pause();
      lobbyAudioEl.src = '';
      lobbyAudioEl = null;
    }
    lobbyMusicPlaying = false;
  };

  const startLobbyMusic = () => {
    if (!project.lobbyMusicFile) return;
    const url = ctx.bridge.getProjectMediaUrl(dir, `_program_data/${project.lobbyMusicFile}`);
    if (!lobbyAudioEl) {
      lobbyAudioEl = new Audio(url);
      lobbyAudioEl.loop = true;
    } else if (lobbyAudioEl.src !== url) {
      lobbyAudioEl.src = url;
    }
    applyLobbyVolume();
    void lobbyAudioEl.play().catch(() => {});
    lobbyMusicPlaying = true;
    if (curIndex === -1) renderLobbyStageContent();
  };

  const fadeOutLobbyMusic = async (ms = 2000) => {
    const a = lobbyAudioEl;
    if (!a || a.paused) { stopLobbyMusicImmediate(); return; }
    lobbyMusicPlaying = false;
    const startVol = a.volume;
    const steps = 16;
    const stepMs = ms / steps;
    for (let i = 1; i <= steps; i++) {
      if (lobbyAudioEl !== a) return;
      a.volume = Math.max(0, startVol * (1 - i / steps));
      await new Promise((r) => setTimeout(r, stepMs));
    }
    if (lobbyAudioEl === a) stopLobbyMusicImmediate();
  };

  const buildCardHtml = (it: ProgramItem, idx: number, sidepane = false): string => {
    const cards = it.displayCards || [];
    const c = cards[Math.min(idx, cards.length - 1)];
    if (!c) return '';
    const imgUrl = c.imageFile ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/card_images/${c.imageFile}`) : undefined;
    return renderDisplayCardDocument(c, {
      mode: sidepane ? 'sidepane' : 'fullscreen',
      programTitle: project.title,
      itemTitle: it.title,
      artist: it.artist,
      serialLabel: serialPlan.get(it.id)?.serialLabel,
      slideIndex: idx,
      slideTotal: cards.length,
      imageSrc: imgUrl,
    });
  };

  const stepCard = (delta: -1 | 1) => {
    const it = items[curIndex];
    const total = it?.displayCards?.length || 0;
    if (total <= 1) return;
    const nextIdx = Math.max(0, Math.min(total - 1, cardIndex + delta));
    if (nextIdx === cardIndex) return;
    cardIndex = nextIdx;
    // Update ONLY the card iframe srcdoc — NEVER touch or restart playing audio!
    if (activeCardIframe) {
      activeCardIframe.srcdoc = buildCardHtml(it, cardIndex, false);
    }
    syncExternalDisplays();
    updateControlsInPlace();
  };

  const getRenderableSideCards = (it: ProgramItem | undefined) => {
    if (!it || it.kind !== 'mp4' || !supportsOnScreenDisplayCards(it)) return [];
    return (it.displayCards || []).filter((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile));
  };

  const clearVideoSideCardRefs = () => {
    if (videoSideResizeObs) {
      try { videoSideResizeObs.disconnect(); } catch { /* ignore */ }
      videoSideResizeObs = null;
    }
    videoSplitEl = null;
    videoSidePaneEl = null;
    videoSideIframes = null;
    videoSideFrontIdx = 0;
    videoSideCardIdx = 0;
    activeVideoSideCards = [];
  };

  const syncVideoSideCardScale = () => {
    if (!videoSidePaneEl || !videoSideIframes) return;
    const w = videoSidePaneEl.clientWidth;
    const h = videoSidePaneEl.clientHeight;
    if (w < 40 || h < 40) return;
    const scale = Math.min(w / 576, h / 1080);
    for (const ifr of videoSideIframes) {
      ifr.style.transform = `translate(-50%, -50%) scale(${scale})`;
    }
  };

  const buildSideCardHtmlFromList = (
    it: ProgramItem,
    cardsList: NonNullable<ProgramItem['displayCards']>,
    idx: number,
  ): string => {
    const c = cardsList[Math.max(0, Math.min(idx, cardsList.length - 1))];
    if (!c) return '';
    const imgUrl = c.imageFile ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/card_images/${c.imageFile}`) : undefined;
    return renderDisplayCardDocument(c, {
      mode: 'sidepane',
      programTitle: project.title,
      itemTitle: it.title,
      artist: it.artist,
      serialLabel: serialPlan.get(it.id)?.serialLabel,
      slideIndex: idx,
      slideTotal: cardsList.length,
      imageSrc: imgUrl,
    });
  };

  const setVideoSideCardSlide = (it: ProgramItem, idx: number, instant = false) => {
    if (!videoSideIframes || !activeVideoSideCards.length) return;
    const clamped = Math.max(0, Math.min(activeVideoSideCards.length - 1, idx));
    if (!instant && clamped === videoSideCardIdx) return;
    videoSideCardIdx = clamped;
    const html = buildSideCardHtmlFromList(it, activeVideoSideCards, clamped);
    if (instant) {
      videoSideIframes[0].onload = () => {
        try { fitDisplayCardDocument(videoSideIframes?.[0]?.contentDocument); } catch { /* ignore */ }
      };
      videoSideIframes[0].srcdoc = html;
      videoSideIframes[0].classList.add('is-front');
      videoSideIframes[1].classList.remove('is-front');
      videoSideFrontIdx = 0;
    } else {
      const nextBuf: 0 | 1 = videoSideFrontIdx === 0 ? 1 : 0;
      const back = videoSideIframes[nextBuf];
      const front = videoSideIframes[videoSideFrontIdx];
      back.onload = () => {
        back.onload = null;
        if (!videoSideIframes || videoSideIframes[nextBuf] !== back) return;
        try { fitDisplayCardDocument(back.contentDocument); } catch { /* ignore */ }
        back.classList.add('is-front');
        front.classList.remove('is-front');
        videoSideFrontIdx = nextBuf;
      };
      back.srcdoc = html;
    }
    syncExternalDisplays();
  };

  const updateVideoSideToggleUi = () => {
    if (videoSplitEl) videoSplitEl.classList.toggle('is-collapsed', !showSideCardLive);
    if (videoSidePaneEl) videoSidePaneEl.setAttribute('aria-hidden', String(!showSideCardLive));
    updateControlsInPlace();
    if (showSideCardLive) {
      window.requestAnimationFrame(() => syncVideoSideCardScale());
    }
  };

  const toggleVideoSideCardLive = () => {
    if (!videoSplitEl || !activeVideoSideCards.length) return;
    showSideCardLive = !showSideCardLive;
    updateVideoSideToggleUi();
    syncExternalDisplays();
  };

  const detachCurrentMedia = (keepFrozenVideoVisual: boolean) => {
    ++playbackGen;
    fadingToPause = false;
    const prev = mediaEl;
    mediaEl = null;
    if (!prev) return;
    prev.ontimeupdate = null;
    prev.onended = null;
    prev.onplay = null;
    prev.onpause = null;
    prev.pause();
    if (keepFrozenVideoVisual && prev.tagName === 'VIDEO') {
      // Leave the frozen video element right on its final rendered frame in stageContentHost!
      prev.muted = true;
    } else {
      prev.src = '';
      prev.remove();
    }
  };

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    ++playbackGen;
    ++volumeRampGen;
    if (tickTimer) { window.clearInterval(tickTimer); tickTimer = null; }
    stopSoundCheck(false);
    stopLobbyMusicImmediate();
    window.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('pointerdown', onDocPointerDown);
    offRelayStatus?.();
    offRelayCmd?.();
    offFullScreenChange?.();
    clearVideoSideCardRefs();
    detachCurrentMedia(false);
    if (fullScreenMode) {
      fullScreenMode = false;
      void ctx.bridge.setConcertFullScreen(false);
    }
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    void ctx.bridge.setKeepAwake(false, opts.mode);
    void ctx.bridge.closeAudienceStageWindow();
    void ctx.bridge.disconnectRelayHost();
  };

  // =========================================================================
  // PERSISTENT DOM LAYERS (Mounted ONCE — zero replaceChildren() on ticks!)
  // =========================================================================

  // Layer 2: Persistent Video Title Bar (toggling Title Bar ONLY sets .hidden!)
  const videoTitleSerialEl = el('span', { class: 'stage-vtb-serial' });
  const videoTitleNameEl = el('strong', { class: 'stage-vtb-title' });
  const videoTitleArtistEl = el('span', { class: 'stage-vtb-artist' });
  const videoTitleBarEl = el(
    'div',
    { class: 'stage-video-title-bar', 'data-concert-title-bar': '1', hidden: true },
    el('div', { class: 'stage-vtb-left' }, videoTitleSerialEl, videoTitleNameEl),
    videoTitleArtistEl,
  );

  // Layer 1: Persistent Media / Stage Content Host + Hidden Audio Slot
  const stageContentHost = el('div', { class: 'stage-media-host', 'data-stage-content-host': '1' });
  const audioSlot = el('div', { style: 'display:none', 'aria-hidden': 'true' });

  // Layer 3: Persistent Sound & Screen Check Overlay
  const cornerCss =
    'position:absolute;width:64px;height:64px;border-color:#f3c778;border-style:solid;display:flex;align-items:center;justify-content:center;font-weight:800;color:#f3c778;font-size:0.8em';
  const soundCheckLayer = el(
    'div',
    { class: 'stage-soundcheck-layer', hidden: true },
    el('div', { style: `${cornerCss};top:14px;left:14px;border-width:5px 0 0 5px` }, 'TL'),
    el('div', { style: `${cornerCss};top:14px;right:14px;border-width:5px 5px 0 0` }, 'TR'),
    el('div', { style: `${cornerCss};bottom:14px;left:14px;border-width:0 0 5px 5px` }, 'BL'),
    el('div', { style: `${cornerCss};bottom:14px;right:14px;border-width:0 5px 5px 0` }, 'BR'),
    el(
      'div',
      { style: 'color:#f3c778;text-transform:uppercase;letter-spacing:0.14em;font-weight:800;display:inline-flex;align-items:center' },
      svgIcon('speaker'),
      'Hall Sound & Screen Check',
    ),
    el('h1', { style: 'font-family:var(--font-serif);font-size:2em;margin:0;color:#fff8ec' }, 'Testing Speakers & Projector Corners'),
    el(
      'p',
      { style: 'color:#e6d4ba;margin:0;max-width:620px' },
      'Listen for the warm chime (Left → Right → Center) and confirm all 4 golden corners are visible on screen.',
    ),
    el(
      'button',
      {
        type: 'button',
        class: 'concert-btn gold',
        'data-tip': 'Stop the hall speaker chime and return to the stage screen.',
        onclick: () => stopSoundCheck(true),
      },
      'Stop Sound Check',
    ),
  );

  // Layer 3.5: Persistent Live Hall Notice Banner (below Black Screen curtain so blackout hides it cleanly!)
  const hallNoticeTextEl = el('span', { class: 'concert-hall-notice-text' });
  const hallNoticeBanner = el(
    'div',
    {
      class: 'concert-hall-notice',
      'data-concert-hall-notice': '1',
      role: 'status',
      'aria-live': 'polite',
      hidden: true,
    },
    hallNoticeTextEl,
    el(
      'button',
      {
        type: 'button',
        class: 'concert-hall-notice-dismiss',
        'data-concert-hall-notice-clear': '1',
        'aria-label': 'Clear Live Hall Notice',
        'data-tip': 'Clear this Live Hall Notice from the projector and all audience phones.',
        onclick: () => setHallNotice(''),
      },
      '✕',
    ),
  );

  // Layer 4: Pure Pitch-Black Visual Curtain (#000000, ZERO text on stage so mirrored projectors look truly black!)
  const blackoutCurtain = el('div', {
    class: 'stage-blackout-curtain',
    'data-blackout-curtain': '1',
    'aria-hidden': 'true',
  });

  const viewport = el(
    'div',
    { class: 'stage-viewport' },
    videoTitleBarEl,
    stageContentHost,
    audioSlot,
    soundCheckLayer,
    hallNoticeBanner,
    blackoutCurtain,
  );

  const clearPreviousHeldVideos = () => {
    clearVideoSideCardRefs();
    for (const v of Array.from(stageContentHost.querySelectorAll('video'))) {
      v.pause();
      v.src = '';
    }
  };

  const updateVideoTitleBar = () => {
    const it = items[curIndex];
    // During a Quiet Pause holding the previous segment visual, retain the title bar state unchanged (zero layout jump!)
    if (it?.kind === 'pause' && hasHeldStageVisual) return;
    const b = it ? loaded.built[it.id] : undefined;
    const isMp4Stage = Boolean(it && it.kind === 'mp4' && b && /\.mp4$/i.test(showSideCardLive ? b.diskFile : (b.rawFile || b.diskFile)));
    videoTitleBarEl.hidden = !(isMp4Stage && showVideoTitleBar);
    if (isMp4Stage && it) {
      videoTitleSerialEl.textContent = serialPlan.get(it.id)?.serialLabel || '';
      videoTitleSerialEl.hidden = !videoTitleSerialEl.textContent;
      videoTitleNameEl.textContent = it.title;
      videoTitleArtistEl.textContent = it.artist || '';
      videoTitleArtistEl.hidden = !it.artist;
    }
  };

  function renderLobbyStageContent(): void {
    activeCardIframe = null;
    hasHeldStageVisual = false;
    const cov = project.notes?.coverImageFile
      ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/notes_images/${project.notes.coverImageFile}`)
      : '';
    const hasLobbyFile = Boolean(project.lobbyMusicFile);
    const hasDefaultLobby = Boolean(ctx.settings.lobbyMusicPath);
    const lobbyMusicBar = el(
      'div',
      {
        class: 'row',
        style: 'justify-content:center;margin-top:6px;padding:8px 14px;border-radius:12px;background:rgba(255,248,232,0.08);border:1px solid rgba(201,157,82,0.35)',
      },
      hasLobbyFile
        ? el(
            'button',
            {
              type: 'button',
              class: `concert-btn sm ${lobbyMusicPlaying ? 'gold' : ''}`,
              'data-tip': 'Play or pause gentle background music while your audience takes their seats (automatically fades out when the program starts).',
              onclick: () => {
                if (lobbyMusicPlaying) void fadeOutLobbyMusic(400).then(() => { if (curIndex === -1) renderLobbyStageContent(); });
                else startLobbyMusic();
              },
            },
            svgIcon('music'),
            lobbyMusicPlaying ? 'Lobby Music: Playing (Pause)' : 'Play Soft Lobby Music',
          )
        : hasDefaultLobby
          ? el(
              'button',
              {
                type: 'button',
                class: 'concert-btn sm',
                'data-tip': 'Play your default soft lobby MP3 while guests arrive (fades out gently when you click Begin Program).',
                onclick: async () => {
                  const st = await ctx.bridge.applyDefaultLobbyMusicToProject(dir, project);
                  if (st) {
                    project.lobbyMusicFile = st.project.lobbyMusicFile;
                    project.lobbyMusicEnabled = true;
                    startLobbyMusic();
                    ctx.toast('Playing default soft lobby music (fades out gently when program begins)!', 'ok');
                  }
                },
              },
              svgIcon('music'),
              'Play Default Lobby Music',
            )
          : null,
      hasLobbyFile &&
        el(
          'label',
          { class: 'row', style: 'gap:6px;color:#e6d4ba;font-size:0.86em', 'data-tip': 'Adjust how softly the lobby background music plays.' },
          'Vol:',
          el('input', {
            type: 'range',
            min: '0.05',
            max: '0.8',
            step: '0.05',
            value: String(lobbyMusicVol),
            style: 'width:90px',
            oninput: (e: Event) => {
              lobbyMusicVol = Number((e.target as HTMLInputElement).value) || 0.25;
              project.lobbyMusicVolume = lobbyMusicVol;
              applyLobbyVolume();
            },
          }),
        ),
      el(
        'button',
        {
          type: 'button',
          class: 'concert-btn sm',
          'data-tip': 'Choose any calm MP3 from your computer to play softly while guests are arriving in the hall.',
          onclick: async () => {
            const picked = await ctx.bridge.pickLobbyMusicForProject(dir, project);
            if (picked) {
              project.lobbyMusicFile = picked.state.project.lobbyMusicFile;
              project.lobbyMusicEnabled = true;
              startLobbyMusic();
              ctx.toast(`Loaded "${picked.fileName}" as soft lobby music!`, 'ok');
            }
          },
        },
        hasLobbyFile ? false : svgIcon('music'),
        hasLobbyFile ? 'Change Lobby MP3…' : 'Choose Lobby Music (.mp3)…',
      ),
    );

    const toggleLobbyQr = async () => {
      if (showLobbyAudienceQr) {
        showLobbyAudienceQr = false;
        renderLobbyStageContent();
        syncExternalDisplays();
        return;
      }
      if (!lobbyPreparedQr) {
        try {
          const res = await ctx.bridge.prepareRelayRoom(dir, ctx.loaded?.project || project);
          if (ctx.loaded) ctx.loaded = res.state;
          project.relayRoom = res.state.project.relayRoom;
          lobbyPreparedQr = res.prepared;
        } catch (e: any) {
          ctx.toast(e?.message || 'Configure your Cloud Concert Relay in Settings first to display the Audience QR.', 'err');
          return;
        }
      }
      showLobbyAudienceQr = true;
      renderLobbyStageContent();
      syncExternalDisplays();
    };

    const lobbyQrCard = showLobbyAudienceQr && lobbyPreparedQr
      ? (() => {
          const qrHost = el('div', {
            style: 'width:210px;height:210px;background:#fff;padding:10px;border-radius:14px;border:2px solid #e3b863;margin:0 auto',
            'data-lobby-audience-qr': '1',
          });
          qrHost.innerHTML = lobbyPreparedQr!.audienceQrSvg;
          return el(
            'div',
            {
              style: 'display:flex;flex-direction:column;align-items:center;gap:8px;padding:16px 22px;border-radius:18px;background:rgba(38,26,18,0.92);border:2px solid #e3b863;flex-shrink:0',
              'data-lobby-audience-qr-panel': '1',
            },
            el('div', { style: 'font-size:0.8em;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:#f3c778' }, 'Scan for Live Concert Cards'),
            qrHost,
            el('div', { style: 'font-size:0.78em;letter-spacing:0.1em;text-transform:uppercase;color:#d6c4ae' }, 'Guest Access Code'),
            el('strong', { style: 'font-size:1.85em;letter-spacing:0.2em;color:#fff8ec', 'data-lobby-audience-code': '1' }, lobbyPreparedQr!.guestCode),
            el('div', { style: 'font-size:0.8em;color:#d6c4ae' }, 'Silent cards only — zero video/audio'),
          );
        })()
      : null;

    const mainWelcomeCol = el(
      'div',
      { style: `text-align:${lobbyQrCard ? 'left' : 'center'};max-width:${lobbyQrCard ? '560px' : '880px'};display:flex;flex-direction:column;align-items:${lobbyQrCard ? 'flex-start' : 'center'};gap:12px` },
      el('div', { style: 'color:#e3b863;text-transform:uppercase;letter-spacing:0.14em;font-weight:700' }, 'Welcome · Concert Lobby Screen'),
      cov && el('img', { src: cov, style: `max-height:${lobbyQrCard ? '150px' : '220px'};border-radius:14px;border:2px solid #c99d52` }),
      el('h1', { style: 'font-family:var(--font-serif);font-size:2.2em;margin:0;color:#fff8ec' }, project.title),
      project.notes?.subtitle && el('p', { style: 'font-style:italic;font-size:1.15em;color:#e6d4ba;margin:0' }, project.notes.subtitle),
      el(
        'p',
        { style: 'color:#d4bfa4;margin:0' },
        [
          project.eventDate ? formatFriendlyDate(project.eventDate) : '',
          project.venue || '',
          project.notes?.presenterName ? `Presented by ${project.notes.presenterName}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      ),
      el(
        'div',
        { class: 'row', style: `justify-content:${lobbyQrCard ? 'flex-start' : 'center'};flex-wrap:wrap;margin-top:4px` },
        el(
          'button',
          {
            type: 'button',
            class: 'concert-btn gold lg',
            'data-tip': 'Fade out lobby music and begin playing Segment 01 of tonight’s concert.',
            onclick: () => goTo(0, true),
          },
          '▶ Begin Program (Segment 01)',
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'concert-btn lg',
            'data-tip': 'Play a gentle stereo test chime and display 4 golden corner markers to verify hall speakers and projector framing before starting.',
            onclick: startSoundCheck,
          },
          svgIcon('speaker'),
          'Sound & Screen Check',
        ),
        opts.mode === 'concert' && el(
          'button',
          {
            type: 'button',
            class: `concert-btn lg ${showLobbyAudienceQr ? 'is-active' : ''}`,
            'data-lobby-qr-toggle': '1',
            'data-tip': showLobbyAudienceQr
              ? 'Hide the Audience QR code from the Welcome Lobby Screen.'
              : 'Project ONLY the Audience Live Cards QR & Access Code right on the Welcome Lobby Screen so arriving guests can scan straight off the big screen (zero Dad PIN shown!).',
            onclick: () => void toggleLobbyQr(),
          },
          showLobbyAudienceQr ? 'Hide Lobby QR' : 'Show Audience QR on Lobby Screen',
        ),
      ),
      lobbyMusicBar,
    );

    stageContentHost.replaceChildren(
      el(
        'div',
        {
          style: lobbyQrCard
            ? 'display:flex;align-items:center;justify-content:center;gap:32px;padding:24px 30px;width:100%;max-width:1060px;flex-wrap:wrap'
            : 'text-align:center;padding:30px;max-width:880px;display:flex;flex-direction:column;align-items:center;gap:14px',
        },
        mainWelcomeCol,
        lobbyQrCard,
      ),
    );
  }

  function mountSegmentStage(): void {
    updateVideoTitleBar();

    // Lobby Welcome Screen
    if (curIndex === -1) {
      clearPreviousHeldVideos();
      audioSlot.replaceChildren();
      renderLobbyStageContent();
      return;
    }

    // Closing Curtain Slide
    if (curIndex >= items.length) {
      clearPreviousHeldVideos();
      audioSlot.replaceChildren();
      activeCardIframe = null;
      hasHeldStageVisual = false;
      stageContentHost.replaceChildren(
        el(
          'div',
          { style: 'text-align:center;padding:36px;max-width:820px;display:flex;flex-direction:column;align-items:center;gap:14px' },
          el('div', { style: 'color:#e3b863;text-transform:uppercase;letter-spacing:0.14em;font-weight:700' }, 'Thank You for Attending'),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.3em;margin:0;color:#fff8ec' }, project.title),
          el('p', { style: 'font-size:1.2em;color:#e6d4ba;margin:0' }, ctx.settings.nextProgramTeaser || 'We hope you enjoyed this evening of music.'),
          project.notes?.presenterName && el('p', { style: 'color:#c99d52;font-weight:700' }, `Presented by ${project.notes.presenterName}`),
        ),
      );
      return;
    }

    const it = items[curIndex];

    // Independent Concert Auto-Pause
    if (it.kind === 'stop') {
      clearPreviousHeldVideos();
      audioSlot.replaceChildren();
      activeCardIframe = null;
      hasHeldStageVisual = true;
      const nextIt = items[curIndex + 1];
      const nextSpec = nextIt ? serialPlan.get(nextIt.id) : undefined;
      const nextLabel = nextIt
        ? `Up Next: ${nextSpec ? `${nextSpec.serialLabel}. ` : ''}${nextIt.title}`
        : 'Up Next: Closing Curtain Slide';
      stageContentHost.replaceChildren(
        el(
          'div',
          { style: 'text-align:center;padding:40px;max-width:860px;display:flex;flex-direction:column;align-items:center;gap:16px' },
          el('div', { style: 'color:#f3c778;text-transform:uppercase;letter-spacing:0.14em;font-weight:800' }, '⏸ Concert Auto-Pause'),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.3em;margin:0;color:#fff8ec' }, it.slideSubtitle?.trim() || project.title),
          it.title && it.title !== (it.slideSubtitle?.trim() || project.title) && el('p', { style: 'font-size:1.25em;color:#e6d4ba;margin:0;font-weight:600' }, it.title),
          el('p', { style: 'color:#d4bfa4;margin:0;font-size:1.02em' }, nextLabel),
          el(
            'button',
            {
              type: 'button',
              class: 'concert-btn gold lg',
              style: 'margin-top:8px',
              'data-tip': 'Resume the concert and advance smoothly to the next segment.',
              onclick: () => pressPlay(),
            },
            '▶ Continue Program (Spacebar)',
          ),
        ),
      );
      return;
    }

    // Intermission / Live Talk Slide
    if (it.kind === 'slide') {
      clearPreviousHeldVideos();
      audioSlot.replaceChildren();
      activeCardIframe = null;
      hasHeldStageVisual = true;
      stageContentHost.replaceChildren(
        el(
          'div',
          { style: 'text-align:center;padding:40px;display:flex;flex-direction:column;align-items:center;gap:16px' },
          el('div', { style: 'color:#e3b863;text-transform:uppercase;letter-spacing:0.12em;font-weight:700' }, 'Intermission / Live Talk'),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.3em;margin:0;color:#fff8ec' }, it.title),
          it.slideSubtitle && el('p', { style: 'font-size:1.25em;color:#e6d4ba;margin:0' }, it.slideSubtitle),
          el(
            'button',
            {
              type: 'button',
              class: 'concert-btn gold lg',
              'data-tip': 'Continue to the next segment in the program.',
              onclick: () => pressPlay(),
            },
            'Continue to Next Piece →',
          ),
        ),
      );
      return;
    }

    const b = loaded.built[it.id];
    if (!b) {
      clearPreviousHeldVideos();
      audioSlot.replaceChildren();
      activeCardIframe = null;
      hasHeldStageVisual = false;
      stageContentHost.replaceChildren(
        el(
          'div',
          { style: 'text-align:center;padding:32px;display:flex;flex-direction:column;align-items:center;gap:14px' },
          el('h2', { style: 'color:#f3c778;margin:0' }, `"${it.title}" has not been built yet`),
          el(
            'button',
            {
              type: 'button',
              class: 'concert-btn gold',
              'data-tip': 'Exit stage view and jump straight to this segment so you can build its audio or video.',
              onclick: () => { cleanup(); opts.onClose(it.id); },
            },
            'Open & Build This Segment',
          ),
        ),
      );
      return;
    }

    // Quiet Pause (todo.md #50): NEVER show "Quiet Pause (Ns)" on screen!
    // Retain whatever visual was already displayed from the previous segment (or a clean button-free concert title backdrop if Segment 01).
    if (it.kind === 'pause') {
      const pauseUrl = ctx.bridge.getProjectMediaUrl(dir, b.diskFile);
      const a = el('audio', {
        src: pauseUrl,
        preload: 'auto',
        'data-media-url': pauseUrl,
      }) as HTMLAudioElement;
      a.volume = effectiveMasterGain();
      bindMediaEvents(a, it, false);
      mediaEl = a;
      audioSlot.replaceChildren(a);
      if (!hasHeldStageVisual) {
        activeCardIframe = null;
        stageContentHost.replaceChildren(
          el(
            'div',
            { style: 'text-align:center;padding:36px;display:flex;flex-direction:column;align-items:center;gap:14px' },
            el('div', { style: 'color:#e3b863;font-weight:700;letter-spacing:0.12em;text-transform:uppercase' }, project.title),
            project.notes?.subtitle && el('p', { style: 'font-style:italic;font-size:1.18em;color:#e6d4ba;margin:0' }, project.notes.subtitle),
          ),
        );
        hasHeldStageVisual = true;
      }
      return;
    }

    const sideCards = getRenderableSideCards(it);
    const hasLiveVideoSideCards = sideCards.length > 0;
    const useLiveManualCards = Boolean(it.kind === 'mp3' && (it.displayCards?.length || 0) > 0 && it.cardAdvanceMode === 'manual' && b.rawFile);
    const useRawForVideo = Boolean(it.kind === 'mp4' && hasLiveVideoSideCards && b.rawFile);
    const mediaUrl = useLiveManualCards
      ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/raw_outputs/${b.rawFile}`)
      : useRawForVideo
        ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/raw_outputs/${b.rawFile}`)
        : ctx.bridge.getProjectMediaUrl(dir, b.diskFile);

    const isVid = !useLiveManualCards && /\.mp4$/i.test(useRawForVideo ? b.rawFile! : b.diskFile);
    clearPreviousHeldVideos();
    const m = el(isVid ? 'video' : 'audio', {
      src: mediaUrl,
      preload: 'auto',
      'data-media-url': mediaUrl,
      style: isVid ? 'width:100%;height:100%;object-fit:contain;background:#000;display:block' : 'display:none',
    }) as HTMLMediaElement;
    m.volume = effectiveMasterGain();
    bindMediaEvents(m, it, useLiveManualCards);
    mediaEl = m;

    if (useLiveManualCards) {
      const ifr = el('iframe', { sandbox: 'allow-same-origin' }) as HTMLIFrameElement;
      const fitLive = () => {
        try { fitDisplayCardDocument(ifr.contentDocument); } catch { /* ignore */ }
      };
      ifr.onload = fitLive;
      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(fitLive);
        ro.observe(ifr);
      }
      ifr.srcdoc = buildCardHtml(it, cardIndex, false);
      activeCardIframe = ifr;
      hasHeldStageVisual = true;
      audioSlot.replaceChildren(m);
      stageContentHost.replaceChildren(ifr);
    } else if (isVid && hasLiveVideoSideCards) {
      activeCardIframe = null;
      hasHeldStageVisual = true;
      activeVideoSideCards = sideCards;
      videoSideCardIdx = 0;
      const vidPane = el('div', { class: 'stage-video-pane' }, m);
      const ifrA = el('iframe', { class: 'stage-sidecard-iframe is-front', sandbox: 'allow-same-origin' }) as HTMLIFrameElement;
      const ifrB = el('iframe', { class: 'stage-sidecard-iframe', sandbox: 'allow-same-origin' }) as HTMLIFrameElement;
      const sidePane = el('aside', {
        class: 'stage-sidecard-pane',
        'data-video-sidecard-pane': '1',
        'aria-hidden': String(!showSideCardLive),
      }, ifrA, ifrB);
      const splitWrap = el(
        'div',
        { class: `stage-video-split${showSideCardLive ? '' : ' is-collapsed'}`, 'data-video-sidecard-split': '1' },
        vidPane,
        sidePane,
      );
      videoSplitEl = splitWrap;
      videoSidePaneEl = sidePane;
      videoSideIframes = [ifrA, ifrB];
      audioSlot.replaceChildren();
      stageContentHost.replaceChildren(splitWrap);
      setVideoSideCardSlide(it, 0, true);
      if (typeof ResizeObserver !== 'undefined') {
        videoSideResizeObs = new ResizeObserver(() => syncVideoSideCardScale());
        videoSideResizeObs.observe(sidePane);
      }
      window.requestAnimationFrame(() => syncVideoSideCardScale());
    } else if (isVid) {
      activeCardIframe = null;
      hasHeldStageVisual = true;
      audioSlot.replaceChildren();
      stageContentHost.replaceChildren(m);
    } else {
      // Plain MP3 without cards: graceful concert title slide!
      activeCardIframe = null;
      hasHeldStageVisual = true;
      audioSlot.replaceChildren(m);
      stageContentHost.replaceChildren(
        el(
          'div',
          { style: 'text-align:center;padding:36px;display:flex;flex-direction:column;align-items:center;gap:14px' },
          el('div', { style: 'color:#e3b863;font-weight:700;letter-spacing:0.1em;text-transform:uppercase' }, `${serialPlan.get(it.id)?.serialLabel || ''} · ${project.title}`),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.2em;margin:0;color:#fff8ec' }, it.title),
          it.artist && el('p', { style: 'font-size:1.25em;color:#e6d4ba;font-style:italic;margin:0' }, it.artist),
        ),
      );
    }
  }

  function bindMediaEvents(m: HTMLMediaElement, it: ProgramItem, useLiveManualCards: boolean): void {
    const b = loaded.built[it.id];
    m.ontimeupdate = () => {
      if (mediaEl !== m) return;
      const t = m.currentTime || 0;
      if (useLiveManualCards && it.cardAdvanceMode === 'timed') {
        const sched = computeCardSlideSchedule(it.displayCards || [], m.duration || b?.durationSec || 0, 'timed');
        const idx = sched.findIndex((s, i) => t >= s.startSec && (i === sched.length - 1 || t < sched[i + 1].startSec));
        if (idx >= 0 && idx !== cardIndex) {
          cardIndex = idx;
          if (activeCardIframe) activeCardIframe.srcdoc = buildCardHtml(it, cardIndex, false);
          syncExternalDisplays();
        }
      }
      // Video Right-Hand Side-Card Slideshow: always evenly spread across the full video length!
      if (activeVideoSideCards.length > 1) {
        const dur = (Number.isFinite(m.duration) && m.duration > 0 ? m.duration : 0) || b?.durationSec || 0;
        if (dur > 0) {
          const sched = computeCardSlideSchedule(activeVideoSideCards, dur, 'auto');
          const idx = sched.findIndex((s, i) => t >= s.startSec && (i === sched.length - 1 || t < sched[i + 1].startSec));
          if (idx >= 0 && idx !== videoSideCardIdx) {
            setVideoSideCardSlide(it, idx, false);
          }
        }
      }
    };
    m.onplay = () => {
      if (mediaEl === m && !fadingToPause && !playing) {
        playing = true;
        updateControlsInPlace();
      }
    };
    m.onpause = () => {
      if (mediaEl === m && !m.ended && !fadingToPause && playing) {
        playing = false;
        updateControlsInPlace();
      }
    };
    m.onended = () => {
      if (mediaEl !== m) return;
      playing = false;
      fadingToPause = false;
      if (waitBetween) {
        pauseCueBanner = 'Finished piece — PAUSE is active. Press PLAY (or Spacebar) when ready for the next segment.';
        updateAllUI();
        syncExternalDisplays();
      } else {
        goTo(curIndex + 1, true);
      }
    };
  }

  // ---- Navigate Between Segments ----
  const goTo = (idx: number, autoStart = true) => {
    if (soundCheckActive) stopSoundCheck(false);
    if (curIndex === -1 && idx >= 0 && lobbyMusicPlaying) {
      void fadeOutLobbyMusic(2000);
    }
    const nextIdx = Math.max(opts.mode === 'concert' ? -1 : 0, Math.min(items.length, idx));
    const nextIt = items[nextIdx];
    const keepPrevVisual = Boolean(nextIt && nextIt.kind === 'pause' && hasHeldStageVisual);
    detachCurrentMedia(keepPrevVisual);

    curIndex = nextIdx;
    cardIndex = 0;
    pauseCueBanner = '';
    showSideCardLive = Boolean(nextIt?.showVideoSideCard);
    playing = false;

    if (nextIt?.kind === 'stop') {
      pauseCueBanner = `Concert Auto-Pause ("${nextIt.title}") — PAUSE is active automatically. Press PLAY (or Spacebar) whenever you are ready to continue.`;
    }

    mountSegmentStage();
    updateSideNotesContent();
    updateControlsInPlace();

    if (autoStart && curIndex >= 0 && curIndex < items.length && nextIt?.kind !== 'slide' && nextIt?.kind !== 'stop') {
      void smoothPlay();
    } else {
      syncExternalDisplays();
    }
  };

  // =========================================================================
  // PERSISTENT OPERATOR NOTES SIDEBAR (Mounted ONCE — zero replaceChildren on ticks!)
  // =========================================================================
  const sideTotalClockEl = el('span', { class: 'badge', style: 'background:#3e2719;color:#fdf7ea' }, `0:00 / ${fmtMinSec(totalShowSec)}`);
  const sideEtaTextEl = el('span', { style: 'display:inline-flex;align-items:center' });
  const sideEtaWrap = el(
    'div',
    {
      'data-est-finish': '1',
      style: 'background:#352418;border:1.5px solid #c99d52;border-radius:9px;padding:7px 11px;color:#f8dfa4;font-weight:700;font-size:0.94em;display:flex;align-items:center;justify-content:space-between',
    },
    sideEtaTextEl,
    el('span', { style: 'font-size:0.84em;color:#d6c4ae;font-weight:600' }, 'Operator only'),
  );
  const sideBannerEl = el('div', { class: 'whisper-banner', style: 'color:#231a14', hidden: true });
  const sideItemTitleEl = el('strong', { style: 'font-size:1.05em;overflow-wrap:anywhere' });
  const sideNotesBodyEl = el('div');
  const sideItemWrap = el('div', { class: 'col', style: 'gap:6px', hidden: true }, sideItemTitleEl, sideNotesBodyEl);
  const sideNextEl = el('div', { style: 'border-top:1px solid #4d3b2d;padding-top:10px;color:#d6c4ae', hidden: true });

  const jumpButtons: HTMLButtonElement[] = items.map((x, xi) =>
    el(
      'button',
      {
        type: 'button',
        class: 'concert-btn sm jump-btn',
        'data-jump-index': String(xi),
        'data-tip': `Jump immediately to "${x.title}".`,
        onclick: () => goTo(xi, true),
      },
      serialPlan.get(x.id)?.serialLabel || (x.kind === 'stop' ? 'PAUSE' : 'SLIDE'),
    ) as HTMLButtonElement,
  );
  const sideJumpWrap = el(
    'div',
    { class: 'col', style: 'gap:5px;border-top:1px solid #4d3b2d;padding-top:10px' },
    el('strong', { style: 'color:#e3b863;font-size:0.9em' }, 'Jump to Any Segment:'),
    el('div', { class: 'row', style: 'gap:6px' }, ...jumpButtons),
  );

  const sideNotesEl = el(
    'div',
    { class: 'card col stage-side-notes', style: 'background:#241913;color:#f7efe2;border-color:#c99d52;overflow-y:auto' },
    el(
      'div',
      { class: 'row-between' },
      el('strong', { style: 'color:#e3b863;font-size:1.05em' }, opts.mode === 'rehearsal' ? 'Rehearsal Helper' : 'Operator & Speaking Notes'),
      sideTotalClockEl,
    ),
    sideEtaWrap,
    sideBannerEl,
    sideItemWrap,
    sideNextEl,
    sideJumpWrap,
  );

  function updateSideNotesClocksOnly(): void {
    const elapsed = curIndex < 0 ? 0 : elapsedBefore(curIndex) + (mediaEl?.currentTime || 0);
    const totalTxt = `${fmtMinSec(elapsed)} / ${fmtMinSec(totalShowSec)}`;
    if (sideTotalClockEl.textContent !== totalTxt) sideTotalClockEl.textContent = totalTxt;

    const estFinish = formatEstimatedFinish(computeRemainingSec());
    sideEtaWrap.hidden = !estFinish;
    if (estFinish) {
      if (sideEtaTextEl.getAttribute('data-eta') !== estFinish) {
        sideEtaTextEl.setAttribute('data-eta', estFinish);
        sideEtaTextEl.replaceChildren(svgIcon('clock'), estFinish);
      }
    }

    sideBannerEl.hidden = !pauseCueBanner;
    if (pauseCueBanner && sideBannerEl.textContent !== pauseCueBanner) {
      sideBannerEl.textContent = pauseCueBanner;
    }
  }

  function updateSideNotesContent(): void {
    const it = items[curIndex];
    const nextIt = items[curIndex + 1];

    sideItemWrap.hidden = !it;
    if (it) {
      sideItemTitleEl.textContent = serialPlan.get(it.id)?.fileName || it.title;
      if (it.speakingNotes) {
        sideNotesBodyEl.style.cssText = 'background:#31231a;padding:12px;border-radius:10px;border-left:4px solid #e3b863;white-space:pre-wrap;color:#f7efe2';
        sideNotesBodyEl.textContent = it.speakingNotes;
      } else {
        sideNotesBodyEl.style.cssText = 'color:#bfa991';
        sideNotesBodyEl.textContent = it.kind === 'pause'
          ? `Quiet Pause (${it.pauseSeconds}s) — previous screen held cleanly for the audience.`
          : 'No private speaking notes on this segment.';
      }
    }

    sideNextEl.hidden = !nextIt;
    if (nextIt) {
      sideNextEl.textContent = `Up Next: ${nextIt.title}`;
    }

    for (let xi = 0; xi < jumpButtons.length; xi++) {
      jumpButtons[xi].classList.toggle('gold', xi === curIndex);
      jumpButtons[xi].setAttribute('aria-current', xi === curIndex ? 'step' : 'false');
    }

    updateSideNotesClocksOnly();
  }

  // =========================================================================
  // PERSISTENT TACTILE CONSOLE BAR (Mounted ONCE — zero replaceChildren on ticks!)
  // =========================================================================
  const btnPrev = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      'data-concert-prev-btn': '1',
      'data-tip': 'Jump back to the previous segment in the concert.',
      onclick: () => goTo(curIndex - 1, true),
    },
    '⏮ Previous',
  ) as HTMLButtonElement;

  const playLabelSpan = el('span', null, 'PLAY');
  const btnPlay = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn play concert-big-play',
      'data-concert-play-btn': '1',
      'aria-pressed': 'false',
      'data-tip': 'Start or resume playing the concert smoothly right from this spot (Spacebar).',
      onclick: pressPlay,
    },
    svgIcon('play'),
    playLabelSpan,
  ) as HTMLButtonElement;

  const pauseLabelSpan = el('span', null, 'PAUSED');
  const btnPause = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn pause concert-big-pause is-active',
      'data-concert-pause-btn': '1',
      'aria-pressed': 'true',
      'data-tip': 'The concert is currently paused. Click PLAY (or press Spacebar) whenever you are ready to continue.',
      onclick: pressPause,
    },
    svgIcon('pause'),
    pauseLabelSpan,
  ) as HTMLButtonElement;

  const btnBack5 = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      'data-concert-back5-btn': '1',
      'data-tip': 'Rewind 5 seconds and continue playing (handy if someone coughed or you want to replay a phrase).',
      onclick: rewind5AndResume,
    },
    '↺ Back 5s (R)',
  ) as HTMLButtonElement;

  const btnNext = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      'data-concert-next-btn': '1',
      'data-tip': 'Skip forward to the next segment in your program.',
      onclick: () => goTo(curIndex + 1, !waitBetween),
    },
    'Next ⏭',
  ) as HTMLButtonElement;

  const btnPrevCard = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      hidden: true,
      'data-tip': 'Show the previous Display Card for this piece.',
      onclick: () => stepCard(-1),
    },
    '◀ Card',
  ) as HTMLButtonElement;

  const btnNextCard = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      hidden: true,
      'data-tip': 'Advance to the next Display Card for this piece.',
      onclick: () => stepCard(1),
    },
    'Card ▶',
  ) as HTMLButtonElement;

  const clockEl = el('span', { class: 'concert-clock', 'data-concert-clock': '1', hidden: true }, '0:00 / 0:00');

  // Compact Tactile Master Volume Cluster (🔉 − | 🔊 80% Mute | 🔊 +) & Talk-Over Duck (20%)
  const btnVolDown = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn concert-vol-step',
      'data-concert-vol-down': '1',
      'aria-label': 'Volume down 5 percent',
      'data-tip': 'Lower master concert volume by 5% smoothly (keys − or Down Arrow).',
      onclick: () => stepVolume(-5),
    },
    '🔉 −',
  ) as HTMLButtonElement;

  const btnMute = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn concert-vol-readout',
      'data-concert-mute-btn': '1',
      'aria-pressed': 'false',
      'data-tip': 'Mute or unmute all concert sound immediately (key M). Current master level: 80%.',
      onclick: toggleMute,
    },
    '🔊 80%',
  ) as HTMLButtonElement;

  const btnVolUp = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn concert-vol-step',
      'data-concert-vol-up': '1',
      'aria-label': 'Volume up 5 percent',
      'data-tip': 'Raise master concert volume by 5% smoothly (keys + or Up Arrow).',
      onclick: () => stepVolume(5),
    },
    '🔊 +',
  ) as HTMLButtonElement;

  const volGroup = el(
    'div',
    { class: 'concert-vol-group', 'data-concert-volume-group': '1' },
    btnVolDown,
    btnMute,
    btnVolUp,
  );

  const btnDuck = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn duck',
      'data-concert-duck-btn': '1',
      'aria-pressed': 'false',
      'data-tip': 'Smoothly glide music down to 20% volume so you can speak into the microphone over the piece — click again (or press D) to glide smoothly back up.',
      onclick: toggleTalkDuck,
    },
    '🎙️ Talk Over (D)',
  ) as HTMLButtonElement;

  // Slim Clickable Seek Progress Bar along the top of the console bar
  const seekFillEl = el('div', { class: 'concert-seek-fill', 'data-concert-seek-fill': '1' });
  const seekTrackEl = el(
    'div',
    {
      class: 'concert-seek-track',
      'data-concert-seek-bar': '1',
      role: 'slider',
      tabindex: '0',
      'aria-label': 'Seek position in current piece',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': '0',
      'data-tip': 'Click anywhere on this timeline bar to jump smoothly to that spot in the current piece.',
    },
    seekFillEl,
  );
  const seekFromClientX = (clientX: number) => {
    const rect = seekTrackEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    seekToFraction((clientX - rect.left) / rect.width);
  };
  seekTrackEl.addEventListener('pointerdown', (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    seekFromClientX(ev.clientX);
    const onMove = (mv: PointerEvent) => seekFromClientX(mv.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
  seekTrackEl.addEventListener('keydown', (ev: KeyboardEvent) => {
    if (ev.key === 'ArrowRight') { ev.preventDefault(); ev.stopPropagation(); forward10AndKeep(); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); ev.stopPropagation(); rewind5AndResume(); }
  });
  const seekWrap = el('div', { class: 'concert-seek-wrap', hidden: true }, seekTrackEl);

  // Neatly tucked Stage Tools ▾ Popover (+10s, Restart 0:00, 4 Live Hall Notice Presets + Custom Notice + Clear)
  const btnFwd10 = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn sm',
      'data-concert-fwd10-btn': '1',
      'data-tip': 'Jump forward 10 seconds to skip long applause or quiet video intros (Shift+Right Arrow).',
      onclick: () => forward10AndKeep(),
    },
    '⏩ Forward +10s',
  ) as HTMLButtonElement;

  const btnRestartTrack = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn sm',
      'data-concert-restart-btn': '1',
      'data-tip': 'Restart the current piece cleanly from 0:00 and play immediately (Shift+R).',
      onclick: () => { restartTrackFromZero(); setStageToolsOpen(false); },
    },
    '⏮ Restart 0:00',
  ) as HTMLButtonElement;

  const noticePresetButtons: HTMLButtonElement[] = HALL_NOTICE_PRESETS.map((preset) =>
    el(
      'button',
      {
        type: 'button',
        class: 'concert-btn sm concert-notice-preset-btn',
        'data-concert-notice-preset': preset.text,
        'aria-pressed': 'false',
        'data-tip': `Toggle "${preset.text}" live across the projector and all audience phones without pausing the music.`,
        onclick: () => setHallNotice(hallNoticeText === preset.text ? '' : preset.text),
      },
      preset.label,
    ) as HTMLButtonElement,
  );

  const customNoticeInput = el('input', {
    type: 'text',
    class: 'concert-notice-input',
    maxlength: '120',
    placeholder: 'Custom 1-line hall notice…',
    'aria-label': 'Custom Live Hall Notice text',
    'data-concert-notice-input': '1',
    'data-tip': 'Type any short hall announcement (up to 120 characters) to display across the projector and all audience phones.',
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        setHallNotice(customNoticeInput.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setStageToolsOpen(false);
      }
    },
  }) as HTMLInputElement;

  const btnSendCustomNotice = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn sm gold',
      'data-concert-notice-send': '1',
      'data-tip': 'Show your custom hall notice immediately across the projector and all audience phones.',
      onclick: () => setHallNotice(customNoticeInput.value),
    },
    'Show',
  ) as HTMLButtonElement;

  const btnClearNoticePop = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn sm',
      'data-concert-notice-clear': '1',
      'data-tip': 'Clear the active Live Hall Notice from the projector and all audience phones.',
      onclick: () => setHallNotice(''),
    },
    '✕ Clear Active Notice',
  ) as HTMLButtonElement;

  const stageToolsPop = el(
    'div',
    { class: 'concert-tools-pop', 'data-concert-tools-pop': '1', hidden: true },
    el('div', { class: 'concert-tools-heading' }, 'Seek & Track Jump'),
    el('div', { class: 'concert-tools-grid2' }, btnFwd10, btnRestartTrack),
    el('div', { class: 'concert-tools-heading' }, 'Live Hall Notice (Projector & Audience)'),
    el('div', { class: 'concert-tools-grid2' }, ...noticePresetButtons),
    el('div', { class: 'concert-tools-custom-row' }, customNoticeInput, btnSendCustomNotice),
    btnClearNoticePop,
  );

  const btnStageTools = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      'data-concert-tools-btn': '1',
      'aria-expanded': 'false',
      'data-tip': 'Open Stage Tools: Forward +10s, Restart Piece (0:00), and 1-tap Live Hall Notices for the projector & audience phones.',
      onclick: () => setStageToolsOpen(!stageToolsOpen),
    },
    'Stage Tools ▾',
  ) as HTMLButtonElement;

  const stageToolsWrap = el('div', { class: 'concert-tools-wrap' }, btnStageTools, stageToolsPop);

  const onDocPointerDown = (ev: PointerEvent) => {
    if (!stageToolsOpen) return;
    if (stageToolsWrap.contains(ev.target as Node)) return;
    setStageToolsOpen(false);
  };
  document.addEventListener('pointerdown', onDocPointerDown);

  function updateToolsPopoverState(): void {
    const hasMedia = Boolean(mediaEl);
    btnFwd10.disabled = !hasMedia;
    btnRestartTrack.disabled = !hasMedia;
    btnClearNoticePop.hidden = !hallNoticeText;
    for (const b of noticePresetButtons) {
      const txt = b.getAttribute('data-concert-notice-preset') || '';
      const active = Boolean(txt && txt === hallNoticeText);
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    }
  }

  const waitCheckbox = el('input', {
    type: 'checkbox',
    checked: waitBetween,
    onchange: (e: Event) => {
      waitBetween = (e.target as HTMLInputElement).checked;
      syncExternalDisplays();
    },
  }) as HTMLInputElement;
  const waitLabel = el(
    'label',
    {
      class: 'concert-toggle-label',
      'data-tip': 'When checked, Concert Mode automatically pauses after EVERY single piece and waits for PLAY or Spacebar.',
    },
    waitCheckbox,
    'Wait after each piece',
  );

  const btnTitleBar = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      hidden: true,
      'data-concert-titlebar-btn': '1',
      'data-tip': 'Show or hide the slim segment name & composer bar above the playing video without interrupting playback.',
      onclick: () => {
        showVideoTitleBar = !showVideoTitleBar;
        updateVideoTitleBar();
        updateControlsInPlace();
        syncExternalDisplays();
      },
    },
    'Title Bar: On',
  ) as HTMLButtonElement;

  const btnSideCard = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      hidden: true,
      'data-concert-sidecard-btn': '1',
      'aria-expanded': 'true',
      'aria-pressed': 'true',
      'data-tip': 'Slide the right-hand video side-card slideshow cleanly in or out from the bottom bar without covering the video or interrupting playback (key C).',
      onclick: toggleVideoSideCardLive,
    },
    'Side Card: On (C)',
  ) as HTMLButtonElement;

  const btnBlackout = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn blackout',
      'data-concert-blackout-btn': '1',
      'aria-pressed': 'false',
      'data-tip': 'Fade the audience screen to pure pitch-black while audio keeps playing seamlessly underneath — click again (or press B) to lift the curtain.',
      onclick: toggleBlackout,
    },
    '■ Black Screen (B)',
  ) as HTMLButtonElement;

  const btnFullScreen = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn fullscreen',
      'data-concert-fullscreen-btn': '1',
      'data-toggle-fullstage': '1',
      'aria-pressed': 'false',
      'data-tip': 'Enter full screen and hide the Operator Notes sidebar without interrupting playback (key F).',
      onclick: toggleFullScreen,
    },
    '⤢ Full Screen (F)',
  ) as HTMLButtonElement;

  const btnRemote = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      hidden: opts.mode !== 'concert',
      'data-concert-audience-qr-btn': '1',
      'data-concert-relay-btn': '1',
      'data-tip': 'Projector-safe! Open ONLY the Audience Live Concert Cards QR & Guest Access Code (zero Dad PIN ever shown!).',
      onclick: () => ctx.openAudienceQrModal({
        onPrepared: (prep) => {
          lobbyPreparedQr = prep;
          if (!cleanedUp && ctx.loaded && relayStatus.state !== 'connected') {
            void ctx.bridge.connectRelayHost(dir, ctx.loaded.project).then((st) => {
              if (cleanedUp) return;
              relayStatus = st;
              updateRelayHeaderPill();
              updateControlsInPlace();
              syncExternalDisplays();
            }).catch(() => {});
          }
        },
      }),
    },
    'Audience QR',
  ) as HTMLButtonElement;

  const btnDadRemote = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn',
      hidden: opts.mode !== 'concert',
      'data-concert-operator-qr-btn': '1',
      'data-tip': 'Private! Open Dad’s Operator Phone Remote QR & 6-digit PIN (opens behind a projector-safety privacy curtain until you click Reveal).',
      onclick: () => ctx.openOperatorRemoteModal({
        onPrepared: (prep) => {
          lobbyPreparedQr = prep;
          if (!cleanedUp && ctx.loaded && relayStatus.state !== 'connected') {
            void ctx.bridge.connectRelayHost(dir, ctx.loaded.project).then((st) => {
              if (cleanedUp) return;
              relayStatus = st;
              updateRelayHeaderPill();
              updateControlsInPlace();
              syncExternalDisplays();
            }).catch(() => {});
          }
        },
      }),
    },
    'Dad Remote',
  ) as HTMLButtonElement;

  const btnEditSeg = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn gold',
      hidden: opts.mode !== 'rehearsal',
      'data-tip': 'Exit Rehearsal and jump straight to editing this exact segment.',
      onclick: () => {
        const it = items[curIndex];
        cleanup();
        opts.onClose(it?.id);
      },
    },
    '✎ Edit This Segment',
  ) as HTMLButtonElement;

  const btnExit = el(
    'button',
    {
      type: 'button',
      class: 'concert-btn exit',
      'data-concert-exit-btn': '1',
      'data-tip': opts.mode === 'rehearsal'
        ? 'Leave Rehearsal Mode and return safely to the main Program Builder workspace (key Escape).'
        : 'Leave Concert Mode and return safely to the main Program Builder workspace (key Escape when not in Full Screen).',
      onclick: () => { cleanup(); opts.onClose(); },
    },
    opts.mode === 'rehearsal' ? 'Exit Rehearsal' : 'Exit Concert',
  ) as HTMLButtonElement;

  const controlBar = el(
    'div',
    { class: 'concert-controls' },
    seekWrap,
    el(
      'div',
      { class: 'concert-controls-rows' },
      el('div', { class: 'concert-btn-group' }, btnPrev, btnPlay, btnPause, btnBack5, btnNext, btnPrevCard, btnNextCard, clockEl, volGroup, btnDuck),
      el('div', { class: 'concert-btn-group' }, waitLabel, btnTitleBar, btnSideCard, btnBlackout, btnFullScreen, stageToolsWrap, btnRemote, btnDadRemote, btnEditSeg, btnExit),
    ),
  );

  function updateClockInPlace(): void {
    const it = items[curIndex];
    const curElapsed = mediaEl?.currentTime || 0;
    const curDur =
      (mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? mediaEl.duration : 0) ||
      (it ? loaded.built[it.id]?.durationSec || 0 : 0);
    clockEl.hidden = !(curDur > 0);
    seekWrap.hidden = !(curDur > 0 && Boolean(mediaEl));
    if (curDur > 0) {
      const nextText = `${fmtMinSec(curElapsed)} / ${fmtMinSec(curDur)}`;
      if (clockEl.textContent !== nextText) clockEl.textContent = nextText;
      const pct = Math.max(0, Math.min(100, (curElapsed / curDur) * 100));
      seekFillEl.style.width = `${pct.toFixed(1)}%`;
      seekTrackEl.setAttribute('aria-valuenow', String(Math.round(pct)));
    }
  }

  function setButtonTipAndText(btn: HTMLButtonElement, text: string | null, tip: string): void {
    if (text !== null && btn.textContent !== text) btn.textContent = text;
    if (btn.getAttribute('data-tip') !== tip) {
      btn.setAttribute('data-tip', tip);
      refreshTooltipForElement(btn);
    }
  }

  function updateControlsInPlace(): void {
    const it = items[curIndex];
    const hasManualCards = Boolean(it?.kind === 'mp3' && (it.displayCards?.length || 0) > 1 && it.cardAdvanceMode === 'manual');
    const isPausedState = !playing || isAutoPausedSegment();
    const isAutoStop = it?.kind === 'stop';

    // PLAY button
    btnPlay.classList.toggle('is-active', !isPausedState);
    btnPlay.setAttribute('aria-pressed', String(!isPausedState));
    const wantPlayLabel = isAutoStop ? 'CONTINUE' : 'PLAY';
    if (playLabelSpan.textContent !== wantPlayLabel) playLabelSpan.textContent = wantPlayLabel;
    btnPrev.textContent = fullScreenMode ? '⏮ Prev' : '⏮ Previous';
    btnBack5.textContent = fullScreenMode ? '↺ -5s (R)' : '↺ Back 5s (R)';
    const playTip = isAutoStop
      ? 'Continue past this Concert Auto-Pause and start playing the next segment right away (Spacebar).'
      : curIndex === -1
        ? 'Start playing Segment 01 of the concert (Spacebar).'
        : 'Resume playing the current audio or video right from where it paused (Spacebar).';
    setButtonTipAndText(btnPlay, null, playTip);

    // PAUSE button
    btnPause.classList.toggle('is-active', isPausedState);
    btnPause.setAttribute('aria-pressed', String(isPausedState));
    const wantPauseLabel = isPausedState ? 'PAUSED' : 'PAUSE';
    if (pauseLabelSpan.textContent !== wantPauseLabel) pauseLabelSpan.textContent = wantPauseLabel;
    const pauseTip = isPausedState
      ? 'The concert is currently paused. Click PLAY (or press Spacebar) whenever you are ready to continue.'
      : 'Temporarily pause the playing audio or video right here — click PLAY anytime to continue smoothly from this exact spot.';
    setButtonTipAndText(btnPause, null, pauseTip);

    // Optional manual cards
    btnPrevCard.hidden = !hasManualCards;
    btnNextCard.hidden = !hasManualCards;

    // Optional video title bar & side card toggles (stay cleanly in bottom bar in BOTH Normal & Full Screen — zero pixels over the video!)
    btnTitleBar.hidden = !(it?.kind === 'mp4');
    if (!btnTitleBar.hidden) {
      btnTitleBar.classList.toggle('is-active', showVideoTitleBar);
      btnTitleBar.setAttribute('aria-pressed', String(showVideoTitleBar));
      setButtonTipAndText(
        btnTitleBar,
        showVideoTitleBar ? 'Title Bar: On' : 'Title Bar: Off',
        'Show or hide the slim segment name & composer bar above the playing video without interrupting playback.',
      );
    }

    const hasSideCards = Boolean(it?.kind === 'mp4' && activeVideoSideCards.length > 0 && videoSplitEl);
    btnSideCard.hidden = !hasSideCards;
    if (!btnSideCard.hidden) {
      btnSideCard.classList.toggle('is-active', showSideCardLive);
      btnSideCard.setAttribute('aria-expanded', String(showSideCardLive));
      btnSideCard.setAttribute('aria-pressed', String(showSideCardLive));
      setButtonTipAndText(
        btnSideCard,
        showSideCardLive ? 'Side Card: On (C)' : 'Side Card: Off (C)',
        showSideCardLive
          ? 'Hide the right-hand video side-card slideshow so the video fills the full width — audio and video keep playing seamlessly (key C).'
          : 'Slide the right-hand video side-card slideshow smoothly back into view without interrupting playback (key C).',
      );
    }

    // Secondary operator-only widgets stay cleanly out of the way in Full Screen
    waitLabel.hidden = fullScreenMode;
    waitCheckbox.checked = waitBetween;

    // Core Black Screen button — ALWAYS VISIBLE in Normal AND Full Screen!
    btnBlackout.hidden = false;
    btnBlackout.classList.toggle('is-active', blackout);
    btnBlackout.setAttribute('aria-pressed', String(blackout));
    setButtonTipAndText(
      btnBlackout,
      blackout ? '☀ Restore Screen (B)' : '■ Black Screen (B)',
      blackout
        ? 'Lift the black screen curtain seamlessly — playback continues underneath without pausing (key B).'
        : 'Fade the audience screen to pure pitch-black while audio keeps playing seamlessly underneath (key B).',
    );

    // Core Full Screen button — ALWAYS VISIBLE in Normal AND Full Screen!
    btnFullScreen.hidden = false;
    btnFullScreen.classList.toggle('is-active', fullScreenMode);
    btnFullScreen.setAttribute('aria-pressed', String(fullScreenMode));
    setButtonTipAndText(
      btnFullScreen,
      fullScreenMode ? '⤡ Exit Full Screen' : '⤢ Full Screen (F)',
      fullScreenMode
        ? 'Exit full screen and restore your Operator Notes sidebar without interrupting playback (or press Escape once).'
        : 'Enter full screen and hide the Operator Notes sidebar without interrupting playback (key F).',
    );

    // Projector-Safe Audience QR button + Separate Private Dad Remote button
    btnRemote.hidden = !(opts.mode === 'concert' && !fullScreenMode);
    if (!btnRemote.hidden) {
      const connected = relayStatus.state === 'connected';
      const remLabel = connected
        ? `Audience QR (${relayStatus.audienceCount}/${relayStatus.maxAudience})`
        : relayStatus.state === 'reconnecting'
          ? 'Audience QR (Reconnecting…)'
          : 'Audience QR';
      btnRemote.classList.toggle('is-active', connected);
      setButtonTipAndText(
        btnRemote,
        remLabel,
        'Projector-safe! Open ONLY the Audience Live Concert Cards QR & Guest Access Code (copy PNG for WhatsApp or show on screen — zero Dad PIN!).',
      );
    }
    btnDadRemote.hidden = !(opts.mode === 'concert' && !fullScreenMode);
    if (!btnDadRemote.hidden) {
      const hasOp = relayStatus.operatorCount > 0;
      btnDadRemote.classList.toggle('is-active', hasOp);
      setButtonTipAndText(
        btnDadRemote,
        hasOp ? 'Dad Remote ✓' : 'Dad Remote',
        'Private! Open Dad’s Operator Phone Remote QR & 6-digit PIN (opens behind a projector-safety curtain until you click Reveal).',
      );
    }

    // Rehearsal Edit button
    btnEditSeg.hidden = !(opts.mode === 'rehearsal' && Boolean(it));

    // Master Volume Cluster & Talk-Over Duck (20%)
    btnMute.classList.toggle('is-muted', masterMuted);
    btnMute.setAttribute('aria-pressed', String(masterMuted));
    setButtonTipAndText(
      btnMute,
      masterMuted ? '🔇 MUTED' : `🔊 ${masterVolumePct}%`,
      masterMuted
        ? `All concert sound is currently MUTED — click (or press M) to restore volume to ${masterVolumePct}%.`
        : `Mute all concert sound immediately (key M). Current master level: ${masterVolumePct}%.`,
    );
    btnVolDown.disabled = !masterMuted && masterVolumePct <= 0;
    btnVolUp.disabled = !masterMuted && masterVolumePct >= 100;

    btnDuck.classList.toggle('is-ducked', talkDuckActive);
    btnDuck.setAttribute('aria-pressed', String(talkDuckActive));
    setButtonTipAndText(
      btnDuck,
      talkDuckActive
        ? (fullScreenMode ? '🎙️ 20%' : '🎙️ Talking (20%)')
        : (fullScreenMode ? '🎙️ Talk (D)' : '🎙️ Talk Over (D)'),
      talkDuckActive
        ? 'Music is softly ducked to 20% for speaking — click again (or press D) to glide smoothly back to full volume.'
        : 'Smoothly glide music down to 20% volume so you can speak into the microphone over the piece — click again (or press D) to glide smoothly back up.',
    );

    btnStageTools.classList.toggle('is-active', stageToolsOpen || Boolean(hallNoticeText));
    setButtonTipAndText(
      btnStageTools,
      hallNoticeText
        ? (fullScreenMode ? 'Tools • Notice ▾' : 'Stage Tools • Notice ▾')
        : (fullScreenMode ? 'Tools ▾' : 'Stage Tools ▾'),
      hallNoticeText
        ? `Live Hall Notice active ("${hallNoticeText}") — click to clear or open Seek (+10s / Restart) tools.`
        : 'Open Stage Tools: Forward +10s, Restart Piece (0:00), and 1-tap Live Hall Notices for the projector & audience phones.',
    );
    updateToolsPopoverState();

    updateClockInPlace();
  }

  function updateAllUI(): void {
    updateControlsInPlace();
    updateSideNotesClocksOnly();
  }

  // ---- External Displays (Phone Remote & Dual-Screen Projector) ----
  function syncExternalDisplays(): void {
    const it = items[curIndex];
    const nextIt = items[curIndex + 1];
    const spec = it ? serialPlan.get(it.id) : undefined;
    const elapsed = mediaEl?.currentTime || 0;
    const dur =
      (mediaEl && Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? mediaEl.duration : 0) ||
      (it ? loaded.built[it.id]?.durationSec || 0 : 0);

    // Sync Cloud Concert Relay (Dad's Operator Remote + Audience Live Concert Cards — ZERO video/audio!)
    const remSec = computeRemainingSec();
    const estFinish = formatEstimatedFinish(remSec);
    if (opts.mode === 'concert' && (relayStatus.state === 'connected' || relayStatus.state === 'connecting' || relayStatus.state === 'reconnecting')) {
      const assetMap = project.relayRoom?.uploadedAssets || {};
      const coverHash = project.notes?.coverImageFile ? assetMap[`notes_images/${project.notes.coverImageFile}`] : undefined;
      const sideCards = getRenderableSideCards(it);
      const hasManualCards = Boolean(it?.kind === 'mp3' && (it.displayCards?.length || 0) > 1 && it.cardAdvanceMode === 'manual');
      const audioCards = it?.kind === 'mp3' && supportsOnScreenDisplayCards(it)
        ? (it.displayCards || []).filter((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile))
        : [];
      let activeAudioCardIdx = cardIndex;
      if (it?.kind === 'mp3' && audioCards.length > 1 && it.cardAdvanceMode !== 'manual' && dur > 0) {
        const sched = computeCardSlideSchedule(audioCards, dur, it.cardAdvanceMode === 'timed' ? 'timed' : 'auto');
        const found = sched.findIndex((s, i) => elapsed >= s.startSec && (i === sched.length - 1 || elapsed < sched[i + 1].startSec));
        if (found >= 0) activeAudioCardIdx = found;
      }

      let pub: NonNullable<typeof lastPublicRelayStage>;
      if (curIndex === -1) {
        pub = {
          stageMode: 'lobby',
          kicker: 'Welcome to Tonight’s Program',
          serialLabel: 'LOBBY',
          itemTitle: project.title,
          artist: '',
          slideSubtitle: project.notes?.subtitle || 'Program begins shortly — please take your seats',
          coverAssetHash: coverHash,
          card: null,
        };
      } else if (curIndex >= items.length) {
        pub = {
          stageMode: 'curtain',
          kicker: 'Thank You for Attending',
          serialLabel: 'END',
          itemTitle: project.title,
          artist: '',
          slideSubtitle: ctx.settings.nextProgramTeaser || 'We hope you enjoyed this evening of music.',
          card: null,
        };
      } else if (it?.kind === 'pause') {
        // Quiet Pause: retain the exact previous Concert Card / visual cleanly for the audience!
        pub = lastPublicRelayStage || {
          stageMode: 'lobby',
          kicker: project.title,
          serialLabel: '',
          itemTitle: project.title,
          artist: '',
          slideSubtitle: project.notes?.subtitle || '',
          coverAssetHash: coverHash,
          card: null,
        };
      } else if (it?.kind === 'stop') {
        pub = {
          stageMode: 'slide',
          kicker: 'Brief Pause',
          serialLabel: 'PAUSE',
          itemTitle: it.slideSubtitle?.trim() || project.title,
          artist: '',
          slideSubtitle: 'Program will resume shortly',
          card: null,
        };
      } else if (it?.kind === 'slide') {
        pub = {
          stageMode: 'slide',
          kicker: 'Intermission / Live Talk',
          serialLabel: 'SLIDE',
          itemTitle: it.title,
          artist: '',
          slideSubtitle: it.slideSubtitle || '',
          card: null,
        };
      } else if (it && it.kind === 'mp3' && audioCards.length > 0) {
        const c = audioCards[Math.max(0, Math.min(audioCards.length - 1, activeAudioCardIdx))];
        pub = {
          stageMode: 'card',
          kicker: `${spec?.serialLabel || ''} · ${project.title}`,
          serialLabel: spec?.serialLabel || '',
          itemTitle: it.title,
          artist: it.artist || '',
          slideSubtitle: '',
          card: {
            theme: c.theme,
            layout: c.layout,
            headline: c.headline || it.title,
            bodyHtml: c.bodyHtml || '',
            ...(c.imageFile && assetMap[`card_images/${c.imageFile}`] ? { imageAssetHash: assetMap[`card_images/${c.imageFile}`] } : {}),
            ...(c.imageCaption ? { imageCaption: c.imageCaption } : {}),
            slideIndex: Math.max(0, Math.min(audioCards.length - 1, activeAudioCardIdx)),
            slideTotal: audioCards.length,
          },
        };
      } else if (it && it.kind === 'mp4' && sideCards.length > 0 && showSideCardLive) {
        const c = sideCards[Math.max(0, Math.min(sideCards.length - 1, videoSideCardIdx))];
        pub = {
          stageMode: 'card',
          kicker: `${spec?.serialLabel || ''} · ${project.title}`,
          serialLabel: spec?.serialLabel || '',
          itemTitle: it.title,
          artist: it.artist || '',
          slideSubtitle: '',
          card: {
            theme: c.theme,
            layout: c.layout,
            headline: c.headline || it.title,
            bodyHtml: c.bodyHtml || '',
            ...(c.imageFile && assetMap[`card_images/${c.imageFile}`] ? { imageAssetHash: assetMap[`card_images/${c.imageFile}`] } : {}),
            ...(c.imageCaption ? { imageCaption: c.imageCaption } : {}),
            slideIndex: Math.max(0, Math.min(sideCards.length - 1, videoSideCardIdx)),
            slideTotal: sideCards.length,
            isSideCard: true,
          },
        };
      } else {
        pub = {
          stageMode: 'title',
          kicker: `${spec?.serialLabel || ''} · ${project.title}`,
          serialLabel: spec?.serialLabel || '',
          itemTitle: it?.title || project.title,
          artist: it?.artist || '',
          slideSubtitle: '',
          card: null,
        };
      }
      if (it?.kind !== 'pause') lastPublicRelayStage = pub;

      void ctx.bridge.pushRelayLiveState({
        stateSeq: ++relayStateSeq,
        stageMode: pub.stageMode,
        blackout,
        kicker: pub.kicker,
        serialLabel: pub.serialLabel,
        itemTitle: pub.itemTitle,
        artist: pub.artist,
        slideSubtitle: pub.slideSubtitle,
        coverAssetHash: pub.coverAssetHash,
        card: pub.card,
        currentIndex: curIndex,
        totalItems: items.length,
        playing,
        isAutoPaused: isAutoPausedSegment(),
        fullScreen: fullScreenMode,
        showVideoTitleBar,
        isVideo: it?.kind === 'mp4',
        hasVideoSideCards: sideCards.length > 0,
        showSideCard: showSideCardLive,
        hasManualCards,
        cardIndex,
        cardTotal: it?.displayCards?.length || 0,
        waitBetween,
        soundCheckActive,
        hasLobbyMusic: Boolean(project.lobbyMusicFile),
        lobbyMusicPlaying,
        elapsedSec: elapsed,
        durationSec: dur,
        totalElapsedSec: curIndex < 0 ? 0 : elapsedBefore(curIndex) + elapsed,
        totalShowSec,
        remainingSec: remSec,
        estimatedFinishLabel: estFinish,
        speakingNotes: it?.speakingNotes || '',
        nextItemTitle: nextIt?.title || '',
        pauseCueBanner,
        volumePct: masterVolumePct,
        muted: masterMuted,
        ducked: talkDuckActive,
        hallNotice: hallNoticeText,
        segments: items.map((seg, si) => ({
          index: si,
          serial: serialPlan.get(seg.id)?.serialLabel || (seg.kind === 'stop' ? 'PAUSE' : 'SLIDE'),
          title: seg.title,
          kind: seg.kind,
        })),
      });
    }

    // Sync Dual-Screen Projector Window if active (blackout & hallNotice are independent persistent layers!)
    if (!dualScreenActive) return;
    if (soundCheckActive) {
      void ctx.bridge.sendStageState({
        mode: 'sound-check',
        blackout,
        hallNotice: hallNoticeText,
        title: 'Testing Hall Speakers & Projector Framing',
        subtitle: 'Confirm all 4 golden corners are visible and the concert chime fills the hall.',
      });
    } else if (curIndex === -1) {
      const cov = project.notes?.coverImageFile ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/notes_images/${project.notes.coverImageFile}`) : '';
      void ctx.bridge.sendStageState({
        mode: 'lobby',
        blackout,
        hallNotice: hallNoticeText,
        kicker: 'Welcome to Tonight’s Program',
        title: project.title,
        subtitle: project.notes?.subtitle || 'Program begins shortly — please take your seats',
        meta: [
          project.eventDate ? formatFriendlyDate(project.eventDate) : '',
          project.venue || '',
          project.notes?.presenterName ? `Presented by ${project.notes.presenterName}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        imageUrl: cov,
        lobbyAudienceQr: showLobbyAudienceQr && lobbyPreparedQr
          ? { audienceQrSvg: lobbyPreparedQr.audienceQrSvg, guestCode: lobbyPreparedQr.guestCode }
          : null,
      });
    } else if (curIndex >= items.length) {
      void ctx.bridge.sendStageState({
        mode: 'curtain',
        blackout,
        hallNotice: hallNoticeText,
        kicker: 'Thank You for Attending',
        title: project.title,
        subtitle: ctx.settings.nextProgramTeaser || 'We hope you enjoyed this evening of music.',
        meta: project.notes?.presenterName ? `Presented by ${project.notes.presenterName}` : '',
      });
    } else if (it?.kind === 'pause') {
      // Quiet Pause (todo.md #50): hold the previous segment visual silently on projector too!
      void ctx.bridge.sendStageState({ mode: 'hold', blackout, hallNotice: hallNoticeText });
    } else if (it?.kind === 'stop') {
      void ctx.bridge.sendStageState({
        mode: 'slide',
        blackout,
        hallNotice: hallNoticeText,
        kicker: 'Brief Pause',
        title: it.slideSubtitle?.trim() || project.title,
        subtitle: 'Program will resume shortly',
      });
    } else if (it?.kind === 'slide') {
      void ctx.bridge.sendStageState({ mode: 'slide', blackout, hallNotice: hallNoticeText, kicker: 'Intermission / Live Talk', title: it.title, subtitle: it.slideSubtitle || '' });
    } else if (it && loaded.built[it.id]) {
      const b = loaded.built[it.id];
      const isBakedVid = /\.mp4$/i.test(b.diskFile);
      const useLiveManualCards = it.kind === 'mp3' && (it.displayCards?.length || 0) > 0 && it.cardAdvanceMode === 'manual' && b.rawFile;
      if (useLiveManualCards) {
        void ctx.bridge.sendStageState({ mode: 'card-html', blackout, hallNotice: hallNoticeText, html: buildCardHtml(it, cardIndex, false) });
      } else if (isBakedVid) {
        const sideCards = getRenderableSideCards(it);
        const useRaw = it.kind === 'mp4' && sideCards.length > 0 && b.rawFile;
        const vUrl = useRaw
          ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/raw_outputs/${b.rawFile}`)
          : ctx.bridge.getProjectMediaUrl(dir, b.diskFile);
        void ctx.bridge.sendStageState({
          mode: 'video',
          blackout,
          hallNotice: hallNoticeText,
          videoUrl: vUrl,
          playing,
          timeSec: elapsed,
          showSideCard: sideCards.length > 0 ? showSideCardLive : false,
          sideCardHtml: sideCards.length > 0 ? buildSideCardHtmlFromList(it, sideCards, videoSideCardIdx) : '',
          videoTitleBar: it.kind === 'mp4' && showVideoTitleBar
            ? { serial: spec?.serialLabel || '', title: it.title, artist: it.artist || '' }
            : null,
        });
      } else {
        void ctx.bridge.sendStageState({
          mode: 'mp3-title',
          blackout,
          hallNotice: hallNoticeText,
          kicker: `${spec?.serialLabel || ''} · ${project.title}`,
          title: it.title,
          subtitle: it.artist || '',
        });
      }
    }
  }

  // ---- Keyboard & USB Slide Clicker Bindings ----
  const onKeyDown = (e: KeyboardEvent) => {
    // When a modal (e.g. Live Relay QRs) is open above Concert Mode, let the modal own Escape & all keys!
    if (hasOpenModal()) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'Escape') {
      e.preventDefault();
      if (stageToolsOpen) {
        setStageToolsOpen(false);
        return;
      }
      // Pressing Esc while in Full Screen cleanly exits Full Screen without kicking you out of Concert Mode!
      if (fullScreenMode) {
        setFullScreen(false);
        return;
      }
      cleanup();
      opts.onClose();
      return;
    }
    if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); togglePlayPause(); return; }
    if (e.key === 'ArrowRight' && e.shiftKey) { e.preventDefault(); forward10AndKeep(); return; }
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); goTo(curIndex + 1, !waitBetween); return; }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); goTo(curIndex - 1, true); return; }
    if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') { e.preventDefault(); stepVolume(5); return; }
    if (e.key === '-' || e.key === '_' || e.key === 'ArrowDown') { e.preventDefault(); stepVolume(-5); return; }
    if (e.key.toLowerCase() === 'm') { e.preventDefault(); toggleMute(); return; }
    if (e.key.toLowerCase() === 'd') { e.preventDefault(); toggleTalkDuck(); return; }
    if (e.key.toLowerCase() === 'r' && e.shiftKey) { e.preventDefault(); restartTrackFromZero(); return; }
    if (e.key.toLowerCase() === 'r') { e.preventDefault(); rewind5AndResume(); return; }
    if (e.key.toLowerCase() === 'b') { e.preventDefault(); toggleBlackout(); return; }
    if (e.key.toLowerCase() === 'f') { e.preventDefault(); toggleFullScreen(); return; }
    if (e.key.toLowerCase() === 'c') {
      e.preventDefault();
      toggleVideoSideCardLive();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  const relayHeaderPill = el('span', {
    class: 'saved-pill',
    'data-concert-relay-pill': '1',
    hidden: true,
    'data-tip': 'Live connection health to your Google Cloud Concert Relay server (concert playback stays 100% local even if mobile signal drops).',
  });

  const updateRelayHeaderPill = () => {
    if (opts.mode !== 'concert' || relayStatus.state === 'disconnected') {
      relayHeaderPill.hidden = true;
      return;
    }
    relayHeaderPill.hidden = false;
    if (relayStatus.state === 'connected') {
      relayHeaderPill.textContent = `Relay Live ✓ · ${relayStatus.audienceCount}/${relayStatus.maxAudience} guests`;
    } else if (relayStatus.state === 'reconnecting') {
      relayHeaderPill.textContent = 'SIM Reconnecting… (Local playback safe)';
    } else if (relayStatus.state === 'connecting') {
      relayHeaderPill.textContent = 'Relay Connecting…';
    } else {
      relayHeaderPill.textContent = 'Relay Offline (Local playback safe)';
    }
  };

  if (opts.mode === 'concert') {
    offRelayStatus = ctx.bridge.onRelayStatus((st) => {
      if (cleanedUp) return;
      relayStatus = st;
      updateRelayHeaderPill();
      updateControlsInPlace();
      if (st.state === 'connected') syncExternalDisplays();
    });

    offRelayCmd = ctx.bridge.onRelayCommand((cmd) => {
      if (cleanedUp) return;
      const a = cmd.action;
      if (a === 'play') pressPlay();
      else if (a === 'pause') pressPause();
      else if (a === 'toggle') togglePlayPause();
      else if (a === 'back5') rewind5AndResume();
      else if (a === 'fwd10') forward10AndKeep();
      else if (a === 'restart') restartTrackFromZero();
      else if (a === 'volUp') stepVolume(5);
      else if (a === 'volDown') stepVolume(-5);
      else if (a === 'mute') toggleMute();
      else if (a === 'duck') toggleTalkDuck();
      else if (a === 'notice') setHallNotice(cmd.noticeText || '');
      else if (a === 'next') goTo(curIndex + 1, !waitBetween);
      else if (a === 'prev') goTo(curIndex - 1, true);
      else if (a === 'nextCard') stepCard(1);
      else if (a === 'prevCard') stepCard(-1);
      else if (a === 'blackout') toggleBlackout();
      else if (a === 'fullscreen') toggleFullScreen();
      else if (a === 'titleBar') {
        showVideoTitleBar = !showVideoTitleBar;
        updateVideoTitleBar();
        updateControlsInPlace();
      } else if (a === 'sideCard') {
        toggleVideoSideCardLive();
      } else if (a === 'waitBetween') {
        waitBetween = !waitBetween;
        waitCheckbox.checked = waitBetween;
      } else if (a === 'jump' && Number.isInteger(cmd.index)) {
        goTo(Number(cmd.index), true);
      } else if (a === 'soundCheck') {
        if (soundCheckActive) stopSoundCheck(true);
        else startSoundCheck();
      } else if (a === 'lobbyMusic') {
        if (lobbyMusicPlaying) void fadeOutLobbyMusic(400).then(() => { if (curIndex === -1) renderLobbyStageContent(); syncExternalDisplays(); });
        else startLobbyMusic();
      } else if (a === 'exit') {
        if (cmd.cmdId) void ctx.bridge.ackRelayCommand(cmd.cmdId, true);
        cleanup();
        opts.onClose();
        return;
      }
      if (cmd.cmdId) void ctx.bridge.ackRelayCommand(cmd.cmdId, true);
      syncExternalDisplays();
    });

    // Quietly connect to the Cloud Relay in the background if configured (never delays or blocks offline Concert Mode!)
    void ctx.bridge.connectRelayHost(dir, project).then((st) => {
      if (cleanedUp) return;
      relayStatus = st;
      updateRelayHeaderPill();
      updateControlsInPlace();
      syncExternalDisplays();
    }).catch(() => {});
  }

  // ---- Stage Header ----
  const getHeaderTitle = () =>
    `${
      opts.mode === 'rehearsal'
        ? 'Rehearsal Mode'
        : dualScreenActive
          ? 'Concert Mode — Dual-Screen Active (Audience on Projector!)'
          : 'Concert Mode'
    } · ${project.title}`;
  const headerTitleEl = el('strong', { style: 'font-family:var(--font-serif);font-size:1.15em' }, getHeaderTitle());

  overlay.append(
    el(
      'div',
      { class: 'oak-header stage-header', style: 'padding:8px 18px' },
      el(
        'div',
        { class: 'oak-row' },
        headerTitleEl,
        el(
          'div',
          { class: 'row' },
          opts.mode === 'rehearsal' &&
            el(
              'button',
              {
                type: 'button',
                class: 'concert-btn sm',
                'data-howto-lesson': '07_rehearsal_concert_mode',
                'data-tip': 'Watch Lesson 5 (~1.5 min): Rehearsal Mode, Concert Mode Tactile Controls, Seamless Full Screen, Black Screen Curtain & Lobby Music.',
                onclick: () => ctx.openQuickGuideModal('07_rehearsal_concert_mode'),
              },
              '▶ Concert Guide',
            ),
          relayHeaderPill,
          el('span', { class: 'saved-pill' }, 'Laptop sleep disabled during show ✓'),
        ),
      ),
    ),
    el('div', { class: 'rehearsal-grid' }, viewport, sideNotesEl),
    controlBar,
  );

  // Initial mount — opens cleanly in Normal View (100% user-controlled Full Screen!)
  showSideCardLive = Boolean(items[curIndex]?.showVideoSideCard);
  mountSegmentStage();
  updateSideNotesContent();
  updateControlsInPlace();
  syncExternalDisplays();

  // Lightweight 650 ms heartbeat: updates ONLY clock text nodes + external display time (ZERO DOM teardown!)
  tickTimer = window.setInterval(() => {
    updateClockInPlace();
    updateSideNotesClocksOnly();
    syncExternalDisplays();
  }, 650);

  return overlay;
}

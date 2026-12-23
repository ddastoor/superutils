// Dedicated Rehearsal Mode (home practice with exact 16:9 audience preview, private speaking notes,
// live elapsed/total clock, quick-jump bar, and 1-click "Edit This Panel" -> "Resume Rehearsal Here")
// AND Full-Screen Concert Mode (automatic Dual-Screen Projector + Single-Screen fallback, Lobby Welcome
// Screen, Thank You Closing Curtain Slide, smooth audio Pause/Resume fades, 1-tap Rewind 5s & Resume,
// Mid-Track Auto-Pause Markers, Wait-for-Spacebar toggle, live Video Side-Card toggle, Blackout/Mute,
// USB slide clicker keys, prevent-display-sleep, and optional Phone/Tablet Wi-Fi Remote!).
import { isPlayableKind, type ProgramItem } from '../../../src/lib/program';
import { formatFriendlyDate, type RemoteStatus } from '../../../src/lib/program-desktop';
import {
  computeCardSlideSchedule,
  computeContiguousSerialPlan,
  fmtMinSec,
  renderDisplayCardDocument,
} from '../../../src/lib/program-notes';
import { el, svgIcon, type AppCtx } from './app-ctx';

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
  const items = project.items;

  // Stage indices: -1 = Lobby Welcome Screen (Concert Mode), 0..items.length-1 = Program items, items.length = Thank You Curtain Slide
  let curIndex = opts.startIndex !== undefined ? opts.startIndex : (opts.mode === 'concert' ? -1 : 0);
  let playing = false;
  let blackout = false;
  let waitBetween = Boolean(ctx.settings.defaultConcertWaitBetween);
  let dualScreenActive = false;
  let cardIndex = 0;
  let showSideCardLive = true;
  let showVideoTitleBar = true;
  let firedMarkers = new Set<string>();
  let mediaEl: HTMLMediaElement | null = null;
  let remoteStatus: RemoteStatus | null = null;
  let showRemoteQr = false;
  let pauseCueBanner = '';
  let offRemoteCmd: (() => void) | null = null;
  let tickTimer: number | null = null;

  // #1 Hall Sound & Screen Check state
  let soundCheckActive = false;
  let soundCheckTimer: number | null = null;
  let soundCheckCtx: AudioContext | null = null;

  // #2 Soft Lobby Music state (loops softly on Lobby screen, fades out over 2s on Begin Program!)
  let lobbyAudioEl: HTMLAudioElement | null = null;
  let lobbyMusicPlaying = false;
  let lobbyMusicVol = project.lobbyMusicVolume ?? 0.25;

  const stopSoundCheck = (refresh = true) => {
    soundCheckActive = false;
    if (soundCheckTimer) { window.clearTimeout(soundCheckTimer); soundCheckTimer = null; }
    if (soundCheckCtx) { try { void soundCheckCtx.close(); } catch { /* ignore */ } soundCheckCtx = null; }
    if (refresh) { renderStageBody(); syncAll(); }
  };

  const startSoundCheck = () => {
    stopSoundCheck(false);
    soundCheckActive = true;
    renderStageBody();
    syncAll();
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (AC) {
        const ac: AudioContext = new AC();
        soundCheckCtx = ac;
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
            p.connect(ac.destination);
          } else {
            gain.connect(ac.destination);
          }
          osc.start(t0);
          osc.stop(t0 + 1.45);
        }
      }
    } catch { /* audio device unavailable in headless env; visual brackets still verify screen! */ }
    soundCheckTimer = window.setTimeout(() => stopSoundCheck(true), 4800);
  };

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
    lobbyAudioEl.volume = Math.max(0.05, Math.min(1, lobbyMusicVol));
    void lobbyAudioEl.play().catch(() => {});
    lobbyMusicPlaying = true;
    renderStageBody();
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

  const computeRemainingSec = (): number => {
    if (curIndex === -1) return totalShowSec;
    if (curIndex >= items.length) return 0;
    const curIt = items[curIndex];
    const curDur = mediaEl?.duration || (curIt ? loaded.built[curIt.id]?.durationSec || (curIt.kind === 'pause' ? curIt.pauseSeconds : 0) : 0);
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

  const overlay = el('div', { class: 'stage-overlay', tabindex: '-1' });

  // Prevent laptop display sleep while rehearsing or presenting!
  void ctx.bridge.setKeepAwake(true, opts.mode);
  if (opts.mode === 'concert') {
    void ctx.bridge.openAudienceStageWindow().then((r) => {
      dualScreenActive = r.dualScreen;
      syncAll();
    });
  }

  // Smooth volume fade helper (no jarring abrupt cut when dad pauses to speak!)
  const fadeAudio = async (targetVol: number, ms: number): Promise<void> => {
    const m = mediaEl;
    if (!m) return;
    const startVol = m.volume;
    const steps = 12;
    const stepMs = ms / steps;
    for (let i = 1; i <= steps; i++) {
      m.volume = Math.max(0, Math.min(1, startVol + ((targetVol - startVol) * i) / steps));
      await new Promise((r) => setTimeout(r, stepMs));
    }
  };

  const smoothPause = async () => {
    if (!mediaEl || mediaEl.paused) { playing = false; syncAll(); return; }
    await fadeAudio(0.02, 420);
    mediaEl.pause();
    mediaEl.volume = 1;
    playing = false;
    syncAll();
  };

  const smoothPlay = async () => {
    pauseCueBanner = '';
    if (!mediaEl) { playing = true; syncAll(); return; }
    mediaEl.volume = 0.05;
    await mediaEl.play().catch(() => {});
    playing = true;
    syncAll();
    await fadeAudio(1, 320);
  };

  const togglePlayPause = () => {
    if (curIndex === -1) { goTo(0, true); return; }
    if (curIndex >= items.length) { cleanup(); opts.onClose(); return; }
    if (items[curIndex]?.kind === 'slide' || items[curIndex]?.kind === 'stop') { goTo(curIndex + 1, true); return; }
    if (playing) void smoothPause(); else void smoothPlay();
  };

  const rewind5AndResume = () => {
    if (!mediaEl) return;
    mediaEl.currentTime = Math.max(0, (mediaEl.currentTime || 0) - 5);
    firedMarkers.clear();
    void smoothPlay();
  };

  const stepCard = (delta: -1 | 1) => {
    const it = items[curIndex];
    const total = it?.displayCards?.length || 0;
    if (total <= 1) return;
    cardIndex = Math.max(0, Math.min(total - 1, cardIndex + delta));
    renderStageBody();
    syncAll();
  };

  const totalShowSec = items.reduce((s, it) => s + (loaded.built[it.id]?.durationSec || (it.kind === 'pause' ? it.pauseSeconds : 0)), 0);
  const elapsedBefore = (idx: number) => {
    let acc = 0;
    for (let i = 0; i < Math.min(idx, items.length); i++) {
      acc += loaded.built[items[i].id]?.durationSec || (items[i].kind === 'pause' ? items[i].pauseSeconds : 0);
    }
    return acc;
  };

  const cleanup = () => {
    if (tickTimer) window.clearInterval(tickTimer);
    stopSoundCheck(false);
    stopLobbyMusicImmediate();
    window.removeEventListener('keydown', onKeyDown);
    offRemoteCmd?.();
    if (mediaEl) { mediaEl.pause(); mediaEl.src = ''; }
    void ctx.bridge.setKeepAwake(false, opts.mode);
    void ctx.bridge.closeAudienceStageWindow();
    void ctx.bridge.stopPhoneRemote();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  const goTo = (idx: number, autoStart = true) => {
    if (soundCheckActive) stopSoundCheck(false);
    if (curIndex === -1 && idx >= 0 && lobbyMusicPlaying) {
      void fadeOutLobbyMusic(2000);
    }
    if (mediaEl) { mediaEl.pause(); mediaEl.src = ''; mediaEl = null; }
    curIndex = Math.max(opts.mode === 'concert' ? -1 : 0, Math.min(items.length, idx));
    cardIndex = 0;
    firedMarkers.clear();
    pauseCueBanner = '';
    const it = items[curIndex];
    showSideCardLive = Boolean(it?.showVideoSideCard);
    playing = false;
    if (it?.kind === 'stop') {
      pauseCueBanner = `Concert Auto-Pause ("${it.title}") — press Spacebar, click Continue Program, or tap Play on Phone Remote when ready.`;
    }
    renderStageBody();
    if (autoStart && curIndex >= 0 && curIndex < items.length && it?.kind !== 'slide' && it?.kind !== 'stop') {
      void smoothPlay();
    } else {
      syncAll();
    }
  };

  // Keyboard & USB Slide Clicker bindings
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); cleanup(); opts.onClose(); return; }
    if (e.key === ' ' || e.code === 'Space') { e.preventDefault(); togglePlayPause(); return; }
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); goTo(curIndex + 1, !waitBetween); return; }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); goTo(curIndex - 1, true); return; }
    if (e.key.toLowerCase() === 'r') { e.preventDefault(); rewind5AndResume(); return; }
    if (e.key.toLowerCase() === 'b') { e.preventDefault(); blackout = !blackout; if (blackout && playing) void smoothPause(); renderStageBody(); syncAll(); return; }
    if (e.key.toLowerCase() === 'c') { e.preventDefault(); showSideCardLive = !showSideCardLive; renderStageBody(); syncAll(); return; }
  };
  window.addEventListener('keydown', onKeyDown);

  offRemoteCmd = ctx.bridge.onPhoneRemoteCommand((cmd) => {
    if (cmd.action === 'toggle') togglePlayPause();
    else if (cmd.action === 'back5') rewind5AndResume();
    else if (cmd.action === 'next') goTo(curIndex + 1, !waitBetween);
    else if (cmd.action === 'prev') goTo(curIndex - 1, true);
    else if (cmd.action === 'nextCard') stepCard(1);
    else if (cmd.action === 'prevCard') stepCard(-1);
    else if (cmd.action === 'blackout') { blackout = !blackout; renderStageBody(); syncAll(); }
  });

  // ---- DOM Regions ----
  const viewport = el('div', { class: 'stage-viewport' });
  const sideNotesEl = el('div', { class: 'card col', style: 'background:#241913;color:#f7efe2;border-color:#c99d52;overflow-y:auto' });
  const controlBar = el('div', { class: 'concert-controls' });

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

  const syncAll = () => {
    const it = items[curIndex];
    const nextIt = items[curIndex + 1];
    const spec = it ? serialPlan.get(it.id) : undefined;
    const elapsed = mediaEl?.currentTime || 0;
    const dur = mediaEl?.duration || (it ? loaded.built[it.id]?.durationSec || 0 : 0);

    // Sync Phone Remote
    const remSec = computeRemainingSec();
    const estFinish = formatEstimatedFinish(remSec);
    if (remoteStatus?.running) {
      void ctx.bridge.updatePhoneRemoteState({
        programTitle: project.title,
        currentIndex: curIndex,
        totalItems: items.length,
        itemSerial: spec?.serialLabel || (curIndex === -1 ? 'LOBBY' : curIndex >= items.length ? 'END' : it?.kind === 'stop' ? 'PAUSE' : 'SLIDE'),
        itemTitle: curIndex === -1 ? 'Lobby Welcome Screen' : curIndex >= items.length ? 'Thank You Curtain Slide' : (it?.title || ''),
        artist: it?.artist || '',
        playing,
        elapsedSec: elapsed,
        durationSec: dur,
        speakingNotes: it?.speakingNotes || '',
        nextItemTitle: nextIt?.title || '',
        cardIndex,
        cardTotal: it?.displayCards?.length || 0,
        showSideCard: showSideCardLive,
        isVideo: it?.kind === 'mp4',
        waitBetween,
        remainingSec: remSec,
        estimatedFinishLabel: estFinish,
      });
    }

    // Sync Dual-Screen Projector Window if active
    if (dualScreenActive) {
      if (blackout) {
        void ctx.bridge.sendStageState({ mode: 'blackout' });
      } else if (soundCheckActive) {
        void ctx.bridge.sendStageState({
          mode: 'sound-check',
          title: 'Testing Hall Speakers & Projector Framing',
          subtitle: 'Confirm all 4 golden corners are visible and the concert chime fills the hall.',
        });
      } else if (curIndex === -1) {
        const cov = project.notes?.coverImageFile ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/notes_images/${project.notes.coverImageFile}`) : '';
        void ctx.bridge.sendStageState({
          mode: 'lobby',
          kicker: 'Welcome to Tonight’s Program',
          title: project.title,
          subtitle: project.notes?.subtitle || 'Program begins shortly — please take your seats',
          meta: [project.eventDate ? formatFriendlyDate(project.eventDate) : '', project.venue || '', project.notes?.presenterName ? `Presented by ${project.notes.presenterName}` : ''].filter(Boolean).join(' · '),
          imageUrl: cov,
        });
      } else if (curIndex >= items.length) {
        void ctx.bridge.sendStageState({
          mode: 'curtain',
          kicker: 'Thank You for Attending',
          title: project.title,
          subtitle: ctx.settings.nextProgramTeaser || 'We hope you enjoyed this evening of music.',
          meta: project.notes?.presenterName ? `Presented by ${project.notes.presenterName}` : '',
        });
      } else if (it?.kind === 'stop') {
        void ctx.bridge.sendStageState({
          mode: 'slide',
          kicker: 'Brief Pause',
          title: it.slideSubtitle?.trim() || project.title,
          subtitle: 'Program will resume shortly',
        });
      } else if (it?.kind === 'slide') {
        void ctx.bridge.sendStageState({ mode: 'slide', kicker: 'Intermission / Live Talk', title: it.title, subtitle: it.slideSubtitle || '' });
      } else if (it && loaded.built[it.id]) {
        const b = loaded.built[it.id];
        const isBakedVid = /\.mp4$/i.test(b.diskFile);
        const useLiveManualCards = it.kind === 'mp3' && (it.displayCards?.length || 0) > 0 && it.cardAdvanceMode === 'manual' && b.rawFile;
        if (useLiveManualCards) {
          void ctx.bridge.sendStageState({ mode: 'card-html', html: buildCardHtml(it, cardIndex, false) });
        } else if (isBakedVid) {
          const useRawNoCard = it.kind === 'mp4' && !showSideCardLive && b.rawFile;
          const vUrl = useRawNoCard
            ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/raw_outputs/${b.rawFile}`)
            : ctx.bridge.getProjectMediaUrl(dir, b.diskFile);
          void ctx.bridge.sendStageState({
            mode: 'video',
            videoUrl: vUrl,
            playing,
            timeSec: elapsed,
            videoTitleBar: it.kind === 'mp4' && showVideoTitleBar
              ? { serial: spec?.serialLabel || '', title: it.title, artist: it.artist || '' }
              : null,
          });
        } else {
          void ctx.bridge.sendStageState({
            mode: 'mp3-title',
            kicker: `${spec?.serialLabel || ''} · ${project.title}`,
            title: it.title,
            subtitle: it.artist || '',
          });
        }
      }
    }

    renderControls();
    renderSideNotes();
  };

  function renderStageBody(): void {
    viewport.replaceChildren();
    if (blackout) {
      viewport.append(el('div', { style: 'color:#8a7766;font-size:1.2em' }, 'Screen Faded to Black (Press B to restore)'));
      return;
    }

    // #1 Hall Sound & Screen Check Overlay (golden 16:9 corner framing brackets!)
    if (soundCheckActive) {
      const cornerCss = 'position:absolute;width:64px;height:64px;border-color:#f3c778;border-style:solid;display:flex;align-items:center;justify-content:center;font-weight:800;color:#f3c778;font-size:0.8em';
      viewport.append(
        el('div', { style: 'position:relative;width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:48px;text-align:center;background:radial-gradient(circle at 50% 45%,#3a2315 0%,#160e09 80%)' },
          el('div', { style: `${cornerCss};top:14px;left:14px;border-width:5px 0 0 5px` }, 'TL'),
          el('div', { style: `${cornerCss};top:14px;right:14px;border-width:5px 5px 0 0` }, 'TR'),
          el('div', { style: `${cornerCss};bottom:14px;left:14px;border-width:0 0 5px 5px` }, 'BL'),
          el('div', { style: `${cornerCss};bottom:14px;right:14px;border-width:0 5px 5px 0` }, 'BR'),
          el('div', { style: 'color:#f3c778;text-transform:uppercase;letter-spacing:0.14em;font-weight:800;display:inline-flex;align-items:center' }, svgIcon('speaker'), 'Hall Sound & Screen Check'),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2em;margin:0;color:#fff8ec' }, 'Testing Speakers & Projector Corners'),
          el('p', { style: 'color:#e6d4ba;margin:0;max-width:620px' }, 'Listen for the warm chime (Left → Right → Center) and confirm all 4 golden corners are visible on screen.'),
          el('button', { type: 'button', class: 'oak-btn gold', onclick: () => stopSoundCheck(true) }, 'Stop Sound Check'),
        ),
      );
      return;
    }

    // Lobby Welcome Screen
    if (curIndex === -1) {
      const cov = project.notes?.coverImageFile ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/notes_images/${project.notes.coverImageFile}`) : '';
      const hasLobbyFile = Boolean(project.lobbyMusicFile);
      const hasDefaultLobby = Boolean(ctx.settings.lobbyMusicPath);
      const lobbyMusicBar = el('div', { class: 'row', style: 'justify-content:center;margin-top:6px;padding:8px 14px;border-radius:12px;background:rgba(255,248,232,0.08);border:1px solid rgba(201,157,82,0.35)' },
        hasLobbyFile
          ? el('button', {
              type: 'button',
              class: `oak-btn ${lobbyMusicPlaying ? 'gold' : ''}`,
              style: 'min-height:38px;padding:6px 14px;font-size:0.92em',
              onclick: () => { if (lobbyMusicPlaying) void fadeOutLobbyMusic(400).then(() => renderStageBody()); else startLobbyMusic(); },
            }, svgIcon('music'), lobbyMusicPlaying ? 'Lobby Music: Playing (Pause)' : 'Play Soft Lobby Music')
          : hasDefaultLobby
            ? el('button', {
                type: 'button',
                class: 'oak-btn',
                style: 'min-height:38px;padding:6px 14px;font-size:0.92em',
                onclick: async () => {
                  const st = await ctx.bridge.applyDefaultLobbyMusicToProject(dir, project);
                  if (st) {
                    project.lobbyMusicFile = st.project.lobbyMusicFile;
                    project.lobbyMusicEnabled = true;
                    startLobbyMusic();
                    ctx.toast('Playing default soft lobby music (fades out gently when program begins)!', 'ok');
                  }
                },
              }, svgIcon('music'), 'Play Default Lobby Music')
            : null,
        hasLobbyFile && el('label', { class: 'row', style: 'gap:6px;color:#e6d4ba;font-size:0.86em' },
          'Vol:',
          el('input', {
            type: 'range', min: '0.05', max: '0.8', step: '0.05', value: String(lobbyMusicVol),
            style: 'width:90px',
            oninput: (e: Event) => {
              lobbyMusicVol = Number((e.target as HTMLInputElement).value) || 0.25;
              project.lobbyMusicVolume = lobbyMusicVol;
              if (lobbyAudioEl) lobbyAudioEl.volume = lobbyMusicVol;
            },
          }),
        ),
        el('button', {
          type: 'button',
          class: 'oak-btn',
          style: 'min-height:38px;padding:6px 12px;font-size:0.88em',
          onclick: async () => {
            const picked = await ctx.bridge.pickLobbyMusicForProject(dir, project);
            if (picked) {
              project.lobbyMusicFile = picked.state.project.lobbyMusicFile;
              project.lobbyMusicEnabled = true;
              startLobbyMusic();
              ctx.toast(`Loaded "${picked.fileName}" as soft lobby music!`, 'ok');
            }
          },
        }, hasLobbyFile ? false : svgIcon('music'), hasLobbyFile ? 'Change Lobby MP3…' : 'Choose Lobby Music (.mp3)…'),
      );

      viewport.append(
        el('div', { style: 'text-align:center;padding:30px;max-width:880px;display:flex;flex-direction:column;align-items:center;gap:14px' },
          el('div', { style: 'color:#e3b863;text-transform:uppercase;letter-spacing:0.14em;font-weight:700' }, 'Welcome · Concert Lobby Screen'),
          cov && el('img', { src: cov, style: 'max-height:220px;border-radius:14px;border:2px solid #c99d52' }),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.3em;margin:0;color:#fff8ec' }, project.title),
          project.notes?.subtitle && el('p', { style: 'font-style:italic;font-size:1.18em;color:#e6d4ba;margin:0' }, project.notes.subtitle),
          el('p', { style: 'color:#d4bfa4;margin:0' }, [project.eventDate ? formatFriendlyDate(project.eventDate) : '', project.venue || '', project.notes?.presenterName ? `Presented by ${project.notes.presenterName}` : ''].filter(Boolean).join(' · ')),
          el('div', { class: 'row', style: 'justify-content:center;margin-top:6px' },
            el('button', { type: 'button', class: 'oak-btn gold', style: 'font-size:1.15em;padding:12px 28px', onclick: () => goTo(0, true) }, '▶ Begin Program (Segment 01)'),
            el('button', { type: 'button', class: 'oak-btn', style: 'font-size:1em;padding:12px 20px', onclick: startSoundCheck }, svgIcon('speaker'), 'Sound & Screen Check'),
          ),
          lobbyMusicBar,
        ),
      );
      return;
    }

    // Closing Curtain Slide
    if (curIndex >= items.length) {
      viewport.append(
        el('div', { style: 'text-align:center;padding:36px;max-width:820px;display:flex;flex-direction:column;align-items:center;gap:14px' },
          el('div', { style: 'color:#e3b863;text-transform:uppercase;letter-spacing:0.14em;font-weight:700' }, 'Thank You for Attending'),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.3em;margin:0;color:#fff8ec' }, project.title),
          el('p', { style: 'font-size:1.2em;color:#e6d4ba;margin:0' }, ctx.settings.nextProgramTeaser || 'We hope you enjoyed this evening of music.'),
          project.notes?.presenterName && el('p', { style: 'color:#c99d52;font-weight:700' }, `Presented by ${project.notes.presenterName}`),
        ),
      );
      return;
    }

    const it = items[curIndex];
    if (it.kind === 'stop') {
      const nextIt = items[curIndex + 1];
      const nextSpec = nextIt ? serialPlan.get(nextIt.id) : undefined;
      const nextLabel = nextIt
        ? `Up Next: ${nextSpec ? `${nextSpec.serialLabel}. ` : ''}${nextIt.title}`
        : 'Up Next: Closing Curtain Slide';
      viewport.append(
        el('div', { style: 'text-align:center;padding:40px;max-width:860px;display:flex;flex-direction:column;align-items:center;gap:16px' },
          el('div', { style: 'color:#f3c778;text-transform:uppercase;letter-spacing:0.14em;font-weight:800' }, '⏸ Concert Auto-Pause'),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.3em;margin:0;color:#fff8ec' }, it.slideSubtitle?.trim() || project.title),
          it.title && it.title !== (it.slideSubtitle?.trim() || project.title) && el('p', { style: 'font-size:1.25em;color:#e6d4ba;margin:0;font-weight:600' }, it.title),
          el('p', { style: 'color:#d4bfa4;margin:0;font-size:1.02em' }, nextLabel),
          el('button', {
            type: 'button',
            class: 'oak-btn gold',
            style: 'margin-top:8px;font-size:1.15em;padding:12px 28px',
            onclick: () => goTo(curIndex + 1, true),
          }, '▶ Continue Program (Spacebar)'),
        ),
      );
      return;
    }
    if (it.kind === 'slide') {
      viewport.append(
        el('div', { style: 'text-align:center;padding:40px;display:flex;flex-direction:column;align-items:center;gap:16px' },
          el('div', { style: 'color:#e3b863;text-transform:uppercase;letter-spacing:0.12em;font-weight:700' }, 'Intermission / Live Talk'),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.3em;margin:0;color:#fff8ec' }, it.title),
          it.slideSubtitle && el('p', { style: 'font-size:1.25em;color:#e6d4ba;margin:0' }, it.slideSubtitle),
          el('button', { type: 'button', class: 'oak-btn gold', onclick: () => goTo(curIndex + 1, true) }, 'Continue to Next Piece →'),
        ),
      );
      return;
    }

    const b = loaded.built[it.id];
    if (!b) {
      viewport.append(
        el('div', { style: 'text-align:center;padding:32px' },
          el('h2', { style: 'color:#f3c778' }, `"${it.title}" has not been built yet`),
          el('button', { type: 'button', class: 'oak-btn gold', onclick: () => { cleanup(); opts.onClose(it.id); } }, 'Open & Build This Segment'),
        ),
      );
      return;
    }

    const useLiveManualCards = it.kind === 'mp3' && (it.displayCards?.length || 0) > 0 && it.cardAdvanceMode === 'manual' && b.rawFile;
    const useRawNoCard = it.kind === 'mp4' && !showSideCardLive && b.rawFile;
    const mediaUrl = useLiveManualCards
      ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/raw_outputs/${b.rawFile}`)
      : useRawNoCard
        ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/raw_outputs/${b.rawFile}`)
        : ctx.bridge.getProjectMediaUrl(dir, b.diskFile);

    const isVid = !useLiveManualCards && /\.mp4$/i.test(useRawNoCard ? b.rawFile! : b.diskFile);
    const m = el(isVid ? 'video' : 'audio', {
      src: mediaUrl,
      preload: 'auto',
      style: isVid ? 'width:100%;height:100%;object-fit:contain;background:#000' : 'display:none',
    }) as HTMLMediaElement;

    m.ontimeupdate = () => {
      const t = m.currentTime || 0;
      // Check mid-track auto-pause talk markers!
      for (const mk of it.talkMarkers || []) {
        if (!firedMarkers.has(mk.id) && t >= mk.timeSec && t <= mk.timeSec + 1.2) {
          firedMarkers.add(mk.id);
          pauseCueBanner = `Auto-paused at ${fmtMinSec(mk.timeSec)}: ${mk.note || 'Talk to audience'} — press Spacebar or Rewind 5s when ready.`;
          void smoothPause();
          return;
        }
      }
      // Auto-sync live manual/timed card index if showing live cards
      if (useLiveManualCards && it.cardAdvanceMode === 'timed') {
        const sched = computeCardSlideSchedule(it.displayCards || [], m.duration || b.durationSec, 'timed');
        const idx = sched.findIndex((s, i) => t >= s.startSec && (i === sched.length - 1 || t < sched[i + 1].startSec));
        if (idx >= 0 && idx !== cardIndex) { cardIndex = idx; renderStageBody(); }
      }
    };
    m.onended = () => {
      playing = false;
      if (waitBetween) {
        pauseCueBanner = 'Finished piece — press Spacebar or Next when you are ready for the next segment.';
        syncAll();
      } else {
        goTo(curIndex + 1, true);
      }
    };
    mediaEl = m;

    if (useLiveManualCards) {
      const ifr = el('iframe', { sandbox: 'allow-same-origin', srcdoc: buildCardHtml(it, cardIndex, false) });
      viewport.append(ifr, m);
    } else if (isVid) {
      if (it.kind === 'mp4' && showVideoTitleBar) {
        const serialTxt = serialPlan.get(it.id)?.serialLabel || '';
        m.style.cssText = 'flex:1;min-height:0;width:100%;object-fit:contain;background:#000;display:block';
        viewport.append(
          el('div', { style: 'width:100%;height:100%;display:flex;flex-direction:column;background:#000' },
            el('div', {
              'data-concert-title-bar': '1',
              style: 'flex-shrink:0;display:flex;align-items:center;justify-content:space-between;gap:14px;padding:10px 18px;background:linear-gradient(180deg,#3e2719 0%,#28180e 100%);border-bottom:2px solid #c99d52;color:#fff8ec',
            },
              el('div', { style: 'display:flex;align-items:baseline;gap:10px;min-width:0' },
                serialTxt && el('span', { style: 'font-family:var(--font-ui);font-weight:800;color:#f3c778;font-size:1.05em;flex-shrink:0' }, serialTxt),
                el('strong', { style: 'font-family:var(--font-serif);font-size:1.22em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, it.title),
              ),
              it.artist && el('span', { style: 'font-style:italic;color:#e6d4ba;font-size:0.98em;flex-shrink:0' }, it.artist),
            ),
            m,
          ),
        );
      } else {
        viewport.append(m);
      }
    } else {
      // Plain MP3 without cards: graceful concert title slide!
      viewport.append(
        m,
        el('div', { style: 'text-align:center;padding:36px;display:flex;flex-direction:column;align-items:center;gap:14px' },
          el('div', { style: 'color:#e3b863;font-weight:700;letter-spacing:0.1em;text-transform:uppercase' }, `${serialPlan.get(it.id)?.serialLabel || ''} · ${project.title}`),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.2em;margin:0;color:#fff8ec' }, it.title),
          it.artist && el('p', { style: 'font-size:1.25em;color:#e6d4ba;font-style:italic;margin:0' }, it.artist),
          it.kind === 'pause' && el('p', { style: 'color:#b5a18b' }, `Quiet Pause (${it.pauseSeconds}s)`),
        ),
      );
    }
  }

  function renderSideNotes(): void {
    const it = items[curIndex];
    const nextIt = items[curIndex + 1];
    const elapsed = curIndex < 0 ? 0 : elapsedBefore(curIndex) + (mediaEl?.currentTime || 0);
    const remSec = computeRemainingSec();
    const estFinish = formatEstimatedFinish(remSec);
    sideNotesEl.replaceChildren(
      el('div', { class: 'row-between' },
        el('strong', { style: 'color:#e3b863;font-size:1.05em' }, opts.mode === 'rehearsal' ? 'Rehearsal Helper' : 'Operator & Speaking Notes'),
        el('span', { class: 'badge', style: 'background:#3e2719;color:#fdf7ea' }, `${fmtMinSec(elapsed)} / ${fmtMinSec(totalShowSec)}`),
      ),
      estFinish && el('div', {
        'data-est-finish': '1',
        style: 'background:#352418;border:1.5px solid #c99d52;border-radius:9px;padding:7px 11px;color:#f8dfa4;font-weight:700;font-size:0.94em;display:flex;align-items:center;justify-content:space-between',
      },
        el('span', { style: 'display:inline-flex;align-items:center' }, svgIcon('clock'), estFinish),
        el('span', { style: 'font-size:0.84em;color:#d6c4ae;font-weight:600' }, 'Operator only'),
      ),
      pauseCueBanner && el('div', { class: 'whisper-banner', style: 'color:#231a14' }, pauseCueBanner),
      it && el('div', { class: 'col', style: 'gap:6px' },
        el('strong', { style: 'font-size:1.05em;overflow-wrap:anywhere' }, `${serialPlan.get(it.id)?.fileName || it.title}`),
        it.speakingNotes
          ? el('div', { style: 'background:#31231a;padding:12px;border-radius:10px;border-left:4px solid #e3b863;white-space:pre-wrap' }, it.speakingNotes)
          : el('span', { style: 'color:#bfa991' }, 'No private speaking notes on this segment.'),
        (it.talkMarkers?.length || 0) > 0 && el('div', { class: 'col', style: 'gap:4px' },
          el('strong', { style: 'color:#e3b863;font-size:0.9em' }, 'Auto-Pause Talk Markers:'),
          ...(it.talkMarkers || []).map((mk) => el('div', { style: 'font-size:0.92em' }, `• ${fmtMinSec(mk.timeSec)} — ${mk.note || 'Pause & talk'}`)),
        ),
      ),
      nextIt && el('div', { style: 'border-top:1px solid #4d3b2d;padding-top:10px;color:#d6c4ae' }, `Up Next: ${nextIt.title}`),
      // Quick-jump program strip
      el('div', { class: 'col', style: 'gap:5px;border-top:1px solid #4d3b2d;padding-top:10px' },
        el('strong', { style: 'color:#e3b863;font-size:0.9em' }, 'Jump to Any Segment:'),
        el('div', { class: 'row', style: 'gap:5px' },
          ...items.map((x, xi) =>
            el('button', {
              type: 'button',
              class: `oak-btn ${xi === curIndex ? 'gold' : ''}`,
              style: 'min-height:34px;padding:4px 9px;font-size:0.86em',
              onclick: () => goTo(xi, true),
            }, serialPlan.get(x.id)?.serialLabel || (x.kind === 'stop' ? 'PAUSE' : 'SLIDE')),
          ),
        ),
      ),
      ...(showRemoteQr && remoteStatus?.running
        ? [el('div', { style: 'background:#fff;color:#231a14;padding:12px;border-radius:12px;text-align:center' },
            el('strong', null, 'Scan with Phone on Same Wi-Fi'),
            el('div', { style: 'width:180px;height:180px;margin:8px auto', html: remoteStatus.qrSvg }),
            el('div', { style: 'font-size:0.8em;word-break:break-all' }, remoteStatus.url),
          )]
        : []),
    );
  }

  function renderControls(): void {
    const it = items[curIndex];
    const hasManualCards = it?.kind === 'mp3' && (it.displayCards?.length || 0) > 1 && it.cardAdvanceMode === 'manual';
    const curElapsed = mediaEl?.currentTime || 0;
    const curDur = mediaEl?.duration || (it ? loaded.built[it.id]?.durationSec || 0 : 0);

    controlBar.replaceChildren(
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'oak-btn', onclick: () => goTo(curIndex - 1, true) }, '⏮ Previous'),
        el('button', { type: 'button', class: 'oak-btn stage', style: 'min-width:170px', onclick: togglePlayPause },
          it?.kind === 'stop' ? '▶ Continue Program (Space)' : playing ? '⏸ Pause (Space)' : '▶ Play (Space)',
        ),
        el('button', { type: 'button', class: 'oak-btn', onclick: rewind5AndResume }, '↺ Back 5s (R)'),
        el('button', { type: 'button', class: 'oak-btn', onclick: () => goTo(curIndex + 1, !waitBetween) }, 'Next ⏭'),
        hasManualCards && el('button', { type: 'button', class: 'oak-btn', onclick: () => stepCard(-1) }, '◀ Card'),
        hasManualCards && el('button', { type: 'button', class: 'oak-btn', onclick: () => stepCard(1) }, 'Card ▶'),
        curDur > 0 && el('span', { style: 'color:#e3b863;font-weight:700' }, `${fmtMinSec(curElapsed)} / ${fmtMinSec(curDur)}`),
      ),
      el('div', { class: 'row' },
        el('label', { class: 'row', style: 'cursor:pointer;color:#f3e1c3;font-size:0.9em' },
          el('input', { type: 'checkbox', checked: waitBetween, onchange: (e: Event) => { waitBetween = (e.target as HTMLInputElement).checked; syncAll(); } }),
          'Wait for Spacebar after each piece',
        ),
        it?.kind === 'mp4' && el('button', {
          type: 'button', class: 'oak-btn', onclick: () => { showVideoTitleBar = !showVideoTitleBar; renderStageBody(); syncAll(); },
        }, showVideoTitleBar ? 'Title Bar: On' : 'Title Bar: Off'),
        it?.kind === 'mp4' && (it.displayCards?.length || 0) > 0 && el('button', {
          type: 'button', class: 'oak-btn', onclick: () => { showSideCardLive = !showSideCardLive; renderStageBody(); syncAll(); },
        }, showSideCardLive ? 'Hide Side Card (C)' : 'Show Side Card (C)'),
        el('button', { type: 'button', class: 'oak-btn', onclick: () => { blackout = !blackout; if (blackout && playing) void smoothPause(); renderStageBody(); syncAll(); } }, blackout ? 'Restore Screen (B)' : 'Black Screen (B)'),
        opts.mode === 'concert' && el('button', {
          type: 'button', class: 'oak-btn', onclick: async () => {
            if (!remoteStatus?.running) {
              remoteStatus = await ctx.bridge.startPhoneRemote();
              showRemoteQr = true;
            } else {
              showRemoteQr = !showRemoteQr;
            }
            syncAll();
          },
        }, remoteStatus?.running ? (showRemoteQr ? 'Hide Phone QR' : 'Show Phone QR') : 'Phone Remote (QR)'),
        opts.mode === 'rehearsal' && it && el('button', {
          type: 'button', class: 'oak-btn gold', onclick: () => { cleanup(); opts.onClose(it.id); },
        }, '✎ Edit This Segment'),
        el('button', { type: 'button', class: 'oak-btn', onclick: () => { cleanup(); opts.onClose(); } }, opts.mode === 'rehearsal' ? 'Exit Rehearsal' : 'Exit Concert (Esc)'),
      ),
    );
  }

  overlay.append(
    el('div', { class: 'oak-header', style: 'padding:8px 18px' },
      el('div', { class: 'oak-row' },
        el('strong', { style: 'font-family:var(--font-serif);font-size:1.15em' },
          `${opts.mode === 'rehearsal' ? 'Rehearsal Mode' : (dualScreenActive ? 'Concert Mode — Dual-Screen Active (Audience on Projector!)' : 'Concert Mode — Full Screen')} · ${project.title}`,
        ),
        el('span', { class: 'saved-pill' }, 'Laptop sleep disabled during show ✓'),
      ),
    ),
    el('div', { class: 'rehearsal-grid' }, viewport, sideNotesEl),
    controlBar,
  );

  renderStageBody();
  syncAll();
  tickTimer = window.setInterval(() => syncAll(), 650);

  // Request OS fullscreen automatically in single-screen Concert Mode (non-fatal if headless)
  if (opts.mode === 'concert') {
    window.setTimeout(() => {
      if (!dualScreenActive && overlay.requestFullscreen) {
        overlay.requestFullscreen().catch(() => {});
      }
    }, 80);
  }

  return overlay;
}

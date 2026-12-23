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
import { el, type AppCtx } from './app-ctx';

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
  let firedMarkers = new Set<string>();
  let mediaEl: HTMLMediaElement | null = null;
  let remoteStatus: RemoteStatus | null = null;
  let showRemoteQr = false;
  let pauseCueBanner = '';
  let offRemoteCmd: (() => void) | null = null;
  let tickTimer: number | null = null;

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
    window.removeEventListener('keydown', onKeyDown);
    offRemoteCmd?.();
    if (mediaEl) { mediaEl.pause(); mediaEl.src = ''; }
    void ctx.bridge.setKeepAwake(false, opts.mode);
    void ctx.bridge.closeAudienceStageWindow();
    void ctx.bridge.stopPhoneRemote();
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  const goTo = (idx: number, autoStart = true) => {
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
      });
    }

    // Sync Dual-Screen Projector Window if active
    if (dualScreenActive) {
      if (blackout) {
        void ctx.bridge.sendStageState({ mode: 'blackout' });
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
          void ctx.bridge.sendStageState({ mode: 'video', videoUrl: vUrl, playing, timeSec: elapsed });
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

    // Lobby Welcome Screen
    if (curIndex === -1) {
      const cov = project.notes?.coverImageFile ? ctx.bridge.getProjectMediaUrl(dir, `_program_data/notes_images/${project.notes.coverImageFile}`) : '';
      viewport.append(
        el('div', { style: 'text-align:center;padding:36px;max-width:860px;display:flex;flex-direction:column;align-items:center;gap:16px' },
          el('div', { style: 'color:#e3b863;text-transform:uppercase;letter-spacing:0.14em;font-weight:700' }, 'Welcome · Concert Lobby Screen'),
          cov && el('img', { src: cov, style: 'max-height:240px;border-radius:14px;border:2px solid #c99d52' }),
          el('h1', { style: 'font-family:var(--font-serif);font-size:2.4em;margin:0;color:#fff8ec' }, project.title),
          project.notes?.subtitle && el('p', { style: 'font-style:italic;font-size:1.2em;color:#e6d4ba;margin:0' }, project.notes.subtitle),
          el('p', { style: 'color:#d4bfa4;margin:0' }, [project.eventDate ? formatFriendlyDate(project.eventDate) : '', project.venue || '', project.notes?.presenterName ? `Presented by ${project.notes.presenterName}` : ''].filter(Boolean).join(' · ')),
          el('button', { type: 'button', class: 'oak-btn gold', style: 'margin-top:10px;font-size:1.15em;padding:12px 28px', onclick: () => goTo(0, true) }, '▶ Begin Program (Segment 01)'),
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
      viewport.append(m);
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
    const elapsed = elapsedBefore(Math.max(0, curIndex)) + (mediaEl?.currentTime || 0);
    sideNotesEl.replaceChildren(
      el('div', { class: 'row-between' },
        el('strong', { style: 'color:#e3b863;font-size:1.05em' }, opts.mode === 'rehearsal' ? 'Rehearsal Helper' : 'Operator & Speaking Notes'),
        el('span', { class: 'badge', style: 'background:#3e2719;color:#fdf7ea' }, `${fmtMinSec(elapsed)} / ${fmtMinSec(totalShowSec)}`),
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

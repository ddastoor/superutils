// Concert-Only Portable Electron Player — Renderer Entrypoint.
// Zero Settings, Zero Editor, Zero Google Drive, Zero Auto-Updater:
// Launches directly into Concert Overview + PBRELAY1 Unlock (or Offline Fallback) -> 1:1 Concert Mode!
import { getBuildingBlockSourceIds } from '../../../src/lib/program';
import {
  defaultDesktopSettings,
  formatFriendlyDate,
  type DesktopBridge,
  type DesktopSettings,
  type PortablePlayerInitState,
  type RelayLiveStatus,
} from '../../../src/lib/program-desktop';
import { fmtHumanDuration } from '../../../src/lib/program-notes';
import { el, svgIcon, type AppCtx } from '../renderer/app-ctx';
import '../renderer/desktop.css';
import {
  showAudienceQrModal,
  showImportRelaySetupModal,
  showModal,
  showOperatorRemoteModal,
} from '../renderer/modals';
import { decodeQrFromImageBlob } from '../renderer/qr-image-decode';
import { mountStageOverlay } from '../renderer/rehearsal-concert';
import { initTooltipSystem } from '../renderer/tooltips';

const bridge = window.programDesktop as DesktopBridge;
const appRoot = document.getElementById('app')!;
const toastRoot = document.getElementById('toast-root')!;

let initState: PortablePlayerInitState | null = null;
let concertOverlay: HTMLElement | null = null;
let hasEnteredConcertOnce = false;
let showConcludedLocally = false;
let relayLiveStatus: RelayLiveStatus = { state: 'disconnected', audienceCount: 0, maxAudience: 50, operatorCount: 0 };

// Startup PBRELAY1 unlock form state (strictly in memory!)
let useCustomRelayInput = false;
let rawRelayPayload = '';
let relaySourceLabel = '';
let relayPassphrase = '';
let showPassphrase = false;
let unlockBusy = false;
let decodingQrImg = false;
let unlockStatusMsg = '';
let unlockStatusKind: 'info' | 'ok' | 'err' = 'info';

function toast(msg: string, kind: 'info' | 'ok' | 'err' = 'info'): void {
  const t = el('div', { class: `toast ${kind}` }, msg);
  toastRoot.append(t);
  window.setTimeout(() => {
    t.classList.add('out');
    window.setTimeout(() => t.remove(), 220);
  }, kind === 'err' ? 5500 : 3400);
}

function alertBox(title: string, message: string): Promise<void> {
  return new Promise((resolve) => {
    let close: () => void = () => {};
    const okBtn = el('button', {
      type: 'button',
      class: 'btn primary',
      'data-tip': 'Dismiss this notice.',
      onclick: () => { close(); resolve(); },
    }, 'OK');
    close = showModal(title, el('p', { style: 'margin:0;white-space:pre-line;line-height:1.5' }, message), [okBtn], () => resolve());
  });
}

function confirmBox(title: string, message: string, confirmLabel = 'Confirm', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    let close: () => void = () => {};
    const finish = (v: boolean) => {
      if (settled) return;
      settled = true;
      close();
      resolve(v);
    };
    const cancelBtn = el('button', {
      type: 'button',
      class: 'btn',
      'data-tip': 'Cancel and go back without making changes.',
      onclick: () => finish(false),
    }, 'Cancel');
    const yesBtn = el('button', {
      type: 'button',
      class: danger ? 'btn danger' : 'btn primary',
      'data-tip': `Confirm: ${confirmLabel}`,
      onclick: () => finish(true),
    }, confirmLabel);
    close = showModal(
      title,
      el('p', { style: 'margin:0;white-space:pre-line;line-height:1.5' }, message),
      [cancelBtn, yesBtn],
      () => finish(false),
    );
  });
}

function buildPortableSettings(state: PortablePlayerInitState | null): DesktopSettings {
  const cfg = state?.config;
  return {
    ...defaultDesktopSettings(state?.concertDir || ''),
    developerMode: false,
    showTooltips: true,
    defaultVenue: state?.loaded?.project?.venue || '',
    defaultConcertWaitBetween: Boolean(cfg?.defaultConcertWaitBetween),
    nextProgramTeaser: cfg?.nextProgramTeaser || '',
    lobbyMusicPath: '',
    relayUrl: state?.relayConfig?.relayUrl || '',
    relayDefaultMaxAudience: cfg?.defaultMaxAudience || state?.relayConfig?.defaultMaxAudience || 50,
  };
}

const noopAsync = async () => {};
const ctx: AppCtx = {
  bridge,
  isPortablePlayer: true,
  settings: buildPortableSettings(null),
  loaded: null,
  voices: [],
  voicesTotalBytes: 0,
  activeTab: 'program',
  activeItemId: null,
  activeJob: null,
  activeItemProgressId: null,
  projectBuilding: false,
  savedLabel: '',
  render: () => renderLaunchScreen(),
  getProjectDagEval: () => null,
  syncProjectDagDom: () => {},
  buildProjectNow: async () => true,
  ensureProjectReadyOrConfirm: async (_l, fn) => { await fn(); },
  setLocalProgress: () => {},
  cancelActiveJob: () => {},
  toast,
  alert: alertBox,
  confirm: confirmBox,
  openJoinSegmentsModal: () => {},
  saveProjectNow: async () => {
    if (!ctx.loaded) return;
    ctx.loaded = await bridge.saveProject(ctx.loaded.dir, ctx.loaded.project);
  },
  manualSaveNow: noopAsync,
  refreshVoices: noopAsync,
  openMyProgramsModal: () => {},
  openVoiceManagerModal: () => {},
  openPrintModal: () => {},
  openWikiModal: () => {},
  openReuseModal: () => {},
  openUsbExportModal: () => {},
  openPortablePlayerExportModal: () => {},
  exportConcertZipNow: noopAsync,
  openConcertHandoffModal: () => {},
  openQuickGuideModal: () => {},
  openAboutModal: () => {},
  openAudienceQrModal: (opts) => showAudienceQrModal(ctx, opts),
  openOperatorRemoteModal: (opts) => showOperatorRemoteModal(ctx, opts),
  openRelayQrModal: (opts) => showAudienceQrModal(ctx, opts ? { onPrepared: () => opts.onPrepared?.() } : undefined),
  openExportRelaySetupModal: () => {},
  openImportRelaySetupModal: (opts) => showImportRelaySetupModal(ctx, {
    ...opts,
    onImported: async () => {
      await refreshRelayConfig();
      opts?.onImported?.();
      renderLaunchScreen();
    },
  }),
  openRehearsal: () => enterConcertMode(),
  openConcertMode: (startIndex) => enterConcertMode(startIndex),
  triggerAutoGDriveBackup: () => {},
  syncCloudNow: noopAsync,
  scheduleIdleGDriveSync: () => {},
  refreshGDriveHeaderState: noopAsync,
  installAppUpdateNow: noopAsync,
};

async function refreshRelayConfig(): Promise<void> {
  const cfg = await bridge.getRelayConfig();
  if (initState) initState.relayConfig = cfg;
  ctx.settings = buildPortableSettings(initState);
}

function enterConcertMode(startIndex?: number): void {
  if (!ctx.loaded) {
    toast('Choose a concert folder first.', 'err');
    return;
  }
  if (concertOverlay) {
    concertOverlay.remove();
    concertOverlay = null;
  }
  hasEnteredConcertOnce = true;
  document.title = `Concert Mode · ${ctx.loaded.project.title}`;
  concertOverlay = mountStageOverlay(ctx, {
    mode: 'concert',
    startIndex,
    onClose: () => {
      const ov = concertOverlay;
      concertOverlay = null;
      if (ov) ov.remove();
      document.title = `Concert Player · ${ctx.loaded?.project.title || 'Program Builder'}`;
      void refreshRelayConfig().then(() => renderLaunchScreen());
    },
  });
  document.body.append(concertOverlay);
}

async function handleUnlockAndStart(): Promise<void> {
  if (unlockBusy || !ctx.loaded || !initState) return;
  const prebundled = initState.config?.prebundledRelayPack || '';
  const payloadToUse = (!useCustomRelayInput && prebundled) ? prebundled : rawRelayPayload.trim();
  const pass = relayPassphrase.trim();
  if (!payloadToUse) {
    unlockStatusKind = 'err';
    unlockStatusMsg = 'Choose your .pbrelay / QR image or paste the WhatsApp PBRELAY1.… setup code first.';
    renderLaunchScreen();
    return;
  }
  if (!pass) {
    unlockStatusKind = 'err';
    unlockStatusMsg = 'Enter the spoken family passcode to unlock Cloud Relay.';
    renderLaunchScreen();
    return;
  }

  unlockBusy = true;
  unlockStatusKind = 'info';
  unlockStatusMsg = 'Decrypting setup pack in memory & connecting to Cloud Relay…';
  renderLaunchScreen();
  try {
    const res = await bridge.importRelaySetupPack(payloadToUse, pass);
    await refreshRelayConfig();
    if (!res.testResult?.ok) {
      // Unlocked in memory, but relay server unreachable right now (e.g. hall Wi-Fi temporarily down)
      unlockBusy = false;
      unlockStatusKind = 'err';
      unlockStatusMsg = `${res.message} — Check hall Wi-Fi and try again, or click "Start Offline (Without Cloud Relay)".`;
      renderLaunchScreen();
      return;
    }

    // Reserve / reconnect pre-reserved room & verify card photos before jumping straight into Concert Mode!
    unlockStatusMsg = 'Syncing Concert Room & Card photos with Cloud Relay…';
    renderLaunchScreen();
    try {
      const prep = await bridge.prepareRelayRoom(ctx.loaded.dir, ctx.loaded.project);
      ctx.loaded = prep.state;
      if (initState) initState.loaded = prep.state;
    } catch (prepErr: any) {
      const msg = String(prepErr?.message || prepErr || '');
      toast(`Relay unlocked ✓ (Room sync will retry in Concert Mode: ${msg})`, 'info');
    }

    // Clear spoken passcode from input variable once unlocked in main-process RAM!
    relayPassphrase = '';
    unlockBusy = false;
    unlockStatusKind = 'ok';
    unlockStatusMsg = 'Cloud Relay unlocked & ready ✓';
    enterConcertMode();
  } catch (err: any) {
    unlockBusy = false;
    unlockStatusKind = 'err';
    unlockStatusMsg = String(err?.message || err || 'Could not unlock Relay setup pack.');
    renderLaunchScreen();
  } finally {
    unlockBusy = false;
  }
}

async function handlePickAnotherConcert(): Promise<void> {
  try {
    const next = await bridge.playerPickConcertFolder?.();
    if (!next) return;
    initState = next;
    ctx.loaded = next.loaded;
    ctx.settings = buildPortableSettings(next);
    hasEnteredConcertOnce = false;
    useCustomRelayInput = false;
    unlockStatusMsg = '';
    document.title = `Concert Player · ${next.loaded?.project.title || 'Program Builder'}`;
    toast(`Loaded "${next.loaded?.project.title || 'Concert'}"!`, 'ok');
    renderLaunchScreen();
  } catch (err: any) {
    toast(String(err?.message || err || 'Could not open concert folder.'), 'err');
  }
}

async function handleQuitPlayer(): Promise<void> {
  const relayCfg = initState?.relayConfig;
  const hasActiveRoom = Boolean(
    relayCfg?.hasAdminSecret
    && ctx.loaded?.project.relayRoom?.roomId
    && !showConcludedLocally,
  );
  if (hasActiveRoom && ctx.loaded) {
    let close: () => void = () => {};
    const body = el('div', { class: 'col', style: 'gap:10px' },
      el('p', { style: 'margin:0;line-height:1.5' },
        `Your Live Cloud Relay room for "${ctx.loaded.project.title}" is still active. When you quit, the Relay secret is completely wiped from memory.`,
      ),
      el('p', { class: 'muted', style: 'margin:0;font-size:0.92em' },
        'Is the concert completely finished? Choosing "Conclude Show & Quit" displays a warm farewell on all audience phones and locks stale QR codes for 90 days.',
      ),
    );
    const btnCancel = el('button', {
      type: 'button',
      class: 'btn',
      'data-tip': 'Stay in Concert Player.',
      onclick: () => close(),
    }, 'Cancel');
    const btnJustQuit = el('button', {
      type: 'button',
      class: 'btn',
      'data-player-quit-keep-room': '1',
      'data-tip': 'Quit now and wipe memory secrets without concluding the Relay room (you can relaunch and reconnect later).',
      onclick: () => { close(); void bridge.playerQuit?.(); },
    }, 'Just Quit');
    const btnConcludeQuit = el('button', {
      type: 'button',
      class: 'btn primary',
      'data-player-conclude-quit': '1',
      'data-tip': 'Send the farewell screen to all audience phones, lock stale QR codes, wipe memory secrets, and quit.',
      onclick: async () => {
        btnConcludeQuit.disabled = true;
        try {
          const res = await bridge.concludeRelayRoom(ctx.loaded!.dir, ctx.loaded!.project);
          ctx.loaded = res.state;
        } catch { /* proceed to quit cleanly even if offline */ }
        close();
        void bridge.playerQuit?.();
      },
    }, 'Conclude Show & Quit') as HTMLButtonElement;
    close = showModal('Quit Concert Player?', body, [btnCancel, btnJustQuit, btnConcludeQuit]);
    return;
  }
  void bridge.playerQuit?.();
}

function handlePickedRelayFile(file: File): void {
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name);
  if (isImage) {
    decodingQrImg = true;
    unlockStatusKind = 'info';
    unlockStatusMsg = `Scanning QR code inside "${file.name}"…`;
    renderLaunchScreen();
    void decodeQrFromImageBlob(file).then((decoded) => {
      decodingQrImg = false;
      if (!decoded || !decoded.includes('PBRELAY1.')) {
        unlockStatusKind = 'err';
        unlockStatusMsg = `No encrypted PBRELAY1 QR code found in "${file.name}". Try the .pbrelay file or paste the WhatsApp text.`;
      } else {
        rawRelayPayload = decoded;
        relaySourceLabel = `QR image: ${file.name}`;
        unlockStatusKind = 'ok';
        unlockStatusMsg = `Read encrypted setup QR from "${file.name}" ✓ — enter the spoken passcode below.`;
      }
      renderLaunchScreen();
    });
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const txt = String(reader.result || '').trim();
    if (!txt.includes('PBRELAY1.')) {
      unlockStatusKind = 'err';
      unlockStatusMsg = `"${file.name}" does not contain a PBRELAY1 encrypted setup pack.`;
    } else {
      rawRelayPayload = txt;
      relaySourceLabel = `File: ${file.name}`;
      unlockStatusKind = 'ok';
      unlockStatusMsg = `Loaded "${file.name}" ✓ — enter the spoken passcode below.`;
    }
    renderLaunchScreen();
  };
  reader.readAsText(file);
}

function renderConcertOverviewHero(state: PortablePlayerInitState): HTMLElement {
  const proj = state.loaded!.project;
  const hiddenSources = getBuildingBlockSourceIds(proj.items);
  const visibleItems = proj.items.filter((it) => !hiddenSources.has(it.id));
  const totalSec = visibleItems.reduce((acc, it) => {
    const builtDur = state.loaded!.built[it.id]?.durationSec || 0;
    const pauseDur = it.kind === 'pause' ? (it.pauseSeconds || 0) : 0;
    return acc + (builtDur || pauseDur);
  }, 0);
  const metaParts: string[] = [];
  if (proj.eventDate) metaParts.push(formatFriendlyDate(proj.eventDate) + (proj.eventTime ? ` · ${proj.eventTime}` : ''));
  if (proj.venue) metaParts.push(proj.venue);
  if (proj.notes?.presenterName) metaParts.push(`Presented by ${proj.notes.presenterName}`);

  const mediaBadge = state.missingMediaFiles.length === 0
    ? el('span', { class: 'badge ok', 'data-player-media-badge': '1' }, `✓ ${state.totalMediaFiles} media track${state.totalMediaFiles === 1 ? '' : 's'} verified offline`)
    : el('span', { class: 'badge err', 'data-player-media-badge': '1' }, `⚠ ${state.missingMediaFiles.length} of ${state.totalMediaFiles} media file${state.missingMediaFiles.length === 1 ? '' : 's'} missing`);

  return el('div', { class: 'col', style: 'gap:8px;text-align:center;align-items:center' },
    el('span', {
      class: 'badge',
      style: 'background:rgba(201,157,82,0.16);border-color:rgba(201,157,82,0.55);color:#6b4715;font-weight:700',
    }, 'Portable Concert Player · Zero-Install Concert Mode'),
    el('h1', {
      style: 'margin:2px 0 0;font-family:var(--font-serif);font-size:2em;line-height:1.18;color:var(--ink)',
      'data-player-concert-title': '1',
    }, proj.title),
    metaParts.length > 0 && el('p', { class: 'muted', style: 'margin:0;font-size:1.04em' }, metaParts.join('  •  ')),
    el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px' },
      mediaBadge,
      el('span', { class: 'badge' }, `${visibleItems.length} segment${visibleItems.length === 1 ? '' : 's'}${totalSec > 0 ? ` · ${fmtHumanDuration(totalSec)}` : ''}`),
      proj.lobbyMusicFile && el('span', { class: 'badge' }, '♪ Soft Lobby Music Included'),
      proj.relayRoom?.roomId && !showConcludedLocally && el('span', { class: 'badge' }, `Pre-reserved Guest Code: ${proj.relayRoom.guestCode}`),
    ),
  );
}

function renderLaunchScreen(): void {
  if (concertOverlay) return; // Concert Mode overlay is currently active
  const state = initState;

  // Case 1: Launched standalone without a sibling concert/ folder
  if (!state || !state.loaded) {
    appRoot.replaceChildren(
      el('div', {
        style: 'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:28px;background:var(--bg)',
        'data-player-empty-screen': '1',
      },
        el('div', { class: 'card col', style: 'max-width:560px;width:100%;padding:28px;gap:14px;text-align:center;align-items:center' },
          el('h1', { style: 'margin:0;font-family:var(--font-serif);font-size:1.75em' }, 'Portable Concert Player'),
          el('p', { class: 'muted', style: 'margin:0;line-height:1.5' },
            'No sibling concert/ folder was found beside this player. Choose any exported Portable Concert folder (or its concert/ subfolder) to begin.',
          ),
          el('div', { class: 'row', style: 'gap:10px;justify-content:center;flex-wrap:wrap;margin-top:6px' },
            el('button', {
              type: 'button',
              class: 'btn primary',
              'data-player-pick-folder': '1',
              'data-tip': 'Browse your computer or USB drive and choose an exported concert folder.',
              onclick: () => void handlePickAnotherConcert(),
            }, 'Choose Concert Folder…'),
            el('button', {
              type: 'button',
              class: 'btn',
              'data-player-quit': '1',
              'data-tip': 'Exit Portable Concert Player.',
              onclick: () => void handleQuitPlayer(),
            }, 'Quit'),
          ),
        ),
      ),
    );
    return;
  }

  const relayUnlocked = Boolean(state.relayConfig?.hasAdminSecret && state.relayConfig?.relayUrl);
  const prebundledPack = (state.config?.prebundledRelayPack || '').trim();
  const showSummaryMode = hasEnteredConcertOnce || relayUnlocked;

  // Case 2: Post-Exit / Unlocked Calm Control Summary
  if (showSummaryMode) {
    const isConcluded = showConcludedLocally;
    const relayBadge = relayUnlocked
      ? el('span', {
          class: `badge ${relayLiveStatus.state === 'connected' ? 'ok' : ''}`,
          'data-player-relay-summary-badge': '1',
        },
        isConcluded
          ? 'Cloud Relay: Concert Concluded ✓'
          : relayLiveStatus.state === 'connected'
            ? `Cloud Relay Connected ✓ · ${relayLiveStatus.audienceCount}/${relayLiveStatus.maxAudience} guests`
            : 'Cloud Relay Unlocked in Memory ✓ (connects automatically in Concert Mode)',
      )
      : el('span', { class: 'badge', 'data-player-relay-summary-badge': '1' }, 'Offline Mode — Cloud Relay Not Connected');

    appRoot.replaceChildren(
      el('div', {
        style: 'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg)',
        'data-player-summary-screen': '1',
      },
        el('div', { class: 'card col', style: 'max-width:740px;width:100%;padding:28px;gap:18px' },
          renderConcertOverviewHero(state),
          el('div', { class: 'row', style: 'justify-content:center' }, relayBadge),
          el('div', { class: 'row', style: 'gap:10px;justify-content:center;flex-wrap:wrap;margin-top:4px' },
            el('button', {
              type: 'button',
              class: 'btn ok',
              style: 'font-size:1.08em;padding:12px 22px',
              'data-player-resume': '1',
              'data-tip': 'Enter full Concert Mode right away (with Master Volume, Talk-Over Duck, Stage Tools, Dual-Screen Projector & Cloud Relay).',
              onclick: () => enterConcertMode(),
            }, svgIcon('play'), hasEnteredConcertOnce ? 'Resume Concert Mode' : 'Enter Concert Mode'),
            el('button', {
              type: 'button',
              class: 'btn primary',
              'data-player-audience-qr': '1',
              'data-tip': 'Open the projector-safe Audience Live Cards QR code & 4-digit Guest Access Code (never reveals Dad’s private Operator PIN).',
              onclick: () => ctx.openAudienceQrModal(),
            }, 'Audience Live Cards QR'),
            el('button', {
              type: 'button',
              class: 'btn',
              'data-player-operator-qr': '1',
              'data-tip': 'Open Dad’s private 1:1 Concert Mode Phone Remote QR & 6-digit Operator PIN (only open when facing away from the audience).',
              onclick: () => ctx.openOperatorRemoteModal(),
            }, 'Dad’s Private Remote QR'),
          ),
          el('div', {
            class: 'row',
            style: 'gap:8px;justify-content:center;flex-wrap:wrap;padding-top:12px;border-top:1px solid var(--border)',
          },
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-player-switch-relay': '1',
              'data-tip': 'Unlock Cloud Relay (if you started offline) or import an updated PBRELAY1 setup pack.',
              onclick: () => ctx.openImportRelaySetupModal({
                reason: 'unconfigured',
                onImported: () => { void refreshRelayConfig().then(() => renderLaunchScreen()); },
              }),
            }, relayUnlocked ? 'Switch / Update Relay Setup…' : 'Unlock Cloud Relay…'),
            relayUnlocked && state.loaded.project.relayRoom?.roomId && !isConcluded && el('button', {
              type: 'button',
              class: 'btn sm',
              'data-player-conclude': '1',
              'data-tip': 'Mark this concert as Concluded on the Cloud Relay: shows a warm farewell on audience phones and locks stale QR codes for 90 days.',
              onclick: async () => {
                if (!ctx.loaded) return;
                const ok = await confirmBox(
                  'Conclude This Concert on Cloud Relay?',
                  `All connected phones will see a warm "Thank you for attending ${ctx.loaded.project.title}!" farewell screen and old QR codes will report that the concert has ended.`,
                  'Conclude Concert',
                );
                if (!ok) return;
                try {
                  const res = await bridge.concludeRelayRoom(ctx.loaded.dir, ctx.loaded.project);
                  ctx.loaded = res.state;
                  if (initState) initState.loaded = res.state;
                  showConcludedLocally = true;
                  toast('Concert marked Concluded on Cloud Relay ✓', 'ok');
                  renderLaunchScreen();
                } catch (e: any) {
                  toast(e?.message || 'Could not conclude Relay room.', 'err');
                }
              },
            }, 'Conclude Show on Relay'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-player-open-other': '1',
              'data-tip': 'Switch to another exported concert folder from your USB drive or computer.',
              onclick: () => void handlePickAnotherConcert(),
            }, 'Open Another Concert…'),
            el('button', {
              type: 'button',
              class: 'btn sm danger',
              'data-player-quit': '1',
              'data-tip': 'Quit Concert Player and immediately wipe all Relay credentials from memory.',
              onclick: () => void handleQuitPlayer(),
            }, 'Quit Concert Player'),
          ),
          el('p', { class: 'muted', style: 'margin:0;text-align:center;font-size:0.84em' },
            'RAM-Only Security: No settings, passwords, or Relay keys are saved on this computer.',
          ),
        ),
      ),
    );
    return;
  }

  // Case 3: Direct Startup PBRELAY1 Unlock Gate (Zero Settings UI!)
  const showingPrebundled = Boolean(prebundledPack) && !useCustomRelayInput;
  const fileInput = el('input', {
    type: 'file',
    accept: '.pbrelay,.json,.txt,image/png,image/jpeg,image/webp',
    style: 'display:none',
    onchange: (e: Event) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (f) handlePickedRelayFile(f);
    },
  }) as HTMLInputElement;

  const dropZone = el('div', {
    class: 'col',
    'data-player-dropzone': '1',
    'data-tip': 'Drag & drop or click to select your encrypted .pbrelay file or QR code image.',
    style: 'border:2px dashed var(--border-strong);border-radius:10px;padding:12px 14px;background:var(--surface-2);align-items:center;text-align:center;gap:6px;cursor:pointer',
    onclick: () => fileInput.click(),
    ondragover: (e: DragEvent) => { e.preventDefault(); (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent)'; },
    ondragleave: (e: DragEvent) => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-strong)'; },
    ondrop: (e: DragEvent) => {
      e.preventDefault();
      (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-strong)';
      const f = e.dataTransfer?.files?.[0];
      if (f) handlePickedRelayFile(f);
    },
  },
    el('strong', { style: 'font-size:0.95em' },
      decodingQrImg ? 'Scanning QR image…' : (relaySourceLabel || 'Drop .pbrelay File or QR Image Here'),
    ),
    el('button', {
      type: 'button',
      class: 'btn sm',
      'data-player-browse-pbrelay': '1',
      'data-tip': 'Browse your laptop or USB drive for the encrypted .pbrelay setup file or QR photo.',
      onclick: (e: Event) => { e.stopPropagation(); fileInput.click(); },
    }, 'Choose .pbrelay File or QR Image…'),
    fileInput,
  );

  const pasteBox = el('textarea', {
    class: 'input',
    rows: 2,
    style: 'width:100%;font-family:monospace;font-size:0.84em;resize:vertical',
    placeholder: '…or paste the WhatsApp message (or just the PBRELAY1.… code) right here',
    value: relaySourceLabel ? '' : rawRelayPayload,
    'data-player-paste': '1',
    'data-tip': 'Paste either the entire WhatsApp setup message or just the PBRELAY1.… code — the encrypted token is extracted automatically.',
    oninput: (e: Event) => {
      rawRelayPayload = (e.target as HTMLTextAreaElement).value;
      relaySourceLabel = '';
    },
  }) as HTMLTextAreaElement;

  const passInput = el('input', {
    class: 'input',
    type: showPassphrase ? 'text' : 'password',
    style: 'flex:1;min-width:220px;font-size:1.06em;font-weight:700',
    placeholder: 'Enter spoken family passcode',
    value: relayPassphrase,
    'data-player-passphrase': '1',
    'data-tip': 'Type the spoken family passcode to decrypt your Cloud Concert Relay into memory and start Concert Mode.',
    oninput: (e: Event) => { relayPassphrase = (e.target as HTMLInputElement).value; },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') void handleUnlockAndStart(); },
  }) as HTMLInputElement;

  appRoot.replaceChildren(
    el('div', {
      style: 'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--bg)',
      'data-player-launch-screen': '1',
    },
      el('div', { class: 'card col', style: 'max-width:700px;width:100%;padding:26px 28px;gap:16px' },
        renderConcertOverviewHero(state),
        el('div', {
          class: 'col',
          style: 'gap:12px;padding:16px 18px;border-radius:12px;background:var(--surface-2);border:1.5px solid var(--border-strong)',
          'data-player-relay-card': '1',
        },
          el('div', { class: 'row-between', style: 'gap:8px;flex-wrap:wrap' },
            el('strong', { style: 'font-family:var(--font-serif);font-size:1.12em' }, 'Connect Live Cloud Relay (Phone Remote & Audience Cards)'),
            el('span', { class: 'badge', style: 'font-size:0.8em' }, 'RAM-Only · Zero Footprint'),
          ),
          showingPrebundled
            ? el('div', { class: 'row-between', style: 'gap:8px;flex-wrap:wrap;padding:9px 12px;border-radius:8px;background:var(--surface);border:1px solid var(--border)' },
                el('span', { style: 'font-weight:700;color:var(--ok)' }, '✓ Encrypted Relay Setup Pack included in this concert'),
                el('button', {
                  type: 'button',
                  class: 'btn sm',
                  'data-player-use-custom-pack': '1',
                  'data-tip': 'Upload a newer .pbrelay file, QR photo, or paste a WhatsApp code if the Relay secret was rotated after this concert was exported.',
                  onclick: () => { useCustomRelayInput = true; unlockStatusMsg = ''; renderLaunchScreen(); },
                }, 'Use Different .pbrelay / WhatsApp…'),
              )
            : el('div', { class: 'col', style: 'gap:10px' },
                prebundledPack && el('div', { class: 'row', style: 'justify-content:flex-end' },
                  el('button', {
                    type: 'button',
                    class: 'btn sm',
                    'data-player-use-bundled-pack': '1',
                    'data-tip': 'Switch back to the encrypted Relay Setup Pack bundled inside this concert.',
                    onclick: () => { useCustomRelayInput = false; unlockStatusMsg = ''; renderLaunchScreen(); },
                  }, '← Use Included Setup Pack'),
                ),
                dropZone,
                el('label', { class: 'col', style: 'gap:4px' },
                  el('strong', { style: 'font-size:0.9em' }, 'Or Paste WhatsApp Setup Message / PBRELAY1.… Code:'),
                  pasteBox,
                ),
              ),
          el('div', { class: 'col', style: 'gap:6px' },
            el('strong', { style: 'font-size:0.95em' }, 'Spoken Family Passcode:'),
            el('div', { class: 'row', style: 'gap:8px' },
              passInput,
              el('button', {
                type: 'button',
                class: 'btn sm',
                'data-player-toggle-pass': '1',
                'data-tip': 'Show or hide the spoken passcode while typing.',
                onclick: () => { showPassphrase = !showPassphrase; renderLaunchScreen(); },
              }, showPassphrase ? 'Hide' : 'Show'),
            ),
          ),
          unlockStatusMsg && el('div', {
            class: `badge ${unlockStatusKind === 'ok' ? 'ok' : unlockStatusKind === 'err' ? 'err' : ''}`,
            style: 'align-self:flex-start;white-space:normal;border-radius:10px;padding:7px 12px',
            'data-player-unlock-status': '1',
          }, unlockStatusMsg),
          el('div', { class: 'row-between', style: 'gap:10px;flex-wrap:wrap;margin-top:2px' },
            el('span', { class: 'muted', style: 'font-size:0.85em' }, 'Key stays strictly in RAM and disappears when you quit.'),
            el('button', {
              type: 'button',
              class: 'btn ok',
              style: 'font-size:1.05em;padding:10px 20px',
              disabled: unlockBusy || decodingQrImg,
              'data-player-unlock-start': '1',
              'data-tip': 'Decrypt your Cloud Relay setup into memory, connect to the Relay server, and jump straight into Concert Mode.',
              onclick: () => void handleUnlockAndStart(),
            }, unlockBusy ? 'Unlocking & Connecting…' : 'Unlock Relay & Start Concert'),
          ),
        ),
        el('div', { class: 'row-between', style: 'gap:10px;flex-wrap:wrap;padding-top:4px' },
          el('button', {
            type: 'button',
            class: 'btn',
            'data-player-start-offline': '1',
            'data-tip': 'Skip Cloud Relay and start Concert Mode immediately 100% offline (useful if hall Wi-Fi is unavailable — you can still unlock Relay later).',
            onclick: () => enterConcertMode(),
          }, svgIcon('play'), 'Start Offline (Without Cloud Relay)'),
          el('div', { class: 'row', style: 'gap:8px' },
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-player-open-other': '1',
              'data-tip': 'Pick a different exported concert folder from your USB drive or laptop.',
              onclick: () => void handlePickAnotherConcert(),
            }, 'Open Another Concert…'),
            el('button', {
              type: 'button',
              class: 'btn sm',
              'data-player-quit': '1',
              'data-tip': 'Close Concert Player cleanly.',
              onclick: () => void handleQuitPlayer(),
            }, 'Quit'),
          ),
        ),
      ),
    ),
  );

  // Focus spoken passcode input automatically when pre-bundled pack is ready!
  if (showingPrebundled && !unlockBusy) {
    window.setTimeout(() => passInput.focus(), 40);
  }
}

async function boot(): Promise<void> {
  initTooltipSystem(() => true);
  bridge.onRelayStatus((st) => {
    relayLiveStatus = st;
    if (!concertOverlay && hasEnteredConcertOnce) renderLaunchScreen();
  });
  bridge.onSecondInstance?.(() => {
    toast('Concert Player is already open!', 'info');
  });

  try {
    initState = (await bridge.playerInit?.()) || null;
    ctx.loaded = initState?.loaded || null;
    ctx.settings = buildPortableSettings(initState);
    if (initState?.loaded?.project?.title) {
      document.title = `Concert Player · ${initState.loaded.project.title}`;
    }
  } catch (err: any) {
    toast(String(err?.message || err || 'Could not initialize Concert Player.'), 'err');
  }
  renderLaunchScreen();
}

void boot();

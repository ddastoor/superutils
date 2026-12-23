// Main Entrypoint for Program Builder Desktop ("Aged Oak & Classy Concert Hall" Shell).
import { setIdle } from '../../../src/lifecycle';
import { todayIsoDate, type ProgressEvent } from '../../../src/lib/program-desktop';

// Desktop app is always an active studio (unlike SuperUtils Web's multi-tab router, never auto-terminate shared workers!)
setIdle(false);
import { fmtHumanDuration } from '../../../src/lib/program-notes';
import { el, type ActiveTab, type AppCtx } from './app-ctx';
import { renderAttendanceTab } from './attendance-view';
import { renderAudioVideoTab } from './audio-video-view';
import {
  showConcertHandoffModal,
  showModal,
  showMyProgramsModal,
  showPrintModal,
  showQuickGuideModal,
  showReuseModal,
  showSetupModal,
  showUsbExportModal,
  showVoiceManagerModal,
  showWikiModal,
} from './modals';
import { renderNotesTab } from './notes-view';
import { mountStageOverlay } from './rehearsal-concert';
import { renderSettingsTab } from './settings-view';

const appRoot = document.getElementById('app')!;
const _rawBridge = window.programDesktop;

if (!_rawBridge) {
  appRoot.innerHTML = '<div style="padding:40px;font-family:system-ui"><h2>Program Builder Desktop</h2><p>Desktop bridge not available.</p></div>';
  throw new Error('window.programDesktop bridge missing');
}
const bridge = _rawBridge;

const toastWrap = el('div', { class: 'toast-wrap', role: 'status', 'aria-live': 'polite' });
document.body.append(toastWrap);

let deliverMenuOpen = false;
let stageMode: { mode: 'rehearsal' | 'concert'; startIndex?: number } | null = null;
let stageOverlayEl: HTMLElement | null = null;
let updateBannerVersion: string | null = null;
let updateBannerUrl = '';
let localCancelFn: (() => void) | null = null;
let clearProgressTimer: number | null = null;
let rendering = false;
let saveInFlight = false;
let saveQueuedLabel: string | null | undefined = undefined;
let renderQueued = false;
let lastRenderedTab: ActiveTab | null = null;
let lastRenderedProjectDir: string | null = null;

function buildActivityBar(job: ProgressEvent): HTMLElement {
  const indet = job.pct < 0 && !job.done;
  const pctClamped = Math.max(0, Math.min(100, Math.round(job.pct)));
  return el('div', { class: 'activity-bar', role: 'status' },
    el('div', { class: 'activity-info' },
      el('div', { class: 'activity-title' }, job.title),
      el('div', { class: 'activity-detail' }, job.detail || ''),
    ),
    el('div', { class: 'progress-track' },
      el('div', { class: `progress-fill${indet ? ' indeterminate' : ''}`, style: indet ? '' : `width:${pctClamped}%` }),
    ),
    !indet && el('strong', null, `${pctClamped}%`),
    job.cancellable && !job.done && el('button', {
      type: 'button', class: 'btn sm danger', onclick: () => ctx.cancelActiveJob(),
    }, 'Cancel'),
  );
}

/** Updates top progress bar AND every inline `[data-live-progress]` bar smoothly without nuking DOM focus! */
function syncProgressDom(job: ProgressEvent | null): void {
  const slot = document.getElementById('pb-activity-slot');
  if (slot) {
    if (job) slot.replaceChildren(buildActivityBar(job));
    else slot.replaceChildren();
  }
  if (!job) return;
  const indet = job.pct < 0 && !job.done;
  const pctClamped = Math.max(0, Math.min(100, Math.round(job.pct)));
  document.querySelectorAll('[data-live-progress]').forEach((box) => {
    const t = box.querySelector('[data-lp-title]');
    const d = box.querySelector('[data-lp-detail]');
    const f = box.querySelector('[data-lp-fill]') as HTMLElement | null;
    const p = box.querySelector('[data-lp-pct]') as HTMLElement | null;
    const c = box.querySelector('[data-lp-cancel]') as HTMLElement | null;
    if (t) t.textContent = job.title;
    if (d) d.textContent = job.detail || '';
    if (f) {
      f.classList.toggle('indeterminate', indet);
      f.style.width = indet ? '' : `${pctClamped}%`;
    }
    if (p) {
      p.style.display = indet ? 'none' : '';
      p.textContent = `${pctClamped}%`;
    }
    if (c && job.done) c.style.display = 'none';
  });
}

const ctx: AppCtx = {
  bridge,
  settings: null as any,
  loaded: null,
  voices: [],
  voicesTotalBytes: 0,
  activeTab: 'program',
  activeItemId: null,
  activeJob: null,
  activeItemProgressId: null,
  savedLabel: 'All changes saved ✓',

  setLocalProgress(ev: ProgressEvent | null, opts?: { itemId?: string | null; onCancel?: () => void }) {
    if (clearProgressTimer) { window.clearTimeout(clearProgressTimer); clearProgressTimer = null; }
    ctx.activeJob = ev;
    localCancelFn = opts?.onCancel || null;
    if (opts && 'itemId' in opts) ctx.activeItemProgressId = opts.itemId ?? null;
    if (!ev) ctx.activeItemProgressId = null;
    syncProgressDom(ev);
    if (ev?.done) {
      const doneId = ev.jobId;
      clearProgressTimer = window.setTimeout(() => {
        if (ctx.activeJob?.jobId === doneId) {
          ctx.activeJob = null;
          localCancelFn = null;
          syncProgressDom(null);
        }
      }, 2600);
    }
  },

  cancelActiveJob() {
    if (localCancelFn) {
      const fn = localCancelFn;
      localCancelFn = null;
      fn();
    } else if (ctx.activeJob?.jobId) {
      void bridge.cancelJob(ctx.activeJob.jobId);
    }
  },

  toast(msg: string, kind: 'info' | 'ok' | 'err' = 'info') {
    while (toastWrap.children.length >= 2) toastWrap.firstElementChild?.remove();
    const t = el('div', { class: `toast ${kind}` }, msg);
    toastWrap.append(t);
    window.setTimeout(() => t.remove(), 3400);
  },

  confirm(title: string, message: string, confirmLabel = 'Confirm', danger = false): Promise<boolean> {
    return new Promise((resolve) => {
      let resolved = false;
      const done = (v: boolean) => { if (!resolved) { resolved = true; close(); resolve(v); } };
      const body = el('p', { style: 'margin:0;white-space:pre-line;line-height:1.55' }, message);
      const cancelBtn = el('button', { type: 'button', class: 'btn', onclick: () => done(false) }, 'Cancel');
      const okBtn = el('button', { type: 'button', class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => done(true) }, confirmLabel);
      const close = showModal(title, body, [cancelBtn, okBtn], () => { if (!resolved) { resolved = true; resolve(false); } });
    });
  },

  async saveProjectNow(checkpointLabel?: string) {
    if (!ctx.loaded) return;
    if (saveInFlight) {
      saveQueuedLabel = checkpointLabel ?? saveQueuedLabel ?? null;
      return;
    }
    saveInFlight = true;
    ctx.savedLabel = 'Saving…';
    try {
      let nextLabel: string | undefined = checkpointLabel;
      while (ctx.loaded) {
        const saved = await bridge.saveProject(ctx.loaded.dir, ctx.loaded.project, nextLabel);
        // Preserve live ctx.loaded.project object identity so active DOM input/button closures
        // (e.g. Remove Card, Remove Talk Marker, Remove Guest, RSVP pills) never mutate a detached stale object!
        if (ctx.loaded && ctx.loaded.dir === saved.dir) {
          ctx.loaded.built = saved.built;
          ctx.loaded.rawBuilt = saved.rawBuilt;
          ctx.loaded.clipsOnDisk = saved.clipsOnDisk;
          ctx.loaded.history = saved.history;
          const byId = new Map(saved.project.items.map((it) => [it.id, it.diskFile]));
          for (const it of ctx.loaded.project.items) {
            const df = byId.get(it.id);
            if (df) it.diskFile = df;
            else delete it.diskFile;
          }
        } else {
          ctx.loaded = saved;
        }
        if (saveQueuedLabel === undefined) break;
        nextLabel = saveQueuedLabel || undefined;
        saveQueuedLabel = undefined;
      }
      ctx.savedLabel = 'All changes saved ✓';
      const pill = document.querySelector('[data-saved-pill]');
      if (pill) pill.textContent = ctx.savedLabel;
    } catch (e: any) {
      ctx.savedLabel = 'Save error';
      ctx.toast(e?.message || 'Could not save program.', 'err');
    } finally {
      saveInFlight = false;
      saveQueuedLabel = undefined;
    }
  },

  async refreshVoices() {
    const res = await bridge.listVoices();
    ctx.voices = res.voices;
    ctx.voicesTotalBytes = res.totalBytes;
  },

  openMyProgramsModal: () => showMyProgramsModal(ctx),
  openVoiceManagerModal: () => showVoiceManagerModal(ctx),
  openPrintModal: (kind) => showPrintModal(ctx, kind),
  openWikiModal: (opts) => showWikiModal(ctx, opts),
  openReuseModal: () => showReuseModal(ctx),
  openUsbExportModal: (mode = 'usb') => showUsbExportModal(ctx, mode),
  openConcertHandoffModal: () => showConcertHandoffModal(ctx),
  openQuickGuideModal: () => showQuickGuideModal(ctx),

  openRehearsal(startIndex?: number) {
    if (!ctx.loaded) return;
    stageMode = { mode: 'rehearsal', startIndex };
    mountStage();
  },

  openConcertMode(startIndex?: number) {
    if (!ctx.loaded) return;
    stageMode = { mode: 'concert', startIndex };
    mountStage();
  },

  triggerAutoGDriveBackup(reason: string) {
    if (!ctx.settings?.gdriveAutoSync) return;
    void bridge.getGDriveStatus().then((st) => {
      if (st.signedIn && !st.syncing) {
        void bridge.syncGDriveNow(reason).catch(() => {});
      }
    });
  },

  render,
};

function mountStage() {
  stageOverlayEl?.remove();
  stageOverlayEl = null;
  if (!stageMode || !ctx.loaded) return;
  stageOverlayEl = mountStageOverlay(ctx, {
    mode: stageMode.mode,
    startIndex: stageMode.startIndex,
    onClose: (editItemId?: string) => {
      stageOverlayEl?.remove();
      stageOverlayEl = null;
      stageMode = null;
      if (editItemId) {
        ctx.activeTab = 'program';
        ctx.activeItemId = editItemId;
      }
      render();
    },
  });
  document.body.append(stageOverlayEl);
}

function applyThemeAndScale() {
  const s = ctx.settings;
  if (!s) return;
  document.body.classList.toggle('oak-dark', s.theme === 'dark');
  document.body.classList.toggle('oak-light', s.theme !== 'dark');
  document.body.classList.remove('scale-normal', 'scale-large', 'scale-xlarge');
  document.body.classList.add(`scale-${s.textScale || 'normal'}`);
}

function render(): void {
  if (rendering) {
    renderQueued = true;
    return;
  }
  rendering = true;
  try {
    renderInner();
  } finally {
    rendering = false;
    if (renderQueued) {
      renderQueued = false;
      queueMicrotask(() => render());
    }
  }
}

function renderInner(): void {
  applyThemeAndScale();
  const s = ctx.settings;
  const loaded = ctx.loaded;
  const project = loaded?.project;

  // Capture current scroll positions & open <details> sections BEFORE replacing DOM so clicking
  // any button/toggle/input inside a panel NEVER jumps the page back to the top!
  const sameView = lastRenderedTab === ctx.activeTab && lastRenderedProjectDir === (loaded?.dir || null);
  const prevMainScroll = sameView ? (appRoot.querySelector('.main-area')?.scrollTop ?? 0) : 0;
  const prevRailScroll = sameView ? (appRoot.querySelector('.order-rail')?.scrollTop ?? 0) : 0;
  const prevOpenDetails = new Set<string>();
  if (sameView) {
    appRoot.querySelectorAll('details[open]').forEach((det) => {
      const k = det.getAttribute('data-details-key') || det.querySelector('summary')?.textContent?.trim() || '';
      if (k) prevOpenDetails.add(k);
    });
  }
  lastRenderedTab = ctx.activeTab;
  lastRenderedProjectDir = loaded?.dir || null;

  const totalSec = loaded
    ? Object.values(loaded.built).reduce((acc, b) => acc + (b.durationSec || 0), 0)
    : 0;
  const targetSec = (project?.targetDurationMin || 0) * 60;
  const overTarget = targetSec > 0 && totalSec > targetSec;

  // ---- Aged Oak Top Header ----
  const tabs: Array<[ActiveTab, string]> = [
    ['program', 'Audio & Video'],
    ['notes', 'Program Notes'],
    ['attendance', 'Attendance'],
    ['settings', 'Settings'],
  ];

  const deliverWrap = el('div', { class: 'menu-wrap' },
    el('button', {
      type: 'button',
      class: 'oak-btn gold',
      onclick: () => { deliverMenuOpen = !deliverMenuOpen; render(); },
    }, 'Deliver / USB ▾'),
    deliverMenuOpen && el('div', { class: 'menu-pop' },
      el('button', {
        type: 'button', class: 'menu-item', onclick: () => { deliverMenuOpen = false; ctx.openUsbExportModal('usb'); render(); },
      }, el('strong', null, '1. Send Program to USB Disk'), el('span', null, 'Copies 01_, 02_, 03_ files + Concert Mode package (+ optional Notes & Attendance) to USB')),
      el('button', {
        type: 'button', class: 'menu-item', onclick: () => { deliverMenuOpen = false; ctx.openUsbExportModal('folder'); render(); },
      }, el('strong', null, '2. Export to Self-Contained Folder'), el('span', null, 'Saves all 01_, 02_, 03_ files + Concert Mode package (+ optional Notes & Attendance) into a new folder')),
      el('button', {
        type: 'button', class: 'menu-item', onclick: () => { deliverMenuOpen = false; ctx.openConcertHandoffModal(); render(); },
      }, el('strong', null, '3. Receive Show / Prepare Concert Laptop…'), el('span', null, 'Import a ready show from USB/folder onto this laptop, or sync from Drive & verify 100% offline')),
      el('button', {
        type: 'button', class: 'menu-item', onclick: async () => {
          deliverMenuOpen = false; render();
          if (!loaded) return;
          try {
            const res = await bridge.exportWholeShowMovie(loaded.dir, loaded.project);
            if (res) {
              ctx.toast(`Saved full-show movie (${fmtHumanDuration(res.durationSec)}) with chapters!`, 'ok');
              ctx.triggerAutoGDriveBackup('whole-show-movie');
            }
          } catch (e: any) { ctx.toast(e?.message || 'Movie export failed.', 'err'); }
        },
      }, el('strong', null, '4. Export Whole Show as One Movie (.mp4)'), el('span', null, 'Single continuous file with chapter skips — press Play once')),
      el('button', {
        type: 'button', class: 'menu-item', onclick: async () => {
          deliverMenuOpen = false; render();
          if (!loaded) return;
          try {
            const res = await bridge.exportAudienceTakeHomePack(loaded.dir, loaded.project);
            if (res) {
              ctx.toast(`Saved Audience Take-Home Pack to "${res.destDir}"!`, 'ok');
              ctx.triggerAutoGDriveBackup('take-home-pack');
            }
          } catch (e: any) { ctx.toast(e?.message || 'Take-Home export failed.', 'err'); }
        },
      }, el('strong', null, '5. Save Audience Take-Home Pack'), el('span', null, 'Program_Notes.pdf + clickable listening list for guests')),
    ),
  );

  const header = el('header', { class: 'oak-header' },
    el('div', { class: 'oak-row' },
      el('div', { class: 'brand-wrap' },
        el('button', { type: 'button', class: 'oak-btn', onclick: () => ctx.openMyProgramsModal() }, '☰ My Programs'),
        el('span', { class: 'brand-title' }, 'Program Builder'),
        el('span', { class: 'saved-pill', 'data-saved-pill': '1' }, ctx.savedLabel),
      ),
      el('nav', { class: 'oak-tabs', role: 'tablist', 'aria-label': 'Main views' },
        ...tabs.map(([id, lbl]) =>
          el('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': String(ctx.activeTab === id),
            class: `oak-tab ${ctx.activeTab === id ? 'on' : ''}`,
            onclick: () => { deliverMenuOpen = false; ctx.activeTab = id; render(); },
          }, lbl),
        ),
      ),
      el('div', { class: 'row' },
        el('button', { type: 'button', class: 'oak-btn', onclick: () => ctx.openRehearsal() }, 'Rehearse'),
        el('button', { type: 'button', class: 'oak-btn stage', onclick: () => ctx.openConcertMode() }, '▶ Concert Mode'),
        deliverWrap,
        el('button', {
          type: 'button', class: 'oak-btn', title: 'Switch between calm Simple View and All Features',
          onclick: async () => { ctx.settings = await bridge.saveSettings({ simpleMode: !s.simpleMode }); render(); },
        }, s?.simpleMode ? 'Simple View' : 'All Features'),
        el('button', {
          type: 'button', class: 'oak-btn', title: 'Cycle text size (Normal / Large / Extra Large)',
          onclick: async () => {
            const next = s.textScale === 'normal' ? 'large' : s.textScale === 'large' ? 'xlarge' : 'normal';
            ctx.settings = await bridge.saveSettings({ textScale: next });
            render();
          },
        }, s?.textScale === 'xlarge' ? 'A++' : s?.textScale === 'large' ? 'A+' : 'A'),
        el('button', {
          type: 'button', class: 'oak-btn', title: 'Switch Daylight Concert Hall / Evening Dark Oak',
          onclick: async () => { ctx.settings = await bridge.saveSettings({ theme: s.theme === 'dark' ? 'light' : 'dark' }); render(); },
        }, s?.theme === 'dark' ? '☀' : '☾'),
        el('button', { type: 'button', class: 'oak-btn', title: '1-Page Printable Quick Guide', onclick: () => ctx.openQuickGuideModal() }, '?'),
      ),
    ),
    // Live Program Metadata Row (Editable Title, Concert Date, Time, Venue + Runtime Counter!)
    project && el('div', { class: 'meta-strip' },
      el('input', {
        class: 'meta-input title',
        'aria-label': 'Program title',
        placeholder: 'Program Title (e.g. Evening with Beethoven)',
        value: project.title,
        onchange: async (e: Event) => {
          const val = (e.target as HTMLInputElement).value.trim();
          if (val && loaded) {
            ctx.loaded = await bridge.renameProjectFolder(loaded.dir, val, project.eventDate);
            ctx.toast(`Renamed program to "${val}"`, 'ok');
            render();
          }
        },
      }),
      el('input', {
        class: 'meta-input date',
        type: 'date',
        'aria-label': 'Concert date',
        value: project.eventDate || todayIsoDate(),
        onchange: async (e: Event) => {
          project.eventDate = (e.target as HTMLInputElement).value;
          await ctx.saveProjectNow();
        },
      }),
      el('input', {
        class: 'meta-input time',
        'aria-label': 'Concert time',
        placeholder: 'Time (6:30 PM)',
        value: project.eventTime || '',
        onchange: async (e: Event) => {
          project.eventTime = (e.target as HTMLInputElement).value;
          await ctx.saveProjectNow();
        },
      }),
      el('input', {
        class: 'meta-input venue',
        'aria-label': 'Concert venue',
        placeholder: 'Venue / Hall',
        value: project.venue || '',
        onchange: async (e: Event) => {
          project.venue = (e.target as HTMLInputElement).value;
          await ctx.saveProjectNow();
        },
      }),
      el('span', { class: `runtime-pill ${overTarget ? 'over' : ''}` },
        `${project.items.length} ${project.items.length === 1 ? 'segment' : 'segments'}${totalSec > 0 ? ` · ${fmtHumanDuration(totalSec)}` : ''}${overTarget ? ` (over ${project.targetDurationMin}m goal)` : ''}`,
      ),
    ),
  );

  // ---- Persistent Visual Download / Activity Progress Strip (updated in-place!) ----
  const activitySlot = el('div', { id: 'pb-activity-slot' }, ctx.activeJob ? buildActivityBar(ctx.activeJob) : null);

  // ---- Gentle App Update Banner ----
  const updBanner = updateBannerVersion
    ? el('div', { class: 'activity-bar' },
        el('strong', null, `New Program Builder desktop version (${updateBannerVersion}) is available!`),
        el('button', { type: 'button', class: 'btn sm primary', onclick: () => void bridge.openExternalUrl(updateBannerUrl) }, 'Download Update'),
        el('button', { type: 'button', class: 'btn sm', onclick: () => { updateBannerVersion = null; render(); } }, 'Later'),
      )
    : null;

  // ---- Active Tab Content ----
  const mainArea = el('main', { class: 'main-area' });
  if (ctx.activeTab === 'program') mainArea.append(renderAudioVideoTab(ctx));
  else if (ctx.activeTab === 'notes') mainArea.append(renderNotesTab(ctx));
  else if (ctx.activeTab === 'attendance') mainArea.append(renderAttendanceTab(ctx));
  else mainArea.append(renderSettingsTab(ctx));

  appRoot.replaceChildren(el('div', { class: 'shell' }, header, updBanner, activitySlot, mainArea));

  // Restore open <details> & exact scroll positions synchronously before browser paint (zero jump!)
  if (sameView) {
    if (prevOpenDetails.size) {
      appRoot.querySelectorAll('details').forEach((det) => {
        const k = det.getAttribute('data-details-key') || det.querySelector('summary')?.textContent?.trim() || '';
        if (k && prevOpenDetails.has(k)) det.setAttribute('open', '');
      });
    }
    const restoreScroll = () => {
      const nextMain = appRoot.querySelector('.main-area') as HTMLElement | null;
      if (nextMain && prevMainScroll > 0) nextMain.scrollTop = prevMainScroll;
      const nextRail = appRoot.querySelector('.order-rail') as HTMLElement | null;
      if (nextRail && prevRailScroll > 0) nextRail.scrollTop = prevRailScroll;
    };
    restoreScroll();
    window.requestAnimationFrame(restoreScroll);
  }
}

// ------------------------------------------------------------------ Bootstrap

bridge.onProgress((ev: ProgressEvent) => {
  if (clearProgressTimer) { window.clearTimeout(clearProgressTimer); clearProgressTimer = null; }
  localCancelFn = null;
  ctx.activeJob = ev;
  syncProgressDom(ev);
  if (ev.done) {
    const doneId = ev.jobId;
    clearProgressTimer = window.setTimeout(() => {
      if (ctx.activeJob?.jobId === doneId) {
        ctx.activeJob = null;
        syncProgressDom(null);
      }
    }, 2800);
  }
});

async function boot() {
  ctx.settings = await bridge.getSettings();
  await ctx.refreshVoices();

  // Open last program, or existing program, or seed the friendly Sample Concert ("Evening with Beethoven")!
  const existing = await bridge.listProjects();
  if (ctx.settings.lastProjectDir && existing.some((p) => p.dir === ctx.settings.lastProjectDir)) {
    ctx.loaded = await bridge.openProject(ctx.settings.lastProjectDir);
  } else if (existing.length > 0) {
    ctx.loaded = await bridge.openProject(existing[0].dir);
  } else {
    ctx.loaded = await bridge.createProject({
      title: 'Sample Concert — Evening with Beethoven',
      eventDate: todayIsoDate(),
      seedSample: true,
    });
  }
  ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
  render();

  // Check if one-time automatic studio setup is needed (yt-dlp, ffmpeg, Core Kokoro)
  const toolStatus = await bridge.getToolingStatus();
  if (!toolStatus.ready) {
    showSetupModal(ctx, toolStatus, () => render());
  }

  // Gentle background update check + automatic startup Google Drive sync
  void bridge.checkAppUpdate().then((u) => {
    if (u.updateAvailable) { updateBannerVersion = u.latestVersion; updateBannerUrl = u.downloadUrl; render(); }
  }).catch(() => {});

  if (ctx.settings.gdriveAutoSync) {
    void bridge.getGDriveStatus().then((st) => {
      if (st.signedIn) {
        void bridge.syncGDriveNow('startup').then(async (res) => {
          if (res.newProjectsPulled.length) {
            ctx.toast(`Pulled ${res.newProjectsPulled.length} program(s) from Google Drive!`, 'ok');
          }
          if (ctx.loaded) {
            ctx.loaded = await bridge.openProject(ctx.loaded.dir);
            render();
          }
        }).catch(() => {});
      }
    });
  }
}

void boot();

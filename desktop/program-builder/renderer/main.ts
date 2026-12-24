// Main Entrypoint for Program Builder Desktop ("Aged Oak & Classy Concert Hall" Shell).
import { setIdle } from '../../../src/lifecycle';
import { isPlayableKind } from '../../../src/lib/program';
import {
  evaluateProjectBuildStatus,
  getTopologicalBuildOrder,
  todayIsoDate,
  type ProgressEvent,
  type ProjectBuildEval,
} from '../../../src/lib/program-desktop';

// Desktop app is always an active studio (unlike SuperUtils Web's multi-tab router, never auto-terminate shared workers!)
setIdle(false);
import { fmtHumanDuration } from '../../../src/lib/program-notes';
import { el, svgIcon, type ActiveTab, type AppCtx } from './app-ctx';
import { renderAttendanceTab } from './attendance-view';
import {
  buildSegmentForCtx,
  flushPendingAudioSave,
  getPendingMicInfo,
  renderAudioVideoTab,
  stopTtsPreviewAudio,
} from './audio-video-view';
import {
  hasOpenModal,
  positionPopoverMenu,
  showAboutModal,
  showConcertHandoffModal,
  showModal,
  showMyProgramsModal,
  showPrintModal,
  showProjectGuardModal,
  showQuickGuideModal,
  showReuseModal,
  showSetupModal,
  showUsbExportModal,
  showVoiceManagerModal,
  showWikiModal,
} from './modals';
import { flushPendingNotesSave, renderNotesTab } from './notes-view';
import { mountStageOverlay } from './rehearsal-concert';
import { renderSettingsTab } from './settings-view';
import { hideTooltipNow, initTooltipSystem } from './tooltips';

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
let updateInstalling = false;
let updateErrorMsg = '';
let projectBuildCancelled = false;
let localCancelFn: (() => void) | null = null;
let clearProgressTimer: number | null = null;
let rendering = false;
let saveInFlight = false;
let saveQueuedLabel: string | null | undefined = undefined;
let renderQueued = false;
let lastRenderedTab: ActiveTab | null = null;
let lastRenderedProjectDir: string | null = null;
let gdriveSignedIn = false;
let gdriveEmail = '';
let gdriveSyncing = false;
let gdriveLastSyncedLabel = '';
let gdriveSyncedPulse = false;
let gdriveIdleTimer: number | null = null;
let gdrivePulseTimer: number | null = null;

function getCloudBtnMeta(): { label: string; title: string; disabled: boolean; gold: boolean } {
  if (gdriveSyncing) {
    return { label: '☁ Syncing…', title: 'Syncing all programs with Google Drive…', disabled: true, gold: false };
  }
  if (gdriveSyncedPulse) {
    return {
      label: '☁ Synced ✓',
      title: gdriveLastSyncedLabel ? `Synced with Google Drive at ${gdriveLastSyncedLabel}` : 'Synced with Google Drive',
      disabled: false,
      gold: true,
    };
  }
  if (gdriveSignedIn) {
    return {
      label: '☁ Sync',
      title: `Sync all programs with Google Drive now (${gdriveEmail || 'Connected'}${gdriveLastSyncedLabel ? ` · Last synced ${gdriveLastSyncedLabel}` : ''})`,
      disabled: false,
      gold: false,
    };
  }
  return {
    label: '☁ Cloud Sync',
    title: 'Sign in with Google Drive in Settings to back up & sync all programs automatically',
    disabled: false,
    gold: false,
  };
}

function syncCloudButtonDom(): void {
  const btn = document.querySelector('[data-sync-btn]') as HTMLButtonElement | null;
  if (!btn) return;
  const meta = getCloudBtnMeta();
  btn.textContent = meta.label;
  btn.setAttribute('data-tip', meta.title);
  btn.removeAttribute('title');
  btn.disabled = meta.disabled;
  btn.classList.toggle('gold', meta.gold);
}

function buildActivityBar(job: ProgressEvent): HTMLElement {
  const indet = job.pct < 0 && !job.done;
  const pctClamped = Math.max(0, Math.min(100, Math.round(job.pct)));
  return el('div', { class: 'activity-bar', role: 'status' },
    el('div', { class: 'activity-info' },
      el('div', { class: 'activity-title' }, job.title),
      job.detail && el('div', { class: 'activity-detail' }, job.detail),
    ),
    el('div', { class: 'progress-track' },
      el('div', { class: `progress-fill${indet ? ' indeterminate' : ''}`, style: indet ? '' : `width:${pctClamped}%` }),
    ),
    !indet && el('strong', { class: 'activity-pct' }, `${pctClamped}%`),
    job.cancellable && !job.done && el('button', {
      type: 'button',
      class: 'btn sm danger',
      'data-activity-cancel': '1',
      'data-tip': 'Stop this task safely without harming your saved program.',
      onclick: () => ctx.cancelActiveJob(),
    }, 'Cancel'),
  );
}

function buildUpdateSlotBar(): HTMLElement | null {
  if (!updateBannerVersion && !updateErrorMsg) return null;
  if (updateErrorMsg) {
    return el('div', { class: 'activity-bar', 'data-update-banner': '1', 'data-update-error-banner': '1', role: 'status' },
      el('div', { class: 'activity-info' },
        el('strong', { class: 'activity-title', style: 'color:var(--err)' }, 'Update could not finish:'),
        el('span', { class: 'activity-detail' }, updateErrorMsg),
      ),
      el('button', {
        type: 'button',
        class: 'btn sm primary',
        'data-install-update-btn': '1',
        'data-tip': 'Try downloading and installing the update again.',
        onclick: () => void ctx.installAppUpdateNow(updateBannerUrl, updateBannerVersion || undefined),
      }, 'Retry Update'),
      updateBannerUrl && el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Download the installer directly in your web browser instead.',
        onclick: () => void bridge.openExternalUrl(updateBannerUrl),
      }, 'Open in Browser ↗'),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Dismiss this update error notice.',
        onclick: () => { updateErrorMsg = ''; syncProgressDom(ctx.activeJob); },
      }, 'Dismiss'),
    );
  }
  return el('div', { class: 'activity-bar', 'data-update-banner': '1', role: 'status' },
    el('div', { class: 'activity-info' },
      el('strong', { class: 'activity-title' }, `New Program Builder version (${updateBannerVersion}) is available!`),
    ),
    el('button', {
      type: 'button',
      class: 'btn sm primary',
      disabled: updateInstalling,
      'data-install-update-btn': '1',
      'data-tip': 'Automatically download the newest Program Builder installer and update cleanly — all your saved programs stay 100% safe.',
      onclick: () => void ctx.installAppUpdateNow(updateBannerUrl, updateBannerVersion || undefined),
    }, updateInstalling ? 'Downloading Update…' : 'Download & Install Update'),
    !updateInstalling && el('button', {
      type: 'button',
      class: 'btn sm',
      'data-tip': 'Open the download link in your regular web browser if you prefer to install manually.',
      onclick: () => void bridge.openExternalUrl(updateBannerUrl),
    }, 'Browser ↗'),
    !updateInstalling && el('button', {
      type: 'button',
      class: 'btn sm',
      'data-tip': 'Dismiss this update reminder for now (you can check for updates anytime in Settings).',
      onclick: () => { updateBannerVersion = null; syncProgressDom(ctx.activeJob); },
    }, 'Later'),
  );
}

/** Updates permanent fixed-height top status strip AND any modal `[data-live-progress]` bars smoothly with zero screen jump! */
function syncProgressDom(job: ProgressEvent | null): void {
  const slot = document.getElementById('pb-activity-slot');
  if (slot) {
    if (job) {
      slot.classList.add('is-active');
      slot.classList.remove('is-update');
      slot.replaceChildren(buildActivityBar(job));
    } else if (updateBannerVersion || updateErrorMsg) {
      slot.classList.remove('is-active');
      slot.classList.add('is-update');
      const upd = buildUpdateSlotBar();
      if (upd) slot.replaceChildren(upd); else slot.replaceChildren();
    } else {
      slot.classList.remove('is-active', 'is-update');
      slot.replaceChildren();
    }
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
  projectBuilding: false,
  savedLabel: 'All changes saved ✓',

  getProjectDagEval(): ProjectBuildEval | null {
    if (!ctx.loaded) return null;
    const mic = getPendingMicInfo();
    return evaluateProjectBuildStatus(
      ctx.loaded.project,
      ctx.loaded.built,
      ctx.loaded.rawBuilt,
      {
        pronunciationEnabled: ctx.settings?.pronunciationEnabled,
        pronunciationRules: ctx.settings?.pronunciationRules,
        pendingMicItemId: mic.itemId,
        pendingMicToken: mic.token,
      },
    );
  },

  syncProjectDagDom() {
    const projEval = ctx.getProjectDagEval();
    const pill = document.querySelector('[data-project-dag-pill]') as HTMLElement | null;
    const btn = document.querySelector('[data-build-project-btn]') as HTMLButtonElement | null;
    if (!projEval) return;
    if (pill) {
      if (ctx.projectBuilding) {
        pill.className = 'project-dag-pill warn';
        pill.textContent = 'Building Project…';
        pill.setAttribute('data-project-dag-status', 'building');
        pill.setAttribute('data-tip', 'Building project segments and finalizing Program Notes & running order…');
      } else {
        const cls = projEval.status === 'ready' ? 'ok' : projEval.status === 'empty' ? 'empty' : 'warn';
        pill.className = `project-dag-pill ${cls}`;
        pill.textContent = projEval.status === 'ready'
          ? 'Project Ready ✓'
          : projEval.status === 'empty'
            ? 'No Segments Yet'
            : projEval.pendingSegmentCount > 0
              ? `Project Needs Build (${projEval.pendingSegmentCount})`
              : 'Project Needs Rebuild';
        pill.setAttribute('data-project-dag-status', projEval.status);
        pill.setAttribute('data-tip', projEval.reason);
      }
    }
    if (btn) {
      const needsBuild = projEval.status === 'needs-build';
      btn.disabled = ctx.projectBuilding || !needsBuild;
      btn.className = `oak-btn build-proj${needsBuild && !ctx.projectBuilding ? ' active' : ''}`;
      btn.textContent = ctx.projectBuilding ? 'Building Project…' : 'Build Project';
      btn.setAttribute(
        'data-tip',
        ctx.projectBuilding
          ? 'Building all pending segments and finalizing the whole project…'
          : needsBuild
            ? `${projEval.reason} — skips already-built segments in 0 seconds and updates Program Notes & running order.`
            : projEval.status === 'ready'
              ? 'Entire project is completely built and up to date — automatically activates whenever any segment, order, concert detail, or Program Note changes.'
              : 'Add at least one Audio, Video, or Quiet Pause segment first to build the project.',
      );
    }
    const railPendingBtn = document.querySelector('[data-rail-build-pending="1"]') as HTMLButtonElement | null;
    if (railPendingBtn) {
      const canPending = projEval.pendingSegmentCount > 0 && !ctx.projectBuilding;
      railPendingBtn.disabled = !canPending;
      railPendingBtn.className = `btn sm ${canPending ? 'ok' : ''}`;
      railPendingBtn.textContent = ctx.projectBuilding ? 'Building…' : `Build Pending (${projEval.pendingSegmentCount})`;
    }
    const railRebuildAllBtn = document.querySelector('[data-rail-rebuild-all="1"]') as HTMLButtonElement | null;
    if (railRebuildAllBtn) {
      railRebuildAllBtn.disabled = ctx.projectBuilding || projEval.playableCount === 0;
    }
  },

  async buildProjectNow(opts?: { forceRebuildAll?: boolean }): Promise<boolean> {
    if (!ctx.loaded) return false;
    if (ctx.projectBuilding) {
      ctx.toast('Project build is already running…', 'info');
      return false;
    }
    const forceAll = Boolean(opts?.forceRebuildAll);
    await flushPendingAudioSave(ctx);
    await flushPendingNotesSave(ctx);
    const initialEval = ctx.getProjectDagEval();
    if (!initialEval) return false;
    if (initialEval.status === 'empty') {
      ctx.toast('Add at least one Audio, Video, or Quiet Pause segment before building the project.', 'info');
      return false;
    }
    if (!forceAll && initialEval.status === 'ready') {
      ctx.toast('Entire project is already built and up to date ✓', 'ok');
      return true;
    }

    if (forceAll && initialEval.readySegmentCount > 0) {
      const okConfirm = await ctx.confirm(
        `Rebuild All ${initialEval.playableCount} Segment${initialEval.playableCount === 1 ? '' : 's'} from Scratch?`,
        `This will rebuild ALL ${initialEval.playableCount} playable segment${initialEval.playableCount === 1 ? '' : 's'} in "${ctx.loaded.project.title}" from scratch (including ${initialEval.readySegmentCount} already marked Ready ✓) and re-finalize your whole project.\n\nYou can cancel anytime from the top progress bar.`,
        `Rebuild All ${initialEval.playableCount} Segment${initialEval.playableCount === 1 ? '' : 's'}`,
      );
      if (!okConfirm) return false;
    }

    const byId = new Map(ctx.loaded.project.items.map((x) => [x.id, x]));
    const targets = forceAll
      ? getTopologicalBuildOrder(ctx.loaded.project.items).map((id, idx) => {
          const it = byId.get(id)!;
          return { id: it.id, title: it.title || `Segment ${idx + 1}`, fileName: it.diskFile || it.title || `Segment ${idx + 1}` };
        })
      : initialEval.pendingSegments;

    ctx.projectBuilding = true;
    projectBuildCancelled = false;
    ctx.syncProjectDagDom();
    const totalToBuild = targets.length;
    let builtCount = 0;

    try {
      for (let i = 0; i < targets.length; i++) {
        if (projectBuildCancelled) {
          ctx.toast(`Build cancelled after ${builtCount} of ${totalToBuild} segment${totalToBuild === 1 ? '' : 's'}.`, 'info');
          return false;
        }
        const seg = targets[i];
        ctx.setLocalProgress(
          {
            jobId: `proj_seg_${i}`,
            kind: 'ffmpeg',
            title: `${forceAll ? 'Rebuilding All' : 'Building Project'} (${i + 1} of ${totalToBuild}): ${seg.title}`,
            detail: `Compiling ${seg.fileName}…`,
            pct: Math.round((i / (totalToBuild + 1)) * 90),
            cancellable: true,
          },
          { itemId: seg.id, onCancel: () => { projectBuildCancelled = true; } },
        );
        const ok = await buildSegmentForCtx(ctx, seg.id, { quiet: true, skipRender: true, force: forceAll });
        if (projectBuildCancelled) {
          ctx.toast(`Build cancelled after ${builtCount} of ${totalToBuild} segment${totalToBuild === 1 ? '' : 's'}.`, 'info');
          return false;
        }
        if (!ok) {
          ctx.activeTab = 'program';
          ctx.activeItemId = seg.id;
          ctx.toast(`Stopped project build at "${seg.title}" — fix this segment and try again.`, 'err');
          return false;
        }
        builtCount++;
      }

      // Finalize whole-project target (reconcile 01_/02_/03_, refresh Program_Notes.docx + playlist/order, verify all files, stamp builtProjectHash)
      ctx.setLocalProgress(
        {
          jobId: 'proj_finalize',
          kind: 'ffmpeg',
          title: `Finalizing "${ctx.loaded.project.title}"…`,
          detail: 'Verifying all numbered files & updating Program Notes…',
          pct: 94,
        },
        { itemId: null },
      );
      const { state, report } = await bridge.finalizeProjectBuild(ctx.loaded.dir, ctx.loaded.project);
      ctx.loaded = state;
      if (!report.ok) {
        const firstErr = report.issues.find((x) => x.level === 'error');
        ctx.toast(firstErr ? `Project needs attention: ${firstErr.title} — ${firstErr.message}` : 'Some segments still need attention.', 'err');
        return false;
      }

      ctx.toast(
        forceAll
          ? `Rebuilt all ${builtCount} segment${builtCount === 1 ? '' : 's'} & finalized project ✓`
          : builtCount > 0
            ? `Project built & ready ✓ (built ${builtCount} pending segment${builtCount === 1 ? '' : 's'} & synced Program Notes!)`
            : 'Project finalized & ready ✓ (all segments were already up to date!)',
        'ok',
      );
      ctx.scheduleIdleGDriveSync('project-build');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Project build did not finish.', 'err');
      return false;
    } finally {
      ctx.projectBuilding = false;
      projectBuildCancelled = false;
      ctx.activeItemProgressId = null;
      render();
    }
  },

  async ensureProjectReadyOrConfirm(
    actionLabel: string,
    onProceed: () => void | Promise<void>,
    opts?: { allowWhenEmpty?: boolean },
  ): Promise<void> {
    if (!ctx.loaded) return;
    await flushPendingAudioSave(ctx);
    await flushPendingNotesSave(ctx);
    const projEval = ctx.getProjectDagEval();
    if (!projEval) {
      await onProceed();
      return;
    }
    if (projEval.status === 'empty') {
      if (opts?.allowWhenEmpty) {
        await onProceed();
      } else {
        ctx.toast(`Add and build at least one segment before ${actionLabel}.`, 'info');
      }
      return;
    }
    if (projEval.status === 'ready') {
      await onProceed();
      return;
    }
    showProjectGuardModal(ctx, actionLabel, projEval, onProceed);
  },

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
    if (ctx.projectBuilding) projectBuildCancelled = true;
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
      const cancelBtn = el('button', { type: 'button', class: 'btn', 'data-tip': 'Cancel and go back without making any change (Escape).', onclick: () => done(false) }, 'Cancel');
      const okBtn = el('button', { type: 'button', class: `btn ${danger ? 'danger' : 'primary'}`, 'data-tip': `Proceed with: ${confirmLabel}.`, onclick: () => done(true) }, confirmLabel);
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
      ctx.scheduleIdleGDriveSync('edit');
    } catch (e: any) {
      ctx.savedLabel = 'Save error';
      ctx.toast(e?.message || 'Could not save program.', 'err');
    } finally {
      saveInFlight = false;
      saveQueuedLabel = undefined;
    }
  },

  async manualSaveNow() {
    if (!ctx.loaded) return;
    const btn = document.querySelector('[data-save-btn]') as HTMLButtonElement | null;
    if (btn) { btn.disabled = true; btn.replaceChildren(svgIcon('save'), 'Saving…'); }
    try {
      const timeStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      await ctx.saveProjectNow(`Manual Save — ${timeStr}`);
      if (ctx.loaded?.project.notes) {
        try { await bridge.saveProgramNotesDocx(ctx.loaded.dir, ctx.loaded.project); } catch { /* non-fatal */ }
      }
      ctx.savedLabel = `Saved at ${timeStr} ✓`;
      const pill = document.querySelector('[data-saved-pill]');
      if (pill) pill.textContent = ctx.savedLabel;
      if (btn) {
        btn.disabled = false;
        btn.replaceChildren('✓ Saved!');
        btn.classList.add('gold');
        window.setTimeout(() => {
          const liveBtn = document.querySelector('[data-save-btn]') as HTMLButtonElement | null;
          if (liveBtn) {
            liveBtn.replaceChildren(svgIcon('save'), 'Save');
            liveBtn.classList.remove('gold');
          }
        }, 1800);
      }
      ctx.toast(`Saved all changes & created restore point (${timeStr})!`, 'ok');
      ctx.scheduleIdleGDriveSync('manual-save');
    } catch (e: any) {
      if (btn) { btn.disabled = false; btn.replaceChildren(svgIcon('save'), 'Save'); }
      ctx.toast(e?.message || 'Could not save program.', 'err');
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
  openUsbExportModal: (mode = 'usb') => {
    void ctx.ensureProjectReadyOrConfirm(
      mode === 'folder' ? 'Export to Self-Contained Folder' : 'Send Program to USB Disk',
      () => showUsbExportModal(ctx, mode),
    );
  },
  async exportConcertZipNow() {
    if (!ctx.loaded) return;
    await ctx.ensureProjectReadyOrConfirm('Export Single Concert File (.zip)', async () => {
      if (!ctx.loaded) return;
      try {
        await ctx.saveProjectNow();
        const res = await bridge.exportConcertZip(ctx.loaded.dir, ctx.loaded.project, {
          includeHandoutPdf: true,
          includeCuePdf: true,
          includeAttendancePdf: true,
        });
        if (res) {
          ctx.loaded = await bridge.openProject(ctx.loaded.dir);
          const fileName = res.zipPath.split(/[\\/]/).pop() || res.zipPath;
          ctx.toast(`Saved Concert Package "${fileName}" (${res.exportedFiles} segment${res.exportedFiles === 1 ? '' : 's'})!`, 'ok');
          ctx.triggerAutoGDriveBackup('zip-delivery');
          render();
        }
      } catch (e: any) {
        ctx.toast(e?.message || 'Concert Package export failed.', 'err');
      }
    });
  },
  openConcertHandoffModal: () => showConcertHandoffModal(ctx),
  openQuickGuideModal: (initialLessonId?: string) => showQuickGuideModal(ctx, initialLessonId ? { initialLessonId } : undefined),
  openAboutModal: () => showAboutModal(ctx),

  openRehearsal(startIndex?: number) {
    if (!ctx.loaded) return;
    void ctx.ensureProjectReadyOrConfirm('Rehearsal Mode', () => {
      if (!ctx.loaded) return;
      stopTtsPreviewAudio();
      stageMode = { mode: 'rehearsal', startIndex };
      mountStage();
    }, { allowWhenEmpty: true });
  },

  openConcertMode(startIndex?: number) {
    if (!ctx.loaded) return;
    void ctx.ensureProjectReadyOrConfirm('Concert Mode', () => {
      if (!ctx.loaded) return;
      stopTtsPreviewAudio();
      stageMode = { mode: 'concert', startIndex };
      mountStage();
    }, { allowWhenEmpty: true });
  },

  async refreshGDriveHeaderState() {
    try {
      const st = await bridge.getGDriveStatus();
      gdriveSignedIn = Boolean(st.signedIn);
      gdriveEmail = st.accountEmail || '';
      gdriveSyncing = Boolean(st.syncing);
      if (st.lastSyncedAt) {
        gdriveLastSyncedLabel = new Date(st.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      }
      syncCloudButtonDom();
    } catch { /* non-fatal */ }
  },

  scheduleIdleGDriveSync(reason = 'edit') {
    if (!ctx.settings?.gdriveAutoSync || !gdriveSignedIn) return;
    if (gdriveIdleTimer) window.clearTimeout(gdriveIdleTimer);
    gdriveIdleTimer = window.setTimeout(() => {
      gdriveIdleTimer = null;
      if (gdriveSyncing) {
        ctx.scheduleIdleGDriveSync(reason);
        return;
      }
      void ctx.syncCloudNow({ silent: true, reason });
    }, 30_000);
  },

  async syncCloudNow(opts?: { silent?: boolean; reason?: string }) {
    const silent = Boolean(opts?.silent);
    const reason = opts?.reason || (silent ? 'auto' : 'manual');
    if (gdriveSyncing) {
      if (!silent) ctx.toast('Google Drive sync is already running…', 'info');
      return;
    }
    try {
      const st = await bridge.getGDriveStatus();
      gdriveSignedIn = Boolean(st.signedIn);
      gdriveEmail = st.accountEmail || '';
      if (!st.signedIn) {
        syncCloudButtonDom();
        if (!silent) {
          deliverMenuOpen = false;
          ctx.activeTab = 'settings';
          render();
          window.requestAnimationFrame(() => {
            document.querySelector('[data-gdrive-section]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
          ctx.toast('Sign in with Google below to turn on automatic cloud sync!', 'info');
        }
        return;
      }
    } catch (e: any) {
      if (!silent) ctx.toast(e?.message || 'Could not check Google Drive status.', 'err');
      return;
    }

    if (gdriveIdleTimer) {
      window.clearTimeout(gdriveIdleTimer);
      gdriveIdleTimer = null;
    }

    if (ctx.loaded && !saveInFlight) {
      try { await ctx.saveProjectNow(); } catch { /* proceed with sync */ }
    }

    gdriveSyncing = true;
    gdriveSyncedPulse = false;
    syncCloudButtonDom();
    try {
      const res = await bridge.syncGDriveNow(reason);
      gdriveLastSyncedLabel = new Date(res.syncedAt || Date.now()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      if (res.conflicts.length && !stageMode) {
        for (const cf of res.conflicts) {
          const keepBoth = await ctx.confirm(
            `Sync Conflict: "${cf.projectTitle}"`,
            `This program was edited on BOTH this computer and "${cf.remoteDevice}" before syncing.\n\nClick "Keep Both Separate Copies" (safest — keeps both!) or Cancel to keep Google Drive's copy.`,
            'Keep Both Separate Copies',
          );
          await bridge.resolveGDriveConflict(cf.projectFolderName, keepBoth ? 'keep-both' : 'keep-remote');
        }
      }
      if ((res.downloaded > 0 || res.newProjectsPulled.length > 0) && !stageMode) {
        try {
          if (ctx.loaded) {
            ctx.loaded = await bridge.openProject(ctx.loaded.dir);
            render();
          } else {
            const all = await bridge.listProjects();
            if (all.length > 0) {
              ctx.loaded = await bridge.openProject(all[0].dir);
              ctx.activeItemId = ctx.loaded.project.items[0]?.id || null;
              ctx.activeTab = 'program';
              render();
            }
          }
        } catch { /* non-fatal */ }
      }
      gdriveSyncing = false;
      gdriveSyncedPulse = true;
      syncCloudButtonDom();
      if (gdrivePulseTimer) window.clearTimeout(gdrivePulseTimer);
      gdrivePulseTimer = window.setTimeout(() => {
        gdrivePulseTimer = null;
        gdriveSyncedPulse = false;
        syncCloudButtonDom();
      }, 2400);

      if (!silent) {
        if (res.uploaded === 0 && res.downloaded === 0) {
          ctx.toast('Already up to date with Google Drive ✓', 'ok');
        } else {
          ctx.toast(`Synced with Google Drive (${res.uploaded} uploaded, ${res.downloaded} downloaded)!`, 'ok');
        }
      } else if (res.newProjectsPulled.length > 0) {
        ctx.toast(`Pulled ${res.newProjectsPulled.length} program(s) from Google Drive!`, 'ok');
      }
    } catch (e: any) {
      gdriveSyncing = false;
      gdriveSyncedPulse = false;
      syncCloudButtonDom();
      if (!silent) ctx.toast(e?.message || 'Google Drive sync failed.', 'err');
    }
  },

  triggerAutoGDriveBackup(reason: string) {
    if (!ctx.settings?.gdriveAutoSync) return;
    void ctx.syncCloudNow({ silent: true, reason });
  },

  async installAppUpdateNow(downloadUrl?: string, latestVersion?: string) {
    if (updateInstalling) {
      ctx.toast('Update download is already in progress…', 'info');
      return;
    }
    const targetUrl = downloadUrl || updateBannerUrl;
    const targetVer = latestVersion || updateBannerVersion || undefined;
    if (targetUrl) updateBannerUrl = targetUrl;
    if (targetVer) updateBannerVersion = targetVer;
    updateErrorMsg = '';
    updateInstalling = true;
    // Immediate millisecond-0 visual feedback in the permanent 44px status strip (zero full-DOM tear-down!)
    ctx.setLocalProgress({
      jobId: `upd_init_${Date.now().toString(36)}`,
      kind: 'setup',
      title: `Downloading Program Builder ${targetVer || 'update'}…`,
      detail: 'Connecting to GitHub…',
      pct: -1,
      cancellable: true,
    });
    try {
      if (ctx.loaded) {
        try { await ctx.saveProjectNow(); } catch { /* non-fatal */ }
      }
      const res = await bridge.downloadAndInstallAppUpdate(targetUrl, targetVer);
      ctx.toast(res.message, 'ok');
      if (!res.launched) {
        updateInstalling = false;
        syncProgressDom(ctx.activeJob);
      }
    } catch (e: any) {
      updateInstalling = false;
      ctx.activeJob = null;
      const rawMsg = String(e?.message || 'Update download could not finish.')
        .replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, '')
        .trim();
      if (/cancelled/i.test(rawMsg)) {
        updateErrorMsg = '';
        syncProgressDom(null);
        ctx.toast('Update download cancelled.', 'info');
      } else {
        updateErrorMsg = rawMsg || 'Could not download update right now.';
        syncProgressDom(null);
        ctx.toast(updateErrorMsg, 'err');
      }
    }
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

function renderWelcomeView(): HTMLElement {
  const titleIn = el('input', {
    class: 'input',
    placeholder: 'Program Title (e.g. Evening with Beethoven)',
    'aria-label': 'First program title',
    'data-tip': 'Type the name of your first concert (for example, "Evening with Beethoven"). This names your concert folder and cover page.',
  }) as HTMLInputElement;
  const dateIn = el('input', {
    class: 'input',
    type: 'date',
    value: todayIsoDate(),
    'aria-label': 'First program date',
    'data-tip': 'Choose the date of your music program (printed on handouts and attendance sheets).',
  }) as HTMLInputElement;
  const venueIn = el('input', {
    class: 'input',
    placeholder: 'Venue / Hall (optional)',
    'aria-label': 'First program venue',
    'data-tip': 'Optional: type the hall or room name where your gathering will be held.',
  }) as HTMLInputElement;

  const createFirst = async () => {
    const title = titleIn.value.trim() || 'My First Music Program';
    const st = await bridge.createProject({
      title,
      eventDate: dateIn.value || todayIsoDate(),
      venue: venueIn.value.trim(),
    });
    ctx.loaded = st;
    ctx.activeItemId = st.project.items[0]?.id || null;
    ctx.activeTab = 'program';
    ctx.toast(`Created "${st.project.title}"! Start adding Audio, Video, or Pause segments.`, 'ok');
    render();
  };

  titleIn.onkeydown = (e) => { if (e.key === 'Enter') void createFirst(); };

  return el('div', {
    class: 'col',
    'data-welcome-screen': '1',
    style: 'max-width:960px;margin:14px auto;gap:18px;padding-bottom:24px',
  },
    el('section', {
      class: 'card col',
      style: 'padding:24px 28px;border:2px solid var(--oak-brass);background:var(--surface);gap:10px',
    },
      el('div', { style: 'color:var(--accent);text-transform:uppercase;letter-spacing:0.12em;font-weight:700;font-size:0.84em' }, 'Concert & Music Appreciation Studio'),
      el('h1', { style: 'margin:0;font-family:var(--font-serif);font-size:1.85em;line-height:1.2' }, 'Welcome to Program Builder'),
      el('p', { class: 'muted', style: 'margin:0;font-size:1.03em;line-height:1.55' },
        'Prepare your music evenings with spoken announcements, voice recordings, YouTube clips, colorful audience cards, printable program notes, attendance sheets, and full-screen Concert Mode—saved neatly on your computer.',
      ),
    ),
    el('div', { style: 'display:grid;grid-template-columns:repeat(auto-fit,minmax(310px,1fr));gap:16px;align-items:stretch' },
      el('section', { class: 'card col', style: 'padding:22px 24px;justify-content:space-between;gap:14px' },
        el('div', { class: 'col', style: 'gap:10px' },
          el('h2', { style: 'margin:0;font-family:var(--font-serif);font-size:1.3em' }, '1. Start a New Music Program'),
          el('p', { class: 'muted', style: 'margin:0' }, 'Give your concert a name and date to open your clean workspace and begin adding segments.'),
          titleIn,
          el('div', { class: 'row' },
            el('div', { style: 'flex:1;min-width:150px' }, dateIn),
            el('div', { style: 'flex:1;min-width:150px' }, venueIn),
          ),
        ),
        el('button', {
          type: 'button',
          class: 'btn primary',
          style: 'align-self:flex-start;padding:11px 22px',
          'data-tip': 'Create your concert folder and open the clean workspace where you can add Audio, Video, Quiet Pause, and Concert Auto-Pause segments.',
          onclick: () => void createFirst(),
        }, '+ Create My First Program'),
      ),
      el('section', { class: 'card col', style: 'padding:22px 24px;justify-content:space-between;gap:14px' },
        el('div', { class: 'col', style: 'gap:10px' },
          el('h2', { style: 'margin:0;font-family:var(--font-serif);font-size:1.3em' }, '2. Receive or Import a Ready Show'),
          el('p', { class: 'muted', style: 'margin:0' }, 'Setting up a concert hall laptop or bringing a finished concert from another computer? Import everything offline from a USB stick, folder, or single .zip file—or sync from Google Drive.'),
        ),
        el('div', { class: 'col', style: 'gap:10px' },
          el('button', {
            type: 'button',
            class: 'btn ok',
            style: 'align-self:flex-start;padding:11px 20px',
            'data-tip': 'Load a finished concert onto this laptop from a USB drive, exported folder, or single .zip Concert File — works 100% offline in the hall.',
            onclick: () => ctx.openConcertHandoffModal(),
          }, 'Receive / Import Show (USB, .zip, Folder)…'),
          el('button', {
            type: 'button',
            class: 'btn sm',
            style: 'align-self:flex-start',
            'data-tip': 'Connect your Google Drive account to automatically download and stay in sync with concerts created on another computer.',
            onclick: () => void ctx.syncCloudNow({ silent: false, reason: 'welcome-signin' }),
          }, '☁ Sign in with Google Drive to Sync Existing Shows'),
        ),
      ),
    ),
    el('section', {
      class: 'card row-between',
      style: 'padding:16px 22px;background:var(--surface-2)',
    },
      el('div', { class: 'col', style: 'gap:2px;flex:1' },
        el('strong', null, 'Just looking around first?'),
        el('span', { class: 'muted', style: 'font-size:0.94em' }, 'You can optionally open a ready-made Beethoven sample concert to explore Rehearsal Mode, Display Cards, and Program Notes.'),
      ),
      el('div', { class: 'row' },
        el('button', {
          type: 'button',
          class: 'btn sm primary',
          'data-tip': 'Watch narrated video guides covering overall program structure, On-Screen vs. Printout cards, and every single one of the 31 segment types!',
          onclick: () => ctx.openQuickGuideModal(),
        }, '▶ Watch Guided Video Tours (37 Guides)'),
        el('button', {
          type: 'button',
          class: 'btn sm',
          'data-tip': 'Open a ready-made Beethoven demonstration program so you can explore every tab and try Concert Mode safely.',
          onclick: async () => {
            const st = await bridge.createProject({
              title: 'Sample Concert — Evening with Beethoven',
              eventDate: todayIsoDate(),
              seedSample: true,
            });
            ctx.loaded = st;
            ctx.activeItemId = st.project.items[0]?.id || null;
            ctx.activeTab = 'program';
            ctx.toast('Opened optional Sample Concert ("Evening with Beethoven")!', 'ok');
            render();
          },
        }, 'Try Sample Concert ("Evening with Beethoven")'),
      ),
    ),
  );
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
  const projEval = ctx.getProjectDagEval();

  // ---- Aged Oak Top Header ----
  const tabs: Array<[ActiveTab, string, string]> = [
    ['program', 'Audio & Video', 'Build your concert order piece by piece: spoken introductions, your own mic recordings, YouTube audio/video clips, quiet pauses, and Concert Auto-Pauses.'],
    ['notes', 'Program Notes', 'Write or upload your audience Program Notes handout (.docx / PDF), add Wikipedia composer stories, and print Standard, Large-Print, or Folded Booklets.'],
    ['attendance', 'Attendance', 'Track WhatsApp RSVPs, import regular guests from past concerts, copy ready-to-send WhatsApp invites & listening links, and print the sign-in sheet.'],
    ['settings', 'Settings', 'Choose where programs are saved, set your default voice and print paper, adjust text size & tooltips, edit Pronunciation Helper, and connect Google Drive.'],
  ];

  const deliverBtn = el('button', {
    type: 'button',
    class: 'oak-btn gold',
    'data-deliver-btn': '1',
    'aria-expanded': String(deliverMenuOpen),
    'data-tip': 'Open all 6 delivery & transfer options: send to a USB stick, export a self-contained folder, pack one .zip file for Mom’s laptop, receive a show, make one continuous movie, or create a guest Take-Home Pack.',
    onclick: () => { deliverMenuOpen = !deliverMenuOpen; render(); },
  }, 'Deliver / USB ▾');

  const deliverMenuPop = deliverMenuOpen
    ? el('div', { class: 'menu-pop', 'data-deliver-menu-pop': '1', role: 'menu' },
        projEval && projEval.status === 'needs-build' && el('div', {
          class: 'whisper-banner',
          style: 'margin-bottom:4px;font-size:0.88em;padding:7px 10px',
          'data-deliver-stale-hint': '1',
        }, `Project Needs Build (${projEval.pendingSegmentCount > 0 ? `${projEval.pendingSegmentCount} pending` : 'finalize needed'}) — Delivery options will offer 1-click Build Project first!`),
        projEval && projEval.status === 'ready' && projEval.changedSinceLastDelivery && el('div', {
          class: 'whisper-banner',
          style: 'margin-bottom:4px;font-size:0.88em;padding:7px 10px',
          'data-deliver-outdated-hint': '1',
        }, 'Project updated since your last export — re-export below to keep USB or Mom’s laptop in sync.'),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-tip': 'Copy all numbered 01_, 02_, 03_ tracks onto a plugged-in USB stick (choose a dated folder or USB root, optionally clear old USB files first, and optionally include Program Notes & Attendance PDFs).',
          onclick: () => { deliverMenuOpen = false; ctx.openUsbExportModal('usb'); render(); },
        }, el('strong', null, '1. Send Program to USB Disk'), el('span', null, 'Copies 01_, 02_, 03_ files + Concert Mode package (+ optional Notes & Attendance) to USB')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-tip': 'Save all numbered 01_, 02_, 03_ tracks and optional Program Notes & Attendance PDFs into a brand-new clean folder anywhere on your computer.',
          onclick: () => { deliverMenuOpen = false; ctx.openUsbExportModal('folder'); render(); },
        }, el('strong', null, '2. Export to Self-Contained Folder'), el('span', null, 'Saves all 01_, 02_, 03_ files + Concert Mode package (+ optional Notes & Attendance) into a new folder')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-tip': 'Bundle your entire concert (every audio/video track, Display Cards, Program Notes, Attendance, and Lobby Music) into ONE single .zip file you can easily send by USB, WhatsApp, or email to Mom’s concert laptop.',
          onclick: () => { deliverMenuOpen = false; render(); void ctx.exportConcertZipNow(); },
        }, el('strong', null, '3. Export Single Concert File (.zip)'), el('span', null, 'One complete .zip file to send via WhatsApp, email, or USB — opens ready to play & edit on another laptop')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-tip': 'Use this on the concert hall laptop to load a finished concert from a USB drive, exported folder, single .zip file, or Google Drive and verify 100% offline readiness.',
          onclick: () => { deliverMenuOpen = false; ctx.openConcertHandoffModal(); render(); },
        }, el('strong', null, '4. Receive / Import Ready Show (USB, Folder, .zip, or Drive)…'), el('span', null, 'Import a ready show onto this concert laptop and verify 100% offline readiness')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-tip': 'Join your entire concert end-to-end into ONE single continuous .mp4 movie file with chapter skips so you only have to press Play once.',
          onclick: async () => {
            deliverMenuOpen = false; render();
            if (!loaded) return;
            await ctx.ensureProjectReadyOrConfirm('Export Whole Show Movie (.mp4)', async () => {
              if (!ctx.loaded) return;
              try {
                const res = await bridge.exportWholeShowMovie(ctx.loaded.dir, ctx.loaded.project);
                if (res) {
                  ctx.loaded = await bridge.openProject(ctx.loaded.dir);
                  ctx.toast(`Saved full-show movie (${fmtHumanDuration(res.durationSec)}) with chapters!`, 'ok');
                  ctx.triggerAutoGDriveBackup('whole-show-movie');
                  render();
                }
              } catch (e: any) { ctx.toast(e?.message || 'Movie export failed.', 'err'); }
            });
          },
        }, el('strong', null, '5. Export Whole Show as One Movie (.mp4)'), el('span', null, 'Single continuous file with chapter skips — press Play once')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-tip': 'Create a tidy folder containing your Program_Notes.pdf and clickable YouTube listening links to share with guests after the concert.',
          onclick: async () => {
            deliverMenuOpen = false; render();
            if (!loaded) return;
            await ctx.ensureProjectReadyOrConfirm('Audience Take-Home Pack', async () => {
              if (!ctx.loaded) return;
              try {
                const res = await bridge.exportAudienceTakeHomePack(ctx.loaded.dir, ctx.loaded.project);
                if (res) {
                  ctx.toast(`Saved Audience Take-Home Pack to "${res.destDir}"!`, 'ok');
                  ctx.triggerAutoGDriveBackup('take-home-pack');
                }
              } catch (e: any) { ctx.toast(e?.message || 'Take-Home export failed.', 'err'); }
            });
          },
        }, el('strong', null, '6. Save Audience Take-Home Pack'), el('span', null, 'Program_Notes.pdf + clickable listening list for guests')),
        el('div', { style: 'border-top:1px solid var(--border);padding-top:6px;margin-top:2px;display:flex;justify-content:flex-end' },
          el('button', {
            type: 'button',
            class: 'howto-link',
            'data-howto-lesson': '08_usb_transfer_sync_updates',
            'data-tip': 'Watch Lesson 8 (~1 min): USB delivery options, Mom’s concert laptop handoff (.zip), and Cloud Sync.',
            onclick: () => { deliverMenuOpen = false; render(); ctx.openQuickGuideModal('08_usb_transfer_sync_updates'); },
          }, '▶ Watch 1-min USB & Handoff Guide'),
        ),
      )
    : null;

  const deliverWrap = el('div', { class: 'menu-wrap', 'data-deliver-menu-wrap': '1' }, deliverBtn, deliverMenuPop);

  const cloudMeta = getCloudBtnMeta();
  const header = el('header', { class: 'oak-header' },
    el('div', { class: 'oak-row' },
      el('div', { class: 'brand-wrap' },
        el('button', {
          type: 'button',
          class: 'oak-btn',
          'data-tip': 'Open all your saved concerts, create a new program, search your Repertoire Archive of every piece you have ever played, or restore an earlier saved version.',
          onclick: () => ctx.openMyProgramsModal(),
        }, '☰ My Programs'),
        el('span', { class: 'brand-title' }, 'Program Builder'),
        project && el('button', {
          type: 'button',
          class: 'oak-btn',
          'data-save-btn': '1',
          'data-tip': 'Everything saves automatically as you work — click Save anytime (or press Ctrl+S) to save right now and create a safe restore point.',
          onclick: () => void ctx.manualSaveNow(),
        }, svgIcon('save'), 'Save'),
        el('button', {
          type: 'button',
          class: `oak-btn${cloudMeta.gold ? ' gold' : ''}`,
          'data-sync-btn': '1',
          disabled: cloudMeta.disabled,
          'data-tip': cloudMeta.title,
          onclick: () => void ctx.syncCloudNow({ silent: false, reason: 'manual-header' }),
        }, cloudMeta.label),
        project && el('span', { class: 'saved-pill', 'data-saved-pill': '1', 'data-tip': 'Shows that your latest edits are safely saved in your concert folder on this computer.' }, ctx.savedLabel),
      ),
      el('nav', { class: 'oak-tabs', role: 'tablist', 'aria-label': 'Main views' },
        ...tabs.map(([id, lbl, tip]) =>
          el('button', {
            type: 'button',
            role: 'tab',
            'aria-selected': String(ctx.activeTab === id),
            class: `oak-tab ${ctx.activeTab === id ? 'on' : ''}`,
            'data-tip': tip,
            onclick: () => {
              deliverMenuOpen = false;
              if (id !== 'program') stopTtsPreviewAudio();
              ctx.activeTab = id;
              render();
            },
          }, lbl),
        ),
      ),
      el('div', { class: 'row' },
        project && el('button', {
          type: 'button',
          class: 'oak-btn',
          'data-tip': 'Practice your whole concert at home with the exact audience preview, your private speaking notes, live clock, and 1-click jump back to edit any segment.',
          onclick: () => ctx.openRehearsal(),
        }, 'Rehearse'),
        project && el('button', {
          type: 'button',
          class: 'oak-btn stage',
          'data-tip': 'Launch full-screen Concert Mode for your live audience — includes Lobby Screen, Sound Check, Soft Lobby Music, Big PLAY & Big PAUSE controls, and dual-screen projector support.',
          onclick: () => ctx.openConcertMode(),
        }, '▶ Concert Mode'),
        project && deliverWrap,
        el('button', {
          type: 'button',
          class: 'oak-btn',
          'data-tip': s?.simpleMode
            ? 'Currently in calm Simple View (shows only the essentials). Click to unlock All Features like Display Cards, Sound Polish, and Speaking Notes.'
            : 'Currently showing All Features. Click anytime to return to calm Simple View.',
          onclick: async () => { ctx.settings = await bridge.saveSettings({ simpleMode: !s.simpleMode }); render(); },
        }, s?.simpleMode ? 'Simple View' : 'All Features'),
        el('button', {
          type: 'button',
          class: 'oak-btn',
          'data-tip': 'Make all words and buttons across the whole app larger (cycles between Comfortable, Large, and Extra Large text).',
          onclick: async () => {
            const next = s.textScale === 'normal' ? 'large' : s.textScale === 'large' ? 'xlarge' : 'normal';
            ctx.settings = await bridge.saveSettings({ textScale: next });
            render();
          },
        }, s?.textScale === 'xlarge' ? 'A++' : s?.textScale === 'large' ? 'A+' : 'A'),
        el('button', {
          type: 'button',
          class: 'oak-btn',
          'data-tip': s?.theme === 'dark'
            ? 'Switch to Daylight Concert Hall (warm cream & oak light theme).'
            : 'Switch to Evening Concert Hall (gentle dark oak theme for dim rooms).',
          onclick: async () => { ctx.settings = await bridge.saveSettings({ theme: s.theme === 'dark' ? 'light' : 'dark' }); render(); },
        }, s?.theme === 'dark' ? '☀' : '☾'),
        el('button', {
          type: 'button',
          class: 'oak-btn',
          'data-tutorials-btn': '1',
          'data-tip': 'Watch narrated Guided Video Tutorials for overall workflow, On-Screen & Printout Cards, and every single one of the 31 segment types (saved offline after first play).',
          onclick: () => ctx.openQuickGuideModal(),
        }, '▶ Tutorials'),
        el('button', {
          type: 'button',
          class: 'oak-btn',
          'data-about-btn': '1',
          'data-tip': 'View your installed Program Builder version, exact Git commit hash, download links, and complete Program Builder GitHub release notes.',
          onclick: () => ctx.openAboutModal(),
        }, 'About'),
      ),
    ),
    // Live Program Metadata Row (Editable Title, Concert Date, Time, Venue + Runtime Counter!)
    project && el('div', { class: 'meta-strip' },
      el('input', {
        class: 'meta-input title',
        'aria-label': 'Program title',
        placeholder: 'Program Title (e.g. Evening with Beethoven)',
        'data-tip': 'Edit the name of this music program (automatically renames the concert folder and updates Program Notes and Concert Mode).',
        value: project.title,
        oninput: (e: Event) => {
          project.title = (e.target as HTMLInputElement).value;
          ctx.syncProjectDagDom();
        },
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
        'data-tip': 'Concert date (automatically shown on Program Notes, Attendance sheets, and Concert Mode welcome screen).',
        value: project.eventDate || todayIsoDate(),
        onchange: async (e: Event) => {
          project.eventDate = (e.target as HTMLInputElement).value;
          ctx.syncProjectDagDom();
          await ctx.saveProjectNow();
        },
      }),
      el('input', {
        class: 'meta-input time',
        'aria-label': 'Concert time',
        placeholder: 'Time (6:30 PM)',
        'data-tip': 'Optional starting time of your music evening (for example, 6:30 PM).',
        value: project.eventTime || '',
        oninput: (e: Event) => {
          project.eventTime = (e.target as HTMLInputElement).value;
          ctx.syncProjectDagDom();
        },
        onchange: async (e: Event) => {
          project.eventTime = (e.target as HTMLInputElement).value;
          ctx.syncProjectDagDom();
          await ctx.saveProjectNow();
        },
      }),
      el('input', {
        class: 'meta-input venue',
        'aria-label': 'Concert venue',
        placeholder: 'Venue / Hall',
        'data-tip': 'Optional hall or room name where this concert takes place.',
        value: project.venue || '',
        oninput: (e: Event) => {
          project.venue = (e.target as HTMLInputElement).value;
          ctx.syncProjectDagDom();
        },
        onchange: async (e: Event) => {
          project.venue = (e.target as HTMLInputElement).value;
          ctx.syncProjectDagDom();
          await ctx.saveProjectNow();
        },
      }),
      el('span', {
        class: `runtime-pill ${overTarget ? 'over' : ''}`,
        'data-tip': 'Total number of segments and combined running time of all built audio and video pieces in this program.',
      },
        `${project.items.length} ${project.items.length === 1 ? 'segment' : 'segments'}${totalSec > 0 ? ` · ${fmtHumanDuration(totalSec)}` : ''}${overTarget ? ` (over ${project.targetDurationMin}m goal)` : ''}`,
      ),
      projEval && el('div', { class: 'project-dag-group', 'data-project-dag-group': '1' },
        el('span', {
          class: `project-dag-pill ${ctx.projectBuilding ? 'warn' : projEval.status === 'ready' ? 'ok' : projEval.status === 'empty' ? 'empty' : 'warn'}`,
          'data-project-dag-pill': '1',
          'data-project-dag-status': ctx.projectBuilding ? 'building' : projEval.status,
          'data-tip': ctx.projectBuilding ? 'Building project segments and finalizing Program Notes & running order…' : projEval.reason,
        },
          ctx.projectBuilding
            ? 'Building Project…'
            : projEval.status === 'ready'
              ? 'Project Ready ✓'
              : projEval.status === 'empty'
                ? 'No Segments Yet'
                : projEval.pendingSegmentCount > 0
                  ? `Project Needs Build (${projEval.pendingSegmentCount})`
                  : 'Project Needs Rebuild',
        ),
        el('button', {
          type: 'button',
          class: `oak-btn build-proj${projEval.status === 'needs-build' && !ctx.projectBuilding ? ' active' : ''}`,
          disabled: ctx.projectBuilding || projEval.status !== 'needs-build',
          'data-build-project-btn': '1',
          'data-tip': ctx.projectBuilding
            ? 'Building all pending segments and finalizing the whole project…'
            : projEval.status === 'needs-build'
              ? `${projEval.reason} — skips already-built segments in 0 seconds and updates Program Notes & running order.`
              : projEval.status === 'ready'
                ? 'Entire project is completely built and up to date — automatically activates whenever any segment, order, concert detail, or Program Note changes.'
                : 'Add at least one Audio, Video, or Quiet Pause segment first to build the project.',
          onclick: () => void ctx.buildProjectNow(),
        }, ctx.projectBuilding ? 'Building Project…' : 'Build Project'),
      ),
    ),
  );

  // ---- Permanent Fixed-Height (44px) Status & Update Strip (Zero Vertical Layout Shift!) ----
  const slotClass = ctx.activeJob ? 'is-active' : ((updateBannerVersion || updateErrorMsg) ? 'is-update' : '');
  const activitySlot = el('div', { id: 'pb-activity-slot', class: slotClass },
    ctx.activeJob ? buildActivityBar(ctx.activeJob) : buildUpdateSlotBar(),
  );

  // ---- Active Tab Content & Pinned Tab Action Toolbar ----
  const mainArea = el('main', { class: 'main-area' });
  let tabToolbarDock: HTMLElement | null = null;
  if (ctx.activeTab === 'settings') {
    mainArea.append(renderSettingsTab(ctx));
  } else if (!loaded) {
    mainArea.append(renderWelcomeView());
  } else {
    const parts = ctx.activeTab === 'program'
      ? renderAudioVideoTab(ctx)
      : ctx.activeTab === 'notes'
        ? renderNotesTab(ctx)
        : renderAttendanceTab(ctx);
    if (parts.toolbar) {
      tabToolbarDock = el('div', { id: 'pb-tab-toolbar', class: 'tab-toolbar-dock', 'data-tab-toolbar': '1' }, parts.toolbar);
    }
    mainArea.append(parts.content);
  }

  appRoot.replaceChildren(el('div', { class: 'shell' }, header, activitySlot, tabToolbarDock, mainArea));

  if (deliverMenuOpen && deliverMenuPop) {
    window.requestAnimationFrame(() => positionPopoverMenu(deliverMenuPop, deliverBtn));
  }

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
  initTooltipSystem(() => ctx.settings?.showTooltips !== false);
  await ctx.refreshVoices();

  // Open last program, or existing program; on a brand-new install, show the warm Welcome Screen (never auto-create a sample folder!)
  const existing = await bridge.listProjects();
  if (ctx.settings.lastProjectDir && existing.some((p) => p.dir === ctx.settings.lastProjectDir)) {
    ctx.loaded = await bridge.openProject(ctx.settings.lastProjectDir);
  } else if (existing.length > 0) {
    ctx.loaded = await bridge.openProject(existing[0].dir);
  } else {
    ctx.loaded = null;
  }
  ctx.activeItemId = ctx.loaded?.project.items[0]?.id || null;
  render();

  // Check if one-time automatic studio setup is needed (yt-dlp, ffmpeg, Core Kokoro)
  const toolStatus = await bridge.getToolingStatus();
  if (!toolStatus.ready) {
    showSetupModal(ctx, toolStatus, () => render());
  }

  // Gentle background update check + automatic startup Google Drive sync
  void bridge.checkAppUpdate().then((u) => {
    if (u.updateAvailable) { updateBannerVersion = u.latestVersion; updateBannerUrl = u.downloadUrl; syncProgressDom(ctx.activeJob); }
  }).catch(() => {});

  // Always sync header cloud button status & run automatic startup Google Drive sync when signed in
  void ctx.refreshGDriveHeaderState().then(() => {
    if (ctx.settings.gdriveAutoSync && gdriveSignedIn) {
      void ctx.syncCloudNow({ silent: true, reason: 'startup' });
    }
  });
}

// Global Ctrl+S / Cmd+S shortcut + Escape / Click-Outside dismissal for Deliver / USB menu
window.addEventListener('keydown', (e: KeyboardEvent) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void ctx.manualSaveNow();
    return;
  }
  if (e.key === 'Escape' && deliverMenuOpen && !hasOpenModal()) {
    e.preventDefault();
    deliverMenuOpen = false;
    hideTooltipNow();
    render();
  }
});

document.addEventListener('pointerdown', (e: PointerEvent) => {
  if (!deliverMenuOpen) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('[data-deliver-menu-wrap]')) return;
  deliverMenuOpen = false;
  hideTooltipNow();
  render();
}, true);

window.addEventListener('resize', () => {
  if (!deliverMenuOpen) return;
  positionPopoverMenu(
    document.querySelector('[data-deliver-menu-pop]') as HTMLElement | null,
    document.querySelector('[data-deliver-btn]') as HTMLElement | null,
  );
});

void boot();

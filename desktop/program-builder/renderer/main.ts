// Main Entrypoint for Program Builder Desktop ("Aged Oak & Classy Concert Hall" Shell).
import { setIdle } from '../../../src/lifecycle';
import { getBuildingBlockSourceIds, isPlayableKind, supportsOnScreenDisplayCards } from '../../../src/lib/program';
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
  clearRailJoinSelection,
  flushPendingAudioSave,
  getPendingMicInfo,
  renderAudioVideoTab,
  stopTtsPreviewAudio,
} from './audio-video-view';
import { closeClipPipPreview } from './clip-pip';
import {
  hasOpenModal,
  positionPopoverMenu,
  showAudienceQrModal,
  showAboutModal,
  showBakeSideCardsMovieModal,
  showConcertHandoffModal,
  showExportRelaySetupModal,
  showImportRelaySetupModal,
  showJoinSegmentsModal,
  showModal,
  showMyProgramsModal,
  showOperatorRemoteModal,
  showPortablePlayerExportModal,
  showPrintModal,
  showProjectGuardModal,
  showQuickGuideModal,
  showRelayQrsModal,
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

type TopMenuId = 'file' | 'show' | 'view' | 'help' | 'details' | 'deliver';
let openTopMenu: TopMenuId | null = null;
let stageMode: { mode: 'rehearsal' | 'concert'; startIndex?: number } | null = null;
let stageOverlayEl: HTMLElement | null = null;
let updateBannerVersion: string | null = null;
let updateBannerUrl = '';
let updateInstalling = false;
let updateErrorMsg = '';
let dismissedUpdateVersion: string | null = null;
let lastUpdateCheckAt = 0;
let updateCheckInFlight = false;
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
      onclick: () => { dismissedUpdateVersion = updateBannerVersion; updateBannerVersion = null; syncProgressDom(ctx.activeJob); },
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
        pill.className = 'project-dag-pill compact warn';
        pill.textContent = 'Building…';
        pill.setAttribute('data-project-dag-status', 'building');
        pill.setAttribute('data-tip', 'Building project segments and finalizing Program Notes & running order…');
      } else {
        const cls = projEval.status === 'ready' ? 'ok' : projEval.status === 'empty' ? 'empty' : 'warn';
        pill.className = `project-dag-pill compact ${cls}`;
        pill.textContent = projEval.status === 'ready'
          ? 'Project Ready ✓'
          : projEval.status === 'empty'
            ? 'No Segments'
            : projEval.pendingSegmentCount > 0
              ? `Needs Build (${projEval.pendingSegmentCount})`
              : 'Needs Rebuild';
        pill.setAttribute('data-project-dag-status', projEval.status);
        pill.setAttribute('data-tip', projEval.reason);
      }
    }
    if (btn) {
      const needsBuild = projEval.status === 'needs-build';
      btn.disabled = ctx.projectBuilding || !needsBuild;
      btn.className = `oak-btn sm build-proj${needsBuild && !ctx.projectBuilding ? ' active' : ''}`;
      btn.textContent = ctx.projectBuilding ? 'Building…' : 'Build Project';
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
          ? `Rebuilt all ${builtCount} segment${builtCount === 1 ? '' : 's'} — ready for Concert Mode or Deliver / Export ✓`
          : builtCount > 0
            ? `Project ready ✓ (built ${builtCount} segment${builtCount === 1 ? '' : 's'}) — press Concert Mode or open Deliver / Export!`
            : 'Project ready ✓ — press Concert Mode or open Deliver / Export!',
        'ok',
      );
      ctx.scheduleIdleGDriveSync('project-build');
      return true;
    } catch (e: any) {
      ctx.toast(e?.message || 'Project build did not finish.', 'err');
      return false;
    } finally {
      if (ctx.activeJob && !ctx.activeJob.done) ctx.setLocalProgress(null);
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
    }
    if (ctx.activeJob?.jobId) {
      void bridge.cancelJob(ctx.activeJob.jobId);
    }
  },

  toast(msg: string, kind: 'info' | 'ok' | 'err' = 'info') {
    while (toastWrap.children.length >= 2) toastWrap.firstElementChild?.remove();
    const t = el('div', { class: `toast ${kind}` }, msg);
    toastWrap.append(t);
    window.setTimeout(() => t.remove(), 3400);
  },

  alert(title: string, message: string): Promise<void> {
    return new Promise((resolve) => {
      let resolved = false;
      const done = () => { if (!resolved) { resolved = true; close(); resolve(); } };
      const body = el('p', { 'data-alert-modal': '1', style: 'margin:0;white-space:pre-line;line-height:1.55' }, message);
      const okBtn = el('button', { type: 'button', class: 'btn primary', 'data-alert-ok': '1', 'data-tip': 'Dismiss this message (Escape).', onclick: () => done() }, 'OK');
      const close = showModal(title, body, [okBtn], () => { if (!resolved) { resolved = true; resolve(); } });
    });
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

  openJoinSegmentsModal(sourceIds: string[]) {
    showJoinSegmentsModal(ctx, sourceIds, {
      buildSegment: (id) => buildSegmentForCtx(ctx, id, { quiet: true, skipRender: true }),
      clearSelection: () => clearRailJoinSelection(),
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
          ctx.loaded.builtClipFiles = saved.builtClipFiles;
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
  openReuseModal: (opts) => showReuseModal(ctx, opts),
  openUsbExportModal: (mode = 'usb') => {
    void ctx.ensureProjectReadyOrConfirm(
      mode === 'folder' ? 'Export to Self-Contained Folder' : 'Send Numbered Files to USB Disk',
      () => showUsbExportModal(ctx, mode),
    );
  },
  openPortablePlayerExportModal: () => {
    void ctx.ensureProjectReadyOrConfirm(
      'Export Portable Concert Player (Zero-Install)',
      () => showPortablePlayerExportModal(ctx),
    );
  },
  async exportConcertZipNow() {
    if (!ctx.loaded) return;
    await ctx.ensureProjectReadyOrConfirm('Export One-File Concert Package (.zip)', async () => {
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
  openAudienceQrModal: (opts) => showAudienceQrModal(ctx, opts),
  openOperatorRemoteModal: (opts) => showOperatorRemoteModal(ctx, opts),
  openRelayQrModal: (opts) => showRelayQrsModal(ctx, opts),
  openExportRelaySetupModal: () => showExportRelaySetupModal(ctx),
  openImportRelaySetupModal: (opts) => showImportRelaySetupModal(ctx, opts),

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
          openTopMenu = null;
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
            const all = (await bridge.listProjects()).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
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
  closeClipPipPreview();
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
          'data-tip': 'Watch narrated video guides covering overall program structure, On-Screen vs. Printout cards, and every single one of the 27 segment types!',
          onclick: () => ctx.openQuickGuideModal(),
        }, '▶ Watch Guided Video Tours (33 Guides)'),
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

  const deliverMenuOpen = openTopMenu === 'deliver';
  const deliverBtn = el('button', {
    type: 'button',
    class: 'oak-btn sm gold',
    'data-deliver-btn': '1',
    'aria-expanded': String(deliverMenuOpen),
    'data-tip': 'Open all delivery & export options: pack a one-file .zip Concert Package for another laptop running Program Builder, export one long .mp4 movie or numbered USB files for any laptop/TV, or save a guest Take-Home Pack.',
    onclick: () => { openTopMenu = deliverMenuOpen ? null : 'deliver'; render(); },
  }, 'Deliver / Export ▾');

  const deliverMenuPop = deliverMenuOpen
    ? el('div', { class: 'menu-pop', 'data-deliver-menu-pop': '1', 'data-top-menu-pop': 'deliver', role: 'menu' },
        projEval && projEval.status === 'needs-build' && el('div', {
          class: 'whisper-banner',
          style: 'margin-bottom:2px;font-size:0.86em;padding:6px 9px',
          'data-deliver-stale-hint': '1',
        }, `Project Needs Build (${projEval.pendingSegmentCount > 0 ? `${projEval.pendingSegmentCount} pending` : 'finalize needed'}) — Delivery options will offer 1-click Build Project first!`),
        projEval && projEval.status === 'ready' && projEval.changedSinceLastDelivery && el('div', {
          class: 'whisper-banner',
          style: 'margin-bottom:2px;font-size:0.86em;padding:6px 9px',
          'data-deliver-outdated-hint': '1',
        }, 'Project updated since your last export — re-export below to keep USB or Mom’s laptop in sync.'),
        el('div', { class: 'seg-menu-subhead', 'data-deliver-group': 'app' }, 'For Another Laptop (Running Program Builder)'),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-deliver-item': 'zip',
          'data-tip': 'Bundle your entire concert (every audio/video track, Concert Cards, Program Notes, Attendance, and Lobby Music) into ONE single .zip package to send by USB, WhatsApp, or email to another laptop running Program Builder.',
          onclick: () => { openTopMenu = null; render(); void ctx.exportConcertZipNow(); },
        }, el('strong', null, 'Export One-File Concert Package (.zip)'), el('span', null, 'One portable .zip with every track, Card, Note & Lobby Music — opens ready to play or edit')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-deliver-item': 'import',
          'data-tip': 'Use this on the concert hall laptop to load a finished concert from a .zip Concert Package, USB stick, exported folder, or Google Drive and verify 100% offline readiness.',
          onclick: () => { openTopMenu = null; ctx.openConcertHandoffModal(); render(); },
        }, el('strong', null, 'Receive / Import Ready Show…'), el('span', null, 'Load from .zip, USB stick, folder, or Google Drive & verify 100% offline')),
        el('div', { class: 'seg-menu-subhead', 'data-deliver-group': 'any-laptop' }, 'For Any Laptop or TV (No App Needed)'),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-deliver-item': 'portable-player',
          'data-tip': 'Create a zero-install Portable Concert Player (Windows .exe and/or Linux .AppImage + concert/ folder) on USB, Local Folder, or Streaming .zip — launches straight into PBRELAY1 unlock and 1:1 Concert Mode with zero Settings or Editor.',
          onclick: () => { openTopMenu = null; ctx.openPortablePlayerExportModal(); render(); },
        }, el('strong', null, 'Export Portable Concert Player (Zero-Install)…'), el('span', null, 'Self-contained Concert Mode + Cloud Relay for any Windows/Linux laptop (USB, Folder, or .zip)')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-deliver-item': 'mp4',
          'data-tip': 'Join your entire built concert end-to-end into ONE single continuous .mp4 movie file with chapter skips — plays on any laptop or TV (VLC, Windows Media Player) even without Program Builder installed.',
          onclick: async () => {
            openTopMenu = null; render();
            if (!loaded) return;
            await ctx.ensureProjectReadyOrConfirm('Export Whole Show as One Long Movie (.mp4)', async () => {
              if (!ctx.loaded) return;
              const hiddenSources = getBuildingBlockSourceIds(ctx.loaded.project.items);
              const videoSideItems = ctx.loaded.project.items.filter(
                (it) =>
                  !hiddenSources.has(it.id)
                  && it.kind === 'mp4'
                  && supportsOnScreenDisplayCards(it)
                  && (it.displayCards || []).some((c) => c && (c.headline?.trim() || c.bodyHtml?.trim() || c.imageFile)),
              );
              let bakeVideoSideCards = false;
              if (videoSideItems.length > 0) {
                const choice = await showBakeSideCardsMovieModal(videoSideItems);
                if (!choice) return;
                bakeVideoSideCards = choice === 'bake';
              }
              try {
                const res = await bridge.exportWholeShowMovie(ctx.loaded.dir, ctx.loaded.project, { bakeVideoSideCards });
                if (res) {
                  ctx.loaded = await bridge.openProject(ctx.loaded.dir);
                  ctx.toast(`Saved full-show movie (${fmtHumanDuration(res.durationSec)}) with chapters!`, 'ok');
                  ctx.triggerAutoGDriveBackup('whole-show-movie');
                  render();
                }
              } catch (e: any) { ctx.toast(e?.message || 'Movie export failed.', 'err'); }
            });
          },
        }, el('strong', null, 'Export Whole Show as One Long Movie (.mp4)'), el('span', null, 'Single video with chapter skips — just press Play / Pause on any laptop or TV')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-deliver-item': 'usb',
          'data-tip': 'Copy all numbered 01_, 02_, 03_ tracks onto a plugged-in USB stick (choose a dated folder or USB root, optionally clear old USB files first, and optionally include Program Notes & Attendance PDFs).',
          onclick: () => { openTopMenu = null; ctx.openUsbExportModal('usb'); render(); },
        }, el('strong', null, 'Send Numbered Files to USB Disk'), el('span', null, 'Copies 01_, 02_, 03_ files (+ optional Program Notes & Attendance) onto a USB stick')),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-deliver-item': 'folder',
          'data-tip': 'Save all numbered 01_, 02_, 03_ tracks and optional Program Notes & Attendance PDFs into a brand-new clean folder anywhere on your computer.',
          onclick: () => { openTopMenu = null; ctx.openUsbExportModal('folder'); render(); },
        }, el('strong', null, 'Export to Self-Contained Folder'), el('span', null, 'Saves all 01_, 02_, 03_ files (+ optional Notes & Attendance) into a clean PC folder')),
        el('div', { class: 'seg-menu-subhead', 'data-deliver-group': 'audience' }, 'For Your Audience'),
        el('button', {
          type: 'button',
          class: 'menu-item',
          role: 'menuitem',
          'data-deliver-item': 'take-home',
          'data-tip': 'Create a tidy folder containing your Program_Notes.pdf and clickable YouTube listening links to share with guests after the concert.',
          onclick: async () => {
            openTopMenu = null; render();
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
        }, el('strong', null, 'Save Audience Take-Home Pack'), el('span', null, 'Program_Notes.pdf + clickable listening list for guests')),
        el('div', { style: 'border-top:1px solid var(--border);padding-top:5px;margin-top:2px;display:flex;justify-content:flex-end' },
          el('button', {
            type: 'button',
            class: 'howto-link',
            'data-howto-lesson': '08_usb_transfer_sync_updates',
            'data-tip': 'Watch Core Guide 6: One-File Concert Packages (.zip), Whole-Show Movies (.mp4), USB delivery, and Cloud Sync.',
            onclick: () => { openTopMenu = null; render(); ctx.openQuickGuideModal('08_usb_transfer_sync_updates'); },
          }, '▶ Watch 1-min Deliver & Export Guide'),
        ),
      )
    : null;

  const deliverWrap = el('div', { class: 'menu-wrap', 'data-deliver-menu-wrap': '1', 'data-top-menu-wrap': 'deliver' }, deliverBtn, deliverMenuPop);

  const cloudMeta = getCloudBtnMeta();

  // ---- Classic Desktop Menu Bar Popovers (`File ▾`, `Show ▾`, `View ▾`, `Help ▾`) ----
  const makeMenuWrap = (
    id: Exclude<TopMenuId, 'deliver' | 'details'>,
    label: string,
    tip: string,
    buildItems: () => Array<HTMLElement | false | null | undefined>,
  ) => {
    const isOpen = openTopMenu === id;
    const btn = el('button', {
      type: 'button',
      class: `oak-menubar-btn${isOpen ? ' is-open' : ''}`,
      'data-top-menu-btn': id,
      'aria-expanded': String(isOpen),
      'data-tip': tip,
      onclick: () => { openTopMenu = isOpen ? null : id; render(); },
    }, label);
    const pop = isOpen
      ? el('div', { class: 'menu-pop', 'data-top-menu-pop': id, role: 'menu' }, ...buildItems())
      : null;
    return { wrap: el('div', { class: 'menu-wrap', 'data-top-menu-wrap': id }, btn, pop), btn, pop };
  };

  const fileMenu = makeMenuWrap('file', 'File ▾', 'Open or create concert programs, save now, sync with Google Drive, import a show, or open the concert folder.', () => [
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'my-programs',
      'data-tip': 'Open all your saved concerts, create a new program, search your Repertoire Archive, or restore an earlier saved checkpoint.',
      onclick: () => { openTopMenu = null; render(); ctx.openMyProgramsModal(); },
    }, el('strong', null, '☰ My Programs & New Show…'), el('span', null, 'Switch programs, create a new concert, or restore checkpoints')),
    project && el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'save',
      'data-tip': 'Save all edits immediately and create a restore checkpoint (Ctrl+S).',
      onclick: () => { openTopMenu = null; render(); void ctx.manualSaveNow(); },
    }, el('strong', null, 'Save Program Now (Ctrl+S)'), el('span', null, ctx.savedLabel)),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'cloud-sync', 'data-sync-btn': '1',
      disabled: cloudMeta.disabled,
      'data-tip': cloudMeta.title,
      onclick: () => { openTopMenu = null; render(); void ctx.syncCloudNow({ silent: false, reason: 'manual-header' }); },
    }, el('strong', null, `${cloudMeta.label} — Google Drive`), el('span', null, cloudMeta.title)),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'import-show',
      'data-tip': 'Load a finished concert onto this computer from a USB drive, exported folder, or single .zip Concert File.',
      onclick: () => { openTopMenu = null; render(); ctx.openConcertHandoffModal(); },
    }, el('strong', null, 'Receive / Import Ready Show…'), el('span', null, 'Load a show from USB, folder, or .zip file')),
    loaded && el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'open-folder',
      'data-tip': 'Open this concert’s self-contained folder directly in Windows Explorer or Linux Files.',
      onclick: () => { openTopMenu = null; render(); void bridge.openProjectFolderInOs(loaded.dir); },
    }, el('strong', null, 'Open Concert Folder on PC'), el('span', null, 'View 01_, 02_, 03_ files and Program Notes directly')),
  ]);

  const showMenu = project ? makeMenuWrap('show', 'Show ▾', 'Rehearse your concert, launch Concert Mode, edit concert Date/Time/Venue, run Pre-Show Check, or balance volume.', () => [
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'rehearse',
      'data-tip': 'Practice your whole concert at home with exact audience preview, private speaking notes, live clock, and 1-click jump to edit.',
      onclick: () => { openTopMenu = null; render(); ctx.openRehearsal(); },
    }, el('strong', null, 'Rehearse Show'), el('span', null, 'Practice at home with speaking notes and live running clock')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'concert-mode',
      'data-tip': 'Launch full-screen Concert Mode for your live audience with Lobby Screen, Sound Check, Big PLAY & PAUSE, and dual-screen support.',
      onclick: () => { openTopMenu = null; render(); ctx.openConcertMode(); },
    }, el('strong', null, '▶ Launch Concert Mode'), el('span', null, 'Full-screen live presentation with Big PLAY & PAUSE')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'relay-qrs',
      'data-tip': 'Projector-safe! Open ONLY the Audience Live Concert Cards QR & Guest Access Code (with 1-click Copy QR Image for WhatsApp) — never shows Dad’s private PIN.',
      onclick: () => { openTopMenu = null; render(); ctx.openAudienceQrModal(); },
    }, el('strong', null, 'Audience Live Cards QR (Projector-Safe)…'), el('span', null, project.relayRoom ? `Guest Code ${project.relayRoom.guestCode} (max ${project.relayRoom.maxAudience}) · Copy PNG for WhatsApp` : 'Share Audience Cards QR days ahead via WhatsApp PNG or Door Flyer')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'dad-remote-qr',
      'data-tip': 'Private! Open Dad’s Operator Phone Remote QR & 6-digit PIN (starts behind a projector-safety curtain until you click Reveal).',
      onclick: () => { openTopMenu = null; render(); ctx.openOperatorRemoteModal(); },
    }, el('strong', null, 'Dad’s Private Phone Remote QR…'), el('span', null, 'Shielded behind a projector-safety curtain until you click Reveal')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'show-details',
      'data-tip': 'Edit this concert’s Date, Start Time, Venue / Hall, and Target Length (tracks automatically in the Project Makefile DAG).',
      onclick: () => { openTopMenu = 'details'; render(); },
    }, el('strong', null, svgIcon('calendar'), 'Edit Show Details (Date, Time & Venue)…'), el('span', null, [project.eventDate, project.eventTime, project.venue].filter(Boolean).join(' · ') || 'Set concert date, time, and hall name')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'pre-show-check',
      'data-tip': 'Verify every numbered audio and video file in this show is built, valid, and ready before guests arrive.',
      onclick: async () => {
        openTopMenu = null; render();
        if (!loaded) return;
        const report = await bridge.runPreShowCheck(loaded.dir, project);
        const summary = report.ok
          ? `All ${report.readyCount} files verified and ready (${fmtHumanDuration(report.totalDurationSec)} total)!`
          : `${report.readyCount} of ${report.totalPlayable} ready — ${report.issues.filter((i) => i.level === 'error').length} segment(s) need attention.`;
        ctx.toast(summary, report.ok ? 'ok' : 'err');
        await ctx.confirm(
          'Pre-Show Readiness Check',
          report.issues.map((i) => `${i.level === 'ok' ? '✓' : i.level === 'warn' ? '!' : '✗'} ${i.serial ? `${i.serial}. ` : ''}${i.title}: ${i.message}`).join('\n'),
          'Got It',
        );
        render();
      },
    }, el('strong', null, 'Pre-Show Readiness Check'), el('span', null, 'Verify every 01_–30_ file is built and valid before showtime')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'balance-volume',
      'data-tip': 'Automatically equalize loudness across all spoken intros, YouTube pieces, and local uploads so you never touch the volume knob.',
      onclick: async () => {
        openTopMenu = null; render();
        if (!loaded) return;
        try {
          ctx.loaded = await bridge.balanceVolumeWholeShow(loaded.dir, project);
          ctx.toast('Volume balanced evenly across the entire show!', 'ok');
          render();
        } catch (e: any) { ctx.toast(e?.message || 'Volume balance failed.', 'err'); }
      },
    }, el('strong', null, 'Balance Volume Across Whole Show'), el('span', null, 'Match loudness evenly across all tracks')),
  ]) : null;

  const viewMenu = makeMenuWrap('view', 'View ▾', 'Switch between calm Simple View and All Features, change text size (A / A+ / A++), or toggle Daylight / Evening Dark Oak theme.', () => [
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'simple-mode',
      'data-tip': s?.simpleMode
        ? 'Currently in calm Simple View. Click to unlock All Features like Concert Cards, Sound Polish, and Speaking Notes.'
        : 'Currently showing All Features. Click anytime to return to calm Simple View.',
      onclick: async () => { openTopMenu = null; ctx.settings = await bridge.saveSettings({ simpleMode: !s.simpleMode }); render(); },
    }, el('strong', null, s?.simpleMode ? '✓ Simple View (Switch to All Features)' : '✓ All Features (Switch to Simple View)'), el('span', null, s?.simpleMode ? 'Show extra cards, polish & notes sections' : 'Hide optional sections for a simpler view')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'text-scale-normal',
      'data-tip': 'Set comfortable default text size across the entire app.',
      onclick: async () => { openTopMenu = null; ctx.settings = await bridge.saveSettings({ textScale: 'normal' }); render(); },
    }, el('strong', null, `${(s?.textScale || 'normal') === 'normal' ? '✓ ' : ''}Text Size: Normal (A)`)),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'text-scale-large',
      'data-tip': 'Make all words and buttons larger across the entire app.',
      onclick: async () => { openTopMenu = null; ctx.settings = await bridge.saveSettings({ textScale: 'large' }); render(); },
    }, el('strong', null, `${s?.textScale === 'large' ? '✓ ' : ''}Text Size: Large (A+)`)),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'text-scale-xlarge',
      'data-tip': 'Make all words and buttons extra large for effortless reading.',
      onclick: async () => { openTopMenu = null; ctx.settings = await bridge.saveSettings({ textScale: 'xlarge' }); render(); },
    }, el('strong', null, `${s?.textScale === 'xlarge' ? '✓ ' : ''}Text Size: Extra Large (A++)`)),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'theme-toggle',
      'data-tip': s?.theme === 'dark'
        ? 'Switch to Daylight Concert Hall (warm cream & oak light theme).'
        : 'Switch to Evening Concert Hall (gentle dark oak theme for dim rooms).',
      onclick: async () => { openTopMenu = null; ctx.settings = await bridge.saveSettings({ theme: s.theme === 'dark' ? 'light' : 'dark' }); render(); },
    }, el('strong', null, s?.theme === 'dark' ? '☀ Switch to Daylight Oak (Light)' : '☾ Switch to Evening Dark Oak'), el('span', null, 'Gentle low-glare color scheme for concert halls')),
  ]);

  const helpMenu = makeMenuWrap('help', 'Help ▾', 'Watch all 33 narrated video tutorials, print the 1-page desk Quick Guide, or open About & App Updates.', () => [
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'tutorials', 'data-tutorials-btn': '1',
      'data-tip': 'Watch all 33 narrated Guided Video Tutorials covering overall workflow, Concert Cards, Printable Note Cards, and every segment type.',
      onclick: () => { openTopMenu = null; render(); ctx.openQuickGuideModal('videos'); },
    }, el('strong', null, '▶ Guided Video Tutorials (33 Lessons)'), el('span', null, 'Narrated step-by-step guides — saved offline after first play')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'quick-guide',
      'data-tip': 'Open and print the 1-page large-print desk cheat sheet for Program Builder.',
      onclick: () => { openTopMenu = null; render(); ctx.openQuickGuideModal('guide'); },
    }, el('strong', null, '1-Page Printable Quick Guide'), el('span', null, 'Large-print desk cheat sheet you can keep beside your PC')),
    el('button', {
      type: 'button', class: 'menu-item', role: 'menuitem', 'data-menu-item': 'about', 'data-about-btn': '1',
      'data-tip': 'View your installed Program Builder version, exact Git commit hash, release notes, and check for app updates.',
      onclick: () => { openTopMenu = null; render(); ctx.openAboutModal(); },
    }, el('strong', null, 'About Program Builder & Updates'), el('span', null, `Installed v${bridge.appVersion} · Release notes & updates`)),
  ]);

  // Compact "📅 Details ▾" Popover (Date, Time, Venue, Target Length — wired strictly to Super Merkle DAG!)
  const detailsOpen = openTopMenu === 'details';
  const shortDateLbl = (() => {
    const raw = project?.eventDate || '';
    if (!raw) return 'Details';
    const d = new Date(`${raw}T12:00:00`);
    return Number.isNaN(d.getTime()) ? raw : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  })();
  const detailsBtn = project ? el('button', {
    type: 'button',
    class: `oak-btn sm${detailsOpen ? ' gold' : ''}`,
    'data-top-menu-btn': 'details',
    'data-show-details-btn': '1',
    'aria-expanded': String(detailsOpen),
    'data-tip': 'Edit this concert’s Date, Start Time, Venue / Hall, and Target Length (updates Program Notes, Attendance, Concert Mode, and the Project Makefile DAG).',
    onclick: () => { openTopMenu = detailsOpen ? null : 'details'; render(); },
  }, svgIcon('calendar'), `${shortDateLbl} ▾`) : null;

  const detailsPop = project && detailsOpen
    ? el('div', { class: 'menu-pop oak-details-pop', 'data-top-menu-pop': 'details', 'data-show-details-pop': '1', role: 'dialog', 'aria-label': 'Concert Details' },
        el('div', { class: 'row-between', style: 'margin-bottom:4px' },
          el('strong', { style: 'font-family:var(--font-serif);font-size:1.02em;color:var(--ink)' }, 'Concert Details'),
          el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Close concert details popover.', onclick: () => { openTopMenu = null; render(); } }, 'Done'),
        ),
        el('label', { class: 'col', style: 'gap:3px;font-size:0.88em;color:var(--ink)' },
          el('span', { class: 'muted' }, 'Concert Date:'),
          el('input', {
            class: 'input', type: 'date', 'aria-label': 'Concert date',
            'data-tip': 'Concert date (shown on Program Notes, Attendance sheets, and Concert Mode welcome screen).',
            value: project.eventDate || todayIsoDate(),
            onchange: async (e: Event) => {
              project.eventDate = (e.target as HTMLInputElement).value;
              ctx.syncProjectDagDom();
              await ctx.saveProjectNow();
            },
          }),
        ),
        el('label', { class: 'col', style: 'gap:3px;font-size:0.88em;color:var(--ink)' },
          el('span', { class: 'muted' }, 'Start Time (optional):'),
          el('input', {
            class: 'input', 'aria-label': 'Concert time', placeholder: 'e.g. 6:30 PM',
            'data-tip': 'Optional starting time of your music evening.',
            value: project.eventTime || '',
            oninput: (e: Event) => { project.eventTime = (e.target as HTMLInputElement).value; ctx.syncProjectDagDom(); },
            onchange: async (e: Event) => { project.eventTime = (e.target as HTMLInputElement).value; ctx.syncProjectDagDom(); await ctx.saveProjectNow(); },
          }),
        ),
        el('label', { class: 'col', style: 'gap:3px;font-size:0.88em;color:var(--ink)' },
          el('span', { class: 'muted' }, 'Venue / Hall (optional):'),
          el('input', {
            class: 'input', 'aria-label': 'Concert venue', placeholder: 'e.g. Community Music Hall',
            'data-tip': 'Optional hall or room name where this concert takes place.',
            value: project.venue || '',
            oninput: (e: Event) => { project.venue = (e.target as HTMLInputElement).value; ctx.syncProjectDagDom(); },
            onchange: async (e: Event) => { project.venue = (e.target as HTMLInputElement).value; ctx.syncProjectDagDom(); await ctx.saveProjectNow(); },
          }),
        ),
      )
    : null;
  const detailsWrap = project ? el('div', { class: 'menu-wrap', 'data-top-menu-wrap': 'details' }, detailsBtn, detailsPop) : null;

  // ---- Compact 2-Tier Aged Oak Header (~80px total — saves >105px vertical real estate!) ----
  const header = el('header', { class: 'oak-header', 'data-oak-header': '1' },
    // Row 1 (~28px): Classic Desktop Menu Bar (`Program Builder | File | Show | View | Help`) + Quiet Status Right
    el('div', { class: 'oak-menubar', 'data-oak-menubar': '1' },
      el('div', { class: 'oak-menubar-left' },
        el('span', { class: 'brand-title' }, 'Program Builder'),
        fileMenu.wrap,
        showMenu?.wrap,
        viewMenu.wrap,
        helpMenu.wrap,
      ),
      el('div', { class: 'oak-menubar-right' },
        project && el('span', {
          class: `runtime-pill compact ${overTarget ? 'over' : ''}`,
          'data-tip': 'Total number of segments and combined running time of all built audio and video pieces in this program.',
        },
          `${project.items.length} ${project.items.length === 1 ? 'segment' : 'segments'}${totalSec > 0 ? ` · ${fmtHumanDuration(totalSec)}` : ''}${overTarget ? ` (over ${project.targetDurationMin}m goal)` : ''}`,
        ),
        project && el('span', { class: 'saved-pill compact', 'data-saved-pill': '1', 'data-tip': 'Shows that your latest edits are safely saved in your concert folder on this computer.' }, ctx.savedLabel),
      ),
    ),
    // Row 2 (~44px): ONE Sleek Main Action & Tabs Row (Title + Details + Save | 4 Tabs | Deliver + Concert Mode + Build Project!)
    el('div', { class: 'oak-mainbar', 'data-oak-mainbar': '1' },
      el('div', { class: 'oak-mainbar-left' },
        project
          ? el('input', {
              class: 'meta-input title compact',
              'aria-label': 'Program title',
              placeholder: 'Program Title',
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
            })
          : el('button', {
              type: 'button',
              class: 'oak-btn sm',
              'data-tip': 'Open your saved concerts or create a brand-new concert program.',
              onclick: () => ctx.openMyProgramsModal(),
            }, '☰ My Programs'),
        detailsWrap,
        project && el('button', {
          type: 'button',
          class: 'oak-btn sm',
          'data-save-btn': '1',
          'data-tip': 'Everything saves automatically as you work — click Save anytime (or press Ctrl+S) to save right now and create a safe restore point.',
          onclick: () => void ctx.manualSaveNow(),
        }, svgIcon('save'), 'Save'),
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
              openTopMenu = null;
              if (id !== 'program') {
                stopTtsPreviewAudio();
                closeClipPipPreview();
              }
              ctx.activeTab = id;
              render();
            },
          }, lbl),
        ),
      ),
      el('div', { class: 'oak-mainbar-right' },
        project && deliverWrap,
        project && el('button', {
          type: 'button',
          class: 'oak-btn sm stage',
          'data-tip': 'Launch full-screen Concert Mode for your live audience — includes Lobby Screen, Sound Check, Soft Lobby Music, Big PLAY & Big PAUSE controls, and dual-screen projector support.',
          onclick: () => ctx.openConcertMode(),
        }, '▶ Concert Mode'),
        projEval && el('div', { class: 'project-dag-group', 'data-project-dag-group': '1' },
          el('span', {
            class: `project-dag-pill compact ${ctx.projectBuilding ? 'warn' : projEval.status === 'ready' ? 'ok' : projEval.status === 'empty' ? 'empty' : 'warn'}`,
            'data-project-dag-pill': '1',
            'data-project-dag-status': ctx.projectBuilding ? 'building' : projEval.status,
            'data-tip': ctx.projectBuilding ? 'Building project segments and finalizing Program Notes & running order…' : projEval.reason,
          },
            ctx.projectBuilding
              ? 'Building…'
              : projEval.status === 'ready'
                ? 'Project Ready ✓'
                : projEval.status === 'empty'
                  ? 'No Segments'
                  : projEval.pendingSegmentCount > 0
                    ? `Needs Build (${projEval.pendingSegmentCount})`
                    : 'Needs Rebuild',
          ),
          el('button', {
            type: 'button',
            class: `oak-btn sm build-proj${projEval.status === 'needs-build' && !ctx.projectBuilding ? ' active' : ''}`,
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
          }, ctx.projectBuilding ? 'Building…' : 'Build Project'),
        ),
      ),
    ),
  );

  // ---- Permanent Slim Fixed-Height (32px) Status & Update Strip (Zero Vertical Layout Shift!) ----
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

  if (openTopMenu) {
    const popEl = document.querySelector(`[data-top-menu-pop="${openTopMenu}"]`) as HTMLElement | null;
    const anchorEl = (
      openTopMenu === 'deliver'
        ? document.querySelector('[data-deliver-btn]')
        : document.querySelector(`[data-top-menu-btn="${openTopMenu}"]`)
    ) as HTMLElement | null;
    if (popEl && anchorEl) {
      window.requestAnimationFrame(() => positionPopoverMenu(popEl, anchorEl));
    }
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

  // Reliable launch-1 update detection: cache-busted fetch + automatic 6s retry if initial network wakes late + focus/online re-check!
  const runBackgroundUpdateCheck = async (force = false, allowFollowUpRetry = false): Promise<void> => {
    if (updateCheckInFlight || updateInstalling) return;
    const now = Date.now();
    if (!force && lastUpdateCheckAt > 0 && now - lastUpdateCheckAt < 10 * 60 * 1000) return;
    updateCheckInFlight = true;
    try {
      const u = await bridge.checkAppUpdate();
      if (u.checkedOk !== false) {
        lastUpdateCheckAt = Date.now();
      } else if (allowFollowUpRetry) {
        window.setTimeout(() => { void runBackgroundUpdateCheck(true, false); }, 6000);
      }
      if (u.updateAvailable && u.latestVersion !== dismissedUpdateVersion) {
        updateBannerVersion = u.latestVersion;
        updateBannerUrl = u.downloadUrl;
        syncProgressDom(ctx.activeJob);
      }
    } catch {
      if (allowFollowUpRetry) {
        window.setTimeout(() => { void runBackgroundUpdateCheck(true, false); }, 6000);
      }
    } finally {
      updateCheckInFlight = false;
    }
  };
  void runBackgroundUpdateCheck(true, true);
  window.addEventListener('online', () => { void runBackgroundUpdateCheck(true, false); });
  window.addEventListener('focus', () => { void runBackgroundUpdateCheck(false, false); });

  // Always sync header cloud button status & run automatic startup Google Drive sync when signed in
  void ctx.refreshGDriveHeaderState().then(() => {
    if (ctx.settings.gdriveAutoSync && gdriveSignedIn) {
      void ctx.syncCloudNow({ silent: true, reason: 'startup' });
    }
  });
}

// Global Ctrl+S / Cmd+S shortcut + Escape / Click-Outside dismissal for Classic Top Menus, Show Details & Deliver/USB
window.addEventListener('keydown', (e: KeyboardEvent) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    void ctx.manualSaveNow();
    return;
  }
  if (e.key === 'Escape' && openTopMenu && !hasOpenModal()) {
    e.preventDefault();
    openTopMenu = null;
    hideTooltipNow();
    render();
  }
});

document.addEventListener('pointerdown', (e: PointerEvent) => {
  if (!openTopMenu) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest('[data-top-menu-wrap]') || target?.closest('[data-deliver-menu-wrap]')) return;
  openTopMenu = null;
  hideTooltipNow();
  render();
}, true);

window.addEventListener('resize', () => {
  if (!openTopMenu) return;
  const popEl = document.querySelector(`[data-top-menu-pop="${openTopMenu}"]`) as HTMLElement | null;
  const anchorEl = (
    openTopMenu === 'deliver'
      ? document.querySelector('[data-deliver-btn]')
      : document.querySelector(`[data-top-menu-btn="${openTopMenu}"]`)
  ) as HTMLElement | null;
  positionPopoverMenu(popEl, anchorEl);
});

void boot();

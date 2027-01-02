// Shared renderer context, DOM helper, and friendly modal/toast primitives for Program Builder Desktop.
import {
  clampPaceSpeed,
  DESKTOP_PACE_MAX,
  DESKTOP_PACE_MIN,
  DESKTOP_PACE_PRESETS,
  DESKTOP_PACE_STEP,
  matchPacePresetValue,
  type DesktopBridge,
  type DesktopSettings,
  type LoadedProjectState,
  type ProgressEvent,
  type ProjectBuildEval,
  type VoiceStatusEntry,
} from '../../../src/lib/program-desktop';

export type ActiveTab = 'program' | 'notes' | 'attendance' | 'settings';

export interface TabViewParts {
  toolbar?: HTMLElement | null;
  content: HTMLElement;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, any> | null,
  ...children: Array<Node | string | number | false | null | undefined>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = String(v);
      else if (k === 'style' && typeof v === 'string') node.setAttribute('style', v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'open') (node as any)[k] = Boolean(v);
      else if (k === 'value') (node as any).value = String(v);
      else if (k === 'html') node.innerHTML = String(v);
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const ch of children) {
    if (ch === undefined || ch === null || ch === false) continue;
    node.append(typeof ch === 'string' || typeof ch === 'number' ? document.createTextNode(String(ch)) : ch);
  }
  return node;
}

export interface AppCtx {
  bridge: DesktopBridge;
  /** True exclusively inside the zero-install Concert-Only Portable Electron Player (no Editor/Settings/GDrive). */
  isPortablePlayer?: boolean;
  settings: DesktopSettings;
  loaded: LoadedProjectState | null;
  voices: VoiceStatusEntry[];
  voicesTotalBytes: number;
  activeTab: ActiveTab;
  activeItemId: string | null;
  activeJob: ProgressEvent | null;
  activeItemProgressId: string | null;
  projectBuilding: boolean;
  savedLabel: string;
  render(): void;
  getProjectDagEval(): ProjectBuildEval | null;
  syncProjectDagDom(): void;
  buildProjectNow(opts?: { forceRebuildAll?: boolean }): Promise<boolean>;
  ensureProjectReadyOrConfirm(actionLabel: string, onProceed: () => void | Promise<void>, opts?: { allowWhenEmpty?: boolean }): Promise<void>;
  setLocalProgress(ev: ProgressEvent | null, opts?: { itemId?: string | null; onCancel?: () => void }): void;
  cancelActiveJob(): void;
  toast(msg: string, kind?: 'info' | 'ok' | 'err'): void;
  alert(title: string, message: string): Promise<void>;
  confirm(title: string, message: string, confirmLabel?: string, danger?: boolean): Promise<boolean>;
  openJoinSegmentsModal(sourceIds: string[]): void;
  saveProjectNow(checkpointLabel?: string): Promise<void>;
  manualSaveNow(): Promise<void>;
  refreshVoices(): Promise<void>;
  openMyProgramsModal(): void;
  openVoiceManagerModal(): void;
  openPrintModal(kind: 'handout' | 'attendance' | 'cue-sheet' | 'quick-guide' | 'repertoire'): void;
  openWikiModal(opts: {
    bucket: 'card_images' | 'notes_images';
    onInsert: (res: { title: string; extract: string; relFile?: string; url?: string }) => void;
  }): void;
  openReuseModal(opts?: { insertAtIndex?: number }): void;
  openUsbExportModal(mode?: 'usb' | 'folder'): void;
  openPortablePlayerExportModal(): void;
  exportConcertZipNow(): Promise<void>;
  openConcertHandoffModal(): void;
  openQuickGuideModal(initialLessonId?: string): void;
  openAboutModal(): void;
  openAudienceQrModal(opts?: { onPrepared?: (prep: any) => void }): void;
  openOperatorRemoteModal(opts?: { onPrepared?: (prep: any) => void }): void;
  openRelayQrModal(opts?: { onPrepared?: () => void }): void;
  openExportRelaySetupModal(): void;
  openImportRelaySetupModal(opts?: { reason?: 'unconfigured' | 'rotated401'; onImported?: () => void }): void;
  openRehearsal(startIndex?: number): void;
  openConcertMode(startIndex?: number): void;
  triggerAutoGDriveBackup(reason: string): void;
  syncCloudNow(opts?: { silent?: boolean; reason?: string }): Promise<void>;
  scheduleIdleGDriveSync(reason?: string): void;
  refreshGDriveHeaderState(): Promise<void>;
  installAppUpdateNow(downloadUrl?: string, latestVersion?: string): Promise<void>;
}

/** Crisp cross-platform inline SVG icons (zero missing-emoji boxes on Windows or Linux). */
export function svgIcon(kind: 'save' | 'mic' | 'speaker' | 'clock' | 'music' | 'play' | 'pause' | 'restart' | 'calendar'): HTMLElement {
  const paths: Record<typeof kind, string> = {
    save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M7 3v5h8V3"/><rect x="7" y="13" width="10" height="8" rx="1"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v4"/><path d="M8 22h8"/>',
    speaker: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    play: '<polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4" width="4.5" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="4" width="4.5" height="16" rx="1" fill="currentColor" stroke="none"/>',
    restart: '<rect x="5" y="5" width="2.8" height="14" rx="1" fill="currentColor" stroke="none"/><polygon points="19 5 9 12 19 19 19 5" fill="currentColor" stroke="none"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  };
  return el('span', {
    'aria-hidden': 'true',
    style: 'display:inline-flex;align-items:center;vertical-align:-0.16em;margin-right:5px;flex-shrink:0',
    html: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${paths[kind]}</svg>`,
  });
}

/** Renders a reusable inline Oak & Gold live progress bar (updated smoothly in-place by main.ts). */
export function renderInlineProgress(ev: ProgressEvent, onCancel?: () => void): HTMLElement {
  const indet = ev.pct < 0 && !ev.done;
  const pctClamped = Math.max(0, Math.min(100, Math.round(ev.pct)));
  return el('div', { class: 'inline-progress', role: 'status', 'data-live-progress': '1' },
    el('div', { class: 'inline-progress-text' },
      el('strong', { 'data-lp-title': '1' }, ev.title),
      el('span', { 'data-lp-detail': '1' }, ev.detail || ''),
    ),
    el('div', { class: 'progress-track' },
      el('div', {
        class: `progress-fill${indet ? ' indeterminate' : ''}`,
        'data-lp-fill': '1',
        style: indet ? '' : `width:${pctClamped}%`,
      }),
    ),
    el('strong', { 'data-lp-pct': '1', style: indet ? 'display:none' : '' }, `${pctClamped}%`),
    ev.cancellable && !ev.done && onCancel && el('button', {
      type: 'button',
      class: 'btn sm danger',
      'data-lp-cancel': '1',
      onclick: () => onCancel(),
    }, 'Cancel'),
  );
}

/**
 * Reusable synchronized Pace Preset dropdown (with blank entry for custom speeds, defaulting to Calm Concert 0.96×)
 * paired with a continuous fine-tuning slider (0.75×–1.25×, 0.01× step) and live numeric readout.
 */
export function createSyncedPaceControl(opts: {
  value: number;
  onChange: (speed: number) => void;
  onCommit?: (speed: number) => void;
  selectTip?: string;
  sliderTip?: string;
}): HTMLElement {
  const initial = clampPaceSpeed(opts.value || 0.96);
  const matched = matchPacePresetValue(initial);

  const readout = el('span', { class: 'pace-val', 'data-pace-readout': '1' }, `${initial.toFixed(2)}×`);

  const sel = el('select', {
    class: 'select',
    'aria-label': 'Speaking pace preset',
    'data-pace-select': '1',
    'data-tip': opts.selectTip || 'Pick a speaking pace preset (Calm Concert 0.96× is recommended). Automatically switches to blank when you fine-tune a custom pace with the slider.',
  },
    el('option', { value: '', selected: matched === '' }, ''),
    ...DESKTOP_PACE_PRESETS.map(([preset, lbl]) => {
      const val = preset.toFixed(2);
      return el('option', { value: val, selected: matched === val }, `Pace: ${lbl}`);
    }),
  ) as HTMLSelectElement;

  const slider = el('input', {
    type: 'range',
    class: 'pace-slider',
    'aria-label': 'Speaking pace slider',
    'data-pace-slider': '1',
    min: String(DESKTOP_PACE_MIN),
    max: String(DESKTOP_PACE_MAX),
    step: String(DESKTOP_PACE_STEP),
    value: initial.toFixed(2),
    'data-tip': opts.sliderTip || 'Drag smoothly to fine-tune speaking speed from 0.50× (50% half speed) to 1.25× (faster) — stays synced with the preset dropdown and Build Segment status.',
  }) as HTMLInputElement;

  sel.addEventListener('change', () => {
    if (!sel.value) return; // clicking blank entry directly leaves current custom speed untouched
    const sp = clampPaceSpeed(Number(sel.value));
    slider.value = sp.toFixed(2);
    readout.textContent = `${sp.toFixed(2)}×`;
    opts.onChange(sp);
    opts.onCommit?.(sp);
  });

  slider.addEventListener('input', () => {
    const sp = clampPaceSpeed(Number(slider.value));
    readout.textContent = `${sp.toFixed(2)}×`;
    sel.value = matchPacePresetValue(sp);
    opts.onChange(sp);
  });

  slider.addEventListener('change', () => {
    const sp = clampPaceSpeed(Number(slider.value));
    opts.onCommit?.(sp);
  });

  return el('div', { class: 'pace-control-group', 'data-pace-control': '1' }, sel, slider, readout);
}

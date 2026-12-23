// Shared renderer context, DOM helper, and friendly modal/toast primitives for Program Builder Desktop.
import type {
  DesktopBridge,
  DesktopSettings,
  LoadedProjectState,
  ProgressEvent,
  VoiceStatusEntry,
} from '../../../src/lib/program-desktop';

export type ActiveTab = 'program' | 'notes' | 'attendance' | 'settings';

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
  settings: DesktopSettings;
  loaded: LoadedProjectState | null;
  voices: VoiceStatusEntry[];
  voicesTotalBytes: number;
  activeTab: ActiveTab;
  activeItemId: string | null;
  activeJob: ProgressEvent | null;
  activeItemProgressId: string | null;
  savedLabel: string;
  render(): void;
  setLocalProgress(ev: ProgressEvent | null, opts?: { itemId?: string | null; onCancel?: () => void }): void;
  cancelActiveJob(): void;
  toast(msg: string, kind?: 'info' | 'ok' | 'err'): void;
  confirm(title: string, message: string, confirmLabel?: string, danger?: boolean): Promise<boolean>;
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
  openReuseModal(): void;
  openUsbExportModal(mode?: 'usb' | 'folder'): void;
  exportConcertZipNow(): Promise<void>;
  openConcertHandoffModal(): void;
  openQuickGuideModal(): void;
  openRehearsal(startIndex?: number): void;
  openConcertMode(startIndex?: number): void;
  triggerAutoGDriveBackup(reason: string): void;
  syncCloudNow(opts?: { silent?: boolean; reason?: string }): Promise<void>;
  scheduleIdleGDriveSync(reason?: string): void;
  refreshGDriveHeaderState(): Promise<void>;
  installAppUpdateNow(downloadUrl?: string, latestVersion?: string): Promise<void>;
}

/** Crisp cross-platform inline SVG icons (zero missing-emoji boxes on Windows or Linux). */
export function svgIcon(kind: 'save' | 'mic' | 'speaker' | 'clock' | 'music'): HTMLElement {
  const paths: Record<typeof kind, string> = {
    save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M7 3v5h8V3"/><rect x="7" y="13" width="10" height="8" rx="1"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v4"/><path d="M8 22h8"/>',
    speaker: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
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

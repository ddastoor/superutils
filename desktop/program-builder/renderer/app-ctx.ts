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
  refreshVoices(): Promise<void>;
  openMyProgramsModal(): void;
  openVoiceManagerModal(): void;
  openPrintModal(kind: 'handout' | 'attendance' | 'cue-sheet' | 'quick-guide'): void;
  openWikiModal(opts: {
    bucket: 'card_images' | 'notes_images';
    onInsert: (res: { title: string; extract: string; relFile?: string; url?: string }) => void;
  }): void;
  openReuseModal(): void;
  openUsbExportModal(mode?: 'usb' | 'folder'): void;
  openConcertHandoffModal(): void;
  openQuickGuideModal(): void;
  openRehearsal(startIndex?: number): void;
  openConcertMode(startIndex?: number): void;
  triggerAutoGDriveBackup(reason: string): void;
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

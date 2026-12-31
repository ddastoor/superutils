// Universal Senior-Friendly Custom Floating Tooltip Engine for Program Builder Desktop.
// - Warm Pale Buttercream Yellow (#FFFBE6) rounded rectangle with crisp 2px solid black border (#111)
// - Generous readable font (scales with A / A+ / A++), gentle 300ms hover delay, stays visible indefinitely
//   while the mouse rests on the control, and closes immediately on mouseleave, click, scroll, Escape, or detach.
// - Automatically intercepts any native `title` attribute and converts it to `data-tip` so tiny OS tooltips never clash.

const HOVER_DELAY_MS = 300;
const FOCUS_DELAY_MS = 220;

let tipEl: HTMLDivElement | null = null;
let arrowEl: HTMLDivElement | null = null;
let textEl: HTMLDivElement | null = null;
let activeTarget: HTMLElement | null = null;
let pendingTarget: HTMLElement | null = null;
let showTimer: number | null = null;
let checkEnabled: () => boolean = () => true;
let initialized = false;

function ensureTipDom(): void {
  const desiredParent = (document.fullscreenElement as HTMLElement | null) || document.body;
  if (tipEl && tipEl.isConnected) {
    if (tipEl.parentElement !== desiredParent) desiredParent.append(tipEl);
    return;
  }
  tipEl = document.createElement('div');
  tipEl.id = 'pb-tooltip';
  tipEl.className = 'pb-tooltip';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.setAttribute('aria-hidden', 'true');

  textEl = document.createElement('div');
  textEl.className = 'pb-tooltip-text';
  arrowEl = document.createElement('div');
  arrowEl.className = 'pb-tooltip-arrow';

  tipEl.append(textEl, arrowEl);
  desiredParent.append(tipEl);
}

/** Update live tooltip text smoothly in place when a persistent button's state/tip changes while hovered. */
export function refreshTooltipForElement(target: HTMLElement): void {
  if (!target.isConnected || activeTarget !== target || !tipEl?.classList.contains('show') || !textEl) return;
  const next = target.getAttribute('data-tip')?.trim();
  if (!next) {
    hideTooltipNow();
    return;
  }
  if (textEl.textContent !== next) {
    textEl.textContent = next;
    positionTooltip(target);
  }
}

function clearTimer(): void {
  if (showTimer !== null) {
    window.clearTimeout(showTimer);
    showTimer = null;
  }
  pendingTarget = null;
}

export function hideTooltipNow(): void {
  clearTimer();
  if (activeTarget) {
    activeTarget.removeAttribute('aria-describedby');
    activeTarget = null;
  }
  if (tipEl) {
    tipEl.classList.remove('show');
    tipEl.setAttribute('aria-hidden', 'true');
  }
}

function findTipTarget(node: EventTarget | null): { target: HTMLElement; text: string } | null {
  let cur = node instanceof HTMLElement ? node : (node instanceof Node ? node.parentElement : null);
  while (cur && cur !== document.body && cur !== document.documentElement) {
    // Migrate native `title` to `data-tip` on sight so the tiny OS tooltip NEVER appears alongside ours
    const nativeTitle = cur.getAttribute('title');
    if (nativeTitle && nativeTitle.trim()) {
      if (!cur.getAttribute('data-tip')) cur.setAttribute('data-tip', nativeTitle.trim());
      cur.removeAttribute('title');
    }
    const tip = cur.getAttribute('data-tip')?.trim();
    if (tip) return { target: cur, text: tip };
    cur = cur.parentElement;
  }
  return null;
}

function positionTooltip(target: HTMLElement): void {
  if (!tipEl || !arrowEl || !target.isConnected) {
    hideTooltipNow();
    return;
  }
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    hideTooltipNow();
    return;
  }

  // Ensure measurable layout before positioning
  tipEl.style.left = '0px';
  tipEl.style.top = '0px';
  const tw = tipEl.offsetWidth || 280;
  const th = tipEl.offsetHeight || 56;
  const margin = 12;
  const gap = 11;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Prefer placing ABOVE the control; flip BELOW if not enough room above (e.g., top header bar)
  const canPlaceAbove = rect.top - gap - th >= margin;
  const canPlaceBelow = rect.bottom + gap + th <= vh - margin;
  const placeBelow = !canPlaceAbove && (canPlaceBelow || rect.top < vh / 2);

  let top = placeBelow ? rect.bottom + gap : rect.top - gap - th;
  top = Math.max(margin, Math.min(vh - margin - th, top));

  const targetCenterX = rect.left + rect.width / 2;
  let left = targetCenterX - tw / 2;
  left = Math.max(margin, Math.min(vw - margin - tw, left));

  tipEl.style.left = `${Math.round(left)}px`;
  tipEl.style.top = `${Math.round(top)}px`;
  tipEl.dataset.place = placeBelow ? 'below' : 'above';

  // Position arrow squarely toward the control's horizontal center
  const arrowX = Math.max(16, Math.min(tw - 16, targetCenterX - left));
  arrowEl.style.left = `${Math.round(arrowX)}px`;
}

function showTooltipFor(target: HTMLElement, text: string): void {
  if (!checkEnabled() || !target.isConnected) return;
  ensureTipDom();
  if (!tipEl || !textEl) return;
  if (activeTarget && activeTarget !== target) {
    activeTarget.removeAttribute('aria-describedby');
  }
  activeTarget = target;
  target.setAttribute('aria-describedby', 'pb-tooltip');
  textEl.textContent = text;
  tipEl.setAttribute('aria-hidden', 'false');
  positionTooltip(target);
  tipEl.classList.add('show');
}

function scheduleTooltip(target: HTMLElement, text: string, delayMs: number): void {
  if (!checkEnabled()) {
    hideTooltipNow();
    return;
  }
  if (activeTarget === target && tipEl?.classList.contains('show')) {
    // Refresh live text if dynamic (e.g., Play -> Pause or Sync -> Synced)
    if (textEl && textEl.textContent !== text) {
      textEl.textContent = text;
      positionTooltip(target);
    }
    return;
  }
  clearTimer();
  pendingTarget = target;
  showTimer = window.setTimeout(() => {
    showTimer = null;
    if (pendingTarget === target && target.isConnected && checkEnabled()) {
      // Re-read fresh text in case attribute changed during the 300ms delay
      const latest = target.getAttribute('data-tip')?.trim() || text;
      if (latest) showTooltipFor(target, latest);
    }
  }, delayMs);
}

export function initTooltipSystem(isEnabled: () => boolean): void {
  checkEnabled = isEnabled;
  if (initialized) return;
  initialized = true;
  ensureTipDom();

  document.addEventListener('pointerover', (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const hit = findTipTarget(e.target);
    if (!hit) {
      hideTooltipNow();
      return;
    }
    if (activeTarget && activeTarget !== hit.target) hideTooltipNow();
    scheduleTooltip(hit.target, hit.text, HOVER_DELAY_MS);
  }, true);

  document.addEventListener('pointerout', (e: PointerEvent) => {
    const cur = activeTarget || pendingTarget;
    if (!cur) return;
    const rel = e.relatedTarget as Node | null;
    if (rel && cur.contains(rel)) return;
    hideTooltipNow();
  }, true);

  document.addEventListener('pointerdown', () => {
    hideTooltipNow();
  }, true);

  document.addEventListener('focusin', (e: FocusEvent) => {
    const hit = findTipTarget(e.target);
    if (!hit) return;
    // Only show focus tooltips on keyboard focus (:focus-visible), never popping back up 220ms after a mouse click!
    try {
      if (!hit.target.matches(':focus-visible')) return;
    } catch { /* fallback if unsupported */ }
    // Show on keyboard focus for buttons/tabs/controls (avoid popping up while typing inside large text editors)
    const tag = hit.target.tagName;
    if (tag === 'TEXTAREA' || hit.target.isContentEditable) return;
    scheduleTooltip(hit.target, hit.text, FOCUS_DELAY_MS);
  }, true);

  document.addEventListener('focusout', () => {
    hideTooltipNow();
  }, true);

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') hideTooltipNow();
  }, true);

  window.addEventListener('scroll', () => {
    hideTooltipNow();
  }, true);

  window.addEventListener('resize', () => {
    if (activeTarget && tipEl?.classList.contains('show')) {
      positionTooltip(activeTarget);
    }
  });

  window.addEventListener('blur', () => {
    hideTooltipNow();
  });

  document.addEventListener('fullscreenchange', () => {
    ensureTipDom();
    if (activeTarget && tipEl?.classList.contains('show')) {
      positionTooltip(activeTarget);
    }
  });
}

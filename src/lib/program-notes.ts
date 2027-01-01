// Pure zero-DOM HTML, printable sheet, Concert Display Card, Audience Take-Home, and native
// Microsoft Word (.docx via fflate OOXML) generators for Program Builder Desktop.
// Works identically in Node unit tests, Electron main process, and browser renderer.
import { zipSync, strToU8 } from 'fflate';
import { escText } from './richtext';
import {
  itemFilename,
  isPlayableKind,
  effectiveOutputExt,
  getBuildingBlockSourceIds,
  supportsPrintedBookletNote,
  safeFileStem,
  type ProgramProject,
  type ProgramItem,
} from './program';
import {
  cardThemeById,
  formatFriendlyDate,
  defaultProgramNotes,
  defaultAttendanceData,
  type DisplayCard,
  type HandoutLayout,
  type PaperSize,
  type RepertoireArchiveReport,
} from './program-desktop';

// ------------------------------------------------------------------ Shared Formatting & Sanitization

export function fmtMinSec(sec: number): string {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export function fmtHumanDuration(sec: number): string {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h} hr ${m} min`;
  if (m > 0) return rem > 0 ? `${m} min ${rem}s` : `${m} min`;
  return `${rem}s`;
}

/** Strict zero-DOM HTML sanitizer for Display Cards & Program Notes (allows clean formatting + local/data images). */
export function sanitizeRichHtml(raw: string): string {
  if (!raw) return '';
  let s = String(raw);
  // Strip dangerous tags completely along with their contents
  s = s.replace(/<\s*(script|style|iframe|object|embed|form|input|button|meta|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  s = s.replace(/<\s*(script|style|iframe|object|embed|form|input|button|meta|link)\b[^>]*\/?>/gi, '');
  // Strip inline event handlers and javascript: URLs
  s = s.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/(href|src)\s*=\s*["']\s*javascript:[^"']*["']/gi, '$1=""');
  return s;
}

export function stripHtmlToPlain(html: string): string {
  return String(html || '')
    .replace(/<\/(?:p|div|h[1-6]|li|blockquote|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ------------------------------------------------------------------ 1. Colorful Audience Display Card Schedule & HTML

export interface ScheduledCardSlide {
  card: DisplayCard;
  startSec: number;
  durationSec: number;
}

/**
 * Computes exact per-card timing for an MP3 slideshow (used both in Concert Mode AND when baking
 * MP3 + colorful cards into a universal 1080p MP4 for USB sticks / VLC!).
 */
export function computeCardSlideSchedule(
  cards: readonly DisplayCard[],
  totalAudioSec: number,
  mode: 'auto' | 'timed' | 'manual' = 'auto',
): ScheduledCardSlide[] {
  if (!cards.length) return [];
  const total = Math.max(2, Number.isFinite(totalAudioSec) && totalAudioSec > 0 ? totalAudioSec : cards.length * 10);

  if (mode === 'timed') {
    const starts = cards.map((c, idx) => {
      if (idx === 0) return Math.max(0, Number(c.startSec) || 0);
      const val = Number(c.startSec);
      return Number.isFinite(val) && val > 0 ? val : (total * idx) / cards.length;
    });
    // Ensure strictly non-decreasing starts with at least 1.5s per slide
    const clamped: number[] = [];
    for (let i = 0; i < starts.length; i++) {
      const minStart = i === 0 ? 0 : clamped[i - 1] + 1.5;
      const maxStart = Math.max(minStart, total - (starts.length - i) * 1.5);
      clamped.push(Math.min(maxStart, Math.max(minStart, starts[i])));
    }
    return cards.map((card, i) => {
      const startSec = clamped[i];
      const nextStart = i + 1 < clamped.length ? clamped[i + 1] : total;
      return { card, startSec, durationSec: Math.max(1.5, nextStart - startSec) };
    });
  }

  // 'auto' and 'manual' fallback for USB MP4: evenly divide total duration across all N cards
  const each = total / cards.length;
  return cards.map((card, i) => ({
    card,
    startSec: i * each,
    durationSec: each,
  }));
}

/**
 * Renders a single Colorful Audience Display Card into a complete, razor-sharp HTML document
 * suitable for 1920×1080 full-screen MP3 slideshows, 576×1080 (30%) MP4 right-hand side panes,
 * OR live Concert/Rehearsal overlays.
 */
export function renderDisplayCardDocument(
  card: DisplayCard,
  opts: {
    mode: 'fullscreen' | 'sidepane';
    programTitle?: string;
    itemTitle?: string;
    artist?: string;
    serialLabel?: string;
    slideIndex?: number;
    slideTotal?: number;
    imageSrc?: string;
  },
): string {
  const theme = cardThemeById(card.theme);
  const safeBody = sanitizeRichHtml(card.bodyHtml || '');
  const headline = escText(card.headline || opts.itemTitle || '');
  const artist = escText(opts.artist || '');
  const prog = escText(opts.programTitle || '');
  const caption = escText(card.imageCaption || '');
  const hasImg = Boolean(opts.imageSrc) && card.layout !== 'story-only';
  const side = opts.mode === 'sidepane';
  const counter = opts.slideTotal && opts.slideTotal > 1 ? `Card ${(opts.slideIndex ?? 0) + 1} of ${opts.slideTotal}` : '';
  const bodyPlain = stripHtmlToPlain(safeBody);
  const bodyLen = bodyPlain.length;
  // Generous initial fallback sizes (tuned for 6 ft x 4 ft hall projectors); fitDisplayCardDocument()
  // then binary-searches the exact largest pixel size that fits with ZERO clipping!
  const initBodyPx = side
    ? (bodyLen > 380 ? 22 : bodyLen > 200 ? 28 : 36)
    : (bodyLen > 520 ? 30 : bodyLen > 260 ? 40 : 54);
  const initTitlePx = side
    ? Math.min(60, Math.round(initBodyPx * 1.32))
    : Math.min(96, Math.round(initBodyPx * 1.38));
  const initArtistPx = side
    ? Math.round(Math.max(16, Math.min(26, initBodyPx * 0.6)))
    : Math.round(Math.max(22, Math.min(40, initBodyPx * 0.6)));
  const initGapPx = side ? 12 : 20;
  const initLh = side ? 1.38 : 1.38;

  const imgBlock = hasImg
    ? `<figure class="dc-fig">
         <img src="${escText(opts.imageSrc!)}" alt="${headline}" />
         ${caption ? `<figcaption>${caption}</figcaption>` : ''}
       </figure>`
    : '';

  const textBlock = `<div class="dc-copy">
    ${artist ? `<div class="dc-artist">${artist}</div>` : ''}
    <h1 class="dc-title">${headline}</h1>
    <div class="dc-rule"></div>
    <div class="dc-body">${safeBody || '<p></p>'}</div>
  </div>`;

  const gridClass = side
    ? 'dc-grid-side'
    : !hasImg
      ? 'dc-grid-text'
      : card.layout === 'top-banner'
        ? 'dc-grid-top'
        : card.layout === 'photo-right'
          ? 'dc-grid-right'
          : 'dc-grid-left';

  return `<!DOCTYPE html>
<html lang="en" data-dc-mode="${side ? 'sidepane' : 'fullscreen'}" data-dc-has-img="${hasImg ? '1' : '0'}" data-dc-has-body="${bodyLen > 0 ? '1' : '0'}">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%; overflow: hidden;
    background: ${theme.bg};
    color: ${theme.ink};
    font-family: 'Literata', Georgia, 'Times New Roman', serif;
  }
  .dc-stage {
    width: 100%; height: 100%;
    padding: ${side ? '22px 20px' : '32px 46px'};
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .dc-frame {
    flex: 1; min-height: 0; overflow: hidden;
    border: 2px solid ${theme.border};
    border-radius: 22px;
    background: ${theme.surface};
    padding: ${side ? '22px 22px' : '30px 42px'};
    display: flex; flex-direction: column; justify-content: space-between;
    gap: ${side ? '14px' : '18px'};
  }
  .dc-head {
    flex: 0 0 auto;
    display: flex; align-items: center; justify-content: space-between; gap: 16px;
    font-family: 'Noto Sans', 'Segoe UI', system-ui, sans-serif;
    font-size: ${side ? '15px' : '20px'};
    font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase;
    color: ${theme.accent};
  }
  .dc-main {
    flex: 1; min-height: 0; width: 100%; overflow: hidden;
    display: grid; gap: ${side ? '18px' : '42px'}; align-items: center;
  }
  .dc-grid-left { grid-template-columns: 0.82fr 1.18fr; }
  .dc-grid-right { grid-template-columns: 1.18fr 0.82fr; }
  .dc-grid-right .dc-fig { order: 2; }
  .dc-grid-top { grid-template-rows: 44% minmax(0, 1fr); align-items: stretch; }
  .dc-grid-text { grid-template-columns: minmax(0, 1fr); width: 100%; max-width: 1700px; margin: 0 auto; align-content: center; }
  .dc-grid-side { grid-template-rows: ${hasImg ? 'minmax(0, 40%) minmax(0, 1fr)' : 'minmax(0, 1fr)'}; align-items: ${hasImg ? 'stretch' : 'center'}; }
  .dc-fig {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 8px; min-height: 0; min-width: 0; max-height: 100%; overflow: hidden;
  }
  .dc-fig img {
    max-width: 100%;
    max-height: ${side ? 'calc(100% - 28px)' : card.layout === 'top-banner' ? 'calc(100% - 32px)' : '720px'};
    width: auto; height: auto; object-fit: contain;
    border-radius: 16px;
    border: 2px solid ${theme.border};
    box-shadow: 0 18px 42px rgba(0,0,0,0.34);
    flex-shrink: 1; min-height: 0;
  }
  .dc-fig figcaption {
    flex: 0 0 auto;
    font-family: 'Noto Sans', 'Segoe UI', system-ui, sans-serif;
    font-size: ${side ? '15px' : '19px'}; color: ${theme.muted}; text-align: center;
  }
  .dc-copy {
    display: flex; flex-direction: column; justify-content: center;
    gap: ${initGapPx}px;
    min-height: 0; min-width: 0; max-height: 100%; width: 100%;
    overflow: hidden;
  }
  .dc-grid-side .dc-copy { justify-content: ${hasImg ? 'flex-start' : 'center'}; }
  .dc-artist {
    font-family: 'Noto Sans', 'Segoe UI', system-ui, sans-serif;
    font-size: ${initArtistPx}px; font-weight: 600; color: ${theme.accent};
    line-height: 1.25;
  }
  .dc-title {
    font-size: ${initTitlePx}px; line-height: 1.12; font-weight: 700; color: ${theme.ink};
    overflow-wrap: break-word;
  }
  .dc-rule { width: 92px; height: 4px; border-radius: 2px; background: ${theme.accent}; flex-shrink: 0; }
  .dc-body {
    font-size: ${initBodyPx}px; line-height: ${initLh}; color: ${theme.ink};
    overflow-wrap: break-word;
  }
  .dc-body p + p, .dc-body ul, .dc-body ol, .dc-body blockquote { margin-top: 0.55em; }
  .dc-body ul, .dc-body ol { padding-left: 1.3em; }
  .dc-body blockquote { border-left: 4px solid ${theme.accent}; padding-left: 16px; font-style: italic; color: ${theme.muted}; }
  .dc-foot {
    flex: 0 0 auto;
    display: flex; justify-content: space-between; align-items: center;
    font-family: 'Noto Sans', 'Segoe UI', system-ui, sans-serif;
    font-size: ${side ? '15px' : '19px'}; color: ${theme.muted}; font-weight: 500;
  }
</style>
</head>
<body>
  <div class="dc-stage">
    <div class="dc-frame">
      <div class="dc-head">
        <span>${opts.serialLabel ? `${escText(opts.serialLabel)} · ` : ''}${prog || 'Music Appreciation Program'}</span>
        <span>${escText(counter)}</span>
      </div>
      <div class="dc-main ${gridClass}">
        ${imgBlock}
        ${textBlock}
      </div>
      <div class="dc-foot">
        <span>${escText(opts.itemTitle || '')}</span>
        <span></span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Deterministic layout binary-search auto-fitter for Concert Display Cards.
 * Finds the exact largest font size (up to 78px body / 106px title on 1920x1080 hall projectors,
 * 48px body / 64px title on 576x1080 video side cards) where ZERO text, bullets, quotes,
 * captions, or photos clip or overflow — runs in ~2-4ms with zero `allow-scripts` needed!
 */
export function fitDisplayCardDocument(doc: Document | null | undefined): number {
  if (!doc || !doc.documentElement) return 0;
  const root = doc.documentElement;
  const frame = doc.querySelector('.dc-frame') as HTMLElement | null;
  const main = doc.querySelector('.dc-main') as HTMLElement | null;
  const copy = doc.querySelector('.dc-copy') as HTMLElement | null;
  if (!frame || !main || !copy) return 0;

  const win = doc.defaultView;
  const vw = Math.max(100, root.clientWidth || win?.innerWidth || 0);
  const vh = Math.max(100, root.clientHeight || win?.innerHeight || 0);
  const side = root.getAttribute('data-dc-mode') === 'sidepane';
  const hasBody = root.getAttribute('data-dc-has-body') !== '0';
  const fig = doc.querySelector('.dc-fig') as HTMLElement | null;
  const artistEl = doc.querySelector('.dc-artist') as HTMLElement | null;
  const titleEl = doc.querySelector('.dc-title') as HTMLElement | null;
  const bodyEl = doc.querySelector('.dc-body') as HTMLElement | null;

  const vpScale = Math.max(0.28, Math.min(1.15, side ? Math.min(vw / 576, vh / 1080) : Math.min(vw / 1920, vh / 1080)));
  const minBody = Math.max(10, Math.round((side ? 14 : 18) * vpScale));
  const maxBody = Math.max(minBody + 4, Math.round((side ? 48 : 78) * vpScale));
  const maxTitle = Math.round((side ? (hasBody ? 64 : 74) : (hasBody ? 106 : 118)) * vpScale);
  const minArtist = Math.max(11, Math.round((side ? 14 : 18) * vpScale));
  const maxArtist = Math.round((side ? 28 : 42) * vpScale);

  const applyCandidate = (b: number) => {
    const titleRatio = side ? (hasBody ? 1.32 : 1.45) : (hasBody ? 1.38 : 1.52);
    const titlePx = Math.min(maxTitle, Math.max(b + 2, Math.round(b * titleRatio)));
    const artistPx = Math.max(minArtist, Math.min(maxArtist, Math.round(b * 0.6)));
    const gapPx = Math.max(6, Math.min(Math.round((side ? 18 : 28) * vpScale), Math.round(b * 0.32)));
    const normB = b / vpScale;
    const lh = side
      ? (normB >= 34 ? 1.3 : 1.4)
      : (normB >= 54 ? 1.3 : normB >= 38 ? 1.36 : 1.44);
    copy.style.gap = `${gapPx}px`;
    if (artistEl) artistEl.style.fontSize = `${artistPx}px`;
    if (titleEl) titleEl.style.fontSize = `${titlePx}px`;
    if (bodyEl) {
      bodyEl.style.fontSize = `${b}px`;
      bodyEl.style.lineHeight = String(lh);
    }
  };

  const fits = (): boolean => {
    if (frame.scrollHeight > frame.clientHeight + 1 || frame.scrollWidth > frame.clientWidth + 1) return false;
    if (main.scrollHeight > main.clientHeight + 1 || main.scrollWidth > main.clientWidth + 1) return false;
    if (copy.scrollHeight > copy.clientHeight + 1 || copy.scrollWidth > copy.clientWidth + 1) return false;
    if (fig && (fig.scrollHeight > fig.clientHeight + 1 || fig.scrollWidth > fig.clientWidth + 1)) return false;
    if (titleEl && titleEl.scrollWidth > copy.clientWidth + 1) return false;
    if (bodyEl && bodyEl.scrollWidth > copy.clientWidth + 1) return false;
    return true;
  };

  let lo = minBody;
  let hi = maxBody;
  let best = minBody;
  for (let i = 0; i < 11 && lo <= hi; i++) {
    const mid = Math.floor((lo + hi) / 2);
    applyCandidate(mid);
    if (fits()) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const finalBody = best > minBody + 2 ? best - 1 : best;
  applyCandidate(finalBody);
  root.setAttribute('data-dc-fitted-body-px', String(finalBody));
  return finalBody;
}

/** Standalone JS source invoking the exact same binary-search fitter inside Electron captureHtmlWindowToPng & stage.html. */
export const FIT_DISPLAY_CARD_SCRIPT_SOURCE = `(${fitDisplayCardDocument.toString()})(document)`;

// ------------------------------------------------------------------ 2. Order of Program (Auto-Synced)

export interface OrderRow {
  serial: string;
  title: string;
  artist: string;
  durationSec: number;
  kind: ProgramItem['kind'];
  fileName: string;
}

/** Computes the audience-facing Order of Program (omits silent Pauses automatically). */
export function buildOrderOfProgramRows(
  project: ProgramProject,
  durations?: ReadonlyMap<string, number>,
  desktopMode = true,
): OrderRow[] {
  const hidden = getBuildingBlockSourceIds(project.items);
  const playable = project.items.filter((it) => isPlayableKind(it.kind) && !hidden.has(it.id));
  const rows: OrderRow[] = [];
  let pIdx = 0;
  for (const it of project.items) {
    if (hidden.has(it.id)) continue; // building-block sources belong inside their combined concert segment
    if (it.kind === 'stop') continue; // concert auto-pause markers never clutter printed audience handout
    if (it.kind === 'slide') {
      rows.push({
        serial: '—',
        title: it.title || 'Intermission',
        artist: it.artist || '',
        durationSec: 0,
        kind: 'slide',
        fileName: '',
      });
      continue;
    }
    const curIdx = pIdx++;
    if (it.kind === 'pause') continue; // omit silent pause MP3s from printed audience program
    const digits = Math.max(2, String(Math.max(1, playable.length)).length);
    rows.push({
      serial: String(curIdx + 1).padStart(digits, '0'),
      title: it.title || `Segment ${curIdx + 1}`,
      artist: it.artist || '',
      durationSec: Math.round(durations?.get(it.id) || 0),
      kind: it.kind,
      fileName: itemFilename(curIdx, playable.length, it, desktopMode),
    });
  }
  return rows;
}

export function buildOrderOfProgramHtml(
  project: ProgramProject,
  durations?: ReadonlyMap<string, number>,
): string {
  const rows = buildOrderOfProgramRows(project, durations);
  if (!rows.length) return '';
  const trs = rows
    .map((r) => {
      if (r.kind === 'slide') {
        return `<tr class="oop-break"><td colspan="3"><strong>${escText(r.title)}</strong>${r.artist ? ` — ${escText(r.artist)}` : ''}</td></tr>`;
      }
      return `<tr>
        <td class="oop-num">${escText(r.serial)}</td>
        <td class="oop-piece"><strong>${escText(r.title)}</strong>${r.artist ? `<div class="oop-artist">${escText(r.artist)}</div>` : ''}</td>
        <td class="oop-dur">${r.durationSec > 0 ? escText(fmtMinSec(r.durationSec)) : ''}</td>
      </tr>`;
    })
    .join('\n');
  return `<section class="oop-box" data-auto-order="true">
    <h2>Order of Program</h2>
    <table class="oop-table">
      <tbody>${trs}</tbody>
    </table>
  </section>`;
}

export interface SegmentNoteEntry {
  itemId: string;
  serial: string;
  title: string;
  artist: string;
  durationSec: number;
  kind: 'mp3' | 'mp4';
  html: string;
}

/**
 * Extracts all Audio/Video segments that have a non-empty printed booklet write-up (text or photo),
 * ordered strictly in live concert sequence and numbered identically to the Order of Program & Concert Mode!
 * Quiet Pause and Concert Auto-Pause segments are always omitted.
 */
export function buildSegmentNotesEntries(
  project: ProgramProject,
  durations?: ReadonlyMap<string, number>,
): SegmentNoteEntry[] {
  const hidden = getBuildingBlockSourceIds(project.items);
  const playable = project.items.filter((it) => isPlayableKind(it.kind) && !hidden.has(it.id));
  const digits = Math.max(2, String(Math.max(1, playable.length)).length);
  const out: SegmentNoteEntry[] = [];
  let pIdx = 0;
  for (const it of project.items) {
    if (hidden.has(it.id)) continue;
    if (it.kind === 'stop' || it.kind === 'slide') continue;
    const curIdx = pIdx++;
    if (!supportsPrintedBookletNote(it)) continue;
    if (it.kind !== 'mp3' && it.kind !== 'mp4') continue;
    const clean = sanitizeRichHtml(it.programNoteHtml || '');
    const hasContent = stripHtmlToPlain(clean).length > 0 || /<img\b/i.test(clean);
    if (!hasContent) continue;
    out.push({
      itemId: it.id,
      serial: String(curIdx + 1).padStart(digits, '0'),
      title: it.title || `Segment ${curIdx + 1}`,
      artist: it.artist || '',
      durationSec: Math.round(durations?.get(it.id) || 0),
      kind: it.kind,
      html: clean,
    });
  }
  return out;
}

export function buildSegmentNotesHtml(
  project: ProgramProject,
  opts: {
    durations?: ReadonlyMap<string, number>;
    resolveImageUrl?: (relFile: string) => string;
  } = {},
): string {
  const entries = buildSegmentNotesEntries(project, opts.durations);
  if (!entries.length) return '';
  const cards = entries
    .map((e) => {
      let noteHtml = e.html;
      if (opts.resolveImageUrl) {
        noteHtml = noteHtml.replace(
          /src=["']notes-img:\/\/([^"']+)["']/gi,
          (_m, file) => `src="${escText(opts.resolveImageUrl!(decodeURIComponent(file)))}"`,
        );
      }
      const durBadge = e.durationSec > 0 ? `<span class="seg-dur">${escText(fmtMinSec(e.durationSec))}</span>` : '';
      return `<article class="seg-note-card">
        <header class="seg-card-head">
          <div class="seg-head-left">
            <span class="seg-num">${escText(e.serial)}</span>
            <div class="seg-title-wrap">
              <h3>${escText(e.title)}</h3>
              ${e.artist ? `<div class="seg-artist">${escText(e.artist)}</div>` : ''}
            </div>
          </div>
          ${durBadge}
        </header>
        <div class="seg-card-body">${noteHtml}</div>
      </article>`;
    })
    .join('\n');
  return `<section class="seg-notes-section" data-segment-notes="true">
    <h2>Notes on the Program</h2>
    ${cards}
  </section>`;
}

/** Plain-text printable running-order sheet (`Program_Order.txt`) for USB & show operators. */
export function buildProgramOrderTxt(
  project: ProgramProject,
  durations?: ReadonlyMap<string, number>,
  desktopMode = true,
): string {
  const lines: string[] = [];
  lines.push((project.title || 'Music Program').toUpperCase());
  lines.push('='.repeat(Math.min(68, Math.max(24, (project.title || 'Music Program').length))));
  if (project.eventDate) {
    lines.push(`Date: ${formatFriendlyDate(project.eventDate)}${project.eventTime ? ` at ${project.eventTime}` : ''}`);
  }
  if (project.venue) lines.push(`Venue: ${project.venue}`);
  if (project.notes?.presenterName) lines.push(`Presented by: ${project.notes.presenterName}`);
  lines.push('');

  const hidden = getBuildingBlockSourceIds(project.items);
  const playable = project.items.filter((it) => isPlayableKind(it.kind) && !hidden.has(it.id));
  let pIdx = 0;
  let totalSec = 0;
  for (const it of project.items) {
    if (hidden.has(it.id)) continue;
    if (it.kind === 'stop') {
      lines.push(`  --- [CONCERT AUTO-PAUSE] ${it.title} (no file on USB) ---`);
      continue;
    }
    if (it.kind === 'slide') {
      lines.push(`  --- [SLIDE] ${it.title}${it.artist ? ` (${it.artist})` : ''} ---`);
      continue;
    }
    const idx = pIdx++;
    const fn = itemFilename(idx, playable.length, it, desktopMode);
    const dur = Math.round(durations?.get(it.id) ?? (it.kind === 'pause' ? it.pauseSeconds : 0));
    totalSec += dur;
    const durStr = dur > 0 ? ` [${fmtMinSec(dur)}]` : '';
    const artistStr = it.artist ? ` — ${it.artist}` : '';
    lines.push(`${fn}${artistStr}${durStr}`);
  }
  if (totalSec > 0) {
    lines.push('');
    lines.push(`Total Running Time: ${fmtHumanDuration(totalSec)} (${playable.length} playable files)`);
  }
  return lines.join('\n') + '\n';
}

// ------------------------------------------------------------------ 3. Printable Overall Program Handout HTML

export function renderProgramHandoutHtml(
  project: ProgramProject,
  opts: {
    layout?: HandoutLayout;
    paperSize?: PaperSize;
    durations?: ReadonlyMap<string, number>;
    /** Resolves relative filenames inside `_program_data/notes_images/` to printable URLs (e.g. `su-local://...` or `data:`). */
    resolveImageUrl?: (relFile: string) => string;
  } = {},
): string {
  const notes = project.notes || defaultProgramNotes();
  const layout: HandoutLayout = opts.layout || notes.layout || 'standard';
  const paper: PaperSize = opts.paperSize || notes.paperSize || 'A4';
  const isBooklet = layout === 'booklet';
  const isLarge = layout === 'large-print';
  const pageRule = isBooklet
    ? (paper === 'Letter' ? '5.5in 8.5in' : '148mm 210mm')
    : paper;

  const fontSize = isLarge ? '14pt' : isBooklet ? '10.5pt' : '11.5pt';
  const margin = isBooklet ? '13mm 14mm' : '18mm 20mm';
  const coverSrc = notes.coverImageFile && opts.resolveImageUrl ? opts.resolveImageUrl(notes.coverImageFile) : '';
  const dateLine = project.eventDate
    ? `${formatFriendlyDate(project.eventDate)}${project.eventTime ? ` · ${project.eventTime}` : ''}`
    : '';

  // Replace relative notes_images tokens `notes-img://filename` inside bodyHtml with resolved URLs
  let bodyHtml = sanitizeRichHtml(notes.bodyHtml || '');
  if (opts.resolveImageUrl) {
    bodyHtml = bodyHtml.replace(/src=["']notes-img:\/\/([^"']+)["']/gi, (_m, file) => `src="${escText(opts.resolveImageUrl!(decodeURIComponent(file)))}"`);
  }

  const orderBlock = notes.includeOrderOfProgram ? buildOrderOfProgramHtml(project, opts.durations) : '';
  const segNotesBlock = notes.includeSegmentNotes !== false
    ? buildSegmentNotesHtml(project, { durations: opts.durations, resolveImageUrl: opts.resolveImageUrl })
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escText(project.title || 'Program Notes')}</title>
<style>
  @page { size: ${pageRule}; margin: ${margin}; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Literata', Georgia, 'Times New Roman', serif;
    font-size: ${fontSize};
    line-height: 1.62;
    color: #1f1712;
    background: #ffffff;
    margin: 0;
  }
  .cover {
    text-align: center;
    padding: 10px 0 22px;
    border-bottom: 2px solid #8c5c32;
    margin-bottom: 20px;
    break-inside: avoid;
  }
  .cover h1 {
    font-size: ${isLarge ? '26pt' : isBooklet ? '19pt' : '23pt'};
    color: #3a2314;
    margin: 0 0 6px;
    line-height: 1.2;
  }
  .cover .sub { font-style: italic; font-size: 1.12em; color: #5b4331; margin: 0 0 10px; }
  .cover .meta { font-family: 'Noto Sans', 'Segoe UI', sans-serif; font-size: 0.92em; color: #4e3b2e; font-weight: 600; }
  .cover .presenter { margin-top: 6px; font-size: 0.96em; color: #6e4527; font-weight: 600; }
  .cover figure { margin: 16px auto 0; max-width: 72%; }
  .cover img { max-width: 100%; max-height: 220px; border-radius: 10px; border: 1px solid #d7c3a8; }
  .cover figcaption { font-size: 0.82em; color: #6c5746; margin-top: 4px; font-style: italic; }
  .oop-box {
    background: #faf6ee;
    border: 1px solid #decbb1;
    border-radius: 10px;
    padding: 14px 18px;
    margin: 0 0 22px;
    break-inside: avoid;
  }
  .oop-box h2 {
    margin: 0 0 10px; font-size: 1.2em; color: #3a2314;
    border-bottom: 1px solid #decbb1; padding-bottom: 6px;
  }
  .oop-table { width: 100%; border-collapse: collapse; }
  .oop-table td { padding: 5px 6px; vertical-align: top; border-bottom: 1px dotted #dfd0bc; }
  .oop-table tr:last-child td { border-bottom: none; }
  .oop-num { width: 34px; font-family: 'Noto Sans', sans-serif; font-weight: 700; color: #7d2632; }
  .oop-artist { font-size: 0.88em; color: #5b4636; font-style: italic; }
  .oop-dur { width: 54px; text-align: right; font-family: 'Noto Sans', sans-serif; font-size: 0.86em; color: #6c5746; }
  .oop-break td { text-align: center; padding: 8px 6px; color: #6e4527; background: #f2e8d8; }
  .notes-body h1, .notes-body h2, .notes-body h3 { color: #3a2314; break-after: avoid; margin-top: 1.15em; margin-bottom: 0.4em; }
  .notes-body p { margin: 0 0 0.85em; }
  .notes-body img { max-width: 100%; max-height: 300px; height: auto; border-radius: 8px; display: block; margin: 12px auto; break-inside: avoid; }
  .notes-body figure { break-inside: avoid; margin: 14px 0; text-align: center; }
  .notes-body blockquote { border-left: 3px solid #9c6a3c; margin: 12px 0; padding: 6px 14px; color: #4f3c2d; font-style: italic; background: #faf7f0; }
  .notes-body ul, .notes-body ol { padding-left: 22px; margin: 0 0 0.9em; }
  .notes-body .pb-page-break { break-after: page; page-break-after: always; height: 1px; }
  .seg-notes-section { margin-top: 26px; border-top: 2px solid #8c5c32; padding-top: 16px; }
  .seg-notes-section > h2 { margin: 0 0 14px; font-size: 1.32em; color: #3a2314; break-after: avoid; }
  .seg-note-card {
    background: #fcfaf4;
    border: 1px solid #decbb1;
    border-left: 4px solid #7d2632;
    border-radius: 10px;
    padding: 13px 16px;
    margin: 0 0 16px;
  }
  .seg-card-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    border-bottom: 1px solid #e6d7c1;
    padding-bottom: 7px;
    margin-bottom: 10px;
    break-after: avoid;
  }
  .seg-head-left { display: flex; align-items: baseline; gap: 10px; }
  .seg-num { font-family: 'Noto Sans', sans-serif; font-weight: 800; color: #7d2632; font-size: 1.08em; }
  .seg-title-wrap h3 { margin: 0; font-size: 1.15em; color: #3a2314; line-height: 1.25; }
  .seg-artist { font-size: 0.9em; color: #5b4636; font-style: italic; margin-top: 2px; }
  .seg-dur { font-family: 'Noto Sans', sans-serif; font-size: 0.85em; color: #6c5746; white-space: nowrap; }
  .seg-card-body p { margin: 0 0 0.78em; }
  .seg-card-body p:last-child { margin-bottom: 0; }
  .seg-card-body h1, .seg-card-body h2, .seg-card-body h3, .seg-card-body h4 { color: #3a2314; break-after: avoid; margin: 0.9em 0 0.35em; }
  .seg-card-body img { max-width: 100%; max-height: 280px; height: auto; border-radius: 8px; display: block; margin: 10px auto; break-inside: avoid; }
  .seg-card-body figure { break-inside: avoid; margin: 12px 0; text-align: center; }
  .seg-card-body figcaption { font-size: 0.84em; color: #6c5746; font-style: italic; margin-top: 4px; }
  .seg-card-body blockquote { border-left: 3px solid #9c6a3c; margin: 10px 0; padding: 5px 12px; color: #4f3c2d; font-style: italic; background: #f8f2e6; }
  .seg-card-body ul, .seg-card-body ol { padding-left: 22px; margin: 0 0 0.8em; }
</style>
</head>
<body>
  <header class="cover">
    <h1>${escText(project.title || 'Music Appreciation Program')}</h1>
    ${notes.subtitle ? `<p class="sub">${escText(notes.subtitle)}</p>` : ''}
    ${dateLine || project.venue ? `<div class="meta">${escText([dateLine, project.venue].filter(Boolean).join('  ·  '))}</div>` : ''}
    ${notes.presenterName ? `<div class="presenter">Presented by ${escText(notes.presenterName)}</div>` : ''}
    ${coverSrc ? `<figure><img src="${escText(coverSrc)}" alt="Cover" />${notes.coverImageCaption ? `<figcaption>${escText(notes.coverImageCaption)}</figcaption>` : ''}</figure>` : ''}
  </header>
  ${orderBlock}
  <main class="notes-body">${bodyHtml}</main>
  ${segNotesBlock}
</body>
</html>`;
}

// ------------------------------------------------------------------ 4. Printable Attendance Sign-In Sheet HTML

export function renderAttendanceSheetHtml(
  project: ProgramProject,
  paperSize: PaperSize = 'A4',
): string {
  const att = project.attendance || defaultAttendanceData();
  const customLines = att.customHeaderLines
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2);

  const defaultLine1 = project.title || 'Music Appreciation Program — Attendance Sheet';
  const defaultLine2 = [
    project.eventDate ? formatFriendlyDate(project.eventDate) : '',
    project.eventTime || '',
    project.venue || '',
  ].filter(Boolean).join('  ·  ') || 'Guest Sign-In Sheet';

  const headerLine1 = customLines[0] || defaultLine1;
  const headerLine2 = customLines[1] || (customLines.length === 1 ? defaultLine2 : defaultLine2);

  const summaryLines = att.summaryLines
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2);

  const confirmed = att.guests.filter((g) => g.status === 'coming');
  interface PrintRow { num: number; name: string; mobile: string }
  const rows: PrintRow[] = [];

  if (att.printMode === 'blanks-only') {
    const count = Math.max(5, Math.min(150, Math.round(att.blankSheetRows || 30)));
    for (let i = 1; i <= count; i++) rows.push({ num: i, name: '', mobile: '' });
  } else {
    let n = 1;
    for (const g of confirmed) {
      const seatTag = g.seats > 1 ? ` (+${g.seats - 1})` : '';
      rows.push({ num: n++, name: `${g.name}${seatTag}`, mobile: g.mobile || '' });
    }
    if (att.printMode === 'confirmed-plus-blanks') {
      const extra = Math.max(0, Math.min(80, Math.round(att.extraBlankRows ?? 8)));
      for (let i = 0; i < extra; i++) rows.push({ num: n++, name: '', mobile: '' });
    }
    if (!rows.length) {
      for (let i = 1; i <= 25; i++) rows.push({ num: i, name: '', mobile: '' });
    }
  }

  const tbody = rows
    .map(
      (r) => `<tr>
        <td class="col-n">${r.num}</td>
        <td class="col-name">${escText(r.name)}</td>
        <td class="col-mob">${escText(r.mobile)}</td>
        <td class="col-sig"></td>
      </tr>`,
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Attendance Sheet — ${escText(project.title || 'Music Program')}</title>
<style>
  @page { size: ${paperSize}; margin: 14mm 15mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Noto Sans', 'Segoe UI', Arial, sans-serif;
    color: #1f1712; background: #fff; margin: 0; font-size: 11pt;
  }
  .att-head {
    text-align: center; border-bottom: 2px solid #523421; padding-bottom: 10px; margin-bottom: 12px;
  }
  .att-head h1 {
    font-family: 'Literata', Georgia, serif; font-size: 18pt; margin: 0 0 4px; color: #3a2314;
  }
  .att-head .h2 { font-size: 11.5pt; font-weight: 600; color: #523421; margin: 0; }
  .att-summary {
    text-align: center; font-size: 10.5pt; color: #4c3b2e; background: #faf6ee;
    border: 1px solid #decbb1; border-radius: 6px; padding: 7px 12px; margin-bottom: 12px;
  }
  .att-summary p { margin: 2px 0; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th {
    background: #3e2719; color: #fdf8ef; font-weight: 700; text-align: left;
    padding: 8px 10px; font-size: 10.5pt; border: 1px solid #3e2719;
  }
  td {
    border: 1px solid #8c7a69; padding: 8px 10px; height: 11.2mm; vertical-align: middle; font-size: 11pt;
  }
  tr { break-inside: avoid; }
  tr:nth-child(even) td { background: #fdfbf7; }
  .col-n { width: 38px; text-align: center; font-weight: 700; color: #523421; }
  .col-name { width: 39%; font-weight: 600; }
  .col-mob { width: 28%; }
  .col-sig { width: 27%; }
</style>
</head>
<body>
  <header class="att-head">
    <h1>${escText(headerLine1)}</h1>
    <p class="h2">${escText(headerLine2)}</p>
  </header>
  ${summaryLines.length ? `<div class="att-summary">${summaryLines.map((l) => `<p>${escText(l)}</p>`).join('')}</div>` : ''}
  <table>
    <thead>
      <tr>
        <th class="col-n">#</th>
        <th class="col-name">Name</th>
        <th class="col-mob">Mobile Number</th>
        <th class="col-sig">Signature</th>
      </tr>
    </thead>
    <tbody>
      ${tbody}
    </tbody>
  </table>
</body>
</html>`;
}

// ------------------------------------------------------------------ 5. Large-Print 16pt Presenter Cue Sheet HTML

export function renderPresenterCueSheetHtml(
  project: ProgramProject,
  durations?: ReadonlyMap<string, number>,
  paperSize: PaperSize = 'A4',
): string {
  const hidden = getBuildingBlockSourceIds(project.items);
  const playable = project.items.filter((it) => isPlayableKind(it.kind) && !hidden.has(it.id));
  let pIdx = 0;
  let runningSec = 0;

  const cards = project.items
    .filter((it) => !hidden.has(it.id))
    .map((it) => {
      const isSlide = it.kind === 'slide';
      const isStop = it.kind === 'stop';
      const numLabel = isStop ? 'PAUSE' : isSlide ? 'SLIDE' : String(++pIdx).padStart(Math.max(2, String(playable.length).length), '0');
      const dur = Math.round(durations?.get(it.id) ?? (it.kind === 'pause' ? it.pauseSeconds : 0));
      const startMark = fmtMinSec(runningSec);
      runningSec += dur;
      const markers = (it.talkMarkers || [])
        .slice()
        .sort((a, b) => a.timeSec - b.timeSec)
        .map((m) => `<li><strong>Pause at ${escText(fmtMinSec(m.timeSec))}:</strong> ${escText(m.note || 'Talk to audience')}</li>`)
        .join('');
      const notesText = (it.speakingNotes || '').trim();
      return `<article class="cue-item ${isStop ? 'cue-stop' : isSlide ? 'cue-slide' : ''}">
        <div class="cue-top">
          <span class="cue-num ${isStop ? 'cue-num-stop' : ''}">${escText(numLabel)}</span>
          <span class="cue-title">${isStop ? '⏸ AUTO-PAUSE SHOW: ' : ''}${escText(it.title)}${it.artist ? ` — <em>${escText(it.artist)}</em>` : ''}</span>
          <span class="cue-time">${isStop ? 'Manual Continue (Spacebar)' : dur > 0 ? `${escText(fmtMinSec(dur))} (at ${escText(startMark)})` : ''}</span>
        </div>
        ${notesText ? `<p class="cue-notes">${escText(notesText).replace(/\n/g, '<br>')}</p>` : ''}
        ${markers ? `<ul class="cue-markers">${markers}</ul>` : ''}
      </article>`;
    })
    .join('\n');

  const dateLine = project.eventDate
    ? `${formatFriendlyDate(project.eventDate)}${project.eventTime ? ` · ${project.eventTime}` : ''}`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Presenter Cue Sheet — ${escText(project.title)}</title>
<style>
  @page { size: ${paperSize}; margin: 15mm; }
  body { font-family: 'Noto Sans', 'Segoe UI', Arial, sans-serif; font-size: 16pt; line-height: 1.48; color: #19120e; margin: 0; }
  header { border-bottom: 3px solid #3e2719; padding-bottom: 10px; margin-bottom: 16px; }
  header h1 { font-family: 'Literata', Georgia, serif; font-size: 21pt; margin: 0 0 4px; color: #3a2314; }
  header .sub { font-size: 12pt; font-weight: 600; color: #5b4331; }
  .cue-item { border: 2px solid #c9b59a; border-radius: 10px; padding: 12px 16px; margin-bottom: 12px; break-inside: avoid; }
  .cue-slide { background: #fbf5e8; border-color: #8c5c32; }
  .cue-stop { background: #fdf3dc; border-color: #94590c; border-width: 2.5px; }
  .cue-top { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
  .cue-num { background: #3e2719; color: #fff; font-weight: 800; padding: 2px 10px; border-radius: 6px; font-size: 15pt; }
  .cue-num-stop { background: #94590c; }
  .cue-title { font-weight: 700; flex: 1; }
  .cue-time { font-size: 12pt; color: #5d4736; font-weight: 600; }
  .cue-notes { margin: 10px 0 0; padding: 10px 12px; background: #faf6ee; border-left: 4px solid #7d2632; }
  .cue-markers { margin: 10px 0 0; padding-left: 24px; color: #6e1f2a; }
  .cue-markers li { margin-bottom: 4px; }
</style>
</head>
<body>
  <header>
    <h1>Presenter Cue Sheet — ${escText(project.title || 'Music Program')}</h1>
    <div class="sub">${escText([dateLine, project.venue, `Total runtime: ${fmtHumanDuration(runningSec)}`].filter(Boolean).join('  ·  '))}</div>
  </header>
  ${cards || '<p>No segments in this program yet.</p>'}
</body>
</html>`;
}

// ------------------------------------------------------------------ 6. Audience Take-Home Links Sheet (HTML)

export function renderAudienceLinksHtml(project: ProgramProject): string {
  const rows = project.items
    .filter((it) => it.kind !== 'pause' && it.kind !== 'slide' && it.kind !== 'stop')
    .map((it, idx) => {
      const links = (it.clips || [])
        .map((c) => (c.url || '').trim())
        .filter((u, i, arr) => /^https?:\/\//i.test(u) && arr.indexOf(u) === i);
      return `<li>
        <strong>${idx + 1}. ${escText(it.title)}</strong>${it.artist ? ` — <em>${escText(it.artist)}</em>` : ''}
        ${links.length ? `<div class="links">${links.map((u, li) => `<a href="${escText(u)}" target="_blank" rel="noopener">Watch / Listen${links.length > 1 ? ` (Part ${li + 1})` : ''} ↗</a>`).join(' · ')}</div>` : ''}
      </li>`;
    })
    .join('\n');

  const dateLine = project.eventDate ? formatFriendlyDate(project.eventDate) : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escText(project.title || 'Music Program')} — Listening List</title>
<style>
  body { font-family: Georgia, serif; max-width: 720px; margin: 36px auto; padding: 0 20px; background: #fbf7ef; color: #231a14; line-height: 1.65; }
  h1 { color: #3e2719; margin-bottom: 4px; }
  .meta { font-family: system-ui, sans-serif; color: #6b5342; font-weight: 600; margin-bottom: 24px; }
  ol { list-style: none; padding: 0; }
  li { background: #fffdf8; border: 1px solid #decbb1; border-radius: 10px; padding: 14px 18px; margin-bottom: 12px; }
  .links { margin-top: 6px; font-family: system-ui, sans-serif; font-size: 0.95em; }
  a { color: #7d2632; font-weight: 600; text-decoration: none; }
  a:hover { text-decoration: underline; }
</style>
</head>
<body>
  <h1>${escText(project.title || 'Music Appreciation Program')}</h1>
  <div class="meta">${escText([dateLine, project.venue, project.notes?.presenterName ? `Presented by ${project.notes.presenterName}` : ''].filter(Boolean).join(' · '))}</div>
  <ol>${rows}</ol>
</body>
</html>`;
}

// ------------------------------------------------------------------ 7. Printable 1-Page Large-Print Quick Guide

export function renderQuickGuideHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Program Builder — 1-Page Quick Guide</title>
<style>
  @page { size: A4; margin: 14mm 16mm; }
  body { font-family: 'Noto Sans', 'Segoe UI', Arial, sans-serif; color: #231a14; font-size: 12pt; line-height: 1.5; margin: 0; }
  h1 { font-family: 'Literata', Georgia, serif; color: #3e2719; border-bottom: 2px solid #c99d52; padding-bottom: 6px; margin: 0 0 12px; font-size: 19pt; }
  h2 { color: #7d2632; font-size: 13pt; margin: 14px 0 6px; }
  ol, ul { margin: 0 0 10px; padding-left: 22px; }
  li { margin-bottom: 5px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 10px; }
  .box { border: 1.5px solid #decbb1; background: #fbf7ef; border-radius: 10px; padding: 10px 14px; }
  kbd { background: #3e2719; color: #fff; padding: 2px 7px; border-radius: 5px; font-weight: 700; font-size: 10.5pt; }
</style>
</head>
<body>
  <h1>Program Builder — Quick Desk Guide</h1>
  <h2>5 Easy Steps to Build a Music Program</h2>
  <ol>
    <li><strong>Start or Open a Program:</strong> Click <strong>My Programs</strong> at the top-left to pick an existing show or click <strong>New Program</strong> and enter the Title &amp; Concert Date.</li>
    <li><strong>Add Segments in Order:</strong> Click <strong>+ Add Audio</strong> (Spoken Announcement, YouTube audio, or your own MP3), <strong>+ Add Video</strong> (YouTube or your own MP4), <strong>+ Add Quiet Pause (MP3)</strong>, or <strong>+ Add Concert Auto-Pause</strong>.</li>
    <li><strong>Reorder Anytime:</strong> Use <strong>Move Up / Move Down</strong> or <strong>+ Insert Segment Here</strong> between segments. File numbers (<code>01_</code>, <code>02_</code>, <code>03_</code>) update automatically!</li>
    <li><strong>Prepare Handouts &amp; Guest List:</strong> Use <strong>Program Notes</strong> to upload or edit your Word handout and print copies, and <strong>Attendance</strong> to track WhatsApp replies &amp; print the sign-in sheet.</li>
    <li><strong>Rehearse &amp; Deliver:</strong> Click <strong>Rehearse</strong> at home to preview and tweak any segment, then choose <strong>Concert Mode</strong> on show day or <strong>Deliver → Send to USB Disk</strong>.</li>
  </ol>
  <div class="grid">
    <div class="box">
      <h2>Concert Mode Keys</h2>
      <ul>
        <li><kbd>Space</kbd> — Smooth Pause / Resume</li>
        <li><kbd>R</kbd> — Rewind 5 seconds &amp; Resume</li>
        <li><kbd>→</kbd> or <kbd>PageDown</kbd> — Next Piece</li>
        <li><kbd>←</kbd> or <kbd>PageUp</kbd> — Previous Piece</li>
        <li><kbd>C</kbd> — Show / Hide Video Side Card</li>
        <li><kbd>B</kbd> — Gentle Fade to Black / Mute</li>
        <li><kbd>Esc</kbd> — Exit Concert Mode</li>
      </ul>
    </div>
    <div class="box">
      <h2>Helpful Tips</h2>
      <ul>
        <li><strong>All changes save automatically</strong> inside your program's own folder.</li>
        <li>Use <strong>Simple View / All Features</strong> at top-right anytime to keep the screen calm.</li>
        <li>Add colorful display cards inside an MP3 segment to automatically create a universal slideshow video for TVs &amp; VLC.</li>
        <li>Click <strong>Check &amp; Balance Show</strong> the night before to verify every file &amp; level the hall volume.</li>
      </ul>
    </div>
  </div>
</body>
</html>`;
}

// ------------------------------------------------------------------ 7B. Printable My Repertoire & Past Concerts Archive HTML

export function renderRepertoireArchiveHtml(
  archive: RepertoireArchiveReport,
  paperSize: PaperSize = 'A4',
): string {
  const concertRows = archive.concerts
    .map((c) => `<tr>
      <td>${escText(c.eventDate ? formatFriendlyDate(c.eventDate) : '—')}</td>
      <td><strong>${escText(c.title)}</strong>${c.venue ? `<div class="sub">${escText(c.venue)}</div>` : ''}</td>
      <td class="num">${c.musicCount}</td>
      <td class="num">${c.attendedSeats > 0 ? `${c.attendedSeats} attended` : c.confirmedSeats > 0 ? `${c.confirmedSeats} confirmed` : '—'}</td>
    </tr>`)
    .join('\n');

  const pieceRows = archive.pieces
    .map((p) => {
      const dateStr = p.dates
        .map((d) => `${d.date || 'Undated'} (${d.projectTitle})`)
        .join('; ');
      return `<tr>
        <td><strong>${escText(p.title)}</strong>${p.artist ? `<div class="sub">${escText(p.artist)}</div>` : ''}</td>
        <td class="num">${p.timesPlayed}</td>
        <td>${escText(dateStr)}</td>
      </tr>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>My Repertoire &amp; Past Concerts Archive</title>
<style>
  @page { size: ${paperSize}; margin: 14mm; }
  body { font-family: 'Noto Sans', 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; line-height: 1.42; color: #1e1611; margin: 0; }
  h1 { font-family: 'Literata', Georgia, serif; font-size: 19pt; color: #3a2314; margin: 0 0 4px; border-bottom: 2.5px solid #c99d52; padding-bottom: 6px; }
  .stats { font-weight: 700; color: #5a4434; margin-bottom: 14px; font-size: 10.5pt; }
  h2 { font-family: 'Literata', Georgia, serif; font-size: 13.5pt; color: #7d2632; margin: 16px 0 6px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
  th { background: #3e2719; color: #fff8ec; text-align: left; padding: 6px 9px; font-size: 9.8pt; }
  td { border-bottom: 1px solid #d9c5a8; padding: 6px 9px; vertical-align: top; }
  td.num, th.num { text-align: center; white-space: nowrap; }
  .sub { font-size: 9pt; color: #5a4637; font-style: italic; }
</style>
</head>
<body>
  <h1>My Repertoire &amp; Past Concerts Archive</h1>
  <div class="stats">${archive.totalConcerts} Concert${archive.totalConcerts === 1 ? '' : 's'} · ${archive.totalUniquePieces} Unique Piece${archive.totalUniquePieces === 1 ? '' : 's'}${archive.totalAttendedSeats > 0 ? ` · ${archive.totalAttendedSeats} Total Guests Attended` : ''}</div>
  <h2>Past Concerts Summary</h2>
  <table>
    <thead><tr><th>Date</th><th>Program &amp; Venue</th><th class="num">Music Pieces</th><th class="num">Attendance</th></tr></thead>
    <tbody>${concertRows || '<tr><td colspan="4">No concerts recorded yet.</td></tr>'}</tbody>
  </table>
  <h2>All Pieces Played (A–Z)</h2>
  <table>
    <thead><tr><th>Piece &amp; Composer / Artist</th><th class="num">Times Played</th><th>Concert Dates</th></tr></thead>
    <tbody>${pieceRows || '<tr><td colspan="3">No music pieces recorded yet.</td></tr>'}</tbody>
  </table>
</body>
</html>`;
}

// ------------------------------------------------------------------ 8. Native Microsoft Word (.docx) Writer via fflate

function xmlEsc(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface DocxImageInput {
  relName: string; // e.g. 'beethoven.jpg'
  bytes: Uint8Array;
  ext: 'png' | 'jpg';
  widthPx?: number;
  heightPx?: number;
}

interface RunSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

function parseInlineRuns(htmlChunk: string): RunSegment[] {
  const segs: RunSegment[] = [];
  let bold = 0, italic = 0, underline = 0;
  const tokens = htmlChunk.split(/(<[^>]+>)/g);
  for (const tok of tokens) {
    if (!tok) continue;
    if (tok.startsWith('<')) {
      const lower = tok.toLowerCase();
      if (/^<(strong|b)\b/.test(lower)) bold++;
      else if (/^<\/(strong|b)>/.test(lower)) bold = Math.max(0, bold - 1);
      else if (/^<(em|i)\b/.test(lower)) italic++;
      else if (/^<\/(em|i)>/.test(lower)) italic = Math.max(0, italic - 1);
      else if (/^<u\b/.test(lower)) underline++;
      else if (/^<\/u>/.test(lower)) underline = Math.max(0, underline - 1);
      else if (/^<br\b/.test(lower)) segs.push({ text: '\n', bold: bold > 0, italic: italic > 0, underline: underline > 0 });
      continue;
    }
    const decoded = tok
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&amp;/gi, '&');
    if (decoded) segs.push({ text: decoded, bold: bold > 0, italic: italic > 0, underline: underline > 0 });
  }
  return segs;
}

function renderRunsXml(segs: RunSegment[], extraRPr = ''): string {
  return segs
    .map((seg) => {
      const rPr = [
        seg.bold ? '<w:b/>' : '',
        seg.italic ? '<w:i/>' : '',
        seg.underline ? '<w:u w:val="single"/>' : '',
        extraRPr,
      ].join('');
      const parts = seg.text.split('\n');
      return parts
        .map((p, idx) => `${idx > 0 ? '<w:r><w:br/></w:r>' : ''}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${xmlEsc(p)}</w:t></w:r>`)
        .join('');
    })
    .join('');
}

function renderDocxImageParagraph(rId: string, docPrId: number, widthEmu: number, heightEmu: number, caption = ''): string {
  const drawing = `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="140" w:after="${caption ? '60' : '160'}"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${widthEmu}" cy="${heightEmu}"/><wp:docPr id="${docPrId}" name="Picture ${docPrId}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="Picture ${docPrId}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  if (!caption) return drawing;
  return drawing + `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="180"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="665544"/><w:sz w:val="19"/></w:rPr><w:t>${xmlEsc(caption)}</w:t></w:r></w:p>`;
}

/**
 * Generates a real, clean Microsoft Word (.docx) OOXML document for the overall Program Notes
 * (Cover Header, auto-synced Order of Program table, formatted headings/paragraphs/lists/quotes/page-breaks,
 * and embedded PNG/JPEG portraits!) using zero-dependency `fflate`.
 */
export function buildProgramNotesDocx(
  project: ProgramProject,
  opts: {
    durations?: ReadonlyMap<string, number>;
    /** Map of relative image filename (inside `_program_data/notes_images/`) -> raw image bytes. */
    images?: ReadonlyMap<string, Uint8Array>;
  } = {},
): Uint8Array {
  const notes = project.notes || defaultProgramNotes();
  const paragraphs: string[] = [];
  const mediaFiles: Record<string, Uint8Array> = {};
  const relEntries: string[] = [];
  let nextRel = 2; // rId1 reserved for styles.xml
  let nextDocPr = 1;
  let hasPng = false;
  let hasJpg = false;

  const registerImage = (relFile: string): { rId: string; docPrId: number; wEmu: number; hEmu: number } | null => {
    const bytes = opts.images?.get(relFile);
    if (!bytes || bytes.length < 16) return null;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    const ext: DocxImageInput['ext'] = isPng ? 'png' : 'jpg';
    if (ext === 'png') hasPng = true; else hasJpg = true;
    const rId = `rId${nextRel++}`;
    const docPrId = nextDocPr++;
    const mediaPath = `word/media/image${docPrId}.${ext}`;
    mediaFiles[mediaPath] = bytes;
    relEntries.push(
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${docPrId}.${ext}"/>`,
    );
    // Clean 4.2in × 2.8in default bounding box (1 inch = 914400 EMU)
    return { rId, docPrId, wEmu: 3840480, hEmu: 2560320 };
  };

  // ---- Cover Header ----
  paragraphs.push(
    `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="100"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="44"/><w:color w:val="3A2314"/></w:rPr><w:t>${xmlEsc(project.title || 'Music Appreciation Program')}</w:t></w:r></w:p>`,
  );
  if (notes.subtitle) {
    paragraphs.push(
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="100"/></w:pPr><w:r><w:rPr><w:i/><w:sz w:val="26"/><w:color w:val="5B4331"/></w:rPr><w:t>${xmlEsc(notes.subtitle)}</w:t></w:r></w:p>`,
    );
  }
  const dateLine = [
    project.eventDate ? formatFriendlyDate(project.eventDate) : '',
    project.eventTime || '',
    project.venue || '',
  ].filter(Boolean).join('  ·  ');
  if (dateLine) {
    paragraphs.push(
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="4E3B2E"/></w:rPr><w:t>${xmlEsc(dateLine)}</w:t></w:r></w:p>`,
    );
  }
  if (notes.presenterName) {
    paragraphs.push(
      `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="180"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="6E4527"/></w:rPr><w:t>Presented by ${xmlEsc(notes.presenterName)}</w:t></w:r></w:p>`,
    );
  }
  if (notes.coverImageFile) {
    const img = registerImage(notes.coverImageFile);
    if (img) paragraphs.push(renderDocxImageParagraph(img.rId, img.docPrId, img.wEmu, img.hEmu, notes.coverImageCaption || ''));
  }

  // ---- Auto-Synced Order of Program Table ----
  if (notes.includeOrderOfProgram) {
    const rows = buildOrderOfProgramRows(project, opts.durations);
    if (rows.length) {
      paragraphs.push(
        `<w:p><w:pPr><w:spacing w:before="180" w:after="100"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="3A2314"/></w:rPr><w:t>Order of Program</w:t></w:r></w:p>`,
      );
      const tblRows = rows
        .map((r) => {
          const titleCell = `${xmlEsc(r.title)}${r.artist ? ` — ${xmlEsc(r.artist)}` : ''}`;
          const durCell = r.durationSec > 0 ? xmlEsc(fmtMinSec(r.durationSec)) : '';
          return `<w:tr>
            <w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr><w:p><w:r><w:rPr><w:b/><w:color w:val="7D2632"/></w:rPr><w:t>${xmlEsc(r.serial)}</w:t></w:r></w:p></w:tc>
            <w:tc><w:tcPr><w:tcW w:w="7300" w:type="dxa"/></w:tcPr><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>${titleCell}</w:t></w:r></w:p></w:tc>
            <w:tc><w:tcPr><w:tcW w:w="1100" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>${durCell}</w:t></w:r></w:p></w:tc>
          </w:tr>`;
        })
        .join('');
      paragraphs.push(
        `<w:tbl><w:tblPr><w:tblW w:w="9300" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="6" w:color="C9B59A"/><w:bottom w:val="single" w:sz="6" w:color="C9B59A"/><w:insideH w:val="dotted" w:sz="4" w:color="DECBB1"/></w:tblBorders></w:tblPr>${tblRows}</w:tbl>`,
      );
    }
  }

  // ---- Rich Editor Body HTML -> OOXML Blocks (reused for overall notes & per-segment booklet articles!) ----
  const appendHtmlBlocksToDocx = (rawHtml: string, indentTwips = 0): void => {
    const cleanHtml = sanitizeRichHtml(rawHtml || '');
    const blockRe = /<(h[1-4]|p|div|li|blockquote|figure)\b([^>]*)>([\s\S]*?)<\/\1>|<hr\b[^>]*\/?>/gi;
    const indXml = indentTwips > 0 ? `<w:ind w:left="${indentTwips}"/>` : '';
    let matchedAny = false;
    for (const m of cleanHtml.matchAll(blockRe)) {
      matchedAny = true;
      const tag = (m[1] || 'hr').toLowerCase();
      const attrs = m[2] || '';
      const inner = m[3] || '';

      if (tag === 'hr' || /pb-page-break/i.test(attrs)) {
        paragraphs.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
        continue;
      }

      // Extract any embedded notes-img:// photo inside this block
      const imgMatch = inner.match(/<img\b[^>]*src=["']notes-img:\/\/([^"']+)["'][^>]*>/i);
      if (imgMatch) {
        const file = decodeURIComponent(imgMatch[1]);
        const img = registerImage(file);
        const cap = inner.match(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1] || '';
        if (img) paragraphs.push(renderDocxImageParagraph(img.rId, img.docPrId, img.wEmu, img.hEmu, stripHtmlToPlain(cap)));
        if (tag === 'figure') continue;
      }

      const runs = parseInlineRuns(inner);
      const plain = runs.map((r) => r.text).join('').trim();
      if (!plain) continue;

      const alignMatch = attrs.match(/text-align:\s*(center|right|left)/i);
      const jc = alignMatch ? `<w:jc w:val="${alignMatch[1].toLowerCase()}"/>` : '';

      if (tag.startsWith('h')) {
        const sz = tag === 'h1' ? '36' : tag === 'h2' ? '30' : '26';
        paragraphs.push(
          `<w:p><w:pPr>${jc}${indXml}<w:spacing w:before="200" w:after="90"/><w:keepNext/></w:pPr>${renderRunsXml(runs, `<w:b/><w:sz w:val="${sz}"/><w:color w:val="3A2314"/>`)}</w:p>`,
        );
      } else if (tag === 'blockquote') {
        paragraphs.push(
          `<w:p><w:pPr><w:ind w:left="${indentTwips + 540}"/><w:spacing w:before="120" w:after="120"/></w:pPr>${renderRunsXml(runs, '<w:i/><w:color w:val="523B2D"/>')}</w:p>`,
        );
      } else if (tag === 'li') {
        paragraphs.push(
          `<w:p><w:pPr><w:ind w:left="${indentTwips + 480}" w:hanging="240"/><w:spacing w:after="80"/></w:pPr><w:r><w:t xml:space="preserve">•  </w:t></w:r>${renderRunsXml(runs)}</w:p>`,
        );
      } else {
        paragraphs.push(`<w:p><w:pPr>${jc}${indXml}<w:spacing w:after="130"/></w:pPr>${renderRunsXml(runs)}</w:p>`);
      }
    }

    if (!matchedAny) {
      // Handle standalone <img> or plain text without wrapping <p>
      for (const im of cleanHtml.matchAll(/<img\b[^>]*src=["']notes-img:\/\/([^"']+)["'][^>]*>/gi)) {
        const img = registerImage(decodeURIComponent(im[1]));
        if (img) paragraphs.push(renderDocxImageParagraph(img.rId, img.docPrId, img.wEmu, img.hEmu, ''));
      }
      const plain = stripHtmlToPlain(cleanHtml);
      if (plain) {
        for (const line of plain.split('\n\n')) {
          paragraphs.push(`<w:p><w:pPr>${indXml}<w:spacing w:after="130"/></w:pPr><w:r><w:t xml:space="preserve">${xmlEsc(line)}</w:t></w:r></w:p>`);
        }
      }
    }
  };

  appendHtmlBlocksToDocx(notes.bodyHtml || '', 0);

  // ---- Auto-Synced Per-Segment Printed Notes ("Notes on the Program") ----
  if (notes.includeSegmentNotes !== false) {
    const segEntries = buildSegmentNotesEntries(project, opts.durations);
    if (segEntries.length) {
      paragraphs.push(
        `<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="12" w:space="8" w:color="8C5C32"/></w:pBdr><w:spacing w:before="300" w:after="140"/><w:keepNext/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="3A2314"/></w:rPr><w:t>Notes on the Program</w:t></w:r></w:p>`,
      );
      for (const entry of segEntries) {
        const artistXml = entry.artist
          ? `<w:r><w:rPr><w:i/><w:sz w:val="24"/><w:color w:val="5B4636"/></w:rPr><w:t xml:space="preserve">  —  ${xmlEsc(entry.artist)}</w:t></w:r>`
          : '';
        paragraphs.push(
          `<w:p><w:pPr><w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="7D2632"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="DECBB1"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="FAF6EE"/><w:spacing w:before="220" w:after="110"/><w:keepNext/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="7D2632"/></w:rPr><w:t xml:space="preserve">${xmlEsc(entry.serial)}.  </w:t></w:r><w:r><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="3A2314"/></w:rPr><w:t>${xmlEsc(entry.title)}</w:t></w:r>${artistXml}</w:p>`,
        );
        appendHtmlBlocksToDocx(entry.html, 180);
      }
    }
  }

  const isLetter = notes.paperSize === 'Letter';
  const pgW = isLetter ? 12240 : 11906;
  const pgH = isLetter ? 15840 : 16838;
  const baseSz = notes.layout === 'large-print' ? '28' : '23';

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${paragraphs.join('\n    ')}
    <w:sectPr><w:pgSz w:w="${pgW}" w:h="${pgH}"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="${baseSz}"/><w:color w:val="1F1712"/></w:rPr></w:rPrDefault></w:docDefaults>
</w:styles>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasPng ? '<Default Extension="png" ContentType="image/png"/>' : ''}
  ${hasJpg ? '<Default Extension="jpg" ContentType="image/jpeg"/>' : ''}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${relEntries.join('\n  ')}
</Relationships>`;

  const zipMap: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(contentTypesXml),
    '_rels/.rels': strToU8(rootRelsXml),
    'word/document.xml': strToU8(documentXml),
    'word/styles.xml': strToU8(stylesXml),
    'word/_rels/document.xml.rels': strToU8(docRelsXml),
    ...mediaFiles,
  };
  return zipSync(zipMap, { level: 6 });
}

/** Deterministic folder name for a program ("2026-12-28 - Evening with Beethoven" or "Evening with Beethoven"). */
export function buildProgramFolderName(
  title: string,
  eventDate: string,
  naming: 'date-name' | 'name-only' = 'date-name',
): string {
  const cleanTitle = safeFileStem(title, 'Music_Program', 54).replace(/_/g, ' ');
  if (naming === 'date-name' && /^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    return `${eventDate} - ${cleanTitle}`;
  }
  return cleanTitle;
}

/** Ensures every item gets a strictly unique output filename on disk (disambiguating duplicate titles with _2, _3). */
export function computeContiguousSerialPlan(
  items: readonly ProgramItem[],
  desktopMode = true,
): Map<string, { serialIndex: number; serialLabel: string; fileName: string; ext: 'mp3' | 'mp4' }> {
  const hidden = getBuildingBlockSourceIds(items);
  const playable = items.filter((it) => isPlayableKind(it.kind) && !hidden.has(it.id));
  const total = playable.length;
  const digits = Math.max(2, String(Math.max(1, total)).length);
  const usedNames = new Set<string>();
  const out = new Map<string, { serialIndex: number; serialLabel: string; fileName: string; ext: 'mp3' | 'mp4' }>();

  playable.forEach((it, idx) => {
    const ext = effectiveOutputExt(it, desktopMode);
    const serialLabel = String(idx + 1).padStart(digits, '0');
    let fileName = itemFilename(idx, total, it, desktopMode);
    if (usedNames.has(fileName.toLowerCase())) {
      const base = fileName.slice(0, -(ext.length + 1));
      let n = 2;
      while (usedNames.has(`${base}_${n}.${ext}`.toLowerCase())) n++;
      fileName = `${base}_${n}.${ext}`;
    }
    usedNames.add(fileName.toLowerCase());
    out.set(it.id, { serialIndex: idx, serialLabel, fileName, ext });
  });
  return out;
}

// Pure zero-DOM core for Program Builder (#/program — Media, PC only).
// Manages ordered serial-numbered items (01_, 02_, 03_...), stable per-panel IDs (p1, p2, ...) for
// YouTube clip auto-matching across reorders, rich HTML -> spoken narration with inline [[pause:N]]
// markers, Word (.docx via fflate) & plain-text import, stateless single-file .suprogram.json export
// & import (with bundled Windows .bat & Linux .sh scripts, never raw MP3/MP4 blobs), and .m3u playlists.
import { unzipSync } from 'fflate';
import { escText } from './richtext';

export type ItemKind = 'mp3' | 'mp4' | 'pause';
export type Mp3Source = 'tts' | 'youtube' | 'upload';
export type Mp4Source = 'youtube' | 'upload';
export type ClipMode = 'whole' | 'from-start' | 'range';
export type TargetOS = 'windows' | 'linux';
export type VideoTransition = 'cut' | 'crossfade' | 'fadeblack';
export type VideoResolution = '720' | '1080' | 'keep';
export type SoundPreset = 'none' | 'voice' | 'warm' | 'music';
export type VideoLook = 'none' | 'bright' | 'warm' | 'cinema';

export interface YtClipRow {
  id: string;
  url: string;
  mode: ClipMode;
  startText: string;  // e.g. "0:45" or "45"
  endText: string;    // e.g. "3:10"
  firstSeconds: number; // used when mode === 'from-start'
  label: string;
}

export interface AudioPolish {
  fadeInOut: boolean;
  evenVolume: boolean;
  trimSilence: boolean;
  soundPreset: SoundPreset;
  gapSeconds: number;       // 0..10s quiet gap between clips (when crossfadeSec === 0)
  crossfadeSeconds: number; // 0..3s smooth blend between clips
  speed: number;            // 0.75..1.5 (1 = normal)
}

export interface TitleCardOpts {
  enabled: boolean;
  title: string;
  subtitle: string;
  durationSec: number;
  theme: 'dark' | 'warm' | 'light';
}

export interface VideoPolish {
  transition: VideoTransition;
  transitionSec: number;
  resolution: VideoResolution;
  evenVolume: boolean;
  fadeInOut: boolean;
  titleCard: TitleCardOpts;
  speed: number;         // 0.75..1.5
  look: VideoLook;
  trimStartSec: number;
  trimEndSec: number;
  removeSilence: boolean;
  watermarkText: string;
}

export interface ProgramItem {
  /** Stable permanent tag ("p1", "p2", ...) used for intermediate YouTube clip filenames so reordering never breaks auto-matching. */
  id: string;
  kind: ItemKind;
  title: string;
  // MP3 fields
  mp3Source: Mp3Source;
  ttsHtml: string;
  voiceId: string;
  speed: number;
  accentWarmth: number;
  audioPolish: AudioPolish;
  audioPolishEnabled: boolean; // for ready-made uploads (default false = instant pass-through)
  // MP4 fields
  mp4Source: Mp4Source;
  videoPolish: VideoPolish;
  videoPolishEnabled: boolean; // for ready-made uploads (default false = instant pass-through)
  // Shared YouTube fields (used by mp3+youtube and mp4+youtube)
  clips: YtClipRow[];
  stitchOnPc: boolean;
  // Pause fields
  pauseSeconds: number;
}

export interface ProgramProject {
  title: string;
  os: TargetOS;
  largeText: boolean;
  nextPanelNum: number;
  items: ProgramItem[];
}

export interface BundledScriptsSnapshot {
  masterWindowsBat?: string;
  masterLinuxSh?: string;
  setupWindowsBat?: string;
  setupLinuxSh?: string;
  perPanel?: Record<string, { windowsBat?: string; linuxSh?: string }>;
}

export interface SerializedProjectFile {
  app: 'SuperUtils';
  kind: 'program';
  version: 1;
  savedAt: string;
  project: ProgramProject;
  scripts?: BundledScriptsSnapshot;
}

export const PAUSE_PRESETS = [2, 3, 5, 10, 15, 20] as const;

export const defaultAudioPolish = (): AudioPolish => ({
  fadeInOut: true,
  evenVolume: true,
  trimSilence: false,
  soundPreset: 'none',
  gapSeconds: 0,
  crossfadeSeconds: 0,
  speed: 1,
});

export const defaultVideoPolish = (): VideoPolish => ({
  transition: 'crossfade',
  transitionSec: 0.5,
  resolution: '720',
  evenVolume: true,
  fadeInOut: true,
  titleCard: { enabled: false, title: '', subtitle: '', durationSec: 4, theme: 'dark' },
  speed: 1,
  look: 'none',
  trimStartSec: 0,
  trimEndSec: 0,
  removeSilence: false,
  watermarkText: '',
});

export function makeClipRow(id = `c${Math.random().toString(36).slice(2, 7)}`, partial: Partial<YtClipRow> = {}): YtClipRow {
  return {
    id,
    url: '',
    mode: 'range',
    startText: '0:00',
    endText: '1:00',
    firstSeconds: 60,
    label: '',
    ...partial,
  };
}

export function createItem(
  kind: ItemKind,
  panelNum: number,
  defaults: { voiceId?: string; speed?: number; accentWarmth?: number; pauseSeconds?: number } = {},
): ProgramItem {
  const id = `p${panelNum}`;
  const title =
    kind === 'pause'
      ? `Pause ${defaults.pauseSeconds ?? 5}s`
      : kind === 'mp4'
        ? `Video ${panelNum}`
        : `Audio ${panelNum}`;
  return {
    id,
    kind,
    title,
    mp3Source: 'tts',
    ttsHtml: '',
    voiceId: defaults.voiceId || 'in_ananya',
    speed: defaults.speed ?? 1,
    accentWarmth: defaults.accentWarmth ?? 0.3,
    audioPolish: defaultAudioPolish(),
    audioPolishEnabled: false,
    mp4Source: 'youtube',
    videoPolish: defaultVideoPolish(),
    videoPolishEnabled: false,
    clips: [makeClipRow(`${id}_c1`)],
    stitchOnPc: false,
    pauseSeconds: defaults.pauseSeconds ?? 5,
  };
}

export function createEmptyProject(os: TargetOS = 'windows'): ProgramProject {
  return {
    title: 'My Music Program',
    os,
    largeText: false,
    nextPanelNum: 1,
    items: [],
  };
}

export function createExampleProject(os: TargetOS = 'windows'): ProgramProject {
  const p1 = createItem('mp3', 1, { voiceId: 'in_ananya', speed: 1, accentWarmth: 0.3 });
  p1.title = 'Welcome Note';
  p1.mp3Source = 'tts';
  p1.ttsHtml = '<p><strong>Good evening, dear friends.</strong> <span class="pb-inline-pause" data-pause="2" contenteditable="false">2s pause</span> Welcome to our music gathering. Let us sit back, relax, and enjoy our first timeless melody together.</p>';

  const p2 = createItem('pause', 2, { pauseSeconds: 5 });
  p2.title = 'Pause 5s';

  const p3 = createItem('mp4', 3);
  p3.title = 'Opening Melody';
  p3.mp4Source = 'youtube';
  p3.clips = [
    makeClipRow('p3_c1', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', mode: 'range', startText: '0:18', endText: '1:05', label: 'First verse' }),
    makeClipRow('p3_c2', { url: '', mode: 'from-start', firstSeconds: 30, label: 'Opening intro' }),
  ];

  return {
    title: 'Sunday Evening Music Program',
    os,
    largeText: false,
    nextPanelNum: 4,
    items: [p1, p2, p3],
  };
}

/** Sanitizes a human label into a clean FAT32/Windows/Linux-safe filename stem using underscores. */
export function safeFileStem(raw: string, fallback = 'Item', maxLen = 48): string {
  const cleaned = String(raw || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*%$`!^&;()[\]{}#]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, maxLen)
    .replace(/[._-]+$/g, '');
  return cleaned || fallback;
}

export function itemExt(item: Pick<ProgramItem, 'kind'>): 'mp3' | 'mp4' {
  return item.kind === 'mp4' ? 'mp4' : 'mp3';
}

/** Live serial output filename: "01_Welcome_Note.mp3", "02_Pause_5s.mp3", "03_Opening_Melody.mp4". */
export function itemFilename(index: number, total: number, item: Pick<ProgramItem, 'kind' | 'title' | 'pauseSeconds'>): string {
  const digits = Math.max(2, String(Math.max(1, total)).length);
  const num = String(index + 1).padStart(digits, '0');
  const rawTitle = item.kind === 'pause' && (!item.title || /^Pause/i.test(item.title))
    ? `Pause_${formatPauseTag(item.pauseSeconds)}`
    : item.title;
  const stem = safeFileStem(rawTitle, item.kind === 'mp4' ? 'Video' : item.kind === 'pause' ? 'Pause' : 'Audio');
  return `${num}_${stem}.${itemExt(item)}`;
}

export function formatPauseTag(sec: number): string {
  const n = Math.max(0.5, Math.min(600, Number.isFinite(sec) ? sec : 5));
  return Number.isInteger(n) ? `${n}s` : `${+n.toFixed(1)}s`;
}

/**
 * Stable intermediate downloaded clip filename (uses permanent panel ID "p3", NOT live serial number)
 * so moving item #03 to #22 NEVER breaks clip auto-matching!
 * Example: "p3_Opening_Melody_clip1.mp4" or "p3_Opening_Melody_clip1.mp3".
 */
export function stableClipFilename(item: Pick<ProgramItem, 'id' | 'kind' | 'title'>, clipIndex: number): string {
  const stem = safeFileStem(item.title, item.kind === 'mp4' ? 'Video' : 'Audio', 28);
  return `${item.id}_${stem}_clip${clipIndex + 1}.${itemExt(item)}`;
}

/** Stable filename when "Join automatically on my computer" outputs a stitched file into Program_Clips/. */
export function stableStitchedFilename(item: Pick<ProgramItem, 'id' | 'kind' | 'title'>): string {
  const stem = safeFileStem(item.title, item.kind === 'mp4' ? 'Video' : 'Audio', 28);
  return `${item.id}_${stem}_joined.${itemExt(item)}`;
}

/** Effective YouTube URL for clip row i (inherits the first non-empty URL above when left blank = "Same YouTube link above"). */
export function effectiveClipUrl(clips: readonly YtClipRow[], clipIndex: number): string {
  const own = (clips[clipIndex]?.url || '').trim();
  if (own) return own;
  for (let i = clipIndex - 1; i >= 0; i--) {
    const prev = (clips[i]?.url || '').trim();
    if (prev) return prev;
  }
  return '';
}

export interface ClipMatchResult {
  matched: Array<{ itemId: string; clipIndex: number | 'joined'; fileName: string; fileIndex: number }>;
  unmatched: number[];
}

/**
 * Matches uploaded files (from a single panel OR the whole Program_Clips folder) back to their exact
 * panel & clip slot using the permanent panel ID ("p3_..._clip1.mp4" or "p3_..._joined.mp4").
 */
export function matchUploadedClips(
  items: readonly Pick<ProgramItem, 'id' | 'kind' | 'mp3Source' | 'mp4Source' | 'clips'>[],
  fileNames: readonly string[],
): ClipMatchResult {
  const matched: ClipMatchResult['matched'] = [];
  const unmatched: number[] = [];
  const byId = new Map(items.map((it) => [it.id.toLowerCase(), it]));

  for (let fi = 0; fi < fileNames.length; fi++) {
    const base = fileNames[fi].split(/[/\\]/).pop() || fileNames[fi];
    const mJoined = base.match(/^(p\d+)_.*_joined\.(mp3|mp4)$/i);
    if (mJoined) {
      const it = byId.get(mJoined[1].toLowerCase());
      if (it && itemExt(it) === mJoined[2].toLowerCase()) {
        matched.push({ itemId: it.id, clipIndex: 'joined', fileName: base, fileIndex: fi });
        continue;
      }
    }
    const mClip = base.match(/^(p\d+)_.*_clip(\d+)\.(mp3|mp4|m4a|wav|webm|mkv)$/i);
    if (mClip) {
      const it = byId.get(mClip[1].toLowerCase());
      const cIdx = Number(mClip[2]) - 1;
      if (it && cIdx >= 0 && cIdx < Math.max(1, it.clips.length)) {
        matched.push({ itemId: it.id, clipIndex: cIdx, fileName: base, fileIndex: fi });
        continue;
      }
    }
    unmatched.push(fi);
  }
  return { matched, unmatched };
}

/** Whether a panel needs FFmpeg re-encoding vs instant zero-wait pass-through. */
export function needsAudioProcessing(item: ProgramItem, clipCount: number): boolean {
  if (item.mp3Source === 'upload') return item.audioPolishEnabled;
  if (clipCount > 1) return true;
  const p = item.audioPolish;
  return p.fadeInOut || p.evenVolume || p.trimSilence || p.soundPreset !== 'none' || Math.abs(p.speed - 1) > 0.01;
}

export function needsVideoProcessing(item: ProgramItem, clipCount: number): boolean {
  if (item.mp4Source === 'upload') return item.videoPolishEnabled;
  if (clipCount > 1) return true;
  const p = item.videoPolish;
  return (
    p.evenVolume ||
    p.fadeInOut ||
    p.titleCard.enabled ||
    p.resolution !== 'keep' ||
    Math.abs(p.speed - 1) > 0.01 ||
    p.look !== 'none' ||
    p.trimStartSec > 0 ||
    p.trimEndSec > 0 ||
    p.removeSilence ||
    Boolean(p.watermarkText.trim())
  );
}

// ------------------------------------------------------------------ Rich HTML <-> TTS Narration

/**
 * Converts rich editor HTML (headings, paragraphs, lists, formatting, and <span data-pause="2"> chips)
 * into clean spoken narration with inline [[pause:N]] markers for src/workers/tts.worker.ts.
 */
export function richHtmlToNarration(html: string): string {
  if (!html) return '';
  let s = html
    // Preserve inline pause chips as exact [[pause:N]] tokens
    .replace(/<span[^>]*data-pause=["'](\d+(?:\.\d+)?)["'][^>]*>[\s\S]*?<\/span>/gi, ' [[pause:$1]] ')
    // Headings get a natural full-stop pause if not already punctuated
    .replace(/<\/h[1-6]>/gi, '.\n\n')
    .replace(/<\/(?:p|div|li|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  // Clean duplicate dots after headings ("Welcome.. " -> "Welcome.")
  s = s.replace(/([.!?…])\./g, '$1');
  s = s
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n\n');
  return s.trim();
}

export function countNarrationWords(narration: string): number {
  const clean = narration.replace(/\[\[pause:\d+(?:\.\d+)?\]\]/gi, ' ').trim();
  return clean ? clean.split(/\s+/).length : 0;
}

export function estimateNarrationSeconds(narration: string, speed = 1): number {
  let pauses = 0;
  for (const m of narration.matchAll(/\[\[pause:(\d+(?:\.\d+)?)\]\]/gi)) {
    pauses += Math.min(30, parseFloat(m[1]) || 0);
  }
  const words = countNarrationWords(narration);
  const sp = Math.max(0.5, Math.min(2, speed || 1));
  return Math.round(((words / 150) * 60) / sp + pauses);
}

// ------------------------------------------------------------------ Word (.docx) & Text -> Clean Rich HTML

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Extracts clean rich HTML (headings, paragraphs, bold, italic, bullet lists) from a Word .docx file
 * using fflate unzip + pure XML parsing (zero DOM dependency, works in Node unit tests and browsers).
 */
export function extractDocxToRichHtml(bytes: Uint8Array): string {
  const entries = unzipSync(bytes);
  const docXmlBytes = entries['word/document.xml'];
  if (!docXmlBytes) throw new Error('This file is not a valid Word (.docx) document.');
  const xml = new TextDecoder('utf-8').decode(docXmlBytes);

  const blocks: string[] = [];
  let inList = false;

  const pMatches = xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g);
  for (const pm of pMatches) {
    const pXml = pm[1];
    const styleMatch = pXml.match(/<w:pStyle\b[^>]*w:val="([^"]+)"/);
    const style = styleMatch ? styleMatch[1] : '';
    const isList = /<w:numPr\b/.test(pXml);
    const headingMatch = style.match(/^Heading([1-4])$/i);

    // Collect runs (<w:r>) preserving bold (<w:b/>) and italic (<w:i/>)
    let inner = '';
    const runMatches = pXml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g);
    for (const rm of runMatches) {
      const rXml = rm[1];
      const rPr = rXml.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/)?.[1] || '';
      const bold = /<w:b(?:\s+w:val="(?!0|false)[^"]*")?\s*\/?>/.test(rPr);
      const italic = /<w:i(?:\s+w:val="(?!0|false)[^"]*")?\s*\/?>/.test(rPr);

      let runText = '';
      for (const tm of rXml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\s*\/?>/g)) {
        if (tm[0].startsWith('<w:tab')) runText += ' ';
        else if (tm[0].startsWith('<w:br')) runText += '\n';
        else runText += decodeXmlEntities(tm[1]);
      }
      if (!runText) continue;
      let chunk = escText(runText).replace(/\n/g, '<br>');
      if (italic) chunk = `<em>${chunk}</em>`;
      if (bold) chunk = `<strong>${chunk}</strong>`;
      inner += chunk;
    }

    const plainCheck = inner.replace(/<[^>]+>/g, '').trim();
    if (!plainCheck) continue;

    if (isList) {
      if (!inList) { blocks.push('<ul>'); inList = true; }
      blocks.push(`<li>${inner}</li>`);
    } else {
      if (inList) { blocks.push('</ul>'); inList = false; }
      if (headingMatch) {
        const lvl = Math.min(3, Math.max(2, Number(headingMatch[1]) + 1));
        blocks.push(`<h${lvl}>${inner}</h${lvl}>`);
      } else {
        blocks.push(`<p>${inner}</p>`);
      }
    }
  }
  if (inList) blocks.push('</ul>');
  if (!blocks.length) throw new Error('No readable text was found inside this Word document.');
  return blocks.join('\n');
}

/** Converts plain text or Markdown into clean rich editor HTML. */
export function plainTextToRichHtml(text: string): string {
  const norm = String(text || '').replace(/\r\n?/g, '\n').trim();
  if (!norm) return '';
  return norm
    .split(/\n{2,}/)
    .map((para) => {
      const hMatch = para.match(/^#{1,3}\s+(.+)$/);
      if (hMatch) return `<h3>${escText(hMatch[1].trim())}</h3>`;
      return `<p>${escText(para.trim()).replace(/\n/g, '<br>')}</p>`;
    })
    .join('\n');
}

export function extractUploadedDocumentToHtml(bytes: Uint8Array, fileName: string): string {
  if (/\.docx$/i.test(fileName) || (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    return extractDocxToRichHtml(bytes);
  }
  if (/\.doc$/i.test(fileName)) {
    throw new Error('Old .doc files cannot be read directly. In Word, click Save As → Word Document (.docx) first.');
  }
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  return plainTextToRichHtml(text);
}

// ------------------------------------------------------------------ Stateless Project JSON & M3U

export function serializeProject(project: ProgramProject, scripts?: BundledScriptsSnapshot): string {
  const payload: SerializedProjectFile = {
    app: 'SuperUtils',
    kind: 'program',
    version: 1,
    savedAt: new Date().toISOString(),
    project: {
      title: project.title,
      os: project.os,
      largeText: project.largeText,
      nextPanelNum: project.nextPanelNum,
      items: project.items.map((it) => ({
        ...it,
        audioPolish: { ...it.audioPolish },
        videoPolish: { ...it.videoPolish, titleCard: { ...it.videoPolish.titleCard } },
        clips: it.clips.map((c) => ({ ...c })),
      })),
    },
    ...(scripts ? { scripts } : {}),
  };
  return JSON.stringify(payload, null, 2) + '\n';
}

export function parseProject(jsonText: string): { project: ProgramProject; scripts?: BundledScriptsSnapshot } {
  let raw: any;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new Error('This file is not a valid SuperUtils Program Builder project file.');
  }
  if (!raw || raw.app !== 'SuperUtils' || raw.kind !== 'program' || !raw.project || !Array.isArray(raw.project.items)) {
    throw new Error('This file does not look like a Program Builder (.suprogram.json) project.');
  }
  const p = raw.project;
  const os: TargetOS = p.os === 'linux' ? 'linux' : 'windows';
  let maxNum = 0;
  const items: ProgramItem[] = [];
  for (let i = 0; i < p.items.length; i++) {
    const it = p.items[i];
    if (!it || typeof it !== 'object') continue;
    const kind: ItemKind = it.kind === 'mp4' || it.kind === 'pause' ? it.kind : 'mp3';
    const numMatch = typeof it.id === 'string' ? it.id.match(/^p(\d+)$/) : null;
    const num = numMatch ? Number(numMatch[1]) : i + 1;
    if (num > maxNum) maxNum = num;
    const base = createItem(kind, num);
    const clips: YtClipRow[] = Array.isArray(it.clips) && it.clips.length
      ? it.clips.map((c: any, ci: number) =>
          makeClipRow(typeof c?.id === 'string' ? c.id : `${base.id}_c${ci + 1}`, {
            url: typeof c?.url === 'string' ? c.url : '',
            mode: c?.mode === 'whole' || c?.mode === 'from-start' ? c.mode : 'range',
            startText: typeof c?.startText === 'string' ? c.startText : '0:00',
            endText: typeof c?.endText === 'string' ? c.endText : '1:00',
            firstSeconds: Number.isFinite(Number(c?.firstSeconds)) ? Math.max(1, Number(c.firstSeconds)) : 60,
            label: typeof c?.label === 'string' ? c.label : '',
          }),
        )
      : base.clips;
    items.push({
      ...base,
      id: `p${num}`,
      title: typeof it.title === 'string' && it.title.trim() ? it.title.trim().slice(0, 80) : base.title,
      mp3Source: it.mp3Source === 'youtube' || it.mp3Source === 'upload' ? it.mp3Source : 'tts',
      ttsHtml: typeof it.ttsHtml === 'string' ? it.ttsHtml : '',
      voiceId: typeof it.voiceId === 'string' && it.voiceId ? it.voiceId : base.voiceId,
      speed: Number.isFinite(Number(it.speed)) ? Math.max(0.5, Math.min(2, Number(it.speed))) : 1,
      accentWarmth: Number.isFinite(Number(it.accentWarmth)) ? Math.max(0.15, Math.min(0.75, Number(it.accentWarmth))) : 0.3,
      audioPolish: { ...defaultAudioPolish(), ...(it.audioPolish && typeof it.audioPolish === 'object' ? it.audioPolish : {}) },
      audioPolishEnabled: Boolean(it.audioPolishEnabled),
      mp4Source: it.mp4Source === 'upload' ? 'upload' : 'youtube',
      videoPolish: {
        ...defaultVideoPolish(),
        ...(it.videoPolish && typeof it.videoPolish === 'object' ? it.videoPolish : {}),
        titleCard: {
          ...defaultVideoPolish().titleCard,
          ...(it.videoPolish?.titleCard && typeof it.videoPolish.titleCard === 'object' ? it.videoPolish.titleCard : {}),
        },
      },
      videoPolishEnabled: Boolean(it.videoPolishEnabled),
      clips,
      stitchOnPc: Boolean(it.stitchOnPc),
      pauseSeconds: Number.isFinite(Number(it.pauseSeconds)) ? Math.max(0.5, Math.min(600, Number(it.pauseSeconds))) : 5,
    });
  }
  const nextPanelNum = Math.max(maxNum + 1, Number.isFinite(Number(p.nextPanelNum)) ? Number(p.nextPanelNum) : maxNum + 1);
  return {
    project: {
      title: typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 100) : 'My Music Program',
      os,
      largeText: Boolean(p.largeText),
      nextPanelNum,
      items,
    },
    scripts: raw.scripts && typeof raw.scripts === 'object' ? raw.scripts : undefined,
  };
}

/** Builds a clean M3U playlist referencing the exact serial-numbered filenames in order. */
export function buildM3uPlaylist(
  items: readonly ProgramItem[],
  durations?: ReadonlyMap<string, number>,
): string {
  const lines = ['#EXTM3U'];
  items.forEach((it, idx) => {
    const dur = Math.round(durations?.get(it.id) ?? (it.kind === 'pause' ? it.pauseSeconds : -1));
    lines.push(`#EXTINF:${dur},${it.title || `Item ${idx + 1}`}`);
    lines.push(itemFilename(idx, items.length, it));
  });
  return lines.join('\n') + '\n';
}

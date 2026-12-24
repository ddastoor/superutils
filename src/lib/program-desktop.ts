// Shared zero-DOM types, curated English-only desktop voice catalog, Pronunciation Helper,
// WhatsApp invite/reminder formatter, and DesktopBridge IPC contract for Program Builder Desktop.
// Imported by both the Electron main/preload processes and the shared Program Builder UI.
import type { VoiceBlend } from './voices';
import {
  createItem,
  effectiveClipUrl,
  isPlayableKind,
  itemFilename,
  makeClipRow,
  richHtmlToNarration,
  type ProgramItem,
  type ProgramProject,
} from './program';

export type CardThemeId = 'navy' | 'burgundy' | 'cream' | 'emerald' | 'amber' | 'plum';
export type CardLayout = 'photo-left' | 'photo-right' | 'top-banner' | 'story-only';
export type CardAdvanceMode = 'auto' | 'timed' | 'manual';
export type HandoutLayout = 'standard' | 'large-print' | 'booklet';
export type PaperSize = 'A4' | 'Letter';
export type AttendancePrintMode = 'confirmed-plus-blanks' | 'blanks-only' | 'confirmed-only';
export type GuestStatus = 'coming' | 'maybe' | 'not-coming' | 'awaiting';
export type TextScale = 'normal' | 'large' | 'xlarge';
export type AppTheme = 'light' | 'dark';
export type YtBrowserCookies = 'none' | 'edge' | 'chrome';

export interface TalkMarker {
  id: string;
  timeSec: number;
  note: string;
}

export interface DisplayCard {
  id: string;
  theme: CardThemeId;
  layout: CardLayout;
  headline: string;
  bodyHtml: string;
  /** Relative filename inside `_program_data/card_images/` (e.g. `beethoven_1.jpg`). */
  imageFile?: string;
  imageCaption?: string;
  /** Optional start time in seconds when `cardAdvanceMode === 'timed'`. */
  startSec?: number;
}

export interface ProgramNotesData {
  subtitle: string;
  presenterName: string;
  /** Relative filename inside `_program_data/notes_images/`. */
  coverImageFile?: string;
  coverImageCaption?: string;
  /** Main overall-program handout body HTML (editable in the embedded Word-style editor). */
  bodyHtml: string;
  includeOrderOfProgram: boolean;
  /** Append per-segment printed booklet write-ups ("Notes on the Program") below the overall notes. Default: true. */
  includeSegmentNotes?: boolean;
  paperSize: PaperSize;
  layout: HandoutLayout;
  /** Optional original uploaded `.docx` filename archived in `_program_data/uploads/`. */
  originalUploadedDocx?: string;
  updatedAt?: string;
}

export interface AttendanceGuest {
  id: string;
  name: string;
  mobile: string;
  status: GuestStatus;
  seats: number;
  note: string;
  attended?: boolean;
}

export interface AttendanceData {
  /** Optional 2-line custom header sentence. If empty, auto-fills Title + Date/Time + Venue. */
  customHeaderLines: string;
  /** Optional 2-line summary beneath the header. */
  summaryLines: string;
  printMode: AttendancePrintMode;
  extraBlankRows: number;
  blankSheetRows: number;
  guests: AttendanceGuest[];
}

export interface PronunciationRule {
  id: string;
  find: string;
  speakAs: string;
  enabled: boolean;
}

export interface DesktopSettings {
  projectsDir: string;
  extraProjectDirs: string[];
  folderNaming: 'date-name' | 'name-only';
  lastProjectDir: string;
  simpleMode: boolean;
  theme: AppTheme;
  textScale: TextScale;
  showTooltips: boolean;
  defaultVoiceId: string;
  defaultAccentWarmth: number;
  defaultSpeed: number;
  defaultPauseSeconds: number;
  defaultVideoResolution: '720' | '1080' | 'keep';
  defaultEvenVolume: boolean;
  defaultFadeInOut: boolean;
  defaultTransition: 'cut' | 'crossfade' | 'fadeblack';
  defaultTargetDurationMin: number;
  defaultPresenterName: string;
  defaultVenue: string;
  defaultPaperSize: PaperSize;
  defaultHandoutLayout: HandoutLayout;
  defaultUsbIncludeM3u: boolean;
  defaultUsbIncludeOrderTxt: boolean;
  defaultUsbIncludeHandoutPdf: boolean;
  defaultUsbIncludeCuePdf: boolean;
  defaultConcertWaitBetween: boolean;
  lobbyMusicPath: string;
  nextProgramTeaser: string;
  ytCookiesBrowser: YtBrowserCookies;
  autoUpdateYtDlp: boolean;
  gdriveAutoSync: boolean;
  gdriveIncludeClipCache: boolean;
  pronunciationEnabled: boolean;
  pronunciationRules: PronunciationRule[];
  sampleOfferDismissed: boolean;
}

export interface ProjectSummary {
  dir: string;
  folderName: string;
  title: string;
  eventDate: string;
  eventTime: string;
  venue: string;
  itemCount: number;
  playableCount?: number;
  readyCount: number;
  pendingCount?: number;
  projectBuildStatus?: 'empty' | 'ready' | 'needs-build';
  projectBuildReason?: string;
  totalDurationSec: number;
  updatedAt: string;
  isCurrent?: boolean;
}

export interface LoadedProjectState {
  dir: string;
  folderName: string;
  project: ProgramProject;
  /** Map of itemId -> { diskFile, rawFile, durationSec, sizeBytes } for items already built on disk. */
  built: Record<string, { diskFile: string; rawFile?: string; durationSec: number; sizeBytes: number }>;
  /** Map of itemId -> raw base audio/video filename inside `_program_data/raw_outputs/` (even while cards await re-bake). */
  rawBuilt?: Record<string, { rawFile: string; durationSec: number; sizeBytes: number }>;
  /** Map of itemId -> array of downloaded raw clip filenames inside `_program_data/clips/`. */
  clipsOnDisk: Record<string, string[]>;
  history: Array<{ id: string; savedAt: string; label: string }>;
}

export interface ProgressEvent {
  jobId: string;
  kind: 'setup' | 'voice' | 'tts' | 'youtube' | 'ffmpeg' | 'usb' | 'movie' | 'balance' | 'gdrive' | 'yt-update' | 'print' | 'export';
  title: string;
  detail: string;
  pct: number; // 0..100, or -1 for indeterminate
  loadedBytes?: number;
  totalBytes?: number;
  speedBps?: number;
  done?: boolean;
  error?: string;
  cancellable?: boolean;
}

export interface ToolingStatus {
  ready: boolean;
  ytDlpInstalled: boolean;
  ytDlpVersion: string;
  ffmpegInstalled: boolean;
  ffprobeInstalled: boolean;
  kokoroInstalled: boolean;
  missing: Array<'yt-dlp' | 'ffmpeg' | 'ffprobe' | 'kokoro'>;
  binDir: string;
  modelsDir: string;
}

export interface DesktopVoiceEntry {
  id: string;
  label: string;
  group: string;
  accentNote: string;
  engine: 'kokoro' | 'piper';
  lang: 'a' | 'b';
  speaker: number;
  starter?: boolean;
  blend?: VoiceBlend;
  /** Kokoro raw voice vector IDs needed on disk (e.g. ['bf_alice', 'hf_alpha']). */
  kokoroFiles?: string[];
  /** Hugging Face Piper model download info (when engine === 'piper'). */
  piper?: {
    key: string;
    modelUrl: string;
    configUrl: string;
  };
  mb: number;
}

export interface VoiceStatusEntry extends DesktopVoiceEntry {
  installed: boolean;
  diskBytes: number;
}

export interface YtChapterEntry {
  title: string;
  startSec: number;
  endSec: number;
}

export interface YtPlaylistEntry {
  id: string;
  title: string;
  channel: string;
  durationSec: number;
  url: string;
  thumbnailUrl?: string;
}

export interface YtVideoMeta {
  id: string;
  title: string;
  channel: string;
  durationSec: number;
  thumbnailUrl: string;
  url: string;
  chapters?: YtChapterEntry[];
  chapterSource?: 'youtube' | 'description';
  isPlaylist?: boolean;
  playlistTitle?: string;
  playlistId?: string;
  playlistEntries?: YtPlaylistEntry[];
}

export interface PastShowMatch {
  projectDir: string;
  projectTitle: string;
  eventDate: string;
  itemId: string;
  itemTitle: string;
  itemKind: ProgramItem['kind'];
  artist: string;
  hasBuiltMedia: boolean;
  hasDisplayCards: boolean;
  diskFile?: string;
}

export interface ShowCheckIssue {
  level: 'ok' | 'warn' | 'error';
  itemId?: string;
  serial?: string;
  title: string;
  message: string;
}

export interface ShowCheckReport {
  checkedAt: string;
  totalPlayable: number;
  readyCount: number;
  totalDurationSec: number;
  ok: boolean;
  issues: ShowCheckIssue[];
}

export interface PrinterOption {
  name: string;
  displayName: string;
  isDefault: boolean;
}

export interface PrintOptions {
  kind: 'handout' | 'attendance' | 'cue-sheet' | 'quick-guide' | 'repertoire';
  deviceName?: string;
  copies: number;
  paperSize: PaperSize;
  layout?: HandoutLayout;
  duplex: 'simplex' | 'longEdge' | 'shortEdge';
  useSystemDialog?: boolean;
}

export interface RepertoirePieceEntry {
  title: string;
  artist: string;
  kind: 'mp3' | 'mp4';
  timesPlayed: number;
  dates: Array<{ date: string; projectTitle: string; projectDir: string; itemId: string }>;
}

export interface ConcertArchiveRow {
  dir: string;
  title: string;
  eventDate: string;
  venue: string;
  segmentCount: number;
  musicCount: number;
  confirmedSeats: number;
  attendedSeats: number;
}

export interface RepertoireArchiveReport {
  totalConcerts: number;
  totalUniquePieces: number;
  totalAttendedSeats: number;
  pieces: RepertoirePieceEntry[];
  concerts: ConcertArchiveRow[];
}

export interface RemovableDrive {
  path: string;
  label: string;
  freeBytes?: number;
}

export interface UsbTargetSummary {
  exists: boolean;
  fileCount: number;
  folderCount: number;
  sampleNames: string[];
  canWipe: boolean;
  wipeBlockedReason?: string;
}

export interface UsbExportOpts {
  targetDir: string;
  /** Optional subfolder name inside targetDir (e.g. "2026-12-23 - Evening with Beethoven"). Empty string copies directly into targetDir root. */
  subfolderName?: string;
  /** When true (USB Disk mode only), safely deletes all non-OS files & folders inside targetDir before copying. */
  wipeTargetFirst?: boolean;
  includeM3u: boolean;
  includeOrderTxt: boolean;
  includeHandoutPdf: boolean;
  includeCuePdf: boolean;
  includeAttendancePdf?: boolean;
  /** Embed lightweight `_program_data` Concert Mode package so another laptop can import Talk Markers, Notes & Cards. Default: true. */
  includeConcertPackage?: boolean;
}

export interface HandoffShowInfo {
  sourceDir: string;
  folderName: string;
  title: string;
  eventDate: string;
  eventTime: string;
  venue: string;
  mediaFileCount: number;
  hasFullConcertPackage: boolean;
  hasProgramNotes: boolean;
  hasAttendance: boolean;
  exportedAt: string;
  isZipArchive?: boolean;
  existingLocalDir?: string;
  existingLocalTitle?: string;
}

export interface RemoteStatus {
  running: boolean;
  url: string;
  qrSvg: string;
  token: string;
  connectedClients: number;
}

export interface GDriveStatus {
  configured: boolean;
  builtInCredentials?: boolean;
  signedIn: boolean;
  accountEmail: string;
  lastSyncedAt: string;
  syncing: boolean;
  lastError: string;
}

export interface GDriveConflict {
  projectFolderName: string;
  projectTitle: string;
  localUpdatedAt: string;
  remoteUpdatedAt: string;
  remoteDevice: string;
}

export interface GDriveSyncResult {
  uploaded: number;
  downloaded: number;
  skipped: number;
  newProjectsPulled: string[];
  conflicts: GDriveConflict[];
  syncedAt: string;
}

export interface WikiSearchResult {
  title: string;
  description: string;
  extract: string;
  thumbnailUrl?: string;
  fullImageUrl?: string;
  pageUrl: string;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  downloadUrl: string;
}

export interface AboutReleaseAsset {
  name: string;
  downloadUrl: string;
  sizeBytes: number;
}

export interface AboutReleaseEntry {
  tagName: string;
  name: string;
  publishedAt: string;
  targetCommitish: string;
  htmlUrl: string;
  body: string;
  assets: AboutReleaseAsset[];
  isPrerelease?: boolean;
}

export interface AboutAppInfo {
  appVersion: string;
  commitHash: string;
  commitShort: string;
  buildDate: string;
  platform: 'windows' | 'linux';
  arch: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  ytDlpVersion: string;
  ffmpegInstalled: boolean;
  projectsDir: string;
  repoUrl: string;
  downloadPageUrl: string;
  releases: AboutReleaseEntry[];
  releasesSource: 'live' | 'cache' | 'offline';
  releasesError?: string;
}

/** Returns true strictly for Program Builder Desktop / Tutorial releases (excludes unrelated SuperUtils web-only releases). */
export function isProgramBuilderRelease(rel: { tag_name?: string; tagName?: string; name?: string; body?: string }): boolean {
  const tag = String(rel.tag_name ?? rel.tagName ?? '').trim();
  const name = String(rel.name ?? '').trim();
  const body = String(rel.body ?? '').trim();
  if (/^program-builder-(desktop|tutorials)$/i.test(tag)) return true;
  if (/program\s*builder/i.test(name)) return true;
  if (/program\s*builder\s*(desktop|v1\.|tutorial|concert|segment)/i.test(body)) return true;
  if (/desktop\s+v1\.0\.\d+/i.test(`${name}\n${body}`)) return true;
  return false;
}

/** Normalizes & filters GitHub Releases API rows strictly to Program Builder releases, newest first. */
export function filterProgramBuilderReleases(rawReleases: readonly any[]): AboutReleaseEntry[] {
  if (!Array.isArray(rawReleases)) return [];
  const out: AboutReleaseEntry[] = [];
  for (const r of rawReleases) {
    if (!r || typeof r !== 'object' || r.draft) continue;
    if (!isProgramBuilderRelease(r)) continue;
    const assets: AboutReleaseAsset[] = Array.isArray(r.assets)
      ? r.assets
          .filter((a: any) => a && typeof a.browser_download_url === 'string' && typeof a.name === 'string')
          .map((a: any) => ({
            name: String(a.name),
            downloadUrl: String(a.browser_download_url),
            sizeBytes: Math.max(0, Number(a.size) || 0),
          }))
      : [];
    out.push({
      tagName: String(r.tag_name || r.tagName || ''),
      name: String(r.name || r.tag_name || 'Program Builder Release'),
      publishedAt: String(r.published_at || r.created_at || r.publishedAt || ''),
      targetCommitish: String(r.target_commitish || r.targetCommitish || 'main'),
      htmlUrl: String(r.html_url || r.htmlUrl || `https://github.com/ddastoor/superutils/releases/tag/${encodeURIComponent(String(r.tag_name || ''))}`),
      body: String(r.body || ''),
      assets,
      isPrerelease: Boolean(r.prerelease),
    });
  }
  out.sort((a, b) => {
    // Keep rolling installer release at top, then reverse chronological by publishedAt
    if (a.tagName === 'program-builder-desktop' && b.tagName !== 'program-builder-desktop') return -1;
    if (b.tagName === 'program-builder-desktop' && a.tagName !== 'program-builder-desktop') return 1;
    return (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0);
  });
  return out;
}

export interface TutorialVideoEntry {
  id: string;
  number: number;
  rev: number;
  title: string;
  summary: string;
  durationLabel: string;
  fileName: string;
  downloadUrl: string;
}

export interface TutorialVideoStatus extends TutorialVideoEntry {
  cached: boolean;
  cachedRev?: number;
  updateAvailable?: boolean;
  localUrl?: string;
  sizeBytes: number;
}

export const TUTORIAL_RELEASE_BASE = 'https://github.com/ddastoor/superutils/releases/download/program-builder-tutorials/';

export const DESKTOP_TUTORIAL_CATALOG: readonly TutorialVideoEntry[] = [
  {
    id: '01_start_to_finish',
    number: 1,
    rev: 1,
    title: 'Making a Complete Concert (Start to Finish)',
    summary: 'The big picture: Welcome Screen, the ▶ Tutorials button, hovering any button for big pale-yellow help tips, permanent status bar, pinned action toolbar, unified Build Segment button, Save & Cloud Sync.',
    durationLabel: '1:21',
    fileName: '01_start_to_finish.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}01_start_to_finish.mp4`,
  },
  {
    id: '02_audio_segments',
    number: 2,
    rev: 4,
    title: 'Audio Segments: Voice, Mic, YouTube & MP3s',
    summary: 'Spoken Voice with Play/Pause/From Start preview player, synced Pace slider (0.50×–1.25×), Accent warmth & breath pauses, Build Segment, Build Pending & Rebuild All, Record My Own Voice, YouTube audio, or uploading an MP3.',
    durationLabel: '1:27',
    fileName: '02_audio_segments.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}02_audio_segments.mp4`,
  },
  {
    id: '03_video_youtube_clips',
    number: 3,
    rev: 1,
    title: 'Video Segments: YouTube Chapters, Playlists & Splitting Clips',
    summary: 'Pasting a YouTube video or playlist link, ticking built-in Chapters or Playlist sections, using Watch & Pick Times, and choosing whether to stitch clips into 1 file or split them into separate segments below.',
    durationLabel: '1:27',
    fileName: '03_video_youtube_clips.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}03_video_youtube_clips.mp4`,
  },
  {
    id: '04_pauses_reordering',
    number: 4,
    rev: 3,
    title: 'Pauses, Auto-Pauses & Automatic 01_ Numbering',
    summary: 'Quiet Pause (MP3) vs independent Concert Auto-Pause (zero MP3 file!), Build Segment, Build Pending & Rebuild All in Program Order, inserting between segments, moving Up/Down with automatic 01_/02_ renaming, and Undo.',
    durationLabel: '1:20',
    fileName: '04_pauses_reordering.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}04_pauses_reordering.mp4`,
  },
  {
    id: '05_two_card_types',
    number: 5,
    rev: 1,
    title: 'Two Kinds of Cards: On-Screen TV vs Printed Booklet',
    summary: 'Colorful On-Screen TV/Projector Cards (fast card-only rebuild!) vs verbose Printed Program Booklet Notes (for the paper handout — never requires rebuilding audio!).',
    durationLabel: '1:12',
    fileName: '05_two_card_types.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}05_two_card_types.mp4`,
  },
  {
    id: '06_notes_attendance',
    number: 6,
    rev: 1,
    title: 'Program Notes Handout & Attendance / WhatsApp',
    summary: 'Overall Word .docx editor, Wikipedia bios, Auto-Synced Order & Segment Notes, Folded Booklet printing, WhatsApp RSVP tracker (Escape closes empty drawers safely!) & listening links.',
    durationLabel: '1:11',
    fileName: '06_notes_attendance.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}06_notes_attendance.mp4`,
  },
  {
    id: '07_rehearsal_concert_mode',
    number: 7,
    rev: 1,
    title: 'Rehearsal Mode, Concert Mode, Auto Full-Stage & Big Controls',
    summary: 'Previewing in Rehearsal Mode, running Concert Mode with automatic Full-Stage Cinema View on plain tracks, small Exit Full Stage button, dedicated Big ▶ PLAY & Big ⏸ PAUSE buttons, Sound Check & Lobby Music.',
    durationLabel: '1:27',
    fileName: '07_rehearsal_concert_mode.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}07_rehearsal_concert_mode.mp4`,
  },
  {
    id: '08_usb_transfer_sync_updates',
    number: 8,
    rev: 2,
    title: 'USB Delivery, Mom’s Laptop, Cloud Sync, Settings & About',
    summary: 'Whole-Project Build DAG & My Programs status badges, Deliver / USB Smart Guard, dated folders & safe erase, Single Concert File (.zip) for Mom’s laptop, offline Video Tutorials library, Tooltips toggle, Cloud Sync, About releases & 1-click Updates.',
    durationLabel: '1:36',
    fileName: '08_usb_transfer_sync_updates.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}08_usb_transfer_sync_updates.mp4`,
  },
] as const;

// ------------------------------------------------------------------ Concert Display Card Themes

export interface CardThemeSpec {
  id: CardThemeId;
  name: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  border: string;
}

export const CARD_THEMES: readonly CardThemeSpec[] = [
  {
    id: 'navy',
    name: 'Royal Navy & Gold',
    bg: 'linear-gradient(135deg, #10203a 0%, #1d3557 55%, #0e1a2e 100%)',
    surface: 'rgba(255, 250, 238, 0.08)',
    ink: '#fdf7ea',
    muted: '#d5c7a9',
    accent: '#e3b863',
    border: 'rgba(227, 184, 99, 0.45)',
  },
  {
    id: 'burgundy',
    name: 'Warm Velvet Burgundy',
    bg: 'linear-gradient(135deg, #3a0f1c 0%, #631d2e 55%, #2b0a14 100%)',
    surface: 'rgba(255, 245, 235, 0.08)',
    ink: '#fff7ee',
    muted: '#e6c9be',
    accent: '#e8c07d',
    border: 'rgba(232, 192, 125, 0.45)',
  },
  {
    id: 'cream',
    name: 'Classic Cream & Oak',
    bg: 'linear-gradient(135deg, #fbf4e4 0%, #f3e6cc 100%)',
    surface: 'rgba(92, 58, 33, 0.06)',
    ink: '#261a12',
    muted: '#5d4736',
    accent: '#8c3b2b',
    border: 'rgba(139, 98, 60, 0.4)',
  },
  {
    id: 'emerald',
    name: 'Emerald Hall',
    bg: 'linear-gradient(135deg, #0d2b22 0%, #1a4a3a 55%, #0a2019 100%)',
    surface: 'rgba(246, 255, 250, 0.08)',
    ink: '#f5fbf7',
    muted: '#c2ded0',
    accent: '#dfc174',
    border: 'rgba(223, 193, 116, 0.42)',
  },
  {
    id: 'amber',
    name: 'Sunset Amber',
    bg: 'linear-gradient(135deg, #3c210e 0%, #6b3b18 55%, #2b1608 100%)',
    surface: 'rgba(255, 248, 235, 0.09)',
    ink: '#fff8ec',
    muted: '#ecd3b0',
    accent: '#f5bd5b',
    border: 'rgba(245, 189, 91, 0.45)',
  },
  {
    id: 'plum',
    name: 'Deep Nocturne Plum',
    bg: 'linear-gradient(135deg, #241335 0%, #3f215c 55%, #190d26 100%)',
    surface: 'rgba(255, 246, 255, 0.08)',
    ink: '#fcf6ff',
    muted: '#d8c5e8',
    accent: '#e6a8b8',
    border: 'rgba(230, 168, 184, 0.45)',
  },
] as const;

export const cardThemeById = (id: CardThemeId): CardThemeSpec =>
  CARD_THEMES.find((t) => t.id === id) || CARD_THEMES[0];

// ------------------------------------------------------------------ Desktop English-Only Voice Catalog

export const DESKTOP_ACCENT_WARMTHS: Array<[string, string]> = [
  ['0.10', 'Barely there (10%)'],
  ['0.16', 'Ultra-subtle Studio (16% · Recommended)'],
  ['0.35', 'Warm Indian (35%)'],
  ['0.60', 'Expressive Indian (60%)'],
];

export const DESKTOP_PACE_MIN = 0.50;
export const DESKTOP_PACE_MAX = 1.25;
export const DESKTOP_PACE_STEP = 0.01;
export const DESKTOP_PACE_PRESETS: ReadonlyArray<readonly [number, string]> = [
  [0.50, 'Half Speed (0.50×)'],
  [0.75, 'Slow (0.75×)'],
  [0.85, '0.85×'],
  [0.92, '0.92×'],
  [0.96, 'Calm Concert (0.96×)'],
  [1.0, '1.00×'],
  [1.08, '1.08×'],
  [1.15, '1.15×'],
];

/** Clamps a speaking pace multiplier into [0.50, 1.25] rounded to 0.01× precision. */
export function clampPaceSpeed(val: number): number {
  const n = Number.isFinite(val) ? val : 0.96;
  const clamped = Math.max(DESKTOP_PACE_MIN, Math.min(DESKTOP_PACE_MAX, n));
  return Math.round(clamped * 100) / 100;
}

/** Returns the exact preset option value (e.g. "0.96") if speed matches a preset, else "" (blank custom entry). */
export function matchPacePresetValue(speed: number): string {
  const sp = clampPaceSpeed(speed);
  for (const [preset] of DESKTOP_PACE_PRESETS) {
    if (Math.abs(sp - preset) < 0.005) return preset.toFixed(2);
  }
  return '';
}

const HF_PIPER_BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main';
const HF_SPICOR_BASE = 'https://huggingface.co/navgurukul-ai-labs/text-to-speech-en-IN-piper/resolve/main';

export const DESKTOP_VOICE_CATALOG: readonly DesktopVoiceEntry[] = [
  // ---- Starter Ultra-Thin Indian English Studio (included with Core Kokoro, 15-16% blend) ----
  {
    id: 'in_ananya',
    label: 'Ananya — Studio Female (Ultra-subtle Indian)',
    group: 'Polished Neutral-Indian English (Starter)',
    accentNote: 'Crisp, ultra-polished neutral studio tone (like Google studio)',
    engine: 'kokoro',
    lang: 'b',
    speaker: 0,
    starter: true,
    blend: { base: 'bf_emma', accent: 'hf_alpha', weight: 0.16 },
    kokoroFiles: ['bf_emma', 'hf_alpha'],
    mb: 1,
  },
  {
    id: 'in_meera',
    label: 'Meera — Warm Studio Female (Ultra-subtle Indian)',
    group: 'Polished Neutral-Indian English (Starter)',
    accentNote: 'Warm broadcast female with whisper-thin Indian cadence',
    engine: 'kokoro',
    lang: 'a',
    speaker: 0,
    starter: true,
    blend: { base: 'af_heart', accent: 'hf_beta', weight: 0.16 },
    kokoroFiles: ['af_heart', 'hf_beta'],
    mb: 1,
  },
  {
    id: 'in_kavya',
    label: 'Kavya — Refined Female (Ultra-subtle Indian)',
    group: 'Polished Neutral-Indian English (Starter)',
    accentNote: 'Gentle, refined British-Indian studio voice',
    engine: 'kokoro',
    lang: 'b',
    speaker: 0,
    starter: true,
    blend: { base: 'bf_alice', accent: 'hf_alpha', weight: 0.15 },
    kokoroFiles: ['bf_alice', 'hf_alpha'],
    mb: 1,
  },
  {
    id: 'in_vikram',
    label: 'Vikram — Studio Male (Ultra-subtle Indian)',
    group: 'Polished Neutral-Indian English (Starter)',
    accentNote: 'Clear, authoritative concert announcer tone',
    engine: 'kokoro',
    lang: 'b',
    speaker: 0,
    starter: true,
    blend: { base: 'bm_george', accent: 'hm_omega', weight: 0.16 },
    kokoroFiles: ['bm_george', 'hm_omega'],
    mb: 1,
  },
  {
    id: 'in_rohan',
    label: 'Rohan — Smooth Studio Male (Ultra-subtle Indian)',
    group: 'Polished Neutral-Indian English (Starter)',
    accentNote: 'Smooth modern studio male with minimal accent',
    engine: 'kokoro',
    lang: 'a',
    speaker: 0,
    starter: true,
    blend: { base: 'am_michael', accent: 'hm_psi', weight: 0.16 },
    kokoroFiles: ['am_michael', 'hm_psi'],
    mb: 1,
  },
  {
    id: 'in_arjun',
    label: 'Arjun — Deep Studio Male (Ultra-subtle Indian)',
    group: 'Polished Neutral-Indian English (Starter)',
    accentNote: 'Warm, deep concert-hall host male voice',
    engine: 'kokoro',
    lang: 'b',
    speaker: 0,
    starter: true,
    blend: { base: 'bm_lewis', accent: 'hm_omega', weight: 0.15 },
    kokoroFiles: ['bm_lewis', 'hm_omega'],
    mb: 1,
  },

  // ---- Starter British & US Studio (included with Core Kokoro) ----
  { id: 'bf_emma', label: 'Emma — British Studio Female', group: 'British English (Starter)', accentNote: 'Clear BBC-style British female', engine: 'kokoro', lang: 'b', speaker: 0, starter: true, kokoroFiles: ['bf_emma'], mb: 0.5 },
  { id: 'bf_isabella', label: 'Isabella — Warm British Female', group: 'British English (Starter)', accentNote: 'Soft, graceful British female', engine: 'kokoro', lang: 'b', speaker: 0, starter: true, kokoroFiles: ['bf_isabella'], mb: 0.5 },
  { id: 'bm_george', label: 'George — British Studio Male', group: 'British English (Starter)', accentNote: 'Classic British concert narrator', engine: 'kokoro', lang: 'b', speaker: 0, starter: true, kokoroFiles: ['bm_george'], mb: 0.5 },
  { id: 'bm_fable', label: 'Fable — Expressive British Male', group: 'British English (Starter)', accentNote: 'Storytelling British male', engine: 'kokoro', lang: 'b', speaker: 0, starter: true, kokoroFiles: ['bm_fable'], mb: 0.5 },
  { id: 'af_heart', label: 'Heart — Warm US Female', group: 'US English (Starter)', accentNote: 'Natural warm American female', engine: 'kokoro', lang: 'a', speaker: 0, starter: true, kokoroFiles: ['af_heart'], mb: 0.5 },
  { id: 'af_bella', label: 'Bella — Clear US Female', group: 'US English (Starter)', accentNote: 'Bright, clear American female', engine: 'kokoro', lang: 'a', speaker: 0, starter: true, kokoroFiles: ['af_bella'], mb: 0.5 },
  { id: 'am_michael', label: 'Michael — Clear US Male', group: 'US English (Starter)', accentNote: 'Polished American male', engine: 'kokoro', lang: 'a', speaker: 0, starter: true, kokoroFiles: ['am_michael'], mb: 0.5 },

  // ---- On-Demand Fast Extra Studio Kokoro Voices (0.5 MB each!) ----
  { id: 'bf_alice', label: 'Alice — Refined British Female', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Crisp British announcer', engine: 'kokoro', lang: 'b', speaker: 0, kokoroFiles: ['bf_alice'], mb: 0.5 },
  { id: 'bf_lily', label: 'Lily — Gentle British Female', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Soft British narrator', engine: 'kokoro', lang: 'b', speaker: 0, kokoroFiles: ['bf_lily'], mb: 0.5 },
  { id: 'bm_daniel', label: 'Daniel — Crisp British Male', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Formal radio British male', engine: 'kokoro', lang: 'b', speaker: 0, kokoroFiles: ['bm_daniel'], mb: 0.5 },
  { id: 'bm_lewis', label: 'Lewis — Deep British Male', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Rich deep British male', engine: 'kokoro', lang: 'b', speaker: 0, kokoroFiles: ['bm_lewis'], mb: 0.5 },
  { id: 'af_aoede', label: 'Aoede — Expressive US Female', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Warm musical narrator female', engine: 'kokoro', lang: 'a', speaker: 0, kokoroFiles: ['af_aoede'], mb: 0.5 },
  { id: 'af_nova', label: 'Nova — Smooth US Female', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Modern smooth female', engine: 'kokoro', lang: 'a', speaker: 0, kokoroFiles: ['af_nova'], mb: 0.5 },
  { id: 'af_sky', label: 'Sky — Friendly US Female', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Light conversational female', engine: 'kokoro', lang: 'a', speaker: 0, kokoroFiles: ['af_sky'], mb: 0.5 },
  { id: 'am_adam', label: 'Adam — Deep US Male', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Deep steady documentary male', engine: 'kokoro', lang: 'a', speaker: 0, kokoroFiles: ['am_adam'], mb: 0.5 },
  { id: 'am_echo', label: 'Echo — Calm US Male', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Relaxed studio male', engine: 'kokoro', lang: 'a', speaker: 0, kokoroFiles: ['am_echo'], mb: 0.5 },
  { id: 'am_onyx', label: 'Onyx — Rich Baritone US Male', group: 'Extra Studio Voices (Fast 0.5 MB)', accentNote: 'Resonant evening-concert male', engine: 'kokoro', lang: 'a', speaker: 0, kokoroFiles: ['am_onyx'], mb: 0.5 },

  // ---- On-Demand Curated English-Only Hugging Face Piper Packs ----
  {
    id: 'piper_en_gb_cori',
    label: 'Cori — British Broadcast High (Female)',
    group: 'British & UK Accents (On-Demand)',
    accentNote: 'High-definition warm British broadcast narrator',
    engine: 'piper',
    lang: 'b',
    speaker: 0,
    piper: {
      key: 'en_GB-cori-high',
      modelUrl: `${HF_PIPER_BASE}/en/en_GB/cori/high/en_GB-cori-high.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_GB/cori/high/en_GB-cori-high.onnx.json`,
    },
    mb: 109,
  },
  {
    id: 'piper_en_gb_alan',
    label: 'Alan — Clear British Male',
    group: 'British & UK Accents (On-Demand)',
    accentNote: 'Articulate British male voice',
    engine: 'piper',
    lang: 'b',
    speaker: 0,
    piper: {
      key: 'en_GB-alan-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_GB/alan/medium/en_GB-alan-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_GB/alan/medium/en_GB-alan-medium.onnx.json`,
    },
    mb: 60,
  },
  {
    id: 'piper_en_gb_north',
    label: 'Northern English — Warm Male',
    group: 'British & UK Accents (On-Demand)',
    accentNote: 'Friendly Northern English male accent',
    engine: 'piper',
    lang: 'b',
    speaker: 0,
    piper: {
      key: 'en_GB-northern_english_male-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_GB/northern_english_male/medium/en_GB-northern_english_male-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_GB/northern_english_male/medium/en_GB-northern_english_male-medium.onnx.json`,
    },
    mb: 60,
  },
  {
    id: 'piper_en_gb_alba',
    label: 'Alba — Scottish English Female',
    group: 'Scottish & Irish-Lilt English (On-Demand)',
    accentNote: 'Pleasant Scottish English female narrator',
    engine: 'piper',
    lang: 'b',
    speaker: 0,
    piper: {
      key: 'en_GB-alba-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_GB/alba/medium/en_GB-alba-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_GB/alba/medium/en_GB-alba-medium.onnx.json`,
    },
    mb: 60,
  },
  {
    id: 'piper_en_gb_jenny',
    label: 'Jenny — Gentle Irish-British Female',
    group: 'Scottish & Irish-Lilt English (On-Demand)',
    accentNote: 'Soft Irish-British female accent',
    engine: 'piper',
    lang: 'b',
    speaker: 0,
    piper: {
      key: 'en_GB-jenny_dioco-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium.onnx.json`,
    },
    mb: 60,
  },
  {
    id: 'piper_en_us_lessac',
    label: 'Lessac — US Studio Narrator High (Female)',
    group: 'US Broadcast Narrators (On-Demand)',
    accentNote: 'Crystal-clear studio audiobook female',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_US-lessac-high',
      modelUrl: `${HF_PIPER_BASE}/en/en_US/lessac/high/en_US-lessac-high.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_US/lessac/high/en_US-lessac-high.onnx.json`,
    },
    mb: 109,
  },
  {
    id: 'piper_en_us_ryan',
    label: 'Ryan — Deep Radio Narrator High (Male)',
    group: 'US Broadcast Narrators (On-Demand)',
    accentNote: 'Warm, resonant concert narrator male',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_US-ryan-high',
      modelUrl: `${HF_PIPER_BASE}/en/en_US/ryan/high/en_US-ryan-high.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_US/ryan/high/en_US-ryan-high.onnx.json`,
    },
    mb: 115,
  },
  {
    id: 'piper_en_us_kristin',
    label: 'Kristin — Friendly US Female',
    group: 'US Broadcast Narrators (On-Demand)',
    accentNote: 'Clear everyday American female',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_US-kristin-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_US/kristin/medium/en_US-kristin-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_US/kristin/medium/en_US-kristin-medium.onnx.json`,
    },
    mb: 61,
  },
  {
    id: 'piper_en_us_joe',
    label: 'Joe — Calm US Male',
    group: 'US Broadcast Narrators (On-Demand)',
    accentNote: 'Steady, unhurried American male',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_US-joe-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_US/joe/medium/en_US-joe-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_US/joe/medium/en_US-joe-medium.onnx.json`,
    },
    mb: 60,
  },
  {
    id: 'piper_en_us_bryce',
    label: 'Bryce — Crisp US Male',
    group: 'US Broadcast Narrators (On-Demand)',
    accentNote: 'Clear presenter American male',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_US-bryce-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_US/bryce/medium/en_US-bryce-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_US/bryce/medium/en_US-bryce-medium.onnx.json`,
    },
    mb: 61,
  },
  {
    id: 'piper_en_us_hfc_female',
    label: 'HFC Female — Natural Studio US',
    group: 'US Broadcast Narrators (On-Demand)',
    accentNote: 'Clean studio American female',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_US-hfc_female-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_US/hfc_female/medium/en_US-hfc_female-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_US/hfc_female/medium/en_US-hfc_female-medium.onnx.json`,
    },
    mb: 60,
  },
  {
    id: 'piper_en_us_hfc_male',
    label: 'HFC Male — Natural Studio US',
    group: 'US Broadcast Narrators (On-Demand)',
    accentNote: 'Clean studio American male',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_US-hfc_male-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_US/hfc_male/medium/en_US-hfc_male-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_US/hfc_male/medium/en_US-hfc_male-medium.onnx.json`,
    },
    mb: 60,
  },
  {
    id: 'in_kusal_hf',
    label: 'Kusal — Gentle South Asian Male',
    group: 'Gentle South Asian English (On-Demand)',
    accentNote: 'Polite, soft South Asian English male',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_US-kusal-medium',
      modelUrl: `${HF_PIPER_BASE}/en/en_US/kusal/medium/en_US-kusal-medium.onnx`,
      configUrl: `${HF_PIPER_BASE}/en/en_US/kusal/medium/en_US-kusal-medium.onnx.json`,
    },
    mb: 60,
  },
  {
    id: 'in_spicor_hf',
    label: 'SPICOR — Indian English Female',
    group: 'Gentle South Asian English (On-Demand)',
    accentNote: 'Clear Indian English female narrator',
    engine: 'piper',
    lang: 'a',
    speaker: 0,
    piper: {
      key: 'en_IN-spicor-medium',
      modelUrl: `${HF_SPICOR_BASE}/en_IN-dataset%3Dspicor-english-base%3Dljspeech-epochs%3D1089.onnx`,
      configUrl: `${HF_SPICOR_BASE}/en_IN-dataset%3Dspicor-english-base%3Dljspeech-epochs%3D1089.onnx.json`,
    },
    mb: 62,
  },
];

export const desktopVoiceById = (id: string): DesktopVoiceEntry | undefined =>
  DESKTOP_VOICE_CATALOG.find((v) => v.id === id);

// ------------------------------------------------------------------ Default Pronunciation Helper

export const DEFAULT_PRONUNCIATION_RULES: readonly PronunciationRule[] = [
  { id: 'pr_op', find: 'Op.', speakAs: 'Opus', enabled: true },
  { id: 'pr_no', find: 'No.', speakAs: 'Number', enabled: true },
  { id: 'pr_mov', find: 'Mov.', speakAs: 'Movement', enabled: true },
  { id: 'pr_sym', find: 'Sym.', speakAs: 'Symphony', enabled: true },
  { id: 'pr_bwv', find: 'BWV', speakAs: 'B W V', enabled: true },
  { id: 'pr_chopin', find: 'Chopin', speakAs: 'Show-pan', enabled: true },
  { id: 'pr_debussy', find: 'Debussy', speakAs: 'Deh-byoo-see', enabled: true },
  { id: 'pr_dvorak', find: 'Dvořák', speakAs: 'Dvor-zhak', enabled: true },
  { id: 'pr_dvorak2', find: 'Dvorak', speakAs: 'Dvor-zhak', enabled: true },
  { id: 'pr_tchaikovsky', find: 'Tchaikovsky', speakAs: 'Chai-kov-skee', enabled: true },
  { id: 'pr_rach', find: 'Rachmaninoff', speakAs: 'Rock-mah-nee-noff', enabled: true },
  { id: 'pr_puccini', find: 'Puccini', speakAs: 'Poo-chee-nee', enabled: true },
  { id: 'pr_haydn', find: 'Haydn', speakAs: 'High-den', enabled: true },
  { id: 'pr_wagner', find: 'Wagner', speakAs: 'Vahg-ner', enabled: true },
  { id: 'pr_raga', find: 'Raga', speakAs: 'Raaga', enabled: true },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Applies user pronunciation rules to narration text before TTS synthesis while preserving
 * `[[pause:N]]` tokens and never altering the printed Program Notes text.
 */
export function applyPronunciationRules(
  narration: string,
  rules: readonly PronunciationRule[],
  enabled = true,
): string {
  if (!enabled || !narration || !rules.length) return narration;
  // Split around [[pause:N]] tokens so we never touch pause syntax
  const parts = narration.split(/(\[\[pause:\d+(?:\.\d+)?\]\])/gi);
  const active = rules.filter((r) => r.enabled && r.find.trim() && r.speakAs.trim());
  if (!active.length) return narration;
  return parts
    .map((part) => {
      if (/^\[\[pause:/i.test(part)) return part;
      let out = part;
      for (const r of active) {
        const needle = r.find.trim();
        const trailingPunct = /[.,;:!?]$/.test(needle);
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(needle)}${trailingPunct ? '' : '(?![\\p{L}\\p{N}])'}`, 'giu');
        out = out.replace(re, r.speakAs.trim());
      }
      return out;
    })
    .join('');
}

// ------------------------------------------------------------------ Default Settings & Helpers

export function defaultDesktopSettings(defaultProjectsDir = ''): DesktopSettings {
  return {
    projectsDir: defaultProjectsDir,
    extraProjectDirs: [],
    folderNaming: 'date-name',
    lastProjectDir: '',
    simpleMode: true,
    theme: 'light',
    textScale: 'normal',
    showTooltips: true,
    defaultVoiceId: 'in_ananya',
    defaultAccentWarmth: 0.16,
    defaultSpeed: 0.96,
    defaultPauseSeconds: 5,
    defaultVideoResolution: '720',
    defaultEvenVolume: true,
    defaultFadeInOut: true,
    defaultTransition: 'crossfade',
    defaultTargetDurationMin: 0,
    defaultPresenterName: '',
    defaultVenue: '',
    defaultPaperSize: 'A4',
    defaultHandoutLayout: 'standard',
    defaultUsbIncludeM3u: false,
    defaultUsbIncludeOrderTxt: false,
    defaultUsbIncludeHandoutPdf: false,
    defaultUsbIncludeCuePdf: false,
    defaultConcertWaitBetween: false,
    lobbyMusicPath: '',
    nextProgramTeaser: '',
    ytCookiesBrowser: 'none',
    autoUpdateYtDlp: true,
    gdriveAutoSync: true,
    gdriveIncludeClipCache: false,
    pronunciationEnabled: true,
    pronunciationRules: DEFAULT_PRONUNCIATION_RULES.map((r) => ({ ...r })),
    sampleOfferDismissed: false,
  };
}

export function defaultProgramNotes(presenterName = '', paperSize: PaperSize = 'A4', layout: HandoutLayout = 'standard'): ProgramNotesData {
  return {
    subtitle: '',
    presenterName,
    bodyHtml: '<p>Welcome to our music gathering. Write or paste your program notes, composer stories, and photos here—or click <strong>Upload Word File (.docx)</strong> above.</p>',
    includeOrderOfProgram: true,
    includeSegmentNotes: true,
    paperSize,
    layout,
  };
}

export function defaultAttendanceData(): AttendanceData {
  return {
    customHeaderLines: '',
    summaryLines: '',
    printMode: 'confirmed-plus-blanks',
    extraBlankRows: 8,
    blankSheetRows: 30,
    guests: [],
  };
}

export function computeAttendanceCounts(guests: readonly AttendanceGuest[]) {
  let comingNames = 0, comingSeats = 0, maybeSeats = 0, notComing = 0, awaiting = 0, attendedSeats = 0;
  for (const g of guests) {
    const seats = Math.max(1, Math.min(20, Math.round(Number(g.seats) || 1)));
    if (g.status === 'coming') { comingNames++; comingSeats += seats; }
    else if (g.status === 'maybe') maybeSeats += seats;
    else if (g.status === 'not-coming') notComing++;
    else awaiting++;
    if (g.attended) attendedSeats += seats;
  }
  const suggestedCopies = comingSeats > 0 ? Math.max(comingSeats + 4, Math.ceil((comingSeats * 1.12) / 5) * 5) : 25;
  return { comingNames, comingSeats, maybeSeats, notComing, awaiting, attendedSeats, totalNames: guests.length, suggestedCopies };
}

/** Parses pasted WhatsApp lines or comma/newline lists into clean AttendanceGuest rows. */
export function parseQuickPasteGuests(rawText: string, defaultStatus: GuestStatus = 'coming'): AttendanceGuest[] {
  const out: AttendanceGuest[] = [];
  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    if (!line) continue;
    // Strip leading WhatsApp timestamps like "[10:15 am, 23/12/2026] Name: I'm coming" or "1. Name"
    line = line.replace(/^\[[^\]]+\]\s*/, '').replace(/^\d+[.)]\s*/, '').replace(/^[-•*]\s*/, '').trim();
    if (!line) continue;

    let status: GuestStatus = defaultStatus;
    let note = '';
    const colonIdx = line.indexOf(':');
    if (colonIdx > 1 && colonIdx < 48) {
      const msg = line.slice(colonIdx + 1).trim();
      line = line.slice(0, colonIdx).trim();
      if (/\b(not coming|can'?t|cannot|won'?t|sorry|unable|skip|miss)\b/i.test(msg)) status = 'not-coming';
      else if (/\b(maybe|tentative|not sure|try)\b/i.test(msg)) status = 'maybe';
      else if (/\b(coming|yes|in|attending|join|count me|will be there)\b/i.test(msg)) status = 'coming';
      if (msg.length <= 60) note = msg;
    }

    // Detect "+1".." +9" guest count BEFORE phone extraction (so "+1 98200 12345" isn't misread as a country code, while "+91 98200 12345" stays a phone number!)
    let seats = 1;
    const plusMatch = line.match(/(?<![\d-])\+\s*([1-9])(?=\s|$|,)/) || note.match(/(?<![\d-])\+\s*([1-9])(?=\s|$|,)/);
    if (plusMatch) {
      seats = 1 + Math.min(9, Number(plusMatch[1]));
      line = line.replace(/(?<![\d-])\+\s*[1-9](?=\s|$|,)/, '').trim();
    } else if (/\b((?:and|with)\s+(?:my\s+)?(?:wife|husband|spouse|partner|guest)|couple|2\s*seats?)\b/i.test(`${line} ${note}`)) {
      seats = 2;
    }

    // Extract optional phone number (7-15 digits with spaces/dashes/+)
    let mobile = '';
    const phoneMatch = line.match(/(\+?\d[\d\s-]{6,16}\d)/);
    if (phoneMatch) {
      mobile = phoneMatch[1].replace(/\s+/g, ' ').trim();
      line = line.replace(phoneMatch[0], ' ').replace(/[,-]\s*$/, '').trim();
    }

    const cleanName = line.replace(/[,;–—-]+$/g, '').trim();
    if (!cleanName) continue;
    out.push({
      id: `g_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName.slice(0, 70),
      mobile: mobile.slice(0, 24),
      status,
      seats,
      note: note.slice(0, 80),
      attended: false,
    });
  }
  return out;
}

/** Formats a friendly, ready-to-paste WhatsApp announcement or reminder message. */
export function formatWhatsAppMessage(
  project: Pick<ProgramProject, 'title' | 'eventDate' | 'eventTime' | 'venue' | 'notes' | 'attendance'>,
  kind: 'invite' | 'reminder',
): string {
  const lines: string[] = [];
  if (kind === 'invite') {
    lines.push(`*${project.title || 'Music Appreciation Program'}*`);
    if (project.notes?.subtitle?.trim()) lines.push(`_${project.notes.subtitle.trim()}_`);
    lines.push('');
    if (project.eventDate) {
      const when = project.eventTime ? `${formatFriendlyDate(project.eventDate)} at ${project.eventTime}` : formatFriendlyDate(project.eventDate);
      lines.push(`Date & Time: ${when}`);
    }
    if (project.venue?.trim()) lines.push(`Venue: ${project.venue.trim()}`);
    if (project.notes?.presenterName?.trim()) lines.push(`Presented by: ${project.notes.presenterName.trim()}`);
    if (project.attendance?.summaryLines?.trim()) {
      lines.push('');
      lines.push(project.attendance.summaryLines.trim());
    }
    lines.push('');
    lines.push('Please reply here to let me know if you will be joining us (and if bringing a guest). Looking forward to seeing you!');
  } else {
    lines.push(`Gentle reminder for *${project.title || 'our Music Program'}*!`);
    if (project.eventDate) {
      const when = project.eventTime ? `${formatFriendlyDate(project.eventDate)} at ${project.eventTime}` : formatFriendlyDate(project.eventDate);
      lines.push(`When: ${when}`);
    }
    if (project.venue?.trim()) lines.push(`Where: ${project.venue.trim()}`);
    const awaiting = (project.attendance?.guests || []).filter((g) => g.status === 'awaiting' || g.status === 'maybe');
    if (awaiting.length > 0) {
      lines.push('');
      lines.push('If you have not confirmed yet, please reply with a quick "Yes" so we can print enough Program Notes and keep chairs ready!');
    } else {
      lines.push('');
      lines.push('We look forward to welcoming everyone soon!');
    }
  }
  return lines.join('\n');
}

/** Minimal post-concert WhatsApp listening list: Concert Title + numbered pieces & clickable YouTube links ONLY. */
export function formatWhatsAppListeningLinks(
  project: Pick<ProgramProject, 'title' | 'items'>,
): string {
  const lines: string[] = [];
  lines.push(`*${project.title || 'Music Program'}*`);
  let num = 0;
  for (const it of project.items || []) {
    if (it.kind === 'pause' || it.kind === 'stop' || it.kind === 'slide') continue;
    const urls = (it.clips || [])
      .map((c) => (c.url || '').trim())
      .filter((u, idx, arr) => /^https?:\/\//i.test(u) && arr.indexOf(u) === idx);
    // Include YouTube music pieces (skip spoken-only announcements without links)
    if (!urls.length) continue;
    num++;
    lines.push('');
    lines.push(`${num}. ${it.title}${it.artist ? ` — ${it.artist}` : ''}`);
    for (const u of urls) lines.push(u);
  }
  return lines.join('\n');
}

export function formatFriendlyDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ------------------------------------------------------------------ YouTube Chapters Parser (Formal + Description Fallback)

function parseChapterClock(raw: string): number {
  const parts = raw.trim().split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return NaN;
  if (parts.length === 2) return parts[1] < 60 ? parts[0] * 60 + parts[1] : NaN;
  if (parts.length === 3) return parts[1] < 60 && parts[2] < 60 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : NaN;
  return NaN;
}

/**
 * Extracts YouTube chapters either from yt-dlp's formal `chapters` array OR by parsing classic
 * timestamp lines (`0:00 Movement I`, `07:14 - Movement II`, `1:02:05 Finale`, `1. Overture 0:00`)
 * from the video description when formal chapters are absent. Returns at least 2 valid sections, or empty.
 */
export function extractYouTubeChapters(
  rawChapters: unknown,
  description: string | undefined,
  totalDurationSec = 0,
): { chapters: YtChapterEntry[]; source?: 'youtube' | 'description' } {
  const dur = Math.max(0, Math.round(Number(totalDurationSec) || 0));

  // 1. Formal YouTube chapters from yt-dlp JSON
  if (Array.isArray(rawChapters) && rawChapters.length >= 2) {
    const clean: YtChapterEntry[] = [];
    for (let i = 0; i < rawChapters.length; i++) {
      const c: any = rawChapters[i];
      const st = Math.max(0, Math.round(Number(c?.start_time ?? c?.startSec ?? NaN)));
      let en = Math.round(Number(c?.end_time ?? c?.endSec ?? NaN));
      const title = String(c?.title || '').trim();
      if (!Number.isFinite(st)) continue;
      if (!Number.isFinite(en) || en <= st) {
        const nextSt = i + 1 < rawChapters.length ? Math.round(Number((rawChapters[i + 1] as any)?.start_time ?? NaN)) : dur;
        en = Number.isFinite(nextSt) && nextSt > st ? nextSt : st + 60;
      }
      clean.push({
        title: (title || `Section ${clean.length + 1}`).slice(0, 90),
        startSec: st,
        endSec: en,
      });
    }
    if (clean.length >= 2) return { chapters: clean, source: 'youtube' };
  }

  // 2. Fallback: parse timestamp lines from video description
  const text = String(description || '');
  if (!text.trim()) return { chapters: [] };
  const rawFound: Array<{ startSec: number; endSec?: number; title: string }> = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.length > 220) continue;

    // Pattern A: explicit range at start e.g. "0:00 - 4:15 I. Allegro" or "0:00–4:15 Movement I"
    const mRange = /^[[(]?(\d{1,2}:\d{2}(?::\d{2})?)[)\]]?\s*[-–—~]\s*[[(]?(\d{1,2}:\d{2}(?::\d{2})?)[)\]]?\s*[-–—:|.)]?\s*(.+)$/.exec(line);
    if (mRange) {
      const st = parseChapterClock(mRange[1]);
      const en = parseChapterClock(mRange[2]);
      const title = mRange[3].replace(/^[-–—:|•·\s]+/, '').trim();
      if (Number.isFinite(st) && Number.isFinite(en) && en > st && title.length >= 2) {
        rawFound.push({ startSec: Math.round(st), endSec: Math.round(en), title: title.slice(0, 90) });
        continue;
      }
    }

    // Pattern B: leading timestamp e.g. "0:00 Movement I" or "1. 07:14 - Andante" or "(1:02:05) Finale"
    const mLead = /^(?:\d+[.)]\s*)?[[(]?(\d{1,2}:\d{2}(?::\d{2})?)[)\]]?\s*[-–—:|.)]?\s+(.+)$/.exec(line);
    if (mLead) {
      const st = parseChapterClock(mLead[1]);
      const title = mLead[2].replace(/^[-–—:|•·\s]+/, '').trim();
      if (Number.isFinite(st) && title.length >= 2 && !/^https?:\/\//i.test(title)) {
        rawFound.push({ startSec: Math.round(st), title: title.slice(0, 90) });
        continue;
      }
    }

    // Pattern C: trailing timestamp e.g. "1. Moonlight Sonata - 0:00" or "Scherzo (12:30)"
    const mTrail = /^(.+?)\s*[-–—|]?\s*[[(]?(\d{1,2}:\d{2}(?::\d{2})?)[)\]]?$/.exec(line);
    if (mTrail) {
      const st = parseChapterClock(mTrail[2]);
      const title = mTrail[1].replace(/^\d+[.)]\s*/, '').replace(/[-–—:|•·\s]+$/, '').trim();
      if (Number.isFinite(st) && title.length >= 2 && !/^https?:\/\//i.test(title)) {
        rawFound.push({ startSec: Math.round(st), title: title.slice(0, 90) });
      }
    }
  }

  if (rawFound.length < 2) return { chapters: [] };

  // Sort strictly ascending & deduplicate identical start times
  rawFound.sort((a, b) => a.startSec - b.startSec);
  const dedup: typeof rawFound = [];
  for (const r of rawFound) {
    if (dur > 0 && r.startSec >= dur) continue;
    if (dedup.length && dedup[dedup.length - 1].startSec === r.startSec) continue;
    dedup.push(r);
  }
  if (dedup.length < 2) return { chapters: [] };

  const out: YtChapterEntry[] = dedup.map((r, i) => {
    const nextStart = i + 1 < dedup.length ? dedup[i + 1].startSec : dur;
    let endSec = r.endSec && r.endSec > r.startSec ? r.endSec : nextStart;
    if (!endSec || endSec <= r.startSec) endSec = r.startSec + 60;
    if (dur > 0 && endSec > dur) endSec = dur;
    return { title: r.title, startSec: r.startSec, endSec };
  });
  return out.length >= 2 ? { chapters: out, source: 'description' } : { chapters: [] };
}

// ------------------------------------------------------------------ Two-Stage Makefile Input-Fingerprint DAG

function fnv1aDualHex(str: string): string {
  // Deterministic 64-bit dual-lane FNV-1a digest (16 hex chars, zero crypto dependency, identical in Main/Renderer/Unit)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export interface SegmentDagOpts {
  pronunciationEnabled?: boolean;
  pronunciationRules?: readonly PronunciationRule[];
  /** Non-empty token when a freshly recorded in-memory microphone take awaits Build Segment. */
  pendingMicToken?: string;
}

export interface SegmentFingerprints {
  rawHash: string;
  finalHash: string;
  hasDisplayCards: boolean;
}

export interface SegmentBuildEval {
  status: 'ready' | 'needs-build';
  needsRawBuild: boolean;
  needsCardBakeOnly: boolean;
  reason: string;
  rawHash: string;
  finalHash: string;
}

/** Computes deterministic Stage-1 (base media) & Stage-2 (final file w/ Display Cards) fingerprints for a segment. */
export function computeSegmentFingerprints(item: ProgramItem, opts: SegmentDagOpts = {}): SegmentFingerprints {
  let rawSpec: unknown;

  if (item.kind === 'pause') {
    rawSpec = { k: 'pause', sec: Number(item.pauseSeconds) || 5 };
  } else if (item.kind === 'mp3') {
    const src = item.mp3Source || 'tts';
    const polish = item.audioPolishEnabled
      ? {
          ev: Boolean(item.audioPolish?.evenVolume),
          fd: Boolean(item.audioPolish?.fadeInOut),
          sp: item.audioPolish?.soundPreset || 'none',
        }
      : null;
    if (src === 'tts') {
      const rawNarration = richHtmlToNarration(item.ttsHtml || '');
      const spoken = applyPronunciationRules(
        rawNarration,
        opts.pronunciationRules || [],
        opts.pronunciationEnabled !== false,
      );
      rawSpec = {
        k: 'mp3',
        src: 'tts',
        text: spoken,
        voice: item.voiceId || 'in_ananya',
        speed: clampPaceSpeed(item.speed || 0.96),
        warmth: Number((item.accentWarmth ?? 0.16).toFixed(3)),
        polish,
      };
    } else if (src === 'record') {
      rawSpec = {
        k: 'mp3',
        src: 'record',
        up: item.uploadedMediaFile || '',
        mic: opts.pendingMicToken || '',
        polish,
      };
    } else if (src === 'youtube') {
      rawSpec = {
        k: 'mp3',
        src: 'youtube',
        clips: (item.clips || []).map((c) => ({
          u: (c.url || '').trim(),
          m: c.mode || 'range',
          s: (c.startText || '').trim(),
          e: (c.endText || '').trim(),
          f: Number(c.firstSeconds) || 0,
        })),
        polish,
      };
    } else {
      rawSpec = {
        k: 'mp3',
        src: 'upload',
        up: item.uploadedMediaFile || '',
        polish,
      };
    }
  } else if (item.kind === 'mp4') {
    const src = item.mp4Source || 'youtube';
    const polish = item.videoPolishEnabled
      ? {
          tr: item.videoPolish?.transition || 'crossfade',
          ts: Number(item.videoPolish?.transitionSec) || 0,
          res: item.videoPolish?.resolution || '720',
          ev: Boolean(item.videoPolish?.evenVolume),
          fd: Boolean(item.videoPolish?.fadeInOut),
          sp: Number(item.videoPolish?.speed) || 1,
          lk: item.videoPolish?.look || 'none',
          t0: Number(item.videoPolish?.trimStartSec) || 0,
          t1: Number(item.videoPolish?.trimEndSec) || 0,
          rs: Boolean(item.videoPolish?.removeSilence),
          wm: item.videoPolish?.watermarkText || '',
          tc: item.videoPolish?.titleCard?.enabled ? item.videoPolish.titleCard : null,
        }
      : null;
    if (src === 'youtube') {
      rawSpec = {
        k: 'mp4',
        src: 'youtube',
        clips: (item.clips || []).map((c) => ({
          u: (c.url || '').trim(),
          m: c.mode || 'range',
          s: (c.startText || '').trim(),
          e: (c.endText || '').trim(),
          f: Number(c.firstSeconds) || 0,
        })),
        polish,
      };
    } else {
      rawSpec = {
        k: 'mp4',
        src: 'upload',
        up: item.uploadedMediaFile || '',
        polish,
      };
    }
  } else {
    rawSpec = { k: item.kind };
  }

  const rawHash = fnv1aDualHex(JSON.stringify(rawSpec));
  const cards = item.displayCards || [];
  const hasDisplayCards =
    (item.kind === 'mp3' && cards.length > 0)
    || (item.kind === 'mp4' && Boolean(item.showVideoSideCard) && cards.length > 0);

  // Stage-2 depends on Stage-1 rawHash + Display Card rendering inputs ONLY.
  // Reordering segments, Printed Booklet Notes (`programNoteHtml`), and Private Speaking Notes NEVER change finalHash!
  const cardSpec = hasDisplayCards
    ? {
        rawHash,
        side: Boolean(item.showVideoSideCard),
        adv: item.cardAdvanceMode || 'auto',
        title: (item.title || '').trim(),
        artist: (item.artist || '').trim(),
        cards: cards.map((c) => ({
          t: c.theme,
          l: c.layout,
          h: c.headline || '',
          b: c.bodyHtml || '',
          img: c.imageFile || '',
          cap: c.imageCaption || '',
          s: c.startSec ?? null,
        })),
      }
    : { rawHash, side: false, cards: 0 };

  const finalHash = fnv1aDualHex(JSON.stringify(cardSpec));
  return { rawHash, finalHash, hasDisplayCards };
}

export interface PendingSegmentSummary {
  id: string;
  serialLabel: string;
  title: string;
  fileName: string;
  reason: string;
}

export interface ProjectBuildEval {
  status: 'empty' | 'ready' | 'needs-build';
  projectHash: string;
  playableCount: number;
  readySegmentCount: number;
  pendingSegmentCount: number;
  pendingSegments: PendingSegmentSummary[];
  /** True when all playable segments are individually Ready ✓, but whole-project order, title/date/venue, or Program Notes changed since the last Build Project. */
  needsProjectFinalizeOnly: boolean;
  /** True when this project was previously delivered (USB/Folder/.zip/Movie) and changed since then. */
  changedSinceLastDelivery: boolean;
  reason: string;
}

export interface ProjectDagOpts extends SegmentDagOpts {
  /** Optional map of itemId -> pending in-memory mic take token (for live unsaved microphone takes). */
  pendingMicItemId?: string | null;
}

/**
 * Computes the deterministic whole-project Makefile DAG fingerprint (`make all` target).
 * Depends on every segment's order, serial numbering, finalHash (cascading all Stage-1 & Stage-2 inputs),
 * concert metadata (title/date/time/venue), and Program Notes / Per-Segment Printed Booklet Notes.
 * Attendance RSVP check-ins and Private Speaking Notes intentionally do NOT invalidate the project build.
 */
export function computeProjectFingerprint(project: ProgramProject, opts: ProjectDagOpts = {}): string {
  const playableTotal = project.items.filter((it) => isPlayableKind(it.kind)).length;
  const pad = Math.max(2, String(Math.max(1, playableTotal)).length);
  let serialIdx = 0;

  const orderedItems = project.items.map((it) => {
    const playable = isPlayableKind(it.kind);
    const serialLabel = playable ? String(serialIdx + 1).padStart(pad, '0') : '';
    const fileName = playable ? itemFilename(serialIdx, playableTotal, it, true) : '';
    if (playable) serialIdx++;
    const segOpts: SegmentDagOpts = {
      pronunciationEnabled: opts.pronunciationEnabled,
      pronunciationRules: opts.pronunciationRules,
      pendingMicToken: opts.pendingMicItemId && opts.pendingMicItemId === it.id ? opts.pendingMicToken : undefined,
    };
    const fp = playable ? computeSegmentFingerprints(it, segOpts) : null;
    return {
      id: it.id,
      k: it.kind,
      t: (it.title || '').trim(),
      a: (it.artist || '').trim(),
      s: serialLabel,
      f: fileName,
      fh: fp ? fp.finalHash : '',
      pn: (it.programNoteHtml || '').trim(),
    };
  });

  const n = project.notes;
  const notesSpec = {
    sub: (n?.subtitle || '').trim(),
    pres: (n?.presenterName || '').trim(),
    body: (n?.bodyHtml || '').trim(),
    cov: (n?.coverImageFile || '').trim(),
    ord: n ? n.includeOrderOfProgram !== false : true,
    exp: n ? n.includeSegmentNotes !== false : true,
    pap: n?.paperSize || 'A4',
    lay: n?.layout || 'standard',
  };

  return fnv1aDualHex(JSON.stringify({
    title: (project.title || '').trim(),
    date: (project.eventDate || '').trim(),
    time: (project.eventTime || '').trim(),
    venue: (project.venue || '').trim(),
    items: orderedItems,
    notes: notesSpec,
  }));
}

/**
 * Baselines Makefile DAG fingerprints (`builtRawHash`, `builtFinalHash`, and legacy `project.builtProjectHash`)
 * ONCE for already-built projects created before the corresponding DAG tier shipped.
 * - Pre-v1.0.13 built segments get `builtRawHash` & `builtFinalHash` seeded so the very first edit flips Ready -> Needs Rebuild.
 * - Pre-v1.0.15 already-completely-built projects (`project.builtProjectHash === undefined` with 0 pending segments) get
 *   `project.builtProjectHash` baselined once; projects with unbuilt/stale segments get `builtProjectHash = ''` so leaving
 *   a project unfinished and switching back NEVER falsely flips it ready!
 */
export function seedLegacyBuildHashes(
  project: ProgramProject,
  built: Record<string, { diskFile?: string; rawFile?: string } | undefined>,
  opts: ProjectDagOpts = {},
): boolean {
  let changed = false;
  for (const it of project.items) {
    if (!isPlayableKind(it.kind)) continue;
    if (!built?.[it.id]?.diskFile) continue;
    if (it.builtFinalHash && it.builtRawHash) continue;
    const fp = computeSegmentFingerprints(it, opts);
    if (!it.builtRawHash) it.builtRawHash = fp.rawHash;
    if (!it.builtFinalHash) it.builtFinalHash = fp.finalHash;
    changed = true;
  }

  if (project.builtProjectHash === undefined) {
    const playable = project.items.filter((it) => isPlayableKind(it.kind));
    if (playable.length > 0) {
      const allReadyOnDisk = playable.every((it) => {
        const b = built?.[it.id];
        if (!b?.diskFile) return false;
        const ev = evaluateSegmentBuildStatus(it, b, null, opts);
        return ev.status === 'ready';
      });
      project.builtProjectHash = allReadyOnDisk ? computeProjectFingerprint(project, opts) : '';
      changed = true;
    } else {
      project.builtProjectHash = '';
      changed = true;
    }
  }
  return changed;
}

/** Evaluates strict whole-project Makefile DAG status (`empty` | `ready` | `needs-build`). */
export function evaluateProjectBuildStatus(
  project: ProgramProject,
  built: Record<string, { diskFile?: string; rawFile?: string } | undefined> | undefined | null,
  rawBuilt: Record<string, { rawFile?: string } | undefined> | undefined | null,
  opts: ProjectDagOpts = {},
): ProjectBuildEval {
  const playableItems = project.items.filter((it) => isPlayableKind(it.kind));
  const playableCount = playableItems.length;
  const pad = Math.max(2, String(Math.max(1, playableCount)).length);
  const projectHash = computeProjectFingerprint(project, opts);
  const changedSinceLastDelivery = Boolean(project.lastDeliveredHash && project.lastDeliveredHash !== projectHash);

  if (playableCount === 0) {
    return {
      status: 'empty',
      projectHash,
      playableCount: 0,
      readySegmentCount: 0,
      pendingSegmentCount: 0,
      pendingSegments: [],
      needsProjectFinalizeOnly: false,
      changedSinceLastDelivery,
      reason: 'Add at least one Audio, Video, or Quiet Pause segment first',
    };
  }

  const pendingSegments: PendingSegmentSummary[] = [];
  let readySegmentCount = 0;

  playableItems.forEach((it, idx) => {
    const segOpts: SegmentDagOpts = {
      pronunciationEnabled: opts.pronunciationEnabled,
      pronunciationRules: opts.pronunciationRules,
      pendingMicToken: opts.pendingMicItemId && opts.pendingMicItemId === it.id ? opts.pendingMicToken : undefined,
    };
    const ev = evaluateSegmentBuildStatus(it, built?.[it.id], rawBuilt?.[it.id], segOpts);
    if (ev.status === 'ready') {
      readySegmentCount++;
    } else {
      pendingSegments.push({
        id: it.id,
        serialLabel: String(idx + 1).padStart(pad, '0'),
        title: it.title || `Segment ${idx + 1}`,
        fileName: itemFilename(idx, playableCount, it, true),
        reason: ev.reason,
      });
    }
  });

  const pendingSegmentCount = pendingSegments.length;
  if (pendingSegmentCount > 0) {
    return {
      status: 'needs-build',
      projectHash,
      playableCount,
      readySegmentCount,
      pendingSegmentCount,
      pendingSegments,
      needsProjectFinalizeOnly: false,
      changedSinceLastDelivery,
      reason: `${pendingSegmentCount} of ${playableCount} segment${playableCount === 1 ? '' : 's'} need${pendingSegmentCount === 1 ? 's' : ''} building — click Build Project`,
    };
  }

  // Strict Makefile `make all` target: all segments are built, now verify whole-project target hash matches!
  if (!project.builtProjectHash || project.builtProjectHash !== projectHash) {
    return {
      status: 'needs-build',
      projectHash,
      playableCount,
      readySegmentCount,
      pendingSegmentCount: 0,
      pendingSegments: [],
      needsProjectFinalizeOnly: true,
      changedSinceLastDelivery,
      reason: 'Project order, details, or Program Notes changed — click Build Project to finalize whole show',
    };
  }

  return {
    status: 'ready',
    projectHash,
    playableCount,
    readySegmentCount,
    pendingSegmentCount: 0,
    pendingSegments: [],
    needsProjectFinalizeOnly: false,
    changedSinceLastDelivery,
    reason: 'Entire project is built and up to date',
  };
}

/** Evaluates Makefile DAG status (`ready` vs `needs-build`) and whether a fast Stage-2 card-only rebuild suffices. */
export function evaluateSegmentBuildStatus(
  item: ProgramItem,
  builtInfo: { diskFile?: string; rawFile?: string } | undefined | null,
  rawInfo: { rawFile?: string } | undefined | null,
  opts: SegmentDagOpts = {},
): SegmentBuildEval {
  const { rawHash, finalHash } = computeSegmentFingerprints(item, opts);
  if (!isPlayableKind(item.kind)) {
    return { status: 'ready', needsRawBuild: false, needsCardBakeOnly: false, reason: 'No file needed', rawHash, finalHash };
  }
  const hasDiskFile = Boolean(builtInfo?.diskFile);
  if (!hasDiskFile) {
    return { status: 'needs-build', needsRawBuild: true, needsCardBakeOnly: false, reason: 'Not built yet — click Build Segment', rawHash, finalHash };
  }
  // Pending freshly recorded mic take always requires Build Segment!
  if (item.kind === 'mp3' && item.mp3Source === 'record' && opts.pendingMicToken) {
    return { status: 'needs-build', needsRawBuild: true, needsCardBakeOnly: false, reason: 'New voice recording ready — click Build Segment to save & polish', rawHash, finalHash };
  }
  // Backward compatibility: legacy already-built items without hashes stay Ready until an input changes
  if (!item.builtFinalHash) {
    return { status: 'ready', needsRawBuild: false, needsCardBakeOnly: false, reason: 'Built and up to date', rawHash, finalHash };
  }
  if (item.builtFinalHash === finalHash) {
    return { status: 'ready', needsRawBuild: false, needsCardBakeOnly: false, reason: 'Built and up to date', rawHash, finalHash };
  }
  // Stage-2 stale! Check whether Stage-1 raw output is still fresh (e.g. only Display Cards changed!)
  const hasRawOnDisk = Boolean(rawInfo?.rawFile || builtInfo?.rawFile);
  if (hasRawOnDisk && item.builtRawHash && item.builtRawHash === rawHash) {
    return {
      status: 'needs-build',
      needsRawBuild: false,
      needsCardBakeOnly: true,
      reason: 'Display Card changed — click Build Segment for a fast update without re-downloading',
      rawHash,
      finalHash,
    };
  }
  return {
    status: 'needs-build',
    needsRawBuild: true,
    needsCardBakeOnly: false,
    reason: 'Inputs changed — click Build Segment to rebuild this file',
    rawHash,
    finalHash,
  };
}

// ------------------------------------------------------------------ Desktop Bridge Contract (Preload -> Renderer)

export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: 'windows' | 'linux';
  readonly appVersion: string;
  readonly modelBaseUrl: string; // e.g. 'su-local://models/'

  // Progress stream & cancellation
  onProgress(cb: (ev: ProgressEvent) => void): () => void;
  cancelJob(jobId: string): Promise<void>;

  // First-run setup & tooling
  getToolingStatus(): Promise<ToolingStatus>;
  runFirstRunSetup(): Promise<ToolingStatus>;
  updateYtDlp(): Promise<{ updated: boolean; version: string; message: string }>;
  openToolsFolder(): Promise<void>;
  checkAppUpdate(): Promise<AppUpdateInfo>;
  downloadAndInstallAppUpdate(downloadUrl?: string, latestVersion?: string): Promise<{ launched: boolean; message: string; destPath?: string }>;
  getAboutInfo(forceRefresh?: boolean): Promise<AboutAppInfo>;
  openExternalUrl(url: string): Promise<void>;
  writeClipboardText(text: string): Promise<void>;

  // Voice Manager (English-only local hard disk store)
  listVoices(): Promise<{ voices: VoiceStatusEntry[]; totalBytes: number }>;
  downloadVoice(voiceId: string): Promise<VoiceStatusEntry>;
  deleteVoice(voiceId: string): Promise<void>;

  // Settings & Projects Registry
  getSettings(): Promise<DesktopSettings>;
  saveSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  chooseProjectsFolder(): Promise<string | null>;
  listProjects(): Promise<ProjectSummary[]>;
  createProject(opts: { title: string; eventDate: string; eventTime?: string; venue?: string; seedSample?: boolean }): Promise<LoadedProjectState>;
  openProject(dir: string): Promise<LoadedProjectState>;
  browseAndOpenProject(): Promise<LoadedProjectState | null>;
  saveProject(dir: string, project: ProgramProject, checkpointLabel?: string): Promise<LoadedProjectState>;
  renameProjectFolder(dir: string, newTitle: string, eventDate?: string): Promise<LoadedProjectState>;
  duplicateProject(dir: string, newTitle: string, eventDate: string): Promise<LoadedProjectState>;
  deleteProject(dir: string): Promise<void>;
  restoreCheckpoint(dir: string, checkpointId: string): Promise<LoadedProjectState>;
  openProjectFolderInOs(dir: string): Promise<void>;
  exportSuprogramJson(dir: string): Promise<string | null>;
  importSuprogramJson(): Promise<LoadedProjectState | null>;

  // Built item disk I/O, Voice Recording & Undo Trash
  saveBuiltItemBytes(dir: string, itemId: string, bytes: Uint8Array, ext: 'mp3' | 'mp4', isRaw?: boolean): Promise<LoadedProjectState>;
  saveRecordedVoiceForItem(dir: string, project: ProgramProject, itemId: string, audioBytes: Uint8Array, ext: string): Promise<LoadedProjectState>;
  importUploadedMediaForItem(dir: string, itemId: string, kind: 'mp3' | 'mp4'): Promise<{ state: LoadedProjectState; copiedFile: string; durationSec: number } | null>;
  pickLobbyMusicForProject(dir: string, project: ProgramProject): Promise<{ state: LoadedProjectState; fileName: string } | null>;
  clearLobbyMusicForProject(dir: string, project: ProgramProject): Promise<LoadedProjectState>;
  chooseDefaultLobbyMusic(): Promise<{ path: string; name: string } | null>;
  clearDefaultLobbyMusic(): Promise<DesktopSettings>;
  applyDefaultLobbyMusicToProject(dir: string, project: ProgramProject): Promise<LoadedProjectState | null>;
  stashDeletedItem(dir: string, itemId: string): Promise<void>;
  restoreStashedItem(dir: string, itemId: string, project: ProgramProject): Promise<LoadedProjectState>;
  reconcileSerialFiles(dir: string, project: ProgramProject): Promise<LoadedProjectState>;
  getProjectMediaUrl(dir: string, relPath: string): string;

  // Native YouTube + FFmpeg + Display Card Baking + Pre-Show Tools
  fetchYouTubeMeta(url: string): Promise<YtVideoMeta>;
  resolveYouTubeStreamUrl(url: string): Promise<{ streamUrl: string; durationSec: number }>;
  buildYouTubeItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildAudioOrVideoUploadItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildSilenceItem(dir: string, project: ProgramProject, itemId: string, seconds: number): Promise<LoadedProjectState>;
  bakeDisplayCardsForItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  balanceVolumeWholeShow(dir: string, project: ProgramProject): Promise<LoadedProjectState>;
  runPreShowCheck(dir: string, project: ProgramProject): Promise<ShowCheckReport>;
  finalizeProjectBuild(dir: string, project: ProgramProject): Promise<{ state: LoadedProjectState; report: ShowCheckReport }>;

  // History ("Already Played Before?"), Repertoire Archive & Reuse Across All Past Shows
  findAlreadyPlayed(currentDir: string, query: { urls?: string[]; title?: string }): Promise<PastShowMatch[]>;
  searchPastShows(currentDir: string, query: string): Promise<PastShowMatch[]>;
  getRepertoireArchive(): Promise<RepertoireArchiveReport>;
  reuseItemFromPastShow(targetDir: string, targetProject: ProgramProject, sourceDir: string, sourceItemId: string): Promise<LoadedProjectState>;
  importRegularGuestsFromPastShow(targetDir: string, sourceDir: string): Promise<AttendanceGuest[]>;

  // Program Notes (Word .docx Editor, Assets, Wikipedia, Printing & PDFs)
  saveProgramNotesDocx(dir: string, project: ProgramProject): Promise<{ docxPath: string }>;
  uploadExistingWordHandout(dir: string, project: ProgramProject): Promise<{ project: ProgramProject; importedHtml: string; originalName: string } | null>;
  openProgramNotesInWord(dir: string): Promise<void>;
  pickAndStoreImage(dir: string, bucket: 'card_images' | 'notes_images'): Promise<{ relFile: string; url: string } | null>;
  searchWikipedia(query: string): Promise<WikiSearchResult[]>;
  downloadWikiImage(dir: string, bucket: 'card_images' | 'notes_images', imageUrl: string, suggestedStem: string): Promise<{ relFile: string; url: string }>;
  listPrinters(): Promise<PrinterOption[]>;
  printDocument(dir: string, project: ProgramProject, opts: PrintOptions): Promise<{ printed: boolean }>;
  savePdfDocument(dir: string, project: ProgramProject, kind: 'handout' | 'attendance' | 'cue-sheet' | 'quick-guide' | 'repertoire', opts?: { layout?: HandoutLayout; paperSize?: PaperSize }): Promise<{ pdfPath: string }>;

  // Delivery (USB Disk, Self-Contained Folder, Concert Laptop Handoff, Whole-Show Movie, Take-Home Pack)
  listRemovableDrives(): Promise<RemovableDrive[]>;
  inspectUsbTarget(targetDir: string, sourceProjectDir?: string): Promise<UsbTargetSummary>;
  chooseExportFolder(): Promise<string | null>;
  exportToUsb(dir: string, project: ProgramProject, opts: UsbExportOpts): Promise<{ exportedFiles: number; destDir: string }>;
  exportConcertZip(dir: string, project: ProgramProject, opts?: { includeHandoutPdf?: boolean; includeCuePdf?: boolean; includeAttendancePdf?: boolean }): Promise<{ zipPath: string; exportedFiles: number } | null>;
  pickConcertZipFile(): Promise<string | null>;
  inspectConcertZip(zipPath: string): Promise<HandoffShowInfo | null>;
  importReadyShowFromZip(zipPath: string, mode: 'update' | 'copy'): Promise<{ state: LoadedProjectState; copiedMediaFiles: number; updatedExisting: boolean }>;
  scanUsbForHandoffShows(): Promise<HandoffShowInfo[]>;
  inspectHandoffFolder(sourceDir: string): Promise<HandoffShowInfo | null>;
  importReadyShowFromFolder(sourceDir: string, mode: 'update' | 'copy'): Promise<{ state: LoadedProjectState; copiedMediaFiles: number; updatedExisting: boolean }>;
  exportWholeShowMovie(dir: string, project: ProgramProject): Promise<{ moviePath: string; durationSec: number } | null>;
  exportAudienceTakeHomePack(dir: string, project: ProgramProject): Promise<{ destDir: string } | null>;

  // Concert Mode (Dual-Screen Stage, Sleep Blocker, Phone Wi-Fi Remote)
  setKeepAwake(active: boolean, reason?: string): Promise<void>;
  getDisplayCount(): Promise<number>;
  openAudienceStageWindow(): Promise<{ dualScreen: boolean }>;
  sendStageState(payload: any): Promise<void>;
  closeAudienceStageWindow(): Promise<void>;
  startPhoneRemote(): Promise<RemoteStatus>;
  stopPhoneRemote(): Promise<void>;
  updatePhoneRemoteState(payload: any): Promise<void>;
  onPhoneRemoteCommand(cb: (cmd: { action: string; index?: number }) => void): () => void;

  // Built-in Narrated Tutorial Video Guides (cached locally for offline replay)
  listTutorials(): Promise<TutorialVideoStatus[]>;
  downloadTutorialVideo(tutorialId: string, forceRefresh?: boolean): Promise<TutorialVideoStatus>;
  clearTutorialCache(): Promise<void>;

  // Google Drive Two-Way Sync
  getGDriveStatus(): Promise<GDriveStatus>;
  importGDriveCredentialsJson(): Promise<{ configured: boolean; clientIdPreview: string } | null>;
  saveGDriveCredentials(clientId: string, clientSecret: string): Promise<{ configured: boolean }>;
  signInGDrive(): Promise<GDriveStatus>;
  signOutGDrive(): Promise<GDriveStatus>;
  syncGDriveNow(reason?: string): Promise<GDriveSyncResult>;
  resolveGDriveConflict(folderName: string, choice: 'keep-local' | 'keep-remote' | 'keep-both'): Promise<void>;
}

declare global {
  interface Window {
    programDesktop?: DesktopBridge;
  }
}

// ------------------------------------------------------------------ Multi-Clip YouTube Expand / Split Helper

export type MultiClipBetweenMode = 'none' | 'pause' | 'stop';

export interface MultiClipExpandUndo {
  originalItem: ProgramItem;
  insertedIds: string[];
  prevNextPanelNum: number;
}

export interface MultiClipExpandResult {
  nextItems: ProgramItem[];
  nextPanelNum: number;
  /** All split media segment IDs in playback order (Clip 1's original itemId + new Clip 2..N IDs). */
  segmentIds: string[];
  /** Only the newly inserted item IDs (Clips 2..N + any inserted pause/stop segments). */
  insertedIds: string[];
  /** Playable segment IDs created/kept (Clip 1..N + any Quiet Pause MP3s — excludes non-file Concert Auto-Pauses). */
  buildableIds: string[];
  undoSnapshot: MultiClipExpandUndo;
}

/**
 * Expands a YouTube Audio/Video segment containing 2+ clips into separate numbered segments directly below it:
 * - Clip 1 stays in the existing segment (retaining any Display Cards & Printed Booklet Notes).
 * - Clips 2..N become standalone segments inserted immediately after Clip 1 in exact order.
 * - Blank inherited URLs on Clips 2..N are resolved to their full parent YouTube URL.
 * - Optional Quiet Pause (MP3) or Concert Auto-Pause (no file) is placed between consecutive split clips.
 * Returns null safely if the segment does not exist, is not a YouTube mp3/mp4 segment, or has fewer than 2 clips.
 */
export function expandMultiClipSegment(
  items: ProgramItem[],
  itemId: string,
  opts: {
    nextPanelNum: number;
    between?: MultiClipBetweenMode;
    pauseSeconds?: number;
    defaultVoiceId?: string;
    defaultSpeed?: number;
    defaultAccentWarmth?: number;
  },
): MultiClipExpandResult | null {
  const curIdx = items.findIndex((x) => x.id === itemId);
  if (curIdx < 0) return null;
  const orig = items[curIdx];
  if (orig.kind !== 'mp3' && orig.kind !== 'mp4') return null;
  const isYt = orig.kind === 'mp3' ? orig.mp3Source === 'youtube' : orig.mp4Source === 'youtube';
  if (!isYt || !Array.isArray(orig.clips) || orig.clips.length < 2) return null;

  const origClone: ProgramItem = JSON.parse(JSON.stringify(orig));
  const between: MultiClipBetweenMode = opts.between || 'none';
  const pauseSec = Math.max(1, Math.round(opts.pauseSeconds || 5));
  let panelNum = Math.max(1, Math.round(opts.nextPanelNum || items.length + 1));

  // Resolve every clip's effective URL upfront BEFORE mutating Clip 1!
  const resolvedClips = orig.clips.map((c, idx) => ({
    ...c,
    url: effectiveClipUrl(orig.clips, idx),
  }));

  const rawTitle = (orig.title || '').trim();
  const isGenericTitle = !rawTitle || /^(Audio|Video)\s+\d+$/i.test(rawTitle);
  const baseTitle = rawTitle || (orig.kind === 'mp4' ? 'Video' : 'Audio');

  // Keep Clip 1 inside the current segment (retaining its ID, Display Cards, Printed Notes & polish settings)
  const firstClip = resolvedClips[0];
  const keptFirst: ProgramItem = JSON.parse(JSON.stringify(orig));
  keptFirst.clips = [makeClipRow(`${keptFirst.id}_c1`, {
    url: firstClip.url,
    mode: firstClip.mode,
    firstSeconds: firstClip.firstSeconds,
    startText: firstClip.startText,
    endText: firstClip.endText,
    label: firstClip.label,
  })];
  if (firstClip.label?.trim() && isGenericTitle) {
    keptFirst.title = firstClip.label.trim().slice(0, 80);
  }
  // Clear built hashes so Makefile DAG immediately sees Clip 1 needs rebuild (was previously N stitched clips!)
  delete keptFirst.builtRawHash;
  delete keptFirst.builtFinalHash;

  const insertedItems: ProgramItem[] = [];
  const segmentIds: string[] = [keptFirst.id];
  const buildableIds: string[] = [keptFirst.id];

  for (let i = 1; i < resolvedClips.length; i++) {
    const cl = resolvedClips[i];
    const segTitle = (cl.label && cl.label.trim())
      ? cl.label.trim().slice(0, 80)
      : `${baseTitle} — Part ${i + 1}`.slice(0, 80);

    if (between !== 'none') {
      const pauseItem = createItem(between, panelNum++, {
        pauseSeconds: pauseSec,
        voiceId: opts.defaultVoiceId,
        speed: opts.defaultSpeed,
        accentWarmth: opts.defaultAccentWarmth,
      });
      if (between === 'stop') {
        pauseItem.title = `Pause before ${segTitle.slice(0, 42)}`;
      }
      insertedItems.push(pauseItem);
      if (between === 'pause') buildableIds.push(pauseItem.id);
    }

    const seg = createItem(orig.kind, panelNum++, {
      voiceId: orig.voiceId || opts.defaultVoiceId,
      speed: orig.speed || opts.defaultSpeed,
      accentWarmth: orig.accentWarmth ?? opts.defaultAccentWarmth,
      pauseSeconds: pauseSec,
    });
    seg.title = segTitle;
    seg.artist = orig.artist || '';
    if (orig.kind === 'mp3') seg.mp3Source = 'youtube';
    else seg.mp4Source = 'youtube';
    seg.audioPolish = { ...orig.audioPolish };
    seg.videoPolish = { ...orig.videoPolish };
    seg.clips = [makeClipRow(`${seg.id}_c1`, {
      url: cl.url,
      mode: cl.mode,
      firstSeconds: cl.firstSeconds,
      startText: cl.startText,
      endText: cl.endText,
      label: cl.label,
    })];
    insertedItems.push(seg);
    segmentIds.push(seg.id);
    buildableIds.push(seg.id);
  }

  const nextItems = [...items];
  nextItems.splice(curIdx, 1, keptFirst, ...insertedItems);

  return {
    nextItems,
    nextPanelNum: panelNum,
    segmentIds,
    insertedIds: insertedItems.map((x) => x.id),
    buildableIds,
    undoSnapshot: {
      originalItem: origClone,
      insertedIds: insertedItems.map((x) => x.id),
      prevNextPanelNum: opts.nextPanelNum,
    },
  };
}

/** Reverses a previous `expandMultiClipSegment()` cleanly for 1-click "Undo Split". */
export function undoExpandedMultiClipSegment(
  items: ProgramItem[],
  undo: MultiClipExpandUndo,
): ProgramItem[] {
  const dropSet = new Set(undo.insertedIds);
  const out: ProgramItem[] = [];
  let restored = false;
  for (const it of items) {
    if (dropSet.has(it.id)) continue;
    if (it.id === undo.originalItem.id) {
      out.push(JSON.parse(JSON.stringify(undo.originalItem)));
      restored = true;
    } else {
      out.push(it);
    }
  }
  if (!restored) out.push(JSON.parse(JSON.stringify(undo.originalItem)));
  return out;
}

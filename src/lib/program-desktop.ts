// Shared zero-DOM types, curated English-only desktop voice catalog, Pronunciation Helper,
// WhatsApp invite/reminder formatter, and DesktopBridge IPC contract for Program Builder Desktop.
// Imported by both the Electron main/preload processes and the shared Program Builder UI.
import type { VoiceBlend } from './voices';
import type { ProgramProject, ProgramItem } from './program';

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
  readyCount: number;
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

export interface YtVideoMeta {
  id: string;
  title: string;
  channel: string;
  durationSec: number;
  thumbnailUrl: string;
  url: string;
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
  ['0.25', 'Gentle (25%)'],
  ['0.38', 'Warm (38%)'],
];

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

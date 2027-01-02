// Shared zero-DOM types, curated English-only desktop voice catalog, Pronunciation Helper,
// WhatsApp invite/reminder formatter, and DesktopBridge IPC contract for Program Builder Desktop.
// Imported by both the Electron main/preload processes and the shared Program Builder UI.
import type { VoiceBlend } from './voices';
import {
  createItem,
  defaultCountdownConfig,
  defaultCurtainCard,
  defaultVisualEnhance,
  effectiveClipUrl,
  formatClipClock,
  getBuildingBlockSourceIds,
  getEffectiveLocalClips,
  getPrimaryYouTubeUrl,
  isCombineSegment,
  isLocalClipSegment,
  isPlayableKind,
  isYouTubeClipSegment,
  isYouTubeNoChaptersSegment,
  isYouTubeWithChaptersSegment,
  itemFilename,
  makeClipRow,
  makeLocalClipRow,
  richHtmlToNarration,
  supportsOnScreenDisplayCards,
  syncLegacyLocalFieldsFromClips,
  validateItemLocalClips,
  validateItemYouTubeClips,
  validateYouTubeClip,
  type ConcertVisualTheme,
  type ItemKind,
  type LocalClipRow,
  type Mp3Source,
  type Mp4Source,
  type ProgramItem,
  type ProgramProject,
  type SceneryPresetId,
  type VisualizerStyleId,
} from './program';
import { parseLink } from './ytclip';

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
  /** Developer / Admin Mode (false by default for Dad & Mom — reveals raw Relay URL/Secret, VM version/CD tools & Encrypted Setup Pack Generator). */
  developerMode: boolean;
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
  /** Optional dedicated Google Cloud e2-micro Concert Relay origin (`https://<static-ip>`). Admin Secret is stored encrypted separately via OS safeStorage! */
  relayUrl?: string;
  /** Default maximum simultaneous audience guests per concert (configurable 5..200, default 50). */
  relayDefaultMaxAudience?: number;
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
  /** Exact built clip files inside `_program_data/clips/` keyed by exact filename (e.g. `ytc_<id>_<hash>.mp3`) -> probed duration & size. */
  builtClipFiles?: Record<string, { durationSec: number; sizeBytes: number }>;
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
  /** When true, bake evenly-spread right-hand video side-card slideshows into exported video .mp4 files (70/30). When false/omitted, export fast full-screen videos. */
  bakeVideoSideCards?: boolean;
}

export interface WholeShowMovieOpts {
  /** When true, bake evenly-spread right-hand video side-card slideshows into video segments of the standalone .mp4 movie. */
  bakeVideoSideCards?: boolean;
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

export type RelayCommandAction =
  | 'play'
  | 'pause'
  | 'toggle'
  | 'back5'
  | 'fwd10'
  | 'restart'
  | 'prev'
  | 'next'
  | 'volUp'
  | 'volDown'
  | 'mute'
  | 'duck'
  | 'notice'
  | 'blackout'
  | 'fullscreen'
  | 'titleBar'
  | 'sideCard'
  | 'prevCard'
  | 'nextCard'
  | 'waitBetween'
  | 'jump'
  | 'soundCheck'
  | 'lobbyMusic'
  | 'exit';

export interface RelayConfigSummary {
  relayUrl: string;
  hasAdminSecret: boolean;
  defaultMaxAudience: number;
  hasSavedSetupPassphrase?: boolean;
}

export interface RelaySetupExportOptions {
  passphrase?: string;
  useSavedPassphrase?: boolean;
  rememberPassphrase?: boolean;
  includeVenueAndPresenter?: boolean;
}

export interface RelaySetupExportResult {
  payloadToken: string;
  fileJson: string;
  suggestedFileName: string;
  qrSvg: string;
  whatsappMessage: string;
  hasSavedPassphrase: boolean;
  includedVenueAndPresenter: boolean;
  relayUrl: string;
  defaultMaxAudience: number;
}

export interface RelaySetupImportResult {
  ok: boolean;
  message: string;
  relayUrl?: string;
  defaultMaxAudience?: number;
  appliedVenue?: string;
  appliedPresenter?: string;
  testResult?: RelayTestResult;
}

export interface RelayTestResult {
  ok: boolean;
  message: string;
  authFailed401?: boolean;
  activeRooms?: number;
  memoryMb?: number;
  uptimeSec?: number;
  protocolVersion?: number;
  relayVersion?: string;
  relayCommit?: string;
  latestRelayVersion?: string;
  latestRelayCommit?: string;
  updateAvailable?: boolean;
  updateCommand?: string;
}

export interface RelayRoomPrepared {
  roomId: string;
  relayOrigin: string;
  audienceUrl: string;
  audienceQrSvg: string;
  guestCode: string;
  operatorUrl: string;
  operatorQrSvg: string;
  operatorPin: string;
  maxAudience: number;
  lockedNewJoins: boolean;
  audienceCount: number;
  operatorCount: number;
  expiresAt: string;
  uploadedAssetsCount: number;
  uploadedAssetsBytes: number;
  uploadedAssetMap: Record<string, string>;
  whatsappInviteText: string;
}

export interface RelayLiveStatus {
  state: 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  roomId?: string;
  audienceCount: number;
  maxAudience: number;
  operatorCount: number;
  lastError?: string;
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

export interface PortablePlayerRuntimeAssetInfo {
  file: string;
  sha256: string;
  sizeBytes: number;
}

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  downloadUrl: string;
  checkedOk?: boolean;
  playerAssets?: {
    win?: PortablePlayerRuntimeAssetInfo;
    linux?: PortablePlayerRuntimeAssetInfo;
  };
}

export type PortablePlayerTargetOs = 'win' | 'linux' | 'both';
export type PortablePlayerDestination = 'usb' | 'folder' | 'zip';

export interface PortablePlayerRuntimeSlotStatus {
  cached: boolean;
  cachedVersion?: string;
  sizeBytes?: number;
  path?: string;
  isCurrentVersion: boolean;
}

export interface PortablePlayerRuntimeStatus {
  appVersion: string;
  win: PortablePlayerRuntimeSlotStatus;
  linux: PortablePlayerRuntimeSlotStatus;
  hasCachedRelaySetupPack: boolean;
}

export interface PortablePlayerConfig {
  format: 'program-builder-portable-concert';
  version: 1;
  exportedAt: string;
  exportedByAppVersion: string;
  /** Pre-probed segment durations (seconds) keyed by ProgramItem.id so Portable Player needs zero ffprobe. */
  durations: Record<string, number>;
  defaultConcertWaitBetween: boolean;
  nextProgramTeaser: string;
  defaultMaxAudience: number;
  /** Optional AES-256-GCM encrypted PBRELAY1.... ciphertext (never plaintext secrets or passcodes). */
  prebundledRelayPack?: string;
}

export interface PortablePlayerExportEstimate {
  concertMediaBytes: number;
  concertFileCount: number;
  runtimeBytes: number;
  estimatedTotalBytes: number;
  freeBytes?: number;
  hasEnoughSpace?: boolean;
}

export interface PortablePlayerExportOpts {
  destination: PortablePlayerDestination;
  targetOs: PortablePlayerTargetOs;
  /** For 'usb' or 'folder': destination parent folder / USB drive root. For 'zip': exact .zip output path. */
  targetPath: string;
  /** Optional subfolder inside targetPath ('folder' mode or USB dated subfolder). */
  subfolderName?: string;
  /** USB only: safely erase non-OS files on USB root before copying. */
  wipeTargetFirst?: boolean;
  /** Embed encrypted PBRELAY1.... ciphertext into concert/_program_data/player-config.json (spoken passcode still required at the hall). */
  prebundleRelayPack?: boolean;
  /** Optional explicit .pbrelay JSON or PBRELAY1.... text provided in the export modal. */
  customRelayPackRaw?: string;
  /** Include Printable_Handouts/ subfolder with Program Notes, Cue Sheet, Attendance & Audience Door Flyer PDFs. */
  includePrintableHandouts?: boolean;
}

export interface PortablePlayerExportResult {
  destination: PortablePlayerDestination;
  destPath: string;
  targetOs: PortablePlayerTargetOs;
  copiedFiles: number;
  skippedUnchangedFiles: number;
  prunedStaleFiles: number;
  totalBytes: number;
  usedFallbackRuntimeVersion?: string;
  prebundledRelayPack: boolean;
  includedHandoutsCount: number;
}

export interface PortablePlayerInitState {
  concertDir: string | null;
  loaded: LoadedProjectState | null;
  config: PortablePlayerConfig | null;
  missingMediaFiles: string[];
  totalMediaFiles: number;
  writable: boolean;
  relayConfig: RelayConfigSummary;
  searchHint?: string;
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

// ------------------------------------------------------------------ 27 Dedicated Single-Clip Input -> Output Segment Types Catalog (4 Clean Menus!)

export type SegmentGroupId = 'audio' | 'video' | 'audio-visual' | 'pause-stage';

export type SegmentTypeId =
  // Group 1: Audio (9)
  | 'mp3:tts'
  | 'mp3:docx-tts'
  | 'mp3:tts-music'
  | 'mp3:record'
  | 'mp3:record-music'
  | 'mp3:youtube'
  | 'mp3:youtube-chapters'
  | 'mp3:upload'
  | 'mp3:video-extract'
  // Group 2: Video (8)
  | 'mp4:youtube'
  | 'mp4:youtube-chapters'
  | 'mp4:upload'
  | 'mp4:photos'
  | 'mp4:title-card'
  | 'mp4:countdown'
  | 'mp4:webcam'
  | 'mp4:video-swap-audio'
  // Group 3: Audio -> Visual Video (7)
  | 'mp4:audio-scenery'
  | 'mp4:audio-visualizer'
  | 'mp4:audio-lyrics'
  | 'mp4:audio-portrait'
  | 'mp4:tts-portrait'
  | 'mp4:yt-visual'
  | 'mp4:yt-visual-chapters'
  // Group 4: Pause / Stage (3)
  | 'pause'
  | 'stop'
  | 'slide'
  // Internal live-linked Joined Segment types (created ONLY via Left Rail Checkboxes -> Join when "Delete originals" is unchecked)
  | 'mp3:combine-segments'
  | 'mp4:combine-segments';

export interface SegmentTypeSpec {
  id: SegmentTypeId;
  group: SegmentGroupId;
  subGroup?: 'Into One Audio File (.mp3)' | 'Into One Video File (.mp4)';
  /** Internal joined types hidden from "+ Insert Segment Here" menus. */
  hiddenFromInsertMenu?: boolean;
  name: string;
  shortLabel: string;
  inputLabel: string;
  outputLabel: string;
  pill: string;
  description: string;
  kind: ItemKind;
  mp3Source?: Mp3Source;
  mp4Source?: Mp4Source;
  defaultTitle: string;
  tutorialId: string;
}

export const SEGMENT_GROUP_META: ReadonlyArray<{
  id: SegmentGroupId;
  buttonLabel: string;
  shortButtonLabel: string;
  primary: boolean;
  tip: string;
}> = [
  {
    id: 'audio',
    buttonLabel: '+ Add Audio ▾',
    shortButtonLabel: '+ Audio ▾',
    primary: true,
    tip: 'Create a single Audio (.mp3) segment — Spoken Announcement, Word Doc, Voice + Music, Microphone, YouTube (No Chapters or With Chapters), PC Audio File, or Extract Audio from PC Video.',
  },
  {
    id: 'video',
    buttonLabel: '+ Add Video ▾',
    shortButtonLabel: '+ Video ▾',
    primary: true,
    tip: 'Create a single Video (.mp4) segment — YouTube (No Chapters or With Chapters), PC Video File, Photo Tribute, Title Curtain, Intermission Countdown, Webcam Message, or Swap Video Sound.',
  },
  {
    id: 'audio-visual',
    buttonLabel: '+ Audio → Visual ▾',
    shortButtonLabel: '+ Audio → Visual ▾',
    primary: true,
    tip: 'Turn audio, narration, or YouTube audio (No Chapters or With Chapters) into a serene 1080p Visual Video (.mp4) — Calm Scenery, Music Visualizer, Lyrics Guide, Portrait Cover, or Story Card.',
  },
  {
    id: 'pause-stage',
    buttonLabel: '+ Pause / Stage ▾',
    shortButtonLabel: '+ Pause / Stage ▾',
    primary: false,
    tip: 'Add a Quiet Pause (timed silent MP3), an independent Concert Auto-Pause (pauses Concert Mode until you click PLAY — zero MP3 file), or an Intermission / Live Talk Slide.',
  },
];

export const SEGMENT_TYPE_CATALOG: readonly SegmentTypeSpec[] = [
  // ---- Group 1: Audio (.mp3) — 9 types ----
  {
    id: 'mp3:tts',
    group: 'audio',
    name: 'Spoken Announcement',
    shortLabel: 'Text → MP3',
    inputLabel: 'Typed Announcement Script',
    outputLabel: 'Spoken MP3 Audio (.mp3)',
    pill: 'Text → MP3',
    description: 'Type your announcement with breath pauses and let a warm studio voice read it aloud.',
    kind: 'mp3',
    mp3Source: 'tts',
    defaultTitle: 'Spoken Announcement',
    tutorialId: 'seg_01_spoken_announcement',
  },
  {
    id: 'mp3:docx-tts',
    group: 'audio',
    name: 'Read Word Document Aloud',
    shortLabel: 'Word File → MP3',
    inputLabel: 'Word Document (.docx / .txt)',
    outputLabel: 'Spoken MP3 Audio (.mp3)',
    pill: 'Word File → MP3',
    description: 'Pick a speech or biography saved in Microsoft Word (.docx) or plain text and turn it into spoken audio.',
    kind: 'mp3',
    mp3Source: 'docx-tts',
    defaultTitle: 'Word Speech Reading',
    tutorialId: 'seg_02_read_word_aloud',
  },
  {
    id: 'mp3:tts-music',
    group: 'audio',
    name: 'Voice over Soft Music',
    shortLabel: 'Voice + Music → MP3',
    inputLabel: 'Typed Script + Background Music File',
    outputLabel: 'Radio-Style MP3 Audio (.mp3)',
    pill: 'Script + Music → MP3',
    description: 'Classic radio-host style: spoken voice mixed over gently lowered instrumental music with smooth fades.',
    kind: 'mp3',
    mp3Source: 'tts-music',
    defaultTitle: 'Introduction with Music',
    tutorialId: 'seg_03_voice_over_music',
  },
  {
    id: 'mp3:record',
    group: 'audio',
    name: 'Record My Own Voice',
    shortLabel: 'Mic → MP3',
    inputLabel: 'Live Microphone Recording',
    outputLabel: 'Polished MP3 Audio (.mp3)',
    pill: 'Microphone → MP3',
    description: 'Speak into your computer’s microphone (pause to turn a page) with automatic hall sound polish.',
    kind: 'mp3',
    mp3Source: 'record',
    defaultTitle: 'My Voice Recording',
    tutorialId: 'seg_04_record_my_voice',
  },
  {
    id: 'mp3:record-music',
    group: 'audio',
    name: 'My Voice over Soft Music',
    shortLabel: 'Mic + Music → MP3',
    inputLabel: 'Live Microphone + Background Music File',
    outputLabel: 'Radio-Style MP3 Audio (.mp3)',
    pill: 'Mic + Music → MP3',
    description: 'Record your own voice over a gentle instrumental track that fades smoothly beneath your speech.',
    kind: 'mp3',
    mp3Source: 'record-music',
    defaultTitle: 'My Voice with Music',
    tutorialId: 'seg_05_my_voice_over_music',
  },
  {
    id: 'mp3:youtube',
    group: 'audio',
    name: 'YouTube Video (No Chapters) → MP3',
    shortLabel: 'YouTube (No Chapters) → MP3',
    inputLabel: '1 YouTube Video (No Chapters)',
    outputLabel: '1 MP3 Audio Clip (.mp3)',
    pill: 'YouTube (No Chapters) → MP3',
    description: 'Paste a YouTube video without chapters — keep the whole piece or mark one Start → End audio clip.',
    kind: 'mp3',
    mp3Source: 'youtube',
    defaultTitle: 'YouTube Audio',
    tutorialId: 'seg_06_youtube_audio_clip',
  },
  {
    id: 'mp3:youtube-chapters',
    group: 'audio',
    name: 'YouTube Video (With Chapters) → MP3',
    shortLabel: 'YouTube Chapters → MP3',
    inputLabel: '1 YouTube Video (With Chapters)',
    outputLabel: 'MP3 Audio Segment(s) (.mp3)',
    pill: 'YouTube (With Chapters) → MP3',
    description: 'Paste a chaptered YouTube video, check the chapter(s) you want, and create clean MP3 segment(s) in one click.',
    kind: 'mp3',
    mp3Source: 'youtube-chapters',
    defaultTitle: 'YouTube Chapters Audio',
    tutorialId: 'seg_06b_youtube_chapters_mp3',
  },
  {
    id: 'mp3:upload',
    group: 'audio',
    name: 'Audio File from PC',
    shortLabel: 'Audio File → MP3',
    inputLabel: '1 Audio File (.mp3 / .wav / .m4a)',
    outputLabel: '1 MP3 Audio Clip (.mp3)',
    pill: 'Local Audio → MP3',
    description: 'Pick an audio track already on your computer — use the whole file or mark one Start → End clip.',
    kind: 'mp3',
    mp3Source: 'upload',
    defaultTitle: 'Audio Track',
    tutorialId: 'seg_07_audio_file_pc',
  },
  {
    id: 'mp3:video-extract',
    group: 'audio',
    name: 'Extract Audio from PC Video',
    shortLabel: 'PC Video → MP3',
    inputLabel: '1 Video File (.mp4 / .mov / .mkv)',
    outputLabel: '1 Extracted MP3 Clip (.mp3)',
    pill: 'Local Video → MP3',
    description: 'Pick a video saved on your computer, optionally mark one Start → End clip, and save only its clean MP3 sound.',
    kind: 'mp3',
    mp3Source: 'video-extract',
    defaultTitle: 'Extracted Audio',
    tutorialId: 'seg_08_extract_audio_pc_video',
  },

  // ---- Group 2: Video (.mp4) — 8 types ----
  {
    id: 'mp4:youtube',
    group: 'video',
    name: 'YouTube Video (No Chapters) → MP4',
    shortLabel: 'YouTube (No Chapters) → MP4',
    inputLabel: '1 YouTube Video (No Chapters)',
    outputLabel: '1 HD MP4 Video Clip (.mp4)',
    pill: 'YouTube (No Chapters) → MP4',
    description: 'Paste a YouTube video without chapters — keep the whole video or mark one Start → End HD clip.',
    kind: 'mp4',
    mp4Source: 'youtube',
    defaultTitle: 'YouTube Video',
    tutorialId: 'seg_09_youtube_video_clip',
  },
  {
    id: 'mp4:youtube-chapters',
    group: 'video',
    name: 'YouTube Video (With Chapters) → MP4',
    shortLabel: 'YouTube Chapters → MP4',
    inputLabel: '1 YouTube Video (With Chapters)',
    outputLabel: 'HD MP4 Video Segment(s) (.mp4)',
    pill: 'YouTube (With Chapters) → MP4',
    description: 'Paste a chaptered YouTube video, check the chapter(s) you want, and create clean HD MP4 segment(s) in one click.',
    kind: 'mp4',
    mp4Source: 'youtube-chapters',
    defaultTitle: 'YouTube Chapters Video',
    tutorialId: 'seg_09b_youtube_chapters_mp4',
  },
  {
    id: 'mp4:upload',
    group: 'video',
    name: 'Video File from PC',
    shortLabel: 'Video File → MP4',
    inputLabel: '1 Video File (.mp4 / .mov / .mkv)',
    outputLabel: '1 MP4 Video Clip (.mp4)',
    pill: 'Local Video → MP4',
    description: 'Pick a video saved on your computer — use the whole video or mark one Start → End clip.',
    kind: 'mp4',
    mp4Source: 'upload',
    defaultTitle: 'Video Clip',
    tutorialId: 'seg_10_video_file_pc',
  },
  {
    id: 'mp4:photos',
    group: 'video',
    name: 'Photo Tribute Video',
    shortLabel: 'Photos → MP4',
    inputLabel: 'Multiple Photos + Optional Background Audio',
    outputLabel: 'Crossfading 1080p MP4 Video (.mp4)',
    pill: 'Photos + Audio → MP4',
    description: 'Turn composer portraits or event photos into a smooth 1080p crossfading tribute video with optional music.',
    kind: 'mp4',
    mp4Source: 'photos',
    defaultTitle: 'Photo Tribute',
    tutorialId: 'seg_11_photo_tribute_video',
  },
  {
    id: 'mp4:title-card',
    group: 'video',
    name: 'Title / Curtain Card Video',
    shortLabel: 'Curtain Card → MP4',
    inputLabel: 'Headline, Subtitle & Optional Chime',
    outputLabel: '1080p Curtain MP4 Video (.mp4)',
    pill: 'Title Card → MP4',
    description: 'Classy 5–15s Opening, Part Two, or Thank You curtain video with gentle chime — plays on USB/TV & Concert Mode.',
    kind: 'mp4',
    mp4Source: 'title-card',
    defaultTitle: 'Opening Curtain',
    tutorialId: 'seg_12_title_curtain_video',
  },
  {
    id: 'mp4:countdown',
    group: 'video',
    name: 'Intermission Countdown Video',
    shortLabel: 'Countdown → MP4',
    inputLabel: 'Countdown Minutes + Optional Soft Music',
    outputLabel: 'Live-Clock 1080p MP4 Video (.mp4)',
    pill: 'Timer + Music → MP4',
    description: 'Shows a warm gold ticking clock (05:00… 04:59…) with optional soft music & chime — plays on USB/TV too.',
    kind: 'mp4',
    mp4Source: 'countdown',
    defaultTitle: 'Tea Break Countdown',
    tutorialId: 'seg_13_countdown_video',
  },
  {
    id: 'mp4:webcam',
    group: 'video',
    name: 'Record Video Message',
    shortLabel: 'Webcam → MP4',
    inputLabel: 'Webcam Camera + Microphone',
    outputLabel: 'Polished MP4 Video (.mp4)',
    pill: 'Webcam + Mic → MP4',
    description: 'Record a warm face-to-camera greeting or commentary right on your laptop webcam and save a clean MP4.',
    kind: 'mp4',
    mp4Source: 'webcam',
    defaultTitle: 'Video Greeting',
    tutorialId: 'seg_14_record_video_message',
  },
  {
    id: 'mp4:video-swap-audio',
    group: 'video',
    name: 'Swap Video’s Sound Track',
    shortLabel: 'Video + Audio → MP4',
    inputLabel: '1 PC Video (Picture) + 1 Better Audio File (Sound)',
    outputLabel: 'Clean-Audio MP4 Video (.mp4)',
    pill: 'Video + Clean Audio → MP4',
    description: 'Keep the picture from a concert video while replacing its sound with a crisp studio MP3 recording.',
    kind: 'mp4',
    mp4Source: 'video-swap-audio',
    defaultTitle: 'Enhanced Sound Video',
    tutorialId: 'seg_28_swap_video_audio',
  },

  // ---- Group 3: Audio -> Visual Video (.mp4) — 7 types ----
  {
    id: 'mp4:audio-scenery',
    group: 'audio-visual',
    name: 'Audio + Calm Concert Scenery',
    shortLabel: 'Audio → Scenery MP4',
    inputLabel: '1 Audio File + Built-in Concert Scenery',
    outputLabel: '1080p Scenic MP4 Video (.mp4)',
    pill: 'Audio + Scenery → MP4',
    description: 'Pairs your MP3/WAV recording with a serene candlelit hall, moonlit lake, or autumn forest 1080p backdrop.',
    kind: 'mp4',
    mp4Source: 'audio-scenery',
    defaultTitle: 'Scenic Music Piece',
    tutorialId: 'seg_15_audio_calm_scenery',
  },
  {
    id: 'mp4:audio-visualizer',
    group: 'audio-visual',
    name: 'Audio + Live Music Visualizer',
    shortLabel: 'Audio → Visualizer MP4',
    inputLabel: '1 Audio File + Animated Sound Wave Style',
    outputLabel: '1080p Music Visualizer MP4 (.mp4)',
    pill: 'Audio → Visualizer MP4',
    description: 'Turns any audio recording into a live golden sound wave or brass frequency bars dancing to every note.',
    kind: 'mp4',
    mp4Source: 'audio-visualizer',
    defaultTitle: 'Music Visualizer',
    tutorialId: 'seg_16_audio_music_visualizer',
  },
  {
    id: 'mp4:audio-lyrics',
    group: 'audio-visual',
    name: 'Audio + Lyrics / Listening Guide',
    shortLabel: 'Audio + Lyrics → MP4',
    inputLabel: '1 Audio File + Lyrics / Poem / Notes Text',
    outputLabel: '1080p Lyrics / Guide MP4 (.mp4)',
    pill: 'Audio + Text → MP4',
    description: 'Displays lyrics, translation, or listening notes as a crisp formatted page or gently auto-scrolling in time.',
    kind: 'mp4',
    mp4Source: 'audio-lyrics',
    defaultTitle: 'Song with Lyrics',
    tutorialId: 'seg_17_audio_lyrics_guide',
  },
  {
    id: 'mp4:audio-portrait',
    group: 'audio-visual',
    name: 'Song + Portrait / Album Cover',
    shortLabel: 'Audio + Photo → MP4',
    inputLabel: '1 Audio File + 1 Portrait / Cover Photo',
    outputLabel: '1080p Framed Portrait MP4 (.mp4)',
    pill: 'Audio + 1 Photo → MP4',
    description: 'Displays one composer portrait or album cover (from PC or Wikipedia) cleanly on screen while your song plays.',
    kind: 'mp4',
    mp4Source: 'audio-portrait',
    defaultTitle: 'Song Portrait Video',
    tutorialId: 'seg_18_song_portrait_cover',
  },
  {
    id: 'mp4:tts-portrait',
    group: 'audio-visual',
    name: 'Narrated Story Card Video',
    shortLabel: 'Script + Photo → MP4',
    inputLabel: 'Typed Story Script + 1 Portrait Photo',
    outputLabel: 'Spoken 1080p Story MP4 (.mp4)',
    pill: 'Script + Photo → MP4',
    description: 'Studio voice reads your introduction aloud while showing a framed composer portrait & headline in one card.',
    kind: 'mp4',
    mp4Source: 'tts-portrait',
    defaultTitle: 'Narrated Story Card',
    tutorialId: 'seg_19_narrated_story_card',
  },
  {
    id: 'mp4:yt-visual',
    group: 'audio-visual',
    name: 'YouTube Audio (No Chapters) + Visuals',
    shortLabel: 'YouTube (No Chapters) → Visual MP4',
    inputLabel: '1 YouTube Video (No Chapters) + Visual Style',
    outputLabel: '1 Enhanced 1080p MP4 (.mp4)',
    pill: 'YouTube (No Chapters) + Visual → MP4',
    description: 'Paste a YouTube video without chapters — pairs clean audio with serene concert scenery, visualizer, or portrait.',
    kind: 'mp4',
    mp4Source: 'yt-visual',
    defaultTitle: 'YouTube Concert Visual',
    tutorialId: 'seg_20_youtube_audio_visuals',
  },
  {
    id: 'mp4:yt-visual-chapters',
    group: 'audio-visual',
    name: 'YouTube Audio (With Chapters) + Visuals',
    shortLabel: 'YouTube Chapters → Visual MP4',
    inputLabel: '1 YouTube Video (With Chapters) + Visual Style',
    outputLabel: 'Enhanced 1080p MP4 Segment(s) (.mp4)',
    pill: 'YouTube (With Chapters) + Visual → MP4',
    description: 'Paste a chaptered YouTube video, pick chapters once, and turn each into a serene 1080p concert visual video.',
    kind: 'mp4',
    mp4Source: 'yt-visual-chapters',
    defaultTitle: 'YouTube Chapters Visual',
    tutorialId: 'seg_20b_youtube_chapters_visuals',
  },

  // ---- Group 4: Pause / Stage — 3 types ----
  {
    id: 'pause',
    group: 'pause-stage',
    name: 'Quiet Pause (MP3)',
    shortLabel: 'Silence → MP3',
    inputLabel: 'Silence Length in Seconds',
    outputLabel: 'Silent MP3 Audio File (.mp3)',
    pill: 'Silence → MP3',
    description: 'Creates a real numbered silent MP3 pause (e.g. 5 seconds) between pieces — works on USB sticks & VLC too.',
    kind: 'pause',
    defaultTitle: 'Pause 5s',
    tutorialId: 'seg_29_quiet_pause',
  },
  {
    id: 'stop',
    group: 'pause-stage',
    name: 'Concert Auto-Pause',
    shortLabel: 'Auto-Pause (No File)',
    inputLabel: 'Pause Label & Optional Screen Message',
    outputLabel: 'Concert Mode Auto-Pause (No File Created)',
    pill: 'Concert Pause · No File',
    description: 'Automatically pauses Concert Mode until you click PLAY or press Spacebar — creates zero MP3 file.',
    kind: 'stop',
    defaultTitle: 'Concert Auto-Pause',
    tutorialId: 'seg_30_concert_auto_pause',
  },
  {
    id: 'slide',
    group: 'pause-stage',
    name: 'Intermission / Live Talk Slide',
    shortLabel: 'Stage Slide (No File)',
    inputLabel: 'Slide Headline & Subtitle',
    outputLabel: 'Concert Mode Stage Screen (No File Created)',
    pill: 'Screen Only · No File',
    description: 'Shows a calm full-screen intermission or live-talk headline in Concert Mode without creating any file.',
    kind: 'slide',
    defaultTitle: 'Tea Intermission',
    tutorialId: 'seg_31_intermission_slide',
  },
] as const;

/** Internal live-linked Joined Segment specs (created ONLY via Left Program Order Rail checkboxes -> Join when "Delete originals" is unchecked). */
export const INTERNAL_JOINED_SEGMENT_SPECS: readonly SegmentTypeSpec[] = [
  {
    id: 'mp3:combine-segments',
    group: 'audio',
    hiddenFromInsertMenu: true,
    name: 'Joined Audio Segments → MP3',
    shortLabel: 'Joined → MP3',
    inputLabel: 'Selected Audio Segments (Live-Linked DAG)',
    outputLabel: 'One Joined MP3 Audio (.mp3)',
    pill: 'Joined Segments → MP3',
    description: 'Live-linked joined MP3 built from selected segments — editing any source segment automatically marks this Needs Rebuild.',
    kind: 'mp3',
    mp3Source: 'combine-segments',
    defaultTitle: 'Joined Audio',
    tutorialId: '04_pauses_reordering',
  },
  {
    id: 'mp4:combine-segments',
    group: 'video',
    hiddenFromInsertMenu: true,
    name: 'Joined Show Segments → MP4',
    shortLabel: 'Joined → MP4',
    inputLabel: 'Selected Segments (Auto-Promoted Video · Live-Linked DAG)',
    outputLabel: 'One Joined 1080p MP4 (.mp4)',
    pill: 'Joined Segments → MP4',
    description: 'Live-linked joined 1080p MP4 built from selected video/audio segments (audio tracks get a clean concert screen).',
    kind: 'mp4',
    mp4Source: 'combine-segments',
    defaultTitle: 'Joined Video',
    tutorialId: '04_pauses_reordering',
  },
] as const;

export const SCENERY_PRESETS: ReadonlyArray<{ id: SceneryPresetId; name: string; desc: string }> = [
  { id: 'concert-hall', name: 'Candlelit Concert Hall', desc: 'Warm aged-oak concert hall glow with soft velvet drapery' },
  { id: 'moonlit-lake', name: 'Moonlit Lake & Pines', desc: 'Serene silver-blue nocturnal lake reflection for nocturnes & adagios' },
  { id: 'golden-forest', name: 'Golden Autumn Forest', desc: 'Warm afternoon sunbeams filtering through amber trees' },
  { id: 'antique-piano', name: 'Antique Piano & Sheet Music', desc: 'Warm ivory keys, classical treble clef & parchment tone' },
  { id: 'starlit-mountains', name: 'Starlit Mountain Horizon', desc: 'Deep twilight indigo peaks beneath a quiet starry sky' },
  { id: 'ocean-sunset', name: 'Calm Ocean Sunset', desc: 'Peaceful dusk horizon with warm gold reflections on calm water' },
];

export const VISUALIZER_STYLES: ReadonlyArray<{ id: VisualizerStyleId; name: string; desc: string }> = [
  { id: 'golden-wave', name: 'Warm Golden Sound Wave', desc: 'Graceful glowing gold waveform flowing in real time to every note' },
  { id: 'brass-bars', name: 'Concert Hall Brass Bars', desc: 'Classic frequency bars rising smoothly across bass, mid, and treble' },
  { id: 'dual-ribbon', name: 'Dual Stereo Ribbon', desc: 'Delicate symmetrical classical ribbon wave for chamber & vocal works' },
];

export const CONCERT_VISUAL_THEMES: ReadonlyArray<{ id: ConcertVisualTheme; name: string }> = [
  { id: 'oak', name: 'Aged Oak & Antique Gold' },
  { id: 'navy', name: 'Midnight Navy & Gold' },
  { id: 'burgundy', name: 'Royal Velvet Burgundy' },
  { id: 'cream', name: 'Classic Cream & Parchment' },
  { id: 'emerald', name: 'Emerald Concert Hall' },
];

const ALL_SEGMENT_SPECS: readonly SegmentTypeSpec[] = [
  ...SEGMENT_TYPE_CATALOG,
  ...INTERNAL_JOINED_SEGMENT_SPECS,
];

const LEGACY_SEGMENT_TYPE_ALIASES: Record<string, SegmentTypeId> = {
  'mp3:youtube-stitch': 'mp3:youtube',
  'mp4:youtube-stitch': 'mp4:youtube',
  'mp3:multi-upload': 'mp3:upload',
  'mp3:multi-video-extract': 'mp3:video-extract',
  'mp4:multi-upload': 'mp4:upload',
};

export function segmentTypeById(id: SegmentTypeId): SegmentTypeSpec {
  const mapped = LEGACY_SEGMENT_TYPE_ALIASES[id] || id;
  return ALL_SEGMENT_SPECS.find((s) => s.id === mapped) || SEGMENT_TYPE_CATALOG[0];
}

export function getSegmentTypeId(item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source'>): SegmentTypeId {
  if (item.kind === 'pause') return 'pause';
  if (item.kind === 'stop') return 'stop';
  if (item.kind === 'slide') return 'slide';
  if (item.kind === 'mp3') {
    const src = item.mp3Source || 'tts';
    if (src === 'youtube-stitch') return 'mp3:youtube';
    if (src === 'multi-upload') return 'mp3:upload';
    if (src === 'multi-video-extract') return 'mp3:video-extract';
    const candidate = `mp3:${src}` as SegmentTypeId;
    if (ALL_SEGMENT_SPECS.some((s) => s.id === candidate)) return candidate;
    return 'mp3:tts';
  }
  const src = item.mp4Source || 'youtube';
  if (src === 'youtube-stitch') return 'mp4:youtube';
  if (src === 'multi-upload') return 'mp4:upload';
  const candidate = `mp4:${src}` as SegmentTypeId;
  if (ALL_SEGMENT_SPECS.some((s) => s.id === candidate)) return candidate;
  return 'mp4:youtube';
}

export function getSegmentTypeMeta(item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source'>): SegmentTypeSpec {
  return segmentTypeById(getSegmentTypeId(item));
}

export function createItemOfSegmentType(
  typeId: SegmentTypeId,
  panelNum: number,
  defaults: {
    voiceId?: string;
    speed?: number;
    accentWarmth?: number;
    pauseSeconds?: number;
    evenVolume?: boolean;
    fadeInOut?: boolean;
    videoResolution?: '720' | '1080' | 'keep';
    transition?: 'cut' | 'crossfade' | 'fadeblack';
  } = {},
): ProgramItem {
  const spec = segmentTypeById(typeId);
  const it = createItem(spec.kind, panelNum, {
    voiceId: defaults.voiceId,
    speed: defaults.speed,
    accentWarmth: defaults.accentWarmth,
    pauseSeconds: defaults.pauseSeconds,
  });
  if (spec.kind === 'pause') {
    it.title = `Pause ${defaults.pauseSeconds ?? 5}s`;
  } else {
    it.title = `${spec.defaultTitle} ${panelNum}`;
  }
  if (defaults.evenVolume !== undefined) {
    it.audioPolish.evenVolume = defaults.evenVolume;
    it.videoPolish.evenVolume = defaults.evenVolume;
  }
  if (defaults.fadeInOut !== undefined) {
    it.audioPolish.fadeInOut = defaults.fadeInOut;
    it.videoPolish.fadeInOut = defaults.fadeInOut;
  }
  if (defaults.videoResolution) it.videoPolish.resolution = defaults.videoResolution;
  if (defaults.transition) it.videoPolish.transition = defaults.transition;

  applySegmentTypeToItem(it, typeId, { keepTitle: true });
  return it;
}

/** Mutates an existing `ProgramItem` cleanly to a chosen `SegmentTypeId` while preserving compatible fields & clearing stale DAG hashes. */
export function applySegmentTypeToItem(
  item: ProgramItem,
  typeId: SegmentTypeId,
  opts: { keepTitle?: boolean } = {},
): void {
  const spec = segmentTypeById(typeId);
  const prevTypeId = getSegmentTypeId(item);
  item.kind = spec.kind;
  if (spec.mp3Source) item.mp3Source = spec.mp3Source;
  if (spec.mp4Source) item.mp4Source = spec.mp4Source;

  // Ensure type-specific defaults exist cleanly (strict 1-clip per segment!)
  if (
    typeId === 'mp3:youtube'
    || typeId === 'mp3:youtube-chapters'
    || typeId === 'mp4:youtube'
    || typeId === 'mp4:youtube-chapters'
    || typeId === 'mp4:yt-visual'
    || typeId === 'mp4:yt-visual-chapters'
  ) {
    if (!Array.isArray(item.clips)) item.clips = [];
    if (typeof item.youtubeUrl !== 'string') item.youtubeUrl = '';
    if (typeId === 'mp3:youtube-chapters' || typeId === 'mp4:youtube-chapters' || typeId === 'mp4:yt-visual-chapters') {
      if (item.youtubeChaptersExploded === undefined) item.youtubeChaptersExploded = false;
    } else {
      delete item.youtubeChaptersExploded;
    }
  }
  if (typeId === 'mp3:tts-music' || typeId === 'mp3:record-music') {
    if (item.bgMusicVolume === undefined) item.bgMusicVolume = 0.16;
  }
  if (typeId === 'mp4:photos') {
    if (!Array.isArray(item.photoSlides)) item.photoSlides = [];
    if (!item.photoSlideDefaultSec) item.photoSlideDefaultSec = 5;
    if (!item.photoTimingMode) item.photoTimingMode = 'fit-audio';
  }
  if (typeId === 'mp4:title-card' && !item.curtainCard) {
    item.curtainCard = defaultCurtainCard(item.title || 'Evening Concert', 'Welcome — Please relax and enjoy the music');
  }
  if (typeId === 'mp4:countdown' && !item.countdownConfig) {
    item.countdownConfig = defaultCountdownConfig();
  }
  if (
    typeId === 'mp4:audio-scenery'
    || typeId === 'mp4:audio-visualizer'
    || typeId === 'mp4:audio-lyrics'
    || typeId === 'mp4:audio-portrait'
    || typeId === 'mp4:tts-portrait'
    || typeId === 'mp4:yt-visual'
    || typeId === 'mp4:yt-visual-chapters'
  ) {
    if (!item.visualEnhance) item.visualEnhance = defaultVisualEnhance();
  }
  if (typeId === 'mp3:combine-segments' || typeId === 'mp4:combine-segments') {
    if (!Array.isArray(item.sourceSegmentIds)) item.sourceSegmentIds = [];
    if (item.combineHideSources === undefined) item.combineHideSources = false;
  }
  if (prevTypeId !== typeId) {
    delete item.builtRawHash;
    delete item.builtFinalHash;
    if (!opts.keepTitle) {
      // Only update generic auto-generated titles
      const genericRe = /^(Audio|Video|Spoken Announcement|Word Speech Reading|Introduction with Music|My Voice Recording|My Voice with Music|YouTube Audio|Audio Track|Extracted Audio|YouTube Video|Video Clip|Photo Tribute|Opening Curtain|Tea Break Countdown|Video Greeting|Scenic Music Piece|Music Visualizer|Song with Lyrics|Song Portrait Video|Narrated Story Card|YouTube Concert Visual|YouTube Audio Medley|Joined Audio Medley|Extracted Audio Medley|Combined Audio Suite|YouTube Video Medley|Joined Video Suite|Combined Concert Video|Enhanced Sound Video)\s+\d+$/i;
      if (genericRe.test((item.title || '').trim())) {
        const m = item.title.match(/(\d+)$/);
        item.title = `${spec.defaultTitle}${m ? ` ${m[1]}` : ''}`;
      }
    }
  }
}

export interface TutorialVideoEntry {
  id: string;
  number: number;
  rev: number;
  category: 'core' | SegmentGroupId;
  segmentTypeId?: SegmentTypeId;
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

const CORE_TUTORIAL_ENTRIES: readonly TutorialVideoEntry[] = [
  {
    id: '01_start_to_finish',
    number: 1,
    rev: 7,
    category: 'core',
    title: 'Overall Program Structure & Intent of Program Builder',
    summary: 'The big picture: Welcome Screen, clean blank-slate workspace with "+ Insert Segment Here", 4 calm Input → Output menus (strict 1 segment = 1 clip), bold INPUT → OUTPUT banners, pale-yellow help tips, Save & Cloud Sync.',
    durationLabel: '1:56',
    fileName: '01_start_to_finish.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}01_start_to_finish.mp4`,
  },
  {
    id: '05_two_card_types',
    number: 2,
    rev: 6,
    category: 'core',
    title: 'Program Notes, Concert Cards & Video Side-Card Slideshows',
    summary: 'How to craft Live On-Screen Concert Cards (full-screen slideshows on Audio AND evenly-spread multi-card right-hand slideshows on Video with instant builds!) vs. detailed Per-Segment Printable Note Cards, plus Word .docx Notes & Folded Booklet printing.',
    durationLabel: '1:31',
    fileName: '05_two_card_types.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}05_two_card_types.mp4`,
  },
  {
    id: '04_pauses_reordering',
    number: 3,
    rev: 8,
    category: 'core',
    title: 'Program Order, Joining Segments, Makefile DAG Builds & 01_ Renumbering',
    summary: 'Managing your show sequence: inserting any of the 27 single-clip segment types anywhere, checking 2+ segments in Program Order to Join them (with auto-video promotion & Delete Originals option), Build Segment, Build Project & 01_ renumbering.',
    durationLabel: '1:35',
    fileName: '04_pauses_reordering.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}04_pauses_reordering.mp4`,
  },
  {
    id: '06_notes_attendance',
    number: 4,
    rev: 5,
    category: 'core',
    title: 'Attendance Guest List, Sign-In Sheets & WhatsApp Invites',
    summary: 'Tracking RSVPs, printing clean Attendance Sign-In Sheets with blank rows, reusing regular guests from past evenings, and sending 1-click WhatsApp invitations & post-concert listening links.',
    durationLabel: '0:54',
    fileName: '06_notes_attendance.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}06_notes_attendance.mp4`,
  },
  {
    id: '07_rehearsal_concert_mode',
    number: 5,
    rev: 11,
    category: 'core',
    title: 'Rehearsal Mode, Concert Mode, Side Cards & Cloud Relay Remote',
    summary: 'Previewing in Rehearsal Mode, auto-maximized concert-hall Display Card fonts, raised tactile console buttons, live Master Volume (− / 80% Mute / +) & Talk-Over Duck (20%), clickable seek bar, Stage Tools (+10s, Restart 0:00 & Live Hall Notices synced to Projector & Audience phones), seamless Full Screen, visual Black Screen curtain without pausing audio, Side Card: On / Off (C), projector-safe Audience QR, and shielded private Dad Remote.',
    durationLabel: '2:02',
    fileName: '07_rehearsal_concert_mode.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}07_rehearsal_concert_mode.mp4`,
  },
  {
    id: '08_usb_transfer_sync_updates',
    number: 6,
    rev: 11,
    category: 'core',
    title: 'Deliver / Export, Portable Concert Player, Sync & Updates',
    summary: 'Whole-Project Build DAG, grouped Deliver / Export menu, Zero-Install Portable Concert Player (Windows & Linux USB / Folder / Streaming ZIP64 with RAM-only PBRELAY1 unlock), Single Concert Package (.zip) handoff, One Long .mp4 Movie, fast resilient Google Drive auto-sync, calm Normal-Mode Encrypted Relay Setup Import & Developer/Admin Mode, Tooltips, About & 1-click Updates.',
    durationLabel: '2:35',
    fileName: '08_usb_transfer_sync_updates.mp4',
    downloadUrl: `${TUTORIAL_RELEASE_BASE}08_usb_transfer_sync_updates.mp4`,
  },
];

const UPDATED_SEG_TUTORIAL_REVS: Record<string, number> = {
  seg_01_spoken_announcement: 4,
  seg_02_read_word_aloud: 4,
  seg_03_voice_over_music: 4,
  seg_06_youtube_audio_clip: 8,
  seg_06b_youtube_chapters_mp3: 2,
  seg_07_audio_file_pc: 6,
  seg_08_extract_audio_pc_video: 6,
  seg_09_youtube_video_clip: 8,
  seg_09b_youtube_chapters_mp4: 2,
  seg_10_video_file_pc: 6,
  seg_15_audio_calm_scenery: 5,
  seg_16_audio_music_visualizer: 5,
  seg_17_audio_lyrics_guide: 5,
  seg_18_song_portrait_cover: 5,
  seg_19_narrated_story_card: 4,
  seg_20_youtube_audio_visuals: 8,
  seg_20b_youtube_chapters_visuals: 2,
  seg_28_swap_video_audio: 4,
};

const SEGMENT_TUTORIAL_ENTRIES: readonly TutorialVideoEntry[] = SEGMENT_TYPE_CATALOG.map((spec, idx) => ({
  id: spec.tutorialId,
  number: CORE_TUTORIAL_ENTRIES.length + idx + 1,
  rev: UPDATED_SEG_TUTORIAL_REVS[spec.tutorialId] || 3,
  category: spec.group,
  segmentTypeId: spec.id,
  title: `${spec.name} (${spec.pill})`,
  summary: `INPUT: ${spec.inputLabel} → OUTPUT: ${spec.outputLabel}. ${spec.description}`,
  durationLabel: '~0:55',
  fileName: `${spec.tutorialId}.mp4`,
  downloadUrl: `${TUTORIAL_RELEASE_BASE}${spec.tutorialId}.mp4`,
}));

export const DESKTOP_TUTORIAL_CATALOG: readonly TutorialVideoEntry[] = [
  ...CORE_TUTORIAL_ENTRIES,
  ...SEGMENT_TUTORIAL_ENTRIES,
];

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
    developerMode: false,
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
    relayUrl: '',
    relayDefaultMaxAudience: 50,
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

/** Formats a friendly, ready-to-paste WhatsApp announcement or reminder message (including Live Audience Concert Cards QR link + code when reserved!). */
export function formatWhatsAppMessage(
  project: Pick<ProgramProject, 'title' | 'eventDate' | 'eventTime' | 'venue' | 'notes' | 'attendance' | 'relayRoom'>,
  kind: 'invite' | 'reminder',
  opts?: { includeRelayCards?: boolean },
): string {
  const lines: string[] = [];
  const relay = opts?.includeRelayCards === false ? undefined : project.relayRoom;
  const hasLiveCards = Boolean(relay?.relayOrigin && relay?.roomId && relay?.guestCode);
  const audienceUrl = hasLiveCards ? `${relay!.relayOrigin.replace(/\/+$/, '')}/a/${relay!.roomId}` : '';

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
    if (hasLiveCards) {
      lines.push('');
      lines.push(`*Follow Tonight's Live Concert Cards on Your Phone (No Audio/Video):*`);
      lines.push(`Link: ${audienceUrl}`);
      lines.push(`Access Code: *${relay!.guestCode}*`);
      lines.push(`_(Open before or during the concert — cards flip automatically with each piece!)_`);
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
    if (hasLiveCards) {
      lines.push('');
      lines.push(`Live Concert Cards on Your Phone: ${audienceUrl}`);
      lines.push(`Access Code: *${relay!.guestCode}*`);
    }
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

/**
 * Deterministic content-addressed filename inside `_program_data/clips/` for a single YouTube clip row.
 * Changes immediately whenever the YouTube video ID, mode, Start/End times, output format (mp3/mp4),
 * or video resolution changes — enabling BOTH:
 * 1) 0-second cache reuse when other clips are edited or reordered, AND
 * 2) Exact-length built-clip preview detection (if the file isn't on disk, those exact times haven't been built yet!).
 */
export function computeYouTubeClipFilename(
  item: Pick<ProgramItem, 'kind' | 'mp4Source' | 'clips' | 'videoPolish'>,
  clipIndex: number,
): string | null {
  const row = item.clips?.[clipIndex];
  if (!row) return null;
  const rawUrl = effectiveClipUrl(item.clips, clipIndex);
  const link = parseLink(rawUrl);
  if (!link || link.kind !== 'video') return null;
  const chk = validateYouTubeClip(row);
  if (!chk.valid) return null;
  const isAudio = item.kind === 'mp3' || (item.kind === 'mp4' && (item.mp4Source === 'yt-visual' || item.mp4Source === 'yt-visual-chapters'));
  const ext: 'mp3' | 'mp4' = isAudio ? 'mp3' : 'mp4';
  const startSec = row.mode === 'range' ? (chk.startSec ?? 0) : 0;
  const endSec = row.mode === 'range'
    ? chk.endSec
    : (row.mode === 'from-start' ? Math.max(1, Number(row.firstSeconds) || 60) : null);
  const spec: Record<string, unknown> = {
    v: 1,
    videoId: link.id,
    ext,
    mode: row.mode,
    startSec: Math.round(startSec * 100) / 100,
    endSec: endSec !== null ? Math.round(endSec * 100) / 100 : null,
    ...(ext === 'mp4' ? { res: item.videoPolish?.resolution || '720' } : {}),
  };
  const safeId = link.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'yt';
  const hash = fnv1aDualHex(JSON.stringify(spec)).slice(0, 12);
  return `ytc_${safeId}_${hash}.${ext}`;
}

export interface SegmentDagOpts {
  pronunciationEnabled?: boolean;
  pronunciationRules?: readonly PronunciationRule[];
  /** Non-empty token when a freshly recorded in-memory microphone or webcam take awaits Build Segment. */
  pendingMicToken?: string;
  /** Optional map of itemId -> pending in-memory mic/webcam take token. */
  pendingMicTokens?: ReadonlyMap<string, string>;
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
  /** Upstream source segment IDs that must be built first (non-empty for `combine-segments` with stale/unbuilt sources). */
  staleSourceIds?: string[];
}

/** Returns true if making `combinerId` depend on `candidateSourceId` would introduce a cycle in the segment DAG. */
export function wouldCreateSegmentCycle(
  items: readonly ProgramItem[],
  combinerId: string,
  candidateSourceId: string,
): boolean {
  if (!combinerId || !candidateSourceId) return true;
  if (combinerId === candidateSourceId) return true;
  const byId = new Map(items.map((it) => [it.id, it]));
  const visited = new Set<string>();
  const stack: string[] = [candidateSourceId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === combinerId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const node = byId.get(cur);
    if (node && isCombineSegment(node)) {
      for (const dep of node.sourceSegmentIds || []) {
        if (dep && !visited.has(dep)) stack.push(dep);
      }
    }
  }
  return false;
}

/**
 * Returns playable segment IDs in strict topological dependency order (all upstream source segments strictly
 * before any downstream `Combine Existing Segments` segment that references them!).
 * When `targetIds` is provided, returns the minimal topological closure covering those targets + all transitive dependencies.
 */
export function getTopologicalBuildOrder(
  items: readonly ProgramItem[],
  targetIds?: readonly string[],
): string[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const order: string[] = [];

  const visit = (id: string) => {
    if (visited.has(id) || visiting.has(id)) return;
    const it = byId.get(id);
    if (!it || !isPlayableKind(it.kind)) return;
    visiting.add(id);
    if (isCombineSegment(it)) {
      for (const dep of it.sourceSegmentIds || []) {
        if (dep && dep !== id && byId.has(dep)) visit(dep);
      }
    }
    visiting.delete(id);
    visited.add(id);
    order.push(id);
  };

  const roots = targetIds && targetIds.length
    ? targetIds
    : items.filter((it) => isPlayableKind(it.kind)).map((it) => it.id);
  for (const id of roots) visit(id);
  return order;
}

function serializeFullAudioPolish(p: ProgramItem['audioPolish'] | undefined) {
  return {
    ev: Boolean(p?.evenVolume),
    fd: Boolean(p?.fadeInOut),
    tr: Boolean(p?.trimSilence),
    sp: p?.soundPreset || 'none',
    gp: Number((Number(p?.gapSeconds) || 0).toFixed(2)),
    cf: Number((Number(p?.crossfadeSeconds) || 0).toFixed(2)),
    spd: Number((Number(p?.speed) || 1).toFixed(3)),
    t0: Number((Number(p?.trimStartSec) || 0).toFixed(2)),
    t1: Number((Number(p?.trimEndSec) || 0).toFixed(2)),
  };
}

function serializeFullVideoPolish(p: ProgramItem['videoPolish'] | undefined) {
  return {
    tr: p?.transition || 'crossfade',
    ts: Number((Number(p?.transitionSec) || 0).toFixed(2)),
    res: p?.resolution || '720',
    ev: Boolean(p?.evenVolume),
    fd: Boolean(p?.fadeInOut),
    sp: Number((Number(p?.speed) || 1).toFixed(3)),
    lk: p?.look || 'none',
    t0: Number((Number(p?.trimStartSec) || 0).toFixed(2)),
    t1: Number((Number(p?.trimEndSec) || 0).toFixed(2)),
    rs: Boolean(p?.removeSilence),
    wm: p?.watermarkText || '',
    tc: p?.titleCard?.enabled ? p.titleCard : null,
  };
}

function computeSingleSegmentFingerprints(
  item: ProgramItem,
  opts: SegmentDagOpts,
  depFinalHashes?: ReadonlyMap<string, string>,
): SegmentFingerprints {
  let rawSpec: unknown;
  const pendingTok = opts.pendingMicTokens?.get(item.id) ?? opts.pendingMicToken ?? '';

  if (item.kind === 'pause') {
    rawSpec = { k: 'pause', sec: Number(item.pauseSeconds) || 5 };
  } else if (item.kind === 'mp3') {
    const src = item.mp3Source || 'tts';
    const fullPolish = serializeFullAudioPolish(item.audioPolish);
    const hasTrim = fullPolish.t0 > 0 || fullPolish.t1 > 0;
    const uploadPolish = (item.audioPolishEnabled || hasTrim) ? fullPolish : null;

    if (src === 'tts' || src === 'docx-tts') {
      const rawNarration = richHtmlToNarration(item.ttsHtml || '');
      const spoken = applyPronunciationRules(
        rawNarration,
        opts.pronunciationRules || [],
        opts.pronunciationEnabled !== false,
      );
      rawSpec = {
        k: 'mp3',
        src,
        docx: src === 'docx-tts' ? (item.docxSourceFile || '') : '',
        text: spoken,
        voice: item.voiceId || 'in_ananya',
        speed: clampPaceSpeed(item.speed || 0.96),
        warmth: Number((item.accentWarmth ?? 0.16).toFixed(3)),
        polish: item.audioPolishEnabled ? fullPolish : null,
        ...(rawNarration.includes('[[pause:') ? { pauseAcc: 2 } : {}),
      };
    } else if (src === 'tts-music') {
      const rawNarration = richHtmlToNarration(item.ttsHtml || '');
      const spoken = applyPronunciationRules(
        rawNarration,
        opts.pronunciationRules || [],
        opts.pronunciationEnabled !== false,
      );
      rawSpec = {
        k: 'mp3',
        src: 'tts-music',
        text: spoken,
        voice: item.voiceId || 'in_ananya',
        speed: clampPaceSpeed(item.speed || 0.96),
        warmth: Number((item.accentWarmth ?? 0.16).toFixed(3)),
        bg: item.bgMusicFile || '',
        bgVol: Number((item.bgMusicVolume ?? 0.16).toFixed(3)),
        polish: fullPolish,
        ...(rawNarration.includes('[[pause:') ? { pauseAcc: 2 } : {}),
      };
    } else if (src === 'record' || src === 'record-music') {
      rawSpec = {
        k: 'mp3',
        src,
        up: item.uploadedMediaFile || '',
        mic: pendingTok,
        bg: src === 'record-music' ? (item.bgMusicFile || '') : '',
        bgVol: src === 'record-music' ? Number((item.bgMusicVolume ?? 0.16).toFixed(3)) : 0,
        polish: fullPolish,
      };
    } else if (src === 'youtube' || src === 'youtube-chapters' || src === 'youtube-stitch') {
      const clips = (item.clips || []).slice(0, src === 'youtube-stitch' ? undefined : 1);
      rawSpec = {
        k: 'mp3',
        src,
        ex: src === 'youtube-chapters' ? Boolean(item.youtubeChaptersExploded) : undefined,
        clips: clips.map((c, idx) => ({
          u: effectiveClipUrl(clips, idx) || getPrimaryYouTubeUrl(item),
          m: c.mode || 'whole',
          s: (c.startText || '').trim(),
          e: (c.endText || '').trim(),
          f: Number(c.firstSeconds) || 0,
          lbl: (c.label || '').trim(),
        })),
        polish: fullPolish,
      };
    } else if (src === 'video-extract') {
      const lClips = getEffectiveLocalClips(item);
      rawSpec = {
        k: 'mp3',
        src: 'video-extract',
        lclips: lClips.map((c) => ({ f: c.file, m: c.mode, s: (c.startText || '').trim(), e: (c.endText || '').trim(), fs: Number(c.firstSeconds) || 0, lbl: (c.label || '').trim() })),
        polish: fullPolish,
      };
    } else if (src === 'multi-upload' || src === 'multi-video-extract') {
      const lClips = getEffectiveLocalClips(item);
      rawSpec = {
        k: 'mp3',
        src,
        lclips: lClips.map((c) => ({ f: c.file, m: c.mode, s: (c.startText || '').trim(), e: (c.endText || '').trim(), fs: Number(c.firstSeconds) || 0, lbl: (c.label || '').trim() })),
        polish: fullPolish,
      };
    } else if (src === 'combine-segments') {
      const deps = (item.sourceSegmentIds || []).map((sid) => ({
        id: sid,
        h: depFinalHashes?.get(sid) || 'missing',
      }));
      rawSpec = {
        k: 'mp3',
        src: 'combine-segments',
        deps,
        polish: fullPolish,
      };
    } else {
      const lClips = getEffectiveLocalClips(item);
      const needsLocalProc = lClips.length > 1 || lClips.some((c) => c.mode !== 'whole');
      rawSpec = {
        k: 'mp3',
        src: 'upload',
        lclips: lClips.map((c) => ({ f: c.file, m: c.mode, s: (c.startText || '').trim(), e: (c.endText || '').trim(), fs: Number(c.firstSeconds) || 0, lbl: (c.label || '').trim() })),
        polish: needsLocalProc ? fullPolish : uploadPolish,
      };
    }
  } else if (item.kind === 'mp4') {
    const src = item.mp4Source || 'youtube';
    const fullVPolish = serializeFullVideoPolish(item.videoPolish);
    const hasVTrim = fullVPolish.t0 > 0 || fullVPolish.t1 > 0;
    const uploadVPolish = (item.videoPolishEnabled || hasVTrim) ? fullVPolish : null;

    if (src === 'youtube' || src === 'youtube-chapters' || src === 'youtube-stitch') {
      const clips = (item.clips || []).slice(0, src === 'youtube-stitch' ? undefined : 1);
      rawSpec = {
        k: 'mp4',
        src,
        ex: src === 'youtube-chapters' ? Boolean(item.youtubeChaptersExploded) : undefined,
        clips: clips.map((c, idx) => ({
          u: effectiveClipUrl(clips, idx) || getPrimaryYouTubeUrl(item),
          m: c.mode || 'whole',
          s: (c.startText || '').trim(),
          e: (c.endText || '').trim(),
          f: Number(c.firstSeconds) || 0,
          lbl: (c.label || '').trim(),
        })),
        polish: fullVPolish,
      };
    } else if (src === 'multi-upload') {
      const lClips = getEffectiveLocalClips(item);
      rawSpec = {
        k: 'mp4',
        src: 'multi-upload',
        lclips: lClips.map((c) => ({ f: c.file, m: c.mode, s: (c.startText || '').trim(), e: (c.endText || '').trim(), fs: Number(c.firstSeconds) || 0, lbl: (c.label || '').trim() })),
        polish: fullVPolish,
      };
    } else if (src === 'photos') {
      rawSpec = {
        k: 'mp4',
        src: 'photos',
        slides: (item.photoSlides || []).map((s) => ({
          img: s.imageFile,
          cap: (s.caption || '').trim(),
          dur: Number(s.durationSec) || 0,
        })),
        defSec: Number(item.photoSlideDefaultSec) || 5,
        mode: item.photoTimingMode || 'fit-audio',
        aud: item.photoAudioFile || '',
        polish: fullVPolish,
      };
    } else if (src === 'title-card') {
      const cc = item.curtainCard || defaultCurtainCard();
      rawSpec = {
        k: 'mp4',
        src: 'title-card',
        th: cc.theme,
        hl: (cc.headline || '').trim(),
        sub: (cc.subtitle || '').trim(),
        ft: (cc.footer || '').trim(),
        img: cc.imageFile || '',
        dur: Number(cc.durationSec) || 7,
        am: cc.audioMode || 'chime',
        af: cc.audioFile || '',
        polish: fullVPolish,
      };
    } else if (src === 'countdown') {
      const cd = item.countdownConfig || defaultCountdownConfig();
      rawSpec = {
        k: 'mp4',
        src: 'countdown',
        th: cd.theme,
        hl: (cd.headline || '').trim(),
        sub: (cd.subtitle || '').trim(),
        dur: Number(cd.durationSec) || 300,
        mus: cd.musicFile || '',
        ch: cd.endChime !== false,
        polish: fullVPolish,
      };
    } else if (src === 'webcam') {
      rawSpec = {
        k: 'mp4',
        src: 'webcam',
        up: item.uploadedMediaFile || '',
        cam: pendingTok,
        polish: fullVPolish,
      };
    } else if (src === 'audio-scenery' || src === 'audio-visualizer' || src === 'audio-lyrics' || src === 'audio-portrait') {
      const ve = item.visualEnhance || defaultVisualEnhance();
      const lClips = getEffectiveLocalClips(item);
      const aJoin = serializeFullAudioPolish(item.audioPolish);
      rawSpec = {
        k: 'mp4',
        src,
        lclips: lClips.map((c) => ({ f: c.file, m: c.mode, s: (c.startText || '').trim(), e: (c.endText || '').trim(), fs: Number(c.firstSeconds) || 0, lbl: (c.label || '').trim() })),
        aj: lClips.length > 1 ? { gp: aJoin.gp, cf: aJoin.cf } : null,
        t: (item.title || '').trim(),
        a: (item.artist || '').trim(),
        sc: ve.sceneryPreset,
        vs: ve.visualizerStyle,
        th: ve.theme,
        gm: Boolean(ve.gentleMotion),
        ov: Boolean(ve.showTitleOverlay),
        img: ve.portraitImageFile || '',
        cap: (ve.portraitCaption || '').trim(),
        lyr: src === 'audio-lyrics' ? (ve.lyricsText || '') : '',
        lm: ve.lyricsMode,
        polish: fullVPolish,
      };
    } else if (src === 'tts-portrait') {
      const ve = item.visualEnhance || defaultVisualEnhance();
      const rawNarration = richHtmlToNarration(item.ttsHtml || '');
      const spoken = applyPronunciationRules(
        rawNarration,
        opts.pronunciationRules || [],
        opts.pronunciationEnabled !== false,
      );
      rawSpec = {
        k: 'mp4',
        src: 'tts-portrait',
        text: spoken,
        voice: item.voiceId || 'in_ananya',
        speed: clampPaceSpeed(item.speed || 0.96),
        warmth: Number((item.accentWarmth ?? 0.16).toFixed(3)),
        t: (item.title || '').trim(),
        a: (item.artist || '').trim(),
        th: ve.theme,
        img: ve.portraitImageFile || '',
        cap: (ve.portraitCaption || '').trim(),
        polish: fullVPolish,
        ...(rawNarration.includes('[[pause:') ? { pauseAcc: 2 } : {}),
      };
    } else if (src === 'yt-visual' || src === 'yt-visual-chapters') {
      const ve = item.visualEnhance || defaultVisualEnhance();
      const clips = (item.clips || []).slice(0, 1);
      rawSpec = {
        k: 'mp4',
        src,
        ex: src === 'yt-visual-chapters' ? Boolean(item.youtubeChaptersExploded) : undefined,
        clips: clips.map((c, idx) => ({
          u: effectiveClipUrl(clips, idx) || getPrimaryYouTubeUrl(item),
          m: c.mode || 'whole',
          s: (c.startText || '').trim(),
          e: (c.endText || '').trim(),
          f: Number(c.firstSeconds) || 0,
          lbl: (c.label || '').trim(),
        })),
        t: (item.title || '').trim(),
        a: (item.artist || '').trim(),
        vk: ve.ytVisualKind,
        sc: ve.sceneryPreset,
        vs: ve.visualizerStyle,
        th: ve.theme,
        gm: Boolean(ve.gentleMotion),
        ov: Boolean(ve.showTitleOverlay),
        img: ve.portraitImageFile || '',
        cap: (ve.portraitCaption || '').trim(),
        polish: fullVPolish,
      };
    } else if (src === 'video-swap-audio') {
      rawSpec = {
        k: 'mp4',
        src: 'video-swap-audio',
        vid: item.uploadedMediaFile || '',
        aud: item.bgMusicFile || '',
        polish: fullVPolish,
      };
    } else if (src === 'combine-segments') {
      const deps = (item.sourceSegmentIds || []).map((sid) => ({
        id: sid,
        h: depFinalHashes?.get(sid) || 'missing',
      }));
      rawSpec = {
        k: 'mp4',
        src: 'combine-segments',
        deps,
        polish: fullVPolish,
      };
    } else {
      const lClips = getEffectiveLocalClips(item);
      const needsLocalProc = lClips.length > 1 || lClips.some((c) => c.mode !== 'whole');
      rawSpec = {
        k: 'mp4',
        src: 'upload',
        lclips: lClips.map((c) => ({ f: c.file, m: c.mode, s: (c.startText || '').trim(), e: (c.endText || '').trim(), fs: Number(c.firstSeconds) || 0, lbl: (c.label || '').trim() })),
        polish: needsLocalProc ? fullVPolish : uploadVPolish,
      };
    }
  } else {
    rawSpec = { k: item.kind };
  }

  const rawHash = fnv1aDualHex(JSON.stringify(rawSpec));
  const cards = item.displayCards || [];
  const allowCards = supportsOnScreenDisplayCards(item);
  const hasDisplayCards = allowCards && (
    (item.kind === 'mp3' && cards.length > 0)
    || (item.kind === 'mp4' && cards.length > 0)
  );

  // Stage-2 depends on Stage-1 rawHash + Display Card rendering inputs ONLY.
  // Reordering segments, Printed Booklet Notes (`programNoteHtml`), and Private Speaking Notes NEVER change finalHash!
  const cardSpec = hasDisplayCards
    ? {
        rawHash,
        renderEngine: 'card-autofit-v2',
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

/**
 * Evaluates Stage-1 (`rawHash`) & Stage-2 (`finalHash`) fingerprints for EVERY segment in a project
 * in strict topological order so multi-level `Combine Existing Segments` targets cascade upstream changes automatically!
 */
export function computeSegmentFingerprintsMap(
  items: readonly ProgramItem[],
  opts: ProjectDagOpts = {},
): Map<string, SegmentFingerprints> {
  const byId = new Map(items.map((it) => [it.id, it]));
  const topo = getTopologicalBuildOrder(items);
  const out = new Map<string, SegmentFingerprints>();
  const finalMap = new Map<string, string>();

  for (const id of topo) {
    const it = byId.get(id);
    if (!it) continue;
    const segOpts: SegmentDagOpts = {
      pronunciationEnabled: opts.pronunciationEnabled,
      pronunciationRules: opts.pronunciationRules,
      pendingMicTokens: opts.pendingMicTokens,
      pendingMicToken: opts.pendingMicItemId && opts.pendingMicItemId === it.id ? opts.pendingMicToken : undefined,
    };
    const fp = computeSingleSegmentFingerprints(it, segOpts, finalMap);
    out.set(id, fp);
    finalMap.set(id, fp.finalHash);
  }
  for (const it of items) {
    if (!out.has(it.id)) {
      const fp = computeSingleSegmentFingerprints(it, opts, finalMap);
      out.set(it.id, fp);
      finalMap.set(it.id, fp.finalHash);
    }
  }
  return out;
}

/** Computes deterministic Stage-1 (base media) & Stage-2 (final file w/ Display Cards) fingerprints for a segment. */
export function computeSegmentFingerprints(
  item: ProgramItem,
  opts: SegmentDagOpts = {},
  allItems?: readonly ProgramItem[],
): SegmentFingerprints {
  if (allItems && isCombineSegment(item)) {
    const map = computeSegmentFingerprintsMap(allItems, opts);
    return map.get(item.id) || computeSingleSegmentFingerprints(item, opts);
  }
  return computeSingleSegmentFingerprints(item, opts);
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
  const hidden = getBuildingBlockSourceIds(project.items);
  const visiblePlayableTotal = project.items.filter((it) => isPlayableKind(it.kind) && !hidden.has(it.id)).length;
  const pad = Math.max(2, String(Math.max(1, visiblePlayableTotal)).length);
  const fpMap = computeSegmentFingerprintsMap(project.items, opts);
  let serialIdx = 0;

  const orderedItems = project.items.map((it) => {
    const playable = isPlayableKind(it.kind);
    const isHiddenSource = hidden.has(it.id);
    const serialLabel = playable && !isHiddenSource ? String(serialIdx + 1).padStart(pad, '0') : (isHiddenSource ? 'SOURCE' : '');
    const fileName = playable && !isHiddenSource ? itemFilename(serialIdx, visiblePlayableTotal, it, true) : '';
    if (playable && !isHiddenSource) serialIdx++;
    const fp = playable ? fpMap.get(it.id) : null;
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
 */
export function seedLegacyBuildHashes(
  project: ProgramProject,
  built: Record<string, { diskFile?: string; rawFile?: string } | undefined>,
  opts: ProjectDagOpts = {},
): boolean {
  let changed = false;
  const fpMap = computeSegmentFingerprintsMap(project.items, opts);
  for (const it of project.items) {
    if (!isPlayableKind(it.kind)) continue;
    if (!built?.[it.id]?.diskFile) continue;
    if (it.builtFinalHash && it.builtRawHash) continue;
    const fp = fpMap.get(it.id) || computeSegmentFingerprints(it, opts, project.items);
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
        const ev = evaluateSegmentBuildStatus(it, b, null, opts, project.items, built, null);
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

/** Evaluates strict whole-project Makefile DAG status (`empty` | `ready` | `needs-build`), returning pending segments in topological build order! */
export function evaluateProjectBuildStatus(
  project: ProgramProject,
  built: Record<string, { diskFile?: string; rawFile?: string } | undefined> | undefined | null,
  rawBuilt: Record<string, { rawFile?: string } | undefined> | undefined | null,
  opts: ProjectDagOpts = {},
): ProjectBuildEval {
  const playableItems = project.items.filter((it) => isPlayableKind(it.kind));
  const playableCount = playableItems.length;
  const hidden = getBuildingBlockSourceIds(project.items);
  const visiblePlayable = playableItems.filter((it) => !hidden.has(it.id));
  const pad = Math.max(2, String(Math.max(1, visiblePlayable.length)).length);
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

  // Compute display serial labels for visible items (building-block sources show "SRC")
  const labelMap = new Map<string, { serialLabel: string; fileName: string }>();
  let vIdx = 0;
  for (const it of playableItems) {
    if (hidden.has(it.id)) {
      labelMap.set(it.id, { serialLabel: 'SRC', fileName: `${it.title || it.id} (Source)` });
    } else {
      labelMap.set(it.id, {
        serialLabel: String(vIdx + 1).padStart(pad, '0'),
        fileName: itemFilename(vIdx, visiblePlayable.length, it, true),
      });
      vIdx++;
    }
  }

  // Evaluate in strict topological order so pendingSegments ALWAYS builds upstream sources BEFORE downstream Combine segments!
  const topoOrder = getTopologicalBuildOrder(project.items);
  const byId = new Map(project.items.map((it) => [it.id, it]));
  const pendingSegments: PendingSegmentSummary[] = [];
  let readySegmentCount = 0;

  for (const id of topoOrder) {
    const it = byId.get(id);
    if (!it || !isPlayableKind(it.kind)) continue;
    const segOpts: SegmentDagOpts = {
      pronunciationEnabled: opts.pronunciationEnabled,
      pronunciationRules: opts.pronunciationRules,
      pendingMicTokens: opts.pendingMicTokens,
      pendingMicToken: opts.pendingMicItemId && opts.pendingMicItemId === it.id ? opts.pendingMicToken : undefined,
    };
    const ev = evaluateSegmentBuildStatus(it, built?.[it.id], rawBuilt?.[it.id], segOpts, project.items, built, rawBuilt);
    if (ev.status === 'ready') {
      readySegmentCount++;
    } else {
      const meta = labelMap.get(it.id) || { serialLabel: '00', fileName: it.title || it.id };
      pendingSegments.push({
        id: it.id,
        serialLabel: meta.serialLabel,
        title: it.title || meta.fileName,
        fileName: meta.fileName,
        reason: ev.reason,
      });
    }
  }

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

/** Evaluates Makefile DAG status (`ready` vs `needs-build`), upstream Combine dependencies, and fast Stage-2 card-only eligibility. */
export function evaluateSegmentBuildStatus(
  item: ProgramItem,
  builtInfo: { diskFile?: string; rawFile?: string } | undefined | null,
  rawInfo: { rawFile?: string } | undefined | null,
  opts: SegmentDagOpts = {},
  allItems?: readonly ProgramItem[],
  builtMap?: Record<string, { diskFile?: string; rawFile?: string } | undefined> | undefined | null,
  rawBuiltMap?: Record<string, { rawFile?: string } | undefined> | undefined | null,
): SegmentBuildEval {
  const { rawHash, finalHash } = computeSegmentFingerprints(item, opts, allItems);
  if (!isPlayableKind(item.kind)) {
    return { status: 'ready', needsRawBuild: false, needsCardBakeOnly: false, reason: 'No file needed', rawHash, finalHash };
  }

  // Strict YouTube With Chapters vs Without Chapters & Single-Clip checks in the Super Makefile DAG!
  if (isYouTubeWithChaptersSegment(item) && !item.youtubeChaptersExploded) {
    return {
      status: 'needs-build',
      needsRawBuild: true,
      needsCardBakeOnly: false,
      reason: 'Paste a YouTube video with chapters and choose chapters first',
      rawHash,
      finalHash,
    };
  }
  if (isYouTubeClipSegment(item) && (!getPrimaryYouTubeUrl(item) || !item.clips || item.clips.length === 0)) {
    return {
      status: 'needs-build',
      needsRawBuild: true,
      needsCardBakeOnly: false,
      reason: 'Paste a YouTube video link before building',
      rawHash,
      finalHash,
    };
  }
  if (isLocalClipSegment(item) && !item.uploadedMediaFile && getEffectiveLocalClips(item).filter((c) => Boolean(c.file)).length === 0) {
    return {
      status: 'needs-build',
      needsRawBuild: true,
      needsCardBakeOnly: false,
      reason: 'Choose an audio or video file from your computer before building',
      rawHash,
      finalHash,
    };
  }

  // Catch invalid YouTube OR local PC-file clip ranges (e.g. Start 0:18 >= End 0:15) immediately in the Super Makefile DAG!
  const invalidYtClip = validateItemYouTubeClips(item);
  if (invalidYtClip) {
    return {
      status: 'needs-build',
      needsRawBuild: true,
      needsCardBakeOnly: false,
      reason: `Fix Clip ${invalidYtClip.clipIndex + 1} time range (${invalidYtClip.check.error}) before building`,
      rawHash,
      finalHash,
    };
  }
  const invalidLocalClip = validateItemLocalClips(item);
  if (invalidLocalClip) {
    return {
      status: 'needs-build',
      needsRawBuild: true,
      needsCardBakeOnly: false,
      reason: `Fix Clip ${invalidLocalClip.clipIndex + 1} time range (${invalidLocalClip.check.error}) before building`,
      rawHash,
      finalHash,
    };
  }

  // Topological upstream check for `Combine Existing Segments`!
  const staleSourceIds: string[] = [];
  if (isCombineSegment(item) && allItems) {
    const byId = new Map(allItems.map((x) => [x.id, x]));
    const srcIds = item.sourceSegmentIds || [];
    for (const sid of srcIds) {
      const src = byId.get(sid);
      if (!src) {
        return {
          status: 'needs-build',
          needsRawBuild: true,
          needsCardBakeOnly: false,
          reason: 'A source segment was removed — update the combined segment list & rebuild',
          rawHash,
          finalHash,
        };
      }
      if (builtMap !== undefined) {
        const srcEv = evaluateSegmentBuildStatus(src, builtMap?.[sid], rawBuiltMap?.[sid], opts, allItems, builtMap, rawBuiltMap);
        if (srcEv.status !== 'ready') staleSourceIds.push(sid);
      }
    }
    if (staleSourceIds.length > 0) {
      const firstSrc = byId.get(staleSourceIds[0]);
      return {
        status: 'needs-build',
        needsRawBuild: true,
        needsCardBakeOnly: false,
        reason: `Source segment "${firstSrc?.title || staleSourceIds[0]}" needs build — click Build Segment to build dependencies & combine`,
        rawHash,
        finalHash,
        staleSourceIds,
      };
    }
  }

  const hasDiskFile = Boolean(builtInfo?.diskFile);
  if (!hasDiskFile) {
    return { status: 'needs-build', needsRawBuild: true, needsCardBakeOnly: false, reason: 'Not built yet — click Build Segment', rawHash, finalHash };
  }
  const pendingTok = opts.pendingMicTokens?.get(item.id) ?? opts.pendingMicToken ?? '';
  if (
    ((item.kind === 'mp3' && (item.mp3Source === 'record' || item.mp3Source === 'record-music'))
      || (item.kind === 'mp4' && item.mp4Source === 'webcam'))
    && pendingTok
  ) {
    return { status: 'needs-build', needsRawBuild: true, needsCardBakeOnly: false, reason: 'New recording ready — click Build Segment to save & polish', rawHash, finalHash };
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

export interface JoinSegmentsStandaloneOpts {
  sourceIds: string[];
  title: string;
  outputKind: 'mp3' | 'mp4';
  audioCrossfadeSec?: number;
  audioGapSec?: number;
  videoTransition?: 'cut' | 'crossfade' | 'fadeblack';
  videoTransitionSec?: number;
  deleteOriginals: boolean;
}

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

  // Built item disk I/O, Voice/Webcam Recording & Undo Trash
  saveBuiltItemBytes(dir: string, itemId: string, bytes: Uint8Array, ext: 'mp3' | 'mp4', isRaw?: boolean): Promise<LoadedProjectState>;
  saveRecordedVoiceForItem(dir: string, project: ProgramProject, itemId: string, audioBytes: Uint8Array, ext: string): Promise<LoadedProjectState>;
  saveRecordedWebcamForItem(dir: string, project: ProgramProject, itemId: string, videoBytes: Uint8Array, ext: string): Promise<LoadedProjectState>;
  importUploadedMediaForItem(dir: string, itemId: string, kind: 'mp3' | 'mp4' | 'video-extract'): Promise<{ state: LoadedProjectState; copiedFile: string; durationSec: number } | null>;
  importMultipleMediaForItem(dir: string, itemId: string, kind: 'audio' | 'video'): Promise<{ state: LoadedProjectState; copiedFiles: string[] } | null>;
  importExtraAudioForItem(dir: string, itemId: string, purpose: 'bg-music' | 'photo-audio' | 'curtain-audio' | 'countdown-music' | 'swap-audio'): Promise<{ state: LoadedProjectState; copiedFile: string; durationSec: number } | null>;
  importDocxForTtsItem(dir: string, itemId: string): Promise<{ fileName: string; html: string } | null>;
  pickLobbyMusicForProject(dir: string, project: ProgramProject): Promise<{ state: LoadedProjectState; fileName: string } | null>;
  clearLobbyMusicForProject(dir: string, project: ProgramProject): Promise<LoadedProjectState>;
  chooseDefaultLobbyMusic(): Promise<{ path: string; name: string } | null>;
  clearDefaultLobbyMusic(): Promise<DesktopSettings>;
  applyDefaultLobbyMusicToProject(dir: string, project: ProgramProject): Promise<LoadedProjectState | null>;
  stashDeletedItem(dir: string, itemId: string): Promise<void>;
  restoreStashedItem(dir: string, itemId: string, project: ProgramProject): Promise<LoadedProjectState>;
  reconcileSerialFiles(dir: string, project: ProgramProject): Promise<LoadedProjectState>;
  getProjectMediaUrl(dir: string, relPath: string): string;

  // Native YouTube + FFmpeg + Visual Builders + Combine + Display Card Baking + Pre-Show Tools
  fetchYouTubeMeta(url: string): Promise<YtVideoMeta>;
  resolveYouTubeStreamUrl(url: string): Promise<{ streamUrl: string; durationSec: number }>;
  buildYouTubeItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildAudioOrVideoUploadItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildMultiUploadItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildTtsWithMusicItem(dir: string, project: ProgramProject, itemId: string, speechBytes: Uint8Array): Promise<LoadedProjectState>;
  buildTtsPortraitItem(dir: string, project: ProgramProject, itemId: string, speechBytes: Uint8Array): Promise<LoadedProjectState>;
  buildPhotoTributeItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildTitleCurtainItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildCountdownItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildVisualEnhanceItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildVideoSwapAudioItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  buildCombinedSegmentsItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  joinSegmentsStandalone(dir: string, project: ProgramProject, opts: JoinSegmentsStandaloneOpts): Promise<{ state: LoadedProjectState; newItemId: string }>;
  buildSilenceItem(dir: string, project: ProgramProject, itemId: string, seconds: number): Promise<LoadedProjectState>;
  bakeDisplayCardsForItem(dir: string, project: ProgramProject, itemId: string): Promise<LoadedProjectState>;
  balanceVolumeWholeShow(dir: string, project: ProgramProject): Promise<LoadedProjectState>;
  runPreShowCheck(dir: string, project: ProgramProject): Promise<ShowCheckReport>;
  finalizeProjectBuild(dir: string, project: ProgramProject): Promise<{ state: LoadedProjectState; report: ShowCheckReport }>;

  // History ("Already Played Before?"), Repertoire Archive & Reuse Across All Past Shows
  findAlreadyPlayed(currentDir: string, query: { urls?: string[]; title?: string }): Promise<PastShowMatch[]>;
  searchPastShows(currentDir: string, query: string): Promise<PastShowMatch[]>;
  getRepertoireArchive(): Promise<RepertoireArchiveReport>;
  reuseItemFromPastShow(targetDir: string, targetProject: ProgramProject, sourceDir: string, sourceItemId: string, insertAtIndex?: number): Promise<LoadedProjectState>;
  importRegularGuestsFromPastShow(targetDir: string, sourceDir: string): Promise<AttendanceGuest[]>;

  // Program Notes (Word .docx Editor, Assets, Wikipedia, Printing & PDFs)
  saveProgramNotesDocx(dir: string, project: ProgramProject): Promise<{ docxPath: string }>;
  uploadExistingWordHandout(dir: string, project: ProgramProject): Promise<{ project: ProgramProject; importedHtml: string; originalName: string } | null>;
  openProgramNotesInWord(dir: string): Promise<void>;
  pickAndStoreImage(dir: string, bucket: 'card_images' | 'notes_images'): Promise<{ relFile: string; url: string } | null>;
  pickAndStoreImages(dir: string, bucket: 'card_images' | 'notes_images'): Promise<Array<{ relFile: string; url: string }>>;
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
  exportWholeShowMovie(dir: string, project: ProgramProject, opts?: WholeShowMovieOpts): Promise<{ moviePath: string; durationSec: number } | null>;
  exportAudienceTakeHomePack(dir: string, project: ProgramProject): Promise<{ destDir: string } | null>;

  // Concert Mode (Dual-Screen Stage, Native Full Screen, Sleep Blocker, Cloud Concert Relay)
  setKeepAwake(active: boolean, reason?: string): Promise<void>;
  setConcertFullScreen(active: boolean): Promise<{ fullScreen: boolean }>;
  onConcertFullScreenChanged(cb: (fullScreen: boolean) => void): () => void;
  getDisplayCount(): Promise<number>;
  openAudienceStageWindow(): Promise<{ dualScreen: boolean }>;
  sendStageState(payload: any): Promise<void>;
  closeAudienceStageWindow(): Promise<void>;
  getRelayConfig(): Promise<RelayConfigSummary>;
  saveRelayConfig(patch: { relayUrl?: string; adminSecret?: string; clearAdminSecret?: boolean; defaultMaxAudience?: number }): Promise<RelayConfigSummary>;
  testRelayConnection(override?: { relayUrl?: string; adminSecret?: string }): Promise<RelayTestResult>;
  exportRelaySetupPack(opts: RelaySetupExportOptions): Promise<RelaySetupExportResult>;
  importRelaySetupPack(rawInput: string, passphrase: string): Promise<RelaySetupImportResult>;
  saveRelaySetupPackFile(fileJson: string, suggestedFileName: string): Promise<{ savedPath?: string }>;
  clearSavedSetupPassphrase(): Promise<RelayConfigSummary>;
  generateSpokenPassphrase(): Promise<string>;
  prepareRelayRoom(
    dir: string,
    project: ProgramProject,
    opts?: {
      maxAudience?: number;
      guestCode?: string;
      operatorPin?: string;
      regenerateOperatorPin?: boolean;
      regenerateGuestCode?: boolean;
      regenerateBoth?: boolean;
      lockedNewJoins?: boolean;
    },
  ): Promise<{ prepared: RelayRoomPrepared; state: LoadedProjectState }>;
  concludeRelayRoom(dir: string, project: ProgramProject): Promise<{ concluded: boolean; state: LoadedProjectState }>;
  setRelayJoinLock(dir: string, project: ProgramProject, lockedNewJoins: boolean): Promise<{ lockedNewJoins: boolean; state: LoadedProjectState }>;
  endRelayRoom(dir: string, project: ProgramProject): Promise<{ deleted: boolean; state: LoadedProjectState }>;
  connectRelayHost(dir: string, project: ProgramProject): Promise<RelayLiveStatus>;
  disconnectRelayHost(): Promise<void>;
  pushRelayLiveState(payload: any): Promise<void>;
  onRelayStatus(cb: (status: RelayLiveStatus) => void): () => void;
  onRelayCommand(cb: (cmd: { cmdId?: string; action: RelayCommandAction; index?: number; noticeText?: string }) => void): () => void;
  ackRelayCommand(cmdId: string, ok: boolean, error?: string): Promise<void>;
  copyPngDataUrlToClipboard(pngDataUrl: string): Promise<{ ok: boolean; width: number; height: number }>;
  savePngDataUrlImage(pngDataUrl: string, suggestedName: string): Promise<string | null>;
  saveQrSvgImage(svgMarkup: string, suggestedName: string): Promise<string | null>;
  printAudienceRelayFlyer(
    dir: string,
    project: ProgramProject,
    prepared: Pick<RelayRoomPrepared, 'audienceUrl' | 'audienceQrSvg' | 'guestCode' | 'maxAudience'>,
  ): Promise<{ printed: boolean }>;

  // Portable Concert-Only Electron Player delivery (zero-install USB / Folder / Streaming ZIP64)
  getPortablePlayerRuntimeStatus(): Promise<PortablePlayerRuntimeStatus>;
  estimatePortablePlayerExport(
    dir: string,
    project: ProgramProject,
    opts: { targetOs: PortablePlayerTargetOs; targetPath?: string },
  ): Promise<PortablePlayerExportEstimate>;
  choosePortableZipSavePath(suggestedFileName: string): Promise<string | null>;
  exportPortableConcertPlayer(
    dir: string,
    project: ProgramProject,
    opts: PortablePlayerExportOpts,
  ): Promise<PortablePlayerExportResult>;

  // Portable Concert Player runtime-only hooks (present exclusively inside the Concert-Only Portable Electron build)
  isPortablePlayer?: boolean;
  playerInit?: () => Promise<PortablePlayerInitState>;
  playerPickConcertFolder?: () => Promise<PortablePlayerInitState | null>;
  playerClearMemoryRelay?: () => Promise<RelayConfigSummary>;
  playerQuit?: () => Promise<void>;
  onSecondInstance?: (cb: () => void) => () => void;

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
  /** Number of clips kept inside the original segment. */
  keptCount: number;
  /** Number of clips extracted into new separate segments below. */
  extractedCount: number;
  /** All split media segment IDs in playback order (original itemId + newly spawned segment IDs). */
  segmentIds: string[];
  /** Only the newly inserted item IDs (spawned clips + any inserted pause/stop segments). */
  insertedIds: string[];
  /** Playable segment IDs created/kept (original + spawned clips + any Quiet Pause MP3s — excludes non-file Concert Auto-Pauses). */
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
/** Extracts a clean human-readable title from an uploaded filename like `p3_m0_01_Chopin_Nocturne_ab12.mp3` -> `"Chopin Nocturne"`. */
export function friendlyLocalFilenameTitle(fileName: string): string {
  const base = String(fileName || '').split(/[/\\]/).pop() || '';
  const noExt = base.replace(/\.[a-z0-9]{1,6}$/i, '');
  // Strip internal upload prefixes `p<N>_` (and optional `m<M>_`), leading serial/timestamp digits (`01_`, `1734567890_`) when followed by letters, and 4-char random suffix `_xxxx`
  const stripped = noExt
    .replace(/^p\d+_(?:m\d+_)?/i, '')
    .replace(/^\d{1,13}[_\-\s]+(?=[a-z])/i, '')
    .replace(/_[a-z0-9]{4}$/i, '');
  const clean = stripped.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean.slice(0, 80);
}

function cloneDisplayCardsForSpawned(
  orig: ProgramItem,
  segId: string,
  copyConcertCards: boolean,
): Pick<ProgramItem, 'displayCards' | 'cardAdvanceMode' | 'showVideoSideCard'> {
  if (!copyConcertCards || !Array.isArray(orig.displayCards) || orig.displayCards.length === 0) return {};
  return {
    displayCards: orig.displayCards.map((c, idx) => ({
      ...c,
      id: `${segId}_dc${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
    })),
    ...(orig.cardAdvanceMode ? { cardAdvanceMode: orig.cardAdvanceMode } : {}),
    ...(typeof orig.showVideoSideCard === 'boolean' ? { showVideoSideCard: orig.showVideoSideCard } : {}),
  };
}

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
    /** Optional subset of clip IDs to extract into separate segments (leaving unchecked clips in this segment). If all clips are selected, returns null cleanly. */
    selectedClipIds?: readonly string[];
    /** Copy live Concert Cards (`displayCards`) to newly spawned segments. */
    copyConcertCards?: boolean;
    /** Copy Printable Note Cards (`programNoteHtml`) to newly spawned segments. */
    copyPrintableNotes?: boolean;
    /** Optional map or record of YouTube URL -> known video title for Smart Naming clips drawn from different YouTube videos. */
    sourceTitles?: ReadonlyMap<string, string> | Record<string, string>;
  },
): MultiClipExpandResult | null {
  const curIdx = items.findIndex((x) => x.id === itemId);
  if (curIdx < 0) return null;
  const orig = items[curIdx];
  if (orig.kind !== 'mp3' && orig.kind !== 'mp4') return null;
  const isYt = orig.kind === 'mp3'
    ? (orig.mp3Source === 'youtube' || orig.mp3Source === 'youtube-stitch')
    : (orig.mp4Source === 'youtube' || orig.mp4Source === 'youtube-stitch' || orig.mp4Source === 'yt-visual');
  if (!isYt || !Array.isArray(orig.clips) || orig.clips.length < 2) return null;

  const origClone: ProgramItem = JSON.parse(JSON.stringify(orig));
  const between: MultiClipBetweenMode = opts.between || 'none';
  const pauseSec = Math.max(1, Math.round(opts.pauseSeconds || 5));
  let panelNum = Math.max(1, Math.round(opts.nextPanelNum || items.length + 1));

  // Resolve every clip's effective URL upfront BEFORE mutating original segment!
  const resolvedClips = orig.clips.map((c, idx) => ({
    ...c,
    url: effectiveClipUrl(orig.clips, idx),
  }));

  const selSet = new Set((opts.selectedClipIds || []).filter((id) => resolvedClips.some((c) => c.id === id)));
  const isSelective = selSet.size > 0;
  // Guard: never allow leaving 0 clips inside the original segment when extracting selected clips!
  if (isSelective && selSet.size >= resolvedClips.length) return null;

  const keptClips = isSelective
    ? resolvedClips.filter((c) => !selSet.has(c.id))
    : [resolvedClips[0]];
  const extractedClips = isSelective
    ? resolvedClips.filter((c) => selSet.has(c.id))
    : resolvedClips.slice(1);

  const primaryUrl = resolvedClips[0]?.url || '';
  const rawTitle = (orig.title || '').trim();
  const isGenericTitle = !rawTitle || /^(Audio|Video|YouTube\b.*|Stitch\s+YouTube\b.*)\s+\d+$/i.test(rawTitle);
  const baseTitle = rawTitle || (orig.kind === 'mp4' ? 'Video' : 'Audio');

  // Keep remaining clip(s) inside the current segment (retaining its ID, chosen type, Concert Cards, Printable Notes & polish settings)
  const keptFirst: ProgramItem = JSON.parse(JSON.stringify(orig));
  keptFirst.clips = keptClips.map((c, ci) => makeClipRow(c.id || `${keptFirst.id}_c${ci + 1}`, {
    url: c.url,
    mode: c.mode,
    firstSeconds: c.firstSeconds,
    startText: c.startText,
    endText: c.endText,
    label: c.label,
  }));
  if (!isSelective && keptClips[0]?.label?.trim() && isGenericTitle) {
    keptFirst.title = keptClips[0].label.trim().slice(0, 80);
  }
  // Clear built hashes so Super Makefile DAG immediately sees the original segment needs rebuild!
  delete keptFirst.builtRawHash;
  delete keptFirst.builtFinalHash;

  const insertedItems: ProgramItem[] = [];
  const segmentIds: string[] = [keptFirst.id];
  const buildableIds: string[] = [keptFirst.id];

  for (let i = 0; i < extractedClips.length; i++) {
    const cl = extractedClips[i];
    const origNum = resolvedClips.findIndex((x) => x.id === cl.id) + 1;
    const sameSource = Boolean(primaryUrl && cl.url === primaryUrl);
    const rawMappedTitle = opts.sourceTitles
      ? (opts.sourceTitles instanceof Map ? opts.sourceTitles.get(cl.url) : (opts.sourceTitles as Record<string, string>)[cl.url])
      : '';
    const diffSrcTitle = !sameSource ? (rawMappedTitle || '').trim() : '';
    const segTitle = (cl.label && cl.label.trim())
      ? cl.label.trim().slice(0, 80)
      : diffSrcTitle
        ? diffSrcTitle.slice(0, 80)
        : `${baseTitle} — Part ${origNum || (i + 2)}`.slice(0, 80);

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
    // Inherit Composer/Artist ONLY when extracted from the same source video!
    seg.artist = sameSource ? (orig.artist || '') : '';
    if (orig.kind === 'mp3') seg.mp3Source = 'youtube';
    else seg.mp4Source = orig.mp4Source === 'yt-visual' ? 'yt-visual' : 'youtube';
    if (orig.visualEnhance) seg.visualEnhance = { ...orig.visualEnhance };
    seg.audioPolish = { ...orig.audioPolish };
    seg.audioPolishEnabled = Boolean(orig.audioPolishEnabled);
    seg.videoPolish = { ...orig.videoPolish };
    seg.videoPolishEnabled = Boolean(orig.videoPolishEnabled);
    Object.assign(seg, cloneDisplayCardsForSpawned(orig, seg.id, Boolean(opts.copyConcertCards)));
    if (opts.copyPrintableNotes && orig.programNoteHtml?.trim()) {
      seg.programNoteHtml = orig.programNoteHtml;
    }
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
    keptCount: keptClips.length,
    extractedCount: extractedClips.length,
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

/**
 * Expands ANY of the 10 Local PC-File segment types containing 2+ clips into separate editable numbered
 * segments directly below it (supporting both Split All N and Selective Checkbox Extraction via `selectedClipIds`,
 * optional Concert Card & Printable Note Card spillover, and Smart Naming + same-source Composer inheritance!).
 * Invalidates Super Makefile DAG hashes cleanly and is 100% reversible via `undoExpandedMultiClipSegment`!
 */
export function expandMultiLocalClipSegment(
  items: ProgramItem[],
  itemId: string,
  opts: {
    nextPanelNum: number;
    between?: MultiClipBetweenMode;
    pauseSeconds?: number;
    defaultVoiceId?: string;
    defaultSpeed?: number;
    defaultAccentWarmth?: number;
    /** Optional subset of clip IDs to extract into separate segments (leaving unchecked clips in this segment). If all clips are selected, returns null cleanly. */
    selectedClipIds?: readonly string[];
    /** Copy live Concert Cards (`displayCards`) to newly spawned segments. */
    copyConcertCards?: boolean;
    /** Copy Printable Note Cards (`programNoteHtml`) to newly spawned segments. */
    copyPrintableNotes?: boolean;
  },
): MultiClipExpandResult | null {
  const curIdx = items.findIndex((x) => x.id === itemId);
  if (curIdx < 0) return null;
  const orig = items[curIdx];
  if (!isLocalClipSegment(orig)) return null;
  const resolvedClips: LocalClipRow[] = getEffectiveLocalClips(orig).filter((c) => Boolean(c.file));
  if (resolvedClips.length < 2) return null;

  const origClone: ProgramItem = JSON.parse(JSON.stringify(orig));
  const between: MultiClipBetweenMode = opts.between || 'none';
  const pauseSec = Math.max(1, Math.round(opts.pauseSeconds || 5));
  let panelNum = Math.max(1, Math.round(opts.nextPanelNum || items.length + 1));

  const selSet = new Set((opts.selectedClipIds || []).filter((id) => resolvedClips.some((c) => c.id === id)));
  const isSelective = selSet.size > 0;
  // Guard: never allow leaving 0 clips inside the original segment when extracting selected clips!
  if (isSelective && selSet.size >= resolvedClips.length) return null;

  const keptClips = isSelective
    ? resolvedClips.filter((c) => !selSet.has(c.id))
    : [resolvedClips[0]];
  const extractedClips = isSelective
    ? resolvedClips.filter((c) => selSet.has(c.id))
    : resolvedClips.slice(1);

  // Target single-clip source for newly spawned child segments
  const childMp3Source: Mp3Source =
    orig.mp3Source === 'multi-video-extract' || orig.mp3Source === 'video-extract'
      ? 'video-extract'
      : 'upload';
  const childMp4Source: Mp4Source =
    orig.mp4Source === 'multi-upload' ? 'upload' : orig.mp4Source;

  const primaryFile = resolvedClips[0]?.file || '';
  const rawTitle = (orig.title || '').trim();
  const isGenericTitle = !rawTitle || /^(Audio|Video|Joined|Extracted|Scenic|Music|Song)\b.*\d+$/i.test(rawTitle);
  const baseTitle = rawTitle || (orig.kind === 'mp4' ? 'Video' : 'Audio');

  // Keep remaining unchecked clip(s) inside the original segment (retaining its chosen type, Concert Cards & Printable Notes!)
  const keptFirst: ProgramItem = JSON.parse(JSON.stringify(orig));
  keptFirst.localClips = keptClips.map((c, ci) => makeLocalClipRow(c.id || `${keptFirst.id}_lc${ci + 1}`, {
    file: c.file,
    mode: c.mode,
    firstSeconds: c.firstSeconds,
    startText: c.startText,
    endText: c.endText,
    label: c.label,
  }));
  syncLegacyLocalFieldsFromClips(keptFirst);
  if (!isSelective && keptClips[0]?.label?.trim() && isGenericTitle) {
    keptFirst.title = keptClips[0].label.trim().slice(0, 80);
  }
  delete keptFirst.builtRawHash;
  delete keptFirst.builtFinalHash;

  const insertedItems: ProgramItem[] = [];
  const segmentIds: string[] = [keptFirst.id];
  const buildableIds: string[] = [keptFirst.id];

  for (let i = 0; i < extractedClips.length; i++) {
    const cl = extractedClips[i];
    const origNum = resolvedClips.findIndex((x) => x.id === cl.id) + 1;
    const sameSource = Boolean(primaryFile && cl.file === primaryFile);
    const diffFileTitle = !sameSource ? friendlyLocalFilenameTitle(cl.file) : '';
    const segTitle = (cl.label && cl.label.trim())
      ? cl.label.trim().slice(0, 80)
      : diffFileTitle
        ? diffFileTitle.slice(0, 80)
        : `${baseTitle} — Part ${origNum || (i + 2)}`.slice(0, 80);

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
    // Inherit Composer/Artist ONLY when extracted from the same source PC file!
    seg.artist = sameSource ? (orig.artist || '') : '';
    if (orig.kind === 'mp3') seg.mp3Source = childMp3Source;
    else seg.mp4Source = childMp4Source;
    if (orig.visualEnhance) seg.visualEnhance = { ...orig.visualEnhance };
    seg.audioPolish = { ...orig.audioPolish, trimStartSec: 0, trimEndSec: 0 };
    seg.audioPolishEnabled = Boolean(orig.audioPolishEnabled);
    seg.videoPolish = { ...orig.videoPolish, trimStartSec: 0, trimEndSec: 0 };
    seg.videoPolishEnabled = Boolean(orig.videoPolishEnabled);
    Object.assign(seg, cloneDisplayCardsForSpawned(orig, seg.id, Boolean(opts.copyConcertCards)));
    if (opts.copyPrintableNotes && orig.programNoteHtml?.trim()) {
      seg.programNoteHtml = orig.programNoteHtml;
    }
    seg.localClips = [makeLocalClipRow(`${seg.id}_lc1`, {
      file: cl.file,
      mode: cl.mode,
      firstSeconds: cl.firstSeconds,
      startText: cl.startText,
      endText: cl.endText,
      label: cl.label,
    })];
    syncLegacyLocalFieldsFromClips(seg);
    insertedItems.push(seg);
    segmentIds.push(seg.id);
    buildableIds.push(seg.id);
  }

  const nextItems = [...items];
  nextItems.splice(curIdx, 1, keptFirst, ...insertedItems);

  return {
    nextItems,
    nextPanelNum: panelNum,
    keptCount: keptClips.length,
    extractedCount: extractedClips.length,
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

export type VisitorOs = 'windows' | 'linux' | 'macos' | 'unknown';

export interface VisitorPlatformInfo {
  os: VisitorOs;
  /** True when the browser's user agent explicitly hints Ubuntu / Debian / Mint / Kubuntu. */
  isDebianHint: boolean;
  /** Plain-English badge label shown at the top of the Program Builder download page. */
  badgeLabel: string;
}

/**
 * Pure, zero-DOM OS detector for the Program Builder web download landing page (`#/program`).
 * Uses User-Agent Client Hints first when available, then `navigator.platform` and `navigator.userAgent`.
 */
export function detectVisitorPlatform(env?: {
  userAgentDataPlatform?: string;
  platform?: string;
  userAgent?: string;
}): VisitorPlatformInfo {
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : undefined;
  const uadPlat = String(env?.userAgentDataPlatform ?? nav?.userAgentData?.platform ?? '').trim();
  const plat = String(env?.platform ?? nav?.platform ?? '').trim();
  const ua = String(env?.userAgent ?? nav?.userAgent ?? '').trim();
  const combined = `${uadPlat} ${plat} ${ua}`;

  // Exclude mobile OSes & ChromeOS before desktop Linux checks (Android UAs contain "Linux")
  if (/android|iphone|ipad|ipod|cros|chrome\s*os/i.test(combined)) {
    return { os: 'unknown', isDebianHint: false, badgeLabel: 'Desktop App for Windows & Linux' };
  }
  if (/win/i.test(uadPlat) || /win/i.test(plat) || /windows/i.test(ua)) {
    return { os: 'windows', isDebianHint: false, badgeLabel: 'Detected: Windows · Desktop App' };
  }
  if (/linux/i.test(uadPlat) || /linux|x11/i.test(plat) || /linux/i.test(ua)) {
    const isDebianHint = /ubuntu|debian|kubuntu|xubuntu|lubuntu|linux\s*mint|pop!_os|elementary/i.test(ua);
    return {
      os: 'linux',
      isDebianHint,
      badgeLabel: isDebianHint ? 'Detected: Ubuntu / Debian Linux' : 'Detected: Linux',
    };
  }
  if (/mac/i.test(uadPlat) || /mac/i.test(plat) || /macintosh|mac os x/i.test(ua)) {
    return { os: 'macos', isDebianHint: false, badgeLabel: 'Detected: macOS · Windows & Linux Downloads' };
  }
  return { os: 'unknown', isDebianHint: false, badgeLabel: 'Desktop App for Windows & Linux' };
}

// ------------------------------------------------------------------ Strict Single-Clip YouTube Validators, One-Time Chapter Explode & Segment-Level Join Helpers (v1.0.28)

export interface YouTubeMetaValidation {
  ok: boolean;
  title?: string;
  message?: string;
}

/**
 * Enforces strict separation between "YouTube Video (No Chapters)" and "YouTube Video (With Chapters)"
 * segment types, and rejects pure YouTube Playlists cleanly.
 */
export function validateYouTubeMetaForSegment(
  item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source' | 'youtubeChaptersExploded'>,
  meta: Pick<YtVideoMeta, 'isPlaylist' | 'chapters' | 'title'>,
): YouTubeMetaValidation {
  if (meta.isPlaylist) {
    return {
      ok: false,
      title: 'YouTube Playlists Are Not Supported Here',
      message: 'You pasted a YouTube Playlist link. Please paste a link to a single YouTube video instead.',
    };
  }
  const chCount = meta.chapters?.length || 0;
  if (isYouTubeNoChaptersSegment(item) && chCount > 0) {
    const rightType = item.kind === 'mp3'
      ? 'YouTube Video (With Chapters) → MP3'
      : item.mp4Source === 'yt-visual'
        ? 'YouTube Audio (With Chapters) + Visuals'
        : 'YouTube Video (With Chapters) → MP4';
    return {
      ok: false,
      title: 'This YouTube Video Has Chapters',
      message: `This video ("${meta.title || 'YouTube Video'}") has ${chCount} built-in chapters, but this segment is set to a No-Chapters type.\n\nPlease remove this segment and insert "${rightType}" instead — or paste a YouTube video without chapters.`,
    };
  }
  if (isYouTubeWithChaptersSegment(item) && !item.youtubeChaptersExploded && chCount === 0) {
    const rightType = item.kind === 'mp3'
      ? 'YouTube Video (No Chapters) → MP3'
      : item.mp4Source === 'yt-visual-chapters'
        ? 'YouTube Audio (No Chapters) + Visuals'
        : 'YouTube Video (No Chapters) → MP4';
    return {
      ok: false,
      title: 'No Chapters Found in This YouTube Video',
      message: `This video ("${meta.title || 'YouTube Video'}") does not have built-in chapters, so it cannot be used in a With-Chapters segment.\n\nPlease remove this segment and insert "${rightType}" instead — or paste a YouTube video that has chapters.`,
    };
  }
  return { ok: true };
}

/**
 * One-time Chapter Explode for `YouTube (With Chapters)` segments (NO Undo!).
 * - 1 checked chapter: transforms THIS segment in-place into that single chapter (`youtubeChaptersExploded = true`).
 * - N >= 2 checked chapters: replaces THIS segment with N separate single-chapter numbered segments (`youtubeChaptersExploded = true`).
 */
export function explodeYouTubeChaptersOneTime(
  items: readonly ProgramItem[],
  itemIndex: number,
  meta: Pick<YtVideoMeta, 'url' | 'channel' | 'title' | 'chapters'>,
  checkedIndices: readonly number[],
  nextPanelNum: number,
): { nextItems: ProgramItem[]; nextPanelNum: number; activeItemId: string; createdCount: number } | null {
  const cur = items[itemIndex];
  const chapters = meta.chapters || [];
  const validIndices = [...new Set(checkedIndices)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < chapters.length)
    .sort((a, b) => a - b);
  if (!cur || validIndices.length === 0) return null;

  let panelNum = nextPanelNum;
  const makeChapterItem = (ch: YtChapterEntry, reuseCur: boolean): ProgramItem => {
    const seg: ProgramItem = reuseCur
      ? JSON.parse(JSON.stringify(cur))
      : createItem(cur.kind, panelNum++, {
          voiceId: cur.voiceId,
          speed: cur.speed,
          accentWarmth: cur.accentWarmth,
        });
    seg.kind = cur.kind;
    seg.mp3Source = cur.mp3Source;
    seg.mp4Source = cur.mp4Source;
    seg.audioPolish = { ...cur.audioPolish };
    seg.videoPolish = { ...cur.videoPolish, titleCard: { ...cur.videoPolish.titleCard } };
    if (cur.visualEnhance) seg.visualEnhance = { ...cur.visualEnhance };
    seg.title = ch.title.slice(0, 80);
    seg.artist = (meta.channel || cur.artist || '').slice(0, 100);
    seg.youtubeUrl = meta.url;
    seg.youtubeChaptersExploded = true;
    seg.clips = [
      makeClipRow(`${seg.id}_c1`, {
        url: meta.url,
        mode: 'range',
        startText: formatClipClock(ch.startSec),
        endText: formatClipClock(ch.endSec),
        label: ch.title,
      }),
    ];
    delete seg.diskFile;
    delete seg.builtRawHash;
    delete seg.builtFinalHash;
    return seg;
  };

  const spawned = validIndices.map((ci, pos) => makeChapterItem(chapters[ci], pos === 0));
  const nextItems = [...items];
  nextItems.splice(itemIndex, 1, ...spawned);
  return {
    nextItems,
    nextPanelNum: panelNum,
    activeItemId: spawned[0].id,
    createdCount: spawned.length,
  };
}

/**
 * Determines the joined output format for segment-level Join:
 * - If ANY selected segment produces video (`mp4`, or `mp3` with on-screen Display Cards) -> automatically promoted to `'mp4'`.
 * - If ALL selected segments are pure audio / Quiet Pause -> `'mp3'`.
 */
export function computeJoinedOutputKind(
  selectedItems: readonly Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source' | 'displayCards'>[],
): 'mp3' | 'mp4' {
  for (const it of selectedItems) {
    if (it.kind === 'mp4') return 'mp4';
    if (it.kind === 'mp3' && supportsOnScreenDisplayCards(it) && (it.displayCards?.length || 0) > 0) return 'mp4';
  }
  return 'mp3';
}

// Pure zero-DOM core for Program Builder (#/program — Media, PC only).
// Manages ordered serial-numbered items (01_, 02_, 03_...), stable per-panel IDs (p1, p2, ...) for
// YouTube clip auto-matching across reorders, rich HTML -> spoken narration with inline [[pause:N]]
// markers, Word (.docx via fflate) & plain-text import, stateless single-file .suprogram.json export
// & import (with bundled Windows .bat & Linux .sh scripts, never raw MP3/MP4 blobs), and .m3u playlists.
import { unzipSync } from 'fflate';
import { escText } from './richtext';
import { parseTime } from './ytclip';
import type {
  TalkMarker,
  DisplayCard,
  CardAdvanceMode,
  ProgramNotesData,
  AttendanceData,
} from './program-desktop';

export type ItemKind = 'mp3' | 'mp4' | 'pause' | 'slide' | 'stop';
export type Mp3Source =
  | 'tts'
  | 'docx-tts'
  | 'tts-music'
  | 'record'
  | 'record-music'
  | 'youtube'
  | 'youtube-chapters'
  | 'youtube-stitch'
  | 'upload'
  | 'multi-upload'
  | 'video-extract'
  | 'multi-video-extract'
  | 'combine-segments';
export type Mp4Source =
  | 'youtube'
  | 'youtube-chapters'
  | 'youtube-stitch'
  | 'upload'
  | 'multi-upload'
  | 'photos'
  | 'title-card'
  | 'countdown'
  | 'webcam'
  | 'audio-scenery'
  | 'audio-visualizer'
  | 'audio-lyrics'
  | 'audio-portrait'
  | 'tts-portrait'
  | 'yt-visual'
  | 'yt-visual-chapters'
  | 'combine-segments'
  | 'video-swap-audio';
export type ClipMode = 'whole' | 'from-start' | 'range';
export type TargetOS = 'windows' | 'linux';
export type VideoTransition = 'cut' | 'crossfade' | 'fadeblack';
export type VideoResolution = '720' | '1080' | 'keep';
export type SoundPreset = 'none' | 'voice' | 'warm' | 'music';
export type VideoLook = 'none' | 'bright' | 'warm' | 'cinema';
export type ConcertVisualTheme = 'oak' | 'navy' | 'burgundy' | 'cream' | 'emerald';
export type SceneryPresetId =
  | 'concert-hall'
  | 'moonlit-lake'
  | 'golden-forest'
  | 'antique-piano'
  | 'starlit-mountains'
  | 'ocean-sunset';
export type VisualizerStyleId = 'golden-wave' | 'brass-bars' | 'dual-ribbon';
export type CurtainAudioMode = 'chime' | 'silence' | 'upload';

export interface PhotoSlideEntry {
  id: string;
  /** Relative filename inside `_program_data/card_images/`. */
  imageFile: string;
  caption?: string;
  /** Optional explicit duration in seconds (used when `photoTimingMode === 'fixed'`). */
  durationSec?: number;
}

export interface CurtainCardConfig {
  theme: ConcertVisualTheme;
  headline: string;
  subtitle: string;
  footer?: string;
  /** Optional photo inside `_program_data/card_images/`. */
  imageFile?: string;
  durationSec: number;
  audioMode: CurtainAudioMode;
  /** Optional uploaded chime/music inside `_program_data/uploads/` when `audioMode === 'upload'`. */
  audioFile?: string;
}

export interface CountdownConfig {
  theme: ConcertVisualTheme;
  headline: string;
  subtitle: string;
  /** Countdown length in seconds (e.g., 300 for 5 minutes; 5..3600). */
  durationSec: number;
  /** Optional looping soft background music inside `_program_data/uploads/`. */
  musicFile?: string;
  endChime: boolean;
}

export interface VisualEnhanceConfig {
  sceneryPreset: SceneryPresetId;
  visualizerStyle: VisualizerStyleId;
  theme: ConcertVisualTheme;
  gentleMotion: boolean;
  showTitleOverlay: boolean;
  /** Optional portrait/album cover inside `_program_data/card_images/`. */
  portraitImageFile?: string;
  portraitCaption?: string;
  /** Lyrics, poem, translation, or listening notes text for `audio-lyrics`. */
  lyricsText?: string;
  lyricsMode: 'page' | 'scroll';
  /** Which visual style `yt-visual` renders behind extracted YouTube audio. */
  ytVisualKind: 'scenery' | 'visualizer' | 'portrait';
}

export interface MediaClipBase {
  id: string;
  mode: ClipMode;
  startText: string;  // e.g. "0:45" or "45"
  endText: string;    // e.g. "3:10"
  firstSeconds: number; // used when mode === 'from-start'
  label: string;
}

export interface YtClipRow extends MediaClipBase {
  url: string;
}

export interface LocalClipRow extends MediaClipBase {
  /** Filename inside `_program_data/uploads/`. */
  file: string;
}

export interface AudioPolish {
  fadeInOut: boolean;
  evenVolume: boolean;
  trimSilence: boolean;
  soundPreset: SoundPreset;
  gapSeconds: number;       // 0..10s quiet gap between clips (when crossfadeSec === 0)
  crossfadeSeconds: number; // 0..3s smooth blend between clips
  speed: number;            // 0.75..1.5 (1 = normal)
  trimStartSec?: number;    // optional local audio / video-extract start trim (seconds)
  trimEndSec?: number;      // optional local audio / video-extract end trim (seconds, 0 = full end)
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
  // Shared YouTube fields (1 segment = 1 clip!)
  /** Primary YouTube video link for this segment. */
  youtubeUrl?: string;
  /** True once a `YouTube (With Chapters)` segment has completed its one-time chapter selection/explode. */
  youtubeChaptersExploded?: boolean;
  /** Optional provenance labels when created by joining 2+ segments with "Delete originals" checked. */
  joinedFromLabels?: string[];
  clips: YtClipRow[];
  stitchOnPc: boolean;
  // Pause fields
  pauseSeconds: number;
  // Optional Desktop / Concert Hall extensions (backward-compatible; ignored on web when unset)
  artist?: string;
  speakingNotes?: string;
  talkMarkers?: TalkMarker[];
  displayCards?: DisplayCard[];
  cardAdvanceMode?: CardAdvanceMode;
  showVideoSideCard?: boolean;
  /** Live Talk / Intermission slide subtitle (used when kind === 'slide'). */
  slideSubtitle?: string;
  /** Optional rich-text printed booklet write-up (with optional `notes-img://` photos) for Audio/Video segments ONLY. Completely independent from on-screen Display Cards. */
  programNoteHtml?: string;
  /** Exact current filename on disk inside the self-contained program folder. */
  diskFile?: string;
  /** Relative filename inside `_program_data/uploads/` when user uploaded a local MP3/MP4. */
  uploadedMediaFile?: string;
  /** Original `.docx` / `.txt` filename loaded into a `docx-tts` segment. */
  docxSourceFile?: string;
  /** Secondary audio inside `_program_data/uploads/` (background music bed for `tts-music`/`record-music`, or replacement sound for `video-swap-audio`). */
  bgMusicFile?: string;
  /** Background music relative gain (0.04..0.45, default 0.16) for `tts-music` / `record-music`. */
  bgMusicVolume?: number;
  /** Ordered uploaded filenames inside `_program_data/uploads/` for `multi-upload` & `multi-video-extract`. */
  uploadedMediaFiles?: string[];
  /** Ordered local PC-file clip slices across one or more files in `_program_data/uploads/` (all 10 local-file segment types). */
  localClips?: LocalClipRow[];
  /** Ordered photo slides for `photos` (Photo Tribute Video). */
  photoSlides?: PhotoSlideEntry[];
  photoSlideDefaultSec?: number;
  photoTimingMode?: 'fit-audio' | 'fixed';
  /** Optional background music/voice inside `_program_data/uploads/` for `photos`. */
  photoAudioFile?: string;
  /** Settings for `title-card` (Title / Curtain Card Video). */
  curtainCard?: CurtainCardConfig;
  /** Settings for `countdown` (Intermission Countdown Video). */
  countdownConfig?: CountdownConfig;
  /** Settings for the 6 `Audio → Visual` video types (`audio-scenery`, `audio-visualizer`, `audio-lyrics`, `audio-portrait`, `tts-portrait`, `yt-visual`). */
  visualEnhance?: VisualEnhanceConfig;
  /** Ordered upstream segment IDs referenced by `combine-segments` (true topological Makefile DAG!). */
  sourceSegmentIds?: string[];
  /** When true (default), referenced source segments act as building blocks only (omitted from 01_ playback/USB). */
  combineHideSources?: boolean;
  /** Deterministic Makefile Stage-1 fingerprint of base media inputs when raw output was built. */
  builtRawHash?: string;
  /** Deterministic Makefile Stage-2 fingerprint (Stage-1 + Display Cards) when final diskFile was built. */
  builtFinalHash?: string;
}

export interface RelayRoomReservation {
  roomId: string;
  guestCode: string;
  operatorPin: string;
  maxAudience: number;
  relayOrigin: string;
  createdAt: string;
  expiresAt: string;
  lockedNewJoins?: boolean;
  /** Mapping of local project-relative image key (e.g. `card_images/beethoven.jpg` or `notes_images/cover.jpg`) -> uploaded SHA-256 assetHash on the relay. */
  uploadedAssets?: Record<string, string>;
}

export interface ProgramProject {
  title: string;
  os: TargetOS;
  largeText: boolean;
  nextPanelNum: number;
  items: ProgramItem[];
  // Optional Desktop metadata & companions (backward-compatible)
  eventDate?: string;
  eventTime?: string;
  venue?: string;
  targetDurationMin?: number;
  notes?: ProgramNotesData;
  attendance?: AttendanceData;
  /** Optional relative filename inside `_program_data/` (e.g. `lobby_music.mp3`) played softly on the Lobby Screen. */
  lobbyMusicFile?: string;
  lobbyMusicEnabled?: boolean;
  lobbyMusicVolume?: number;
  /** Optional Cloud Relay room reservation (pre-created days/week ahead so Audience QR & Guest Code stay stable until showtime). */
  relayRoom?: RelayRoomReservation;
  /** Deterministic whole-project Makefile DAG fingerprint stamped when Build Project finishes cleanly (empty string = explicitly tracked as not yet finalized). */
  builtProjectHash?: string;
  /** ISO timestamp when Build Project last completed cleanly. */
  builtProjectAt?: string;
  /** Whole-project DAG fingerprint at the time of the most recent USB / Folder / .zip / Movie delivery. */
  lastDeliveredHash?: string;
  /** ISO timestamp of the most recent delivery. */
  lastDeliveredAt?: string;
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
  trimStartSec: 0,
  trimEndSec: 0,
});

export const defaultCurtainCard = (headline = 'Evening Concert', subtitle = 'Welcome — Please relax and enjoy the music'): CurtainCardConfig => ({
  theme: 'oak',
  headline,
  subtitle,
  footer: '',
  durationSec: 7,
  audioMode: 'chime',
});

export const defaultCountdownConfig = (): CountdownConfig => ({
  theme: 'oak',
  headline: 'Tea & Conversation Intermission',
  subtitle: 'Part Two begins shortly — please take your seats when the chime sounds',
  durationSec: 300,
  endChime: true,
});

export const defaultVisualEnhance = (): VisualEnhanceConfig => ({
  sceneryPreset: 'concert-hall',
  visualizerStyle: 'golden-wave',
  theme: 'oak',
  gentleMotion: true,
  showTitleOverlay: true,
  lyricsText: '',
  lyricsMode: 'scroll',
  ytVisualKind: 'scenery',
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

export function makeLocalClipRow(id = `lc${Math.random().toString(36).slice(2, 7)}`, partial: Partial<LocalClipRow> = {}): LocalClipRow {
  return {
    id,
    file: '',
    mode: 'whole',
    startText: '',
    endText: '',
    firstSeconds: 60,
    label: '',
    ...partial,
  };
}

/** Formats seconds cleanly as `M:SS` or `H:MM:SS` for clip Start/End timestamps. */
export function formatClipClock(sec: number): string {
  const n = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = n % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

/** True for all 10 primary local PC-file segment types (6 Audio-Input + 4 Video-Input) supporting the unified Clip List. */
export function isLocalClipSegment(item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source'>): boolean {
  if (item.kind === 'mp3') {
    return item.mp3Source === 'upload'
      || item.mp3Source === 'video-extract'
      || item.mp3Source === 'multi-upload'
      || item.mp3Source === 'multi-video-extract';
  }
  if (item.kind === 'mp4') {
    return item.mp4Source === 'upload'
      || item.mp4Source === 'multi-upload'
      || item.mp4Source === 'audio-scenery'
      || item.mp4Source === 'audio-visualizer'
      || item.mp4Source === 'audio-lyrics'
      || item.mp4Source === 'audio-portrait';
  }
  return false;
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
      : kind === 'stop'
        ? 'Concert Auto-Pause'
        : kind === 'slide'
          ? 'Tea Intermission'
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
    youtubeUrl: '',
    clips: [],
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

/** Pre-built Sample Concert ("Evening with Beethoven") for friendly Day-1 Desktop onboarding. */
export function createBeethovenSampleProject(eventDate: string, os: TargetOS = 'windows'): ProgramProject {
  const p1 = createItem('mp3', 1, { voiceId: 'in_ananya', speed: 0.96, accentWarmth: 0.16 });
  p1.title = 'Welcome to Evening with Beethoven';
  p1.artist = 'Opening Announcement';
  p1.mp3Source = 'tts';
  p1.ttsHtml = '<p><strong>Good evening, dear friends.</strong> <span class="pb-inline-pause" data-pause="1.5" contenteditable="false">1.5s pause</span> Welcome to our special listening evening celebrating Ludwig van Beethoven. Please relax as we begin with his timeless Moonlight Sonata.</p>';
  p1.speakingNotes = 'Greet everyone warmly. Remind guests to switch phones to silent before pressing Next.';
  p1.displayCards = [
    {
      id: 'dc_beeth_1',
      theme: 'navy',
      layout: 'story-only',
      headline: 'Ludwig van Beethoven (1770–1827)',
      bodyHtml: '<p>Born in Bonn and celebrated in Vienna, Beethoven bridged the Classical and Romantic eras—composing his greatest masterpieces even after losing his hearing.</p>',
    },
    {
      id: 'dc_beeth_2',
      theme: 'burgundy',
      layout: 'story-only',
      headline: 'Tonight\'s Listening Journey',
      bodyHtml: '<p>Listen closely for the gentle rippling triplets in the opening movement—a sound that inspired the nickname <em>Moonlight Sonata</em>.</p>',
    },
  ];
  p1.cardAdvanceMode = 'auto';

  const p2 = createItem('pause', 2, { pauseSeconds: 3 });
  p2.title = 'Pause 3s';

  const p3 = createItem('slide', 3);
  p3.title = 'Tea & Conversation Intermission';
  p3.slideSubtitle = 'Part Two begins shortly — please enjoy refreshments';
  p3.speakingNotes = 'Take a 10-minute tea break here. Press Spacebar or Next when guests are seated again.';

  return {
    title: 'Sample Concert — Evening with Beethoven',
    os,
    largeText: false,
    nextPanelNum: 4,
    eventDate,
    eventTime: '6:30 PM',
    venue: 'Community Music Room',
    targetDurationMin: 60,
    items: [p1, p2, p3],
    notes: {
      subtitle: 'A Sample Music Appreciation Evening (Try Rehearse, Concert Mode & Print!)',
      presenterName: 'Your Name Here',
      bodyHtml: '<h2>About Ludwig van Beethoven</h2><p><strong>Ludwig van Beethoven</strong> (1770–1827) remains one of the most admired composers in the history of Western music. His works span the transition from the Classical period to the Romantic era.</p><blockquote>"Music is a higher revelation than all wisdom and philosophy."</blockquote><h3>Listening Guide</h3><ul><li>Notice the calm, hushed mood of the opening triplets.</li><li>Feel how the melody enters delicately above the harmony.</li></ul>',
      includeOrderOfProgram: true,
      paperSize: 'A4',
      layout: 'standard',
    },
    attendance: {
      customHeaderLines: '',
      summaryLines: 'Please sign beside your name and add your mobile number for future concert invitations.',
      printMode: 'confirmed-plus-blanks',
      extraBlankRows: 6,
      blankSheetRows: 30,
      guests: [
        { id: 'sg1', name: 'Mr. & Mrs. Mehta', mobile: '98200 11223', status: 'coming', seats: 2, note: 'Front row', attended: false },
        { id: 'sg2', name: 'Dr. Kulkarni', mobile: '98200 44556', status: 'coming', seats: 1, note: '', attended: false },
        { id: 'sg3', name: 'Mrs. Deshmukh', mobile: '98200 77889', status: 'coming', seats: 1, note: 'Bringing a friend', attended: false },
        { id: 'sg4', name: 'Mr. Rao', mobile: '', status: 'maybe', seats: 1, note: 'Will confirm Friday', attended: false },
        { id: 'sg5', name: 'Ms. Nair', mobile: '', status: 'awaiting', seats: 1, note: '', attended: false },
      ],
    },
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

export function isPlayableKind(kind: ItemKind): boolean {
  return kind !== 'slide' && kind !== 'stop';
}

export function isCombineSegment(item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source'>): boolean {
  return (item.kind === 'mp3' && item.mp3Source === 'combine-segments')
    || (item.kind === 'mp4' && item.mp4Source === 'combine-segments');
}

/**
 * Returns the set of segment IDs currently used strictly as building-block sources inside one or more
 * `Combine Existing Segments` items with `combineHideSources !== false`.
 * Building-block sources stay editable in Program Order with a calm `SOURCE` badge, build cleanly into
 * `_program_data/sources/<id>.<ext>`, and are excluded from 01_/02_ serial playback, USB, and Printed Order.
 */
export function getBuildingBlockSourceIds(items: readonly ProgramItem[]): Set<string> {
  const hidden = new Set<string>();
  const validIds = new Set(items.map((it) => it.id));
  for (const it of items) {
    if (!isCombineSegment(it)) continue;
    if (it.combineHideSources === false) continue;
    for (const sid of it.sourceSegmentIds || []) {
      if (sid && sid !== it.id && validIds.has(sid)) hidden.add(sid);
    }
  }
  return hidden;
}

const SELF_VISUALIZING_MP4_SOURCES = new Set<Mp4Source>([
  'photos',
  'title-card',
  'countdown',
  'audio-scenery',
  'audio-visualizer',
  'audio-lyrics',
  'audio-portrait',
  'tts-portrait',
  'yt-visual',
  'yt-visual-chapters',
]);

/**
 * Live On-Screen TV / Projector Display Cards appear ONLY where they add real value:
 * - All 12 Audio-output (.mp3) segment types (optional slideshow MP4 baking)
 * - The 7 Real Motion Video (.mp4) segment types (optional 30% right-hand side info card)
 * Hidden cleanly on all 9 self-visualizing MP4 types and all 3 Pause / Stage types!
 */
export function supportsOnScreenDisplayCards(item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source'>): boolean {
  if (item.kind === 'mp3') return true;
  if (item.kind === 'mp4') return !SELF_VISUALIZING_MP4_SOURCES.has(item.mp4Source || 'youtube');
  return false;
}

/**
 * Printed Program Booklet Note ("Segment Explain List") appears on all 26 musical/spoken/video/visual/combined
 * segments, and is hidden cleanly on wait/interval/curtain segments (Quiet Pause, Concert Auto-Pause,
 * Intermission Slide, Intermission Countdown Video, and Title / Curtain Card Video).
 */
export function supportsPrintedBookletNote(item: Pick<ProgramItem, 'kind' | 'mp4Source'>): boolean {
  if (item.kind === 'pause' || item.kind === 'stop' || item.kind === 'slide') return false;
  if (item.kind === 'mp4' && (item.mp4Source === 'countdown' || item.mp4Source === 'title-card')) return false;
  return true;
}

export function itemExt(item: Pick<ProgramItem, 'kind'>): 'mp3' | 'mp4' {
  return item.kind === 'mp4' ? 'mp4' : 'mp3';
}

/**
 * Effective output extension on disk:
 * - MP4 panels always output `.mp4`
 * - Pause panels always output `.mp3`
 * - MP3 panels stay `.mp3` when they have 0 display cards, and automatically become universal `.mp4`
 *   slideshow videos in Desktop mode whenever ≥1 colorful display card is attached!
 */
export function effectiveOutputExt(
  item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source' | 'displayCards'>,
  desktopMode = false,
): 'mp3' | 'mp4' {
  if (item.kind === 'mp4') return 'mp4';
  if (item.kind === 'mp3' && desktopMode && supportsOnScreenDisplayCards(item) && (item.displayCards?.length || 0) > 0) return 'mp4';
  return 'mp3';
}

/** Live serial output filename: "01_Welcome_Note.mp3", "02_Pause_5s.mp3", "03_Opening_Melody.mp4". */
export function itemFilename(
  index: number,
  total: number,
  item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source' | 'title' | 'pauseSeconds' | 'displayCards'>,
  desktopMode = false,
): string {
  const digits = Math.max(2, String(Math.max(1, total)).length);
  const num = String(index + 1).padStart(digits, '0');
  const rawTitle = item.kind === 'pause' && (!item.title || /^Pause/i.test(item.title))
    ? `Pause_${formatPauseTag(item.pauseSeconds)}`
    : item.title;
  const stem = safeFileStem(rawTitle, item.kind === 'mp4' ? 'Video' : item.kind === 'pause' ? 'Pause' : 'Audio');
  return `${num}_${stem}.${effectiveOutputExt(item, desktopMode)}`;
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

export interface ClipValidationResult {
  valid: boolean;
  /** True when a newly added `range` clip has both Start and End blank ("Not marked yet"). */
  unmarked?: boolean;
  startSec: number | null;
  endSec: number | null;
  durationSec: number | null;
  error?: string;
  canSwap?: boolean;
}

/** True when a `Start → End range` clip has neither Start nor End marked yet (brand-new blank clip). */
export function isUnmarkedRangeClip(
  row: Pick<MediaClipBase, 'mode' | 'startText' | 'endText'>,
): boolean {
  return row.mode === 'range' && !(row.startText || '').trim() && !(row.endText || '').trim();
}

/** Validates a YouTube or local clip row's mode & Start/End timestamps (catching blank unmarked ranges, Start >= End & malformed times cleanly!). */
export function validateYouTubeClip(row: Pick<YtClipRow, 'mode' | 'startText' | 'endText' | 'firstSeconds'>): ClipValidationResult {
  if (row.mode === 'whole') {
    return { valid: true, startSec: null, endSec: null, durationSec: null };
  }
  if (row.mode === 'from-start') {
    const sec = Number(row.firstSeconds);
    if (!Number.isFinite(sec) || sec <= 0) {
      return { valid: false, startSec: 0, endSec: null, durationSec: null, error: 'Enter a positive number of seconds from the start.' };
    }
    return { valid: true, startSec: 0, endSec: Math.round(sec), durationSec: Math.round(sec) };
  }
  const sRaw = (row.startText || '').trim();
  const eRaw = (row.endText || '').trim();
  if (!sRaw && !eRaw) {
    return {
      valid: false,
      unmarked: true,
      startSec: null,
      endSec: null,
      durationSec: null,
      error: 'No Start or End marked yet — mark its times, switch to Whole video/file, or remove it.',
    };
  }
  const sNum = sRaw ? parseTime(sRaw) : NaN;
  const eNum = eRaw ? parseTime(eRaw) : NaN;
  const s = sRaw && Number.isFinite(sNum) && sNum >= 0 ? sNum : null;
  const e = eRaw && Number.isFinite(eNum) && eNum >= 0 ? eNum : null;
  if (sRaw && s === null) {
    return { valid: false, startSec: null, endSec: e, durationSec: null, error: `Start time "${sRaw}" is not a valid timestamp (try 0:30 or 1:15).` };
  }
  if (eRaw && e === null) {
    return { valid: false, startSec: s, endSec: null, durationSec: null, error: `End time "${eRaw}" is not a valid timestamp (try 1:45 or 3:10).` };
  }
  const effStart = s ?? 0;
  if (e !== null && e <= effStart) {
    const sLbl = sRaw || '0:00';
    return {
      valid: false,
      startSec: effStart,
      endSec: e,
      durationSec: null,
      canSwap: s !== null && s > e,
      error: `Start (${sLbl}) must be earlier than End (${eRaw})`,
    };
  }
  const durationSec = e !== null ? Math.max(0, e - effStart) : null;
  return { valid: true, startSec: s, endSec: e, durationSec };
}

/** True for the 3 YouTube (No Chapters) single-clip segment types. */
export function isYouTubeNoChaptersSegment(item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source'>): boolean {
  return (item.kind === 'mp3' && item.mp3Source === 'youtube')
    || (item.kind === 'mp4' && (item.mp4Source === 'youtube' || item.mp4Source === 'yt-visual'));
}

/** True for the 3 YouTube (With Chapters) segment types. */
export function isYouTubeWithChaptersSegment(item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source'>): boolean {
  return (item.kind === 'mp3' && item.mp3Source === 'youtube-chapters')
    || (item.kind === 'mp4' && (item.mp4Source === 'youtube-chapters' || item.mp4Source === 'yt-visual-chapters'));
}

/** True for all YouTube segment types (No Chapters, With Chapters, and legacy stitch). */
export function isYouTubeClipSegment(item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source'>): boolean {
  return isYouTubeNoChaptersSegment(item)
    || isYouTubeWithChaptersSegment(item)
    || (item.kind === 'mp3' && item.mp3Source === 'youtube-stitch')
    || (item.kind === 'mp4' && item.mp4Source === 'youtube-stitch');
}

/** Returns the single YouTube clip for a 1-clip segment (defaulting to Whole video when a URL is present). */
export function getSingleYouTubeClip(item: Pick<ProgramItem, 'id' | 'youtubeUrl' | 'clips'>): YtClipRow {
  const url = getPrimaryYouTubeUrl(item);
  if (item.clips && item.clips.length > 0) {
    const first = item.clips[0];
    return { ...first, url: (first.url || '').trim() || url };
  }
  return makeClipRow(`${item.id}_c1`, { url, mode: 'whole', startText: '', endText: '', label: '' });
}

/** Returns the single Local PC clip for a 1-clip segment (defaulting to Whole file when uploadedMediaFile is set). */
export function getSingleLocalClip(
  item: Pick<ProgramItem, 'id' | 'kind' | 'mp3Source' | 'mp4Source' | 'localClips' | 'uploadedMediaFile' | 'uploadedMediaFiles' | 'audioPolish' | 'videoPolish'>,
): LocalClipRow | null {
  const eff = getEffectiveLocalClips(item);
  if (eff.length > 0 && eff[0].file) return eff[0];
  if (item.uploadedMediaFile && item.uploadedMediaFile.trim()) {
    return makeLocalClipRow(`${item.id}_lc1`, { file: item.uploadedMediaFile.trim(), mode: 'whole' });
  }
  return null;
}

/** Returns the segment's primary YouTube link, falling back to `clips[0].url` for legacy saved projects. */
export function getPrimaryYouTubeUrl(item: Pick<ProgramItem, 'youtubeUrl' | 'clips'>): string {
  const direct = (item.youtubeUrl || '').trim();
  if (direct) return direct;
  return effectiveClipUrl(item.clips || [], 0);
}

/** Checks all clip rows on a YouTube segment; returns the first invalid clip's index + validation result, or null when valid. */
export function validateItemYouTubeClips(
  item: Pick<ProgramItem, 'kind' | 'mp3Source' | 'mp4Source' | 'clips'>,
): { clipIndex: number; check: ClipValidationResult } | null {
  if (!isYouTubeClipSegment(item)) return null;
  const clips = item.clips || [];
  for (let i = 0; i < clips.length; i++) {
    const check = validateYouTubeClip(clips[i]);
    if (!check.valid) return { clipIndex: i, check };
  }
  return null;
}

/** Materializes every clip's inherited URL into a concrete `url` string so reordering or deleting Clip 1 never shifts another clip's video! */
export function materializeClipUrls(clips: readonly YtClipRow[]): YtClipRow[] {
  return clips.map((c, idx) => ({
    ...c,
    url: effectiveClipUrl(clips, idx),
  }));
}

/** Safely reorders YouTube clips within a segment (preserving exact resolved video URLs across every move). */
export function reorderYouTubeClips(clips: readonly YtClipRow[], fromIdx: number, toIdx: number): YtClipRow[] {
  if (fromIdx < 0 || fromIdx >= clips.length || toIdx < 0 || toIdx >= clips.length || fromIdx === toIdx) {
    return clips.map((c) => ({ ...c }));
  }
  const next = materializeClipUrls(clips);
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

/** Safely removes one YouTube clip from a segment (preserving resolved URLs on remaining clips & returning an exact Undo snapshot). */
export function removeYouTubeClip(
  clips: readonly YtClipRow[],
  removeIdx: number,
  allowLast = false,
): { nextClips: YtClipRow[]; removed: YtClipRow; removedIndex: number } | null {
  if ((!allowLast && clips.length <= 1) || removeIdx < 0 || removeIdx >= clips.length) return null;
  const materialized = materializeClipUrls(clips);
  const [removed] = materialized.splice(removeIdx, 1);
  return { nextClips: materialized, removed, removedIndex: removeIdx };
}

/** Unmarks/clears either Start or End on a clip; if both endpoints are now blank, cleanly reverts mode to Whole video/file. */
export function unmarkClipEndpoint(row: MediaClipBase, which: 'start' | 'end'): void {
  if (which === 'start') row.startText = '';
  else row.endText = '';
  if (!row.startText.trim() && !row.endText.trim()) {
    row.mode = 'whole';
  } else {
    row.mode = 'range';
  }
}

/** Swaps Start ↔ End on a clip (1-click fix when Start was accidentally marked later than End). */
export function swapClipEndpoints(row: MediaClipBase): void {
  const prevStart = (row.startText || '').trim();
  const prevEnd = (row.endText || '').trim();
  row.startText = prevEnd;
  row.endText = prevStart;
  row.mode = 'range';
}

/**
 * Resolves the effective ordered `LocalClipRow[]` for any of the 10 local PC-file segment types.
 * Transparently falls back to legacy `uploadedMediaFiles` or `uploadedMediaFile` + `trimStartSec`/`trimEndSec`
 * so existing saved concerts load with zero migration friction!
 */
export function getEffectiveLocalClips(
  item: Pick<ProgramItem, 'id' | 'kind' | 'mp3Source' | 'mp4Source' | 'localClips' | 'uploadedMediaFile' | 'uploadedMediaFiles' | 'audioPolish' | 'videoPolish'>,
): LocalClipRow[] {
  if (Array.isArray(item.localClips)) {
    if (item.localClips.length === 0) return [];
    let lastFile = (item.uploadedMediaFile || '').trim();
    return item.localClips.map((c, idx) => {
      const own = (c.file || '').trim();
      if (own) lastFile = own;
      return makeLocalClipRow(c.id || `${item.id}_lc${idx + 1}`, {
        file: own || lastFile,
        mode: c.mode || 'whole',
        startText: c.startText || '',
        endText: c.endText || '',
        firstSeconds: Number.isFinite(Number(c.firstSeconds)) ? Math.max(1, Number(c.firstSeconds)) : 60,
        label: c.label || '',
      });
    });
  }
  const isMulti =
    (item.kind === 'mp3' && (item.mp3Source === 'multi-upload' || item.mp3Source === 'multi-video-extract'))
    || (item.kind === 'mp4' && item.mp4Source === 'multi-upload');
  if (isMulti && Array.isArray(item.uploadedMediaFiles) && item.uploadedMediaFiles.length > 0) {
    return item.uploadedMediaFiles
      .filter((f) => typeof f === 'string' && f.trim())
      .map((f, idx) => makeLocalClipRow(`${item.id}_lc${idx + 1}`, { file: f.trim(), mode: 'whole' }));
  }
  if (item.uploadedMediaFile && item.uploadedMediaFile.trim()) {
    const t0 = item.kind === 'mp3' ? Number(item.audioPolish?.trimStartSec) || 0 : Number(item.videoPolish?.trimStartSec) || 0;
    const t1 = item.kind === 'mp3' ? Number(item.audioPolish?.trimEndSec) || 0 : Number(item.videoPolish?.trimEndSec) || 0;
    const hasTrim = t0 > 0 || t1 > 0;
    return [
      makeLocalClipRow(`${item.id}_lc1`, {
        file: item.uploadedMediaFile.trim(),
        mode: hasTrim ? 'range' : 'whole',
        startText: t0 > 0 ? formatClipClock(t0) : '',
        endText: t1 > 0 ? formatClipClock(t1) : '',
      }),
    ];
  }
  return [];
}

/** Keeps legacy `uploadedMediaFile` / `uploadedMediaFiles` mirrored cleanly from `item.localClips` without erasing a loaded primary file when `localClips` is blank (`[]`). */
export function syncLegacyLocalFieldsFromClips(item: ProgramItem): void {
  if (!Array.isArray(item.localClips)) return;
  const files = item.localClips.map((c) => (c.file || '').trim()).filter(Boolean);
  if (files.length > 0) {
    item.uploadedMediaFile = files[0];
    item.uploadedMediaFiles = files;
  } else if (Array.isArray(item.uploadedMediaFiles)) {
    item.uploadedMediaFiles = [];
  }
  // Clear legacy single-trim fields once explicit localClips take over so nothing double-trims!
  if (item.localClips.length > 0) {
    if (item.audioPolish) {
      item.audioPolish.trimStartSec = 0;
      item.audioPolish.trimEndSec = 0;
    }
    if (item.videoPolish) {
      item.videoPolish.trimStartSec = 0;
      item.videoPolish.trimEndSec = 0;
    }
  }
}

/** Validates every local PC-file clip row across all 10 local-file segment types (rejecting Start >= End & malformed times). */
export function validateItemLocalClips(
  item: Pick<ProgramItem, 'id' | 'kind' | 'mp3Source' | 'mp4Source' | 'localClips' | 'uploadedMediaFile' | 'uploadedMediaFiles' | 'audioPolish' | 'videoPolish'>,
): { clipIndex: number; check: ClipValidationResult } | null {
  if (!isLocalClipSegment(item)) return null;
  const clips = getEffectiveLocalClips(item);
  for (let i = 0; i < clips.length; i++) {
    const check = validateYouTubeClip(clips[i]);
    if (!check.valid) return { clipIndex: i, check };
  }
  return null;
}

/** Safely reorders local PC-file clips within a segment (preserving every clip's exact file & time range). */
export function reorderLocalClips(clips: readonly LocalClipRow[], fromIdx: number, toIdx: number): LocalClipRow[] {
  if (fromIdx < 0 || fromIdx >= clips.length || toIdx < 0 || toIdx >= clips.length || fromIdx === toIdx) {
    return clips.map((c) => ({ ...c }));
  }
  const next = clips.map((c) => ({ ...c }));
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

/** Safely removes one local PC-file clip from a multi-clip list (returning an exact Undo snapshot). */
export function removeLocalClip(
  clips: readonly LocalClipRow[],
  removeIdx: number,
  allowLast = false,
): { nextClips: LocalClipRow[]; removed: LocalClipRow; removedIndex: number } | null {
  if ((!allowLast && clips.length <= 1) || removeIdx < 0 || removeIdx >= clips.length) return null;
  const next = clips.map((c) => ({ ...c }));
  const [removed] = next.splice(removeIdx, 1);
  return { nextClips: next, removed, removedIndex: removeIdx };
}

function materializeGenericClips<T extends MediaClipBase>(clips: readonly T[]): T[] {
  if (clips.length > 0 && 'url' in (clips[0] as any)) {
    return materializeClipUrls(clips as unknown as readonly YtClipRow[]) as unknown as T[];
  }
  return clips.map((c) => ({ ...c }));
}

/**
 * 1-click Duplicate Clip (`⧉`): inserts an exact cloned copy directly after `clipIdx`
 * with a fresh unique ID and materialized URL/file (works identically on YouTube & Local PC clips!).
 */
export function duplicateMediaClip<T extends MediaClipBase>(
  clips: readonly T[],
  clipIdx: number,
): { nextClips: T[]; inserted: T; insertedIndex: number } | null {
  if (clipIdx < 0 || clipIdx >= clips.length) return null;
  const next = materializeGenericClips(clips);
  const src = next[clipIdx];
  const inserted: T = {
    ...src,
    id: `${src.id}_dup_${Math.random().toString(36).slice(2, 6)}`,
  };
  next.splice(clipIdx + 1, 0, inserted);
  return { nextClips: next, inserted, insertedIndex: clipIdx + 1 };
}

/**
 * 1-click Split Clip Here (`✂`): cleanly splits `clips[clipIdx]` at `splitSec` into two back-to-back clips
 * (`Start → splitSec` and `splitSec → End`) while keeping URL/file materialized and validating bounds!
 */
export function splitMediaClipAtTime<T extends MediaClipBase>(
  clips: readonly T[],
  clipIdx: number,
  splitSec: number,
  sourceDurationSec?: number | null,
): { nextClips: T[]; first: T; second: T; splitClock: string } | { nextClips: null; error: string } {
  if (clipIdx < 0 || clipIdx >= clips.length) {
    return { nextClips: null, error: 'Select a valid clip first.' };
  }
  const src = clips[clipIdx];
  const chk = validateYouTubeClip(src);
  if (!chk.valid) {
    return { nextClips: null, error: `Fix Clip #${clipIdx + 1}’s Start & End times before splitting it.` };
  }
  const cut = Math.round(Number(splitSec));
  if (!Number.isFinite(cut) || cut < 1) {
    return { nextClips: null, error: 'Play past 0:01 first so there is room to split this clip into two parts.' };
  }

  const effStart = src.mode === 'range' ? (chk.startSec ?? 0) : 0;
  const knownDur = sourceDurationSec && Number.isFinite(sourceDurationSec) && sourceDurationSec > 0
    ? Math.floor(sourceDurationSec)
    : null;
  const explicitEnd = src.mode === 'range'
    ? chk.endSec
    : (src.mode === 'from-start' ? chk.endSec : null);
  const effEnd = explicitEnd ?? knownDur;

  if (cut <= effStart) {
    return {
      nextClips: null,
      error: `Move the player past Clip #${clipIdx + 1}’s Start (${formatClipClock(effStart)}) before clicking Split Here.`,
    };
  }
  if (effEnd !== null && cut >= effEnd) {
    return {
      nextClips: null,
      error: `Move the player earlier than Clip #${clipIdx + 1}’s End (${formatClipClock(effEnd)}) before clicking Split Here.`,
    };
  }

  const next = materializeGenericClips(clips);
  const mat = next[clipIdx];
  const splitClock = formatClipClock(cut);
  const firstStartText = mat.mode === 'range'
    ? (mat.startText || '').trim()
    : '0:00';
  const secondEndText = mat.mode === 'range'
    ? (mat.endText || '').trim()
    : (mat.mode === 'from-start' && chk.endSec !== null ? formatClipClock(chk.endSec) : '');

  const first: T = {
    ...mat,
    mode: 'range',
    startText: firstStartText,
    endText: splitClock,
  };
  const second: T = {
    ...mat,
    id: `${mat.id}_sp_${Math.random().toString(36).slice(2, 6)}`,
    mode: 'range',
    startText: splitClock,
    endText: secondEndText,
    label: mat.label?.trim() ? `${mat.label.trim()} (Part 2)` : '',
  };
  next.splice(clipIdx, 1, first, second);
  return { nextClips: next, first, second, splitClock };
}

export interface ClipOverlapWarning {
  clipAIdx: number;
  clipBIdx: number;
  overlapSec: number | null;
}

export interface ClipListStats {
  totalDurationSec: number;
  hasUnknownDuration: boolean;
  hasInvalid: boolean;
  /** Number of newly added blank range clips awaiting Start/End marking (excluded from duration & overlap warnings). */
  unmarkedCount: number;
  overlaps: ClipOverlapWarning[];
}

/**
 * Computes live total combined duration across all valid clips AND detects gentle overlap whispers
 * strictly between clips drawn from the exact same video/audio source!
 */
export function computeClipListStats<T extends MediaClipBase>(
  clips: readonly T[],
  getSourceKey: (clip: T, idx: number) => string,
  getSourceDurationSec: (sourceKey: string) => number | null,
): ClipListStats {
  let totalDurationSec = 0;
  let hasUnknownDuration = false;
  let hasInvalid = false;
  let unmarkedCount = 0;

  const intervals: Array<{ idx: number; key: string; startSec: number; endSec: number | null }> = [];
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const chk = validateYouTubeClip(c);
    if (!chk.valid) {
      if (chk.unmarked) unmarkedCount++;
      else hasInvalid = true;
      continue;
    }
    const key = (getSourceKey(c, i) || '').trim();
    const srcDur = key ? getSourceDurationSec(key) : null;
    const validSrcDur = srcDur !== null && Number.isFinite(srcDur) && srcDur > 0 ? srcDur : null;

    let startSec = 0;
    let endSec: number | null = null;
    if (c.mode === 'whole') {
      startSec = 0;
      endSec = validSrcDur;
    } else if (c.mode === 'from-start') {
      startSec = 0;
      endSec = chk.endSec !== null ? (validSrcDur !== null ? Math.min(chk.endSec, validSrcDur) : chk.endSec) : null;
    } else {
      startSec = chk.startSec ?? 0;
      endSec = chk.endSec !== null ? chk.endSec : validSrcDur;
    }

    if (endSec !== null && endSec >= startSec) {
      totalDurationSec += Math.max(0, endSec - startSec);
    } else {
      hasUnknownDuration = true;
    }

    if (key) {
      intervals.push({ idx: i, key, startSec, endSec });
    }
  }

  const overlaps: ClipOverlapWarning[] = [];
  for (let a = 0; a < intervals.length; a++) {
    for (let b = a + 1; b < intervals.length; b++) {
      const ia = intervals[a];
      const ib = intervals[b];
      if (ia.key !== ib.key) continue;
      const aEnd = ia.endSec ?? Infinity;
      const bEnd = ib.endSec ?? Infinity;
      const ovStart = Math.max(ia.startSec, ib.startSec);
      const ovEnd = Math.min(aEnd, bEnd);
      if (ovEnd > ovStart) {
        overlaps.push({
          clipAIdx: ia.idx,
          clipBIdx: ib.idx,
          overlapSec: Number.isFinite(ovEnd) ? Math.max(1, Math.round(ovEnd - ovStart)) : null,
        });
      }
    }
  }

  return {
    totalDurationSec: Math.round(totalDurationSec),
    hasUnknownDuration,
    hasInvalid,
    unmarkedCount,
    overlaps,
  };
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
  const p = item.audioPolish;
  const hasTrim = (Number(p.trimStartSec) || 0) > 0 || (Number(p.trimEndSec) || 0) > 0;
  if (item.mp3Source === 'video-extract' || item.mp3Source === 'multi-video-extract' || item.mp3Source === 'multi-upload' || item.mp3Source === 'tts-music' || item.mp3Source === 'record-music' || item.mp3Source === 'combine-segments') {
    return true;
  }
  if (item.mp3Source === 'upload') return item.audioPolishEnabled || hasTrim;
  if (clipCount > 1) return true;
  return hasTrim || p.fadeInOut || p.evenVolume || p.trimSilence || p.soundPreset !== 'none' || Math.abs(p.speed - 1) > 0.01;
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
  const projOut: ProgramProject = {
    title: project.title,
    os: project.os,
    largeText: project.largeText,
    nextPanelNum: project.nextPanelNum,
    items: project.items.map((it) => ({
      ...it,
      audioPolish: { ...it.audioPolish },
      videoPolish: { ...it.videoPolish, titleCard: { ...it.videoPolish.titleCard } },
      clips: it.clips.map((c) => ({ ...c })),
      ...(it.talkMarkers ? { talkMarkers: it.talkMarkers.map((m) => ({ ...m })) } : {}),
      ...(it.displayCards ? { displayCards: it.displayCards.map((d) => ({ ...d })) } : {}),
      ...(it.uploadedMediaFiles ? { uploadedMediaFiles: [...it.uploadedMediaFiles] } : {}),
      ...(it.localClips ? { localClips: it.localClips.map((c) => ({ ...c })) } : {}),
      ...(it.photoSlides ? { photoSlides: it.photoSlides.map((s) => ({ ...s })) } : {}),
      ...(it.curtainCard ? { curtainCard: { ...it.curtainCard } } : {}),
      ...(it.countdownConfig ? { countdownConfig: { ...it.countdownConfig } } : {}),
      ...(it.visualEnhance ? { visualEnhance: { ...it.visualEnhance } } : {}),
      ...(it.sourceSegmentIds ? { sourceSegmentIds: [...it.sourceSegmentIds] } : {}),
      ...(it.joinedFromLabels ? { joinedFromLabels: [...it.joinedFromLabels] } : {}),
    })),
    ...(project.eventDate !== undefined ? { eventDate: project.eventDate } : {}),
    ...(project.eventTime !== undefined ? { eventTime: project.eventTime } : {}),
    ...(project.venue !== undefined ? { venue: project.venue } : {}),
    ...(project.targetDurationMin !== undefined ? { targetDurationMin: project.targetDurationMin } : {}),
    ...(project.notes ? { notes: { ...project.notes } } : {}),
    ...(project.attendance ? { attendance: { ...project.attendance, guests: project.attendance.guests.map((g) => ({ ...g })) } } : {}),
    ...(project.lobbyMusicFile ? { lobbyMusicFile: project.lobbyMusicFile } : {}),
    ...(project.lobbyMusicEnabled !== undefined ? { lobbyMusicEnabled: Boolean(project.lobbyMusicEnabled) } : {}),
    ...(project.lobbyMusicVolume !== undefined ? { lobbyMusicVolume: project.lobbyMusicVolume } : {}),
    ...(project.relayRoom && typeof project.relayRoom === 'object' ? { relayRoom: project.relayRoom } : {}),
    ...(project.builtProjectHash !== undefined ? { builtProjectHash: project.builtProjectHash } : {}),
    ...(project.builtProjectAt ? { builtProjectAt: project.builtProjectAt } : {}),
    ...(project.lastDeliveredHash ? { lastDeliveredHash: project.lastDeliveredHash } : {}),
    ...(project.lastDeliveredAt ? { lastDeliveredAt: project.lastDeliveredAt } : {}),
  };
  const payload: SerializedProjectFile = {
    app: 'SuperUtils',
    kind: 'program',
    version: 1,
    savedAt: new Date().toISOString(),
    project: projOut,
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
    const kind: ItemKind = it.kind === 'mp4' || it.kind === 'pause' || it.kind === 'slide' || it.kind === 'stop' ? it.kind : 'mp3';
    const numMatch = typeof it.id === 'string' ? it.id.match(/^p(\d+)$/) : null;
    const num = numMatch ? Number(numMatch[1]) : i + 1;
    if (num > maxNum) maxNum = num;
    const base = createItem(kind, num);
    const clips: YtClipRow[] = Array.isArray(it.clips)
      ? it.clips.map((c: any, ci: number) =>
          makeClipRow(typeof c?.id === 'string' ? c.id : `${base.id}_c${ci + 1}`, {
            url: typeof c?.url === 'string' ? c.url : '',
            mode: c?.mode === 'whole' || c?.mode === 'from-start' ? c.mode : 'range',
            startText: typeof c?.startText === 'string' ? c.startText : '',
            endText: typeof c?.endText === 'string' ? c.endText : '',
            firstSeconds: Number.isFinite(Number(c?.firstSeconds)) ? Math.max(1, Number(c.firstSeconds)) : 60,
            label: typeof c?.label === 'string' ? c.label : '',
          }),
        )
      : [];
    const parsedYoutubeUrl = typeof it.youtubeUrl === 'string' && it.youtubeUrl.trim()
      ? it.youtubeUrl.trim()
      : (clips[0]?.url || '');
    const validMp3Sources = new Set<Mp3Source>([
      'tts', 'docx-tts', 'tts-music', 'record', 'record-music',
      'youtube', 'youtube-chapters', 'youtube-stitch', 'upload', 'multi-upload',
      'video-extract', 'multi-video-extract', 'combine-segments',
    ]);
    const validMp4Sources = new Set<Mp4Source>([
      'youtube', 'youtube-chapters', 'youtube-stitch', 'upload', 'multi-upload',
      'photos', 'title-card', 'countdown', 'webcam',
      'audio-scenery', 'audio-visualizer', 'audio-lyrics',
      'audio-portrait', 'tts-portrait', 'yt-visual', 'yt-visual-chapters',
      'combine-segments', 'video-swap-audio',
    ]);
    const parsedMp3Source: Mp3Source = validMp3Sources.has(it.mp3Source) ? it.mp3Source : 'tts';
    const parsedMp4Source: Mp4Source = validMp4Sources.has(it.mp4Source) ? it.mp4Source : 'youtube';

    const validVisualThemes = new Set<ConcertVisualTheme>(['oak', 'navy', 'burgundy', 'cream', 'emerald']);
    const validScenery = new Set<SceneryPresetId>(['concert-hall', 'moonlit-lake', 'golden-forest', 'antique-piano', 'starlit-mountains', 'ocean-sunset']);
    const validVis = new Set<VisualizerStyleId>(['golden-wave', 'brass-bars', 'dual-ribbon']);

    items.push({
      ...base,
      id: `p${num}`,
      title: typeof it.title === 'string' && it.title.trim() ? it.title.trim().slice(0, 80) : base.title,
      mp3Source: parsedMp3Source,
      ttsHtml: typeof it.ttsHtml === 'string' ? it.ttsHtml : '',
      voiceId: typeof it.voiceId === 'string' && it.voiceId ? it.voiceId : base.voiceId,
      speed: Number.isFinite(Number(it.speed)) ? Math.max(0.5, Math.min(2, Number(it.speed))) : 1,
      accentWarmth: Number.isFinite(Number(it.accentWarmth)) ? Math.max(0.05, Math.min(0.75, Number(it.accentWarmth))) : 0.3,
      audioPolish: { ...defaultAudioPolish(), ...(it.audioPolish && typeof it.audioPolish === 'object' ? it.audioPolish : {}) },
      audioPolishEnabled: Boolean(it.audioPolishEnabled),
      mp4Source: parsedMp4Source,
      videoPolish: {
        ...defaultVideoPolish(),
        ...(it.videoPolish && typeof it.videoPolish === 'object' ? it.videoPolish : {}),
        titleCard: {
          ...defaultVideoPolish().titleCard,
          ...(it.videoPolish?.titleCard && typeof it.videoPolish.titleCard === 'object' ? it.videoPolish.titleCard : {}),
        },
      },
      videoPolishEnabled: Boolean(it.videoPolishEnabled),
      ...(parsedYoutubeUrl ? { youtubeUrl: parsedYoutubeUrl } : { youtubeUrl: '' }),
      ...(typeof it.youtubeChaptersExploded === 'boolean' ? { youtubeChaptersExploded: it.youtubeChaptersExploded } : {}),
      ...(Array.isArray(it.joinedFromLabels)
        ? { joinedFromLabels: it.joinedFromLabels.filter((s: any) => typeof s === 'string' && s.trim()).slice(0, 40) }
        : {}),
      clips,
      stitchOnPc: Boolean(it.stitchOnPc),
      pauseSeconds: Number.isFinite(Number(it.pauseSeconds)) ? Math.max(0.5, Math.min(600, Number(it.pauseSeconds))) : 5,
      ...(typeof it.artist === 'string' ? { artist: it.artist.slice(0, 100) } : {}),
      ...(typeof it.speakingNotes === 'string' ? { speakingNotes: it.speakingNotes } : {}),
      ...(Array.isArray(it.talkMarkers)
        ? {
            talkMarkers: it.talkMarkers
              .filter((m: any) => m && Number.isFinite(Number(m.timeSec)))
              .map((m: any, mi: number) => ({
                id: typeof m.id === 'string' ? m.id : `tm_${mi + 1}`,
                timeSec: Math.max(0, Number(m.timeSec)),
                note: typeof m.note === 'string' ? m.note.slice(0, 200) : '',
              })),
          }
        : {}),
      ...(Array.isArray(it.displayCards)
        ? {
            displayCards: it.displayCards
              .filter((d: any) => d && typeof d === 'object')
              .slice(0, 30)
              .map((d: any, di: number) => ({
                id: typeof d.id === 'string' ? d.id : `dc_${di + 1}`,
                theme: ['navy', 'burgundy', 'cream', 'emerald', 'amber', 'plum'].includes(d.theme) ? d.theme : 'navy',
                layout: ['photo-left', 'photo-right', 'top-banner', 'story-only'].includes(d.layout) ? d.layout : 'photo-left',
                headline: typeof d.headline === 'string' ? d.headline.slice(0, 120) : '',
                bodyHtml: typeof d.bodyHtml === 'string' ? d.bodyHtml : '',
                ...(typeof d.imageFile === 'string' && d.imageFile ? { imageFile: d.imageFile } : {}),
                ...(typeof d.imageCaption === 'string' && d.imageCaption ? { imageCaption: d.imageCaption.slice(0, 140) } : {}),
                ...(Number.isFinite(Number(d.startSec)) ? { startSec: Math.max(0, Number(d.startSec)) } : {}),
              })),
          }
        : {}),
      ...(it.cardAdvanceMode === 'timed' || it.cardAdvanceMode === 'manual' ? { cardAdvanceMode: it.cardAdvanceMode } : {}),
      ...(typeof it.showVideoSideCard === 'boolean' ? { showVideoSideCard: it.showVideoSideCard } : {}),
      ...(typeof it.slideSubtitle === 'string' ? { slideSubtitle: it.slideSubtitle.slice(0, 160) } : {}),
      ...((kind === 'mp3' || kind === 'mp4') && typeof it.programNoteHtml === 'string' && it.programNoteHtml.trim()
        ? { programNoteHtml: it.programNoteHtml }
        : {}),
      ...(typeof it.diskFile === 'string' && it.diskFile ? { diskFile: it.diskFile } : {}),
      ...(typeof it.uploadedMediaFile === 'string' && it.uploadedMediaFile ? { uploadedMediaFile: it.uploadedMediaFile } : {}),
      ...(typeof it.docxSourceFile === 'string' && it.docxSourceFile ? { docxSourceFile: it.docxSourceFile.slice(0, 140) } : {}),
      ...(typeof it.bgMusicFile === 'string' && it.bgMusicFile ? { bgMusicFile: it.bgMusicFile.slice(0, 160) } : {}),
      ...(Number.isFinite(Number(it.bgMusicVolume)) ? { bgMusicVolume: Math.max(0.04, Math.min(0.45, Number(it.bgMusicVolume))) } : {}),
      ...(Array.isArray(it.uploadedMediaFiles)
        ? { uploadedMediaFiles: it.uploadedMediaFiles.filter((f: any) => typeof f === 'string' && f.trim()).slice(0, 30) }
        : {}),
      ...(Array.isArray(it.localClips)
        ? {
            localClips: it.localClips
              .filter((c: any) => c && typeof c === 'object' && typeof c.file === 'string' && c.file.trim())
              .slice(0, 40)
              .map((c: any, ci: number) =>
                makeLocalClipRow(typeof c.id === 'string' ? c.id : `${base.id}_lc${ci + 1}`, {
                  file: String(c.file).trim(),
                  mode: c.mode === 'range' || c.mode === 'from-start' ? c.mode : 'whole',
                  startText: typeof c.startText === 'string' ? c.startText : '',
                  endText: typeof c.endText === 'string' ? c.endText : '',
                  firstSeconds: Number.isFinite(Number(c.firstSeconds)) ? Math.max(1, Number(c.firstSeconds)) : 60,
                  label: typeof c.label === 'string' ? c.label.slice(0, 100) : '',
                }),
              ),
          }
        : {}),
      ...(Array.isArray(it.photoSlides)
        ? {
            photoSlides: it.photoSlides
              .filter((s: any) => s && typeof s.imageFile === 'string' && s.imageFile.trim())
              .slice(0, 30)
              .map((s: any, si: number) => ({
                id: typeof s.id === 'string' ? s.id : `ps_${si + 1}`,
                imageFile: String(s.imageFile),
                ...(typeof s.caption === 'string' && s.caption ? { caption: s.caption.slice(0, 140) } : {}),
                ...(Number.isFinite(Number(s.durationSec)) && Number(s.durationSec) > 0 ? { durationSec: Math.max(1, Math.min(60, Number(s.durationSec))) } : {}),
              })),
          }
        : {}),
      ...(Number.isFinite(Number(it.photoSlideDefaultSec)) ? { photoSlideDefaultSec: Math.max(1, Math.min(60, Number(it.photoSlideDefaultSec))) } : {}),
      ...(it.photoTimingMode === 'fit-audio' || it.photoTimingMode === 'fixed' ? { photoTimingMode: it.photoTimingMode } : {}),
      ...(typeof it.photoAudioFile === 'string' && it.photoAudioFile ? { photoAudioFile: it.photoAudioFile.slice(0, 160) } : {}),
      ...(it.curtainCard && typeof it.curtainCard === 'object'
        ? {
            curtainCard: {
              ...defaultCurtainCard(),
              theme: validVisualThemes.has(it.curtainCard.theme) ? it.curtainCard.theme : 'oak',
              headline: typeof it.curtainCard.headline === 'string' ? it.curtainCard.headline.slice(0, 120) : 'Evening Concert',
              subtitle: typeof it.curtainCard.subtitle === 'string' ? it.curtainCard.subtitle.slice(0, 180) : '',
              ...(typeof it.curtainCard.footer === 'string' && it.curtainCard.footer ? { footer: it.curtainCard.footer.slice(0, 120) } : {}),
              ...(typeof it.curtainCard.imageFile === 'string' && it.curtainCard.imageFile ? { imageFile: it.curtainCard.imageFile } : {}),
              durationSec: Number.isFinite(Number(it.curtainCard.durationSec)) ? Math.max(2, Math.min(30, Number(it.curtainCard.durationSec))) : 7,
              audioMode: it.curtainCard.audioMode === 'silence' || it.curtainCard.audioMode === 'upload' ? it.curtainCard.audioMode : 'chime',
              ...(typeof it.curtainCard.audioFile === 'string' && it.curtainCard.audioFile ? { audioFile: it.curtainCard.audioFile } : {}),
            },
          }
        : {}),
      ...(it.countdownConfig && typeof it.countdownConfig === 'object'
        ? {
            countdownConfig: {
              ...defaultCountdownConfig(),
              theme: validVisualThemes.has(it.countdownConfig.theme) ? it.countdownConfig.theme : 'oak',
              headline: typeof it.countdownConfig.headline === 'string' ? it.countdownConfig.headline.slice(0, 120) : 'Intermission',
              subtitle: typeof it.countdownConfig.subtitle === 'string' ? it.countdownConfig.subtitle.slice(0, 180) : '',
              durationSec: Number.isFinite(Number(it.countdownConfig.durationSec)) ? Math.max(3, Math.min(3600, Math.round(Number(it.countdownConfig.durationSec)))) : 300,
              ...(typeof it.countdownConfig.musicFile === 'string' && it.countdownConfig.musicFile ? { musicFile: it.countdownConfig.musicFile } : {}),
              endChime: it.countdownConfig.endChime !== false,
            },
          }
        : {}),
      ...(it.visualEnhance && typeof it.visualEnhance === 'object'
        ? {
            visualEnhance: {
              ...defaultVisualEnhance(),
              sceneryPreset: validScenery.has(it.visualEnhance.sceneryPreset) ? it.visualEnhance.sceneryPreset : 'concert-hall',
              visualizerStyle: validVis.has(it.visualEnhance.visualizerStyle) ? it.visualEnhance.visualizerStyle : 'golden-wave',
              theme: validVisualThemes.has(it.visualEnhance.theme) ? it.visualEnhance.theme : 'oak',
              gentleMotion: it.visualEnhance.gentleMotion !== false,
              showTitleOverlay: it.visualEnhance.showTitleOverlay !== false,
              ...(typeof it.visualEnhance.portraitImageFile === 'string' && it.visualEnhance.portraitImageFile ? { portraitImageFile: it.visualEnhance.portraitImageFile } : {}),
              ...(typeof it.visualEnhance.portraitCaption === 'string' && it.visualEnhance.portraitCaption ? { portraitCaption: it.visualEnhance.portraitCaption.slice(0, 140) } : {}),
              ...(typeof it.visualEnhance.lyricsText === 'string' ? { lyricsText: it.visualEnhance.lyricsText.slice(0, 12000) } : {}),
              lyricsMode: it.visualEnhance.lyricsMode === 'page' ? 'page' : 'scroll',
              ytVisualKind: it.visualEnhance.ytVisualKind === 'visualizer' || it.visualEnhance.ytVisualKind === 'portrait' ? it.visualEnhance.ytVisualKind : 'scenery',
            },
          }
        : {}),
      ...(Array.isArray(it.sourceSegmentIds)
        ? { sourceSegmentIds: it.sourceSegmentIds.filter((s: any) => typeof s === 'string' && s.trim()).slice(0, 40) }
        : {}),
      ...(typeof it.combineHideSources === 'boolean' ? { combineHideSources: it.combineHideSources } : {}),
      ...(typeof it.builtRawHash === 'string' && it.builtRawHash ? { builtRawHash: it.builtRawHash } : {}),
      ...(typeof it.builtFinalHash === 'string' && it.builtFinalHash ? { builtFinalHash: it.builtFinalHash } : {}),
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
      ...(typeof p.eventDate === 'string' ? { eventDate: p.eventDate.slice(0, 20) } : {}),
      ...(typeof p.eventTime === 'string' ? { eventTime: p.eventTime.slice(0, 30) } : {}),
      ...(typeof p.venue === 'string' ? { venue: p.venue.slice(0, 120) } : {}),
      ...(Number.isFinite(Number(p.targetDurationMin)) ? { targetDurationMin: Math.max(0, Number(p.targetDurationMin)) } : {}),
      ...(p.notes && typeof p.notes === 'object' ? { notes: p.notes } : {}),
      ...(p.attendance && typeof p.attendance === 'object' && Array.isArray(p.attendance.guests) ? { attendance: p.attendance } : {}),
      ...(typeof p.lobbyMusicFile === 'string' && p.lobbyMusicFile ? { lobbyMusicFile: p.lobbyMusicFile.slice(0, 140) } : {}),
      ...(typeof p.lobbyMusicEnabled === 'boolean' ? { lobbyMusicEnabled: p.lobbyMusicEnabled } : {}),
      ...(Number.isFinite(Number(p.lobbyMusicVolume)) ? { lobbyMusicVolume: Math.max(0.05, Math.min(1, Number(p.lobbyMusicVolume))) } : {}),
      ...(p.relayRoom && typeof p.relayRoom === 'object' && typeof p.relayRoom.roomId === 'string' && p.relayRoom.roomId.trim()
        ? {
            relayRoom: {
              roomId: String(p.relayRoom.roomId).trim().slice(0, 48),
              guestCode: typeof p.relayRoom.guestCode === 'string' ? p.relayRoom.guestCode.trim().slice(0, 16) : '',
              operatorPin: typeof p.relayRoom.operatorPin === 'string' ? p.relayRoom.operatorPin.trim().slice(0, 12) : '',
              maxAudience: Number.isFinite(Number(p.relayRoom.maxAudience)) ? Math.max(5, Math.min(200, Math.round(Number(p.relayRoom.maxAudience)))) : 50,
              relayOrigin: typeof p.relayRoom.relayOrigin === 'string' ? p.relayRoom.relayOrigin.trim().slice(0, 200) : '',
              createdAt: typeof p.relayRoom.createdAt === 'string' ? p.relayRoom.createdAt.slice(0, 40) : '',
              expiresAt: typeof p.relayRoom.expiresAt === 'string' ? p.relayRoom.expiresAt.slice(0, 40) : '',
              ...(typeof p.relayRoom.lockedNewJoins === 'boolean' ? { lockedNewJoins: p.relayRoom.lockedNewJoins } : {}),
              ...(p.relayRoom.uploadedAssets && typeof p.relayRoom.uploadedAssets === 'object'
                ? {
                    uploadedAssets: Object.fromEntries(
                      Object.entries(p.relayRoom.uploadedAssets)
                        .filter((kv): kv is [string, string] => typeof kv[0] === 'string' && typeof kv[1] === 'string' && /^[a-f0-9]{16,64}$/.test(kv[1]))
                        .slice(0, 120),
                    ),
                  }
                : {}),
            },
          }
        : {}),
      ...(typeof p.builtProjectHash === 'string' ? { builtProjectHash: p.builtProjectHash.slice(0, 64) } : {}),
      ...(typeof p.builtProjectAt === 'string' && p.builtProjectAt ? { builtProjectAt: p.builtProjectAt.slice(0, 40) } : {}),
      ...(typeof p.lastDeliveredHash === 'string' && p.lastDeliveredHash ? { lastDeliveredHash: p.lastDeliveredHash.slice(0, 64) } : {}),
      ...(typeof p.lastDeliveredAt === 'string' && p.lastDeliveredAt ? { lastDeliveredAt: p.lastDeliveredAt.slice(0, 40) } : {}),
    },
    scripts: raw.scripts && typeof raw.scripts === 'object' ? raw.scripts : undefined,
  };
}

/** Builds a clean M3U playlist referencing the exact serial-numbered playable filenames in order. */
export function buildM3uPlaylist(
  items: readonly ProgramItem[],
  durations?: ReadonlyMap<string, number>,
  desktopMode = false,
): string {
  const hidden = getBuildingBlockSourceIds(items);
  const playable = items.filter((it) => isPlayableKind(it.kind) && !hidden.has(it.id));
  const lines = ['#EXTM3U'];
  playable.forEach((it, idx) => {
    const dur = Math.round(durations?.get(it.id) ?? (it.kind === 'pause' ? it.pauseSeconds : -1));
    lines.push(`#EXTINF:${dur},${it.title || `Item ${idx + 1}`}`);
    lines.push(itemFilename(idx, playable.length, it, desktopMode));
  });
  return lines.join('\n') + '\n';
}

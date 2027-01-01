// Shared protocol & room types for the Program Builder Concert Relay server.

export type RelayCardThemeId = 'navy' | 'burgundy' | 'cream' | 'emerald' | 'amber' | 'plum';
export type RelayCardLayout = 'photo-left' | 'photo-right' | 'top-banner' | 'story-only';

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

export const ALLOWED_OPERATOR_COMMANDS: ReadonlySet<RelayCommandAction> = new Set([
  'play',
  'pause',
  'toggle',
  'back5',
  'fwd10',
  'restart',
  'prev',
  'next',
  'volUp',
  'volDown',
  'mute',
  'duck',
  'notice',
  'blackout',
  'fullscreen',
  'titleBar',
  'sideCard',
  'prevCard',
  'nextCard',
  'waitBetween',
  'jump',
  'soundCheck',
  'lobbyMusic',
  'exit',
]);

export interface RelayRoomRecord {
  roomId: string;
  programTitle: string;
  subtitle: string;
  eventDate: string;
  eventTime: string;
  venue: string;
  presenterName: string;
  maxAudience: number;
  guestCode: string;
  operatorPin: string;
  guestTokenVersion: number;
  operatorTokenVersion: number;
  lockedNewJoins?: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
}

/** Minimal 90-day tombstone retained after a concert ends (ZERO photos, ZERO PINs/codes). */
export interface ConcludedRoomRecord {
  roomId: string;
  programTitle: string;
  subtitle: string;
  eventDate: string;
  eventTime: string;
  venue: string;
  presenterName: string;
  concludedAt: string;
  purgeAt: string;
}

/** Structured public Concert Card pushed by Mom's laptop (ZERO video/audio URLs). */
export interface PublicConcertCard {
  theme: RelayCardThemeId;
  layout: RelayCardLayout;
  headline: string;
  /** Strictly sanitized inline HTML (`p`, `br`, `b`, `strong`, `i`, `em`, `ul`, `ol`, `li`, `blockquote` only). */
  bodyHtml: string;
  /** Pre-uploaded immutable asset hash (`GET /assets/:roomId/:assetHash`), optional. */
  imageAssetHash?: string;
  imageCaption?: string;
  slideIndex: number;
  slideTotal: number;
  isSideCard?: boolean;
}

export type PublicStageMode =
  | 'waiting'
  | 'lobby'
  | 'card'
  | 'title'
  | 'slide'
  | 'curtain'
  | 'blackout';

/** Sanitized Audience Guest live snapshot — NEVER contains speakingNotes, operatorPin, segment list, or media URLs. */
export interface AudienceLiveState {
  stateSeq: number;
  stageMode: PublicStageMode;
  blackout: boolean;
  programTitle: string;
  subtitle: string;
  eventDate: string;
  eventTime: string;
  venue: string;
  presenterName: string;
  kicker: string;
  serialLabel: string;
  itemTitle: string;
  artist: string;
  slideSubtitle: string;
  coverAssetHash?: string;
  card?: PublicConcertCard | null;
  /** Optional plain-text hall announcement banner (e.g. "Tea Break — 10 Min"); strictly sanitized <= 120 chars. */
  hallNotice?: string;
  hostConnected: boolean;
}

export interface OperatorSegmentEntry {
  index: number;
  serial: string;
  title: string;
  kind: string;
}

/** Full 1:1 Operator state sent ONLY to authenticated Dad Operator sockets. */
export interface OperatorLiveState extends AudienceLiveState {
  currentIndex: number;
  totalItems: number;
  playing: boolean;
  isAutoPaused: boolean;
  fullScreen: boolean;
  showVideoTitleBar: boolean;
  isVideo: boolean;
  hasVideoSideCards: boolean;
  showSideCard: boolean;
  hasManualCards: boolean;
  cardIndex: number;
  cardTotal: number;
  waitBetween: boolean;
  soundCheckActive: boolean;
  hasLobbyMusic: boolean;
  lobbyMusicPlaying: boolean;
  elapsedSec: number;
  durationSec: number;
  totalElapsedSec: number;
  totalShowSec: number;
  remainingSec: number;
  estimatedFinishLabel: string;
  speakingNotes: string;
  nextItemTitle: string;
  pauseCueBanner: string;
  volumePct: number;
  muted: boolean;
  ducked: boolean;
  segments: OperatorSegmentEntry[];
  audienceCount: number;
  maxAudience: number;
  operatorCount: number;
  lockedNewJoins?: boolean;
}

/** Full state message sent from Mom's laptop Host socket to the Relay server. */
export interface HostStatePush {
  stateSeq: number;
  stageMode: PublicStageMode;
  blackout: boolean;
  kicker?: string;
  serialLabel?: string;
  itemTitle?: string;
  artist?: string;
  slideSubtitle?: string;
  coverAssetHash?: string;
  card?: PublicConcertCard | null;
  currentIndex: number;
  totalItems: number;
  playing: boolean;
  isAutoPaused: boolean;
  fullScreen: boolean;
  showVideoTitleBar: boolean;
  isVideo: boolean;
  hasVideoSideCards: boolean;
  showSideCard: boolean;
  hasManualCards: boolean;
  cardIndex: number;
  cardTotal: number;
  waitBetween: boolean;
  soundCheckActive: boolean;
  hasLobbyMusic: boolean;
  lobbyMusicPlaying: boolean;
  elapsedSec: number;
  durationSec: number;
  totalElapsedSec: number;
  totalShowSec: number;
  remainingSec: number;
  estimatedFinishLabel?: string;
  speakingNotes?: string;
  nextItemTitle?: string;
  pauseCueBanner?: string;
  volumePct?: number;
  muted?: boolean;
  ducked?: boolean;
  hallNotice?: string;
  segments?: OperatorSegmentEntry[];
}

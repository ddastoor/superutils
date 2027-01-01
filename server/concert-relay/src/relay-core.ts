// Security-hardened Concert Relay HTTP + WebSocket Server core.
// Supports both production deployment on Google Cloud Always Free e2-micro (behind Caddy TLS 1.3)
// and in-process automated testing & Electron E2E verification.
import { createHmac, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  renderAudienceConcludedPage,
  renderAudiencePage,
  renderLandingPage,
  renderNotFoundPage,
  renderOperatorConcludedPage,
  renderOperatorPage,
} from './mobile-pages.js';
import {
  ASSET_HASH_RE,
  clampMaxAudience,
  clipStr,
  MAX_ASSET_BYTES,
  MAX_ROOM_ASSETS_BYTES,
  normalizeGuestCode,
  normalizeOperatorPin,
  ROOM_ID_RE,
  safeEqual,
  sanitizePublicCard,
  validateImageBytes,
} from './sanitize.js';
import {
  ALLOWED_OPERATOR_COMMANDS,
  type AudienceLiveState,
  type ConcludedRoomRecord,
  type HostStatePush,
  type OperatorLiveState,
  type OperatorSegmentEntry,
  type PublicStageMode,
  type RelayCommandAction,
  type RelayRoomRecord,
} from './types.js';

export interface RelayBuildInfo {
  version: string;
  commit: string;
  shortCommit: string;
  builtAt: string;
}

export interface RelayServerOptions {
  dataDir: string;
  adminSecret: string;
  host?: string;
  port?: number;
  /** Optional explicit HMAC session signing key; derived stably from adminSecret + salt if omitted. */
  sessionSecret?: string;
  /** Optional clock override for deterministic expiration/lockout testing. */
  nowFn?: () => number;
  /** Heartbeat interval ms (default 25000). */
  heartbeatMs?: number;
  /** First-message WebSocket auth timeout ms (default 5000). */
  authTimeoutMs?: number;
  /** Auth brute-force failure limit before lockout (default 5). */
  maxAuthFailures?: number;
  /** Auth lockout window ms (default 15 minutes). */
  authLockoutMs?: number;
  /** Optional build metadata override (used by tests); otherwise loaded from ../release.json or ../package.json. */
  buildInfo?: Partial<RelayBuildInfo>;
}

function loadDefaultBuildInfo(): RelayBuildInfo {
  const baseDir = dirname(dirname(fileURLToPath(import.meta.url)));
  let version = '2.1.0';
  let commit = 'local';
  let shortCommit = 'local';
  let builtAt = '';
  try {
    const pkgPath = join(baseDir, 'package.json');
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
      if (typeof pkg?.version === 'string' && pkg.version.trim()) version = pkg.version.trim();
    }
  } catch { /* ignore */ }
  try {
    const relPath = join(baseDir, 'release.json');
    if (existsSync(relPath)) {
      const rel = JSON.parse(readFileSync(relPath, 'utf8'));
      if (typeof rel?.version === 'string' && rel.version.trim()) version = rel.version.trim();
      if (typeof rel?.commit === 'string' && rel.commit.trim()) {
        commit = rel.commit.trim();
        shortCommit = typeof rel?.shortCommit === 'string' && rel.shortCommit.trim()
          ? rel.shortCommit.trim()
          : commit.slice(0, 7);
      }
      if (typeof rel?.builtAt === 'string') builtAt = rel.builtAt.trim();
    }
  } catch { /* ignore */ }
  return { version, commit, shortCommit, builtAt };
}

interface AssetEntry {
  hash: string;
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  filePath: string;
}

interface AuthedSocket extends WebSocket {
  isAlive?: boolean;
  relayRole?: 'host' | 'operator' | 'guest';
  relayRoomId?: string;
  relayTokenVersion?: number;
  relayClientId?: string;
}

interface LiveRoomState {
  record: RelayRoomRecord;
  assets: Map<string, AssetEntry>;
  totalAssetBytes: number;
  hostSocket: AuthedSocket | null;
  operators: Set<AuthedSocket>;
  guests: Set<AuthedSocket>;
  guestsByClient: Map<string, AuthedSocket>;
  lastHostPush: HostStatePush | null;
}

const CONCLUDED_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const CLIENT_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

interface AuthFailBucket {
  count: number;
  firstAt: number;
  lockedUntil: number;
}

interface SessionPayload {
  r: string;
  role: 'guest' | 'operator';
  v: number;
  exp: number;
}

const VALID_STAGE_MODES = new Set<PublicStageMode>([
  'waiting', 'lobby', 'card', 'title', 'slide', 'curtain', 'blackout',
]);

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, filePath);
}

function atomicWriteBuffer(filePath: string, data: Buffer): void {
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, data, { mode: 0o600 });
  renameSync(tmp, filePath);
}

function mimeFromExt(ext: string): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return null;
}

export function createRelayServer(opts: RelayServerOptions) {
  if (!opts.adminSecret || opts.adminSecret.trim().length < 16) {
    throw new Error('RELAY_ADMIN_SECRET must be set and at least 16 characters long.');
  }
  const adminSecret = opts.adminSecret.trim();
  const dataDir = opts.dataDir;
  const roomsRoot = join(dataDir, 'rooms');
  const concludedRoot = join(dataDir, 'concluded');
  mkdirSync(roomsRoot, { recursive: true });
  mkdirSync(concludedRoot, { recursive: true });

  const nowFn = opts.nowFn || (() => Date.now());
  const heartbeatMs = Math.max(500, opts.heartbeatMs ?? 25_000);
  const authTimeoutMs = Math.max(500, opts.authTimeoutMs ?? 5_000);
  const maxAuthFailures = Math.max(2, opts.maxAuthFailures ?? 5);
  const authLockoutMs = Math.max(1000, opts.authLockoutMs ?? 15 * 60 * 1000);
  const sessionKey = createHmac('sha256', opts.sessionSecret || adminSecret)
    .update('superutils-concert-relay-session-key-v1')
    .digest();

  const startedAt = nowFn();
  const baseBuild = loadDefaultBuildInfo();
  const buildInfo: RelayBuildInfo = {
    version: opts.buildInfo?.version || baseBuild.version,
    commit: opts.buildInfo?.commit || baseBuild.commit,
    shortCommit: opts.buildInfo?.shortCommit || (opts.buildInfo?.commit ? opts.buildInfo.commit.slice(0, 7) : baseBuild.shortCommit),
    builtAt: opts.buildInfo?.builtAt ?? baseBuild.builtAt,
  };
  const rooms = new Map<string, LiveRoomState>();
  const concludedRooms = new Map<string, ConcludedRoomRecord>();
  const authFails = new Map<string, AuthFailBucket>();
  const ipReqCounts = new Map<string, { count: number; resetAt: number }>();

  // ---- Session Token Sign / Verify ----
  function signSessionToken(payload: SessionPayload): string {
    const body = base64UrlEncode(JSON.stringify(payload));
    const sig = base64UrlEncode(createHmac('sha256', sessionKey).update(body).digest());
    return `${body}.${sig}`;
  }

  function verifySessionToken(token: string): SessionPayload | null {
    if (!token || typeof token !== 'string') return null;
    const dot = token.indexOf('.');
    if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
    const body = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expectedSig = base64UrlEncode(createHmac('sha256', sessionKey).update(body).digest());
    if (!safeEqual(sig, expectedSig)) return null;
    try {
      const parsed = JSON.parse(base64UrlDecode(body).toString('utf8')) as SessionPayload;
      if (
        !parsed ||
        typeof parsed.r !== 'string' ||
        !ROOM_ID_RE.test(parsed.r) ||
        (parsed.role !== 'guest' && parsed.role !== 'operator') ||
        typeof parsed.v !== 'number' ||
        typeof parsed.exp !== 'number'
      ) {
        return null;
      }
      if (parsed.exp <= nowFn()) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function parseCookie(req: http.IncomingMessage, name: string): string {
    const raw = req.headers.cookie || '';
    for (const part of raw.split(';')) {
      const eq = part.indexOf('=');
      if (eq < 0) continue;
      if (part.slice(0, eq).trim() === name) {
        return decodeURIComponent(part.slice(eq + 1).trim());
      }
    }
    return '';
  }

  // ---- Load Persisted Rooms from Disk on Boot (Survives VM Reboots!) ----
  function loadRoomsFromDisk(): void {
    rooms.clear();
    if (!existsSync(roomsRoot)) return;
    for (const entry of readdirSync(roomsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || !ROOM_ID_RE.test(entry.name)) continue;
      const roomDir = join(roomsRoot, entry.name);
      const metaPath = join(roomDir, 'room.json');
      if (!existsSync(metaPath)) continue;
      try {
        const rec = JSON.parse(readFileSync(metaPath, 'utf8')) as RelayRoomRecord;
        if (!rec || rec.roomId !== entry.name) continue;
        const assets = new Map<string, AssetEntry>();
        let totalAssetBytes = 0;
        const assetsDir = join(roomDir, 'assets');
        if (existsSync(assetsDir)) {
          for (const f of readdirSync(assetsDir)) {
            const m = f.match(/^([a-f0-9]{16,64})\.(jpg|png|webp)$/);
            if (!m) continue;
            const fp = join(assetsDir, f);
            const st = statSync(fp);
            const mime = mimeFromExt(m[2]);
            if (!mime || !st.isFile() || st.size > MAX_ASSET_BYTES) continue;
            assets.set(m[1], {
              hash: m[1],
              ext: m[2] as 'jpg' | 'png' | 'webp',
              mime,
              sizeBytes: st.size,
              filePath: fp,
            });
            totalAssetBytes += st.size;
          }
        }
        rooms.set(rec.roomId, {
          record: rec,
          assets,
          totalAssetBytes,
          hostSocket: null,
          operators: new Set(),
          guests: new Set(),
          guestsByClient: new Map(),
          lastHostPush: null,
        });
      } catch {
        // Ignore corrupted room folder safely
      }
    }

    // Load 90-day concluded concert tombstones (zero PINs/assets)
    concludedRooms.clear();
    if (existsSync(concludedRoot)) {
      const now = nowFn();
      for (const f of readdirSync(concludedRoot)) {
        const m = f.match(/^([a-z0-9][a-z0-9_-]{3,47})\.json$/);
        if (!m) continue;
        const fp = join(concludedRoot, f);
        try {
          const rec = JSON.parse(readFileSync(fp, 'utf8')) as ConcludedRoomRecord;
          if (!rec || rec.roomId !== m[1]) continue;
          const purgeMs = Date.parse(rec.purgeAt);
          if (Number.isFinite(purgeMs) && purgeMs <= now) {
            rmSync(fp, { force: true });
            continue;
          }
          concludedRooms.set(rec.roomId, rec);
        } catch { /* ignore corrupted tombstone */ }
      }
    }
  }
  loadRoomsFromDisk();

  // ---- Build Strictly Sanitized Audience vs Full Operator State Snapshots ----
  function buildAudienceState(room: LiveRoomState): AudienceLiveState {
    const rec = room.record;
    const p = room.lastHostPush;
    if (!p) {
      return {
        stateSeq: 0,
        stageMode: 'waiting',
        blackout: false,
        programTitle: rec.programTitle,
        subtitle: rec.subtitle,
        eventDate: rec.eventDate,
        eventTime: rec.eventTime,
        venue: rec.venue,
        presenterName: rec.presenterName,
        kicker: 'Upcoming Concert',
        serialLabel: '',
        itemTitle: rec.programTitle,
        artist: '',
        slideSubtitle: '',
        hostConnected: Boolean(room.hostSocket && room.hostSocket.readyState === WebSocket.OPEN),
        card: null,
      };
    }
    return {
      stateSeq: p.stateSeq,
      stageMode: p.stageMode,
      blackout: Boolean(p.blackout),
      programTitle: rec.programTitle,
      subtitle: rec.subtitle,
      eventDate: rec.eventDate,
      eventTime: rec.eventTime,
      venue: rec.venue,
      presenterName: rec.presenterName,
      kicker: p.kicker || '',
      serialLabel: p.serialLabel || '',
      itemTitle: p.itemTitle || '',
      artist: p.artist || '',
      slideSubtitle: p.slideSubtitle || '',
      ...(p.coverAssetHash ? { coverAssetHash: p.coverAssetHash } : {}),
      card: p.card || null,
      ...(p.hallNotice ? { hallNotice: p.hallNotice } : {}),
      hostConnected: Boolean(room.hostSocket && room.hostSocket.readyState === WebSocket.OPEN),
    };
  }

  function buildOperatorState(room: LiveRoomState): OperatorLiveState {
    const base = buildAudienceState(room);
    const p = room.lastHostPush;
    return {
      ...base,
      currentIndex: p?.currentIndex ?? -1,
      totalItems: p?.totalItems ?? 0,
      playing: Boolean(p?.playing),
      isAutoPaused: Boolean(p?.isAutoPaused ?? true),
      fullScreen: Boolean(p?.fullScreen),
      showVideoTitleBar: p?.showVideoTitleBar ?? true,
      isVideo: Boolean(p?.isVideo),
      hasVideoSideCards: Boolean(p?.hasVideoSideCards),
      showSideCard: Boolean(p?.showSideCard),
      hasManualCards: Boolean(p?.hasManualCards),
      cardIndex: p?.cardIndex ?? 0,
      cardTotal: p?.cardTotal ?? 0,
      waitBetween: Boolean(p?.waitBetween),
      soundCheckActive: Boolean(p?.soundCheckActive),
      hasLobbyMusic: Boolean(p?.hasLobbyMusic),
      lobbyMusicPlaying: Boolean(p?.lobbyMusicPlaying),
      elapsedSec: p?.elapsedSec ?? 0,
      durationSec: p?.durationSec ?? 0,
      totalElapsedSec: p?.totalElapsedSec ?? 0,
      totalShowSec: p?.totalShowSec ?? 0,
      remainingSec: p?.remainingSec ?? 0,
      estimatedFinishLabel: p?.estimatedFinishLabel || '',
      speakingNotes: p?.speakingNotes || '',
      nextItemTitle: p?.nextItemTitle || '',
      pauseCueBanner: p?.pauseCueBanner || '',
      volumePct: p?.volumePct ?? 80,
      muted: Boolean(p?.muted),
      ducked: Boolean(p?.ducked),
      segments: p?.segments || [],
      audienceCount: room.guests.size,
      maxAudience: room.record.maxAudience,
      operatorCount: room.operators.size,
      lockedNewJoins: Boolean(room.record.lockedNewJoins),
    };
  }

  function safeSend(ws: WebSocket | null | undefined, msg: unknown): void {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch { /* socket closing */ }
  }

  function notifyHostCounts(room: LiveRoomState): void {
    safeSend(room.hostSocket, {
      type: 'counts',
      audienceCount: room.guests.size,
      maxAudience: room.record.maxAudience,
      operatorCount: room.operators.size,
    });
  }

  function broadcastRoomState(room: LiveRoomState, includeGuests = true): void {
    const opPayload = JSON.stringify({ type: 'state', state: buildOperatorState(room) });
    for (const op of room.operators) {
      if (op.readyState === WebSocket.OPEN) {
        try { op.send(opPayload); } catch { /* ignore */ }
      }
    }
    if (includeGuests) {
      const audPayload = JSON.stringify({ type: 'state', state: buildAudienceState(room) });
      for (const g of room.guests) {
        if (g.readyState === WebSocket.OPEN) {
          try { g.send(audPayload); } catch { /* ignore */ }
        }
      }
    }
  }

  function sanitizeHostPush(raw: any): HostStatePush | null {
    if (!raw || typeof raw !== 'object') return null;
    const stageMode: PublicStageMode = VALID_STAGE_MODES.has(raw.stageMode) ? raw.stageMode : 'lobby';
    const segments: OperatorSegmentEntry[] = Array.isArray(raw.segments)
      ? raw.segments
          .filter((x: any) => x && typeof x === 'object')
          .slice(0, 120)
          .map((x: any, idx: number) => ({
            index: Number.isFinite(Number(x.index)) ? Number(x.index) : idx,
            serial: clipStr(x.serial, 12),
            title: clipStr(x.title, 100),
            kind: clipStr(x.kind, 16),
          }))
      : [];
    const coverAssetHash = typeof raw.coverAssetHash === 'string' && ASSET_HASH_RE.test(raw.coverAssetHash)
      ? raw.coverAssetHash
      : undefined;
    return {
      stateSeq: Math.max(0, Math.round(Number(raw.stateSeq) || 0)),
      stageMode,
      blackout: Boolean(raw.blackout),
      kicker: clipStr(raw.kicker, 120),
      serialLabel: clipStr(raw.serialLabel, 20),
      itemTitle: clipStr(raw.itemTitle, 140),
      artist: clipStr(raw.artist, 120),
      slideSubtitle: clipStr(raw.slideSubtitle, 200),
      ...(coverAssetHash ? { coverAssetHash } : {}),
      card: sanitizePublicCard(raw.card),
      currentIndex: Math.round(Number(raw.currentIndex) || 0),
      totalItems: Math.max(0, Math.min(200, Math.round(Number(raw.totalItems) || 0))),
      playing: Boolean(raw.playing),
      isAutoPaused: Boolean(raw.isAutoPaused),
      fullScreen: Boolean(raw.fullScreen),
      showVideoTitleBar: raw.showVideoTitleBar !== false,
      isVideo: Boolean(raw.isVideo),
      hasVideoSideCards: Boolean(raw.hasVideoSideCards),
      showSideCard: Boolean(raw.showSideCard),
      hasManualCards: Boolean(raw.hasManualCards),
      cardIndex: Math.max(0, Math.round(Number(raw.cardIndex) || 0)),
      cardTotal: Math.max(0, Math.round(Number(raw.cardTotal) || 0)),
      waitBetween: Boolean(raw.waitBetween),
      soundCheckActive: Boolean(raw.soundCheckActive),
      hasLobbyMusic: Boolean(raw.hasLobbyMusic),
      lobbyMusicPlaying: Boolean(raw.lobbyMusicPlaying),
      elapsedSec: Math.max(0, Number(raw.elapsedSec) || 0),
      durationSec: Math.max(0, Number(raw.durationSec) || 0),
      totalElapsedSec: Math.max(0, Number(raw.totalElapsedSec) || 0),
      totalShowSec: Math.max(0, Number(raw.totalShowSec) || 0),
      remainingSec: Math.max(0, Number(raw.remainingSec) || 0),
      estimatedFinishLabel: clipStr(raw.estimatedFinishLabel, 80),
      speakingNotes: clipStr(raw.speakingNotes, 4000),
      nextItemTitle: clipStr(raw.nextItemTitle, 140),
      pauseCueBanner: clipStr(raw.pauseCueBanner, 220),
      volumePct: Math.max(0, Math.min(100, Math.round(raw.volumePct === undefined ? 80 : Number(raw.volumePct) || 0))),
      muted: Boolean(raw.muted),
      ducked: Boolean(raw.ducked),
      hallNotice: clipStr(raw.hallNotice, 120),
      segments,
    };
  }

  function concludeRoomInternal(roomId: string): ConcludedRoomRecord | null {
    const existingTomb = concludedRooms.get(roomId);
    const room = rooms.get(roomId);
    if (!room) return existingTomb || null;
    const now = nowFn();
    const rec = room.record;
    const tomb: ConcludedRoomRecord = {
      roomId: rec.roomId,
      programTitle: rec.programTitle,
      subtitle: rec.subtitle,
      eventDate: rec.eventDate,
      eventTime: rec.eventTime,
      venue: rec.venue,
      presenterName: rec.presenterName,
      concludedAt: new Date(now).toISOString(),
      purgeAt: new Date(now + CONCLUDED_RETENTION_MS).toISOString(),
    };
    mkdirSync(concludedRoot, { recursive: true });
    atomicWriteJson(join(concludedRoot, `${roomId}.json`), tomb);
    concludedRooms.set(roomId, tomb);

    const farewell = `Thank you for attending ${rec.programTitle || 'this concert'}! This concert has now concluded.`;
    for (const s of [...room.guests, ...room.operators, ...(room.hostSocket ? [room.hostSocket] : [])]) {
      try {
        safeSend(s, {
          type: 'roomConcluded',
          programTitle: tomb.programTitle,
          eventDate: tomb.eventDate,
          venue: tomb.venue,
          message: farewell,
        });
        s.close(4010, 'Concert concluded');
      } catch { /* ignore */ }
    }
    room.guests.clear();
    room.guestsByClient.clear();
    room.operators.clear();
    room.hostSocket = null;
    rooms.delete(roomId);

    const dir = join(roomsRoot, roomId);
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    return tomb;
  }

  function deleteRoomInternal(roomId: string): boolean {
    const room = rooms.get(roomId);
    if (room) {
      for (const s of [...room.guests, ...room.operators, ...(room.hostSocket ? [room.hostSocket] : [])]) {
        try {
          safeSend(s, { type: 'roomEnded', message: 'This concert session has ended. Thank you for attending!' });
          s.close(4010, 'Room ended');
        } catch { /* ignore */ }
      }
      room.guests.clear();
      room.guestsByClient.clear();
      room.operators.clear();
      room.hostSocket = null;
      rooms.delete(roomId);
    }
    let existed = Boolean(room);
    const dir = join(roomsRoot, roomId);
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
      existed = true;
    }
    if (concludedRooms.delete(roomId)) existed = true;
    const tombPath = join(concludedRoot, `${roomId}.json`);
    if (existsSync(tombPath)) {
      rmSync(tombPath, { force: true });
      existed = true;
    }
    return existed;
  }

  function sweepExpiredRooms(): number {
    const now = nowFn();
    let transitioned = 0;
    for (const [id, room] of [...rooms.entries()]) {
      const exp = Date.parse(room.record.expiresAt);
      if (Number.isFinite(exp) && exp < now) {
        concludeRoomInternal(id);
        transitioned++;
      }
    }
    // Purge 90-day-old concluded tombstones
    for (const [id, tomb] of [...concludedRooms.entries()]) {
      const purgeMs = Date.parse(tomb.purgeAt);
      if (Number.isFinite(purgeMs) && purgeMs <= now) {
        concludedRooms.delete(id);
        const fp = join(concludedRoot, `${id}.json`);
        if (existsSync(fp)) rmSync(fp, { force: true });
      }
    }
    // Also clean stale lockout buckets
    for (const [k, b] of [...authFails.entries()]) {
      if (b.lockedUntil <= now && now - b.firstAt > authLockoutMs) authFails.delete(k);
    }
    return transitioned;
  }

  function resolveLiveOrConcluded(roomId: string): { room?: LiveRoomState; concluded?: ConcludedRoomRecord } {
    const room = rooms.get(roomId);
    if (room) {
      const exp = Date.parse(room.record.expiresAt);
      if (Number.isFinite(exp) && exp < nowFn()) {
        const tomb = concludeRoomInternal(roomId);
        return tomb ? { concluded: tomb } : {};
      }
      return { room };
    }
    const tomb = concludedRooms.get(roomId);
    if (tomb) {
      const purgeMs = Date.parse(tomb.purgeAt);
      if (Number.isFinite(purgeMs) && purgeMs <= nowFn()) {
        concludedRooms.delete(roomId);
        const fp = join(concludedRoot, `${roomId}.json`);
        if (existsSync(fp)) rmSync(fp, { force: true });
        return {};
      }
      return { concluded: tomb };
    }
    return {};
  }

  // ---- HTTP Helpers & Security Headers ----
  function getClientIp(req: http.IncomingMessage): string {
    const remote = req.socket.remoteAddress || 'unknown';
    const isLocalProxy = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (isLocalProxy) {
      const xff = req.headers['x-forwarded-for'];
      if (typeof xff === 'string' && xff.trim()) {
        const parts = xff.split(',').map((s) => s.trim()).filter(Boolean);
        if (parts.length) return parts[parts.length - 1];
      }
    }
    return remote;
  }

  function isHttpsRequest(req: http.IncomingMessage): boolean {
    const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
    return proto === 'https';
  }

  function setBaseSecurityHeaders(res: http.ServerResponse): void {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  }

  function sendJson(res: http.ServerResponse, status: number, body: unknown, extraHeaders?: Record<string, string | string[]>): void {
    setBaseSecurityHeaders(res);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
    }
    res.writeHead(status);
    res.end(JSON.stringify(body));
  }

  function sendHtml(res: http.ServerResponse, status: number, html: string, nonce: string): void {
    setBaseSecurityHeaders(res);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'none'",
        `script-src 'nonce-${nonce}'`,
        `style-src 'nonce-${nonce}'`,
        "img-src 'self' data:",
        "connect-src 'self' ws: wss:",
        "base-uri 'none'",
        "object-src 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
    );
    res.writeHead(status);
    res.end(html);
  }

  function checkAdminAuth(req: http.IncomingMessage): boolean {
    const auth = req.headers.authorization || '';
    if (!auth.startsWith('Bearer ')) return false;
    const token = auth.slice(7).trim();
    return Boolean(token) && safeEqual(token, adminSecret);
  }

  function checkGeneralRateLimit(ip: string): boolean {
    const now = nowFn();
    let bucket = ipReqCounts.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + 60_000 };
      ipReqCounts.set(ip, bucket);
    }
    bucket.count++;
    return bucket.count <= 240;
  }

  function checkAuthLockout(ip: string, scope: string): { locked: boolean; retryAfterSec: number } {
    const now = nowFn();
    const key = `${scope}:${ip}`;
    const b = authFails.get(key);
    if (!b) return { locked: false, retryAfterSec: 0 };
    if (b.lockedUntil > now) {
      return { locked: true, retryAfterSec: Math.max(1, Math.ceil((b.lockedUntil - now) / 1000)) };
    }
    if (now - b.firstAt > authLockoutMs) {
      authFails.delete(key);
    }
    return { locked: false, retryAfterSec: 0 };
  }

  function recordAuthFailure(ip: string, scope: string): { locked: boolean; remaining: number; retryAfterSec: number } {
    const now = nowFn();
    const key = `${scope}:${ip}`;
    let b = authFails.get(key);
    if (!b || now - b.firstAt > authLockoutMs) {
      b = { count: 0, firstAt: now, lockedUntil: 0 };
      authFails.set(key, b);
    }
    b.count++;
    if (b.count >= maxAuthFailures) {
      b.lockedUntil = now + authLockoutMs;
      return { locked: true, remaining: 0, retryAfterSec: Math.ceil(authLockoutMs / 1000) };
    }
    return { locked: false, remaining: maxAuthFailures - b.count, retryAfterSec: 0 };
  }

  function clearAuthFailure(ip: string, scope: string): void {
    authFails.delete(`${scope}:${ip}`);
  }

  async function readBodyBuffer(req: http.IncomingMessage, maxBytes: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks);
  }

  async function readJsonBody(req: http.IncomingMessage, maxBytes = 64 * 1024): Promise<any> {
    const buf = await readBodyBuffer(req, maxBytes);
    if (!buf.length) return {};
    try {
      return JSON.parse(buf.toString('utf8'));
    } catch {
      throw Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 });
    }
  }

  // ---- HTTP Request Router ----
  const server = http.createServer(async (req, res) => {
    try {
      const ip = getClientIp(req);
      if (!checkGeneralRateLimit(ip)) {
        sendJson(res, 429, { ok: false, error: 'Too many requests. Please slow down.' }, { 'Retry-After': '30' });
        return;
      }

      const method = (req.method || 'GET').toUpperCase();
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = url.pathname;

      // Public liveness check
      if (method === 'GET' && pathname === '/healthz') {
        sendJson(res, 200, { ok: true });
        return;
      }

      // Neutral root landing (reveals zero room list or server internals)
      if (method === 'GET' && pathname === '/') {
        const nonce = randomBytes(16).toString('base64');
        sendHtml(res, 200, renderLandingPage(nonce), nonce);
        return;
      }

      // ---- Mobile Web Pages (/a/:roomId Audience, /r/:roomId Operator) ----
      const audMatch = pathname.match(/^\/a\/([a-z0-9][a-z0-9_-]{3,47})$/);
      if (method === 'GET' && audMatch) {
        const { room, concluded } = resolveLiveOrConcluded(audMatch[1]);
        const nonce = randomBytes(16).toString('base64');
        if (concluded) {
          sendHtml(res, 410, renderAudienceConcludedPage(concluded, nonce), nonce);
          return;
        }
        if (!room) {
          sendHtml(res, 404, renderNotFoundPage(nonce), nonce);
          return;
        }
        sendHtml(res, 200, renderAudiencePage(room.record, nonce), nonce);
        return;
      }

      const opMatch = pathname.match(/^\/r\/([a-z0-9][a-z0-9_-]{3,47})$/);
      if (method === 'GET' && opMatch) {
        const { room, concluded } = resolveLiveOrConcluded(opMatch[1]);
        const nonce = randomBytes(16).toString('base64');
        if (concluded) {
          sendHtml(res, 410, renderOperatorConcludedPage(concluded, nonce), nonce);
          return;
        }
        if (!room) {
          sendHtml(res, 404, renderNotFoundPage(nonce), nonce);
          return;
        }
        sendHtml(res, 200, renderOperatorPage(room.record, nonce), nonce);
        return;
      }

      // ---- Pre-Pushed Compressed Card Assets (Authenticated Room Guests/Operators ONLY) ----
      const assetGetMatch = pathname.match(/^\/assets\/([a-z0-9][a-z0-9_-]{3,47})\/([a-f0-9]{16,64})$/);
      if (method === 'GET' && assetGetMatch) {
        const [, roomId, assetHash] = assetGetMatch;
        const room = rooms.get(roomId);
        if (!room) {
          sendJson(res, 404, { ok: false, error: 'Asset not found' });
          return;
        }
        const bearer = (req.headers.authorization || '').startsWith('Bearer ')
          ? (req.headers.authorization || '').slice(7).trim()
          : '';
        const cookieTok = parseCookie(req, 'pb_relay_sess');
        const tok = verifySessionToken(bearer || cookieTok);
        const validVer = tok && tok.r === roomId && (
          (tok.role === 'guest' && tok.v === room.record.guestTokenVersion) ||
          (tok.role === 'operator' && tok.v === room.record.operatorTokenVersion)
        );
        if (!validVer && !checkAdminAuth(req)) {
          sendJson(res, 401, { ok: false, error: 'Concert access code required.' });
          return;
        }
        const asset = room.assets.get(assetHash);
        if (!asset || !existsSync(asset.filePath)) {
          sendJson(res, 404, { ok: false, error: 'Asset not found' });
          return;
        }
        const data = readFileSync(asset.filePath);
        setBaseSecurityHeaders(res);
        res.setHeader('Content-Type', asset.mime);
        res.setHeader('Content-Length', String(data.length));
        res.setHeader('Cache-Control', 'private, max-age=604800, immutable');
        res.writeHead(200);
        res.end(data);
        return;
      }

      // ---- Guest & Operator PIN Auth Endpoints (5-Strike 15-Min IP Lockout!) ----
      if (method === 'POST' && (pathname === '/api/auth/guest' || pathname === '/api/auth/operator')) {
        const role: 'guest' | 'operator' = pathname.endsWith('/operator') ? 'operator' : 'guest';
        const lock = checkAuthLockout(ip, role);
        if (lock.locked) {
          sendJson(
            res,
            429,
            { ok: false, error: `Too many incorrect attempts. Please wait ${Math.ceil(lock.retryAfterSec / 60)} minute(s) and try again.` },
            { 'Retry-After': String(lock.retryAfterSec) },
          );
          return;
        }
        const body = await readJsonBody(req, 4096);
        const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
        const clientId = typeof body.clientId === 'string' && CLIENT_ID_RE.test(body.clientId.trim()) ? body.clientId.trim() : '';
        const resolved = ROOM_ID_RE.test(roomId) ? resolveLiveOrConcluded(roomId) : {};
        if (resolved.concluded) {
          const c = resolved.concluded;
          sendJson(res, 410, {
            ok: false,
            code: 'CONCERT_CONCLUDED',
            error: `This concert (${c.programTitle}${c.eventDate ? ` — ${c.eventDate}` : ''}) has already concluded. Please check with the concert host for tonight’s QR code.`,
          });
          return;
        }
        const room = resolved.room;
        const provided = role === 'guest'
          ? normalizeGuestCode(body.code || body.pin || '')
          : normalizeOperatorPin(body.pin || body.code || '');
        const expected = room
          ? (role === 'guest' ? room.record.guestCode : room.record.operatorPin)
          : '';

        if (!room || !provided || !safeEqual(provided, expected)) {
          const fail = recordAuthFailure(ip, role);
          sendJson(
            res,
            fail.locked ? 429 : 401,
            {
              ok: false,
              error: fail.locked
                ? `Too many incorrect attempts. Locked for ${Math.ceil(fail.retryAfterSec / 60)} minutes.`
                : 'Incorrect concert access code. Please check the code and try again.',
            },
            fail.locked ? { 'Retry-After': String(fail.retryAfterSec) } : undefined,
          );
          return;
        }

        if (role === 'guest' && room.record.lockedNewJoins && !(clientId && room.guestsByClient.has(clientId))) {
          sendJson(res, 423, {
            ok: false,
            code: 'JOINS_LOCKED',
            error: 'New guest joins are currently locked by the concert host.',
          });
          return;
        }

        const isExistingSeat = Boolean(role === 'guest' && clientId && room.guestsByClient.has(clientId));
        if (role === 'guest' && !isExistingSeat && room.guests.size >= room.record.maxAudience) {
          sendJson(res, 429, {
            ok: false,
            code: 'ROOM_FULL',
            error: `Concert card viewer is currently full (${room.record.maxAudience} / ${room.record.maxAudience} guests).`,
          });
          return;
        }

        clearAuthFailure(ip, role);
        const ttlMs = 16 * 60 * 60 * 1000;
        const sessionToken = signSessionToken({
          r: room.record.roomId,
          role,
          v: role === 'guest' ? room.record.guestTokenVersion : room.record.operatorTokenVersion,
          exp: nowFn() + ttlMs,
        });
        const secureAttr = isHttpsRequest(req) ? '; Secure' : '';
        const cookie = `pb_relay_sess=${encodeURIComponent(sessionToken)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ttlMs / 1000)}${secureAttr}`;

        sendJson(
          res,
          200,
          {
            ok: true,
            role,
            sessionToken,
            room: {
              roomId: room.record.roomId,
              programTitle: room.record.programTitle,
              subtitle: room.record.subtitle,
              eventDate: room.record.eventDate,
              eventTime: room.record.eventTime,
              venue: room.record.venue,
              presenterName: room.record.presenterName,
            },
          },
          { 'Set-Cookie': cookie },
        );
        return;
      }

      // ---- Admin Endpoints (Strictly Require 256-Bit RELAY_ADMIN_SECRET!) ----
      if (pathname.startsWith('/api/admin/')) {
        const lock = checkAuthLockout(ip, 'admin');
        if (lock.locked) {
          sendJson(res, 429, { ok: false, error: 'Admin temporarily locked due to failed attempts.' }, { 'Retry-After': String(lock.retryAfterSec) });
          return;
        }
        if (!checkAdminAuth(req)) {
          const fail = recordAuthFailure(ip, 'admin');
          sendJson(
            res,
            fail.locked ? 429 : 401,
            { ok: false, error: 'Unauthorized: invalid relay admin secret.' },
            fail.locked ? { 'Retry-After': String(fail.retryAfterSec) } : undefined,
          );
          return;
        }
        clearAuthFailure(ip, 'admin');

        // GET /api/admin/health
        if (method === 'GET' && pathname === '/api/admin/health') {
          let totalGuests = 0;
          let totalOperators = 0;
          let totalHosts = 0;
          for (const r of rooms.values()) {
            totalGuests += r.guests.size;
            totalOperators += r.operators.size;
            if (r.hostSocket && r.hostSocket.readyState === WebSocket.OPEN) totalHosts++;
          }
          sendJson(res, 200, {
            ok: true,
            version: buildInfo.version,
            commit: buildInfo.commit,
            shortCommit: buildInfo.shortCommit,
            builtAt: buildInfo.builtAt,
            protocolVersion: 2,
            uptimeSec: Math.round((nowFn() - startedAt) / 1000),
            activeRooms: rooms.size,
            concludedRooms: concludedRooms.size,
            totalHosts,
            totalOperators,
            totalGuests,
            memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
          });
          return;
        }

        // POST /api/admin/rooms (Create or Update Concert Reservation)
        if (method === 'POST' && pathname === '/api/admin/rooms') {
          const body = await readJsonBody(req, 32 * 1024);
          const rawRoomId = typeof body.roomId === 'string' && body.roomId.trim()
            ? body.roomId.trim().toLowerCase()
            : `show_${randomBytes(6).toString('hex')}`;
          if (!ROOM_ID_RE.test(rawRoomId)) {
            sendJson(res, 400, { ok: false, error: 'Invalid roomId format.' });
            return;
          }
          if (concludedRooms.has(rawRoomId)) {
            sendJson(res, 410, {
              ok: false,
              code: 'CONCERT_CONCLUDED',
              error: 'This concert room was already marked concluded. Please reserve a fresh room for a new concert.',
            });
            return;
          }
          const existing = rooms.get(rawRoomId);
          if (!existing && rooms.size >= 40) {
            sweepExpiredRooms();
            if (rooms.size >= 40) {
              sendJson(res, 429, { ok: false, error: 'Maximum concurrent concert rooms reached (40). End an older room first.' });
              return;
            }
          }

          const guestCode = normalizeGuestCode(body.guestCode || existing?.record.guestCode || String(1000 + Math.floor(Math.random() * 9000)));
          const operatorPin = normalizeOperatorPin(body.operatorPin || existing?.record.operatorPin || String(100000 + Math.floor(Math.random() * 900000)));
          if (guestCode.length < 4 || operatorPin.length < 6) {
            sendJson(res, 400, { ok: false, error: 'Guest Code must be at least 4 characters and Operator PIN at least 6 digits.' });
            return;
          }
          if (safeEqual(guestCode, operatorPin)) {
            sendJson(res, 400, { ok: false, error: 'Guest Code and Operator PIN must be different for security.' });
            return;
          }

          const nowIso = new Date(nowFn()).toISOString();
          const defaultExp = new Date(nowFn() + 14 * 24 * 60 * 60 * 1000).toISOString();
          const requestedExp = typeof body.expiresAt === 'string' && Number.isFinite(Date.parse(body.expiresAt))
            ? new Date(Math.min(Date.parse(body.expiresAt), nowFn() + 60 * 24 * 60 * 60 * 1000)).toISOString()
            : (existing?.record.expiresAt || defaultExp);

          const guestChanged = Boolean(existing && !safeEqual(existing.record.guestCode, guestCode));
          const opChanged = Boolean(existing && !safeEqual(existing.record.operatorPin, operatorPin));
          const lockedNewJoins = typeof body.lockedNewJoins === 'boolean'
            ? body.lockedNewJoins
            : Boolean(existing?.record.lockedNewJoins);

          const rec: RelayRoomRecord = {
            roomId: rawRoomId,
            programTitle: clipStr(body.programTitle || existing?.record.programTitle || 'Music Concert', 140),
            subtitle: clipStr(body.subtitle ?? existing?.record.subtitle ?? '', 180),
            eventDate: clipStr(body.eventDate ?? existing?.record.eventDate ?? '', 30),
            eventTime: clipStr(body.eventTime ?? existing?.record.eventTime ?? '', 30),
            venue: clipStr(body.venue ?? existing?.record.venue ?? '', 140),
            presenterName: clipStr(body.presenterName ?? existing?.record.presenterName ?? '', 120),
            maxAudience: clampMaxAudience(body.maxAudience ?? existing?.record.maxAudience, 50),
            guestCode,
            operatorPin,
            guestTokenVersion: (existing?.record.guestTokenVersion || 1) + (guestChanged ? 1 : 0),
            operatorTokenVersion: (existing?.record.operatorTokenVersion || 1) + (opChanged ? 1 : 0),
            lockedNewJoins,
            createdAt: existing?.record.createdAt || nowIso,
            updatedAt: nowIso,
            expiresAt: requestedExp,
          };

          const roomDir = join(roomsRoot, rawRoomId);
          mkdirSync(join(roomDir, 'assets'), { recursive: true });
          atomicWriteJson(join(roomDir, 'room.json'), rec);

          if (existing) {
            existing.record = rec;
            // Revoke displaced sessions if PIN / Guest Code changed!
            if (opChanged) {
              for (const op of [...existing.operators]) {
                try { op.close(4003, 'Operator PIN regenerated'); } catch { /* ignore */ }
              }
            }
            if (guestChanged) {
              for (const g of [...existing.guests]) {
                try { g.close(4003, 'Guest access code changed'); } catch { /* ignore */ }
              }
            }
            broadcastRoomState(existing, true);
            notifyHostCounts(existing);
          } else {
            rooms.set(rawRoomId, {
              record: rec,
              assets: new Map(),
              totalAssetBytes: 0,
              hostSocket: null,
              operators: new Set(),
              guests: new Set(),
              guestsByClient: new Map(),
              lastHostPush: null,
            });
          }

          const liveRoom = rooms.get(rawRoomId);
          sendJson(res, 200, {
            ok: true,
            room: rec,
            audiencePath: `/a/${rec.roomId}`,
            operatorPath: `/r/${rec.roomId}`,
            audienceCount: liveRoom?.guests.size || 0,
            operatorCount: liveRoom?.operators.size || 0,
            lockedNewJoins: Boolean(rec.lockedNewJoins),
            existingAssetHashes: [...(liveRoom?.assets.keys() || [])],
          });
          return;
        }

        // POST /api/admin/rooms/:roomId/conclude (Mark Concert Concluded -> 90-day tombstone, wipe photos & PINs!)
        const concludeMatch = pathname.match(/^\/api\/admin\/rooms\/([a-z0-9][a-z0-9_-]{3,47})\/conclude$/);
        if (method === 'POST' && concludeMatch) {
          const tomb = concludeRoomInternal(concludeMatch[1]);
          sendJson(res, tomb ? 200 : 404, tomb ? { ok: true, concluded: tomb } : { ok: false, error: 'Room not found.' });
          return;
        }

        // PATCH /api/admin/rooms/:roomId/lock (Toggle Lock New Guest Joins while keeping seated guests live!)
        const lockMatch = pathname.match(/^\/api\/admin\/rooms\/([a-z0-9][a-z0-9_-]{3,47})\/lock$/);
        if (method === 'PATCH' && lockMatch) {
          const room = rooms.get(lockMatch[1]);
          if (!room) {
            sendJson(res, 404, { ok: false, error: 'Room not found.' });
            return;
          }
          const body = await readJsonBody(req, 2048);
          room.record.lockedNewJoins = Boolean(body.lockedNewJoins);
          room.record.updatedAt = new Date(nowFn()).toISOString();
          atomicWriteJson(join(roomsRoot, room.record.roomId, 'room.json'), room.record);
          broadcastRoomState(room, false);
          sendJson(res, 200, {
            ok: true,
            lockedNewJoins: room.record.lockedNewJoins,
            audienceCount: room.guests.size,
            operatorCount: room.operators.size,
          });
          return;
        }

        // PUT /api/admin/rooms/:roomId/assets/:assetHash (Upload Validated Compressed Card Image)
        const putAssetMatch = pathname.match(/^\/api\/admin\/rooms\/([a-z0-9][a-z0-9_-]{3,47})\/assets\/([a-f0-9]{16,64})$/);
        if (method === 'PUT' && putAssetMatch) {
          const [, roomId, assetHash] = putAssetMatch;
          const room = rooms.get(roomId);
          if (!room) {
            sendJson(res, 404, { ok: false, error: 'Room not found.' });
            return;
          }
          const buf = await readBodyBuffer(req, MAX_ASSET_BYTES + 1024);
          const check = validateImageBytes(buf);
          if (!check.ok) {
            sendJson(res, 400, { ok: false, error: check.error });
            return;
          }
          const prev = room.assets.get(assetHash);
          const nextTotal = room.totalAssetBytes - (prev?.sizeBytes || 0) + buf.length;
          if (nextTotal > MAX_ROOM_ASSETS_BYTES) {
            sendJson(res, 413, { ok: false, error: 'Room image storage limit (12 MB) reached.' });
            return;
          }
          const assetsDir = join(roomsRoot, roomId, 'assets');
          mkdirSync(assetsDir, { recursive: true });
          const filePath = join(assetsDir, `${assetHash}.${check.ext}`);
          if (prev && prev.filePath !== filePath && existsSync(prev.filePath)) {
            rmSync(prev.filePath, { force: true });
          }
          atomicWriteBuffer(filePath, buf);
          room.assets.set(assetHash, {
            hash: assetHash,
            ext: check.ext,
            mime: check.mime,
            sizeBytes: buf.length,
            filePath,
          });
          room.totalAssetBytes = nextTotal;
          sendJson(res, 200, { ok: true, assetHash, mime: check.mime, sizeBytes: buf.length });
          return;
        }

        // DELETE /api/admin/rooms/:roomId
        const delRoomMatch = pathname.match(/^\/api\/admin\/rooms\/([a-z0-9][a-z0-9_-]{3,47})$/);
        if (method === 'DELETE' && delRoomMatch) {
          const existed = deleteRoomInternal(delRoomMatch[1]);
          sendJson(res, existed ? 200 : 404, { ok: existed, deleted: existed });
          return;
        }

        sendJson(res, 404, { ok: false, error: 'Unknown admin endpoint.' });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not found.' });
    } catch (err: any) {
      const code = Number(err?.statusCode) || 500;
      sendJson(res, code, { ok: false, error: code >= 500 ? 'Internal relay error.' : String(err?.message || 'Bad request') });
    }
  });

  // ---- Hardened WebSocket Upgrade Handler (`noServer: true`, Origin Check + First-Message Auth) ----
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }

    // CSWSH protection: if a browser sends an Origin header, enforce strict host match!
    const origin = req.headers.origin;
    if (origin) {
      const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
      let originHost = '';
      try {
        originHost = new URL(origin).host.toLowerCase();
      } catch {
        originHost = '';
      }
      if (!originHost || !expectedHost || originHost !== expectedHost) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (rawWs: WebSocket) => {
    const ws = rawWs as AuthedSocket;
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    const authTimer = setTimeout(() => {
      if (!ws.relayRole) {
        try {
          safeSend(ws, { type: 'error', code: 'AUTH_TIMEOUT', message: 'Authentication timed out.' });
          ws.close(4001, 'Auth timeout');
        } catch { /* ignore */ }
      }
    }, authTimeoutMs);

    ws.on('message', (data) => {
      let msg: any;
      try {
        msg = JSON.parse(data.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      // Step 1: First-message authentication (never puts tokens in WS URLs!)
      if (!ws.relayRole) {
        if (msg.type !== 'auth') {
          ws.close(4001, 'Auth required');
          return;
        }
        const roomId = typeof msg.roomId === 'string' ? msg.roomId.trim() : '';
        const clientId = typeof msg.clientId === 'string' && CLIENT_ID_RE.test(msg.clientId.trim()) ? msg.clientId.trim() : '';
        const resolved = ROOM_ID_RE.test(roomId) ? resolveLiveOrConcluded(roomId) : {};
        if (resolved.concluded) {
          const c = resolved.concluded;
          safeSend(ws, {
            type: 'roomConcluded',
            programTitle: c.programTitle,
            eventDate: c.eventDate,
            venue: c.venue,
            message: `Thank you for attending ${c.programTitle}! This concert has now concluded.`,
          });
          ws.close(4010, 'Concert concluded');
          return;
        }
        const room = resolved.room;
        if (!room) {
          safeSend(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Concert room was not found or has expired.' });
          ws.close(4004, 'Room not found');
          return;
        }

        if (msg.role === 'host') {
          const sec = typeof msg.adminSecret === 'string' ? msg.adminSecret.trim() : '';
          if (!sec || !safeEqual(sec, adminSecret)) {
            safeSend(ws, { type: 'error', code: 'UNAUTHORIZED', message: 'Invalid host admin secret.' });
            ws.close(4003, 'Unauthorized');
            return;
          }
          clearTimeout(authTimer);
          ws.relayRole = 'host';
          ws.relayRoomId = roomId;
          if (room.hostSocket && room.hostSocket !== ws) {
            try { room.hostSocket.close(4009, 'Replaced by newer host connection'); } catch { /* ignore */ }
          }
          room.hostSocket = ws;
          safeSend(ws, {
            type: 'authed',
            role: 'host',
            roomId,
            audienceCount: room.guests.size,
            maxAudience: room.record.maxAudience,
            operatorCount: room.operators.size,
          });
          broadcastRoomState(room, true);
          return;
        }

        const tok = verifySessionToken(typeof msg.sessionToken === 'string' ? msg.sessionToken : '');
        if (!tok || tok.r !== roomId) {
          safeSend(ws, { type: 'error', code: 'UNAUTHORIZED', message: 'Session expired. Please re-enter the access code.' });
          ws.close(4003, 'Unauthorized');
          return;
        }

        if (tok.role === 'operator') {
          if (tok.v !== room.record.operatorTokenVersion) {
            safeSend(ws, { type: 'error', code: 'PIN_ROTATED', message: 'Operator PIN was updated. Please re-enter the new PIN.' });
            ws.close(4003, 'PIN rotated');
            return;
          }
          clearTimeout(authTimer);
          // Strict 1 active Operator phone with seamless takeover: replace any previous Operator socket cleanly!
          for (const prevOp of [...room.operators]) {
            if (prevOp === ws) continue;
            room.operators.delete(prevOp);
            try {
              safeSend(prevOp, {
                type: 'operatorReplaced',
                message: 'Another Operator phone just took over control of this concert.',
              });
              prevOp.close(4011, 'Operator replaced');
            } catch { /* ignore */ }
          }
          ws.relayRole = 'operator';
          ws.relayRoomId = roomId;
          ws.relayTokenVersion = tok.v;
          ws.relayClientId = clientId || undefined;
          room.operators.add(ws);
          safeSend(ws, { type: 'authed', role: 'operator', roomId });
          notifyHostCounts(room);
          broadcastRoomState(room, false);
          return;
        }

        if (tok.role === 'guest') {
          if (tok.v !== room.record.guestTokenVersion) {
            safeSend(ws, { type: 'error', code: 'CODE_ROTATED', message: 'Concert code was updated. Please re-enter the new code.' });
            ws.close(4003, 'Code rotated');
            return;
          }
          // Per-device seat deduplication: refreshing or opening a 2nd tab on the same phone replaces its own seat cleanly!
          if (clientId) {
            const prevGuest = room.guestsByClient.get(clientId);
            if (prevGuest && prevGuest !== ws) {
              room.guests.delete(prevGuest);
              room.guestsByClient.delete(clientId);
              try { prevGuest.close(4012, 'Replaced by newer tab'); } catch { /* ignore */ }
            }
          }
          if (room.guests.size >= room.record.maxAudience) {
            safeSend(ws, {
              type: 'error',
              code: 'ROOM_FULL',
              message: `Concert card viewer is full (${room.record.maxAudience} / ${room.record.maxAudience} guests).`,
            });
            ws.close(4008, 'Room full');
            return;
          }
          clearTimeout(authTimer);
          ws.relayRole = 'guest';
          ws.relayRoomId = roomId;
          ws.relayTokenVersion = tok.v;
          ws.relayClientId = clientId || undefined;
          room.guests.add(ws);
          if (clientId) room.guestsByClient.set(clientId, ws);
          safeSend(ws, { type: 'authed', role: 'guest', roomId });
          safeSend(ws, { type: 'state', state: buildAudienceState(room) });
          notifyHostCounts(room);
          broadcastRoomState(room, false);
          return;
        }
        return;
      }

      // Step 2: Authenticated message handling
      const room = ws.relayRoomId ? rooms.get(ws.relayRoomId) : undefined;
      if (!room) {
        ws.close(4004, 'Room closed');
        return;
      }

      if (msg.type === 'ping') {
        ws.isAlive = true;
        safeSend(ws, { type: 'pong', ts: nowFn() });
        return;
      }

      if (ws.relayRole === 'host') {
        if (msg.type === 'state') {
          const clean = sanitizeHostPush(msg.state);
          if (!clean) return;
          const prevAudJson = JSON.stringify(buildAudienceState(room));
          room.lastHostPush = clean;
          const nextAudJson = JSON.stringify(buildAudienceState(room));
          // Bandwidth saver on SIM/e2-micro: only broadcast to 50 audience phones when their public visual state changed!
          broadcastRoomState(room, prevAudJson !== nextAudJson);
          return;
        }
        if (msg.type === 'cmdAck') {
          const ack = {
            type: 'cmdAck',
            cmdId: clipStr(msg.cmdId, 48),
            ok: Boolean(msg.ok),
            ...(typeof msg.error === 'string' && msg.error ? { error: clipStr(msg.error, 160) } : {}),
          };
          for (const op of room.operators) safeSend(op, ack);
          return;
        }
        return;
      }

      if (ws.relayRole === 'operator') {
        if (msg.type === 'cmd') {
          const action = String(msg.action || '') as RelayCommandAction;
          const cmdId = clipStr(msg.cmdId, 48) || `c_${Date.now().toString(36)}`;
          if (!ALLOWED_OPERATOR_COMMANDS.has(action)) {
            safeSend(ws, { type: 'cmdAck', cmdId, ok: false, error: 'Unsupported command.' });
            return;
          }
          if (!room.hostSocket || room.hostSocket.readyState !== WebSocket.OPEN) {
            safeSend(ws, { type: 'cmdAck', cmdId, ok: false, error: 'Concert laptop is momentarily reconnecting…' });
            return;
          }
          const index = Number.isInteger(Number(msg.index)) ? Number(msg.index) : undefined;
          const noticeText = action === 'notice' && typeof msg.noticeText === 'string'
            ? clipStr(msg.noticeText, 120)
            : undefined;
          safeSend(room.hostSocket, {
            type: 'cmd',
            cmdId,
            action,
            ...(index !== undefined ? { index } : {}),
            ...(noticeText !== undefined ? { noticeText } : {}),
          });
          return;
        }
        return;
      }

      // Guest sockets are STRICTLY READ-ONLY — reject any command attempts!
      if (ws.relayRole === 'guest') {
        safeSend(ws, { type: 'error', code: 'READ_ONLY', message: 'Audience viewer is read-only.' });
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      const room = ws.relayRoomId ? rooms.get(ws.relayRoomId) : undefined;
      if (!room) return;
      if (ws.relayRole === 'host' && room.hostSocket === ws) {
        room.hostSocket = null;
        broadcastRoomState(room, true);
      } else if (ws.relayRole === 'operator') {
        room.operators.delete(ws);
        notifyHostCounts(room);
        broadcastRoomState(room, false);
      } else if (ws.relayRole === 'guest') {
        room.guests.delete(ws);
        if (ws.relayClientId && room.guestsByClient.get(ws.relayClientId) === ws) {
          room.guestsByClient.delete(ws.relayClientId);
        }
        notifyHostCounts(room);
        broadcastRoomState(room, false);
      }
    });
  });

  // ---- Heartbeat & Zombie Connection Reaper + Hourly Room Expiry Sweeper ----
  const heartbeatTimer = setInterval(() => {
    for (const raw of wss.clients) {
      const ws = raw as AuthedSocket;
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try { ws.ping(); } catch { /* ignore */ }
    }
  }, heartbeatMs);
  heartbeatTimer.unref?.();

  const expiryTimer = setInterval(() => {
    sweepExpiredRooms();
  }, 60 * 60 * 1000);
  expiryTimer.unref?.();

  let listeningPort = 0;

  return {
    server,
    wss,
    sweepExpiredRooms,
    stats() {
      let guests = 0;
      let operators = 0;
      let hosts = 0;
      for (const r of rooms.values()) {
        guests += r.guests.size;
        operators += r.operators.size;
        if (r.hostSocket && r.hostSocket.readyState === WebSocket.OPEN) hosts++;
      }
      return { rooms: rooms.size, hosts, operators, guests };
    },
    getPort() {
      return listeningPort;
    },
    async start(): Promise<{ host: string; port: number; url: string }> {
      const host = opts.host || '127.0.0.1';
      const port = opts.port ?? 8787;
      await new Promise<void>((resolveP, rejectP) => {
        server.once('error', rejectP);
        server.listen(port, host, () => {
          server.removeListener('error', rejectP);
          resolveP();
        });
      });
      const addr = server.address();
      listeningPort = typeof addr === 'object' && addr ? addr.port : port;
      return { host, port: listeningPort, url: `http://${host}:${listeningPort}` };
    },
    async stop(): Promise<void> {
      clearInterval(heartbeatTimer);
      clearInterval(expiryTimer);
      for (const ws of wss.clients) {
        try { ws.terminate(); } catch { /* ignore */ }
      }
      await new Promise<void>((resolveP) => wss.close(() => resolveP()));
      if (server.listening) {
        await new Promise<void>((resolveP) => server.close(() => resolveP()));
      }
    },
  };
}

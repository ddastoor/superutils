// Cloud Concert Relay Client for Program Builder Desktop (replaces legacy local-LAN Wi-Fi remote).
// Designed for SIM mobile-data dongles:
// - Stores RELAY_ADMIN_SECRET encrypted via Electron safeStorage (`relay-secret.enc`).
// - Pre-pushes lightweight compressed Display Card & Cover images once (< 1.5 MB/concert).
// - Runs a non-blocking, jittered exponential-backoff WebSocket session (`1s -> 2s -> 4s -> 8s -> 15s`)
//   with 15s carrier-NAT keepalive pings and automatic state resync on reconnect — NEVER stalls playback!
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import qrcode from 'qrcode-generator';
import type { ProgramProject, RelayRoomReservation } from '../../../src/lib/program';
import {
  formatWhatsAppMessage,
  type RelayCommandAction,
  type RelayConfigSummary,
  type RelayLiveStatus,
  type RelayRoomPrepared,
  type RelaySetupExportOptions,
  type RelaySetupExportResult,
  type RelaySetupImportResult,
  type RelayTestResult,
} from '../../../src/lib/program-desktop';
import type { SecretCodec } from './gdrive-sync';
import { atomicWriteFile, DATA_DIR, loadSettings, saveSettings } from './projects';
import {
  decryptRelaySetupPack,
  encryptRelaySetupPack,
  extractRelaySetupToken,
  generateSpokenPassphrase,
} from './relay-setup-pack';

export interface RelayClientDeps {
  userDataDir: () => string;
  defaultProjectsRoot: () => string;
  secretCodec: SecretCodec;
  compressImage?: (filePath: string) => Buffer | null;
  /** When true (Portable Concert Player), keeps Relay URL, Admin Secret & maxAudience strictly in RAM — ZERO disk writes! */
  ephemeralMemoryOnly?: boolean;
  onStatus: (status: RelayLiveStatus) => void;
  onCommand: (cmd: { cmdId?: string; action: RelayCommandAction; index?: number; noticeText?: string }) => void;
}

export function makeQrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
}

export function normalizeRelayOrigin(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let withProto = trimmed;
  if (!/^https?:\/\//i.test(withProto)) {
    // Allow plain IPv4 or host input; default to https:// except loopback dev servers
    withProto = /^(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(withProto)
      ? `http://${withProto}`
      : `https://${withProto}`;
  }
  const u = new URL(withProto);
  const isLoopback = u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLoopback)) {
    throw new Error('Relay Server URL must use https:// (http:// is allowed only for local 127.0.0.1 testing).');
  }
  return u.origin;
}

export function generateGuestCode(): string {
  // 4-digit memorable non-zero-padded concert code (e.g. 4829)
  return String(randomInt(1000, 10000));
}

export function generateOperatorPin(): string {
  // 6-digit private operator PIN (e.g. 739412)
  return String(randomInt(100000, 1000000));
}

export function generateRoomId(): string {
  return `show_${randomBytes(6).toString('hex')}`;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 10_000): Promise<Response> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

function defaultReadRawImage(filePath: string): Buffer | null {
  try {
    if (!existsSync(filePath)) return null;
    const raw = readFileSync(filePath);
    if (raw.length < 12 || raw.length > 290 * 1024) return null;
    return raw;
  } catch {
    return null;
  }
}

export class ConcertRelayClient {
  private deps: RelayClientDeps;
  private ws: WebSocket | null = null;
  private activeRoomId: string | null = null;
  private activeOrigin: string | null = null;
  private activeSecret: string | null = null;
  private activeMaxAudience = 50;
  private wantConnected = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastStatePayload: any = null;
  private lastStatus: RelayLiveStatus = {
    state: 'disconnected',
    audienceCount: 0,
    maxAudience: 50,
    operatorCount: 0,
  };
  // Strictly in-memory config/secrets used when deps.ephemeralMemoryOnly === true (Portable Concert Player)
  private memRelayUrl = '';
  private memAdminSecret = '';
  private memDefaultMaxAudience = 50;

  constructor(deps: RelayClientDeps) {
    this.deps = deps;
  }

  private secretFilePath(): string {
    return join(this.deps.userDataDir(), 'relay-secret.enc');
  }

  private setupPassFilePath(): string {
    return join(this.deps.userDataDir(), 'relay-setup-pass.enc');
  }

  private cachedSetupPackPath(): string {
    return join(this.deps.userDataDir(), 'relay-setup-pack.txt');
  }

  /** Returns the last imported/exported AES-256-GCM encrypted PBRELAY1.... ciphertext (never plaintext secrets). */
  getCachedEncryptedSetupPack(): string | null {
    if (this.deps.ephemeralMemoryOnly) return null;
    const p = this.cachedSetupPackPath();
    if (!existsSync(p)) return null;
    try {
      return extractRelaySetupToken(readFileSync(p, 'utf8')) || null;
    } catch {
      return null;
    }
  }

  private writeCachedEncryptedSetupPack(rawToken: string): void {
    if (this.deps.ephemeralMemoryOnly) return;
    const token = extractRelaySetupToken(rawToken);
    if (!token) return;
    try {
      mkdirSync(this.deps.userDataDir(), { recursive: true });
      atomicWriteFile(this.cachedSetupPackPath(), `${token}\n`);
    } catch { /* non-fatal */ }
  }

  /** Wipes all in-memory credentials (used on Portable Concert Player exit or manual reset). */
  clearMemorySecrets(): void {
    this.disconnectHost();
    this.memRelayUrl = '';
    this.memAdminSecret = '';
    this.memDefaultMaxAudience = 50;
    this.activeSecret = null;
    this.activeOrigin = null;
  }

  private readAdminSecret(): string {
    if (this.deps.ephemeralMemoryOnly) return this.memAdminSecret;
    const p = this.secretFilePath();
    if (!existsSync(p)) return '';
    try {
      return this.deps.secretCodec.decrypt(readFileSync(p, 'utf8').trim()).trim();
    } catch {
      return '';
    }
  }

  private writeAdminSecret(secret: string): void {
    const clean = String(secret || '').trim();
    if (this.deps.ephemeralMemoryOnly) {
      this.memAdminSecret = clean;
      return;
    }
    const p = this.secretFilePath();
    if (!clean) {
      if (existsSync(p)) rmSync(p, { force: true });
      return;
    }
    mkdirSync(this.deps.userDataDir(), { recursive: true });
    atomicWriteFile(p, this.deps.secretCodec.encrypt(clean));
  }

  private readSavedSetupPassphrase(): string {
    if (this.deps.ephemeralMemoryOnly) return '';
    const p = this.setupPassFilePath();
    if (!existsSync(p)) return '';
    try {
      return this.deps.secretCodec.decrypt(readFileSync(p, 'utf8').trim()).trim();
    } catch {
      return '';
    }
  }

  private writeSavedSetupPassphrase(passphrase: string): void {
    if (this.deps.ephemeralMemoryOnly) return;
    const p = this.setupPassFilePath();
    const clean = String(passphrase || '').trim();
    if (!clean) {
      if (existsSync(p)) rmSync(p, { force: true });
      return;
    }
    mkdirSync(this.deps.userDataDir(), { recursive: true });
    atomicWriteFile(p, this.deps.secretCodec.encrypt(clean));
  }

  clearSavedSetupPassphrase(): RelayConfigSummary {
    this.writeSavedSetupPassphrase('');
    return this.getConfig();
  }

  getConfig(): RelayConfigSummary {
    if (this.deps.ephemeralMemoryOnly) {
      return {
        relayUrl: this.memRelayUrl,
        hasAdminSecret: Boolean(this.memAdminSecret),
        defaultMaxAudience: Math.max(5, Math.min(200, Math.round(Number(this.memDefaultMaxAudience) || 50))),
        hasSavedSetupPassphrase: false,
      };
    }
    const s = loadSettings(this.deps.userDataDir(), this.deps.defaultProjectsRoot());
    return {
      relayUrl: (s.relayUrl || '').trim(),
      hasAdminSecret: Boolean(this.readAdminSecret()),
      defaultMaxAudience: Math.max(5, Math.min(200, Math.round(Number(s.relayDefaultMaxAudience) || 50))),
      hasSavedSetupPassphrase: Boolean(this.readSavedSetupPassphrase()),
    };
  }

  exportSetupPack(opts: RelaySetupExportOptions): RelaySetupExportResult {
    const s = loadSettings(this.deps.userDataDir(), this.deps.defaultProjectsRoot());
    const relayUrl = (s.relayUrl || '').trim();
    const adminSecret = this.readAdminSecret();
    if (!relayUrl) {
      throw new Error('Save your Relay Server URL in Developer Mode before creating an encrypted setup pack.');
    }
    if (!adminSecret) {
      throw new Error('Save your 256-bit Relay Admin Secret before creating an encrypted setup pack.');
    }
    const defaultMaxAudience = Math.max(5, Math.min(200, Math.round(Number(s.relayDefaultMaxAudience) || 50)));
    let pass = String(opts?.passphrase || '').trim();
    if (!pass && opts?.useSavedPassphrase) {
      pass = this.readSavedSetupPassphrase();
    }
    if (!pass) {
      throw new Error('Enter a spoken family passcode (or click Generate New Spoken Passcode).');
    }

    const includeVenueAndPresenter = Boolean(opts?.includeVenueAndPresenter);
    const enc = encryptRelaySetupPack(
      {
        relayUrl,
        adminSecret,
        defaultMaxAudience,
        ...(includeVenueAndPresenter && s.defaultVenue?.trim() ? { defaultVenue: s.defaultVenue.trim() } : {}),
        ...(includeVenueAndPresenter && s.defaultPresenterName?.trim() ? { defaultPresenterName: s.defaultPresenterName.trim() } : {}),
      },
      pass,
    );

    if (opts?.rememberPassphrase) {
      this.writeSavedSetupPassphrase(pass);
    }
    this.writeCachedEncryptedSetupPack(enc.payloadToken);

    const qrSvg = makeQrSvg(enc.payloadToken);
    const whatsappMessage = [
      'Program Builder — Encrypted Concert Relay Setup',
      '',
      'Open Program Builder -> Settings -> 8. Live Concert Cloud Relay -> Import Encrypted Setup Pack (or launch your Portable Concert Player), paste this whole message (or just the PBRELAY1... code below / attach the .pbrelay or QR image), and enter the spoken passcode I tell you over the phone:',
      '',
      enc.payloadToken,
    ].join('\n');

    return {
      payloadToken: enc.payloadToken,
      fileJson: enc.fileJson,
      suggestedFileName: 'Program_Builder_Relay_Setup.pbrelay',
      qrSvg,
      whatsappMessage,
      hasSavedPassphrase: Boolean(this.readSavedSetupPassphrase()),
      includedVenueAndPresenter: Boolean(
        includeVenueAndPresenter && (s.defaultVenue?.trim() || s.defaultPresenterName?.trim()),
      ),
      relayUrl,
      defaultMaxAudience,
    };
  }

  async importSetupPack(rawInput: string, passphrase: string): Promise<RelaySetupImportResult> {
    const plain = decryptRelaySetupPack(rawInput, passphrase);
    if (this.deps.ephemeralMemoryOnly) {
      this.memRelayUrl = normalizeRelayOrigin(plain.relayUrl);
      this.memDefaultMaxAudience = Math.max(5, Math.min(200, Math.round(Number(plain.defaultMaxAudience) || 50)));
      this.memAdminSecret = plain.adminSecret;
    } else {
      const settingsPatch: Record<string, any> = {
        relayUrl: plain.relayUrl,
        relayDefaultMaxAudience: plain.defaultMaxAudience,
      };
      if (plain.defaultVenue) settingsPatch.defaultVenue = plain.defaultVenue;
      if (plain.defaultPresenterName) settingsPatch.defaultPresenterName = plain.defaultPresenterName;
      saveSettings(this.deps.userDataDir(), this.deps.defaultProjectsRoot(), settingsPatch);
      this.writeAdminSecret(plain.adminSecret);
      this.writeCachedEncryptedSetupPack(rawInput);
    }

    const testResult = await this.testConnection();
    const extras: string[] = [];
    if (plain.defaultVenue) extras.push(`Venue: ${plain.defaultVenue}`);
    if (plain.defaultPresenterName) extras.push(`Presenter: ${plain.defaultPresenterName}`);
    const extraNote = extras.length ? ` (${extras.join(' · ')})` : '';
    if (testResult.ok) {
      return {
        ok: true,
        message: this.deps.ephemeralMemoryOnly
          ? `Unlocked in memory & connected ✓${extraNote}`
          : `Unlocked & connected ✓${extraNote}`,
        relayUrl: plain.relayUrl,
        defaultMaxAudience: plain.defaultMaxAudience,
        appliedVenue: plain.defaultVenue,
        appliedPresenter: plain.defaultPresenterName,
        testResult,
      };
    }
    return {
      ok: true,
      message: this.deps.ephemeralMemoryOnly
        ? `Unlocked in memory${extraNote} — note: ${testResult.message}`
        : `Unlocked & saved${extraNote} — note: ${testResult.message}`,
      relayUrl: plain.relayUrl,
      defaultMaxAudience: plain.defaultMaxAudience,
      appliedVenue: plain.defaultVenue,
      appliedPresenter: plain.defaultPresenterName,
      testResult,
    };
  }

  static generateSpokenPassphrase(): string {
    return generateSpokenPassphrase();
  }

  saveConfig(patch: {
    relayUrl?: string;
    adminSecret?: string;
    clearAdminSecret?: boolean;
    defaultMaxAudience?: number;
  }): RelayConfigSummary {
    if (this.deps.ephemeralMemoryOnly) {
      if (patch.relayUrl !== undefined) {
        this.memRelayUrl = patch.relayUrl.trim() ? normalizeRelayOrigin(patch.relayUrl) : '';
      }
      if (patch.defaultMaxAudience !== undefined) {
        this.memDefaultMaxAudience = Math.max(5, Math.min(200, Math.round(Number(patch.defaultMaxAudience) || 50)));
      }
      if (patch.clearAdminSecret) this.memAdminSecret = '';
      else if (typeof patch.adminSecret === 'string' && patch.adminSecret.trim()) this.memAdminSecret = patch.adminSecret.trim();
      return this.getConfig();
    }
    const settingsPatch: Record<string, any> = {};
    if (patch.relayUrl !== undefined) {
      settingsPatch.relayUrl = patch.relayUrl.trim() ? normalizeRelayOrigin(patch.relayUrl) : '';
    }
    if (patch.defaultMaxAudience !== undefined) {
      settingsPatch.relayDefaultMaxAudience = Math.max(5, Math.min(200, Math.round(Number(patch.defaultMaxAudience) || 50)));
    }
    if (Object.keys(settingsPatch).length) {
      saveSettings(this.deps.userDataDir(), this.deps.defaultProjectsRoot(), settingsPatch);
    }
    if (patch.clearAdminSecret) {
      this.writeAdminSecret('');
    } else if (typeof patch.adminSecret === 'string' && patch.adminSecret.trim()) {
      this.writeAdminSecret(patch.adminSecret.trim());
    }
    return this.getConfig();
  }

  async testConnection(override?: { relayUrl?: string; adminSecret?: string }): Promise<RelayTestResult> {
    const cfg = this.getConfig();
    const rawUrl = override?.relayUrl !== undefined ? override.relayUrl : cfg.relayUrl;
    const secret = (override?.adminSecret !== undefined && override.adminSecret.trim()
      ? override.adminSecret.trim()
      : this.readAdminSecret());
    if (!rawUrl || !rawUrl.trim()) {
      return { ok: false, message: 'Enter your Relay Server URL first (for example https://34.xx.yy.zz).' };
    }
    if (!secret) {
      return { ok: false, message: 'Enter and save your 256-bit Relay Admin Secret first.' };
    }
    let origin: string;
    try {
      origin = normalizeRelayOrigin(rawUrl);
    } catch (e: any) {
      return { ok: false, message: e?.message || 'Invalid Relay Server URL.' };
    }
    try {
      const latestUrl = (process.env.PB_RELAY_LATEST_URL || 'https://github.com/ddastoor/superutils/releases/download/concert-relay-server/relay-latest.json').trim();
      const [res, latestManifest] = await Promise.all([
        fetchWithTimeout(`${origin}/api/admin/health`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${secret}` },
        }, 9000),
        (async () => {
          if (!latestUrl || latestUrl === 'off' || latestUrl === 'disabled') return null;
          try {
            const lr = await fetchWithTimeout(latestUrl, { method: 'GET', headers: { Accept: 'application/json' } }, 4000);
            if (!lr.ok) return null;
            const lj = await lr.json().catch(() => null);
            return lj && typeof lj === 'object' ? lj : null;
          } catch {
            return null;
          }
        })(),
      ]);
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        return {
          ok: false,
          authFailed401: true,
          message: 'Server reached, but Admin Secret was rejected (401). If the relay secret was rotated, import the updated Encrypted Setup Pack.',
        };
      }
      if (!res.ok || !data?.ok) {
        return { ok: false, message: data?.error || `Relay returned HTTP ${res.status}.` };
      }
      const protoVer = Number(data.protocolVersion) || 1;
      const relayVersion = typeof data.version === 'string' && data.version.trim()
        ? data.version.trim()
        : (protoVer >= 2 ? '2.0.0' : '1.0.0');
      const rawCommit = typeof data.commit === 'string' ? data.commit.trim() : '';
      const relayCommit = typeof data.shortCommit === 'string' && data.shortCommit.trim()
        ? data.shortCommit.trim()
        : (rawCommit && rawCommit !== 'local' ? rawCommit.slice(0, 7) : '');

      const latestRelayVersion = typeof latestManifest?.version === 'string' ? latestManifest.version.trim() : '';
      const latestRawCommit = typeof latestManifest?.commit === 'string' ? latestManifest.commit.trim() : '';
      const latestRelayCommit = typeof latestManifest?.shortCommit === 'string' && latestManifest.shortCommit.trim()
        ? latestManifest.shortCommit.trim()
        : (latestRawCommit ? latestRawCommit.slice(0, 7) : '');
      const latestProtoVer = Number(latestManifest?.protocolVersion) || 2;

      const parseSemver = (v: string): [number, number, number] => {
        const m = v.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
      };
      const semverLt = (a: string, b: string): boolean => {
        const pa = parseSemver(a);
        const pb = parseSemver(b);
        for (let i = 0; i < 3; i++) {
          if (pa[i] !== pb[i]) return pa[i] < pb[i];
        }
        return false;
      };
      const isHexCommit = (c: string) => /^[a-f0-9]{7,40}$/i.test(c);

      let updateAvailable = protoVer < 2;
      if (!updateAvailable && latestManifest) {
        if (latestProtoVer > protoVer) updateAvailable = true;
        else if (latestRelayVersion && semverLt(relayVersion, latestRelayVersion)) updateAvailable = true;
        else if (
          isHexCommit(rawCommit) &&
          isHexCommit(latestRawCommit) &&
          rawCommit.slice(0, 7).toLowerCase() !== latestRawCommit.slice(0, 7).toLowerCase()
        ) {
          updateAvailable = true;
        }
      }

      const verTag = `Relay v${relayVersion}${relayCommit && relayCommit !== 'local' ? ` (${relayCommit})` : ''}`;
      const roomsStr = `${data.activeRooms ?? 0} active room${data.activeRooms === 1 ? '' : 's'}, ${data.memoryMb ?? 0} MB RAM`;
      let statusSuffix = '';
      if (updateAvailable) {
        const targetLabel = latestRelayVersion
          ? `v${latestRelayVersion}${latestRelayCommit ? ` (${latestRelayCommit})` : ''}`
          : 'v2+';
        statusSuffix = ` · Update available → ${targetLabel}`;
      } else if (latestRelayVersion) {
        statusSuffix = ' · Up to date';
      }

      return {
        ok: true,
        message: `Connected ✓ · ${verTag} (${roomsStr})${statusSuffix}`,
        activeRooms: Number(data.activeRooms) || 0,
        memoryMb: Number(data.memoryMb) || 0,
        uptimeSec: Number(data.uptimeSec) || 0,
        protocolVersion: protoVer,
        relayVersion,
        relayCommit: (relayCommit && relayCommit !== 'local') ? relayCommit : undefined,
        latestRelayVersion: latestRelayVersion || undefined,
        latestRelayCommit: latestRelayCommit || undefined,
        updateAvailable,
        updateCommand: 'relay-ctl update',
      };
    } catch (e: any) {
      const msg = e?.name === 'AbortError'
        ? 'Timed out reaching the Relay Server. Check the IP address, internet signal, and GCP firewall ports 80/443.'
        : `Could not connect to ${origin}: ${e?.message || 'network unreachable'}`;
      return { ok: false, message: msg };
    }
  }

  /**
   * Reserves/updates a persistent room on the e2-micro Relay Server, compresses & uploads all Display Card
   * and Cover images once (< 1.5 MB typical), mutates `project.relayRoom`, and returns both QR SVGs + WhatsApp text.
   */
  async prepareRoom(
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
  ): Promise<RelayRoomPrepared> {
    const cfg = this.getConfig();
    if (!cfg.relayUrl) {
      throw new Error('Set your Concert Relay Server URL in Settings → 8. Live Concert Cloud Relay first.');
    }
    const secret = this.readAdminSecret();
    if (!secret) {
      throw new Error('Save your Concert Relay Admin Secret in Settings → 8. Live Concert Cloud Relay first.');
    }
    const origin = normalizeRelayOrigin(cfg.relayUrl);
    const existing = project.relayRoom;
    const sameOrigin = existing?.relayOrigin === origin;
    let roomId = (sameOrigin && existing?.roomId) ? existing.roomId : generateRoomId();

    const maxAudience = Math.max(
      5,
      Math.min(200, Math.round(Number(opts?.maxAudience ?? existing?.maxAudience ?? cfg.defaultMaxAudience) || 50)),
    );
    const rotGuest = Boolean(opts?.regenerateBoth || opts?.regenerateGuestCode);
    const rotOp = Boolean(opts?.regenerateBoth || opts?.regenerateOperatorPin);
    let guestCode = rotGuest
      ? generateGuestCode()
      : String(opts?.guestCode ?? existing?.guestCode ?? generateGuestCode()).trim().toUpperCase().replace(/[\s-]+/g, '');
    let operatorPin = rotOp
      ? generateOperatorPin()
      : String(opts?.operatorPin ?? existing?.operatorPin ?? generateOperatorPin()).trim().replace(/[\s-]+/g, '');
    if (guestCode.length < 4) guestCode = generateGuestCode();
    if (operatorPin.length < 6) operatorPin = generateOperatorPin();
    while (guestCode === operatorPin) operatorPin = generateOperatorPin();
    const lockedNewJoins = typeof opts?.lockedNewJoins === 'boolean'
      ? opts.lockedNewJoins
      : Boolean(existing?.lockedNewJoins);

    // Expire automatically 24 hours after the concert date (or 14 days from now if concert date is blank/past)
    const eventMs = project.eventDate ? Date.parse(`${project.eventDate}T23:59:59Z`) : NaN;
    const minExpMs = Date.now() + 36 * 60 * 60 * 1000;
    const defaultExpMs = Number.isFinite(eventMs) && eventMs > Date.now()
      ? eventMs + 24 * 60 * 60 * 1000
      : Date.now() + 14 * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(Math.max(minExpMs, defaultExpMs)).toISOString();

    const postRoom = async (targetRoomId: string) => {
      const r = await fetchWithTimeout(`${origin}/api/admin/rooms`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roomId: targetRoomId,
          programTitle: project.title || 'Music Concert',
          subtitle: project.notes?.subtitle || '',
          eventDate: project.eventDate || '',
          eventTime: project.eventTime || '',
          venue: project.venue || '',
          presenterName: project.notes?.presenterName || '',
          maxAudience,
          guestCode,
          operatorPin,
          lockedNewJoins,
          expiresAt,
        }),
      }, 12_000);
      const data = await r.json().catch(() => ({}));
      return { res: r, data };
    };

    let { res, data: created } = await postRoom(roomId);
    // If an old stored roomId was already marked Concluded on the server, mint a brand-new roomId + fresh codes automatically!
    if (res.status === 410 || created?.code === 'CONCERT_CONCLUDED') {
      roomId = generateRoomId();
      guestCode = generateGuestCode();
      operatorPin = generateOperatorPin();
      while (guestCode === operatorPin) operatorPin = generateOperatorPin();
      ({ res, data: created } = await postRoom(roomId));
    }
    if (res.status === 401) {
      throw new Error('RELAY_401: Your Concert Relay security key was updated on the server. Import the updated Encrypted Setup Pack to reconnect.');
    }
    if (!res.ok || !created?.ok) {
      throw new Error(created?.error || `Could not reserve relay room (HTTP ${res.status}).`);
    }

    const existingHashes = new Set<string>(Array.isArray(created.existingAssetHashes) ? created.existingAssetHashes : []);
    const compress = this.deps.compressImage || defaultReadRawImage;

    // Collect unique Display Card images + Cover image in this concert
    const imageKeys = new Set<string>();
    if (project.notes?.coverImageFile) {
      imageKeys.add(`notes_images/${project.notes.coverImageFile}`);
    }
    for (const it of project.items || []) {
      for (const c of it.displayCards || []) {
        if (c?.imageFile) imageKeys.add(`card_images/${c.imageFile}`);
      }
    }

    const uploadedAssetMap: Record<string, string> = {};
    let uploadedAssetsCount = 0;
    let uploadedAssetsBytes = 0;

    for (const key of imageKeys) {
      const absPath = join(dir, DATA_DIR, key);
      if (!existsSync(absPath)) continue;
      const bytes = compress(absPath);
      if (!bytes || bytes.length < 12) continue;
      const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
      uploadedAssetMap[key] = hash;
      if (existingHashes.has(hash)) continue; // Already cached on the relay — 0 bytes over SIM!
      const putRes = await fetchWithTimeout(`${origin}/api/admin/rooms/${encodeURIComponent(roomId)}/assets/${hash}`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/octet-stream',
        },
        body: new Uint8Array(bytes),
      }, 15_000);
      if (putRes.ok) {
        uploadedAssetsCount++;
        uploadedAssetsBytes += bytes.length;
        existingHashes.add(hash);
      }
    }

    const reservation: RelayRoomReservation = {
      roomId,
      guestCode,
      operatorPin,
      maxAudience,
      relayOrigin: origin,
      createdAt: created.room?.createdAt || existing?.createdAt || new Date().toISOString(),
      expiresAt: created.room?.expiresAt || expiresAt,
      lockedNewJoins: Boolean(created.lockedNewJoins ?? lockedNewJoins),
      uploadedAssets: uploadedAssetMap,
    };
    project.relayRoom = reservation;

    const audienceUrl = `${origin}/a/${roomId}`;
    const operatorUrl = `${origin}/r/${roomId}`;

    return {
      roomId,
      relayOrigin: origin,
      audienceUrl,
      audienceQrSvg: makeQrSvg(audienceUrl),
      guestCode,
      operatorUrl,
      operatorQrSvg: makeQrSvg(operatorUrl),
      operatorPin,
      maxAudience,
      lockedNewJoins: Boolean(reservation.lockedNewJoins),
      audienceCount: Number(created.audienceCount) || 0,
      operatorCount: Number(created.operatorCount) || 0,
      expiresAt: reservation.expiresAt,
      uploadedAssetsCount,
      uploadedAssetsBytes,
      uploadedAssetMap,
      whatsappInviteText: formatWhatsAppMessage(project, 'invite', { includeRelayCards: true }),
    };
  }

  /** Marks this concert Concluded on the relay (broadcasts farewell, wipes photos/PINs, keeps 90-day HTTP 410 tombstone). */
  async concludeRoom(project: ProgramProject): Promise<boolean> {
    const room = project.relayRoom;
    if (this.activeRoomId && room?.roomId === this.activeRoomId) {
      this.disconnectHost();
    }
    let concluded = false;
    if (room?.roomId) {
      const cfg = this.getConfig();
      const origin = room.relayOrigin || cfg.relayUrl;
      const secret = this.readAdminSecret();
      if (origin && secret) {
        try {
          const res = await fetchWithTimeout(`${normalizeRelayOrigin(origin)}/api/admin/rooms/${encodeURIComponent(room.roomId)}/conclude`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${secret}` },
          }, 8000);
          concluded = res.ok;
          // Graceful fallback if cloud VM hasn't updated to v2 yet
          if (res.status === 404) {
            const delRes = await fetchWithTimeout(`${normalizeRelayOrigin(origin)}/api/admin/rooms/${encodeURIComponent(room.roomId)}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${secret}` },
            }, 8000);
            concluded = delRes.ok;
          }
        } catch { /* clear locally even if server unreachable */ }
      }
    }
    delete project.relayRoom;
    return concluded;
  }

  /** Toggles Lock New Guest Joins on the relay (blocks new logins with HTTP 423 while keeping seated guests live). */
  async setJoinLock(project: ProgramProject, lockedNewJoins: boolean): Promise<boolean> {
    const room = project.relayRoom;
    if (!room?.roomId) throw new Error('Prepare the Audience QR room first before locking new joins.');
    const cfg = this.getConfig();
    const origin = normalizeRelayOrigin(room.relayOrigin || cfg.relayUrl);
    const secret = this.readAdminSecret();
    if (!origin || !secret) throw new Error('Configure your Concert Relay in Settings first.');
    const res = await fetchWithTimeout(`${origin}/api/admin/rooms/${encodeURIComponent(room.roomId)}/lock`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ lockedNewJoins: Boolean(lockedNewJoins) }),
    }, 8000);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || 'Could not update Lock New Guest Joins (make sure your cloud relay VM is updated to v2).');
    }
    room.lockedNewJoins = Boolean(data.lockedNewJoins);
    return room.lockedNewJoins;
  }

  async endRoom(project: ProgramProject): Promise<boolean> {
    const room = project.relayRoom;
    if (this.activeRoomId && room?.roomId === this.activeRoomId) {
      this.disconnectHost();
    }
    let deleted = false;
    if (room?.roomId) {
      const cfg = this.getConfig();
      const origin = room.relayOrigin || cfg.relayUrl;
      const secret = this.readAdminSecret();
      if (origin && secret) {
        try {
          const res = await fetchWithTimeout(`${normalizeRelayOrigin(origin)}/api/admin/rooms/${encodeURIComponent(room.roomId)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${secret}` },
          }, 8000);
          deleted = res.ok;
        } catch { /* clear locally even if server unreachable */ }
      }
    }
    delete project.relayRoom;
    return deleted;
  }

  // ---- Non-Blocking Cellular-Resilient Host WebSocket Session ----

  private emitStatus(patch: Partial<RelayLiveStatus>): void {
    this.lastStatus = { ...this.lastStatus, ...patch };
    this.deps.onStatus(this.lastStatus);
  }

  async connectHost(dir: string, project: ProgramProject): Promise<RelayLiveStatus> {
    const cfg = this.getConfig();
    const secret = this.readAdminSecret();
    if (!cfg.relayUrl || !secret) {
      this.emitStatus({ state: 'disconnected', audienceCount: 0, operatorCount: 0, lastError: '' });
      return this.lastStatus;
    }

    // Ensure room exists & any new card images added since last reservation are pushed quietly
    try {
      await this.prepareRoom(dir, project);
    } catch (e: any) {
      this.emitStatus({
        state: 'reconnecting',
        roomId: project.relayRoom?.roomId,
        maxAudience: project.relayRoom?.maxAudience || cfg.defaultMaxAudience,
        lastError: e?.message || 'Relay unreachable right now — concert playback continues 100% locally.',
      });
      if (!project.relayRoom?.roomId) return this.lastStatus;
    }

    const room = project.relayRoom;
    if (!room?.roomId) return this.lastStatus;

    this.disconnectHost();
    this.wantConnected = true;
    this.activeRoomId = room.roomId;
    this.activeOrigin = normalizeRelayOrigin(room.relayOrigin || cfg.relayUrl);
    this.activeSecret = secret;
    this.activeMaxAudience = room.maxAudience || 50;
    this.reconnectAttempt = 0;

    this.emitStatus({
      state: 'connecting',
      roomId: this.activeRoomId,
      audienceCount: 0,
      maxAudience: this.activeMaxAudience,
      operatorCount: 0,
      lastError: '',
    });

    this.openSocket();
    return this.lastStatus;
  }

  private openSocket(): void {
    if (!this.wantConnected || !this.activeOrigin || !this.activeRoomId || !this.activeSecret) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;

    const wsUrl = this.activeOrigin.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:') + '/ws';
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch (e: any) {
      this.scheduleReconnect(e?.message || 'WebSocket connection failed');
      return;
    }
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      try {
        ws.send(JSON.stringify({
          type: 'auth',
          role: 'host',
          roomId: this.activeRoomId,
          adminSecret: this.activeSecret,
        }));
      } catch { /* ignore */ }
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* ignore */ }
        }
      }, 15_000);
    });

    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws) return;
      let msg: any;
      try {
        msg = JSON.parse(String(ev.data || ''));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'authed') {
        this.emitStatus({
          state: 'connected',
          roomId: this.activeRoomId || undefined,
          audienceCount: Number(msg.audienceCount) || 0,
          maxAudience: Number(msg.maxAudience) || this.activeMaxAudience,
          operatorCount: Number(msg.operatorCount) || 0,
          lastError: '',
        });
        // Immediately snap all waiting audience phones & Dad's phone to the exact current concert state!
        if (this.lastStatePayload) {
          this.sendStateInternal(this.lastStatePayload);
        }
      } else if (msg.type === 'counts') {
        this.emitStatus({
          audienceCount: Number(msg.audienceCount) || 0,
          maxAudience: Number(msg.maxAudience) || this.activeMaxAudience,
          operatorCount: Number(msg.operatorCount) || 0,
        });
      } else if (msg.type === 'cmd' && typeof msg.action === 'string') {
        this.deps.onCommand({
          cmdId: typeof msg.cmdId === 'string' ? msg.cmdId : undefined,
          action: msg.action as RelayCommandAction,
          index: Number.isInteger(Number(msg.index)) ? Number(msg.index) : undefined,
          ...(typeof msg.noticeText === 'string' ? { noticeText: msg.noticeText } : {}),
        });
      } else if (msg.type === 'error') {
        this.emitStatus({ lastError: String(msg.message || 'Relay error') });
      }
    });

    ws.addEventListener('close', (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
      if (!this.wantConnected) {
        this.emitStatus({ state: 'disconnected', audienceCount: 0, operatorCount: 0 });
        return;
      }
      if (ev.code === 4003 || ev.code === 4004 || ev.code === 4010) {
        this.wantConnected = false;
        this.emitStatus({ state: 'error', lastError: ev.reason || 'Relay room closed or unauthorized.' });
        return;
      }
      this.scheduleReconnect('Cellular signal dropped — reconnecting automatically…');
    });

    ws.addEventListener('error', () => {
      // Handled smoothly by close + scheduleReconnect; never throws unhandled error!
    });
  }

  private scheduleReconnect(reason: string): void {
    if (!this.wantConnected || this.reconnectTimer) return;
    const baseMs = Math.min(15_000, 1000 * Math.pow(2, Math.min(this.reconnectAttempt, 4)));
    const jitterMs = Math.round(Math.random() * 500);
    this.reconnectAttempt++;
    this.emitStatus({ state: 'reconnecting', lastError: reason });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, baseMs + jitterMs);
  }

  private sendStateInternal(payload: any): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify({ type: 'state', state: payload }));
    } catch { /* ignore */ }
  }

  pushLiveState(payload: any): void {
    this.lastStatePayload = payload;
    this.sendStateInternal(payload);
  }

  ackCommand(cmdId: string, ok: boolean, error?: string): void {
    if (!cmdId || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify({ type: 'cmdAck', cmdId, ok, ...(error ? { error } : {}) }));
    } catch { /* ignore */ }
  }

  disconnectHost(): void {
    this.wantConnected = false;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      try { s.close(1000, 'Concert Mode closed'); } catch { /* ignore */ }
    }
    this.activeRoomId = null;
    this.lastStatePayload = null;
    this.emitStatus({ state: 'disconnected', roomId: undefined, audienceCount: 0, operatorCount: 0, lastError: '' });
  }
}

/** Builds a clean, large-print 1-page Concert Hall Door Flyer HTML for printing the Audience Live Cards QR + Code. */
export function renderAudienceDoorFlyerHtml(
  project: Pick<ProgramProject, 'title' | 'eventDate' | 'eventTime' | 'venue' | 'notes'>,
  prepared: Pick<RelayRoomPrepared, 'audienceUrl' | 'audienceQrSvg' | 'guestCode' | 'maxAudience'>,
): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const meta = [project.eventDate, project.eventTime, project.venue].filter(Boolean).join(' · ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(project.title)} — Live Concert Cards QR Flyer</title>
<style>
  @page { size: A4 portrait; margin: 16mm; }
  body { margin: 0; font-family: Georgia, "Times New Roman", serif; color: #231913; background: #fff; text-align: center; }
  .frame { border: 3px solid #8c6239; border-radius: 18px; padding: 28px 26px; }
  .kicker { font-family: system-ui, sans-serif; text-transform: uppercase; letter-spacing: 0.16em; font-weight: 800; color: #8c2d38; font-size: 13pt; margin-bottom: 10px; }
  h1 { margin: 0 0 8px; font-size: 28pt; line-height: 1.18; }
  .sub { font-size: 14pt; color: #5b4738; font-style: italic; margin: 0 0 8px; }
  .meta { font-family: system-ui, sans-serif; font-size: 12pt; color: #4a3a2d; margin: 0 0 22px; }
  .qr { width: 280px; height: 280px; margin: 0 auto 18px; padding: 12px; border: 2px solid #c99d52; border-radius: 16px; background: #fff; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .code-box { display: inline-block; padding: 12px 28px; border-radius: 14px; border: 2.5px solid #8c2d38; background: #fbf5e9; margin-bottom: 16px; }
  .code-lbl { font-family: system-ui, sans-serif; font-size: 11pt; text-transform: uppercase; letter-spacing: 0.12em; color: #5b4738; font-weight: 700; }
  .code-val { font-family: system-ui, sans-serif; font-size: 32pt; font-weight: 900; letter-spacing: 0.2em; color: #8c2d38; margin-top: 4px; }
  .steps { font-family: system-ui, sans-serif; font-size: 12.5pt; line-height: 1.65; max-width: 520px; margin: 14px auto 0; text-align: left; }
  .url { font-family: monospace; font-size: 10pt; color: #6c5a4c; margin-top: 14px; word-break: break-all; }
</style>
</head>
<body>
  <div class="frame">
    <div class="kicker">Follow Tonight’s Live Concert Cards on Your Phone</div>
    <h1>${esc(project.title || 'Music Concert')}</h1>
    ${project.notes?.subtitle ? `<p class="sub">${esc(project.notes.subtitle)}</p>` : ''}
    ${meta ? `<p class="meta">${esc(meta)}</p>` : ''}
    <div class="qr">${prepared.audienceQrSvg}</div>
    <div class="code-box">
      <div class="code-lbl">Tonight’s Access Code</div>
      <div class="code-val">${esc(prepared.guestCode)}</div>
    </div>
    <ol class="steps">
      <li>Point your phone camera at the QR code above and tap the link.</li>
      <li>Enter Access Code <strong>${esc(prepared.guestCode)}</strong>.</li>
      <li>Composer stories &amp; program cards will flip automatically with each piece — silent, no video or audio streamed!</li>
    </ol>
    <div class="url">${esc(prepared.audienceUrl)}</div>
  </div>
</body>
</html>`;
}

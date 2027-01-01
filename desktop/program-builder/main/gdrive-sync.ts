// Seamless Two-Way Google Drive Sync Engine (Google Drive API v3 + OAuth2 PKCE Loopback).
// - Uses narrow non-restricted `https://www.googleapis.com/auth/drive.file` scope ONLY
// - Mirrors readable folders under Google Drive / Program Builder / <Program Folder>/
// - Incremental SHA-256 3-way diffing + 4 MB resumable chunked uploads/downloads with progress & Cancel
// - Never silently overwrites: detects two-computer conflicts and resolves via keep-local / keep-remote / keep-both
// - Injectable API/OAuth base URLs + pluggable SecretStore so unit tests verify every path against a real local HTTP mock!
import { createHash, randomBytes } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import type {
  DesktopSettings,
  GDriveConflict,
  GDriveStatus,
  GDriveSyncResult,
  ProgressEvent,
} from '../../../src/lib/program-desktop';
import { atomicWriteFile, DATA_DIR, discoverAllProjectDirs, ensureProgramScaffold, PROJECT_JSON } from './projects';

declare const __PB_GDRIVE_CLIENT_ID__: string | undefined;
declare const __PB_GDRIVE_CLIENT_SECRET__: string | undefined;

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const ROOT_DRIVE_FOLDER = 'Program Builder';
const MANIFEST_NAME = '_sync_manifest.json';
const LAST_SYNC_FILE = '_last_sync.json';
const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB resumable chunks

export interface SecretCodec {
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}

export interface GDriveAuthStore {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  refreshToken: string;
  expiresAtMs: number;
  accountEmail: string;
  lastSyncedAt: string;
  lastError: string;
  rootFolderId: string;
}

export interface SyncFileEntry {
  relPath: string; // POSIX forward-slash relative path inside the project folder
  sha256: string;
  size: number;
  mtimeMs: number;
  driveFileId?: string;
}

export interface RemoteTreeIndex {
  files: Map<string, { id: string; size: number; md5Checksum?: string }>;
  folders: Map<string, string>;
  manifestFileId: string | null;
}

export interface SyncManifest {
  version: 1;
  projectTitle: string;
  folderName: string;
  updatedAt: string;
  deviceName: string;
  files: Record<string, SyncFileEntry>;
}

export interface GDriveConfigOpts {
  userDataDir: string;
  secretCodec?: SecretCodec;
  /** Optional built-in OAuth Desktop client (injected at build time via GitHub Actions Secrets). */
  defaultClientId?: string;
  defaultClientSecret?: string;
  /** Override Google OAuth token endpoint (used by unit tests with local mock server). */
  oauthTokenUrl?: string;
  oauthAuthUrl?: string;
  /** Override Google Drive v3 API base URL (used by unit tests with local mock server). */
  driveApiBase?: string;
  driveUploadBase?: string;
  /** Base retry delay in ms for transient 429/5xx/network backoff (default 600ms; lower in tests). */
  retryDelayMs?: number;
  /** Override Windows filename sanitization target (defaults to process.platform === 'win32'). */
  sanitizeForWindows?: boolean;
  openBrowser?: (url: string) => void;
}

const defaultPlainCodec: SecretCodec = {
  encrypt: (s) => Buffer.from(s, 'utf8').toString('base64'),
  decrypt: (s) => Buffer.from(s, 'base64').toString('utf8'),
};

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function sha256File(absPath: string): string {
  const hash = createHash('sha256');
  hash.update(readFileSync(absPath));
  return hash.digest('hex');
}

export function md5File(absPath: string): string {
  const hash = createHash('md5');
  hash.update(readFileSync(absPath));
  return hash.digest('hex');
}

const WIN_RESERVED_RE = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

function sanitizePathSegment(seg: string, forWindows: boolean): string {
  let out = seg;
  if (forWindows) {
    out = out.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/[. ]+$/g, '');
    if (!out) out = '_';
    const stem = out.split('.')[0];
    if (WIN_RESERVED_RE.test(stem)) out = `_${out}`;
  } else {
    out = out.replace(/\x00/g, '_');
  }
  return out;
}

/**
 * Validates and normalizes a manifest relative path (blocking path traversal) and cleans
 * Windows-illegal NTFS characters when pulling Linux-authored shows onto Windows.
 */
export function sanitizeSyncRelPath(relPath: string, forWindows = process.platform === 'win32'): string | null {
  const raw = String(relPath || '').replace(/\\/g, '/');
  if (!raw || raw.startsWith('/')) return null;
  const parts = raw.split('/');
  const clean: string[] = [];
  for (const part of parts) {
    if (!part || part === '.' || part === '..') return null;
    clean.push(sanitizePathSegment(part, forWindows));
  }
  return clean.length ? clean.join('/') : null;
}

/** Sanitizes a top-level remote project folder name safely for the local OS filesystem. */
export function sanitizeProjectFolderName(name: string, forWindows = process.platform === 'win32'): string {
  const cleaned = String(name || '').replace(/[\\/]+/g, '_').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'Concert Program';
  return sanitizePathSegment(cleaned, forWindows) || 'Concert Program';
}

const RETRYABLE_HTTP = new Set([429, 500, 502, 503, 504]);
const SMALL_TRANSFER_CONCURRENCY = 3;

async function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  if (signal?.aborted) throw new Error('Google Drive sync cancelled.');
  await new Promise<void>((resolveP, rejectP) => {
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolveP();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      rejectP(new Error('Google Drive sync cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, idx: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  if (!items.length) return;
  let nextIdx = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const workers = Array.from({ length: limit }, async () => {
    while (true) {
      if (signal?.aborted) throw new Error('Google Drive sync cancelled.');
      const i = nextIdx++;
      if (i >= items.length) return;
      await worker(items[i], i);
    }
  });
  await Promise.all(workers);
}

/** Parses Google Cloud Console downloaded `client_secret_*.json` (Desktop app credentials). */
export function parseGoogleCredentialsJson(jsonText: string): { clientId: string; clientSecret: string } {
  let obj: any;
  try {
    obj = JSON.parse(jsonText);
  } catch {
    throw new Error('This file is not valid JSON. Download the Desktop OAuth JSON from Google Cloud Console.');
  }
  const block = obj.installed || obj.web || obj;
  const clientId = String(block?.client_id || '').trim();
  const clientSecret = String(block?.client_secret || '').trim();
  if (!clientId || !clientId.includes('.apps.googleusercontent.com')) {
    throw new Error('Could not find a valid Google OAuth Client ID inside this JSON file.');
  }
  return { clientId, clientSecret };
}

/** Scans a self-contained project folder into a deterministic POSIX-keyed SHA-256 manifest. */
export function scanProjectSyncFiles(dir: string, includeClipCache = false): Record<string, SyncFileEntry> {
  const files: Record<string, SyncFileEntry> = {};
  if (!existsSync(dir)) return files;

  const walk = (cur: string) => {
    for (const ent of readdirSync(cur, { withFileTypes: true })) {
      const full = join(cur, ent.name);
      const rel = relative(dir, full).split('\\').join('/');
      if (ent.name.startsWith('__su_tmp_') || ent.name.endsWith('.tmp') || ent.name.endsWith('.part')) continue;
      // Strict security boundary: never sync Relay credentials, encrypted Setup Packs, or OAuth stores to Drive
      if (
        ent.name.endsWith('.pbrelay')
        || ent.name === 'relay-config.enc'
        || ent.name === 'relay-setup-pass.enc'
        || ent.name === 'gdrive-auth.enc'
      ) continue;
      if (rel === `${DATA_DIR}/trash` || rel.startsWith(`${DATA_DIR}/trash/`)) continue;
      if (!includeClipCache && (rel === `${DATA_DIR}/clips` || rel.startsWith(`${DATA_DIR}/clips/`))) continue;
      if (rel === `${DATA_DIR}/${LAST_SYNC_FILE}` || rel === MANIFEST_NAME) continue;

      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile()) {
        const st = statSync(full);
        files[rel] = {
          relPath: rel,
          sha256: sha256File(full),
          size: st.size,
          mtimeMs: Math.round(st.mtimeMs),
        };
      }
    }
  };
  walk(dir);
  return files;
}

export function manifestsEqual(a: Record<string, SyncFileEntry>, b: Record<string, SyncFileEntry>): boolean {
  const ak = Object.keys(a).sort();
  const bk = Object.keys(b).sort();
  if (ak.length !== bk.length) return false;
  for (let i = 0; i < ak.length; i++) {
    if (ak[i] !== bk[i]) return false;
    if (a[ak[i]].sha256 !== b[bk[i]].sha256) return false;
  }
  return true;
}

export class GDriveSyncService {
  private opts: Required<Omit<GDriveConfigOpts, 'openBrowser' | 'defaultClientId' | 'defaultClientSecret'>> & { openBrowser?: (url: string) => void };
  private defaultClientId: string;
  private defaultClientSecret: string;
  private storePath: string;
  private syncing = false;
  private pendingConflicts = new Map<string, { conflict: GDriveConflict; localDir: string; remoteFolderId: string; remoteManifest: SyncManifest; remoteTree?: RemoteTreeIndex }>();

  constructor(opts: GDriveConfigOpts) {
    const bakedId = typeof __PB_GDRIVE_CLIENT_ID__ !== 'undefined' ? String(__PB_GDRIVE_CLIENT_ID__ || '').trim() : '';
    const bakedSecret = typeof __PB_GDRIVE_CLIENT_SECRET__ !== 'undefined' ? String(__PB_GDRIVE_CLIENT_SECRET__ || '').trim() : '';
    this.defaultClientId = (opts.defaultClientId ?? bakedId).trim();
    this.defaultClientSecret = (opts.defaultClientSecret ?? bakedSecret).trim();
    this.opts = {
      userDataDir: opts.userDataDir,
      secretCodec: opts.secretCodec || defaultPlainCodec,
      oauthAuthUrl: opts.oauthAuthUrl || 'https://accounts.google.com/o/oauth2/v2/auth',
      oauthTokenUrl: opts.oauthTokenUrl || 'https://oauth2.googleapis.com/token',
      driveApiBase: opts.driveApiBase || 'https://www.googleapis.com/drive/v3',
      driveUploadBase: opts.driveUploadBase || 'https://www.googleapis.com/upload/drive/v3',
      retryDelayMs: opts.retryDelayMs ?? 600,
      sanitizeForWindows: opts.sanitizeForWindows ?? (process.platform === 'win32'),
      openBrowser: opts.openBrowser,
    };
    this.storePath = join(opts.userDataDir, 'gdrive-auth.enc');
  }

  private loadAuth(): GDriveAuthStore {
    const empty: GDriveAuthStore = {
      clientId: this.defaultClientId,
      clientSecret: this.defaultClientSecret,
      accessToken: '',
      refreshToken: '',
      expiresAtMs: 0,
      accountEmail: '',
      lastSyncedAt: '',
      lastError: '',
      rootFolderId: '',
    };
    if (!existsSync(this.storePath)) return empty;
    try {
      const cipher = readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(this.opts.secretCodec.decrypt(cipher));
      const merged = { ...empty, ...parsed };
      if (!merged.clientId && this.defaultClientId) {
        merged.clientId = this.defaultClientId;
        merged.clientSecret = this.defaultClientSecret;
      }
      return merged;
    } catch {
      return empty;
    }
  }

  private saveAuth(patch: Partial<GDriveAuthStore>): GDriveAuthStore {
    const next = { ...this.loadAuth(), ...patch };
    mkdirSync(this.opts.userDataDir, { recursive: true });
    atomicWriteFile(this.storePath, this.opts.secretCodec.encrypt(JSON.stringify(next)));
    return next;
  }

  getStatus(): GDriveStatus {
    const a = this.loadAuth();
    return {
      configured: Boolean(a.clientId),
      builtInCredentials: Boolean(this.defaultClientId),
      signedIn: Boolean(a.refreshToken || a.accessToken),
      accountEmail: a.accountEmail,
      lastSyncedAt: a.lastSyncedAt,
      syncing: this.syncing,
      lastError: a.lastError,
    };
  }

  saveCredentials(clientId: string, clientSecret: string): { configured: boolean } {
    const cid = clientId.trim();
    if (!cid) throw new Error('Please enter a Google OAuth Client ID.');
    this.saveAuth({ clientId: cid, clientSecret: clientSecret.trim(), lastError: '' });
    return { configured: true };
  }

  importCredentialsFile(jsonPath: string): { configured: boolean; clientIdPreview: string } {
    const { clientId, clientSecret } = parseGoogleCredentialsJson(readFileSync(jsonPath, 'utf8'));
    this.saveAuth({ clientId, clientSecret, lastError: '' });
    return { configured: true, clientIdPreview: `${clientId.slice(0, 14)}…${clientId.slice(-26)}` };
  }

  signOut(): GDriveStatus {
    this.saveAuth({ accessToken: '', refreshToken: '', expiresAtMs: 0, accountEmail: '', rootFolderId: '', lastError: '' });
    this.pendingConflicts.clear();
    return this.getStatus();
  }

  /** Interactive Desktop OAuth2 PKCE Loopback Sign-In (opens user's default browser). */
  async signIn(): Promise<GDriveStatus> {
    const auth = this.loadAuth();
    if (!auth.clientId) throw new Error('Import your Google Cloud OAuth credentials JSON first in Settings.');

    const verifier = base64Url(randomBytes(32));
    const challenge = base64Url(createHash('sha256').update(verifier).digest());
    const state = base64Url(randomBytes(16));

    const { code, redirectUri } = await new Promise<{ code: string; redirectUri: string }>((resolveP, rejectP) => {
      const srv = http.createServer((req, res) => {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
        const err = u.searchParams.get('error');
        const gotState = u.searchParams.get('state');
        const gotCode = u.searchParams.get('code');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><body style="font-family:system-ui;text-align:center;padding:60px;background:#fbf7ef;color:#231a14"><h2>${err ? 'Sign-in cancelled' : 'Connected to Google Drive!'}</h2><p>You can close this browser tab and return to Program Builder.</p></body></html>`);
        srv.close();
        if (err) rejectP(new Error(`Google sign-in was cancelled (${err}).`));
        else if (gotState !== state || !gotCode) rejectP(new Error('Google sign-in state mismatch.'));
        else resolveP({ code: gotCode, redirectUri });
      });

      let redirectUri = '';
      srv.listen(0, '127.0.0.1', () => {
        const addr = srv.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        redirectUri = `http://127.0.0.1:${port}/callback`;
        const params = new URLSearchParams({
          client_id: auth.clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: DRIVE_SCOPE,
          access_type: 'offline',
          prompt: 'consent',
          code_challenge: challenge,
          code_challenge_method: 'S256',
          state,
        });
        const fullUrl = `${this.opts.oauthAuthUrl}?${params.toString()}`;
        this.opts.openBrowser?.(fullUrl);
      });

      const timer = setTimeout(() => {
        srv.close();
        rejectP(new Error('Google sign-in timed out after 3 minutes. Please try again.'));
      }, 180_000);
      srv.on('close', () => clearTimeout(timer));
    });

    const tokenBody = new URLSearchParams({
      client_id: auth.clientId,
      ...(auth.clientSecret ? { client_secret: auth.clientSecret } : {}),
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    });
    const r = await fetch(this.opts.oauthTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody.toString(),
    });
    if (!r.ok) throw new Error(`Could not finish Google sign-in (${r.status}).`);
    const tok: any = await r.json();
    const expiresAtMs = Date.now() + Math.max(60, Number(tok.expires_in || 3600) - 60) * 1000;
    this.saveAuth({
      accessToken: String(tok.access_token || ''),
      refreshToken: String(tok.refresh_token || auth.refreshToken || ''),
      expiresAtMs,
      lastError: '',
    });

    // Fetch Drive account email for friendly display in Settings
    try {
      const about = await this.driveJson('/about?fields=user(emailAddress)');
      if (about?.user?.emailAddress) this.saveAuth({ accountEmail: String(about.user.emailAddress) });
    } catch { /* non-fatal */ }

    return this.getStatus();
  }

  /** Directly injects tokens (for unit tests after verifying PKCE exchange). */
  setTokensForTest(tok: { accessToken: string; refreshToken?: string; accountEmail?: string; expiresAtMs?: number }): void {
    this.saveAuth({
      accessToken: tok.accessToken,
      refreshToken: tok.refreshToken ?? 'test-refresh',
      accountEmail: tok.accountEmail ?? 'dad@example.com',
      expiresAtMs: tok.expiresAtMs ?? Date.now() + 3600_000,
    });
  }

  private async getValidToken(): Promise<string> {
    const auth = this.loadAuth();
    if (auth.accessToken && Date.now() < auth.expiresAtMs) return auth.accessToken;
    if (!auth.refreshToken || !auth.clientId) throw new Error('Not signed in to Google Drive.');
    const body = new URLSearchParams({
      client_id: auth.clientId,
      ...(auth.clientSecret ? { client_secret: auth.clientSecret } : {}),
      refresh_token: auth.refreshToken,
      grant_type: 'refresh_token',
    });
    const r = await fetch(this.opts.oauthTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!r.ok) {
      this.saveAuth({ accessToken: '', expiresAtMs: 0, lastError: 'Google sign-in expired. Please click Sign in with Google again.' });
      throw new Error('Google Drive sign-in expired. Please click Sign in with Google in Settings.');
    }
    const tok: any = await r.json();
    const expiresAtMs = Date.now() + Math.max(60, Number(tok.expires_in || 3600) - 60) * 1000;
    this.saveAuth({ accessToken: String(tok.access_token || ''), expiresAtMs, lastError: '' });
    return String(tok.access_token || '');
  }

  private async fetchWithRetry(url: string, init: RequestInit = {}): Promise<Response> {
    const maxAttempts = 3;
    const baseMs = Math.max(0, this.opts.retryDelayMs);
    let lastErr: any;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (init.signal?.aborted) throw new Error('Google Drive sync cancelled.');
      try {
        const res = await fetch(url, init);
        if (RETRYABLE_HTTP.has(res.status) && attempt < maxAttempts - 1) {
          const ra = Number(res.headers.get('retry-after') || '0');
          const waitMs = ra > 0 && Number.isFinite(ra)
            ? Math.min(baseMs < 100 ? baseMs * 2 : 5000, ra * 1000)
            : baseMs * Math.pow(3, attempt);
          try { await res.arrayBuffer(); } catch { /* drain body */ }
          await sleepAbortable(waitMs, init.signal ?? undefined);
          continue;
        }
        return res;
      } catch (err: any) {
        if (init.signal?.aborted) throw new Error('Google Drive sync cancelled.');
        lastErr = err;
        if (attempt < maxAttempts - 1) {
          await sleepAbortable(baseMs * Math.pow(3, attempt), init.signal ?? undefined);
          continue;
        }
        throw err;
      }
    }
    throw lastErr || new Error('Google Drive request failed after retries.');
  }

  private async driveFetch(pathAndQuery: string, init: RequestInit = {}, base = this.opts.driveApiBase): Promise<Response> {
    const token = await this.getValidToken();
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    const url = pathAndQuery.startsWith('http') ? pathAndQuery : `${base}${pathAndQuery}`;
    const res = await this.fetchWithRetry(url, { ...init, headers });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Google Drive error ${res.status}: ${txt.slice(0, 180)}`);
    }
    return res;
  }

  private async driveJson<T = any>(pathAndQuery: string, init: RequestInit = {}): Promise<T> {
    return (await this.driveFetch(pathAndQuery, init)).json() as Promise<T>;
  }

  private async findOrCreateFolder(name: string, parentId?: string): Promise<string> {
    const safeName = name.replace(/'/g, "\\'");
    const qParts = [`name = '${safeName}'`, "mimeType = 'application/vnd.google-apps.folder'", 'trashed = false'];
    if (parentId) qParts.push(`'${parentId}' in parents`);
    const q = encodeURIComponent(qParts.join(' and '));
    const list = await this.driveJson<{ files: Array<{ id: string; name: string }> }>(`/files?q=${q}&fields=files(id,name)&pageSize=5`);
    if (list.files?.length) return list.files[0].id;

    const created = await this.driveJson<{ id: string }>('/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    });
    return created.id;
  }

  private async listFolderChildren(
    folderId: string,
    signal?: AbortSignal,
  ): Promise<Array<{ id: string; name: string; mimeType: string; size?: string; md5Checksum?: string }>> {
    const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
    const out: Array<{ id: string; name: string; mimeType: string; size?: string; md5Checksum?: string }> = [];
    let pageToken = '';
    do {
      const url = `/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,md5Checksum)&pageSize=200${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const res = await this.driveJson<{ files?: any[]; nextPageToken?: string }>(url, { signal });
      if (res.files) out.push(...res.files);
      pageToken = res.nextPageToken || '';
    } while (pageToken);
    return out;
  }

  /** Indexes an entire remote project folder in ONE BFS pass (folder count calls instead of 2-3x per file!). */
  private async indexRemoteTree(projectFolderId: string, signal?: AbortSignal): Promise<RemoteTreeIndex> {
    const files = new Map<string, { id: string; size: number; md5Checksum?: string }>();
    const folders = new Map<string, string>();
    let manifestFileId: string | null = null;
    const queue: Array<{ id: string; prefix: string }> = [{ id: projectFolderId, prefix: '' }];
    while (queue.length > 0) {
      if (signal?.aborted) throw new Error('Google Drive sync cancelled.');
      const cur = queue.shift()!;
      const children = await this.listFolderChildren(cur.id, signal);
      for (const c of children) {
        const rel = cur.prefix ? `${cur.prefix}/${c.name}` : c.name;
        if (c.mimeType === 'application/vnd.google-apps.folder') {
          folders.set(rel, c.id);
          queue.push({ id: c.id, prefix: rel });
        } else if (!cur.prefix && c.name === MANIFEST_NAME) {
          manifestFileId = c.id;
        } else {
          files.set(rel, {
            id: c.id,
            size: Number(c.size || 0) || 0,
            md5Checksum: c.md5Checksum ? String(c.md5Checksum).toLowerCase() : undefined,
          });
        }
      }
    }
    return { files, folders, manifestFileId };
  }

  private async findFileByPath(rootFolderId: string, relPath: string): Promise<string | null> {
    const segs = relPath.split('/').filter(Boolean);
    let cur = rootFolderId;
    for (let i = 0; i < segs.length; i++) {
      const children = await this.listFolderChildren(cur);
      const hit = children.find((c) => c.name === segs[i]);
      if (!hit) return null;
      if (i === segs.length - 1) return hit.id;
      cur = hit.id;
    }
    return null;
  }

  private async ensureParentForRelPath(projectFolderId: string, relPath: string, folderCache: Map<string, string>): Promise<{ parentId: string; fileName: string }> {
    const segs = relPath.split('/').filter(Boolean);
    const fileName = segs.pop()!;
    let cur = projectFolderId;
    let acc = '';
    for (const seg of segs) {
      acc = acc ? `${acc}/${seg}` : seg;
      let next = folderCache.get(acc);
      if (!next) {
        next = await this.findOrCreateFolder(seg, cur);
        folderCache.set(acc, next);
      }
      cur = next;
    }
    return { parentId: cur, fileName };
  }

  /** Uploads any local file using Google Drive Resumable Upload API (4 MB chunks) with live progress & Cancel. */
  private async uploadFileResumable(
    parentId: string,
    fileName: string,
    existingFileId: string | null,
    absPath: string,
    onBytes: (sent: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<string> {
    const data = readFileSync(absPath);
    const total = data.length;
    const method = existingFileId ? 'PATCH' : 'POST';
    const initPath = existingFileId
      ? `/files/${existingFileId}?uploadType=resumable&fields=id`
      : `/files?uploadType=resumable&fields=id`;

    const initRes = await this.driveFetch(
      initPath,
      {
        method,
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(total) },
        body: JSON.stringify(existingFileId ? { name: fileName } : { name: fileName, parents: [parentId] }),
        signal,
      },
      this.opts.driveUploadBase,
    );

    const sessionUri = initRes.headers.get('location');
    if (!sessionUri) {
      // Fallback: some mock/simple endpoints respond immediately with JSON
      const j: any = await initRes.json().catch(() => ({}));
      if (j.id) { onBytes(total, total); return j.id; }
      throw new Error('Google Drive did not return a resumable upload session URL.');
    }

    if (total === 0) {
      const r = await this.fetchWithRetry(sessionUri, { method: 'PUT', headers: { 'Content-Length': '0' }, signal });
      const j: any = await r.json();
      onBytes(0, 0);
      return String(j.id);
    }

    let offset = 0;
    while (offset < total) {
      if (signal?.aborted) throw new Error('Google Drive sync cancelled.');
      const end = Math.min(total, offset + CHUNK_SIZE);
      const chunk = data.subarray(offset, end);
      const r = await this.fetchWithRetry(sessionUri, {
        method: 'PUT',
        headers: {
          'Content-Length': String(chunk.length),
          'Content-Range': `bytes ${offset}-${end - 1}/${total}`,
        },
        body: chunk,
        signal,
      });
      if (r.status === 308) {
        offset = end;
        onBytes(offset, total);
        continue;
      }
      if (!r.ok) {
        const t = await r.text().catch(() => '');
        throw new Error(`Upload chunk failed (${r.status}): ${t.slice(0, 140)}`);
      }
      const j: any = await r.json();
      onBytes(total, total);
      return String(j.id);
    }
    throw new Error('Upload finished without receiving Google Drive file ID.');
  }

  private async uploadJsonBuffer(parentId: string, fileName: string, existingFileId: string | null, obj: any, signal?: AbortSignal): Promise<string> {
    const tmp = join(this.opts.userDataDir, `__gdrive_tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.json`);
    try {
      writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
      return await this.uploadFileResumable(parentId, fileName, existingFileId, tmp, () => {}, signal);
    } finally {
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
    }
  }

  private async downloadDriveFile(fileId: string, destPath: string, signal?: AbortSignal): Promise<number> {
    const res = await this.driveFetch(`/files/${fileId}?alt=media`, { signal });
    const bytes = new Uint8Array(await res.arrayBuffer());
    mkdirSync(dirname(destPath), { recursive: true });
    atomicWriteFile(destPath, bytes);
    return bytes.byteLength;
  }

  private async readRemoteManifest(
    folderId: string,
    signal?: AbortSignal,
    knownManifestId?: string | null,
  ): Promise<{ fileId: string; manifest: SyncManifest } | null> {
    let fid = knownManifestId ?? null;
    if (fid === null && knownManifestId === undefined) {
      const children = await this.listFolderChildren(folderId, signal);
      fid = children.find((c) => c.name === MANIFEST_NAME)?.id ?? null;
    }
    if (!fid) return null;
    const res = await this.driveFetch(`/files/${fid}?alt=media`, { signal });
    const manifest = (await res.json()) as SyncManifest;
    return { fileId: fid, manifest };
  }

  private readBaseManifest(dir: string): Record<string, SyncFileEntry> | null {
    const p = join(dir, DATA_DIR, LAST_SYNC_FILE);
    if (!existsSync(p)) return null;
    try {
      const parsed = JSON.parse(readFileSync(p, 'utf8'));
      return parsed?.files || null;
    } catch {
      return null;
    }
  }

  private writeBaseManifest(dir: string, files: Record<string, SyncFileEntry>): void {
    ensureProgramScaffold(dir);
    atomicWriteFile(join(dir, DATA_DIR, LAST_SYNC_FILE), JSON.stringify({ syncedAt: new Date().toISOString(), files }, null, 2));
  }

  private async pushProjectToDrive(
    localDir: string,
    remoteFolderId: string,
    localFiles: Record<string, SyncFileEntry>,
    remoteFiles: Record<string, SyncFileEntry>,
    remoteManifestId: string | null,
    projectTitle: string,
    emit: (ev: ProgressEvent) => void,
    jobId: string,
    signal?: AbortSignal,
    remoteTree?: RemoteTreeIndex,
  ): Promise<{ uploaded: number; skipped: number }> {
    let uploaded = 0;
    let skipped = 0;
    const tree = remoteTree || { files: new Map(), folders: new Map(), manifestFileId: remoteManifestId };
    const folderCache = new Map<string, string>(tree.folders);

    const toUpload: SyncFileEntry[] = [];
    const manifestEntries: Record<string, SyncFileEntry> = {};

    for (const e of Object.values(localFiles)) {
      if (remoteFiles[e.relPath]?.sha256 === e.sha256) {
        skipped++;
        manifestEntries[e.relPath] = { ...e, driveFileId: remoteFiles[e.relPath].driveFileId || tree.files.get(e.relPath)?.id };
        continue;
      }
      // Interrupt-safe resume: if an earlier upload wrote this exact file before saving _sync_manifest.json, MD5 matches -> skip!
      const remoteObj = tree.files.get(e.relPath);
      if (remoteObj?.md5Checksum) {
        try {
          if (remoteObj.md5Checksum === md5File(join(localDir, e.relPath))) {
            skipped++;
            manifestEntries[e.relPath] = { ...e, driveFileId: remoteObj.id };
            continue;
          }
        } catch { /* fallback to normal upload */ }
      }
      toUpload.push(e);
    }

    // Pre-create all needed parent folders sequentially so concurrent workers never race creating duplicate folders!
    const prepared: Array<{ entry: SyncFileEntry; parentId: string; fileName: string; existingId: string | null }> = [];
    for (const e of toUpload) {
      if (signal?.aborted) throw new Error('Google Drive sync cancelled.');
      const { parentId, fileName } = await this.ensureParentForRelPath(remoteFolderId, e.relPath, folderCache);
      const existingId = tree.files.get(e.relPath)?.id || remoteFiles[e.relPath]?.driveFileId || null;
      prepared.push({ entry: e, parentId, fileName, existingId });
    }

    const totalBytesAll = prepared.reduce((acc, p) => acc + Math.max(0, p.entry.size), 0);
    const inFlightBytes = new Map<string, number>();
    let doneCount = 0;

    const emitUploadProgress = (activeRel: string) => {
      let sentAll = 0;
      for (const v of inFlightBytes.values()) sentAll += v;
      const pct = totalBytesAll > 0
        ? Math.min(92, Math.round((sentAll / totalBytesAll) * 90))
        : Math.min(92, Math.round((doneCount / Math.max(1, prepared.length)) * 90));
      emit({
        jobId,
        kind: 'gdrive',
        title: `Backing up "${projectTitle}" to Google Drive`,
        detail: `${doneCount}/${prepared.length} files · ${(sentAll / 1048576).toFixed(1)} / ${(totalBytesAll / 1048576).toFixed(1)} MB · ${activeRel}`,
        pct,
        loadedBytes: sentAll,
        totalBytes: totalBytesAll,
        cancellable: true,
      });
    };

    const uploadOne = async (item: typeof prepared[number]) => {
      const fid = await this.uploadFileResumable(
        item.parentId,
        item.fileName,
        item.existingId,
        join(localDir, item.entry.relPath),
        (sent) => {
          inFlightBytes.set(item.entry.relPath, sent);
          emitUploadProgress(item.entry.relPath);
        },
        signal,
      );
      inFlightBytes.set(item.entry.relPath, item.entry.size);
      manifestEntries[item.entry.relPath] = { ...item.entry, driveFileId: fid };
      uploaded++;
      doneCount++;
      emitUploadProgress(item.entry.relPath);
    };

    const smallItems = prepared.filter((p) => p.entry.size <= CHUNK_SIZE);
    const largeItems = prepared.filter((p) => p.entry.size > CHUNK_SIZE);
    await runPool(smallItems, SMALL_TRANSFER_CONCURRENCY, uploadOne, signal);
    await runPool(largeItems, 1, uploadOne, signal);

    // Delete files on Drive that were intentionally removed locally (using cached remote file IDs!)
    const staleRelPaths = Object.keys(remoteFiles).filter((rel) => !localFiles[rel]);
    await runPool(staleRelPaths, SMALL_TRANSFER_CONCURRENCY, async (rel) => {
      const oldId = tree.files.get(rel)?.id || remoteFiles[rel]?.driveFileId || (await this.findFileByPath(remoteFolderId, rel));
      if (oldId) {
        try { await this.driveFetch(`/files/${oldId}`, { method: 'DELETE', signal }); } catch { /* ignore */ }
      }
    }, signal);

    const newManifest: SyncManifest = {
      version: 1,
      projectTitle,
      folderName: basename(localDir),
      updatedAt: new Date().toISOString(),
      deviceName: os.hostname(),
      files: manifestEntries,
    };
    await this.uploadJsonBuffer(remoteFolderId, MANIFEST_NAME, remoteManifestId ?? tree.manifestFileId, newManifest, signal);
    this.writeBaseManifest(localDir, manifestEntries);
    return { uploaded, skipped };
  }

  private async pullProjectFromDrive(
    localDir: string,
    remoteFolderId: string,
    localFiles: Record<string, SyncFileEntry>,
    remoteManifest: SyncManifest,
    emit: (ev: ProgressEvent) => void,
    jobId: string,
    signal?: AbortSignal,
    remoteTree?: RemoteTreeIndex,
  ): Promise<{ downloaded: number; skipped: number }> {
    ensureProgramScaffold(localDir);
    let downloaded = 0;
    let skipped = 0;
    const tree = remoteTree || (await this.indexRemoteTree(remoteFolderId, signal));
    const toDownload: Array<{ entry: SyncFileEntry; safeRel: string; fid: string }> = [];
    const safeKeepSet = new Set<string>();

    for (const e of Object.values(remoteManifest.files)) {
      const safeRel = sanitizeSyncRelPath(e.relPath, this.opts.sanitizeForWindows);
      if (!safeRel) continue;
      safeKeepSet.add(safeRel);
      if (localFiles[safeRel]?.sha256 === e.sha256) {
        skipped++;
        continue;
      }
      const fid = tree.files.get(e.relPath)?.id || e.driveFileId || (await this.findFileByPath(remoteFolderId, e.relPath));
      if (!fid) continue;
      toDownload.push({ entry: e, safeRel, fid });
    }

    const totalBytesAll = toDownload.reduce((acc, d) => acc + Math.max(0, d.entry.size), 0);
    let loadedBytes = 0;
    let doneCount = 0;

    await runPool(toDownload, SMALL_TRANSFER_CONCURRENCY, async (item) => {
      const got = await this.downloadDriveFile(item.fid, join(localDir, item.safeRel), signal);
      loadedBytes += Math.max(got, item.entry.size);
      downloaded++;
      doneCount++;
      const pct = totalBytesAll > 0
        ? Math.min(92, Math.round((loadedBytes / totalBytesAll) * 90))
        : Math.min(92, Math.round((doneCount / Math.max(1, toDownload.length)) * 90));
      emit({
        jobId,
        kind: 'gdrive',
        title: `Downloading "${remoteManifest.projectTitle}" from Google Drive`,
        detail: `${doneCount}/${toDownload.length} files · ${(loadedBytes / 1048576).toFixed(1)} / ${(totalBytesAll / 1048576).toFixed(1)} MB · ${item.safeRel}`,
        pct,
        loadedBytes,
        totalBytes: totalBytesAll,
        cancellable: true,
      });
    }, signal);

    // Remove stale local files that were deleted on Drive
    for (const rel of Object.keys(localFiles)) {
      if (!safeKeepSet.has(rel)) {
        const p = join(localDir, rel);
        try { if (existsSync(p)) rmSync(p, { force: true }); } catch { /* ignore */ }
      }
    }

    // Record base manifest keyed by sanitized local relPaths so subsequent incremental syncs match cleanly
    const baseEntries: Record<string, SyncFileEntry> = {};
    for (const e of Object.values(remoteManifest.files)) {
      const safeRel = sanitizeSyncRelPath(e.relPath, this.opts.sanitizeForWindows);
      if (safeRel) baseEntries[safeRel] = { ...e, relPath: safeRel };
    }
    this.writeBaseManifest(localDir, baseEntries);
    return { downloaded, skipped };
  }

  /** Full Two-Way Incremental Sync across ALL local & remote programs! */
  async syncAll(
    settings: DesktopSettings,
    emit: (ev: ProgressEvent) => void,
    jobId: string,
    signal?: AbortSignal,
  ): Promise<GDriveSyncResult> {
    if (this.syncing) throw new Error('Google Drive sync is already running.');
    this.syncing = true;
    this.pendingConflicts.clear();

    let uploaded = 0, downloaded = 0, skipped = 0;
    const newProjectsPulled: string[] = [];
    const conflicts: GDriveConflict[] = [];

    try {
      emit({ jobId, kind: 'gdrive', title: 'Syncing with Google Drive', detail: 'Checking your Program Builder folder…', pct: 5, cancellable: true });
      const auth = this.loadAuth();
      const rootFolderId = auth.rootFolderId || (await this.findOrCreateFolder(ROOT_DRIVE_FOLDER));
      if (rootFolderId !== auth.rootFolderId) this.saveAuth({ rootFolderId });

      // Discover local & remote program folders
      const localDirs = discoverAllProjectDirs(settings);
      const localByFolder = new Map<string, string>(localDirs.map((d) => [basename(d), d]));
      const remoteChildren = await this.listFolderChildren(rootFolderId, signal);
      const remoteFolders = remoteChildren.filter((c) => c.mimeType === 'application/vnd.google-apps.folder');
      const remoteByFolder = new Map(remoteFolders.map((f) => [f.name, f.id]));

      const allFolderNames = new Set([...localByFolder.keys(), ...remoteByFolder.keys()]);

      for (const folderName of allFolderNames) {
        if (signal?.aborted) throw new Error('Google Drive sync cancelled.');
        const localDir = localByFolder.get(folderName);
        const remoteFolderId = remoteByFolder.get(folderName);

        // Case 1: Only exists locally -> Push new program to Google Drive
        if (localDir && !remoteFolderId) {
          const newRemoteId = await this.findOrCreateFolder(folderName, rootFolderId);
          const localFiles = scanProjectSyncFiles(localDir, settings.gdriveIncludeClipCache);
          const title = readProjectTitleSafe(localDir) || folderName;
          const r = await this.pushProjectToDrive(localDir, newRemoteId, localFiles, {}, null, title, emit, jobId, signal);
          uploaded += r.uploaded; skipped += r.skipped;
          continue;
        }

        // Case 2: Only exists on Google Drive -> Pull brand-new program onto this PC!
        if (!localDir && remoteFolderId) {
          const remoteTree = await this.indexRemoteTree(remoteFolderId, signal);
          const remoteInfo = await this.readRemoteManifest(remoteFolderId, signal, remoteTree.manifestFileId);
          if (!remoteInfo) continue;
          const safeFolder = sanitizeProjectFolderName(folderName, this.opts.sanitizeForWindows);
          const targetDir = join(settings.projectsDir, safeFolder);
          const r = await this.pullProjectFromDrive(targetDir, remoteFolderId, {}, remoteInfo.manifest, emit, jobId, signal, remoteTree);
          downloaded += r.downloaded; skipped += r.skipped;
          newProjectsPulled.push(safeFolder);
          continue;
        }

        // Case 3: Exists on BOTH local & Drive -> 3-way SHA-256 diff with single-pass remote tree!
        if (localDir && remoteFolderId) {
          const localFiles = scanProjectSyncFiles(localDir, settings.gdriveIncludeClipCache);
          const baseFiles = this.readBaseManifest(localDir);
          const remoteTree = await this.indexRemoteTree(remoteFolderId, signal);
          const remoteInfo = await this.readRemoteManifest(remoteFolderId, signal, remoteTree.manifestFileId);
          const title = readProjectTitleSafe(localDir) || remoteInfo?.manifest.projectTitle || folderName;

          if (!remoteInfo) {
            const r = await this.pushProjectToDrive(localDir, remoteFolderId, localFiles, {}, null, title, emit, jobId, signal, remoteTree);
            uploaded += r.uploaded; skipped += r.skipped;
            continue;
          }

          const remoteFiles = remoteInfo.manifest.files;
          if (manifestsEqual(localFiles, remoteFiles)) {
            this.writeBaseManifest(localDir, localFiles);
            skipped += Object.keys(localFiles).length;
            continue;
          }

          const localChanged = !baseFiles || !manifestsEqual(localFiles, baseFiles);
          const remoteChanged = !baseFiles || !manifestsEqual(remoteFiles, baseFiles);

          if (localChanged && !remoteChanged) {
            const r = await this.pushProjectToDrive(localDir, remoteFolderId, localFiles, remoteFiles, remoteInfo.fileId, title, emit, jobId, signal, remoteTree);
            uploaded += r.uploaded; skipped += r.skipped;
          } else if (!localChanged && remoteChanged) {
            const r = await this.pullProjectFromDrive(localDir, remoteFolderId, localFiles, remoteInfo.manifest, emit, jobId, signal, remoteTree);
            downloaded += r.downloaded; skipped += r.skipped;
          } else {
            // BOTH computers edited since last sync -> surface clean 3-choice conflict!
            const localUpdatedAt = existsSync(join(localDir, DATA_DIR, PROJECT_JSON))
              ? statSync(join(localDir, DATA_DIR, PROJECT_JSON)).mtime.toISOString()
              : new Date().toISOString();
            const conflict: GDriveConflict = {
              projectFolderName: folderName,
              projectTitle: title,
              localUpdatedAt,
              remoteUpdatedAt: remoteInfo.manifest.updatedAt,
              remoteDevice: remoteInfo.manifest.deviceName || 'Another computer',
            };
            conflicts.push(conflict);
            this.pendingConflicts.set(folderName, { conflict, localDir, remoteFolderId, remoteManifest: remoteInfo.manifest, remoteTree });
          }
        }
      }

      const syncedAt = new Date().toISOString();
      this.saveAuth({ lastSyncedAt: syncedAt, lastError: '' });
      emit({
        jobId,
        kind: 'gdrive',
        title: conflicts.length ? 'Google Drive sync needs your choice' : 'Backed up to Google Drive',
        detail: `${uploaded} uploaded · ${downloaded} downloaded · ${skipped} unchanged${conflicts.length ? ` · ${conflicts.length} conflict` : ''}`,
        pct: 100,
        done: true,
      });
      return { uploaded, downloaded, skipped, newProjectsPulled, conflicts, syncedAt };
    } catch (err: any) {
      this.saveAuth({ lastError: err?.message || 'Google Drive sync failed.' });
      emit({ jobId, kind: 'gdrive', title: 'Google Drive sync paused', detail: err?.message || 'Could not sync', pct: 100, done: true, error: err?.message });
      throw err;
    } finally {
      this.syncing = false;
    }
  }

  /** Resolves a pending 2-computer sync conflict with zero data loss. */
  async resolveConflict(
    folderName: string,
    choice: 'keep-local' | 'keep-remote' | 'keep-both',
    settings: DesktopSettings,
    emit: (ev: ProgressEvent) => void,
    jobId: string,
  ): Promise<void> {
    const item = this.pendingConflicts.get(folderName);
    if (!item) throw new Error(`No pending conflict for "${folderName}".`);

    const remoteInfo = await this.readRemoteManifest(item.remoteFolderId);
    const localFiles = scanProjectSyncFiles(item.localDir, settings.gdriveIncludeClipCache);

    if (choice === 'keep-local') {
      await this.pushProjectToDrive(
        item.localDir,
        item.remoteFolderId,
        localFiles,
        remoteInfo?.manifest.files || {},
        remoteInfo?.fileId || null,
        item.conflict.projectTitle,
        emit,
        jobId,
      );
    } else if (choice === 'keep-remote') {
      await this.pullProjectFromDrive(item.localDir, item.remoteFolderId, localFiles, item.remoteManifest, emit, jobId);
    } else {
      // Keep BOTH: copy current local folder into a separate named copy, then pull remote into original folder, and push copy!
      const copyName = `${folderName} (Copy from ${os.hostname().slice(0, 18)})`;
      const copyDir = join(dirname(item.localDir), copyName);
      copyFolderSimple(item.localDir, copyDir);
      await this.pullProjectFromDrive(item.localDir, item.remoteFolderId, localFiles, item.remoteManifest, emit, jobId);
      const auth = this.loadAuth();
      const rootFolderId = auth.rootFolderId || (await this.findOrCreateFolder(ROOT_DRIVE_FOLDER));
      const newRemoteId = await this.findOrCreateFolder(copyName, rootFolderId);
      const copyFiles = scanProjectSyncFiles(copyDir, settings.gdriveIncludeClipCache);
      await this.pushProjectToDrive(copyDir, newRemoteId, copyFiles, {}, null, `${item.conflict.projectTitle} (Copy)`, emit, jobId);
    }

    this.pendingConflicts.delete(folderName);
    emit({ jobId, kind: 'gdrive', title: 'Sync conflict resolved', detail: item.conflict.projectTitle, pct: 100, done: true });
  }
}

function readProjectTitleSafe(dir: string): string {
  try {
    const raw = JSON.parse(readFileSync(join(dir, DATA_DIR, PROJECT_JSON), 'utf8'));
    return String(raw?.project?.title || '');
  } catch {
    return '';
  }
}

function copyFolderSimple(src: string, dst: string): void {
  mkdirSync(dst, { recursive: true });
  for (const ent of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, ent.name);
    const d = join(dst, ent.name);
    if (ent.isDirectory()) copyFolderSimple(s, d);
    else copyFileSync(s, d);
  }
}

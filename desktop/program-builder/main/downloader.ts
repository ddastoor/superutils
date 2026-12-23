// Atomic HTTP/HTTPS file downloader with redirects, live byte/speed progress, SHA-256 verification,
// 30s connect/stall timeout, truncation detection, automatic 3x retry on transient drops,
// optional built-in gzip decompression (for single-file ffmpeg/ffprobe .gz binaries), and AbortSignal Cancel.
import { createHash } from 'node:crypto';
import { chmodSync, createWriteStream, existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { createGunzip } from 'node:zlib';
import http from 'node:http';
import https from 'node:https';

export interface DownloadProgress {
  loadedBytes: number;
  totalBytes: number;
  pct: number;
  speedBps: number;
}

export interface DownloadOptions {
  url: string;
  destPath: string;
  expectedSha256?: string;
  gunzip?: boolean;
  executable?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Per-chunk inactivity/stall timeout in ms (defaults to 30s so downloads never hang forever). */
  inactivityTimeoutMs?: number;
  /** Maximum attempts on transient network drops/stalls/5xx (defaults to 3). */
  maxRetries?: number;
  onProgress?: (p: DownloadProgress) => void;
}

const USER_AGENT = 'ProgramBuilderDesktop/1.0 (+https://github.com/ddastoor/superutils)';
const DEFAULT_STALL_MS = 30_000;

function isCancelled(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  const msg = String((err as any)?.message || err || '');
  return /cancelled|aborted/i.test(msg);
}

function isRetryableError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  if (/checksum did not match|Too many redirects|HTTP 400|HTTP 401|HTTP 403|HTTP 404/i.test(msg)) return false;
  return true;
}

function openStream(
  urlStr: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
  timeoutMs = DEFAULT_STALL_MS,
  redirectsLeft = 8,
): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Download cancelled.'));
    const u = new URL(urlStr);
    const mod = u.protocol === 'http:' ? http : https;
    let settled = false;
    const doneErr = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    };
    const req = mod.get(
      {
        hostname: u.hostname,
        port: u.port || undefined,
        path: `${u.pathname}${u.search}`,
        headers: { 'User-Agent': USER_AGENT, ...headers },
      },
      (res) => {
        clearTimeout(connectTimer);
        const code = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
          res.resume();
          signal?.removeEventListener('abort', onAbort);
          if (redirectsLeft <= 0) return doneErr(new Error('Too many redirects while downloading.'));
          const next = new URL(res.headers.location, urlStr).href;
          openStream(next, headers, signal, timeoutMs, redirectsLeft - 1).then(
            (r) => { if (!settled) { settled = true; resolve(r); } },
            doneErr,
          );
          return;
        }
        if (code < 200 || code >= 300) {
          res.resume();
          return doneErr(new Error(`Server returned HTTP ${code} for ${u.hostname}`));
        }
        if (!settled) {
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          resolve(res);
        }
      },
    );
    const onAbort = () => {
      req.destroy();
      doneErr(new Error('Download cancelled.'));
    };
    const connectTimer = setTimeout(() => {
      req.destroy();
      doneErr(new Error(`Connection to ${u.hostname} timed out.`));
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('error', (err) => doneErr(err instanceof Error ? err : new Error(String(err))));
  });
}

export async function fetchText(url: string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<string> {
  const res = await openStream(url, headers, signal, 20_000);
  const chunks: Buffer[] = [];
  for await (const ch of res) {
    if (signal?.aborted) throw new Error('Download cancelled.');
    chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function fetchJson<T = any>(url: string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
  const txt = await fetchText(url, { Accept: 'application/json', ...headers }, signal);
  return JSON.parse(txt) as T;
}

async function downloadFileOnce(opts: DownloadOptions): Promise<{ bytesWritten: number; sha256: string }> {
  mkdirSync(dirname(opts.destPath), { recursive: true });
  const partPath = `${opts.destPath}.${process.pid}.${Date.now()}.part`;
  const stallMs = opts.inactivityTimeoutMs ?? DEFAULT_STALL_MS;
  const cleanup = () => {
    try { if (existsSync(partPath)) unlinkSync(partPath); } catch { /* ignore */ }
  };

  try {
    const res = await openStream(opts.url, opts.headers || {}, opts.signal, stallMs);
    const totalBytes = Number(res.headers['content-length'] || 0);
    const hash = createHash('sha256');
    const out = createWriteStream(partPath);
    const gunzip = opts.gunzip ? createGunzip() : null;

    let loadedBytes = 0;
    let bytesWritten = 0;
    const t0 = Date.now();
    let lastEmit = 0;

    const emit = (force = false) => {
      const now = Date.now();
      if (!force && now - lastEmit < 120) return;
      lastEmit = now;
      const elapsedSec = Math.max(0.1, (now - t0) / 1000);
      const speedBps = Math.round(loadedBytes / elapsedSec);
      const pct = totalBytes > 0 ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100)) : -1;
      opts.onProgress?.({ loadedBytes, totalBytes, pct, speedBps });
    };

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let stallTimer: ReturnType<typeof setTimeout> | null = null;
      const clearStall = () => { if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; } };
      const resetStall = () => {
        clearStall();
        stallTimer = setTimeout(() => {
          fail(new Error('Download stalled (no data received). Retrying…'));
        }, stallMs);
      };

      const fail = (err: any) => {
        if (settled) return;
        settled = true;
        clearStall();
        opts.signal?.removeEventListener('abort', onAbort);
        res.destroy();
        gunzip?.destroy();
        out.destroy();
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      const onAbort = () => fail(new Error('Download cancelled.'));
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      resetStall();

      res.on('data', (chunk: Buffer) => {
        resetStall();
        loadedBytes += chunk.length;
        hash.update(chunk);
        emit(false);
      });
      res.on('aborted', () => fail(new Error('Connection dropped before download finished.')));
      res.on('error', fail);

      if (gunzip) {
        gunzip.on('data', (c: Buffer) => { bytesWritten += c.length; });
        gunzip.on('error', fail);
        res.pipe(gunzip).pipe(out);
      } else {
        res.on('data', (c: Buffer) => { bytesWritten += c.length; });
        res.pipe(out);
      }

      out.on('error', fail);
      out.on('finish', () => {
        clearStall();
        opts.signal?.removeEventListener('abort', onAbort);
        if (settled) return;
        if (!res.complete || (totalBytes > 0 && loadedBytes < totalBytes)) {
          settled = true;
          reject(new Error(`Download ended early (${loadedBytes} of ${totalBytes} bytes received).`));
          return;
        }
        settled = true;
        emit(true);
        resolve();
      });
    });

    const actualSha = hash.digest('hex');
    if (opts.expectedSha256 && actualSha.toLowerCase() !== opts.expectedSha256.toLowerCase()) {
      throw new Error(`Downloaded file checksum did not match (${actualSha.slice(0, 10)} != ${opts.expectedSha256.slice(0, 10)}).`);
    }

    if (opts.executable && process.platform !== 'win32') {
      chmodSync(partPath, 0o755);
    }
    renameSync(partPath, opts.destPath);
    return { bytesWritten, sha256: actualSha };
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * Streams a remote URL to `<destPath>.part`, checks optional SHA-256 (of the downloaded wire bytes),
 * guards against stalled or truncated connections with automatic retries, optionally gunzips on the fly,
 * emits throttled byte/speed progress, and atomically renames on success.
 */
export async function downloadFile(opts: DownloadOptions): Promise<{ bytesWritten: number; sha256: string }> {
  const maxAttempts = Math.max(1, opts.maxRetries ?? 3);
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await downloadFileOnce(opts);
    } catch (err) {
      lastErr = err;
      if (isCancelled(err, opts.signal) || !isRetryableError(err) || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * attempt));
      if (opts.signal?.aborted) throw new Error('Download cancelled.');
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr || 'Download failed.'));
}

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

export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal; redirect?: 'follow'; cache?: 'no-store' },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body: ReadableStream<Uint8Array> | null;
}>;

export interface DownloadOptions {
  url: string;
  destPath: string;
  expectedSha256?: string;
  gunzip?: boolean;
  executable?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Optional native Chromium/Electron fetch transport (e.g. `net.fetch`) for OS proxy & cert-store compatibility. */
  fetchImpl?: FetchLike;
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

async function renameWithWindowsRetry(src: string, dest: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    try {
      renameSync(src, dest);
      return;
    } catch (err: any) {
      const code = err?.code;
      if ((code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') && i < 4) {
        await new Promise((r) => setTimeout(r, 120 * (i + 1)));
        continue;
      }
      throw err;
    }
  }
}

async function downloadFileWithFetch(opts: DownloadOptions, fetchImpl: FetchLike): Promise<{ bytesWritten: number; sha256: string }> {
  mkdirSync(dirname(opts.destPath), { recursive: true });
  const partPath = `${opts.destPath}.${process.pid}.${Date.now()}.part`;
  const stallMs = opts.inactivityTimeoutMs ?? DEFAULT_STALL_MS;
  const cleanup = () => {
    try { if (existsSync(partPath)) unlinkSync(partPath); } catch { /* ignore */ }
  };

  const localAc = new AbortController();
  const onOuterAbort = () => localAc.abort();
  opts.signal?.addEventListener('abort', onOuterAbort, { once: true });
  if (opts.signal?.aborted) localAc.abort();

  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;
  const clearStall = () => { if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; } };
  const resetStall = () => {
    clearStall();
    stallTimer = setTimeout(() => {
      timedOut = true;
      localAc.abort();
    }, stallMs);
  };

  try {
    resetStall();
    const res = await fetchImpl(opts.url, {
      headers: { 'User-Agent': USER_AGENT, 'Cache-Control': 'no-cache', Pragma: 'no-cache', ...(opts.headers || {}) },
      signal: localAc.signal,
      redirect: 'follow',
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`Server returned HTTP ${res.status}`);
    }
    if (!res.body) {
      throw new Error('Download response had no body stream.');
    }

    const totalBytes = Number(res.headers.get('content-length') || 0);
    const hash = createHash('sha256');
    const out = createWriteStream(partPath);
    const gunzip = opts.gunzip ? createGunzip() : null;
    const writeTarget: NodeJS.WritableStream = gunzip || out;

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

    const outDone = new Promise<void>((resolveOut, rejectOut) => {
      out.on('error', rejectOut);
      if (gunzip) {
        gunzip.on('data', (c: Buffer) => { bytesWritten += c.length; });
        gunzip.on('error', rejectOut);
        gunzip.pipe(out);
      }
      // Wait for 'close' (not just 'finish') so Windows NTFS releases the file handle before renameSync!
      out.on('close', () => resolveOut());
    });

    const reader = res.body.getReader();
    try {
      while (true) {
        resetStall();
        const { done, value } = await reader.read();
        if (done) break;
        if (opts.signal?.aborted) throw new Error('Download cancelled.');
        if (value && value.byteLength > 0) {
          const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
          loadedBytes += buf.length;
          if (!gunzip) bytesWritten += buf.length;
          hash.update(buf);
          emit(false);
          if (!writeTarget.write(buf)) {
            await new Promise<void>((resDrain, rejDrain) => {
              writeTarget.once('drain', resDrain);
              writeTarget.once('error', rejDrain);
            });
          }
        }
      }
    } catch (readErr) {
      try { await reader.cancel(); } catch { /* ignore */ }
      gunzip?.destroy();
      out.destroy();
      await outDone.catch(() => {});
      if (timedOut) throw new Error('Download stalled (no data received). Retrying…');
      if (opts.signal?.aborted) throw new Error('Download cancelled.');
      throw readErr;
    }

    clearStall();
    writeTarget.end();
    await outDone;

    if (totalBytes > 0 && loadedBytes < totalBytes) {
      throw new Error(`Download ended early (${loadedBytes} of ${totalBytes} bytes received).`);
    }
    emit(true);

    const actualSha = hash.digest('hex');
    if (opts.expectedSha256 && actualSha.toLowerCase() !== opts.expectedSha256.toLowerCase()) {
      throw new Error(`Downloaded file checksum did not match (${actualSha.slice(0, 10)} != ${opts.expectedSha256.slice(0, 10)}).`);
    }
    if (opts.executable && process.platform !== 'win32') {
      chmodSync(partPath, 0o755);
    }
    await renameWithWindowsRetry(partPath, opts.destPath);
    return { bytesWritten, sha256: actualSha };
  } catch (err) {
    cleanup();
    if (timedOut && !opts.signal?.aborted) {
      throw new Error('Download stalled (no data received). Retrying…');
    }
    if (opts.signal?.aborted) {
      throw new Error('Download cancelled.');
    }
    throw err;
  } finally {
    clearStall();
    opts.signal?.removeEventListener('abort', onOuterAbort);
  }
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
      let finishOk = false;
      out.on('finish', () => {
        clearStall();
        if (settled) return;
        if (!res.complete || (totalBytes > 0 && loadedBytes < totalBytes)) {
          fail(new Error(`Download ended early (${loadedBytes} of ${totalBytes} bytes received).`));
          return;
        }
        finishOk = true;
      });
      // Wait for 'close' so Windows NTFS fully releases the file descriptor before renameSync!
      out.on('close', () => {
        clearStall();
        opts.signal?.removeEventListener('abort', onAbort);
        if (settled) return;
        if (!finishOk) {
          settled = true;
          reject(new Error(`Download closed early (${loadedBytes} of ${totalBytes} bytes received).`));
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
    await renameWithWindowsRetry(partPath, opts.destPath);
    return { bytesWritten, sha256: actualSha };
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * Streams a remote URL to `<destPath>.part`, checks optional SHA-256 (of the downloaded wire bytes),
 * guards against stalled or truncated connections with automatic retries, optionally gunzips on the fly,
 * emits throttled byte/speed progress, waits for OS descriptor close, and atomically renames on success.
 */
export async function downloadFile(opts: DownloadOptions): Promise<{ bytesWritten: number; sha256: string }> {
  const maxAttempts = Math.max(1, opts.maxRetries ?? 3);
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      // When native Chromium/Electron fetchImpl is provided, try it first (inherits OS proxy & certs),
      // falling back to Node https.get on final retry if needed!
      if (opts.fetchImpl && attempt < maxAttempts) {
        return await downloadFileWithFetch(opts, opts.fetchImpl);
      }
      if (opts.fetchImpl && maxAttempts === 1) {
        return await downloadFileWithFetch(opts, opts.fetchImpl);
      }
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

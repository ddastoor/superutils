// Atomic HTTP/HTTPS file downloader with redirects, live byte/speed progress, SHA-256 verification,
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
  onProgress?: (p: DownloadProgress) => void;
}

const USER_AGENT = 'ProgramBuilderDesktop/1.0 (+https://github.com/ddastoor/superutils)';

function openStream(urlStr: string, headers: Record<string, string>, signal?: AbortSignal, redirectsLeft = 8): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Download cancelled.'));
    const u = new URL(urlStr);
    const mod = u.protocol === 'http:' ? http : https;
    const req = mod.get(
      {
        hostname: u.hostname,
        port: u.port || undefined,
        path: `${u.pathname}${u.search}`,
        headers: { 'User-Agent': USER_AGENT, ...headers },
      },
      (res) => {
        const code = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) return reject(new Error('Too many redirects while downloading.'));
          const next = new URL(res.headers.location, urlStr).href;
          openStream(next, headers, signal, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        if (code < 200 || code >= 300) {
          res.resume();
          return reject(new Error(`Server returned HTTP ${code} for ${u.hostname}`));
        }
        resolve(res);
      },
    );
    const onAbort = () => {
      req.destroy(new Error('Download cancelled.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('close', () => signal?.removeEventListener('abort', onAbort));
    req.on('error', reject);
  });
}

export async function fetchText(url: string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<string> {
  const res = await openStream(url, headers, signal);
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

/**
 * Streams a remote URL to `<destPath>.part`, checks optional SHA-256 (of the downloaded wire bytes),
 * optionally gunzips on the fly, emits throttled byte/speed progress, and atomically renames on success.
 */
export async function downloadFile(opts: DownloadOptions): Promise<{ bytesWritten: number; sha256: string }> {
  mkdirSync(dirname(opts.destPath), { recursive: true });
  const partPath = `${opts.destPath}.${process.pid}.${Date.now()}.part`;
  const cleanup = () => {
    try { if (existsSync(partPath)) unlinkSync(partPath); } catch { /* ignore */ }
  };

  try {
    const res = await openStream(opts.url, opts.headers || {}, opts.signal);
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
      const fail = (err: any) => {
        if (settled) return;
        settled = true;
        res.destroy();
        gunzip?.destroy();
        out.destroy();
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      const onAbort = () => fail(new Error('Download cancelled.'));
      opts.signal?.addEventListener('abort', onAbort, { once: true });

      res.on('data', (chunk: Buffer) => {
        loadedBytes += chunk.length;
        hash.update(chunk);
        emit(false);
      });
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
        opts.signal?.removeEventListener('abort', onAbort);
        if (settled) return;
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

// Wrapper for shamir.wasm (wasm/shamir): constant-time GF(256) Shamir's Secret Sharing (AES polynomial 0x11B)
// with SHA-256-64 authenticated integrity verification and WASI CSPRNG (crypto.getRandomValues).
// `bindShamir(inst)` is environment-neutral so Node unit tests use it directly.
import { instantiateWasi, memIO, type WasiInstance } from './wasi';
import wasmUrl from './bin/shamir.wasm?url';
import { lazyEngine } from '../lifecycle';

export interface RawShare {
  index: number; // 1..255
  bytes: Uint8Array;
}

export function bindShamir(x: WasiInstance) {
  const e = x.exports;
  const io = memIO(x, 'sh_alloc', 'sh_free');

  return {
    random(n: number): Uint8Array {
      const p = io.alloc(n);
      try { e.sh_random(p, n); return io.get(p, n); } finally { e.sh_zero(p, n); io.free(p); }
    },
    sha256(data: Uint8Array): Uint8Array {
      const dp = data.length ? io.put(data) : io.alloc(1);
      const out = io.alloc(32);
      try { e.sh_sha256(dp, data.length, out); return io.get(out, 32); } finally { io.free(dp); io.free(out); }
    },
    /** Split `secret` (1..65536 bytes) into `n` shares where any `k` recover it (2 <= k <= n <= 255). */
    split(secret: Uint8Array, n: number, k: number, coeffsOverride?: Uint8Array): RawShare[] {
      if (secret.length === 0 || secret.length > 65536) throw new Error('Secret must be 1 to 65,536 bytes.');
      if (!Number.isInteger(k) || !Number.isInteger(n) || k < 2 || n < k || n > 255) throw new Error('Need 2 ≤ K ≤ N ≤ 255.');
      const plen = secret.length + 8;
      if (coeffsOverride && coeffsOverride.length !== plen * (k - 1)) throw new Error('Coefficient override length mismatch.');
      const sp = io.put(secret);
      const cp = coeffsOverride ? io.put(coeffsOverride) : 0;
      const out = io.alloc(n * plen);
      try {
        const rc = e.sh_split(sp, secret.length, n, k, out, cp) as number;
        if (rc !== plen) throw new Error('Shamir split failed.');
        const res: RawShare[] = [];
        for (let i = 0; i < n; i++) res.push({ index: i + 1, bytes: io.get(out + i * plen, plen) });
        return res;
      } finally {
        e.sh_zero(sp, secret.length); io.free(sp);
        if (cp) { e.sh_zero(cp, coeffsOverride!.length); io.free(cp); }
        e.sh_zero(out, n * plen); io.free(out);
      }
    },
    /** Reconstruct secret from `shares` (>= 2 distinct indices, matching length). Verifies SHA-256-64 integrity tag. */
    combine(shares: RawShare[]): Uint8Array {
      const count = shares.length;
      if (count < 2 || count > 255) throw new Error('Provide between 2 and 255 shares.');
      const plen = shares[0].bytes.length;
      if (plen <= 8 || shares.some((s) => s.bytes.length !== plen)) {
        throw new Error('Shares have mismatched lengths — they do not belong to the same split.');
      }
      const xs = new Uint8Array(count);
      const flat = new Uint8Array(count * plen);
      for (let i = 0; i < count; i++) {
        xs[i] = shares[i].index;
        flat.set(shares[i].bytes, i * plen);
      }
      const xp = io.put(xs);
      const fp = io.put(flat);
      const out = io.alloc(plen - 8);
      try {
        const rc = e.sh_combine(xp, fp, count, plen, out) as number;
        if (rc === -1) throw new Error('Invalid or duplicate share numbers — each share must have a unique index (1–255).');
        if (rc === -2) throw new Error('Integrity check failed — shares are incomplete (fewer than K), corrupted, or from different splits.');
        if (rc < 0) throw new Error('Shamir recovery failed.');
        return io.get(out, rc);
      } finally {
        e.sh_zero(xp, count); io.free(xp);
        e.sh_zero(fp, count * plen); io.free(fp);
        e.sh_zero(out, plen - 8); io.free(out);
      }
    },
  };
}

export type ShamirEngine = ReturnType<typeof bindShamir>;
export const shamir = lazyEngine('shamir', () => instantiateWasi(wasmUrl).then(bindShamir));

// Wrapper for kdbx.wasm (wasm/kdbx): supplementary WASM crypto for KeePass Vault Viewer (#68) —
// AES-256-ECB / multi-round AES-KDF, Salsa20/20 stream cipher, and Twofish-256-CBC.
// `bindKdbxCrypto(inst)` is environment-neutral so Node unit tests use it directly.
import { instantiateWasi, memIO, type WasiInstance } from './wasi';
import wasmUrl from './bin/kdbx.wasm?url';
import { lazyEngine } from '../lifecycle';

export function bindKdbxCrypto(x: WasiInstance) {
  const e = x.exports;
  const io = memIO(x, 'kb_alloc', 'kb_free');

  return {
    /** Single-block NIST FIPS 197 AES-256-ECB encryption (for test vector verification). */
    aes256Ecb(key32: Uint8Array, block16: Uint8Array): Uint8Array {
      if (key32.length !== 32 || block16.length !== 16) throw new Error('AES-256-ECB requires 32-byte key and 16-byte block.');
      const kp = io.put(key32), bp = io.put(block16), op = io.alloc(16);
      try {
        e.kb_aes256_ecb(kp, bp, op);
        return io.get(op, 16);
      } finally {
        e.kb_zero(kp, 32); io.free(kp);
        e.kb_zero(bp, 16); io.free(bp);
        e.kb_zero(op, 16); io.free(op);
      }
    },
    /** KDBX AES-KDF: apply `rounds` iterations of AES-256-ECB(seed32) to `key32` (returns 32-byte transformed key). */
    aesKdf(key32: Uint8Array, seed32: Uint8Array, rounds: bigint): Uint8Array {
      if (key32.length !== 32 || seed32.length !== 32) throw new Error('AES-KDF requires 32-byte key and 32-byte seed.');
      if (rounds < 1n) throw new Error('AES-KDF rounds must be >= 1.');
      const kp = io.put(key32), sp = io.put(seed32);
      const lo = Number(rounds & 0xffffffffn) >>> 0;
      const hi = Number((rounds >> 32n) & 0xffffffffn) >>> 0;
      try {
        e.kb_aes_kdf(kp, sp, lo, hi);
        return io.get(kp, 32);
      } finally {
        e.kb_zero(kp, 32); io.free(kp);
        e.kb_zero(sp, 32); io.free(sp);
      }
    },
    /** DJB Salsa20/20 XOR with 32-byte key, 8-byte nonce, and 64-bit block counter. */
    salsa20Xor(key32: Uint8Array, nonce8: Uint8Array, data: Uint8Array, blockCounter = 0n): Uint8Array {
      if (key32.length !== 32 || nonce8.length !== 8) throw new Error('Salsa20 requires 32-byte key and 8-byte nonce.');
      if (!data.length) return new Uint8Array(0);
      const kp = io.put(key32), np = io.put(nonce8), ip = io.put(data), op = io.alloc(data.length);
      const lo = Number(blockCounter & 0xffffffffn) >>> 0;
      const hi = Number((blockCounter >> 32n) & 0xffffffffn) >>> 0;
      try {
        e.kb_salsa20_xor(kp, np, lo, hi, ip, op, data.length);
        return io.get(op, data.length);
      } finally {
        e.kb_zero(kp, 32); io.free(kp);
        e.kb_zero(np, 8); io.free(np);
        e.kb_zero(ip, data.length); io.free(ip);
        e.kb_zero(op, data.length); io.free(op);
      }
    },
    /** Schneier Twofish-256-CBC encrypt (input length must be a non-zero multiple of 16). */
    twofishCbcEncrypt(key32: Uint8Array, iv16: Uint8Array, data: Uint8Array): Uint8Array {
      if (key32.length !== 32 || iv16.length !== 16) throw new Error('Twofish-256-CBC requires 32-byte key and 16-byte IV.');
      if (data.length === 0 || (data.length & 15) !== 0) throw new Error('Twofish-256-CBC input must be a multiple of 16 bytes.');
      const kp = io.put(key32), vp = io.put(iv16), ip = io.put(data), op = io.alloc(data.length);
      try {
        const rc = e.kb_twofish_cbc_encrypt(kp, vp, ip, op, data.length) as number;
        if (rc < 0) throw new Error('Twofish-256-CBC encryption failed.');
        return io.get(op, data.length);
      } finally {
        e.kb_zero(kp, 32); io.free(kp);
        e.kb_zero(vp, 16); io.free(vp);
        e.kb_zero(ip, data.length); io.free(ip);
        e.kb_zero(op, data.length); io.free(op);
      }
    },
    /** Schneier Twofish-256-CBC decrypt (input length must be a non-zero multiple of 16). */
    twofishCbcDecrypt(key32: Uint8Array, iv16: Uint8Array, data: Uint8Array): Uint8Array {
      if (key32.length !== 32 || iv16.length !== 16) throw new Error('Twofish-256-CBC requires 32-byte key and 16-byte IV.');
      if (data.length === 0 || (data.length & 15) !== 0) throw new Error('Twofish-256-CBC ciphertext must be a multiple of 16 bytes.');
      const kp = io.put(key32), vp = io.put(iv16), ip = io.put(data), op = io.alloc(data.length);
      try {
        const rc = e.kb_twofish_cbc_decrypt(kp, vp, ip, op, data.length) as number;
        if (rc < 0) throw new Error('Twofish-256-CBC decryption failed.');
        return io.get(op, data.length);
      } finally {
        e.kb_zero(kp, 32); io.free(kp);
        e.kb_zero(vp, 16); io.free(vp);
        e.kb_zero(ip, data.length); io.free(ip);
        e.kb_zero(op, data.length); io.free(op);
      }
    },
  };
}

export type KdbxCrypto = ReturnType<typeof bindKdbxCrypto>;
export const kdbxCrypto = lazyEngine('kdbx', () => instantiateWasi(wasmUrl).then(bindKdbxCrypto));

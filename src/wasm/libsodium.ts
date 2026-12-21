// libsodium.js (the "sumo" build of libsodium-wrappers, by libsodium's author): libsodium 1.0.22 compiled to
// WebAssembly, the bytes embedded in the module — nothing is fetched. Used for Argon2id and the XChaCha20-Poly1305
// secretstream of the USODIUM1 format (Sodium Encrypt, Encrypted Share Link; bound to the shape of our crypto.wasm
// wrapper, so the format code (src/lib/usodium.ts) runs on either — docs/WASM-AUDIT.md, tab 101) and for
// randombytes_uniform in the Password and Passphrase Generators (tabs 104, 105).
import { lazyEngine } from '../lifecycle';

/** What the USODIUM1 format needs of libsodium. */
export interface StreamCrypto {
  version: string;
  random(n: number): Uint8Array;
  /** randombytes_uniform: an unbiased integer 0 … upper − 1 (upper ≤ 2^32). */
  uniform(upper: number): number;
  /** Argon2id v1.3: a key of `outLen` bytes. */
  pwhash(password: Uint8Array, salt: Uint8Array, ops: number, memKiB: number, outLen?: number): Uint8Array;
  pushStream(key: Uint8Array): { header: Uint8Array; push(m: Uint8Array, final: boolean): Uint8Array; dispose(): void };
  pullStream(key: Uint8Array, header: Uint8Array): { pull(c: Uint8Array): { m: Uint8Array; final: boolean } | null; dispose(): void };
  /** RFC 7748 / WireGuard X25519: derive the 32-byte Curve25519 public key from a 32-byte private key. */
  x25519PublicKey(priv: Uint8Array): Uint8Array;
  /** Generate a fresh clamped X25519 keypair (equivalent to `wg genkey | wg pubkey`). */
  x25519Keypair(): { privateKey: Uint8Array; publicKey: Uint8Array };
  /** RFC 7748 X25519 Diffie-Hellman shared secret (throws on low-order / all-zero result). */
  x25519Shared(priv: Uint8Array, pub: Uint8Array): Uint8Array;
  /** RFC 8439 IETF ChaCha20-Poly1305 AEAD encrypt (32-byte key, 12-byte nonce). */
  chacha20Poly1305Encrypt(key: Uint8Array, nonce12: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array | null): Uint8Array;
  /** RFC 8439 IETF ChaCha20-Poly1305 AEAD decrypt (returns null on authentication failure). */
  chacha20Poly1305Decrypt(key: Uint8Array, nonce12: Uint8Array, ciphertext: Uint8Array, aad?: Uint8Array | null): Uint8Array | null;
  /** RFC 8439 IETF ChaCha20 stream XOR (32-byte key, 12-byte nonce, initial 32-bit block counter). */
  chacha20IetfXor(key: Uint8Array, nonce12: Uint8Array, data: Uint8Array, ic?: number): Uint8Array;
  /** Constant-time byte array equality. */
  memcmp(a: Uint8Array, b: Uint8Array): boolean;
}

/** Binds a ready libsodium.js module (browser and Node tests). */
export function bindLibsodium(s: any): StreamCrypto {
  const TAG_FINAL = s.crypto_secretstream_xchacha20poly1305_TAG_FINAL, TAG_MESSAGE = s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE;
  return {
    version: s.sodium_version_string(),
    random: (n) => s.randombytes_buf(n),
    uniform: (upper) => s.randombytes_uniform(upper) >>> 0,
    pwhash: (pw, salt, ops, memKiB, outLen = 32) => s.crypto_pwhash(outLen, pw, salt, ops, memKiB * 1024, s.crypto_pwhash_ALG_ARGON2ID13),
    pushStream(key) {
      const { state, header } = s.crypto_secretstream_xchacha20poly1305_init_push(key);
      return { header, push: (m, final) => s.crypto_secretstream_xchacha20poly1305_push(state, m, null, final ? TAG_FINAL : TAG_MESSAGE), dispose() {} };
    },
    pullStream(key, header) {
      let state: unknown;
      try { state = s.crypto_secretstream_xchacha20poly1305_init_pull(header, key); } catch { throw new Error('Invalid header'); }
      return {
        pull(c) {
          let r: any;
          try { r = s.crypto_secretstream_xchacha20poly1305_pull(state, c, null); } catch { return null; } // a chunk that does not authenticate
          return r ? { m: r.message, final: r.tag === TAG_FINAL } : null;
        },
        dispose() {},
      };
    },
    x25519PublicKey(priv: Uint8Array): Uint8Array {
      if (priv.length !== 32) throw new Error('Curve25519 private key must be 32 bytes.');
      return s.crypto_scalarmult_base(priv);
    },
    x25519Keypair(): { privateKey: Uint8Array; publicKey: Uint8Array } {
      const privateKey: Uint8Array = s.randombytes_buf(32);
      // Standard WireGuard (wg genkey) Curve25519 scalar clamping
      privateKey[0] &= 248;
      privateKey[31] = (privateKey[31] & 127) | 64;
      const publicKey: Uint8Array = s.crypto_scalarmult_base(privateKey);
      return { privateKey, publicKey };
    },
    x25519Shared(priv: Uint8Array, pub: Uint8Array): Uint8Array {
      if (priv.length !== 32 || pub.length !== 32) throw new Error('X25519 keys must be 32 bytes.');
      return s.crypto_scalarmult(priv, pub);
    },
    chacha20Poly1305Encrypt(key: Uint8Array, nonce12: Uint8Array, plaintext: Uint8Array, aad: Uint8Array | null = null): Uint8Array {
      return s.crypto_aead_chacha20poly1305_ietf_encrypt(plaintext, aad, null, nonce12, key);
    },
    chacha20Poly1305Decrypt(key: Uint8Array, nonce12: Uint8Array, ciphertext: Uint8Array, aad: Uint8Array | null = null): Uint8Array | null {
      try { return s.crypto_aead_chacha20poly1305_ietf_decrypt(null, ciphertext, aad, nonce12, key); }
      catch { return null; }
    },
    chacha20IetfXor(key: Uint8Array, nonce12: Uint8Array, data: Uint8Array, ic = 0): Uint8Array {
      if (key.length !== 32 || nonce12.length !== 12) throw new Error('ChaCha20 IETF requires 32-byte key and 12-byte nonce.');
      if (!data.length) return new Uint8Array(0);
      return s.crypto_stream_chacha20_ietf_xor_ic(data, nonce12, ic >>> 0, key);
    },
    memcmp(a: Uint8Array, b: Uint8Array): boolean {
      if (a.length !== b.length) return false;
      return s.memcmp(a, b);
    },
  };
}

/** The engine, fetched on first use (by the crypto worker; and by the password tabs, which show passwords at open). */
export const libsodium = lazyEngine('libsodium', async () => {
  const m: any = await import('libsodium-wrappers-sumo');
  const s = m.default ?? m;
  await s.ready;
  return bindLibsodium(s);
});

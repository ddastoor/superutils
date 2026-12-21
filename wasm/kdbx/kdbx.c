// kdbx.c — Compact supplementary WebAssembly crypto primitives for KeePass Vault Viewer (#68):
//   1. NIST FIPS 197 AES-256-ECB + multi-round AES-KDF (for KDBX 3.1 & KDBX 4 AES-KDF vaults)
//   2. DJB Salsa20/20 stream cipher (for KDBX 3.1 protected XML field decryption)
//   3. Schneier Twofish-256 ECB/CBC (for KeePass / KeePassXC Twofish-256 encrypted vaults)
// All other KDBX primitives (Argon2d, Argon2id, SHA-256, SHA-512, HMAC-SHA256, HMAC-SHA512,
// ChaCha20 IETF, AES-256-CBC, GZip, TOTP) reuse existing site WASM engines (hash-wasm, libsodium,
// WebCrypto, fflate, keys.wasm).
// Compiled with Zig 0.17.1 to src/wasm/bin/kdbx.wasm (~8 KB).
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define API __attribute__((visibility("default")))

static void secure_zero(void *p, size_t n) {
  volatile uint8_t *b = (volatile uint8_t *)p;
  for (size_t i = 0; i < n; i++) b[i] = 0;
}

static inline uint32_t load_le32(const uint8_t *p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}
static inline void store_le32(uint8_t *p, uint32_t v) {
  p[0] = (uint8_t)(v & 0xff); p[1] = (uint8_t)((v >> 8) & 0xff);
  p[2] = (uint8_t)((v >> 16) & 0xff); p[3] = (uint8_t)((v >> 24) & 0xff);
}
static inline uint32_t rotl32(uint32_t x, int n) { return (x << n) | (x >> (32 - n)); }
static inline uint32_t rotr32(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }

API void *kb_alloc(uint32_t n) { return malloc(n ? n : 1); }
API void kb_free(void *p) { free(p); }
API void kb_zero(void *p, uint32_t n) { secure_zero(p, n); }

// ============================================================================
// 1. NIST FIPS 197 AES-256-ECB + AES-KDF rounds
// ============================================================================

static const uint8_t AES_SBOX[256] = {
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16
};

static inline uint8_t xtime(uint8_t x) { return (uint8_t)((x << 1) ^ ((x & 0x80) ? 0x1b : 0)); }

static void aes256_expand_key(const uint8_t key[32], uint8_t rk[240]) {
  static const uint8_t rcon[8] = { 0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40 };
  memcpy(rk, key, 32);
  uint32_t i = 8;
  uint8_t t[4];
  while (i < 60) {
    memcpy(t, rk + (i - 1) * 4, 4);
    if ((i & 7) == 0) {
      uint8_t tmp = t[0];
      t[0] = AES_SBOX[t[1]] ^ rcon[i >> 3];
      t[1] = AES_SBOX[t[2]];
      t[2] = AES_SBOX[t[3]];
      t[3] = AES_SBOX[tmp];
    } else if ((i & 7) == 4) {
      t[0] = AES_SBOX[t[0]]; t[1] = AES_SBOX[t[1]];
      t[2] = AES_SBOX[t[2]]; t[3] = AES_SBOX[t[3]];
    }
    for (int j = 0; j < 4; j++) rk[i * 4 + j] = rk[(i - 8) * 4 + j] ^ t[j];
    i++;
  }
}

static void aes256_enc_block(const uint8_t rk[240], uint8_t s[16]) {
  for (int i = 0; i < 16; i++) s[i] ^= rk[i];
  for (int r = 1; r <= 14; r++) {
    uint8_t t[16];
    // SubBytes + ShiftRows
    t[0]  = AES_SBOX[s[0]];  t[1]  = AES_SBOX[s[5]];  t[2]  = AES_SBOX[s[10]]; t[3]  = AES_SBOX[s[15]];
    t[4]  = AES_SBOX[s[4]];  t[5]  = AES_SBOX[s[9]];  t[6]  = AES_SBOX[s[14]]; t[7]  = AES_SBOX[s[3]];
    t[8]  = AES_SBOX[s[8]];  t[9]  = AES_SBOX[s[13]]; t[10] = AES_SBOX[s[2]];  t[11] = AES_SBOX[s[7]];
    t[12] = AES_SBOX[s[12]]; t[13] = AES_SBOX[s[1]];  t[14] = AES_SBOX[s[6]];  t[15] = AES_SBOX[s[11]];

    const uint8_t *k = rk + r * 16;
    if (r < 14) {
      // MixColumns + AddRoundKey
      for (int c = 0; c < 4; c++) {
        uint8_t a0 = t[c * 4], a1 = t[c * 4 + 1], a2 = t[c * 4 + 2], a3 = t[c * 4 + 3];
        uint8_t all = a0 ^ a1 ^ a2 ^ a3;
        s[c * 4]     = a0 ^ all ^ xtime(a0 ^ a1) ^ k[c * 4];
        s[c * 4 + 1] = a1 ^ all ^ xtime(a1 ^ a2) ^ k[c * 4 + 1];
        s[c * 4 + 2] = a2 ^ all ^ xtime(a2 ^ a3) ^ k[c * 4 + 2];
        s[c * 4 + 3] = a3 ^ all ^ xtime(a3 ^ a0) ^ k[c * 4 + 3];
      }
    } else {
      for (int i = 0; i < 16; i++) s[i] = t[i] ^ k[i];
    }
  }
}

API void kb_aes256_ecb(const uint8_t *key32, const uint8_t *in16, uint8_t *out16) {
  uint8_t rk[240];
  aes256_expand_key(key32, rk);
  memcpy(out16, in16, 16);
  aes256_enc_block(rk, out16);
  secure_zero(rk, sizeof(rk));
}

API void kb_aes_kdf(uint8_t *key32, const uint8_t *seed32, uint32_t rounds_lo, uint32_t rounds_hi) {
  uint64_t rounds = ((uint64_t)rounds_hi << 32) | (uint64_t)rounds_lo;
  uint8_t rk[240];
  aes256_expand_key(seed32, rk);
  for (uint64_t i = 0; i < rounds; i++) {
    aes256_enc_block(rk, key32);
    aes256_enc_block(rk, key32 + 16);
  }
  secure_zero(rk, sizeof(rk));
}

// ============================================================================
// 2. DJB Salsa20/20 stream cipher
// ============================================================================

static void salsa20_block(const uint32_t in[16], uint8_t out[64]) {
  uint32_t x[16];
  memcpy(x, in, 64);
  for (int i = 0; i < 10; i++) {
    // Column round
    x[4]  ^= rotl32(x[0]  + x[12], 7);  x[8]  ^= rotl32(x[4]  + x[0],  9);
    x[12] ^= rotl32(x[8]  + x[4],  13); x[0]  ^= rotl32(x[12] + x[8],  18);
    x[9]  ^= rotl32(x[5]  + x[1],  7);  x[13] ^= rotl32(x[9]  + x[5],  9);
    x[1]  ^= rotl32(x[13] + x[9],  13); x[5]  ^= rotl32(x[1]  + x[13], 18);
    x[14] ^= rotl32(x[10] + x[6],  7);  x[2]  ^= rotl32(x[14] + x[10], 9);
    x[6]  ^= rotl32(x[2]  + x[14], 13); x[10] ^= rotl32(x[6]  + x[2],  18);
    x[3]  ^= rotl32(x[15] + x[11], 7);  x[7]  ^= rotl32(x[3]  + x[15], 9);
    x[11] ^= rotl32(x[7]  + x[3],  13); x[15] ^= rotl32(x[11] + x[7],  18);
    // Row round
    x[1]  ^= rotl32(x[0]  + x[3],  7);  x[2]  ^= rotl32(x[1]  + x[0],  9);
    x[3]  ^= rotl32(x[2]  + x[1],  13); x[0]  ^= rotl32(x[3]  + x[2],  18);
    x[6]  ^= rotl32(x[5]  + x[4],  7);  x[7]  ^= rotl32(x[6]  + x[5],  9);
    x[4]  ^= rotl32(x[7]  + x[6],  13); x[5]  ^= rotl32(x[4]  + x[7],  18);
    x[11] ^= rotl32(x[10] + x[9],  7);  x[8]  ^= rotl32(x[11] + x[10], 9);
    x[9]  ^= rotl32(x[8]  + x[11], 13); x[10] ^= rotl32(x[9]  + x[8],  18);
    x[12] ^= rotl32(x[15] + x[14], 7);  x[13] ^= rotl32(x[12] + x[15], 9);
    x[14] ^= rotl32(x[13] + x[12], 13); x[15] ^= rotl32(x[14] + x[13], 18);
  }
  for (int i = 0; i < 16; i++) store_le32(out + i * 4, x[i] + in[i]);
  secure_zero(x, sizeof(x));
}

API void kb_salsa20_xor(
  const uint8_t *key32, const uint8_t *nonce8,
  uint32_t ctr_lo, uint32_t ctr_hi,
  const uint8_t *in, uint8_t *out, uint32_t len
) {
  uint32_t st[16];
  st[0]  = 0x61707865u; // "expa"
  st[1]  = load_le32(key32 + 0);
  st[2]  = load_le32(key32 + 4);
  st[3]  = load_le32(key32 + 8);
  st[4]  = load_le32(key32 + 12);
  st[5]  = 0x3320646eu; // "nd 3"
  st[6]  = load_le32(nonce8 + 0);
  st[7]  = load_le32(nonce8 + 4);
  st[8]  = ctr_lo;
  st[9]  = ctr_hi;
  st[10] = 0x79622d32u; // "2-by"
  st[11] = load_le32(key32 + 16);
  st[12] = load_le32(key32 + 20);
  st[13] = load_le32(key32 + 24);
  st[14] = load_le32(key32 + 28);
  st[15] = 0x6b206574u; // "te k"

  uint8_t ks[64];
  uint32_t off = 0;
  while (off < len) {
    salsa20_block(st, ks);
    uint32_t take = len - off;
    if (take > 64) take = 64;
    for (uint32_t i = 0; i < take; i++) out[off + i] = in[off + i] ^ ks[i];
    off += take;
    if (++st[8] == 0) st[9]++;
  }
  secure_zero(st, sizeof(st));
  secure_zero(ks, sizeof(ks));
}

// ============================================================================
// 3. Schneier Twofish-256 (ECB & CBC encrypt/decrypt)
// ============================================================================

static const uint8_t TF_Q0[256] = {
  0xa9,0x67,0xb3,0xe8,0x04,0xfd,0xa3,0x76,0x9a,0x92,0x80,0x78,0xe4,0xdd,0xd1,0x38,
  0x0d,0xc6,0x35,0x98,0x18,0xf7,0xec,0x6c,0x43,0x75,0x37,0x26,0xfa,0x13,0x94,0x48,
  0xf2,0xd0,0x8b,0x30,0x84,0x54,0xdf,0x23,0x19,0x5b,0x3d,0x59,0xf3,0xae,0xa2,0x82,
  0x63,0x01,0x83,0x2e,0xd9,0x51,0x9b,0x7c,0xa6,0xeb,0xa5,0xbe,0x16,0x0c,0xe3,0x61,
  0xc0,0x8c,0x3a,0xf5,0x73,0x2c,0x25,0x0b,0xbb,0x4e,0x89,0x6b,0x53,0x6a,0xb4,0xf1,
  0xe1,0xe6,0xbd,0x45,0xe2,0xf4,0xb6,0x66,0xcc,0x95,0x03,0x56,0xd4,0x1c,0x1e,0xd7,
  0xfb,0xc3,0x8e,0xb5,0xe9,0xcf,0xbf,0xba,0xea,0x77,0x39,0xaf,0x33,0xc9,0x62,0x71,
  0x81,0x79,0x09,0xad,0x24,0xcd,0xf9,0xd8,0xe5,0xc5,0xb9,0x4d,0x44,0x08,0x86,0xe7,
  0xa1,0x1d,0xaa,0xed,0x06,0x70,0xb2,0xd2,0x41,0x7b,0xa0,0x11,0x31,0xc2,0x27,0x90,
  0x20,0xf6,0x60,0xff,0x96,0x5c,0xb1,0xab,0x9e,0x9c,0x52,0x1b,0x5f,0x93,0x0a,0xef,
  0x91,0x85,0x49,0xee,0x2d,0x4f,0x8f,0x3b,0x47,0x87,0x6d,0x46,0xd6,0x3e,0x69,0x64,
  0x2a,0xce,0xcb,0x2f,0xfc,0x97,0x05,0x7a,0xac,0x7f,0xd5,0x1a,0x4b,0x0e,0xa7,0x5a,
  0x28,0x14,0x3f,0x29,0x88,0x3c,0x4c,0x02,0xb8,0xda,0xb0,0x17,0x55,0x1f,0x8a,0x7d,
  0x57,0xc7,0x8d,0x74,0xb7,0xc4,0x9f,0x72,0x7e,0x15,0x22,0x12,0x58,0x07,0x99,0x34,
  0x6e,0x50,0xde,0x68,0x65,0xbc,0xdb,0xf8,0xc8,0xa8,0x2b,0x40,0xdc,0xfe,0x32,0xa4,
  0xca,0x10,0x21,0xf0,0xd3,0x5d,0x0f,0x00,0x6f,0x9d,0x36,0x42,0x4a,0x5e,0xc1,0xe0
};

static const uint8_t TF_Q1[256] = {
  0x75,0xf3,0xc6,0xf4,0xdb,0x7b,0xfb,0xc8,0x4a,0xd3,0xe6,0x6b,0x45,0x7d,0xe8,0x4b,
  0xd6,0x32,0xd8,0xfd,0x37,0x71,0xf1,0xe1,0x30,0x0f,0xf8,0x1b,0x87,0xfa,0x06,0x3f,
  0x5e,0xba,0xae,0x5b,0x8a,0x00,0xbc,0x9d,0x6d,0xc1,0xb1,0x0e,0x80,0x5d,0xd2,0xd5,
  0xa0,0x84,0x07,0x14,0xb5,0x90,0x2c,0xa3,0xb2,0x73,0x4c,0x54,0x92,0x74,0x36,0x51,
  0x38,0xb0,0xbd,0x5a,0xfc,0x60,0x62,0x96,0x6c,0x42,0xf7,0x10,0x7c,0x28,0x27,0x8c,
  0x13,0x95,0x9c,0xc7,0x24,0x46,0x3b,0x70,0xca,0xe3,0x85,0xcb,0x11,0xd0,0x93,0xb8,
  0xa6,0x83,0x20,0xff,0x9f,0x77,0xc3,0xcc,0x03,0x6f,0x08,0xbf,0x40,0xe7,0x2b,0xe2,
  0x79,0x0c,0xaa,0x82,0x41,0x3a,0xea,0xb9,0xe4,0x9a,0xa4,0x97,0x7e,0xda,0x7a,0x17,
  0x66,0x94,0xa1,0x1d,0x3d,0xf0,0xde,0xb3,0x0b,0x72,0xa7,0x1c,0xef,0xd1,0x53,0x3e,
  0x8f,0x33,0x26,0x5f,0xec,0x76,0x2a,0x49,0x81,0x88,0xee,0x21,0xc4,0x1a,0xeb,0xd9,
  0xc5,0x39,0x99,0xcd,0xad,0x31,0x8b,0x01,0x18,0x23,0xdd,0x1f,0x4e,0x2d,0xf9,0x48,
  0x4f,0xf2,0x65,0x8e,0x78,0x5c,0x58,0x19,0x8d,0xe5,0x98,0x57,0x67,0x7f,0x05,0x64,
  0xaf,0x63,0xb6,0xfe,0xf5,0xb7,0x3c,0xa5,0xce,0xe9,0x68,0x44,0xe0,0x4d,0x43,0x69,
  0x29,0x2e,0xac,0x15,0x59,0xa8,0x0a,0x9e,0x6e,0x47,0xdf,0x34,0x35,0x6a,0xcf,0xdc,
  0x22,0xc9,0xc0,0x9b,0x89,0xd4,0xed,0xab,0x12,0xa2,0x0d,0x52,0xbb,0x02,0x2f,0xa9,
  0xd7,0x61,0x1e,0xb4,0x50,0x04,0xf6,0xc2,0x16,0x25,0x86,0x56,0x55,0x09,0xbe,0x91
};

static uint8_t gf_mul(uint8_t a, uint8_t b, uint16_t poly) {
  uint8_t r = 0;
  for (int i = 0; i < 8; i++) {
    if (b & 1) r ^= a;
    int hi = a & 0x80;
    a <<= 1;
    if (hi) a ^= (uint8_t)(poly & 0xff);
    b >>= 1;
  }
  return r;
}

static uint32_t tf_mds_mul(uint8_t y0, uint8_t y1, uint8_t y2, uint8_t y3) {
  static const uint8_t M[4][4] = {
    { 0x01, 0xef, 0x5b, 0x5b },
    { 0x5b, 0xef, 0xef, 0x01 },
    { 0xef, 0x5b, 0x01, 0xef },
    { 0xef, 0x01, 0xef, 0x5b }
  };
  uint8_t y[4] = { y0, y1, y2, y3 }, z[4];
  for (int r = 0; r < 4; r++) {
    z[r] = gf_mul(M[r][0], y[0], 0x169) ^ gf_mul(M[r][1], y[1], 0x169)
         ^ gf_mul(M[r][2], y[2], 0x169) ^ gf_mul(M[r][3], y[3], 0x169);
  }
  return (uint32_t)z[0] | ((uint32_t)z[1] << 8) | ((uint32_t)z[2] << 16) | ((uint32_t)z[3] << 24);
}

static uint32_t tf_rs_mul(const uint8_t m[8]) {
  static const uint8_t RS[4][8] = {
    { 0x01, 0xa4, 0x55, 0x87, 0x5a, 0x58, 0xdb, 0x9e },
    { 0xa4, 0x56, 0x82, 0xf3, 0x1e, 0xc6, 0x68, 0xe5 },
    { 0x02, 0xa1, 0xfc, 0xc1, 0x47, 0xae, 0x3d, 0x19 },
    { 0xa4, 0x55, 0x87, 0x5a, 0x58, 0xdb, 0x9e, 0x03 }
  };
  uint8_t s[4] = { 0, 0, 0, 0 };
  for (int r = 0; r < 4; r++) {
    uint8_t acc = 0;
    for (int c = 0; c < 8; c++) acc ^= gf_mul(RS[r][c], m[c], 0x14d);
    s[r] = acc;
  }
  return (uint32_t)s[0] | ((uint32_t)s[1] << 8) | ((uint32_t)s[2] << 16) | ((uint32_t)s[3] << 24);
}

static uint32_t tf_h256(uint32_t x, const uint32_t L[4]) {
  uint8_t b0 = (uint8_t)(x & 0xff), b1 = (uint8_t)((x >> 8) & 0xff),
          b2 = (uint8_t)((x >> 16) & 0xff), b3 = (uint8_t)((x >> 24) & 0xff);
  // k = 4 (256-bit key)
  b0 = TF_Q1[b0] ^ (uint8_t)(L[3] & 0xff);
  b1 = TF_Q0[b1] ^ (uint8_t)((L[3] >> 8) & 0xff);
  b2 = TF_Q0[b2] ^ (uint8_t)((L[3] >> 16) & 0xff);
  b3 = TF_Q1[b3] ^ (uint8_t)((L[3] >> 24) & 0xff);

  b0 = TF_Q1[b0] ^ (uint8_t)(L[2] & 0xff);
  b1 = TF_Q1[b1] ^ (uint8_t)((L[2] >> 8) & 0xff);
  b2 = TF_Q0[b2] ^ (uint8_t)((L[2] >> 16) & 0xff);
  b3 = TF_Q0[b3] ^ (uint8_t)((L[2] >> 24) & 0xff);

  b0 = TF_Q1[TF_Q0[TF_Q0[b0] ^ (uint8_t)(L[1] & 0xff)] ^ (uint8_t)(L[0] & 0xff)];
  b1 = TF_Q0[TF_Q0[TF_Q1[b1] ^ (uint8_t)((L[1] >> 8) & 0xff)] ^ (uint8_t)((L[0] >> 8) & 0xff)];
  b2 = TF_Q1[TF_Q1[TF_Q0[b2] ^ (uint8_t)((L[1] >> 16) & 0xff)] ^ (uint8_t)((L[0] >> 16) & 0xff)];
  b3 = TF_Q0[TF_Q1[TF_Q1[b3] ^ (uint8_t)((L[1] >> 24) & 0xff)] ^ (uint8_t)((L[0] >> 24) & 0xff)];
  return tf_mds_mul(b0, b1, b2, b3);
}

typedef struct {
  uint32_t K[40];
  uint32_t S[4]; // S[3], S[2], S[1], S[0] in reverse order per Twofish spec
} TwofishCtx;

static void tf_init256(TwofishCtx *ctx, const uint8_t key32[32]) {
  uint32_t Me[4], Mo[4];
  for (int i = 0; i < 4; i++) {
    Me[i] = load_le32(key32 + i * 8);
    Mo[i] = load_le32(key32 + i * 8 + 4);
    ctx->S[3 - i] = tf_rs_mul(key32 + i * 8);
  }
  const uint32_t rho = 0x01010101u;
  for (uint32_t i = 0; i < 20; i++) {
    uint32_t A = tf_h256(2u * i * rho, Me);
    uint32_t B = rotl32(tf_h256((2u * i + 1u) * rho, Mo), 8);
    ctx->K[2 * i]     = A + B;
    ctx->K[2 * i + 1] = rotl32(A + 2u * B, 9);
  }
  secure_zero(Me, sizeof(Me));
  secure_zero(Mo, sizeof(Mo));
}

static void tf_enc_block(const TwofishCtx *ctx, const uint8_t in[16], uint8_t out[16]) {
  uint32_t R0 = load_le32(in + 0)  ^ ctx->K[0];
  uint32_t R1 = load_le32(in + 4)  ^ ctx->K[1];
  uint32_t R2 = load_le32(in + 8)  ^ ctx->K[2];
  uint32_t R3 = load_le32(in + 12) ^ ctx->K[3];
  for (int r = 0; r < 16; r++) {
    uint32_t T0 = tf_h256(R0, ctx->S);
    uint32_t T1 = tf_h256(rotl32(R1, 8), ctx->S);
    uint32_t F0 = T0 + T1 + ctx->K[2 * r + 8];
    uint32_t F1 = T0 + 2u * T1 + ctx->K[2 * r + 9];
    uint32_t nR2 = rotr32(R2 ^ F0, 1);
    uint32_t nR3 = rotl32(R3, 1) ^ F1;
    R2 = R0; R3 = R1; R0 = nR2; R1 = nR3;
  }
  // Undo final swap + output whitening
  store_le32(out + 0,  R2 ^ ctx->K[4]);
  store_le32(out + 4,  R3 ^ ctx->K[5]);
  store_le32(out + 8,  R0 ^ ctx->K[6]);
  store_le32(out + 12, R1 ^ ctx->K[7]);
}

static void tf_dec_block(const TwofishCtx *ctx, const uint8_t in[16], uint8_t out[16]) {
  uint32_t R2 = load_le32(in + 0)  ^ ctx->K[4];
  uint32_t R3 = load_le32(in + 4)  ^ ctx->K[5];
  uint32_t R0 = load_le32(in + 8)  ^ ctx->K[6];
  uint32_t R1 = load_le32(in + 12) ^ ctx->K[7];
  for (int r = 15; r >= 0; r--) {
    uint32_t oR0 = R2, oR1 = R3;
    uint32_t T0 = tf_h256(oR0, ctx->S);
    uint32_t T1 = tf_h256(rotl32(oR1, 8), ctx->S);
    uint32_t F0 = T0 + T1 + ctx->K[2 * r + 8];
    uint32_t F1 = T0 + 2u * T1 + ctx->K[2 * r + 9];
    uint32_t oR2 = rotl32(R0, 1) ^ F0;
    uint32_t oR3 = rotr32(R1 ^ F1, 1);
    R0 = oR0; R1 = oR1; R2 = oR2; R3 = oR3;
  }
  store_le32(out + 0,  R0 ^ ctx->K[0]);
  store_le32(out + 4,  R1 ^ ctx->K[1]);
  store_le32(out + 8,  R2 ^ ctx->K[2]);
  store_le32(out + 12, R3 ^ ctx->K[3]);
}

API int32_t kb_twofish_cbc_encrypt(
  const uint8_t *key32, const uint8_t *iv16, const uint8_t *in, uint8_t *out, uint32_t len
) {
  if (len == 0 || (len & 15) != 0) return -1;
  TwofishCtx ctx;
  tf_init256(&ctx, key32);
  uint8_t prev[16], blk[16];
  memcpy(prev, iv16, 16);
  for (uint32_t o = 0; o < len; o += 16) {
    for (int i = 0; i < 16; i++) blk[i] = in[o + i] ^ prev[i];
    tf_enc_block(&ctx, blk, out + o);
    memcpy(prev, out + o, 16);
  }
  secure_zero(&ctx, sizeof(ctx));
  secure_zero(prev, sizeof(prev));
  secure_zero(blk, sizeof(blk));
  return (int32_t)len;
}

API int32_t kb_twofish_cbc_decrypt(
  const uint8_t *key32, const uint8_t *iv16, const uint8_t *in, uint8_t *out, uint32_t len
) {
  if (len == 0 || (len & 15) != 0) return -1;
  TwofishCtx ctx;
  tf_init256(&ctx, key32);
  uint8_t prev[16], cur[16], dec[16];
  memcpy(prev, iv16, 16);
  for (uint32_t o = 0; o < len; o += 16) {
    memcpy(cur, in + o, 16);
    tf_dec_block(&ctx, cur, dec);
    for (int i = 0; i < 16; i++) out[o + i] = dec[i] ^ prev[i];
    memcpy(prev, cur, 16);
  }
  secure_zero(&ctx, sizeof(ctx));
  secure_zero(prev, sizeof(prev));
  secure_zero(cur, sizeof(cur));
  secure_zero(dec, sizeof(dec));
  return (int32_t)len;
}

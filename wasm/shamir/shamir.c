/* shamir.c — Constant-time GF(256) Shamir's Secret Sharing (AES polynomial 0x11B) with SHA-256-64 authenticated
 * integrity verification for the Shamir Secret Split tab (potentials #9).
 *
 * - Field: GF(2^8) modulo x^8 + x^4 + x^3 + x + 1 (0x11B).
 * - Multiplication and inversion are strictly constant-time (no secret-dependent branches or table lookups).
 * - Random polynomial coefficients come from WASI's CSPRNG (arc4random_buf -> random_get -> crypto.getRandomValues).
 * - Payload split is [secret (len bytes) || SHA-256(secret)[0..8]]. Fewer than k shares reveal zero information
 *   about either secret or tag; combining >= k shares verifies the 64-bit tag in constant time so any tampered,
 *   mistyped, incomplete, or mismatched-split share is cleanly rejected instead of producing silent garbage.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define API __attribute__((visibility("default")))
#define SHAMIR_TAG_LEN 8u
#define SHAMIR_MAX_SECRET (64u * 1024u)

/* wasi-libc CSPRNG backed by wasi_snapshot_preview1::random_get (crypto.getRandomValues) */
extern void arc4random_buf(void *buf, size_t nbytes);

static void secure_zero(void *p, size_t n) {
    volatile uint8_t *v = (volatile uint8_t *)p;
    while (n--) *v++ = 0;
}

static int ct_eq(const uint8_t *a, const uint8_t *b, size_t n) {
    uint8_t d = 0;
    for (size_t i = 0; i < n; i++) d |= (uint8_t)(a[i] ^ b[i]);
    return d == 0;
}

/* ---- Compact FIPS 180-4 SHA-256 (for 64-bit integrity tag & per-share check digits) ---- */
static const uint32_t SHA_K[64] = {
    0x428a2f98u,0x71374491u,0xb5c0fbcfu,0xe9b5dba5u,0x3956c25bu,0x59f111f1u,0x923f82a4u,0xab1c5ed5u,
    0xd807aa98u,0x12835b01u,0x243185beu,0x550c7dc3u,0x72be5d74u,0x80deb1feu,0x9bdc06a7u,0xc19bf174u,
    0xe49b69c1u,0xefbe4786u,0x0fc19dc6u,0x240ca1ccu,0x2de92c6fu,0x4a7484aau,0x5cb0a9dcu,0x76f988dau,
    0x983e5152u,0xa831c66du,0xb00327c8u,0xbf597fc7u,0xc6e00bf3u,0xd5a79147u,0x06ca6351u,0x14292967u,
    0x27b70a85u,0x2e1b2138u,0x4d2c6dfcu,0x53380d13u,0x650a7354u,0x766a0abbu,0x81c2c92eu,0x92722c85u,
    0xa2bfe8a1u,0xa81a664bu,0xc24b8b70u,0xc76c51a3u,0xd192e819u,0xd6990624u,0xf40e3585u,0x106aa070u,
    0x19a4c116u,0x1e376c08u,0x2748774cu,0x34b0bcb5u,0x391c0cb3u,0x4ed8aa4au,0x5b9cca4fu,0x682e6ff3u,
    0x748f82eeu,0x78a5636fu,0x84c87814u,0x8cc70208u,0x90befffa,0xa4506cebu,0xbef9a3f7u,0xc67178f2u
};

static uint32_t rotr(uint32_t x, uint32_t n) { return (x >> n) | (x << (32u - n)); }

static void sha256_block(uint32_t st[8], const uint8_t b[64]) {
    uint32_t w[64];
    for (int i = 0; i < 16; i++) {
        w[i] = ((uint32_t)b[4*i] << 24) | ((uint32_t)b[4*i+1] << 16) | ((uint32_t)b[4*i+2] << 8) | (uint32_t)b[4*i+3];
    }
    for (int i = 16; i < 64; i++) {
        uint32_t s0 = rotr(w[i-15], 7) ^ rotr(w[i-15], 18) ^ (w[i-15] >> 3);
        uint32_t s1 = rotr(w[i-2], 17) ^ rotr(w[i-2], 19) ^ (w[i-2] >> 10);
        w[i] = w[i-16] + s0 + w[i-7] + s1;
    }
    uint32_t a=st[0], c0=st[1], c=st[2], d=st[3], e=st[4], f=st[5], g=st[6], h=st[7];
    for (int i = 0; i < 64; i++) {
        uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        uint32_t ch = (e & f) ^ ((~e) & g);
        uint32_t t1 = h + S1 + ch + SHA_K[i] + w[i];
        uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        uint32_t maj = (a & c0) ^ (a & c) ^ (c0 & c);
        uint32_t t2 = S0 + maj;
        h = g; g = f; f = e; e = d + t1;
        d = c; c = c0; c0 = a; a = t1 + t2;
    }
    st[0]+=a; st[1]+=c0; st[2]+=c; st[3]+=d; st[4]+=e; st[5]+=f; st[6]+=g; st[7]+=h;
    secure_zero(w, sizeof(w));
}

API void sh_sha256(const uint8_t *data, uint32_t len, uint8_t out32[32]) {
    uint32_t st[8] = {
        0x6a09e667u,0xbb67ae85u,0x3c6ef372u,0xa54ff53au,
        0x510e527fu,0x9b05688cu,0x1f83d9abu,0x5be0cd19u
    };
    uint32_t i = 0;
    while (i + 64u <= len) { sha256_block(st, data + i); i += 64u; }
    uint8_t pad[128];
    memset(pad, 0, sizeof(pad));
    uint32_t rem = len - i;
    if (rem) memcpy(pad, data + i, rem);
    pad[rem] = 0x80u;
    uint32_t total = (rem < 56u) ? 64u : 128u;
    uint64_t bits = (uint64_t)len * 8ull;
    for (int j = 0; j < 8; j++) pad[total - 1u - (uint32_t)j] = (uint8_t)(bits >> (8 * j));
    sha256_block(st, pad);
    if (total == 128u) sha256_block(st, pad + 64);
    for (int j = 0; j < 8; j++) {
        out32[4*j]   = (uint8_t)(st[j] >> 24);
        out32[4*j+1] = (uint8_t)(st[j] >> 16);
        out32[4*j+2] = (uint8_t)(st[j] >> 8);
        out32[4*j+3] = (uint8_t)(st[j]);
    }
    secure_zero(pad, sizeof(pad));
    secure_zero(st, sizeof(st));
}

/* ---- Constant-time GF(2^8) arithmetic modulo x^8 + x^4 + x^3 + x + 1 (0x11B) ---- */
static uint8_t gf_mul(uint8_t a, uint8_t b) {
    uint8_t p = 0;
    for (int i = 0; i < 8; i++) {
        uint8_t mask = (uint8_t)(-(int8_t)(b & 1u));
        p ^= (uint8_t)(a & mask);
        uint8_t hi = (uint8_t)(a >> 7);
        a = (uint8_t)((a << 1) ^ ((uint8_t)(-(int8_t)hi) & 0x1Bu));
        b >>= 1;
    }
    return p;
}

static uint8_t gf_inv(uint8_t a) {
    uint8_t a2 = gf_mul(a, a);
    uint8_t a3 = gf_mul(a2, a);
    uint8_t a6 = gf_mul(a3, a3);
    uint8_t a7 = gf_mul(a6, a);
    uint8_t a14 = gf_mul(a7, a7);
    uint8_t a15 = gf_mul(a14, a);
    uint8_t a30 = gf_mul(a15, a15);
    uint8_t a60 = gf_mul(a30, a30);
    uint8_t a63 = gf_mul(a60, a3);
    uint8_t a126 = gf_mul(a63, a63);
    uint8_t a127 = gf_mul(a126, a);
    return gf_mul(a127, a127); /* a^254 = a^(-1) in GF(256) */
}

API void *sh_alloc(uint32_t n) { return malloc(n ? n : 1); }
API void sh_free(void *p) { free(p); }
API void sh_zero(void *p, uint32_t n) { if (p && n) secure_zero(p, n); }
API void sh_random(uint8_t *out, uint32_t n) { if (out && n) arc4random_buf(out, n); }

/* Split `secret` (1..65536 bytes) into `n` shares with threshold `k` (2 <= k <= n <= 255).
 * Writes `n` contiguous shares of `len + 8` bytes into `out`.
 * If `coeffs_in` is non-NULL, it must provide `(len + 8) * (k - 1)` coefficient bytes (for deterministic tests);
 * otherwise fresh CSPRNG bytes are generated per byte via arc4random_buf.
 * Returns `len + 8` on success, -1 invalid args, -2 OOM. */
API int sh_split(const uint8_t *secret, uint32_t len, uint32_t n, uint32_t k, uint8_t *out, const uint8_t *coeffs_in) {
    if (!secret || !out || len == 0 || len > SHAMIR_MAX_SECRET || k < 2 || n < k || n > 255) return -1;
    uint32_t plen = len + SHAMIR_TAG_LEN;
    uint8_t *payload = (uint8_t *)malloc(plen);
    uint8_t *coeffs = (uint8_t *)malloc(k - 1);
    if (!payload || !coeffs) {
        free(payload);
        free(coeffs);
        return -2;
    }

    memcpy(payload, secret, len);
    uint8_t digest[32];
    sh_sha256(secret, len, digest);
    memcpy(payload + len, digest, SHAMIR_TAG_LEN);
    secure_zero(digest, sizeof(digest));

    for (uint32_t b = 0; b < plen; b++) {
        if (coeffs_in) memcpy(coeffs, coeffs_in + b * (k - 1), k - 1);
        else arc4random_buf(coeffs, k - 1);
        for (uint32_t i = 0; i < n; i++) {
            uint8_t x = (uint8_t)(i + 1);
            uint8_t y = 0;
            for (int d = (int)k - 2; d >= 0; d--) {
                y = (uint8_t)(gf_mul(y, x) ^ coeffs[d]);
            }
            y = (uint8_t)(gf_mul(y, x) ^ payload[b]);
            out[i * plen + b] = y;
        }
    }

    secure_zero(coeffs, k - 1);
    secure_zero(payload, plen);
    free(coeffs);
    free(payload);
    return (int)plen;
}

/* Reconstruct secret from `count` shares (2 <= count <= 255), each `plen` bytes (> 8),
 * with 1-based distinct non-zero x-coordinates `xs[0..count-1]`.
 * Writes `plen - 8` secret bytes into `out` ONLY if the constant-time SHA-256-64 tag matches.
 * Returns `plen - 8` on verified recovery, -1 bad/duplicate indices, -2 integrity failed, -3 OOM. */
API int sh_combine(const uint8_t *xs, const uint8_t *shares_flat, uint32_t count, uint32_t plen, uint8_t *out) {
    if (!xs || !shares_flat || !out || count < 2 || count > 255 || plen <= SHAMIR_TAG_LEN || plen > SHAMIR_MAX_SECRET + SHAMIR_TAG_LEN) return -1;

    uint8_t seen[256];
    memset(seen, 0, sizeof(seen));
    for (uint32_t i = 0; i < count; i++) {
        if (xs[i] == 0 || seen[xs[i]]) return -1;
        seen[xs[i]] = 1;
    }

    uint8_t lambda[256];
    for (uint32_t i = 0; i < count; i++) {
        uint8_t num = 1, den = 1;
        for (uint32_t j = 0; j < count; j++) {
            if (i == j) continue;
            num = gf_mul(num, xs[j]);
            den = gf_mul(den, (uint8_t)(xs[j] ^ xs[i]));
        }
        lambda[i] = gf_mul(num, gf_inv(den));
    }

    uint32_t slen = plen - SHAMIR_TAG_LEN;
    uint8_t *payload = (uint8_t *)malloc(plen);
    if (!payload) {
        secure_zero(lambda, count);
        return -3;
    }

    for (uint32_t b = 0; b < plen; b++) {
        uint8_t acc = 0;
        for (uint32_t i = 0; i < count; i++) {
            acc ^= gf_mul(shares_flat[i * plen + b], lambda[i]);
        }
        payload[b] = acc;
    }

    uint8_t digest[32];
    sh_sha256(payload, slen, digest);
    int ok = ct_eq(digest, payload + slen, SHAMIR_TAG_LEN);
    if (ok) memcpy(out, payload, slen);

    secure_zero(digest, sizeof(digest));
    secure_zero(lambda, count);
    secure_zero(payload, plen);
    free(payload);
    return ok ? (int)slen : -2;
}

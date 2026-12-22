/*
 * stego.c — Compact WebAssembly Steganography Engine (src/wasm/bin/stego.wasm)
 * Potentials #37 ("Hidden Message" — Security, PC + mobile).
 *
 * Implements zero-overhead O(1)-RAM cycle-walking 4-round unbalanced Feistel
 * bit-scattering across image RGB channels (skipping Alpha) and 16-bit PCM WAV
 * audio samples, 1-bit & 2-bit LSB embedding/extraction, IEEE CRC-32, exact
 * PSNR / SNR quality metrics, and an LSB-plane visual inspector.
 *
 * Cryptography (Argon2id + ChaCha20-Poly1305 AEAD) is performed by libsodium.js;
 * compression is performed by fflate; lossless PNG export by @jsquash/oxipng.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

#define API __attribute__((visibility("default")))

API void *st_alloc(uint32_t n) {
    return malloc(n ? (size_t)n : 1u);
}

API void st_free(void *p) {
    free(p);
}

/* Standard IEEE 802.3 CRC-32 */
API uint32_t st_crc32(const uint8_t *data, uint32_t len) {
    uint32_t crc = 0xffffffffu;
    for (uint32_t i = 0; i < len; i++) {
        crc ^= (uint32_t)data[i];
        for (int b = 0; b < 8; b++) {
            uint32_t mask = (uint32_t)-(int32_t)(crc & 1u);
            crc = (crc >> 1) ^ (0xedb88320u & mask);
        }
    }
    return ~crc;
}

/* SplitMix64 mixing step for Feistel round keys and round function */
static inline uint64_t splitmix64(uint64_t *state) {
    uint64_t z = (*state += 0x9e3779b97f4a7c15ULL);
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    return z ^ (z >> 31);
}

static inline uint32_t feistel_f(uint32_t x, uint64_t key) {
    uint64_t z = ((uint64_t)x + 0x9e3779b97f4a7c15ULL) ^ key;
    z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
    z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
    z ^= (z >> 31);
    return (uint32_t)z;
}

typedef struct {
    uint32_t N;
    uint32_t halfR;
    uint32_t maskL;
    uint32_t maskR;
    uint64_t rk[4];
} PermCtx;

static void perm_init(PermCtx *ctx, uint32_t N, uint64_t seed0, uint64_t seed1) {
    uint32_t bits = 0;
    uint32_t t = N > 1u ? (N - 1u) : 1u;
    while (t > 0u) { bits++; t >>= 1; }
    if (bits < 2u) bits = 2u;
    uint32_t halfL = bits / 2u;
    uint32_t halfR = bits - halfL;
    ctx->N = N;
    ctx->halfR = halfR;
    ctx->maskL = (1u << halfL) - 1u;
    ctx->maskR = (1u << halfR) - 1u;

    uint64_t s = seed0 ^ ((uint64_t)N * 0x517cc1b727220a95ULL);
    ctx->rk[0] = splitmix64(&s);
    s ^= seed1;
    ctx->rk[1] = splitmix64(&s);
    ctx->rk[2] = splitmix64(&s);
    ctx->rk[3] = splitmix64(&s);
}

/* Cycle-walking 4-round unbalanced Feistel bijection on [0, N) */
static inline uint32_t perm_map(const PermCtx *c, uint32_t i) {
    uint32_t x = i;
    do {
        uint32_t L = (x >> c->halfR) & c->maskL;
        uint32_t R = x & c->maskR;
        L ^= feistel_f(R, c->rk[0]) & c->maskL;
        R ^= feistel_f(L, c->rk[1]) & c->maskR;
        L ^= feistel_f(R, c->rk[2]) & c->maskL;
        R ^= feistel_f(L, c->rk[3]) & c->maskR;
        x = (L << c->halfR) | R;
    } while (x >= c->N);
    return x;
}

static uint64_t read_u64_le(const uint8_t *p) {
    return ((uint64_t)p[0])       | ((uint64_t)p[1] << 8)  |
           ((uint64_t)p[2] << 16) | ((uint64_t)p[3] << 24) |
           ((uint64_t)p[4] << 32) | ((uint64_t)p[5] << 40) |
           ((uint64_t)p[6] << 48) | ((uint64_t)p[7] << 56);
}

static void build_hdr_slots(uint32_t N, uint32_t hdr_slots[256], uint32_t hdr_sorted[256]) {
    PermCtx p;
    perm_init(&p, N, 0x5354473148445231ULL, 0x7375706572757469ULL);
    for (uint32_t i = 0; i < 256u; i++) {
        uint32_t pos = perm_map(&p, i);
        hdr_slots[i] = pos;
        hdr_sorted[i] = pos;
    }
    /* Insertion sort 256 entries for O(log 256) collision skipping */
    for (uint32_t i = 1; i < 256u; i++) {
        uint32_t key = hdr_sorted[i];
        int32_t j = (int32_t)i - 1;
        while (j >= 0 && hdr_sorted[j] > key) {
            hdr_sorted[j + 1] = hdr_sorted[j];
            j--;
        }
        hdr_sorted[j + 1] = key;
    }
}

static inline int in_sorted256(const uint32_t sorted[256], uint32_t val) {
    uint32_t lo = 0, hi = 256;
    while (lo < hi) {
        uint32_t mid = (lo + hi) >> 1;
        uint32_t v = sorted[mid];
        if (v == val) return 1;
        if (v < val) lo = mid + 1u;
        else hi = mid;
    }
    return 0;
}

static inline uint32_t rgba_idx(uint32_t slot) {
    uint32_t px = slot / 3u;
    uint32_t ch = slot - px * 3u;
    return (px << 2) + ch;
}

/* =========================================================================
 * IMAGE RGBA STEGANOGRAPHY (RGB channels only; Alpha untouched)
 * ========================================================================= */

/**
 * Embeds a 32-byte header (1-bit LSB) + `body_len`-byte body (`bpc` = 1 or 2 bits/slot)
 * into `rgba` in place. Writes PSNR (dB) to `*out_psnr_db` if non-NULL.
 * Returns 0 on success, -1 invalid args, -2 insufficient capacity.
 */
API int32_t st_embed_rgba(
    uint8_t *rgba,
    uint32_t num_pixels,
    const uint8_t *hdr32,
    const uint8_t *body,
    uint32_t body_len,
    uint32_t bpc,
    float *out_psnr_db
) {
    if (!rgba || !hdr32 || (body_len > 0u && !body)) return -1;
    if (bpc != 1u && bpc != 2u) return -1;
    uint64_t N64 = (uint64_t)num_pixels * 3ULL;
    if (N64 < 512ULL || N64 > 0x7fffffffULL) return -2;
    uint32_t N = (uint32_t)N64;
    uint64_t need_slots = (uint64_t)body_len * (8u / bpc);
    if (256ULL + need_slots > N64) return -2;

    uint32_t hdr_slots[256], hdr_sorted[256];
    build_hdr_slots(N, hdr_slots, hdr_sorted);

    double sse = 0.0;

    /* 1. Embed 256 header bits (1-bit LSB) */
    for (uint32_t i = 0; i < 256u; i++) {
        uint32_t idx = rgba_idx(hdr_slots[i]);
        uint8_t oldv = rgba[idx];
        uint8_t bit = (hdr32[i >> 3] >> (i & 7u)) & 1u;
        uint8_t newv = (uint8_t)((oldv & 0xfeu) | bit);
        rgba[idx] = newv;
        int32_t d = (int32_t)oldv - (int32_t)newv;
        sse += (double)(d * d);
    }

    /* 2. Embed body bits (`bpc` = 1 or 2) seeded by 16-byte salt at hdr32[12..27] */
    PermCtx bp;
    perm_init(&bp, N, read_u64_le(hdr32 + 12), read_u64_le(hdr32 + 20));
    uint8_t mask = (uint8_t)((1u << bpc) - 1u);
    uint8_t keep = (uint8_t)(~mask);
    uint32_t ctr = 0;
    uint64_t bit_pos = 0;
    uint64_t total_bits = (uint64_t)body_len * 8ULL;

    while (bit_pos < total_bits) {
        uint32_t slot = perm_map(&bp, ctr++);
        if (in_sorted256(hdr_sorted, slot)) continue;
        uint32_t idx = rgba_idx(slot);
        uint8_t oldv = rgba[idx];
        uint8_t chunk = (body[bit_pos >> 3] >> (bit_pos & 7u)) & mask;
        uint8_t newv = (uint8_t)((oldv & keep) | chunk);
        rgba[idx] = newv;
        int32_t d = (int32_t)oldv - (int32_t)newv;
        sse += (double)(d * d);
        bit_pos += bpc;
    }

    if (out_psnr_db) {
        double mse = sse / (double)N;
        *out_psnr_db = mse <= 1e-12 ? 99.9f : (float)(10.0 * log10((255.0 * 255.0) / mse));
    }
    return 0;
}

/** Extracts the 32-byte header from `rgba`. Returns 0 on success, -1/-2 on invalid/tiny cover. */
API int32_t st_extract_hdr_rgba(const uint8_t *rgba, uint32_t num_pixels, uint8_t *out_hdr32) {
    if (!rgba || !out_hdr32) return -1;
    uint64_t N64 = (uint64_t)num_pixels * 3ULL;
    if (N64 < 512ULL || N64 > 0x7fffffffULL) return -2;
    uint32_t N = (uint32_t)N64;

    uint32_t hdr_slots[256], hdr_sorted[256];
    build_hdr_slots(N, hdr_slots, hdr_sorted);
    memset(out_hdr32, 0, 32);

    for (uint32_t i = 0; i < 256u; i++) {
        uint8_t bit = rgba[rgba_idx(hdr_slots[i])] & 1u;
        out_hdr32[i >> 3] |= (uint8_t)(bit << (i & 7u));
    }
    return 0;
}

/** Extracts `body_len` body bytes from `rgba` using the verified 32-byte header's salt & `bpc`. */
API int32_t st_extract_body_rgba(
    const uint8_t *rgba,
    uint32_t num_pixels,
    const uint8_t *hdr32,
    uint8_t *out_body,
    uint32_t body_len,
    uint32_t bpc
) {
    if (!rgba || !hdr32 || (body_len > 0u && !out_body)) return -1;
    if (bpc != 1u && bpc != 2u) return -1;
    uint64_t N64 = (uint64_t)num_pixels * 3ULL;
    if (N64 < 512ULL || N64 > 0x7fffffffULL) return -2;
    uint32_t N = (uint32_t)N64;
    uint64_t need_slots = (uint64_t)body_len * (8u / bpc);
    if (256ULL + need_slots > N64) return -2;

    uint32_t hdr_slots[256], hdr_sorted[256];
    build_hdr_slots(N, hdr_slots, hdr_sorted);

    PermCtx bp;
    perm_init(&bp, N, read_u64_le(hdr32 + 12), read_u64_le(hdr32 + 20));
    uint8_t mask = (uint8_t)((1u << bpc) - 1u);
    if (body_len > 0u) memset(out_body, 0, body_len);

    uint32_t ctr = 0;
    uint64_t bit_pos = 0;
    uint64_t total_bits = (uint64_t)body_len * 8ULL;

    while (bit_pos < total_bits) {
        uint32_t slot = perm_map(&bp, ctr++);
        if (in_sorted256(hdr_sorted, slot)) continue;
        uint8_t chunk = rgba[rgba_idx(slot)] & mask;
        out_body[bit_pos >> 3] |= (uint8_t)(chunk << (bit_pos & 7u));
        bit_pos += bpc;
    }
    return 0;
}

/** Amplifies RGB bit plane `bit_plane` (0 or 1) to 0/255 for visual steganography inspection. */
API int32_t st_lsb_visual(const uint8_t *rgba, uint32_t num_pixels, uint8_t *out_rgba, uint32_t bit_plane) {
    if (!rgba || !out_rgba || bit_plane > 7u) return -1;
    for (uint32_t i = 0; i < num_pixels; i++) {
        uint32_t o = i << 2;
        out_rgba[o]     = ((rgba[o]     >> bit_plane) & 1u) ? 255u : 0u;
        out_rgba[o + 1] = ((rgba[o + 1] >> bit_plane) & 1u) ? 255u : 0u;
        out_rgba[o + 2] = ((rgba[o + 2] >> bit_plane) & 1u) ? 255u : 0u;
        out_rgba[o + 3] = 255u;
    }
    return 0;
}

/* =========================================================================
 * AUDIO 16-BIT PCM WAV STEGANOGRAPHY
 * ========================================================================= */

API int32_t st_embed_pcm16(
    int16_t *samples,
    uint32_t num_samples,
    const uint8_t *hdr32,
    const uint8_t *body,
    uint32_t body_len,
    uint32_t bpc,
    float *out_snr_db
) {
    if (!samples || !hdr32 || (body_len > 0u && !body)) return -1;
    if (bpc != 1u && bpc != 2u) return -1;
    if (num_samples < 512u || num_samples > 0x7fffffffu) return -2;
    uint64_t need_slots = (uint64_t)body_len * (8u / bpc);
    if (256ULL + need_slots > (uint64_t)num_samples) return -2;

    uint32_t hdr_slots[256], hdr_sorted[256];
    build_hdr_slots(num_samples, hdr_slots, hdr_sorted);

    double sig_e = 0.0;
    for (uint32_t i = 0; i < num_samples; i++) {
        double v = (double)samples[i];
        sig_e += v * v;
    }
    double err_e = 0.0;

    for (uint32_t i = 0; i < 256u; i++) {
        uint32_t s = hdr_slots[i];
        int16_t oldv = samples[s];
        uint16_t bit = (uint16_t)((hdr32[i >> 3] >> (i & 7u)) & 1u);
        int16_t newv = (int16_t)(((uint16_t)oldv & 0xfffeu) | bit);
        samples[s] = newv;
        double d = (double)oldv - (double)newv;
        err_e += d * d;
    }

    PermCtx bp;
    perm_init(&bp, num_samples, read_u64_le(hdr32 + 12), read_u64_le(hdr32 + 20));
    uint16_t mask = (uint16_t)((1u << bpc) - 1u);
    uint16_t keep = (uint16_t)(~mask);
    uint32_t ctr = 0;
    uint64_t bit_pos = 0;
    uint64_t total_bits = (uint64_t)body_len * 8ULL;

    while (bit_pos < total_bits) {
        uint32_t slot = perm_map(&bp, ctr++);
        if (in_sorted256(hdr_sorted, slot)) continue;
        int16_t oldv = samples[slot];
        uint16_t chunk = (uint16_t)((body[bit_pos >> 3] >> (bit_pos & 7u)) & mask);
        int16_t newv = (int16_t)(((uint16_t)oldv & keep) | chunk);
        samples[slot] = newv;
        double d = (double)oldv - (double)newv;
        err_e += d * d;
        bit_pos += bpc;
    }

    if (out_snr_db) {
        if (err_e <= 1e-12) *out_snr_db = 99.9f;
        else if (sig_e <= 1e-12) *out_snr_db = 0.0f;
        else *out_snr_db = (float)(10.0 * log10(sig_e / err_e));
    }
    return 0;
}

API int32_t st_extract_hdr_pcm16(const int16_t *samples, uint32_t num_samples, uint8_t *out_hdr32) {
    if (!samples || !out_hdr32) return -1;
    if (num_samples < 512u || num_samples > 0x7fffffffu) return -2;

    uint32_t hdr_slots[256], hdr_sorted[256];
    build_hdr_slots(num_samples, hdr_slots, hdr_sorted);
    memset(out_hdr32, 0, 32);

    for (uint32_t i = 0; i < 256u; i++) {
        uint8_t bit = (uint8_t)((uint16_t)samples[hdr_slots[i]] & 1u);
        out_hdr32[i >> 3] |= (uint8_t)(bit << (i & 7u));
    }
    return 0;
}

API int32_t st_extract_body_pcm16(
    const int16_t *samples,
    uint32_t num_samples,
    const uint8_t *hdr32,
    uint8_t *out_body,
    uint32_t body_len,
    uint32_t bpc
) {
    if (!samples || !hdr32 || (body_len > 0u && !out_body)) return -1;
    if (bpc != 1u && bpc != 2u) return -1;
    if (num_samples < 512u || num_samples > 0x7fffffffu) return -2;
    uint64_t need_slots = (uint64_t)body_len * (8u / bpc);
    if (256ULL + need_slots > (uint64_t)num_samples) return -2;

    uint32_t hdr_slots[256], hdr_sorted[256];
    build_hdr_slots(num_samples, hdr_slots, hdr_sorted);

    PermCtx bp;
    perm_init(&bp, num_samples, read_u64_le(hdr32 + 12), read_u64_le(hdr32 + 20));
    uint8_t mask = (uint8_t)((1u << bpc) - 1u);
    if (body_len > 0u) memset(out_body, 0, body_len);

    uint32_t ctr = 0;
    uint64_t bit_pos = 0;
    uint64_t total_bits = (uint64_t)body_len * 8ULL;

    while (bit_pos < total_bits) {
        uint32_t slot = perm_map(&bp, ctr++);
        if (in_sorted256(hdr_sorted, slot)) continue;
        uint8_t chunk = (uint8_t)((uint16_t)samples[slot] & mask);
        out_body[bit_pos >> 3] |= (uint8_t)(chunk << (bit_pos & 7u));
        bit_pos += bpc;
    }
    return 0;
}

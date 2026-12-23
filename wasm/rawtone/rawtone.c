// rawtone.c — Compact 16-bit linear RAW photo tone-mapper & 64-bin RGB/Luma histogram engine
// Built for SuperUtils #38 RAW Photo Developer (`wasm/rawtone/build.sh` -> `src/wasm/bin/rawtone.wasm`).
// Operates on 16-bit linear RGB demosaiced output from LibRaw 0.22.1 WebAssembly:
//   - Linear-light White Balance (Temperature & Tint, luma-compensated)
//   - True optical Exposure EV (2^EV in linear light)
//   - Hue-preserving Highlight recovery & Shadow lift (smooth rolloff)
//   - Blacks & Whites tone range scaling
//   - Optional Filmic ACES-inspired highlight shoulder rolloff (prevents harsh digital clipping)
//   - 0.18-gray-pivoted perceptual Contrast S-curve
//   - Skin-safe Vibrance & Rec.709 luma-preserving Saturation
//   - Exact IEC 61966-2-1 sRGB OETF -> 8-bit RGBA
//   - Optional 3x3 luma Unsharp Mask sharpening
//   - Simultaneous 4x64-bin (R, G, B, Luma) histogram + shadow/highlight clipping counters
#include <stdint.h>
#include <stdlib.h>
#include <math.h>

#define API __attribute__((visibility("default")))

API void *rt_alloc(uint32_t bytes) {
  return malloc(bytes ? bytes : 1);
}

API void rt_free(void *ptr) {
  free(ptr);
}

static inline float clampf(float x, float lo, float hi) {
  return x < lo ? lo : (x > hi ? hi : x);
}

static inline float srgb_encode(float lin) {
  if (lin <= 0.0f) return 0.0f;
  if (lin >= 1.0f) return 1.0f;
  if (lin <= 0.0031308f) return 12.92f * lin;
  return 1.055f * powf(lin, 1.0f / 2.4f) - 0.055f;
}

// Filmic soft shoulder (only bends above 0.55 linear so midtones stay true to linear light,
// while bright 1.0..4.0+ EV highlights compress gracefully instead of hard-clipping).
static inline float filmic_shoulder(float x) {
  if (x <= 0.55f) return x;
  float over = x - 0.55f;
  return 0.55f + 0.45f * (over / (over + 0.45f));
}

// High-quality box/area-averaged downsampler for 16-bit linear RGB (3 uint16 per pixel).
API int rt_downsample16(
  const uint16_t *src, int sw, int sh,
  uint16_t *dst, int dw, int dh
) {
  if (!src || !dst || sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return -1;
  for (int dy = 0; dy < dh; dy++) {
    int y0 = (int)((int64_t)dy * sh / dh);
    int y1 = (int)((int64_t)(dy + 1) * sh / dh);
    if (y1 <= y0) y1 = y0 + 1;
    if (y1 > sh) y1 = sh;
    for (int dx = 0; dx < dw; dx++) {
      int x0 = (int)((int64_t)dx * sw / dw);
      int x1 = (int)((int64_t)(dx + 1) * sw / dw);
      if (x1 <= x0) x1 = x0 + 1;
      if (x1 > sw) x1 = sw;
      uint64_t sr = 0, sg = 0, sb = 0;
      uint32_t cnt = 0;
      for (int y = y0; y < y1; y++) {
        const uint16_t *row = src + (size_t)y * (size_t)sw * 3u;
        for (int x = x0; x < x1; x++) {
          size_t idx = (size_t)x * 3u;
          sr += row[idx];
          sg += row[idx + 1];
          sb += row[idx + 2];
          cnt++;
        }
      }
      size_t o = ((size_t)dy * (size_t)dw + (size_t)dx) * 3u;
      uint32_t half = cnt >> 1;
      dst[o]     = (uint16_t)((sr + half) / cnt);
      dst[o + 1] = (uint16_t)((sg + half) / cnt);
      dst[o + 2] = (uint16_t)((sb + half) / cnt);
    }
  }
  return 0;
}

// Develop 16-bit linear RGB -> 8-bit sRGB RGBA + 4x64-bin histogram + clip counts.
// params[12]:
//   [0] exposureEv   (-4..+4)
//   [1] temperature  (-100..+100)
//   [2] tint         (-100..+100)
//   [3] contrast     (-100..+100)
//   [4] highlights   (-100..+100)
//   [5] shadows      (-100..+100)
//   [6] whites       (-100..+100)
//   [7] blacks       (-100..+100)
//   [8] vibrance     (-100..+100)
//   [9] saturation   (-100..+100)
//   [10] sharpen     (0..100)
//   [11] filmic      (0 or 1)
// hist_out[258]:
//   [0..63]   R histogram (64 bins)
//   [64..127] G histogram (64 bins)
//   [128..191] B histogram (64 bins)
//   [192..255] Luma histogram (64 bins)
//   [256]     shadow-clipped pixels (R==0 && G==0 && B==0)
//   [257]     highlight-clipped pixels (R==255 || G==255 || B==255)
API int rt_develop(
  const uint16_t *src,
  uint8_t *dst_rgba,
  int w,
  int h,
  const float *params,
  uint32_t *hist_out
) {
  if (!src || !dst_rgba || !params || w <= 0 || h <= 0) return -1;

  const float ev         = clampf(params[0], -4.0f, 4.0f);
  const float temp       = clampf(params[1], -100.0f, 100.0f) * 0.01f;
  const float tint       = clampf(params[2], -100.0f, 100.0f) * 0.01f;
  const float contrast   = clampf(params[3], -100.0f, 100.0f) * 0.01f;
  const float highlights = clampf(params[4], -100.0f, 100.0f) * 0.01f;
  const float shadows    = clampf(params[5], -100.0f, 100.0f) * 0.01f;
  const float whites     = clampf(params[6], -100.0f, 100.0f) * 0.01f;
  const float blacks     = clampf(params[7], -100.0f, 100.0f) * 0.01f;
  const float vibrance   = clampf(params[8], -100.0f, 100.0f) * 0.01f;
  const float saturation = clampf(params[9], -100.0f, 100.0f) * 0.01f;
  const float sharpen    = clampf(params[10], 0.0f, 100.0f) * 0.01f;
  const int   filmic     = params[11] >= 0.5f ? 1 : 0;

  // Linear-light white balance multipliers, normalized so neutral white keeps luma ~1.0
  float wb_r = powf(2.0f,  temp * 0.68f + tint * 0.22f);
  float wb_g = powf(2.0f, -tint * 0.35f);
  float wb_b = powf(2.0f, -temp * 0.68f + tint * 0.22f);
  float wb_norm = 0.2126f * wb_r + 0.7152f * wb_g + 0.0722f * wb_b;
  if (wb_norm > 1e-5f) {
    wb_r /= wb_norm;
    wb_g /= wb_norm;
    wb_b /= wb_norm;
  }

  const float exp_gain = powf(2.0f, ev);
  const float inv65535 = 1.0f / 65535.0f;
  const float black_off = blacks * 0.06f;      // -0.06..+0.06 perceptual offset
  const float white_mul = 1.0f + whites * 0.35f;
  const float contrast_k = 1.0f + contrast * 0.75f; // 0.25..1.75 around mid-gray

  if (hist_out) {
    for (int i = 0; i < 258; i++) hist_out[i] = 0;
  }

  const size_t total = (size_t)w * (size_t)h;
  for (size_t i = 0; i < total; i++) {
    size_t si = i * 3u;
    float r = (float)src[si]     * inv65535 * exp_gain * wb_r;
    float g = (float)src[si + 1] * inv65535 * exp_gain * wb_g;
    float b = (float)src[si + 2] * inv65535 * exp_gain * wb_b;

    // Hue-preserving linear luminance recovery for Shadows & Highlights
    float lum = 0.2126f * r + 0.7152f * g + 0.0722f * b;
    if (lum > 1e-6f && (shadows != 0.0f || highlights != 0.0f)) {
      // Smooth masks in perceptual brightness so shadows affect <0.25 linear and highlights affect >0.25 linear
      float p = sqrtf(clampf(lum, 0.0f, 4.0f));
      float sh_mask = clampf(1.0f - p * 1.15f, 0.0f, 1.0f);
      sh_mask = sh_mask * sh_mask;
      float hi_mask = clampf((p - 0.38f) * 1.35f, 0.0f, 1.0f);
      hi_mask = hi_mask * hi_mask;

      float stop_delta = shadows * 1.85f * sh_mask + highlights * 1.45f * hi_mask;
      float scale = powf(2.0f, stop_delta);
      r *= scale;
      g *= scale;
      b *= scale;
    }

    // Optional Filmic highlight shoulder rolloff (preserves color ratios near white)
    if (filmic) {
      float mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      if (mx > 0.55f) {
        float mapped = filmic_shoulder(mx);
        float s = mapped / mx;
        r *= s; g *= s; b *= s;
      }
    }

    // Encode to sRGB perceptual space for Blacks, Whites, Contrast, Vibrance, Saturation
    float sr = srgb_encode(r);
    float sg = srgb_encode(g);
    float sb = srgb_encode(b);

    // Blacks & Whites
    if (blacks != 0.0f || whites != 0.0f) {
      sr = clampf((sr + black_off) * white_mul, 0.0f, 1.0f);
      sg = clampf((sg + black_off) * white_mul, 0.0f, 1.0f);
      sb = clampf((sb + black_off) * white_mul, 0.0f, 1.0f);
    }

    // Contrast pivoted at sRGB middle gray (~0.46 corresponds to 18% linear gray)
    if (contrast != 0.0f) {
      const float pivot = 0.46f;
      sr = clampf((sr - pivot) * contrast_k + pivot, 0.0f, 1.0f);
      sg = clampf((sg - pivot) * contrast_k + pivot, 0.0f, 1.0f);
      sb = clampf((sb - pivot) * contrast_k + pivot, 0.0f, 1.0f);
    }

    // Vibrance (boosts muted colors more than already saturated colors) + Saturation
    if (vibrance != 0.0f || saturation != 0.0f) {
      float y = 0.2126f * sr + 0.7152f * sg + 0.0722f * sb;
      float mx = sr > sg ? (sr > sb ? sr : sb) : (sg > sb ? sg : sb);
      float mn = sr < sg ? (sr < sb ? sr : sb) : (sg < sb ? sg : sb);
      float sat = mx > 1e-5f ? (mx - mn) / mx : 0.0f;
      float vib_gain = vibrance * (1.0f - sat);
      float chroma = clampf((1.0f + saturation) * (1.0f + vib_gain), 0.0f, 2.5f);
      sr = clampf(y + (sr - y) * chroma, 0.0f, 1.0f);
      sg = clampf(y + (sg - y) * chroma, 0.0f, 1.0f);
      sb = clampf(y + (sb - y) * chroma, 0.0f, 1.0f);
    }

    uint8_t br = (uint8_t)(sr * 255.0f + 0.5f);
    uint8_t bg = (uint8_t)(sg * 255.0f + 0.5f);
    uint8_t bb = (uint8_t)(sb * 255.0f + 0.5f);

    size_t di = i * 4u;
    dst_rgba[di]     = br;
    dst_rgba[di + 1] = bg;
    dst_rgba[di + 2] = bb;
    dst_rgba[di + 3] = 255;
  }

  // Optional 3x3 Luma Unsharp Mask sharpening (zero chroma fringing)
  if (sharpen > 0.001f && w >= 3 && h >= 3) {
    float *luma = (float *)malloc(total * sizeof(float));
    if (luma) {
      for (size_t i = 0; i < total; i++) {
        size_t di = i * 4u;
        luma[i] = 0.2126f * (float)dst_rgba[di] + 0.7152f * (float)dst_rgba[di + 1] + 0.0722f * (float)dst_rgba[di + 2];
      }
      const float amount = sharpen * 1.1f;
      for (int y = 1; y < h - 1; y++) {
        size_t row = (size_t)y * (size_t)w;
        for (int x = 1; x < w - 1; x++) {
          size_t idx = row + (size_t)x;
          float blur = (
            luma[idx - (size_t)w - 1] + 2.0f * luma[idx - (size_t)w] + luma[idx - (size_t)w + 1] +
            2.0f * luma[idx - 1]      + 4.0f * luma[idx]             + 2.0f * luma[idx + 1] +
            luma[idx + (size_t)w - 1] + 2.0f * luma[idx + (size_t)w] + luma[idx + (size_t)w + 1]
          ) * (1.0f / 16.0f);
          float delta = (luma[idx] - blur) * amount;
          if (fabsf(delta) > 0.5f) {
            size_t di = idx * 4u;
            dst_rgba[di]     = (uint8_t)clampf((float)dst_rgba[di]     + delta + 0.5f, 0.0f, 255.0f);
            dst_rgba[di + 1] = (uint8_t)clampf((float)dst_rgba[di + 1] + delta + 0.5f, 0.0f, 255.0f);
            dst_rgba[di + 2] = (uint8_t)clampf((float)dst_rgba[di + 2] + delta + 0.5f, 0.0f, 255.0f);
          }
        }
      }
      free(luma);
    }
  }

  // Final 4x64-bin histogram & clipping telemetry (after sharpening so histogram reflects exact pixels)
  if (hist_out) {
    uint32_t clip_sh = 0, clip_hi = 0;
    for (size_t i = 0; i < total; i++) {
      size_t di = i * 4u;
      uint8_t br = dst_rgba[di];
      uint8_t bg = dst_rgba[di + 1];
      uint8_t bb = dst_rgba[di + 2];
      uint8_t bl = (uint8_t)((54u * br + 183u * bg + 19u * bb) >> 8);
      hist_out[br >> 2]++;
      hist_out[64u + (bg >> 2)]++;
      hist_out[128u + (bb >> 2)]++;
      hist_out[192u + (bl >> 2)]++;
      if (br == 0 && bg == 0 && bb == 0) clip_sh++;
      if (br == 255 || bg == 255 || bb == 255) clip_hi++;
    }
    hist_out[256] = clip_sh;
    hist_out[257] = clip_hi;
  }

  return 0;
}

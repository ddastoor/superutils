/*
 * audiofx.c — Studio Audio Effects DSP Engine (src/wasm/bin/audiofx.wasm)
 * Potentials #42 ("Audio Effects" — Media, PC + mobile).
 *
 * Pure C99 DSP compiled to WebAssembly with Zig:
 *   - High-pass rumble filter + Bass Boost + 5-band RBJ biquad Equalizer (double-precision state)
 *   - Stereo quadrature LFO Chorus (linear/cubic fractional delay line)
 *   - Damped Tape/Ping-Pong Echo Delay
 *   - Schroeder / Freeverb Algorithmic Stereo Reverb (8 damped combs + 4 allpass diffusers per channel)
 *   - Mid/Side Stereo Width, raised-cosine Fade In/Out, Peak & RMS Normalization, soft-knee brickwall Limiter
 *   - Before/After RMS & Peak dBFS metering + waveform peak envelope extractor
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

#define API __attribute__((visibility("default")))
#define PI_D 3.14159265358979323846
#define TWO_PI_D 6.28318530717958647692

API void *afx_alloc(uint32_t n) {
    return malloc(n ? (size_t)n : 1u);
}

API void afx_free(void *p) {
    free(p);
}

/* =========================================================================
 * BIQUAD FILTER (RBJ Audio EQ Cookbook, double-precision Transposed Direct Form II)
 * ========================================================================= */
typedef struct {
    double b0, b1, b2, a1, a2;
    double z1, z2;
    int active;
} Biquad;

static void bq_identity(Biquad *b) {
    b->b0 = 1.0; b->b1 = 0.0; b->b2 = 0.0;
    b->a1 = 0.0; b->a2 = 0.0;
    b->z1 = 0.0; b->z2 = 0.0;
    b->active = 0;
}

static void bq_highpass(Biquad *b, double sr, double freq, double q) {
    bq_identity(b);
    if (freq < 10.0 || freq >= sr * 0.45) return;
    double w0 = TWO_PI_D * freq / sr;
    double cw = cos(w0), sw = sin(w0);
    double alpha = sw / (2.0 * q);
    double a0 = 1.0 + alpha;
    b->b0 = ((1.0 + cw) * 0.5) / a0;
    b->b1 = (-(1.0 + cw)) / a0;
    b->b2 = ((1.0 + cw) * 0.5) / a0;
    b->a1 = (-2.0 * cw) / a0;
    b->a2 = (1.0 - alpha) / a0;
    b->active = 1;
}

static void bq_peaking(Biquad *b, double sr, double freq, double q, double gain_db) {
    bq_identity(b);
    if (fabs(gain_db) < 0.05 || freq < 10.0 || freq >= sr * 0.45) return;
    double A = pow(10.0, gain_db / 40.0);
    double w0 = TWO_PI_D * freq / sr;
    double cw = cos(w0), sw = sin(w0);
    double alpha = sw / (2.0 * q);
    double a0 = 1.0 + alpha / A;
    b->b0 = (1.0 + alpha * A) / a0;
    b->b1 = (-2.0 * cw) / a0;
    b->b2 = (1.0 - alpha * A) / a0;
    b->a1 = (-2.0 * cw) / a0;
    b->a2 = (1.0 - alpha / A) / a0;
    b->active = 1;
}

static void bq_lowshelf(Biquad *b, double sr, double freq, double gain_db) {
    bq_identity(b);
    if (fabs(gain_db) < 0.05 || freq < 10.0 || freq >= sr * 0.45) return;
    double A = pow(10.0, gain_db / 40.0);
    double w0 = TWO_PI_D * freq / sr;
    double cw = cos(w0), sw = sin(w0);
    double alpha = sw / 2.0 * sqrt(2.0); /* S = 1.0 (Butterworth shelf) */
    double two_sqA_a = 2.0 * sqrt(A) * alpha;
    double a0 = (A + 1.0) + (A - 1.0) * cw + two_sqA_a;
    b->b0 = (A * ((A + 1.0) - (A - 1.0) * cw + two_sqA_a)) / a0;
    b->b1 = (2.0 * A * ((A - 1.0) - (A + 1.0) * cw)) / a0;
    b->b2 = (A * ((A + 1.0) - (A - 1.0) * cw - two_sqA_a)) / a0;
    b->a1 = (-2.0 * ((A - 1.0) + (A + 1.0) * cw)) / a0;
    b->a2 = ((A + 1.0) + (A - 1.0) * cw - two_sqA_a) / a0;
    b->active = 1;
}

static void bq_highshelf(Biquad *b, double sr, double freq, double gain_db) {
    bq_identity(b);
    if (fabs(gain_db) < 0.05 || freq < 10.0 || freq >= sr * 0.45) return;
    double A = pow(10.0, gain_db / 40.0);
    double w0 = TWO_PI_D * freq / sr;
    double cw = cos(w0), sw = sin(w0);
    double alpha = sw / 2.0 * sqrt(2.0);
    double two_sqA_a = 2.0 * sqrt(A) * alpha;
    double a0 = (A + 1.0) - (A - 1.0) * cw + two_sqA_a;
    b->b0 = (A * ((A + 1.0) + (A - 1.0) * cw + two_sqA_a)) / a0;
    b->b1 = (-2.0 * A * ((A - 1.0) + (A + 1.0) * cw)) / a0;
    b->b2 = (A * ((A + 1.0) + (A - 1.0) * cw - two_sqA_a)) / a0;
    b->a1 = (2.0 * ((A - 1.0) - (A + 1.0) * cw)) / a0;
    b->a2 = ((A + 1.0) - (A - 1.0) * cw - two_sqA_a) / a0;
    b->active = 1;
}

static inline float bq_step(Biquad *b, float x) {
    double xd = (double)x;
    double y = b->b0 * xd + b->z1;
    b->z1 = b->b1 * xd - b->a1 * y + b->z2;
    b->z2 = b->b2 * xd - b->a2 * y;
    return (float)y;
}

/* =========================================================================
 * FREEVERB (8 damped parallel combs + 4 series allpasses per channel)
 * ========================================================================= */
static const int COMB_TUNING[8] = { 1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617 };
static const int ALLPASS_TUNING[4] = { 556, 441, 341, 225 };
static const int STEREO_SPREAD = 23;

typedef struct {
    float *buf;
    uint32_t size;
    uint32_t idx;
    float store;
} Comb;

typedef struct {
    float *buf;
    uint32_t size;
    uint32_t idx;
} Allpass;

static void freeverb_apply(float *ch0, float *ch1, uint32_t frames, double sr, float mix, float room, float damp) {
    int nch = ch1 ? 2 : 1;
    double scale = sr / 44100.0;
    if (scale < 0.25) scale = 0.25;
    if (scale > 4.5) scale = 4.5;

    float feedback = 0.28f + 0.70f * room;
    if (feedback > 0.98f) feedback = 0.98f;
    float damp1 = damp * 0.45f;
    float damp2 = 1.0f - damp1;
    float wet_gain = mix * 0.11f;
    float dry_gain = 1.0f - 0.35f * mix;

    Comb combs[2][8];
    Allpass aps[2][4];
    memset(combs, 0, sizeof(combs));
    memset(aps, 0, sizeof(aps));

    int ok = 1;
    for (int c = 0; c < nch; c++) {
        int spread = c == 1 ? STEREO_SPREAD : 0;
        for (int k = 0; k < 8; k++) {
            uint32_t sz = (uint32_t)((double)(COMB_TUNING[k] + spread) * scale + 0.5);
            if (sz < 16u) sz = 16u;
            combs[c][k].buf = (float *)calloc(sz, sizeof(float));
            combs[c][k].size = sz;
            if (!combs[c][k].buf) ok = 0;
        }
        for (int k = 0; k < 4; k++) {
            uint32_t sz = (uint32_t)((double)(ALLPASS_TUNING[k] + spread) * scale + 0.5);
            if (sz < 16u) sz = 16u;
            aps[c][k].buf = (float *)calloc(sz, sizeof(float));
            aps[c][k].size = sz;
            if (!aps[c][k].buf) ok = 0;
        }
    }

    if (ok) {
        for (uint32_t i = 0; i < frames; i++) {
            float inL = ch0[i];
            float inR = ch1 ? ch1[i] : inL;
            float mono_in = 0.5f * (inL + inR);

            for (int c = 0; c < nch; c++) {
                float acc = 0.0f;
                for (int k = 0; k < 8; k++) {
                    Comb *cb = &combs[c][k];
                    float y = cb->buf[cb->idx];
                    cb->store = y * damp2 + cb->store * damp1;
                    cb->buf[cb->idx] = mono_in + cb->store * feedback;
                    if (++cb->idx >= cb->size) cb->idx = 0;
                    acc += y;
                }
                for (int k = 0; k < 4; k++) {
                    Allpass *ap = &aps[c][k];
                    float bufout = ap->buf[ap->idx];
                    float out = -acc + bufout;
                    ap->buf[ap->idx] = acc + bufout * 0.5f;
                    if (++ap->idx >= ap->size) ap->idx = 0;
                    acc = out;
                }
                if (c == 0) ch0[i] = dry_gain * inL + wet_gain * acc;
                else ch1[i] = dry_gain * inR + wet_gain * acc;
            }
        }
    }

    for (int c = 0; c < nch; c++) {
        for (int k = 0; k < 8; k++) free(combs[c][k].buf);
        for (int k = 0; k < 4; k++) free(aps[c][k].buf);
    }
}

/* =========================================================================
 * HELPERS
 * ========================================================================= */
static void measure_levels(const float *planar, uint32_t frames, uint32_t channels, float *rms_db, float *peak_db) {
    double sum_sq = 0.0;
    float peak = 0.0f;
    uint64_t total = (uint64_t)frames * (uint64_t)channels;
    for (uint32_t c = 0; c < channels; c++) {
        const float *ch = planar + (size_t)c * (size_t)frames;
        for (uint32_t i = 0; i < frames; i++) {
            float v = ch[i];
            float av = fabsf(v);
            if (av > peak) peak = av;
            sum_sq += (double)v * (double)v;
        }
    }
    double rms = total > 0 ? sqrt(sum_sq / (double)total) : 0.0;
    *rms_db = rms > 1e-6 ? (float)(20.0 * log10(rms)) : -120.0f;
    *peak_db = peak > 1e-6f ? (float)(20.0 * log10((double)peak)) : -120.0f;
}

static inline float soft_limit(float x) {
    /* Transparent unity below 0.94 (-0.54 dBFS), smooth hyperbolic tangent ceiling at 0.989 (-0.1 dBFS) */
    float ax = fabsf(x);
    if (ax <= 0.94f) return x;
    float excess = (ax - 0.94f) / 0.049f;
    float limited = 0.94f + 0.049f * tanhf(excess);
    return x < 0.0f ? -limited : limited;
}

/* =========================================================================
 * MAIN PIPELINE
 * ========================================================================= */
API int32_t afx_process(
    const float *in_planar,
    float *out_planar,
    uint32_t in_frames,
    uint32_t out_frames,
    uint32_t channels,
    uint32_t sample_rate,
    const float *p,
    float *metrics8
) {
    if (!in_planar || !out_planar || !p || in_frames == 0u || out_frames < in_frames) return -1;
    if (channels < 1u || channels > 2u) return -2;
    if (sample_rate < 8000u || sample_rate > 192000u) return -3;

    double sr = (double)sample_rate;
    float in_rms_db = -120.0f, in_peak_db = -120.0f;
    measure_levels(in_planar, in_frames, channels, &in_rms_db, &in_peak_db);

    /* Copy input to output planar buffer (zero-padding tail if out_frames > in_frames) */
    for (uint32_t c = 0; c < channels; c++) {
        float *dst = out_planar + (size_t)c * (size_t)out_frames;
        const float *src = in_planar + (size_t)c * (size_t)in_frames;
        memcpy(dst, src, (size_t)in_frames * sizeof(float));
        if (out_frames > in_frames) {
            memset(dst + in_frames, 0, (size_t)(out_frames - in_frames) * sizeof(float));
        }
    }

    float hp_hz       = p[0];
    float bass_boost  = p[1];
    float eq_bass     = p[2];
    float eq_lowmid   = p[3];
    float eq_mid      = p[4];
    float eq_highmid  = p[5];
    float eq_treble   = p[6];
    float chorus_mix  = p[7];
    float chorus_rate = p[8];
    float chorus_dep  = p[9];
    float echo_mix    = p[10];
    float echo_ms     = p[11];
    float echo_fb     = p[12];
    int   echo_pp     = p[13] >= 0.5f ? 1 : 0;
    float rev_mix     = p[14];
    float rev_room    = p[15];
    float rev_damp    = p[16];
    float width       = p[17];
    float fade_in     = p[18];
    float fade_out    = p[19];
    float gain_db     = p[20];
    int   norm_mode   = (int)(p[21] + 0.5f);
    float norm_target = p[22];
    int   limiter_on  = p[23] >= 0.5f ? 1 : 0;

    /* 1. High-Pass + Bass Boost + 5-Band EQ */
    for (uint32_t c = 0; c < channels; c++) {
        Biquad chain[7];
        bq_highpass(&chain[0], sr, (double)hp_hz, 0.70710678);
        bq_lowshelf(&chain[1], sr, 80.0, (double)bass_boost);
        bq_lowshelf(&chain[2], sr, 100.0, (double)eq_bass);
        bq_peaking(&chain[3], sr, 320.0, 1.0, (double)eq_lowmid);
        bq_peaking(&chain[4], sr, 1000.0, 1.0, (double)eq_mid);
        bq_peaking(&chain[5], sr, 3200.0, 1.0, (double)eq_highmid);
        bq_highshelf(&chain[6], sr, 8500.0, (double)eq_treble);

        int any_active = 0;
        for (int b = 0; b < 7; b++) if (chain[b].active) any_active = 1;
        if (!any_active) continue;

        float *ch = out_planar + (size_t)c * (size_t)out_frames;
        for (uint32_t i = 0; i < out_frames; i++) {
            float s = ch[i];
            for (int b = 0; b < 7; b++) {
                if (chain[b].active) s = bq_step(&chain[b], s);
            }
            ch[i] = s;
        }
    }

    /* 2. Stereo Quadrature Chorus */
    if (chorus_mix > 0.005f) {
        if (chorus_mix > 1.0f) chorus_mix = 1.0f;
        if (chorus_rate < 0.1f) chorus_rate = 0.1f;
        if (chorus_rate > 8.0f) chorus_rate = 8.0f;
        if (chorus_dep < 0.2f) chorus_dep = 0.2f;
        if (chorus_dep > 10.0f) chorus_dep = 10.0f;

        double base_ms = 12.0;
        uint32_t max_d = (uint32_t)((base_ms + chorus_dep + 4.0) * 0.001 * sr) + 8u;
        float *buf = (float *)calloc(max_d, sizeof(float));
        if (buf) {
            float dry = 1.0f - 0.35f * chorus_mix;
            float wet = chorus_mix * 0.65f;
            for (uint32_t c = 0; c < channels; c++) {
                memset(buf, 0, (size_t)max_d * sizeof(float));
                float *ch = out_planar + (size_t)c * (size_t)out_frames;
                uint32_t wr = 0;
                double phase_off = c == 1 ? (PI_D * 0.5) : 0.0;
                for (uint32_t i = 0; i < out_frames; i++) {
                    float x = ch[i];
                    buf[wr] = x;
                    double lfo = sin(TWO_PI_D * (double)chorus_rate * ((double)i / sr) + phase_off);
                    double d_samp = (base_ms + (double)chorus_dep * lfo) * 0.001 * sr;
                    if (d_samp < 1.0) d_samp = 1.0;
                    if (d_samp > (double)(max_d - 3u)) d_samp = (double)(max_d - 3u);
                    double rd = (double)wr - d_samp;
                    while (rd < 0.0) rd += (double)max_d;
                    uint32_t i0 = (uint32_t)rd;
                    uint32_t i1 = (i0 + 1u) % max_d;
                    float frac = (float)(rd - (double)i0);
                    float delayed = buf[i0] * (1.0f - frac) + buf[i1] * frac;
                    ch[i] = dry * x + wet * delayed;
                    if (++wr >= max_d) wr = 0;
                }
            }
            free(buf);
        }
    }

    /* 3. Damped Tape / Ping-Pong Echo */
    if (echo_mix > 0.005f) {
        if (echo_mix > 1.0f) echo_mix = 1.0f;
        if (echo_ms < 20.0f) echo_ms = 20.0f;
        if (echo_ms > 1500.0f) echo_ms = 1500.0f;
        if (echo_fb < 0.0f) echo_fb = 0.0f;
        if (echo_fb > 0.85f) echo_fb = 0.85f;

        uint32_t dlen = (uint32_t)((double)echo_ms * 0.001 * sr + 0.5);
        if (dlen < 16u) dlen = 16u;
        float *dl0 = (float *)calloc(dlen, sizeof(float));
        float *dl1 = channels == 2u ? (float *)calloc(dlen, sizeof(float)) : NULL;
        if (dl0 && (channels == 1u || dl1)) {
            /* Gentle ~4.5 kHz 1-pole lowpass damping in feedback loop */
            float alpha = (float)(1.0 - exp(-TWO_PI_D * 4500.0 / sr));
            float lp0 = 0.0f, lp1 = 0.0f;
            uint32_t idx = 0;
            float *ch0 = out_planar;
            float *ch1 = channels == 2u ? (out_planar + out_frames) : NULL;
            float dry = 1.0f - 0.25f * echo_mix;

            for (uint32_t i = 0; i < out_frames; i++) {
                float x0 = ch0[i];
                float tap0 = dl0[idx];
                lp0 += alpha * (tap0 - lp0);

                if (ch1) {
                    float x1 = ch1[i];
                    float tap1 = dl1[idx];
                    lp1 += alpha * (tap1 - lp1);
                    if (echo_pp) {
                        dl0[idx] = x0 + lp1 * echo_fb;
                        dl1[idx] = x1 + lp0 * echo_fb;
                    } else {
                        dl0[idx] = x0 + lp0 * echo_fb;
                        dl1[idx] = x1 + lp1 * echo_fb;
                    }
                    ch0[i] = dry * x0 + echo_mix * lp0;
                    ch1[i] = dry * x1 + echo_mix * lp1;
                } else {
                    dl0[idx] = x0 + lp0 * echo_fb;
                    ch0[i] = dry * x0 + echo_mix * lp0;
                }
                if (++idx >= dlen) idx = 0;
            }
        }
        free(dl0);
        free(dl1);
    }

    /* 4. Schroeder / Freeverb Reverb */
    if (rev_mix > 0.005f) {
        if (rev_mix > 1.0f) rev_mix = 1.0f;
        if (rev_room < 0.05f) rev_room = 0.05f;
        if (rev_room > 0.96f) rev_room = 0.96f;
        if (rev_damp < 0.0f) rev_damp = 0.0f;
        if (rev_damp > 0.95f) rev_damp = 0.95f;
        freeverb_apply(
            out_planar,
            channels == 2u ? (out_planar + out_frames) : NULL,
            out_frames, sr, rev_mix, rev_room, rev_damp
        );
    }

    /* 5. Mid/Side Stereo Width (when stereo and != 1.0) */
    if (channels == 2u && fabsf(width - 1.0f) > 0.01f) {
        if (width < 0.0f) width = 0.0f;
        if (width > 2.0f) width = 2.0f;
        float *ch0 = out_planar;
        float *ch1 = out_planar + out_frames;
        for (uint32_t i = 0; i < out_frames; i++) {
            float m = 0.5f * (ch0[i] + ch1[i]);
            float s = 0.5f * (ch0[i] - ch1[i]) * width;
            ch0[i] = m + s;
            ch1[i] = m - s;
        }
    }

    /* 6. Raised-Cosine Fade In & Fade Out */
    if (fade_in > 0.001f) {
        uint32_t fi = (uint32_t)((double)fade_in * sr + 0.5);
        if (fi > out_frames) fi = out_frames;
        for (uint32_t i = 0; i < fi; i++) {
            float g = 0.5f * (1.0f - cosf((float)(PI_D * (double)i / (double)fi)));
            for (uint32_t c = 0; c < channels; c++) out_planar[(size_t)c * out_frames + i] *= g;
        }
    }
    if (fade_out > 0.001f) {
        uint32_t fo = (uint32_t)((double)fade_out * sr + 0.5);
        if (fo > out_frames) fo = out_frames;
        uint32_t start = out_frames - fo;
        for (uint32_t i = 0; i < fo; i++) {
            float g = 0.5f * (1.0f + cosf((float)(PI_D * (double)i / (double)fo)));
            for (uint32_t c = 0; c < channels; c++) out_planar[(size_t)c * out_frames + start + i] *= g;
        }
    }

    /* 7. Output Gain & Normalization (Peak or RMS Loudness) */
    float mul = fabsf(gain_db) > 0.05f ? powf(10.0f, gain_db / 20.0f) : 1.0f;
    if (norm_mode == 1 || norm_mode == 2) {
        float cur_rms = -120.0f, cur_peak = -120.0f;
        measure_levels(out_planar, out_frames, channels, &cur_rms, &cur_peak);
        if (norm_mode == 1 && cur_peak > -90.0f) {
            float tdb = norm_target;
            if (tdb > -0.1f) tdb = -0.1f;
            if (tdb < -24.0f) tdb = -24.0f;
            mul *= powf(10.0f, (tdb - cur_peak) / 20.0f);
        } else if (norm_mode == 2 && cur_rms > -90.0f) {
            float tdb = norm_target;
            if (tdb > -6.0f) tdb = -6.0f;
            if (tdb < -30.0f) tdb = -30.0f;
            /* Cap upward boost at +24 dB so quiet room noise isn't blown up wildly */
            float delta = tdb - cur_rms;
            if (delta > 24.0f) delta = 24.0f;
            if (delta < -24.0f) delta = -24.0f;
            mul *= powf(10.0f, delta / 20.0f);
        }
    }

    float max_pre_lim = 0.0f;
    for (uint32_t c = 0; c < channels; c++) {
        float *ch = out_planar + (size_t)c * (size_t)out_frames;
        for (uint32_t i = 0; i < out_frames; i++) {
            float v = ch[i] * mul;
            float av = fabsf(v);
            if (av > max_pre_lim) max_pre_lim = av;
            if (limiter_on) {
                v = soft_limit(v);
            } else {
                if (v > 1.0f) v = 1.0f;
                else if (v < -1.0f) v = -1.0f;
            }
            ch[i] = v;
        }
    }

    float out_rms_db = -120.0f, out_peak_db = -120.0f;
    measure_levels(out_planar, out_frames, channels, &out_rms_db, &out_peak_db);
    float pre_lim_db = max_pre_lim > 1e-6f ? (float)(20.0 * log10((double)max_pre_lim)) : -120.0f;
    float gr_db = pre_lim_db > out_peak_db ? (pre_lim_db - out_peak_db) : 0.0f;

    if (metrics8) {
        metrics8[0] = in_rms_db;
        metrics8[1] = in_peak_db;
        metrics8[2] = out_rms_db;
        metrics8[3] = out_peak_db;
        metrics8[4] = gr_db;
        metrics8[5] = 0.0f;
        metrics8[6] = 0.0f;
        metrics8[7] = 0.0f;
    }
    return 0;
}

/* Waveform peak envelope (0..1) across `bins` buckets */
API int32_t afx_peaks(const float *planar, uint32_t frames, uint32_t channels, float *out_peaks, uint32_t bins) {
    if (!planar || !out_peaks || frames == 0u || channels < 1u || bins == 0u) return -1;
    for (uint32_t b = 0; b < bins; b++) {
        uint32_t s = (uint32_t)(((uint64_t)b * frames) / bins);
        uint32_t e = (uint32_t)(((uint64_t)(b + 1u) * frames) / bins);
        if (e <= s) e = s + 1u;
        if (e > frames) e = frames;
        float pk = 0.0f;
        for (uint32_t c = 0; c < channels; c++) {
            const float *ch = planar + (size_t)c * (size_t)frames;
            for (uint32_t i = s; i < e; i++) {
                float a = fabsf(ch[i]);
                if (a > pk) pk = a;
            }
        }
        out_peaks[b] = pk > 1.0f ? 1.0f : pk;
    }
    return 0;
}

/*
 * bpmkey.c — Compact MIR DSP engine for SuperUtils BPM & Key Detector (#11).
 * Compiled to WebAssembly (wasm32-wasi reactor) via Zig cc -O3 (~18 KB).
 *
 * Algorithms:
 *  1. Tempo (BPM): Hann-windowed 1024-pt Radix-2 FFT -> sub-band weighted log-compressed
 *     SuperFlux spectral-flux onset novelty -> local adaptive threshold -> normalized
 *     autocorrelation + harmonic comb filter (60..200 BPM) with log-Gaussian perceptual prior,
 *     half-time disambiguation, and parabolic peak refinement.
 *  2. Musical Key & Scale: Hann-windowed 4096-pt FFT -> spectral-peak circular tuning-offset
 *     estimator (±50 cents around A4=440 Hz) -> 12-bin raised-cosine HPCP chromagram (65..2100 Hz)
 *     -> Pearson correlation against all 24 Major & Minor Temperley/Krumhansl key profiles.
 *  3. Loudness & Envelope: integrated RMS dBFS, Peak dBFS, Crest factor dB, 64-bin energy curve.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

#define API __attribute__((visibility("default")))
#define PI_F 3.14159265358979323846f
#define TWO_PI_F 6.28318530717958647692f

/* Maximum analyzed duration after downsampling to ~22050 Hz (180 seconds = ~3.97M samples). */
#define MAX_WORK_SAMPLES (22050u * 180u)

API void *bk_alloc(uint32_t n) { return malloc(n ? n : 1); }
API void bk_free(void *p) { free(p); }

/* In-place iterative Radix-2 Cooley-Tukey FFT (n must be a power of 2). */
static void fft_radix2(float *re, float *im, uint32_t n) {
    uint32_t j = 0;
    for (uint32_t i = 1; i < n; i++) {
        uint32_t bit = n >> 1;
        while (j & bit) { j ^= bit; bit >>= 1; }
        j ^= bit;
        if (i < j) {
            float tr = re[i]; re[i] = re[j]; re[j] = tr;
            float ti = im[i]; im[i] = im[j]; im[j] = ti;
        }
    }
    for (uint32_t len = 2; len <= n; len <<= 1) {
        float ang = -TWO_PI_F / (float)len;
        float wlen_r = cosf(ang);
        float wlen_i = sinf(ang);
        uint32_t half = len >> 1;
        for (uint32_t i = 0; i < n; i += len) {
            float wr = 1.0f, wi = 0.0f;
            for (uint32_t k = 0; k < half; k++) {
                uint32_t u = i + k, v = u + half;
                float vr = re[v] * wr - im[v] * wi;
                float vi = re[v] * wi + im[v] * wr;
                re[v] = re[u] - vr;
                im[v] = im[u] - vi;
                re[u] += vr;
                im[u] += vi;
                float nwr = wr * wlen_r - wi * wlen_i;
                wi = wr * wlen_i + wi * wlen_r;
                wr = nwr;
            }
        }
    }
}

static float interp_ac(const float *ac, uint32_t max_lag, float lag) {
    if (lag < 1.0f || lag >= (float)(max_lag - 1)) return 0.0f;
    uint32_t i0 = (uint32_t)lag;
    float frac = lag - (float)i0;
    return ac[i0] * (1.0f - frac) + ac[i0 + 1] * frac;
}

/* Blended Krumhansl-Kessler + Temperley (2007) Major & Minor key templates (C=0 .. B=11). */
static const float MAJ_PROFILE[12] = {
    5.675f, 2.115f, 3.490f, 2.165f, 4.440f, 4.045f,
    2.260f, 4.845f, 2.195f, 3.580f, 1.895f, 3.440f
};
static const float MIN_PROFILE[12] = {
    5.665f, 2.340f, 3.510f, 4.940f, 2.300f, 3.765f,
    2.270f, 4.625f, 3.740f, 2.345f, 2.420f, 3.585f
};

static float pearson12(const float *x, const float *tmpl, int shift) {
    float mx = 0.0f, my = 0.0f;
    for (int i = 0; i < 12; i++) {
        mx += x[i];
        my += tmpl[(i - shift + 12) % 12];
    }
    mx /= 12.0f;
    my /= 12.0f;
    float num = 0.0f, dx = 0.0f, dy = 0.0f;
    for (int i = 0; i < 12; i++) {
        float a = x[i] - mx;
        float b = tmpl[(i - shift + 12) % 12] - my;
        num += a * b;
        dx += a * a;
        dy += b * b;
    }
    float den = sqrtf(dx * dy);
    return den > 1e-12f ? (num / den) : 0.0f;
}

/*
 * Analyze mono Float32 PCM samples and write 92 floats to out_buf:
 *   [0] bpm, [1] bpm_conf, [2..5] bpm alt1/score, alt2/score,
 *   [6] key_idx (0..11 maj, 12..23 min, -1 silent), [7] key_conf,
 *   [8..11] key alt1/r, alt2/r, [12] tuning_cents,
 *   [13] rms_db, [14] peak_db, [15] crest_db,
 *   [16..27] chroma[12], [28..91] energy[64].
 */
API int32_t bk_analyze(const float *mono, uint32_t num_samples, uint32_t sample_rate, float *out_buf) {
    if (!mono || !out_buf || num_samples < 512u) return -1;
    if (sample_rate < 8000u || sample_rate > 384000u) return -2;

    memset(out_buf, 0, sizeof(float) * 92);
    out_buf[6] = -1.0f;
    out_buf[8] = -1.0f;
    out_buf[10] = -1.0f;

    /* 1. Compute global RMS, Peak, DC offset, and 64-bin energy envelope on raw input */
    double sum_x = 0.0;
    for (uint32_t i = 0; i < num_samples; i++) sum_x += (double)mono[i];
    float dc = (float)(sum_x / (double)num_samples);

    double sum_sq = 0.0;
    float peak = 0.0f;
    float env[64];
    float env_max = 1e-9f;
    uint32_t seg = num_samples / 64u;
    if (seg < 1u) seg = 1u;
    for (int b = 0; b < 64; b++) {
        uint32_t s0 = (uint32_t)(((uint64_t)b * num_samples) / 64u);
        uint32_t s1 = (uint32_t)(((uint64_t)(b + 1) * num_samples) / 64u);
        double bsq = 0.0;
        for (uint32_t i = s0; i < s1; i++) {
            float v = mono[i] - dc;
            float av = fabsf(v);
            if (av > peak) peak = av;
            bsq += (double)v * (double)v;
        }
        sum_sq += bsq;
        float rms_b = (s1 > s0) ? sqrtf((float)(bsq / (double)(s1 - s0))) : 0.0f;
        env[b] = rms_b;
        if (rms_b > env_max) env_max = rms_b;
    }
    float rms = sqrtf((float)(sum_sq / (double)num_samples));
    float rms_db = rms > 1e-7f ? (20.0f * log10f(rms)) : -120.0f;
    float peak_db = peak > 1e-7f ? (20.0f * log10f(peak)) : -120.0f;
    out_buf[13] = rms_db;
    out_buf[14] = peak_db;
    out_buf[15] = peak > 1e-7f ? (peak_db - rms_db) : 0.0f;
    for (int b = 0; b < 64; b++) out_buf[28 + b] = env[b] / env_max;

    if (rms < 1e-5f) {
        /* Effectively silent track */
        return 0;
    }

    /* 2. Downsample to ~22050 Hz if sample_rate > 24000 Hz (cap at 180 s for speed/RAM) */
    float sr = (float)sample_rate;
    uint32_t work_n = num_samples;
    float *work = NULL;
    if (sample_rate > 24000u) {
        float target_sr = 22050.0f;
        double ratio = (double)sample_rate / (double)target_sr;
        uint32_t max_in = (uint32_t)((double)MAX_WORK_SAMPLES * ratio);
        uint32_t use_in = num_samples < max_in ? num_samples : max_in;
        work_n = (uint32_t)((double)use_in / ratio);
        if (work_n < 512u) work_n = 512u;
        work = (float *)malloc(sizeof(float) * work_n);
        if (!work) return -3;
        int tap = (int)(ratio + 0.5);
        if (tap < 1) tap = 1;
        for (uint32_t i = 0; i < work_n; i++) {
            double pos = (double)i * ratio;
            uint32_t idx = (uint32_t)pos;
            float acc = 0.0f;
            int cnt = 0;
            for (int k = 0; k < tap && (idx + (uint32_t)k) < num_samples; k++) {
                acc += (mono[idx + (uint32_t)k] - dc);
                cnt++;
            }
            work[i] = cnt ? (acc / (float)cnt) : 0.0f;
        }
        sr = target_sr;
    } else {
        if (work_n > MAX_WORK_SAMPLES) work_n = MAX_WORK_SAMPLES;
        work = (float *)malloc(sizeof(float) * work_n);
        if (!work) return -3;
        for (uint32_t i = 0; i < work_n; i++) work[i] = mono[i] - dc;
    }

    /* =========================================================================
     * 3. TEMPO (BPM) DETECTION
     * ========================================================================= */
    const uint32_t N_BPM = 1024u;
    const uint32_t HOP_BPM = 256u;
    if (work_n >= N_BPM + HOP_BPM * 16u) {
        uint32_t n_frames = (work_n - N_BPM) / HOP_BPM + 1u;
        float *nov = (float *)calloc(n_frames, sizeof(float));
        float *re = (float *)malloc(sizeof(float) * N_BPM);
        float *im = (float *)malloc(sizeof(float) * N_BPM);
        float *win = (float *)malloc(sizeof(float) * N_BPM);
        float *prev1 = (float *)calloc(N_BPM / 2u, sizeof(float));
        float *prev2 = (float *)calloc(N_BPM / 2u, sizeof(float));
        if (nov && re && im && win && prev1 && prev2) {
            for (uint32_t i = 0; i < N_BPM; i++) {
                win[i] = 0.5f * (1.0f - cosf(TWO_PI_F * (float)i / (float)(N_BPM - 1u)));
            }
            float bin_hz = sr / (float)N_BPM;
            uint32_t half = N_BPM / 2u;

            /* 5 perceptual octave bands so bass kicks (few FFT bins) and broadband snares
               (hundreds of FFT bins) contribute balanced onset energy (standard MIR sub-band SuperFlux). */
            static const float BAND_HI[5] = { 180.0f, 500.0f, 1500.0f, 4000.0f, 10500.0f };
            static const float BAND_W[5]  = { 2.2f,   1.5f,   1.2f,    0.85f,   0.45f    };
            uint32_t band_lo[5], band_hi[5];
            uint32_t cur_k = 2u;
            for (int b = 0; b < 5; b++) {
                band_lo[b] = cur_k;
                uint32_t hi_k = (uint32_t)(BAND_HI[b] / bin_hz + 0.5f);
                if (hi_k > half) hi_k = half;
                if (hi_k <= cur_k) hi_k = cur_k + 1u < half ? cur_k + 1u : half;
                band_hi[b] = hi_k;
                cur_k = hi_k;
            }

            for (uint32_t f = 0; f < n_frames; f++) {
                uint32_t off = f * HOP_BPM;
                for (uint32_t i = 0; i < N_BPM; i++) {
                    re[i] = work[off + i] * win[i];
                    im[i] = 0.0f;
                }
                fft_radix2(re, im, N_BPM);
                float flux = 0.0f;
                for (int b = 0; b < 5; b++) {
                    float bsum = 0.0f;
                    uint32_t bcnt = band_hi[b] > band_lo[b] ? (band_hi[b] - band_lo[b]) : 1u;
                    for (uint32_t k = band_lo[b]; k < band_hi[b]; k++) {
                        float mag = sqrtf(re[k] * re[k] + im[k] * im[k]);
                        float lm = logf(1.0f + 10.0f * mag);
                        float ref = prev1[k] > prev2[k] ? prev1[k] : prev2[k];
                        float diff = lm - ref;
                        if (diff > 0.0f && f >= 2u) bsum += diff;
                        prev2[k] = prev1[k];
                        prev1[k] = lm;
                    }
                    flux += BAND_W[b] * (bsum / (float)bcnt);
                }
                nov[f] = flux;
            }

            /* Local adaptive mean subtraction + half-wave rectification */
            float *nov_clean = (float *)calloc(n_frames, sizeof(float));
            if (nov_clean) {
                const int W = 8;
                double nov_energy = 0.0;
                for (uint32_t f = 0; f < n_frames; f++) {
                    uint32_t a = f > (uint32_t)W ? f - (uint32_t)W : 0u;
                    uint32_t b = (f + (uint32_t)W + 1u) < n_frames ? (f + (uint32_t)W + 1u) : n_frames;
                    float sum = 0.0f;
                    for (uint32_t j = a; j < b; j++) sum += nov[j];
                    float v = nov[f] - sum / (float)(b - a);
                    if (v < 0.0f) v = 0.0f;
                    nov_clean[f] = v;
                    nov_energy += (double)v * (double)v;
                }

                if (nov_energy > 1e-6) {
                    float fps = sr / (float)HOP_BPM;
                    /* Need autocorrelation up to 4x lag of 60 BPM = 4 seconds */
                    uint32_t max_lag = (uint32_t)(fps * 4.2f) + 4u;
                    if (max_lag > n_frames - 1u) max_lag = n_frames - 1u;
                    float *ac = (float *)calloc(max_lag + 1u, sizeof(float));
                    if (ac) {
                        double ac0 = 0.0;
                        for (uint32_t f = 0; f < n_frames; f++) ac0 += (double)nov_clean[f] * (double)nov_clean[f];
                        ac[0] = 1.0f;
                        for (uint32_t lag = 1; lag <= max_lag; lag++) {
                            double s = 0.0;
                            uint32_t lim = n_frames - lag;
                            for (uint32_t f = 0; f < lim; f++) s += (double)nov_clean[f] * (double)nov_clean[f + lag];
                            /* Unbiased normalization slightly dampened at huge lags */
                            float norm = (float)(ac0 * ((double)lim / (double)n_frames));
                            ac[lag] = norm > 1e-12f ? (float)(s / (double)norm) : 0.0f;
                        }

                        /* Score candidates from 60.0 to 200.0 BPM in 0.5 BPM steps */
                        const int N_CAND = 281;
                        float scores[281];
                        float bpms[281];
                        float raw_ac1[281];
                        float max_score = 0.0f;
                        int best_i = 0;

                        for (int i = 0; i < N_CAND; i++) {
                            float bpm = 60.0f + 0.5f * (float)i;
                            bpms[i] = bpm;
                            float lag = fps * 60.0f / bpm;
                            float a1 = interp_ac(ac, max_lag, lag);
                            float a2 = interp_ac(ac, max_lag, lag * 2.0f);
                            float a3 = interp_ac(ac, max_lag, lag * 3.0f);
                            float a4 = interp_ac(ac, max_lag, lag * 4.0f);
                            float comb = a1 + 0.50f * a2 + 0.25f * a3 + 0.15f * a4;
                            /* Ellis perceptual tempo prior centered at 120 BPM (sigma = 0.75 octaves) */
                            float oct = log2f(bpm / 120.0f);
                            float prior = expf(-0.5f * (oct * oct) / (0.75f * 0.75f));
                            float sc = comb * prior;
                            scores[i] = sc;
                            raw_ac1[i] = a1;
                            if (sc > max_score) { max_score = sc; best_i = i; }
                        }

                        /* Half-time disambiguation: if 2*bpm <= 195 and ac(lag/2) is strong relative to ac(lag),
                           prefer the double-time tempo (prevents 174 BPM DnB from locking to 87 BPM while keeping
                           true slow 70-95 BPM ballads with light 8th-note hi-hats intact). */
                        float chosen_bpm = bpms[best_i];
                        if (chosen_bpm * 2.0f <= 195.0f) {
                            float dbl_lag = fps * 60.0f / (chosen_bpm * 2.0f);
                            float ac_half = interp_ac(ac, max_lag, dbl_lag);
                            if (ac_half > 0.62f * raw_ac1[best_i] && ac_half > 0.25f) {
                                int dbl_i = (int)((chosen_bpm * 2.0f - 60.0f) * 2.0f + 0.5f);
                                if (dbl_i >= 0 && dbl_i < N_CAND) best_i = dbl_i;
                            }
                        }

                        /* Parabolic refinement on ac[] around the exact winning lag for sub-0.1 BPM precision */
                        float exact_bpm = bpms[best_i];
                        float best_lag = fps * 60.0f / exact_bpm;
                        int lc = (int)(best_lag + 0.5f);
                        if (lc >= 2 && (uint32_t)(lc + 2) <= max_lag) {
                            /* Find local maximum within ±2 integer lags */
                            int pk = lc;
                            for (int d = -2; d <= 2; d++) {
                                if (ac[lc + d] > ac[pk]) pk = lc + d;
                            }
                            if (pk > 1 && (uint32_t)(pk + 1) <= max_lag) {
                                float y0 = ac[pk - 1], y1 = ac[pk], y2 = ac[pk + 1];
                                float denom = y0 - 2.0f * y1 + y2;
                                float delta = fabsf(denom) > 1e-7f ? (0.5f * (y0 - y2) / denom) : 0.0f;
                                if (delta > 0.5f) delta = 0.5f;
                                if (delta < -0.5f) delta = -0.5f;
                                float refined_lag = (float)pk + delta;
                                if (refined_lag > 1.0f) {
                                    float cand = fps * 60.0f / refined_lag;
                                    if (cand >= 58.0f && cand <= 205.0f) exact_bpm = cand;
                                }
                            }
                        }

                        /* Collect top 2 alternative local peaks (at least ±4 BPM away) */
                        int alt1 = -1, alt2 = -1;
                        float s1 = -1.0f, s2 = -1.0f;
                        for (int i = 1; i < N_CAND - 1; i++) {
                            if (scores[i] < scores[i - 1] || scores[i] < scores[i + 1]) continue;
                            if (fabsf(bpms[i] - exact_bpm) < 4.0f) continue;
                            if (scores[i] > s1) {
                                s2 = s1; alt2 = alt1;
                                s1 = scores[i]; alt1 = i;
                            } else if (scores[i] > s2 && (alt1 < 0 || fabsf(bpms[i] - bpms[alt1]) >= 4.0f)) {
                                s2 = scores[i]; alt2 = i;
                            }
                        }

                        float pk_ac = interp_ac(ac, max_lag, fps * 60.0f / exact_bpm);
                        if (pk_ac > 0.08f) {
                            float conf = pk_ac / 0.65f;
                            if (conf > 1.0f) conf = 1.0f;
                            if (conf < 0.0f) conf = 0.0f;
                            out_buf[0] = exact_bpm;
                            out_buf[1] = conf;
                            if (alt1 >= 0) { out_buf[2] = bpms[alt1]; out_buf[3] = max_score > 1e-6f ? (s1 / max_score) : 0.0f; }
                            if (alt2 >= 0) { out_buf[4] = bpms[alt2]; out_buf[5] = max_score > 1e-6f ? (s2 / max_score) : 0.0f; }
                        }
                        free(ac);
                    }
                }
                free(nov_clean);
            }
        }
        free(nov); free(re); free(im); free(win); free(prev1); free(prev2);
    }

    /* =========================================================================
     * 4. MUSICAL KEY & SCALE DETECTION (HPCP Chromagram + Tuning Estimation)
     * ========================================================================= */
    const uint32_t N_KEY = 4096u;
    const uint32_t HOP_KEY = 2048u;
    if (work_n >= N_KEY) {
        uint32_t n_frames = (work_n - N_KEY) / HOP_KEY + 1u;
        float *re = (float *)malloc(sizeof(float) * N_KEY);
        float *im = (float *)malloc(sizeof(float) * N_KEY);
        float *win = (float *)malloc(sizeof(float) * N_KEY);
        float *mag = (float *)malloc(sizeof(float) * (N_KEY / 2u));
        if (re && im && win && mag) {
            for (uint32_t i = 0; i < N_KEY; i++) {
                win[i] = 0.5f * (1.0f - cosf(TWO_PI_F * (float)i / (float)(N_KEY - 1u)));
            }
            float bin_hz = sr / (float)N_KEY;
            uint32_t k_min = (uint32_t)(65.0f / bin_hz);
            uint32_t k_max = (uint32_t)(2100.0f / bin_hz);
            if (k_min < 2u) k_min = 2u;
            if (k_max >= N_KEY / 2u - 1u) k_max = N_KEY / 2u - 2u;

            /* Pass 1: estimate global tuning deviation via circular mean of semitone fractional deviations */
            double tune_cos = 0.0, tune_sin = 0.0;
            /* Also accumulate raw high-res 36-bin chroma (3 sub-bins per semitone) in one pass! */
            double chroma36[36];
            memset(chroma36, 0, sizeof(chroma36));

            for (uint32_t f = 0; f < n_frames; f++) {
                uint32_t off = f * HOP_KEY;
                for (uint32_t i = 0; i < N_KEY; i++) {
                    re[i] = work[off + i] * win[i];
                    im[i] = 0.0f;
                }
                fft_radix2(re, im, N_KEY);
                for (uint32_t k = k_min - 1u; k <= k_max + 1u; k++) {
                    mag[k] = sqrtf(re[k] * re[k] + im[k] * im[k]);
                }
                for (uint32_t k = k_min; k <= k_max; k++) {
                    float m = mag[k];
                    if (m <= 1e-4f || m < mag[k - 1] || m < mag[k + 1]) continue;
                    /* Quadratic interpolation of spectral peak frequency */
                    float denom = mag[k - 1] - 2.0f * m + mag[k + 1];
                    float delta = fabsf(denom) > 1e-9f ? (0.5f * (mag[k - 1] - mag[k + 1]) / denom) : 0.0f;
                    if (delta > 0.5f) delta = 0.5f;
                    if (delta < -0.5f) delta = -0.5f;
                    float hz = ((float)k + delta) * bin_hz;
                    if (hz < 60.0f) continue;

                    float midi = 69.0f + 12.0f * log2f(hz / 440.0f);
                    float nearest = floorf(midi + 0.5f);
                    float dev = midi - nearest; /* in [-0.5, +0.5] semitones */
                    float w = logf(1.0f + 5.0f * m);
                    tune_cos += (double)w * cos((double)(dev * TWO_PI_F));
                    tune_sin += (double)w * sin((double)(dev * TWO_PI_F));

                    float pc = fmodf(midi, 12.0f);
                    if (pc < 0.0f) pc += 12.0f;
                    float pos36 = pc * 3.0f;
                    int b0 = ((int)floorf(pos36)) % 36;
                    if (b0 < 0) b0 += 36;
                    int b1 = (b0 + 1) % 36;
                    float frac = pos36 - floorf(pos36);
                    chroma36[b0] += (double)w * (1.0 - (double)frac);
                    chroma36[b1] += (double)w * (double)frac;
                }
            }

            float tuning_semis = 0.0f;
            if (tune_cos * tune_cos + tune_sin * tune_sin > 1e-9) {
                tuning_semis = (float)(atan2(tune_sin, tune_cos) / (double)TWO_PI_F);
            }
            out_buf[12] = tuning_semis * 100.0f;

            /* Collapse 36-bin tuning-adjusted chromagram into 12 pitch classes with raised-cosine window */
            float chroma[12];
            memset(chroma, 0, sizeof(chroma));
            float chroma_sum = 0.0f;
            for (int b = 0; b < 36; b++) {
                float pc_adj = ((float)b / 3.0f) - tuning_semis;
                while (pc_adj < 0.0f) pc_adj += 12.0f;
                while (pc_adj >= 12.0f) pc_adj -= 12.0f;
                for (int c = 0; c < 12; c++) {
                    float d = fabsf(pc_adj - (float)c);
                    if (d > 6.0f) d = 12.0f - d;
                    if (d < 0.55f) {
                        float k_w = 0.5f * (1.0f + cosf(PI_F * d / 0.55f));
                        chroma[c] += (float)chroma36[b] * k_w;
                    }
                }
            }
            float chroma_max = 0.0f;
            for (int c = 0; c < 12; c++) {
                chroma_sum += chroma[c];
                if (chroma[c] > chroma_max) chroma_max = chroma[c];
            }

            if (chroma_sum > 1e-6f) {
                for (int c = 0; c < 12; c++) out_buf[16 + c] = chroma[c] / chroma_max;

                /* Correlate against all 24 Major (0..11) and Minor (12..23) templates */
                float corrs[24];
                for (int s = 0; s < 12; s++) {
                    corrs[s] = pearson12(chroma, MAJ_PROFILE, s);
                    corrs[12 + s] = pearson12(chroma, MIN_PROFILE, s);
                }

                /* Top 3 keys */
                int top_idx[3] = { -1, -1, -1 };
                float top_val[3] = { -2.0f, -2.0f, -2.0f };
                for (int k = 0; k < 24; k++) {
                    if (corrs[k] > top_val[0]) {
                        top_val[2] = top_val[1]; top_idx[2] = top_idx[1];
                        top_val[1] = top_val[0]; top_idx[1] = top_idx[0];
                        top_val[0] = corrs[k];   top_idx[0] = k;
                    } else if (corrs[k] > top_val[1]) {
                        top_val[2] = top_val[1]; top_idx[2] = top_idx[1];
                        top_val[1] = corrs[k];   top_idx[1] = k;
                    } else if (corrs[k] > top_val[2]) {
                        top_val[2] = corrs[k];   top_idx[2] = k;
                    }
                }

                if (top_idx[0] >= 0 && top_val[0] > 0.10f) {
                    float margin = top_val[0] - (top_val[1] > 0.0f ? top_val[1] : 0.0f);
                    float conf = 0.55f * (top_val[0] / 0.85f) + 0.45f * (margin / 0.25f);
                    if (conf > 1.0f) conf = 1.0f;
                    if (conf < 0.05f) conf = 0.05f;
                    out_buf[6] = (float)top_idx[0];
                    out_buf[7] = conf;
                    if (top_idx[1] >= 0) { out_buf[8] = (float)top_idx[1]; out_buf[9] = top_val[1]; }
                    if (top_idx[2] >= 0) { out_buf[10] = (float)top_idx[2]; out_buf[11] = top_val[2]; }
                }
            }
        }
        free(re); free(im); free(win); free(mag);
    }

    free(work);
    return 0;
}

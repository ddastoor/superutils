/* Colour Picker & Namer (potentials #122): the scene's palette, and a colour-blind view of the scene.
 * Both are whole-image loops, so by the WASM-first rule they live here, in the module already on the site.
 * Included at the tail of imgproc.c, so u8(), CLAMP, s2l[]/init_s2l(), l2s() and qsort are in scope. */

/* The scene's palette: k-means over the pixels (k ≤ 16), the same RGB k-means and deterministic
 * luminance-quantile seeding as kmeans_quantize, but it RETURNS the cluster colours and their pixel
 * shares instead of recolouring the image. out = k groups of {r, g, b, count}; the return value is the
 * number of non-empty clusters, written to out sorted by count (the largest share first). */
API int p_palette(const uint8_t *px, int n, int k, int32_t *out) {
    if (k < 1) k = 1; if (k > 16) k = 16;
    if (n <= 0) return 0;
    float c[16][3];
    int samples = n < 40000 ? n : 40000, step = n / samples;
    if (step < 1) step = 1;
    uint64_t *pr = malloc(sizeof(uint64_t) * (size_t)samples);
    for (int i = 0; i < samples; i++) {
        const uint8_t *p = px + (size_t)i * step * 4;
        pr[i] = ((uint64_t)(p[0] * 77 + p[1] * 150 + p[2] * 29) << 32) | (uint32_t)i;
    }
    qsort(pr, (size_t)samples, sizeof(uint64_t), cmp_u64);
    if (k > samples) k = samples;
    for (int i = 0; i < k; i++) {
        int j = (int)(pr[(size_t)((i + 0.5) * samples / k)] & 0xffffffffu);
        const uint8_t *p = px + (size_t)j * step * 4;
        for (int q = 0; q < 3; q++) c[i][q] = p[q];
    }
    free(pr);
    for (int it = 0; it < 12; it++) {
        double s[16][3] = {{0}}; int cnt[16] = {0};
        for (int i = 0; i < samples; i++) {
            const uint8_t *p = px + (size_t)i * step * 4; int best = 0; float bd = 1e30f;
            for (int j = 0; j < k; j++) {
                float d = (p[0] - c[j][0]) * (p[0] - c[j][0]) + (p[1] - c[j][1]) * (p[1] - c[j][1]) + (p[2] - c[j][2]) * (p[2] - c[j][2]);
                if (d < bd) { bd = d; best = j; }
            }
            for (int q = 0; q < 3; q++) s[best][q] += p[q]; cnt[best]++;
        }
        for (int j = 0; j < k; j++) if (cnt[j]) for (int q = 0; q < 3; q++) c[j][q] = (float)(s[j][q] / cnt[j]);
    }
    /* assign every pixel (not just the subsample) so the shares are exact */
    int rgb[16][3]; long count[16] = {0};
    for (int j = 0; j < k; j++) for (int q = 0; q < 3; q++) rgb[j][q] = (int)(c[j][q] + 0.5f);
    for (int i = 0; i < n; i++) {
        const uint8_t *p = px + (size_t)i * 4; int best = 0; float bd = 1e30f;
        for (int j = 0; j < k; j++) {
            float d = (p[0] - c[j][0]) * (p[0] - c[j][0]) + (p[1] - c[j][1]) * (p[1] - c[j][1]) + (p[2] - c[j][2]) * (p[2] - c[j][2]);
            if (d < bd) { bd = d; best = j; }
        }
        count[best]++;
    }
    /* sort the clusters by share, largest first (simple selection sort, k ≤ 16); drop empty ones */
    int order[16]; for (int j = 0; j < k; j++) order[j] = j;
    for (int a = 0; a < k; a++) for (int b = a + 1; b < k; b++) if (count[order[b]] > count[order[a]]) { int t = order[a]; order[a] = order[b]; order[b] = t; }
    int m = 0;
    for (int a = 0; a < k; a++) {
        int j = order[a]; if (count[j] == 0) continue;
        out[m * 4 + 0] = rgb[j][0]; out[m * 4 + 1] = rgb[j][1]; out[m * 4 + 2] = rgb[j][2]; out[m * 4 + 3] = (int32_t)count[j];
        m++;
    }
    return m;
}

/* A colour-blind view of the scene: the simulation of dichromacy by Machado, Oliveira & Fernandes (2009),
 * their precomputed severity-1.0 matrices applied in LINEAR sRGB (as libDaltonLens does), then back to sRGB.
 * kind: 0 protanopia, 1 deuteranopia, 2 tritanopia. The rows of each matrix sum to 1, so a grey stays grey.
 * In place; alpha untouched. */
static const float CVD_M[3][9] = {
    /* protanopia */   { 0.152286f,  1.052583f, -0.204868f,  0.114503f,  0.786281f,  0.099216f, -0.003882f, -0.048116f,  1.051998f },
    /* deuteranopia */ { 0.367322f,  0.860646f, -0.227968f,  0.280085f,  0.672501f,  0.047413f, -0.011820f,  0.042940f,  0.968881f },
    /* tritanopia */   { 1.255528f, -0.076749f, -0.178779f, -0.078411f,  0.930809f,  0.147602f,  0.004733f,  0.691367f,  0.303900f },
};
API void p_cvd(uint8_t *px, int n, int kind) {
    if (kind < 0 || kind > 2) return;
    init_s2l();
    const float *m = CVD_M[kind];
    for (int i = 0; i < n; i++) {
        uint8_t *p = px + (size_t)i * 4;
        float R = s2l[p[0]], G = s2l[p[1]], B = s2l[p[2]];
        float r = m[0] * R + m[1] * G + m[2] * B;
        float g = m[3] * R + m[4] * G + m[5] * B;
        float b = m[6] * R + m[7] * G + m[8] * B;
        p[0] = u8(l2s(r)); p[1] = u8(l2s(g)); p[2] = u8(l2s(b));
    }
}

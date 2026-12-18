/* count.c — count similar small objects (pills, coins, seeds, screws, eggs) in a photo for the Object Counter
 * (potentials #123). Otsu-threshold the luminance; the foreground is the minority side (most photos are a few
 * objects on a plain ground). A distance transform of the foreground, then non-maximum suppression of its peaks
 * at a spacing set by the objects' own size — the median of the peak heights, each ≈ one object's inradius, so
 * it is right even when the objects touch and form one blob (the standard count-by-distance-transform method).
 * The count is a starting point: the tab lets the user tap to add a missing marker or remove a false one, so it
 * is always correctable by hand. Included by imgproc.c, after otsu(). */

static const int32_t *g_count_dt; /* qsort has no context argument — peaks are sorted by their DT value, descending */
static int cmp_peak_desc(const void *a, const void *b) { return g_count_dt[*(const int *)b] - g_count_dt[*(const int *)a]; }
static int cmp_int_asc(const void *a, const void *b) { return *(const int *)a - *(const int *)b; }

/* px RGBA, w×h. invert: -1 the foreground is the minority side (auto), 0 objects brighter than the ground, 1 darker.
 * sens 0..100 nudges the spacing between markers (higher → closer → more objects; 50 is neutral). Writes each
 * object's (x, y) to out (2 int32 each), returns the count (≤ max). */
API int p_count(const uint8_t *px, int w, int h, int invert, int sens, int32_t *out, int max) {
    int n = w * h;
    if (n <= 0 || max <= 0) return 0;
    uint8_t *g = (uint8_t *)malloc(n);
    if (!g) return 0;
    for (int i = 0; i < n; i++) { const uint8_t *p = px + (size_t)i * 4; g[i] = (uint8_t)((77 * p[0] + 150 * p[1] + 29 * p[2]) >> 8); }
    int th = otsu(g, n);
    /* Otsu can land its threshold on the darker spike itself (a hard-edged image is nearly two-valued), so the
     * boundary is inclusive on the dark side (<= th) — else equal-valued object pixels fall out of the mask. */
    long low = 0;
    for (int i = 0; i < n; i++) if (g[i] <= th) low++;
    int fgDark = invert == 1 ? 1 : invert == 0 ? 0 : (low <= (long)n - low); /* foreground = the minority side */
    uint8_t *m = (uint8_t *)malloc(n);
    if (!m) { free(g); return 0; }
    for (int i = 0; i < n; i++) m[i] = (uint8_t)((fgDark ? g[i] <= th : g[i] > th) ? 1 : 0);
    free(g);

    /* distance transform (chamfer 3-4) of the foreground; orthogonal step 3, diagonal 4 (≈ 3 × Euclidean px) */
    int *dt = (int *)malloc(sizeof(int) * n);
    if (!dt) { free(m); return 0; }
    const int INF = 1 << 28;
    for (int i = 0; i < n; i++) dt[i] = m[i] ? INF : 0;
    for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
            int i = y * w + x; if (!m[i]) continue; int v = dt[i];
            if (x > 0) { int c = dt[i - 1] + 3; if (c < v) v = c; }
            if (y > 0) { int c = dt[i - w] + 3; if (c < v) v = c; }
            if (x > 0 && y > 0) { int c = dt[i - w - 1] + 4; if (c < v) v = c; }
            if (x < w - 1 && y > 0) { int c = dt[i - w + 1] + 4; if (c < v) v = c; }
            dt[i] = v;
        }
    for (int y = h - 1; y >= 0; y--)
        for (int x = w - 1; x >= 0; x--) {
            int i = y * w + x; if (!m[i]) continue; int v = dt[i];
            if (x < w - 1) { int c = dt[i + 1] + 3; if (c < v) v = c; }
            if (y < h - 1) { int c = dt[i + w] + 3; if (c < v) v = c; }
            if (x < w - 1 && y < h - 1) { int c = dt[i + w + 1] + 4; if (c < v) v = c; }
            if (x > 0 && y < h - 1) { int c = dt[i + w - 1] + 4; if (c < v) v = c; }
            dt[i] = v;
        }
    free(m);

    /* every local maximum of the distance transform (≥ its 8 neighbours, ≥ 3 ≈ 1 px in — drop single-pixel noise) */
    int pcap = 4096, pn = 0;
    int *pts = (int *)malloc(sizeof(int) * pcap * 2); /* packed x, y */
    int *pdt = (int *)malloc(sizeof(int) * pcap);
    if (!pts || !pdt) { free(pts); free(pdt); free(dt); return 0; }
    for (int y = 0; y < h; y++)
        for (int x = 0; x < w; x++) {
            int i = y * w + x, v = dt[i];
            if (v < 3) continue;
            int mx = 1;
            for (int dy = -1; dy <= 1 && mx; dy++)
                for (int dx = -1; dx <= 1; dx++) {
                    if (!dx && !dy) continue;
                    int xx = x + dx, yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
                    if (dt[yy * w + xx] > v) { mx = 0; break; }
                }
            if (!mx) continue;
            if (pn >= pcap) { pcap *= 2; int *a = (int *)realloc(pts, sizeof(int) * pcap * 2), *b = (int *)realloc(pdt, sizeof(int) * pcap); if (!a || !b) { free(a ? a : pts); free(b ? b : pdt); free(dt); return 0; } pts = a; pdt = b; }
            pts[pn * 2] = x; pts[pn * 2 + 1] = y; pdt[pn] = v; pn++;
        }
    free(dt);
    if (pn == 0) { free(pts); free(pdt); return 0; }

    /* the typical object inradius = the median of the peak heights (each peak ≈ one object's centre — this is
     * robust to objects touching, where the connected-component area would lump several together) */
    int *sorted = (int *)malloc(sizeof(int) * pn);
    if (!sorted) { free(pts); free(pdt); return 0; }
    for (int i = 0; i < pn; i++) sorted[i] = pdt[i];
    qsort(sorted, pn, sizeof(int), cmp_int_asc);
    int Rdt = sorted[pn / 2]; /* in chamfer units (≈ 3 × px) */
    free(sorted);
    if (Rdt < 3) Rdt = 3;
    double Rpx = Rdt / 3.0;
    if (Rpx < 1.5) Rpx = 1.5;
    int tdt = (int)(0.4 * Rdt); if (tdt < 3) tdt = 3; /* a valid object centre is at least this high (drops bridges/noise) */

    /* sort peaks by distance-transform value, descending */
    int *idx = (int *)malloc(sizeof(int) * pn);
    if (!idx) { free(pts); free(pdt); return 0; }
    for (int i = 0; i < pn; i++) idx[i] = i;
    g_count_dt = pdt;
    qsort(idx, pn, sizeof(int), cmp_peak_desc);

    /* non-maximum suppression: accept a peak if no stronger accepted peak is within the object spacing */
    double dmul = 1.0 - (sens - 50) / 100.0; if (dmul < 0.4) dmul = 0.4; if (dmul > 1.8) dmul = 1.8;
    double dpx = 1.4 * Rpx * dmul; if (dpx < 3) dpx = 3;
    double d2 = dpx * dpx;
    int *ax = (int *)malloc(sizeof(int) * max), *ay = (int *)malloc(sizeof(int) * max);
    if (!ax || !ay) { free(ax); free(ay); free(idx); free(pts); free(pdt); return 0; }
    int k = 0;
    for (int s = 0; s < pn && k < max; s++) {
        int pi = idx[s];
        if (pdt[pi] < tdt) break; /* sorted desc: nothing weaker can be an object centre */
        int x = pts[pi * 2], y = pts[pi * 2 + 1], keep = 1;
        for (int j = 0; j < k; j++) { double ddx = x - ax[j], ddy = y - ay[j]; if (ddx * ddx + ddy * ddy < d2) { keep = 0; break; } }
        if (!keep) continue;
        ax[k] = x; ay[k] = y; out[k * 2] = x; out[k * 2 + 1] = y; k++;
    }
    free(ax); free(ay); free(idx); free(pts); free(pdt);
    return k;
}

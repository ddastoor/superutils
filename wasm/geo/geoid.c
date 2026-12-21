/* geoid.c — GeographicLib's 12-point bicubic & bilinear EGM96 PGM geoid evaluator for the Altitude & Trek Helper tab
 * (potentials #243).
 *
 * Reads the official public-domain EGM96 15' PGM grid (geoids/egm96-15.pgm, 1440 x 721, 16-bit big-endian, Offset -108,
 * Scale 0.003; as distributed by GeographicLib) loaded lazily into WASM memory on first use and freed on tab leave.
 *
 * The 12-point bicubic transfer matrices (c3, c3n, c3s) and pole-extension indexing are ported directly from Charles
 * Karney's GeographicLib Geoid.cpp (MIT license): RMS error 7 mm, max error 0.169 m over the entire globe, with exact
 * longitude independence at both poles.
 */
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define API __attribute__((visibility("default")))

extern double *g_out(void); /* shared answer buffer in glue.c */

static uint8_t *pgm_buf = NULL;
static int pgm_cap = 0;
static const uint8_t *grid_data = NULL;
static int grid_w = 0, grid_h = 0;
static double grid_offset = 0.0, grid_scale = 0.0;

/* Interior 12-point bicubic stencil (GeographicLib Geoid::c3_, c0_ = 240) */
static const int C0 = 240;
static const int C3[120] = {
      9, -18, -88,    0,  96,   90,   0,   0, -60, -20,
     -9,  18,   8,    0, -96,   30,   0,   0,  60, -20,
      9, -88, -18,   90,  96,    0, -20, -60,   0,   0,
    186, -42, -42, -150, -96, -150,  60,  60,  60,  60,
     54, 162, -78,   30, -24,  -90, -60,  60, -60,  60,
     -9, -32,  18,   30,  24,    0,  20, -60,   0,   0,
     -9,   8,  18,   30, -96,    0, -20,  60,   0,   0,
     54, -78, 162,  -90, -24,   30,  60, -60,  60, -60,
    -54,  78,  78,   90, 144,   90, -60, -60, -60, -60,
      9,  -8, -18,  -30, -24,    0,  20,  60,   0,   0,
     -9,  18, -32,    0,  24,   30,   0,   0, -60,  20,
      9, -18,  -8,    0, -24,  -30,   0,   0,  60,  20,
};

/* North-pole row stencil (GeographicLib Geoid::c3n_, c0n_ = 372): independent of x at y = 0 */
static const int C0N = 372;
static const int C3N[120] = {
      0, 0, -131, 0,  138,  144, 0,   0, -102, -31,
      0, 0,    7, 0, -138,   42, 0,   0,  102, -31,
     62, 0,  -31, 0,    0,  -62, 0,   0,    0,  31,
    124, 0,  -62, 0,    0, -124, 0,   0,    0,  62,
    124, 0,  -62, 0,    0, -124, 0,   0,    0,  62,
     62, 0,  -31, 0,    0,  -62, 0,   0,    0,  31,
      0, 0,   45, 0, -183,   -9, 0,  93,   18,   0,
      0, 0,  216, 0,   33,   87, 0, -93,   12, -93,
      0, 0,  156, 0,  153,   99, 0, -93,  -12, -93,
      0, 0,  -45, 0,   -3,    9, 0,  93,  -18,   0,
      0, 0,  -55, 0,   48,   42, 0,   0,  -84,  31,
      0, 0,   -7, 0,  -48,  -42, 0,   0,   84,  31,
};

/* South-pole row stencil (GeographicLib Geoid::c3s_, c0s_ = 372): independent of x at y = 1 */
static const int C0S = 372;
static const int C3S[120] = {
     18,  -36, -122,   0,  120,  135, 0,   0,  -84, -31,
    -18,   36,   -2,   0, -120,   51, 0,   0,   84, -31,
     36, -165,  -27,  93,  147,   -9, 0, -93,   18,   0,
    210,   45, -111, -93,  -57, -192, 0,  93,   12,  93,
    162,  141,  -75, -93, -129, -180, 0,  93,  -12,  93,
    -36,  -21,   27,  93,   39,    9, 0, -93,  -18,   0,
      0,    0,   62,   0,    0,   31, 0,   0,    0, -31,
      0,    0,  124,   0,    0,   62, 0,   0,    0, -62,
      0,    0,  124,   0,    0,   62, 0,   0,    0, -62,
      0,    0,   62,   0,    0,   31, 0,   0,    0, -31,
    -18,   36,  -64,   0,   66,   51, 0,   0, -102,  31,
     18,  -36,    2,   0,  -66,  -51, 0,   0,  102,  31,
};

/* Allocate (or reuse) a buffer of `len` bytes in WASM memory for the host to write the PGM bytes into. */
API uint8_t *g_geoid_alloc(int len) {
    if (len <= 0 || len > 32 * 1024 * 1024) return NULL;
    if (len > pgm_cap) {
        uint8_t *p = (uint8_t *) realloc(pgm_buf, (size_t) len);
        if (!p) return NULL;
        pgm_buf = p;
        pgm_cap = len;
    }
    grid_data = NULL;
    grid_w = grid_h = 0;
    return pgm_buf;
}

/* Free the PGM buffer (called on tab leave so the ~2.1 MB grid is not held in memory). */
API void g_geoid_free(void) {
    free(pgm_buf);
    pgm_buf = NULL;
    pgm_cap = 0;
    grid_data = NULL;
    grid_w = grid_h = 0;
    grid_offset = grid_scale = 0.0;
}

API int g_geoid_loaded(void) { return grid_data != NULL ? 1 : 0; }

/* Parse an ASCII decimal float (e.g. "-108" or "0.003") without pulling in locale-heavy strtod. */
static int parse_num(const char *s, double *out_v) {
    while (*s == ' ' || *s == '\t') s++;
    int neg = 0;
    if (*s == '-') { neg = 1; s++; }
    else if (*s == '+') s++;
    if (*s < '0' || *s > '9') return 0;
    double v = 0.0;
    while (*s >= '0' && *s <= '9') { v = v * 10.0 + (*s - '0'); s++; }
    if (*s == '.') {
        s++;
        double f = 0.1;
        while (*s >= '0' && *s <= '9') { v += (*s - '0') * f; f *= 0.1; s++; }
    }
    *out_v = neg ? -v : v;
    return 1;
}

static int parse_int(const char *s, int *out_v, const char **endp) {
    while (*s == ' ' || *s == '\t' || *s == '\r' || *s == '\n') s++;
    if (*s < '0' || *s > '9') return 0;
    int v = 0;
    while (*s >= '0' && *s <= '9') {
        if (v > 10000000) return 0;
        v = v * 10 + (*s - '0');
        s++;
    }
    *out_v = v;
    if (endp) *endp = s;
    return 1;
}

/* Parse the PGM header in pgm_buf[0..len). Returns 1 on valid GeographicLib 16-bit PGM, 0 otherwise. */
API int g_geoid_load(int len) {
    grid_data = NULL;
    grid_w = grid_h = 0;
    if (!pgm_buf || len < 16 || len > pgm_cap) return 0;
    if (pgm_buf[0] != 'P' || pgm_buf[1] != '5' || (pgm_buf[2] != '\n' && pgm_buf[2] != '\r' && pgm_buf[2] != ' ')) return 0;

    double offset = 0.0, scale = 0.0;
    int has_offset = 0, has_scale = 0;
    int w = 0, h = 0, maxval = 0;
    int p = 2;
    /* Scan lines until width, height, and maxval are read */
    while (p < len && (!w || !h || !maxval)) {
        while (p < len && (pgm_buf[p] == ' ' || pgm_buf[p] == '\t' || pgm_buf[p] == '\r' || pgm_buf[p] == '\n')) p++;
        if (p >= len) return 0;
        if (pgm_buf[p] == '#') {
            int start = p + 1;
            while (p < len && pgm_buf[p] != '\n') p++;
            char line[128];
            int n = p - start;
            if (n > 127) n = 127;
            memcpy(line, pgm_buf + start, (size_t) n);
            line[n] = '\0';
            const char *s = line;
            while (*s == ' ' || *s == '\t') s++;
            if (strncmp(s, "Offset", 6) == 0 && (s[6] == ' ' || s[6] == '\t')) {
                has_offset = parse_num(s + 7, &offset);
            } else if (strncmp(s, "Scale", 5) == 0 && (s[5] == ' ' || s[5] == '\t')) {
                has_scale = parse_num(s + 6, &scale);
            }
            if (p < len && pgm_buf[p] == '\n') p++;
            continue;
        }
        /* Numeric header token(s): width, height, maxval */
        int tok_start = p;
        while (p < len && pgm_buf[p] != '\n' && pgm_buf[p] != '#') p++;
        char line[64];
        int n = p - tok_start;
        if (n > 63) n = 63;
        memcpy(line, pgm_buf + tok_start, (size_t) n);
        line[n] = '\0';
        const char *cur = line, *next = NULL;
        while (*cur) {
            int val = 0;
            if (!parse_int(cur, &val, &next)) break;
            if (!w) w = val;
            else if (!h) h = val;
            else if (!maxval) maxval = val;
            cur = next;
        }
        if (p < len && pgm_buf[p] == '\n') p++;
    }

    if (!has_offset || !has_scale || scale <= 0.0) return 0;
    if (w < 2 || h < 2 || (w & 1) != 0 || (h & 1) == 0 || maxval != 65535) return 0;
    int64_t need = (int64_t) w * (int64_t) h * 2;
    if ((int64_t) p + need != (int64_t) len) return 0;

    grid_data = pgm_buf + p;
    grid_w = w;
    grid_h = h;
    grid_offset = offset;
    grid_scale = scale;
    return 1;
}

static double rawval(int ix, int iy) {
    if (iy < 0) {
        iy = -iy;
        ix += grid_w / 2;
    } else if (iy >= grid_h) {
        iy = 2 * (grid_h - 1) - iy;
        ix += grid_w / 2;
    }
    ix %= grid_w;
    if (ix < 0) ix += grid_w;
    size_t off = (size_t) (iy * grid_w + ix) * 2;
    return (double) (((unsigned) grid_data[off] << 8) | (unsigned) grid_data[off + 1]);
}

/* Geoid undulation N (metres) at (lat, lon) in degrees: H_MSL = h_WGS84 - N.
 * Leaves N in g_out()[0]. Returns 1 if computed, 0 if no grid loaded or lat/lon invalid (NaN in g_out()[0]). */
API int g_geoid_height(double lat, double lon, int cubic) {
    double *o = g_out();
    if (!grid_data || isnan(lat) || isnan(lon) || isinf(lat) || isinf(lon) || fabs(lat) > 90.0) {
        o[0] = NAN;
        return 0;
    }
    /* AngNormalize into [-180, 180] */
    lon = remainder(lon, 360.0);
    double rlonres = (double) grid_w / 360.0;
    double rlatres = (double) (grid_h - 1) / 180.0;
    double fx = lon * rlonres;
    double fy = -lat * rlatres;
    int ix = (int) floor(fx);
    int iy = (int) floor(fy);
    int half = (grid_h - 1) / 2;
    if (iy > half - 1) iy = half - 1;
    fx -= ix;
    fy -= iy;
    iy += half;
    if (ix < 0) ix += grid_w;
    else if (ix >= grid_w) ix -= grid_w;

    if (!cubic) {
        double v00 = rawval(ix,     iy);
        double v01 = rawval(ix + 1, iy);
        double v10 = rawval(ix,     iy + 1);
        double v11 = rawval(ix + 1, iy + 1);
        double a = (1.0 - fx) * v00 + fx * v01;
        double b = (1.0 - fx) * v10 + fx * v11;
        double c = (1.0 - fy) * a + fy * b;
        o[0] = grid_offset + grid_scale * c;
        return 1;
    }

    double v[12];
    v[0]  = rawval(ix,     iy - 1);
    v[1]  = rawval(ix + 1, iy - 1);
    v[2]  = rawval(ix - 1, iy);
    v[3]  = rawval(ix,     iy);
    v[4]  = rawval(ix + 1, iy);
    v[5]  = rawval(ix + 2, iy);
    v[6]  = rawval(ix - 1, iy + 1);
    v[7]  = rawval(ix,     iy + 1);
    v[8]  = rawval(ix + 1, iy + 1);
    v[9]  = rawval(ix + 2, iy + 1);
    v[10] = rawval(ix,     iy + 2);
    v[11] = rawval(ix + 1, iy + 2);

    const int *c3x = (iy == 0) ? C3N : ((iy == grid_h - 2) ? C3S : C3);
    int c0x = (iy == 0) ? C0N : ((iy == grid_h - 2) ? C0S : C0);
    double t[10];
    for (int i = 0; i < 10; i++) {
        double s = 0.0;
        for (int j = 0; j < 12; j++) s += v[j] * c3x[10 * j + i];
        t[i] = s / (double) c0x;
    }
    double h = t[0] + fx * (t[1] + fx * (t[3] + fx * t[6]))
             + fy * (t[2] + fx * (t[4] + fx * t[7])
                   + fy * (t[5] + fx * t[8] + fy * t[9]));
    o[0] = grid_offset + grid_scale * h;
    return 1;
}

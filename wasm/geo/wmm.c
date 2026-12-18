/* wmm.c — the World Magnetic Model (WMM-2025) for the True North tab (potentials #244).
 *
 * The magnetic declination at a place: the angle between magnetic north (where a compass needle points) and true
 * (geographic) north. A hiker, surveyor or pilot adds it to a magnetic bearing to get a true bearing.
 *
 * This is NOAA's geomag70 spherical-harmonic computation (degree 12), ported line for line from pygeomag's faithful
 * Python port of the legacy C — held to pygeomag's own output in the unit suite. The Schmidt-normalisation folding is
 * done here exactly as NOAA/pygeomag do, from the raw official coefficients in wmm_coeffs.h. Altitude is taken as sea
 * level (0 km): it changes the declination by only hundredths of a degree at ground level, immaterial for a compass.
 */
#include "wmm_coeffs.h"
#include <math.h>
#define API __attribute__((visibility("default")))

#define SIZE (WMM_MAXORD + 1)
extern double *g_out(void);  /* the shared answer buffer in glue.c */

static int wmm_ready;
static double C[SIZE][SIZE], CD[SIZE][SIZE], K[SIZE][SIZE], FN[SIZE], FM[SIZE];

static void wmm_init(void) {
    int n, m, j;
    static double snorm[SIZE * SIZE];
    for (n = 0; n < SIZE; n++) { FN[n] = FM[n] = 0; for (m = 0; m < SIZE; m++) { C[m][n] = CD[m][n] = K[m][n] = 0; } }
    /* read the Gauss coefficients into the geomag70 packing: g at C[m][n], h at C[n][m-1] */
    for (int i = 0; i < WMM_NCOEF; i++) {
        n = (int) WMM_COEF[i][0]; m = (int) WMM_COEF[i][1];
        double g = WMM_COEF[i][2], h = WMM_COEF[i][3], dg = WMM_COEF[i][4], dh = WMM_COEF[i][5];
        if (m > WMM_MAXORD || m > n) continue;
        C[m][n] = g; CD[m][n] = dg;
        if (m != 0) { C[n][m - 1] = h; CD[n][m - 1] = dh; }
    }
    /* convert Schmidt semi-normalised coefficients to unnormalised (NOAA/pygeomag _load_coefficients) */
    snorm[0] = 1.0; FM[0] = 0.0;
    for (n = 1; n <= WMM_MAXORD; n++) {
        snorm[n] = snorm[n - 1] * (double) (2 * n - 1) / (double) n;
        j = 2; m = 0;
        int D2 = n + 1;
        while (D2 > 0) {
            K[m][n] = (double) ((n - 1) * (n - 1) - m * m) / (double) ((2 * n - 1) * (2 * n - 3));
            if (m > 0) {
                double flnmj = (double) ((n - m + 1) * j) / (double) (n + m);
                snorm[n + m * SIZE] = snorm[n + (m - 1) * SIZE] * sqrt(flnmj);
                j = 1;
                C[n][m - 1] *= snorm[n + m * SIZE];
                CD[n][m - 1] *= snorm[n + m * SIZE];
            }
            C[m][n] *= snorm[n + m * SIZE];
            CD[m][n] *= snorm[n + m * SIZE];
            D2--; m++;
        }
        FN[n] = (double) (n + 1); FM[n] = (double) n;
    }
    K[1][1] = 0.0;
    wmm_ready = 1;
}

/* Declination at (lat, lon) in degrees for the decimal year, altitude 0. Leaves in g_out(): [0] declination (deg,
 * east positive), [1] inclination (dip, deg), [2] total field (nT), [3] horizontal field (nT). Returns 1 when the
 * year is within the model's 2025–2030 life span, 0 when it is an extrapolation (still computed). */
API int g_declination(double glat, double glon, double year) {
    if (!wmm_ready) wmm_init();
    const double a = 6378.137, b = 6356.7523142, re = 6371.2, alt = 0.0;
    const double a2 = a * a, b2 = b * b, c2 = a2 - b2, a4 = a2 * a2, b4 = b2 * b2, c4 = a4 - b4;
    double dt = year - WMM_EPOCH;
    double tc[SIZE][SIZE], dp[SIZE][SIZE], p[SIZE * SIZE], sp[SIZE], cp[SIZE], pp[SIZE];
    sp[0] = 0.0; cp[0] = pp[0] = 1.0; p[0] = 1.0; dp[0][0] = 0.0;

    double rlon = glon * M_PI / 180, rlat = glat * M_PI / 180;
    double srlon = sin(rlon), srlat = sin(rlat), crlon = cos(rlon), crlat = cos(rlat);
    double srlat2 = srlat * srlat, crlat2 = crlat * crlat;
    sp[1] = srlon; cp[1] = crlon;

    double q = sqrt(a2 - c2 * srlat2);
    double q1 = alt * q;
    double q2 = ((q1 + a2) / (q1 + b2)) * ((q1 + a2) / (q1 + b2));
    double ct = srlat / sqrt(q2 * crlat2 + srlat2);
    double st = sqrt(1.0 - ct * ct);
    double r = sqrt(alt * alt + 2.0 * q1 + (a4 - c4 * srlat2) / (q * q));
    double d = sqrt(a2 * crlat2 + b2 * srlat2);
    double ca = (alt + d) / r;
    double sa = c2 * crlat * srlat / (r * d);
    for (int m = 2; m <= WMM_MAXORD; m++) {
        sp[m] = sp[1] * cp[m - 1] + cp[1] * sp[m - 1];
        cp[m] = cp[1] * cp[m - 1] - sp[1] * sp[m - 1];
    }
    double aor = re / r, ar = aor * aor;
    double br = 0, bt = 0, bp = 0, bpp = 0;
    for (int n = 1; n <= WMM_MAXORD; n++) {
        ar = ar * aor;
        int m = 0, D4 = n + 1;
        while (D4 > 0) {
            if (n == m) {
                p[n + m * SIZE] = st * p[n - 1 + (m - 1) * SIZE];
                dp[m][n] = st * dp[m - 1][n - 1] + ct * p[n - 1 + (m - 1) * SIZE];
            } else if (n == 1 && m == 0) {
                p[n + m * SIZE] = ct * p[n - 1 + m * SIZE];
                dp[m][n] = ct * dp[m][n - 1] - st * p[n - 1 + m * SIZE];
            } else if (n > 1 && n != m) {
                if (m > n - 2) { p[n - 2 + m * SIZE] = 0.0; dp[m][n - 2] = 0.0; }
                p[n + m * SIZE] = ct * p[n - 1 + m * SIZE] - K[m][n] * p[n - 2 + m * SIZE];
                dp[m][n] = ct * dp[m][n - 1] - st * p[n - 1 + m * SIZE] - K[m][n] * dp[m][n - 2];
            }
            tc[m][n] = C[m][n] + dt * CD[m][n];
            if (m != 0) tc[n][m - 1] = C[n][m - 1] + dt * CD[n][m - 1];

            double par = ar * p[n + m * SIZE], temp1, temp2;
            if (m == 0) { temp1 = tc[m][n] * cp[m]; temp2 = tc[m][n] * sp[m]; }
            else { temp1 = tc[m][n] * cp[m] + tc[n][m - 1] * sp[m]; temp2 = tc[m][n] * sp[m] - tc[n][m - 1] * cp[m]; }
            bt -= ar * temp1 * dp[m][n];
            bp += FM[m] * temp2 * par;
            br += FN[n] * temp1 * par;

            if (st == 0.0 && m == 1) {
                pp[n] = (n == 1) ? pp[n - 1] : ct * pp[n - 1] - K[m][n] * pp[n - 2];
                bpp += FM[m] * temp2 * ar * pp[n];
            }
            D4--; m++;
        }
    }
    if (st == 0.0) bp = bpp; else bp /= st;
    double bx = -bt * ca - br * sa, by = bp, bz = bt * sa - br * ca;
    double bh = sqrt(bx * bx + by * by);
    double *out = g_out();
    out[0] = atan2(by, bx) * 180 / M_PI;
    out[1] = atan2(bz, bh) * 180 / M_PI;
    out[2] = sqrt(bh * bh + bz * bz);
    out[3] = bh;
    return (dt >= 0.0 && dt <= 5.0) ? 1 : 0;
}

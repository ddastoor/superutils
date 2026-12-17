/* sevenseg.wasm — seven-segment digit recognition for the Meter Reading Snap tab (potentials #126).
 *
 * This is a port of the recognition METHOD of ssocr (Seven Segment Optical Character Recognition, Erik Auerswald,
 * GPL-3.0, https://www.unix-ag.uni-kl.de/~auerswal/ssocr/) — its horizontal/vertical partitioning, the "1" / decimal /
 * minus detection by relative size, and the scanline-based seven-segment sampling with the charset of defines.h. ssocr
 * itself is written against Imlib2 for every pixel access (254 calls), which has no WebAssembly build; so, per
 * SuperUtils' WebAssembly-first rule step 2 (build our own module from the open-source method when no module exists),
 * its algorithm is reimplemented here reading a plain greyscale buffer that the tab fills from the cropped display. The
 * pre-processing (decode, crop, deskew) is the browser's / imgproc's; this module thresholds (Otsu, or a given level)
 * and recognises. Because it carries ssocr's GPL method, this file is GPL-3.0 (the repository is already AGPL/GPL via
 * MuPDF / FFmpeg and public, so this is fine).
 *
 * Segment bits (ssocr defines.h): HORIZ_UP 1, VERT_LEFT_UP 2, VERT_RIGHT_UP 4, HORIZ_MID 8, VERT_LEFT_DOWN 16,
 * VERT_RIGHT_DOWN 32, HORIZ_DOWN 64; ALL_SEGS 127; DECIMAL 128; MINUS = HORIZ_MID.
 */
#include <stdint.h>
#define API __attribute__((visibility("default")))

#define MAXW 2000
#define MAXH 800
#define MAXPX (MAXW * MAXH)
#define MAXDIG 40

static unsigned char g_buf[MAXPX];      /* greyscale input, one byte a pixel, row-major */
static char g_text[MAXDIG + 1];         /* the recognised characters */
static int g_boxes[MAXDIG * 5];         /* per digit: x1, y1, x2, y2, segment bits */
static int g_count;                     /* digits found */
static int g_thresh;                    /* the threshold used (0..255) */

API unsigned char *ss_buf(void) { return g_buf; }
API char *ss_text(void) { return g_text; }
API int *ss_boxes(void) { return g_boxes; }
API int ss_count(void) { return g_count; }
API int ss_threshold(void) { return g_thresh; }

/* segment bits */
enum { HORIZ_UP = 1, VERT_LEFT_UP = 2, VERT_RIGHT_UP = 4, HORIZ_MID = 8, VERT_LEFT_DOWN = 16, VERT_RIGHT_DOWN = 32, HORIZ_DOWN = 64 };
#define ALL_SEGS 127
#define DECIMAL 128
#define D_MINUS HORIZ_MID

/* ssocr defines.h digit patterns */
#define D_ZERO (ALL_SEGS & ~HORIZ_MID)
#define D_ONE (VERT_RIGHT_UP | VERT_RIGHT_DOWN)
#define D_TWO (ALL_SEGS & ~(VERT_LEFT_UP | VERT_RIGHT_DOWN))
#define D_THREE (ALL_SEGS & ~(VERT_LEFT_UP | VERT_LEFT_DOWN))
#define D_FOUR (ALL_SEGS & ~(HORIZ_UP | VERT_LEFT_DOWN | HORIZ_DOWN))
#define D_FIVE (ALL_SEGS & ~(VERT_RIGHT_UP | VERT_LEFT_DOWN))
#define D_SIX (ALL_SEGS & ~VERT_RIGHT_UP)
#define D_SEVEN (HORIZ_UP | VERT_RIGHT_UP | VERT_RIGHT_DOWN)
#define D_ALTSEVEN (VERT_LEFT_UP | D_SEVEN)
#define D_EIGHT ALL_SEGS
#define D_NINE (ALL_SEGS & ~VERT_LEFT_DOWN)
#define D_ALTNINE (ALL_SEGS & ~(VERT_LEFT_DOWN | HORIZ_DOWN))
#define D_HEX_b (ALL_SEGS & ~(HORIZ_UP | VERT_RIGHT_UP))

/* the decimal charset of ssocr (digits, '.', '-'), '?' for anything else */
static char seg_to_char(int seg) {
  switch (seg) {
    case D_ZERO: return '0';
    case D_ONE: return '1';
    case D_TWO: return '2';
    case D_THREE: return '3';
    case D_FOUR: return '4';
    case D_FIVE: return '5';
    case D_SIX: case D_HEX_b: return '6';
    case D_SEVEN: case D_ALTSEVEN: return '7';
    case D_EIGHT: return '8';
    case D_NINE: case D_ALTNINE: return '9';
    case DECIMAL: return '.';
    case D_MINUS: return '-';
    default: return '?';
  }
}

static int fg_dark;      /* 1 = digits are darker than the ground (LCD), 0 = brighter (LED) */
static int px_set(int x, int y, int w) {
  int v = g_buf[y * w + x];
  return fg_dark ? (v < g_thresh) : (v >= g_thresh);
}

/* count set pixels along a line from (x,y), `len` long, horizontal (dir=0) or vertical (dir=1) */
static int scan(int x, int y, int len, int dir, int w, int h) {
  int n = 0;
  for (int k = 0; k < len; k++) {
    int xx = dir ? x : x + k, yy = dir ? y + k : y;
    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
    if (px_set(xx, yy, w)) n++;
  }
  return n;
}

/* Otsu's threshold over the whole buffer */
static int otsu(int w, int h) {
  int hist[256] = {0}, n = w * h;
  for (int i = 0; i < n; i++) hist[g_buf[i]]++;
  long sum = 0;
  for (int i = 0; i < 256; i++) sum += (long)i * hist[i];
  long sumB = 0; int wB = 0; double best = -1; int lo = 128, hi = 128;
  for (int i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue; int wF = n - wB; if (!wF) break;
    sumB += (long)i * hist[i];
    double mB = (double)sumB / wB, mF = (double)(sum - sumB) / wF;
    double between = (double)wB * wF * (mB - mF) * (mB - mF);
    /* the best split is a plateau when there are empty levels between the two tones; take its middle so the threshold
     * sits between the classes (a two-tone image otherwise returns the lower tone, 0, which separates nothing) */
    if (between > best) { best = between; lo = hi = i; }
    else if (between == best) { hi = i; }
  }
  return (lo + hi) / 2;
}

/*
 * Recognise the digits in the w×h greyscale buffer.
 *  invert:  -1 = decide by which side is the minority of pixels; 0 = digits brighter (LED); 1 = digits darker (LCD).
 *  thresh:  -1 = Otsu; 0..255 = that level.
 *  needPct: a segment counts as set when at least this % of its scanline is foreground (ssocr's -n, as a fraction).
 * Returns the number of digits (also in ss_count); the chars in ss_text, boxes+segments in ss_boxes.
 */
API int ss_read(int w, int h, int invert, int thresh, int needPct) {
  g_count = 0; g_text[0] = 0;
  if (w < 3 || h < 3 || w > MAXW || h > MAXH) return 0;
  g_thresh = (thresh < 0 || thresh > 255) ? otsu(w, h) : thresh;

  if (invert == 0 || invert == 1) {
    fg_dark = invert;
  } else {
    /* the foreground is the minority: count pixels below the threshold */
    int below = 0, n = w * h;
    for (int i = 0; i < n; i++) if (g_buf[i] < g_thresh) below++;
    fg_dark = below <= n - below; /* fewer dark pixels → digits are the dark ones */
  }

  /* ---- horizontal partitioning: runs of columns that hold foreground pixels are digits */
  int ignore = h / 40;            /* a column needs more than this many set pixels to be "inside a digit" */
  struct { int x1, y1, x2, y2, seg; } dg[MAXDIG];
  int nd = 0, inside = 0;
  for (int x = 0; x < w && nd < MAXDIG; x++) {
    int cnt = 0;
    for (int y = 0; y < h; y++) if (px_set(x, y, w)) cnt++;
    if (cnt > ignore) {
      if (!inside) { inside = 1; dg[nd].x1 = x; dg[nd].y1 = 0; dg[nd].y2 = h - 1; dg[nd].seg = 0; }
    } else if (inside) { inside = 0; dg[nd].x2 = x - 1; nd++; }
  }
  if (inside && nd < MAXDIG) { dg[nd].x2 = w - 1; nd++; }
  if (!nd) return 0;

  /* ---- per-digit vertical trimming to the rows that hold foreground pixels */
  for (int d = 0; d < nd; d++) {
    int top = -1, bot = -1;
    for (int y = 0; y < h; y++) {
      int cnt = 0;
      for (int x = dg[d].x1; x <= dg[d].x2; x++) if (px_set(x, y, w)) cnt++;
      if (cnt > ignore) { if (top < 0) top = y; bot = y; }
    }
    dg[d].y1 = top < 0 ? 0 : top;
    dg[d].y2 = bot < 0 ? h - 1 : bot;
  }

  /* ---- drop specks: digits far smaller than the tallest */
  int maxw = 0, maxh = 0;
  for (int d = 0; d < nd; d++) {
    int dw = dg[d].x2 - dg[d].x1, dh = dg[d].y2 - dg[d].y1;
    if (dw > maxw) maxw = dw; if (dh > maxh) maxh = dh;
  }
  { int keep = 0;
    for (int d = 0; d < nd; d++) {
      int dh = dg[d].y2 - dg[d].y1;
      /* keep a decimal point (small but present); drop single-pixel noise */
      if (dh < maxh / 12 && (dg[d].x2 - dg[d].x1) < maxw / 8) continue;
      dg[keep++] = dg[d];
    }
    nd = keep;
  }
  if (!nd) return 0;

  /* ---- classify each digit (ssocr's method) */
  for (int d = 0; d < nd && d < MAXDIG; d++) {
    int x1 = dg[d].x1, y1 = dg[d].y1, x2 = dg[d].x2, y2 = dg[d].y2;
    int dw = x2 - x1, dh = y2 - y1, seg = 0;
    /* a "1": much taller than wide */
    if (dw >= 1 && (dh + 0.5) / dw > 3.0) {
      seg = D_ONE;
    } else if (dh < maxh / 5 && (maxw / (dw + 1)) >= 2) {
      /* a decimal point: short and narrow */
      seg = DECIMAL;
    } else if (dh >= 1 && dw / (dh + 1) >= 2) {
      /* a minus: much wider than tall */
      seg = D_MINUS;
    } else if (dw >= 2 && dh >= 2) {
      int mid = (x1 + x2) / 2, quarter = y1 + dh / 4, three_q = y1 + 3 * dh / 4;
      int vneed = (dh / 3) * needPct / 100; if (vneed < 1) vneed = 1;
      int hneed = (dw / 2) * needPct / 100; if (hneed < 1) hneed = 1;
      if (scan(mid, y1, dh / 3, 1, w, h) >= vneed) seg |= HORIZ_UP;
      if (scan(mid, y1 + dh / 3, dh / 3, 1, w, h) >= vneed) seg |= HORIZ_MID;
      if (scan(mid, y1 + 2 * dh / 3, dh / 3, 1, w, h) >= vneed) seg |= HORIZ_DOWN;
      if (scan(x1, quarter, dw / 2, 0, w, h) >= hneed) seg |= VERT_LEFT_UP;
      if (scan(mid, quarter, dw / 2, 0, w, h) >= hneed) seg |= VERT_RIGHT_UP;
      if (scan(x1, three_q, dw / 2, 0, w, h) >= hneed) seg |= VERT_LEFT_DOWN;
      if (scan(mid, three_q, dw / 2, 0, w, h) >= hneed) seg |= VERT_RIGHT_DOWN;
    }
    g_boxes[d * 5] = x1; g_boxes[d * 5 + 1] = y1; g_boxes[d * 5 + 2] = x2; g_boxes[d * 5 + 3] = y2; g_boxes[d * 5 + 4] = seg;
    g_text[d] = seg_to_char(seg);
  }
  g_text[nd] = 0; g_count = nd;
  return nd;
}

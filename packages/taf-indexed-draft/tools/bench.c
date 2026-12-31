/* bench FILE fmt w h tile level [keyevery] : encode, decode and verify every frame of a raw capture.
 * PAL8 frames are 768 palette bytes then indices. Others are interleaved 3-byte components.
 * Also reports a plain sixel encoding for PAL8. Sizes are per frame before base64. */
#include "../src/idx2enc.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <zlib.h>
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1e3 + t.tv_nsec / 1e6; }
static size_t sixel(const uint8_t *pal, const uint8_t *px, int w, int h, int defs) {
  size_t n = 24; char s[64]; int b, c, x, y;
  static uint8_t used[256];
  if (defs) for (c = 0; c < 256; c++) n += (size_t)sprintf(s, "#%d;2;%d;%d;%d", c, pal[3*c]*100/255, pal[3*c+1]*100/255, pal[3*c+2]*100/255);
  for (b = 0; b < h; b += 6) {
    memset(used, 0, 256);
    for (y = b; y < b + 6 && y < h; y++) for (x = 0; x < w; x++) used[px[y*w+x]] = 1;
    for (c = 0; c < 256; c++) if (used[c]) {
      int run = 0, prev = -1;
      n += (size_t)sprintf(s, "#%d", c);
      for (x = 0; x <= w; x++) {
        int m = 0;
        if (x < w) for (y = 0; y < 6 && b + y < h; y++) m |= (px[(b+y)*w+x] == c) << y;
        else m = -2;
        if (m == prev) { run++; continue; }
        if (prev >= 0 && !(x == w && prev == 0)) n += run > 3 ? (size_t)sprintf(s, "!%dx", run) : (size_t)run;
        prev = m; run = 1;
      }
      n++;
    }
    n++;
  }
  return n;
}
int main(int c, char **v) {
  int fmt, w, h, bpp, every, f = 0; size_t head, size; uint8_t *buf, lastpal[768]; FILE *in, *dump = getenv("IDX_DUMP") ? fopen(getenv("IDX_DUMP"), "wb") : NULL; idx2_enc e; idx_ctx d;
  double enc = 0, dec = 0, total = 0, sx = 0, first = 0; long mx = 0;
  if (c < 7 || !(in = fopen(v[1], "rb"))) return 2;
  fmt = atoi(v[2]); w = atoi(v[3]); h = atoi(v[4]); every = c > 7 ? atoi(v[7]) : 0;
  bpp = fmt ? 3 : 1; head = fmt ? 0 : 768; size = (size_t)w * (size_t)h * (size_t)bpp;
  buf = malloc(head + size); idx_init(&d, 0);
  if (idx2_enc_init(&e, fmt, w, h, atoi(v[5]), atoi(v[6]))) return 2;
  while (fread(buf, 1, head + size, in) == head + size) {
    double a = now(), b; long n = idx2_encode(&e, buf, buf + head, every && f % every == 0); int r;
    b = now(); enc += b - a;
    if (n < 0 || (r = idx2_frame(&d, e.out, (size_t)n))) { printf("FAIL frame %d\n", f); return 1; }
    dec += now() - b;
    if (memcmp(d.pixels, buf + head, size) || (!fmt && memcmp(d.palette, buf, 768))) { printf("MISMATCH frame %d\n", f); return 1; }
    if (dump) { /* native little-endian integers, for test/idx2_check.py */
      uint32_t l = (uint32_t)n, crc = (uint32_t)crc32(0, buf, (uInt)(head + size));
      fwrite(&l, 4, 1, dump); fwrite(e.out, 1, l, dump); fwrite(&crc, 4, 1, dump);
    }
    if (!f) first = n; else { total += n; if (n > mx) mx = n; }
    if (!fmt) { size_t s = sixel(buf, buf + 768, w, h, !f || memcmp(lastpal, buf, 768)); memcpy(lastpal, buf, 768); if (f) sx += (double)s; }
    f++;
  }
  printf("{\"frames\":%d,\"key\":%.0f,\"avg\":%.0f,\"max\":%ld,\"enc_ms\":%.2f,\"dec_ms\":%.2f,\"sixel\":%.0f}\n", f, first, total/(f-1), mx, enc/f, dec/f, sx/(f-1));
  if (dump) fclose(dump);
  return 0;
}

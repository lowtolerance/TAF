/* test [stream.vec ...] : self-checks, then IDX1 streams made by the TAF encoder. */
#include "../src/idx2enc.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <zlib.h>
static int fails, checks;
#define OK(x) do { checks++; if (!(x)) { fails++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)
static uint32_t seed = 1;
static uint32_t rnd(void) { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; return seed; }
static uint8_t zbuf[1 << 20];
static size_t pack(const uint8_t *p, size_t n) { uLongf z = sizeof zbuf; compress2(zbuf, &z, p, (uLong)n, 1); return z; }
static void idx1_rules(void) {
  static uint8_t b[65291], keep[64000]; idx_ctx c; size_t z, i;
  idx_init(&c, 0);
  b[0] = 1; b[1] = 0; OK(idx1_frame(&c, zbuf, pack(b, 2)) == IDX_ESEQ);
  b[0] = 0; for (i = 1; i < 64769; i++) b[i] = (uint8_t)rnd();
  z = pack(b, 64769);
  OK(idx1_frame(&c, zbuf, z - 1) == IDX_EZLIB);
  zbuf[z] = 0; OK(idx1_frame(&c, zbuf, z + 1) == IDX_EZLIB);
  OK(idx1_frame(&c, zbuf, z) == IDX_OK && !memcmp(c.pixels, b + 769, 64000));
  memcpy(keep, c.pixels, 64000);
  b[0] = 2; b[1] = 0; OK(idx1_frame(&c, zbuf, pack(b, 2)) == IDX_ESEQ);
  b[0] = 1; b[1] = 4; OK(idx1_frame(&c, zbuf, pack(b, 2)) == IDX_EFORMAT);
  memset(b, 0, sizeof b); b[0] = 1; b[1] = 2; b[2] = 255; b[3] = 255; /* tile 0 reads address -1 */
  OK(idx1_frame(&c, zbuf, pack(b, 64522)) == IDX_EREF);
  OK(!memcmp(keep, c.pixels, 64000) && c.seq == 0);
  b[2] = b[3] = 0; OK(idx1_frame(&c, zbuf, pack(b, 64522)) == IDX_OK && !memcmp(keep, c.pixels, 64000));
  { /* documented residual example: p=4, r=0,1,4,5 -> 4,0,3,5 */
    static const uint8_t r[4] = {0,1,4,5}, want[4] = {4,0,3,5};
    memset(b, 0, sizeof b); memset(b + 769, 4, 64000); OK(idx1_frame(&c, zbuf, pack(b, 64769)) == IDX_OK);
    memset(b, 0, sizeof b); b[0] = 1; b[1] = 2; memcpy(b + 522, r, 4);
    OK(idx1_frame(&c, zbuf, pack(b, 64522)) == IDX_OK && !memcmp(c.pixels, want, 4));
  }
  memset(b, 0, sizeof b); OK(idx1_frame(&c, zbuf, pack(b, 65291)) == IDX_ELIMIT);
  idx_free(&c);
}
static void idx2_sizes(void) {
  static const int sz[][2] = {{1,1},{7,3},{16,16},{17,33},{320,240},{640,350},{81,200}};
  int s, f, t, n;
  for (s = 0; s < 7; s++) for (f = 0; f < 3; f++) for (t = 3; t <= 6; t++) {
    int w = sz[s][0], h = sz[s][1], bpp = f ? 3 : 1; size_t a = (size_t)(w * h * bpp), i;
    uint8_t *p = malloc(a), *q = malloc(a), pal[768]; idx2_enc e; idx_ctx c; int bad = 0;
    for (i = 0; i < 768; i++) pal[i] = (uint8_t)rnd();
    for (i = 0; i < a; i++) p[i] = (uint8_t)(rnd() & (f == 1 ? 31 : 255));
    idx_init(&c, 0); OK(!idx2_enc_init(&e, f, w, h, t, 1));
    for (n = 0; n < 12; n++) {
      long z = idx2_encode(&e, pal, p, n == 7);
      if (z < 0 || idx2_frame(&c, e.out, (size_t)z) || memcmp(c.pixels, p, a) || (!f && memcmp(c.palette, pal, 768))) { bad = 1; break; }
      if (n % 3 == 0) { /* shift the picture, wrap the edge */
        size_t row = (size_t)(w * bpp); int y, dy = n % 2, dx = w > 5 ? 5 : 0;
        memcpy(q, p, a);
        for (y = 0; y < h; y++) { int from = (y + dy) % h; memcpy(p + (size_t)y * row, q + (size_t)from * row + dx * bpp, row - (size_t)(dx * bpp)); }
      } else if (n % 3 == 1) for (i = 0; i < a; i += 1 + rnd() % 97) p[i] = (uint8_t)(rnd() & (f == 1 ? 31 : 255));
      else pal[rnd() % 768] ^= 85;
    }
    OK(!bad); free(p); free(q); idx2_enc_free(&e); idx_free(&c);
  }
}
static void mutate(int rounds) { /* corrupt inflated and compressed bytes. ASan/UBSan is the oracle. */
  enum { W = 48, H = 40 }; static uint8_t p[W*H*3], pal[768], raw[1 << 16], b1[65290]; int i, k, f, accepted = 0;
  for (f = 0; f < 3; f++) {
    idx2_enc e; idx_ctx c; idx_init(&c, 4096); idx2_enc_init(&e, f, W, H, 4, 1);
    for (i = 0; i < rounds; i++) {
      long z; uLongf n = sizeof raw; idx_ctx old;
      for (k = 0; k < 40; k++) p[rnd() % sizeof p] = (uint8_t)(rnd() & 31);
      z = idx2_encode(&e, pal, p, i % 5 == 0);
      if (uncompress(raw, &n, e.out, (uLong)z)) { OK(0); break; }
      for (k = (int)(rnd() % 4); k >= 0; k--) raw[rnd() % 3 ? rnd() % n : rnd() % 40 % n] = (uint8_t)rnd();
      if (rnd() % 4 == 0) n = rnd() % (n + 1);
      old = c; { size_t m = pack(raw, n); if (rnd() % 8 == 0) zbuf[rnd() % m] ^= 1; k = idx2_frame(&c, zbuf, m); }
      if (!k) accepted++; else if (c.seq != old.seq || c.valid != old.valid || c.width != old.width) OK(0);
      idx2_frame(&c, e.out, (size_t)z);
    }
    idx2_enc_free(&e); idx_free(&c);
  }
  { idx_ctx c; idx_init(&c, 0); memset(b1, 0, sizeof b1); idx1_frame(&c, zbuf, pack(b1, 64769));
    for (i = 0; i < rounds; i++) { memset(b1, 0, 1400); b1[0] = (uint8_t)(c.seq + 1); b1[1] = (uint8_t)(rnd() & 3);
      for (k = 0; k < 6; k++) b1[2 + rnd() % 1300] = (uint8_t)rnd();
      idx1_frame(&c, zbuf, pack(b1, (size_t)2 + (b1[1] & 1 ? 768 : 0) + (b1[1] & 2 ? 64520 : 0)));
      if (c.seq == 29) { b1[0] = 0; idx1_frame(&c, zbuf, pack(b1, 64769)); } }
    idx_free(&c); }
  printf("mutations: %d rounds per format, %d still valid\n", rounds, accepted);
}
int main(int argc, char **argv) {
  int a; idx1_rules(); idx2_sizes(); mutate(4000);
  for (a = 1; a < argc; a++) {
    FILE *f = fopen(argv[a], "rb"); uint8_t l[4]; static uint8_t want[64768]; idx_ctx c; int n = 0, bad = 0;
    if (!f) { OK(0); continue; }
    idx_init(&c, 0);
    while (fread(l, 1, 4, f) == 4) {
      size_t z = l[0] | (size_t)l[1] << 8 | (size_t)l[2] << 16;
      if (fread(zbuf, 1, z, f) != z || fread(want, 1, sizeof want, f) != sizeof want) { bad++; break; }
      if (idx1_frame(&c, zbuf, z) || memcmp(c.palette, want, 768) || memcmp(c.pixels, want + 768, 64000)) bad++;
      n++;
    }
    OK(!bad && n); printf("%s: %d frames, %d bad\n", argv[a], n, bad); fclose(f); idx_free(&c);
  }
  printf("%d checks, %d failed\n", checks, fails);
  return fails != 0;
}

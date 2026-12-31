/* SPDX-License-Identifier: MIT */
#include "idx.h"
#include <stdlib.h>
#include <string.h>
#include <zlib.h>

static unsigned u16(const uint8_t *p) { return p[0] | (unsigned)p[1] << 8; }
static int s16(const uint8_t *p) { int v = (int)u16(p); return v > 32767 ? v - 65536 : v; }

void idx_init(idx_ctx *c, uint32_t max_pixels) {
  memset(c, 0, sizeof *c);
  c->max_pixels = max_pixels ? max_pixels : 2048u * 1536u;
}
void idx_reset(idx_ctx *c) { c->valid = 0; }
void idx_free(idx_ctx *c) {
  free(c->pixels); free(c->next);
  c->pixels = c->next = NULL; c->cap = 0; c->valid = 0;
}

/* Grow both planes together. The current image survives a failed allocation. */
static int reserve(idx_ctx *c, size_t need) {
  uint8_t *a, *b;
  if (need <= c->cap) return IDX_OK;
  a = malloc(need); b = malloc(need);
  if (!a || !b) { free(a); free(b); return IDX_EMEM; }
  if (c->cap) memcpy(a, c->pixels, c->cap);
  free(c->pixels); free(c->next);
  c->pixels = a; c->next = b; c->cap = need;
  return IDX_OK;
}
static void swap_in(idx_ctx *c) { uint8_t *t = c->pixels; c->pixels = c->next; c->next = t; }

/* Inflate up to cap bytes. *done is set at the end of a stream with no trailing input. */
static int pull(z_stream *s, uint8_t *out, size_t cap, size_t *got, int *done) {
  int r;
  s->next_out = out; s->avail_out = (uInt)cap;
  r = inflate(s, Z_SYNC_FLUSH);
  *got = cap - s->avail_out;
  *done = r == Z_STREAM_END;
  if (*done) return s->avail_in ? IDX_EZLIB : IDX_OK;
  return r == Z_OK || (r == Z_BUF_ERROR && *got == cap) ? IDX_OK : IDX_EZLIB;
}
static int begin(z_stream *s, const uint8_t *z, size_t n) {
  memset(s, 0, sizeof *s);
  if (n > 0x40000000u) return IDX_ELIMIT;
  s->next_in = (Bytef *)z; s->avail_in = (uInt)n;
  return inflateInit(s) == Z_OK ? IDX_OK : IDX_EMEM;
}

/* Residual coding for palette indices: 0 keeps the prediction, others replace it. */
static uint8_t unpredict(uint8_t r, uint8_t p) { return !r ? p : r <= p ? (uint8_t)(r - 1) : r; }

/* ---------------------------------------------------------------- IDX1 */
#define W1 320
#define H1 200
#define A1 64000
int idx1_frame(idx_ctx *c, const uint8_t *z, size_t n) {
  enum { MAX = 65290 };
  uint8_t *b; const uint8_t *pal = NULL, *vec, *res; z_stream s;
  size_t len = 0, at; int e, done = 0, seq, flags, t = 0, x, y;
  if ((e = reserve(c, A1))) return e;
  if (!(b = malloc(MAX + 1))) return IDX_EMEM;
  if ((e = begin(&s, z, n))) { free(b); return e; }
  e = pull(&s, b, MAX + 1, &len, &done);
  inflateEnd(&s);
  if (!e && len > MAX) e = IDX_ELIMIT;
  else if (!e && !done) e = IDX_EZLIB;
  if (e) goto out;
  e = IDX_EFORMAT;
  if (len < 1 || b[0] > 29) goto out;
  seq = b[0];
  if (!seq) {
    if (len != 1 + 768 + A1) goto out;
    memcpy(c->palette, b + 1, 768);
    memcpy(c->pixels, b + 769, A1);
    c->profile = 1; c->format = IDX_PAL8; c->width = W1; c->height = H1; c->valid = 1;
  } else {
    if (len < 2 || (flags = b[1]) & ~3) goto out;
    if (len != (size_t)2 + (flags & 1 ? 768 : 0) + (flags & 2 ? 520 + A1 : 0)) goto out;
    if (!c->valid || c->profile != 1 || seq != c->seq + 1) { e = IDX_ESEQ; goto out; }
    at = 2;
    if (flags & 1) { pal = b + at; at += 768; }
    if (flags & 2) {
      vec = b + at; res = vec + 520;
      for (y = 0; y < H1; y += 16) for (x = 0; x < W1; x += 16, t++) {
        int d = s16(vec + 2 * t), rows = H1 - y < 16 ? H1 - y : 16, j, i;
        int first = y * W1 + x, last = first + W1 * (rows - 1) + 15;
        if (d != -32768 && (first + d < 0 || last + d >= A1)) { e = IDX_EREF; goto out; }
        for (j = first; j < first + W1 * rows; j += W1) {
          if (d == -32768) memcpy(c->next + j, res + j, 16);
          else for (i = j; i < j + 16; i++) c->next[i] = unpredict(res[i], c->pixels[i + d]);
        }
      }
      swap_in(c);
    }
    if (pal) memcpy(c->palette, pal, 768);
  }
  c->seq = seq;
  e = IDX_OK;
out:
  free(b);
  return e;
}

/* ---------------------------------------------------------- IDX2 (draft) */
int idx2_frame(idx_ctx *c, const uint8_t *z, size_t n) {
  uint8_t h[10], *b = NULL, pal[768]; z_stream s;
  const uint8_t *mode, *vec, *res; size_t got, len = 0, at = 0, max, area, coded = 0, moves = 0, o = 0, v = 0;
  int e, done, key, flags, fmt, w, ht, ts, bpp, tw, th, tx, ty, sizes_match;
  if ((e = begin(&s, z, n))) return e;
  if ((e = pull(&s, h, 10, &got, &done))) goto out;
  e = IDX_EFORMAT;
  if (got != 10 || h[0] != 0x82 || h[9]) goto out;
  flags = h[1]; key = flags & 1; fmt = h[3]; w = (int)u16(h + 4); ht = (int)u16(h + 6);
  if (flags & ~7 || fmt > 2 || !w || !ht || h[8] < 3 || h[8] > 6) goto out;
  if ((flags & 2 && fmt) || (key && !(flags & 4)) || (key && !fmt && !(flags & 2))) goto out;
  if ((uint64_t)w * (uint64_t)ht > c->max_pixels) { e = IDX_ELIMIT; goto out; }
  sizes_match = c->valid && c->profile == 2 && c->format == fmt && c->width == w && c->height == ht;
  if (!key && (!sizes_match || h[2] != ((c->seq + 1) & 255))) { e = IDX_ESEQ; goto out; }
  bpp = fmt ? 3 : 1; ts = 1 << h[8]; area = (size_t)w * (size_t)ht;
  tw = (w + ts - 1) / ts; th = (ht + ts - 1) / ts;
  max = 770 + (size_t)tw * (size_t)th * 5 + area * (size_t)bpp;
  if (!(b = malloc(max + 1))) { e = IDX_EMEM; goto out; }
  if (!done && (e = pull(&s, b, max + 1, &len, &done))) goto out;
  if (len > max) { e = IDX_EFORMAT; goto out; }
  if (!done) { e = IDX_EZLIB; goto out; }
  e = IDX_EFORMAT;
  if (key) memset(pal, 0, 768); else memcpy(pal, c->palette, 768);
  if (flags & 2) {
    int first, count;
    if (len < 2) goto out;
    first = b[0]; count = b[1] + 1; at = 2 + 3 * (size_t)count;
    if (first + count > 256 || len < at) goto out;
    memcpy(pal + 3 * first, b + 2, 3 * (size_t)count);
  }
  if (flags & 4) {
    size_t tiles = (size_t)tw * (size_t)th, t = 0;
    if (len - at < tiles) goto out;
    mode = b + at; at += tiles;
    for (ty = 0; ty < th; ty++) for (tx = 0; tx < tw; tx++, t++) {
      size_t px = (size_t)(w - tx * ts < ts ? w - tx * ts : ts) * (size_t)(ht - ty * ts < ts ? ht - ty * ts : ts);
      if (mode[t] > 3 || (key && mode[t] != 3)) goto out;
      if (mode[t] == 1 || mode[t] == 2) moves++;
      if (mode[t] >= 2) coded += px;
    }
    if (len - at != moves * 4 + coded * (size_t)bpp) goto out;
    vec = b + at; res = vec + moves * 4;
    if ((e = reserve(c, area * (size_t)bpp))) goto out;
    /* Tiles run left to right in bands. Residuals follow whole pixel rows of a band. */
    for (ty = 0; ty < th; ty++) {
      const uint8_t *m = mode + (size_t)ty * (size_t)tw;
      int y0 = ty * ts, rows = ht - y0 < ts ? ht - y0 : ts, y;
      size_t v0 = v;
      for (tx = 0; tx < tw; tx++) if (m[tx] == 1 || m[tx] == 2) {
        int x0 = tx * ts, cols = w - x0 < ts ? w - x0 : ts;
        int sx = x0 + s16(vec + 4 * v), sy = y0 + s16(vec + 4 * v + 2);
        if (sx < 0 || sy < 0 || sx + cols > w || sy + rows > ht) { e = IDX_EREF; goto out; }
        v++;
      }
      for (y = y0; y < y0 + rows; y++) {
        size_t k = v0;
        for (tx = 0; tx < tw; tx++) {
          int x0 = tx * ts, cols = w - x0 < ts ? w - x0 : ts, x, moved = m[tx] == 1 || m[tx] == 2;
          uint8_t *d = c->next + ((size_t)y * (size_t)w + (size_t)x0) * (size_t)bpp;
          if (m[tx] != 3) {
            int dx = moved ? s16(vec + 4 * k) : 0, dy = moved ? s16(vec + 4 * k + 2) : 0;
            memcpy(d, c->pixels + ((size_t)(y + dy) * (size_t)w + (size_t)(x0 + dx)) * (size_t)bpp, (size_t)cols * (size_t)bpp);
            k += (size_t)moved;
          }
          if (m[tx] < 2) continue;
          if (!fmt) {
            if (m[tx] == 3) memcpy(d, res + o, (size_t)cols);
            else for (x = 0; x < cols; x++) d[x] = unpredict(res[o + (size_t)x], d[x]);
            o += (size_t)cols;
          } else for (x = 0; x < cols; x++, o++, d += 3) {
            uint8_t g = res[coded + o], r = res[o], bl = res[2 * coded + o];
            uint8_t mr = 255, mg = 255;
            const uint8_t *p = m[tx] == 2 ? d : x ? d - 3 : y > y0 ? d - 3 * (size_t)w : NULL;
            uint8_t pr = p ? p[0] : 0, pg = p ? p[1] : 0, pb = p ? p[2] : 0;
            if (fmt == IDX_RGB565) { mr = 31; mg = 63; if (r > 31 || g > 63 || bl > 31) { e = IDX_EFORMAT; goto out; } }
            else { r = (uint8_t)(r + g); bl = (uint8_t)(bl + g); }
            d[0] = (uint8_t)(pr + r) & mr; d[1] = (uint8_t)(pg + g) & mg; d[2] = (uint8_t)(pb + bl) & mr;
          }
        }
      }
    }
    swap_in(c);
  } else if (len != at) goto out;
  memcpy(c->palette, pal, 768);
  c->valid = 1; c->profile = 2; c->format = fmt; c->width = w; c->height = ht; c->seq = h[2];
  e = IDX_OK;
out:
  inflateEnd(&s);
  free(b);
  return e;
}

void idx_rgba(const idx_ctx *c, uint8_t *out) {
  size_t i, n = c->valid ? (size_t)c->width * (size_t)c->height : 0;
  for (i = 0; i < n; i++, out += 4) {
    const uint8_t *p = c->format ? c->pixels + 3 * i : c->palette + 3 * c->pixels[i];
    if (c->format == IDX_RGB565) {
      out[0] = (uint8_t)(p[0] << 3 | p[0] >> 2); out[1] = (uint8_t)(p[1] << 2 | p[1] >> 4); out[2] = (uint8_t)(p[2] << 3 | p[2] >> 2);
    } else { out[0] = p[0]; out[1] = p[1]; out[2] = p[2]; }
    out[3] = 255;
  }
}

/* SPDX-License-Identifier: MIT */
#include "idx2enc.h"
#include <stdlib.h>
#include <string.h>
#include <zlib.h>
#define HB 16

int idx2_enc_init(idx2_enc *e, int format, int w, int h, int tl, int level) {
  size_t a = (size_t)w * (size_t)h * (format ? 3 : 1), ts = (size_t)1 << tl;
  size_t body = 10 + 770 + (((size_t)w + ts - 1) / ts) * (((size_t)h + ts - 1) / ts) * 5 + a;
  memset(e, 0, sizeof *e);
  if (format < 0 || format > 2 || w < 1 || h < 1 || w > 65535 || h > 65535 || tl < 3 || tl > 6) return IDX_EFORMAT;
  e->format = format; e->width = w; e->height = h; e->tile_log2 = tl; e->level = level;
  e->out_cap = compressBound((uLong)body);
  e->prev = malloc(a); e->body = malloc(body); e->out = malloc(e->out_cap); e->table = malloc(sizeof(uint32_t) << HB);
  if (!e->prev || !e->body || !e->out || !e->table) { idx2_enc_free(e); return IDX_EMEM; }
  return IDX_OK;
}
void idx2_enc_free(idx2_enc *e) { free(e->prev); free(e->body); free(e->out); free(e->table); memset(e, 0, sizeof *e); }

static uint32_t hash4(const uint8_t *p, size_t stride, int bpp) { /* 2x2 (indexed) or 4x1+4x1 bytes */
  uint32_t a, b = 0;
  if (bpp == 1) a = p[0] | p[1] << 8 | (uint32_t)p[stride] << 16 | (uint32_t)p[stride + 1] << 24;
  else { memcpy(&a, p, 4); memcpy(&b, p + stride, 4); }
  return (a * 0x327e319du ^ b * 0x9e3779b1u) >> (32 - HB);
}
static unsigned absdiff(int a, int b) { int d = a - b; return (unsigned)(d < 0 ? -d : d); }
/* Lower is better. Indexed: mismatched pixels. Direct color: sum of absolute differences. */
static unsigned cost(const uint8_t *a, const uint8_t *b, size_t stride, int cols, int rows, int bpp, unsigned stop) {
  unsigned s = 0; int y, x, n = cols * bpp;
  for (y = 0; y < rows && s < stop; y++, a += stride, b += stride)
    if (bpp == 1) for (x = 0; x < n; x++) s += a[x] != b[x];
    else for (x = 0; x < n; x++) s += absdiff(a[x], b[x]);
  return s;
}

long idx2_encode(idx2_enc *e, const uint8_t *pal, const uint8_t *px, int key) {
  int w = e->width, h = e->height, fmt = e->format, bpp = fmt ? 3 : 1, ts = 1 << e->tile_log2;
  int tw = (w + ts - 1) / ts, th = (h + ts - 1) / ts, tx, ty, x, y, first = 0, last = 255, usepal = 0, usepix, t = 0;
  size_t stride = (size_t)w * (size_t)bpp, area = stride * (size_t)h, tiles = (size_t)tw * (size_t)th, coded = 0, o = 0;
  uint8_t *b = e->body, *q, *mode, *vec, *res; uLongf zn = (uLongf)e->out_cap; z_stream zs;
  int16_t *mv;
  key = key || !e->valid;
  if (!fmt) {
    if (key) usepal = 1;
    else if (memcmp(e->palette, pal, 768)) {
      usepal = 1;
      while (!memcmp(e->palette + 3 * first, pal + 3 * first, 3)) first++;
      while (!memcmp(e->palette + 3 * last, pal + 3 * last, 3)) last--;
    }
  }
  usepix = key || memcmp(e->prev, px, area);
  e->seq = key ? 0 : (e->seq + 1) & 255;
  b[0] = 0x82; b[1] = (uint8_t)((key ? 1 : 0) | (usepal ? 2 : 0) | (usepix ? 4 : 0)); b[2] = (uint8_t)e->seq; b[3] = (uint8_t)fmt;
  b[4] = (uint8_t)w; b[5] = (uint8_t)(w >> 8); b[6] = (uint8_t)h; b[7] = (uint8_t)(h >> 8); b[8] = (uint8_t)e->tile_log2; b[9] = 0;
  q = b + 10;
  if (usepal) { *q++ = (uint8_t)first; *q++ = (uint8_t)(last - first); memcpy(q, pal + 3 * first, 3 * (size_t)(last - first + 1)); q += 3 * (last - first + 1); }
  if (usepix) {
    if (!(mv = malloc(tiles * 2 * sizeof *mv))) return IDX_EMEM;
    mode = q; vec = mode + tiles;
    if (!key) {
      memset(e->table, 0, sizeof(uint32_t) << HB);
      for (y = 0; y + 1 < h; y++) for (x = y % 3; x + 1 < w; x += 3)
        e->table[hash4(e->prev + (size_t)y * stride + (size_t)(x * bpp), stride, bpp)] = (uint32_t)(y * w + x) + 1;
    }
    for (ty = 0; ty < th; ty++) for (tx = 0; tx < tw; tx++, t++) {
      int x0 = tx * ts, y0 = ty * ts, cols = w - x0 < ts ? w - x0 : ts, rows = h - y0 < ts ? h - y0 : ts, n;
      const uint8_t *cur = px + (size_t)y0 * stride + (size_t)(x0 * bpp);
      unsigned best, area_t = (unsigned)(cols * rows), c;
      int bx = 0, by = 0;
      mv[2 * t] = mv[2 * t + 1] = 0;
      if (key) { mode[t] = 3; coded += area_t; continue; }
      best = cost(cur, e->prev + (size_t)y0 * stride + (size_t)(x0 * bpp), stride, cols, rows, bpp, ~0u);
      if (!best) { mode[t] = 0; continue; }
      for (n = 0; n < 24 && best; n++) {
        static const int8_t near[8][2] = {{1,0},{-1,0},{0,1},{0,-1},{2,0},{-2,0},{0,2},{0,-2}};
        int dx, dy;
        if (n == 0) { if (!tx) continue; dx = mv[2 * t - 2]; dy = mv[2 * t - 1]; }
        else if (n == 1) { if (!ty) continue; dx = mv[2 * (t - tw)]; dy = mv[2 * (t - tw) + 1]; }
        else if (n < 10) { dx = near[n - 2][0]; dy = near[n - 2][1]; }
        else {
          int hx = x0 + (n - 10) * 7 % ts, hy = y0 + (n - 10) * 11 % ts; uint32_t p;
          if (hx + 2 > w || hy + 2 > h) continue;
          p = e->table[hash4(px + (size_t)hy * stride + (size_t)(hx * bpp), stride, bpp)];
          if (!p--) continue;
          dx = (int)(p % (uint32_t)w) - hx; dy = (int)(p / (uint32_t)w) - hy;
        }
        if ((dx == bx && dy == by) || dx < -32768 || dx > 32767 || dy < -32768 || dy > 32767) continue;
        if (x0 + dx < 0 || y0 + dy < 0 || x0 + dx + cols > w || y0 + dy + rows > h) continue;
        c = cost(cur, e->prev + (size_t)(y0 + dy) * stride + (size_t)((x0 + dx) * bpp), stride, cols, rows, bpp, best);
        if (c < best) { best = c; bx = dx; by = dy; }
      }
      if (!best) { mode[t] = 1; }
      else {
        unsigned intra;
        if (!fmt) intra = area_t * 5 / 8;
        else {
          int i; intra = 0;
          for (y = 0; y < rows; y++) for (x = 0; x < cols; x++) {
            const uint8_t *p = cur + (size_t)y * stride + (size_t)(3 * x), *l = x ? p - 3 : y ? p - stride : NULL;
            for (i = 0; i < 3; i++) intra += l ? absdiff(p[i], l[i]) : 32;
          }
        }
        mode[t] = best < intra ? 2 : 3;
        coded += area_t;
        if (mode[t] == 3) bx = by = 0;
      }
      mv[2 * t] = (int16_t)bx; mv[2 * t + 1] = (int16_t)by;
    }
    for (t = 0; t < (int)tiles; t++) if (mode[t] == 1 || mode[t] == 2) {
      int i; for (i = 0; i < 2; i++) { uint16_t v = (uint16_t)mv[2 * t + i]; *vec++ = (uint8_t)v; *vec++ = (uint8_t)(v >> 8); }
    }
    res = vec;
    for (y = 0; y < h; y++) for (tx = 0; tx < tw; tx++) {
      int ti = (y >> e->tile_log2) * tw + tx, x0 = tx * ts, cols = w - x0 < ts ? w - x0 : ts, m = mode[ti];
      const uint8_t *p = px + (size_t)y * stride + (size_t)(x0 * bpp), *r = NULL;
      if (m < 2) continue;
      if (m == 2) r = e->prev + (size_t)(y + mv[2 * ti + 1]) * stride + (size_t)((x0 + mv[2 * ti]) * bpp);
      if (!fmt) for (x = 0; x < cols; x++) res[o++] = m == 3 ? p[x] : p[x] == r[x] ? 0 : (uint8_t)(p[x] + (p[x] < r[x]));
      else for (x = 0; x < cols; x++, p += 3, o++) {
        static const uint8_t zero[3];
        const uint8_t *l = m == 2 ? r + 3 * x : x ? p - 3 : y & (ts - 1) ? p - stride : zero;
        uint8_t R = (uint8_t)(p[0] - l[0]), G = (uint8_t)(p[1] - l[1]), B = (uint8_t)(p[2] - l[2]);
        if (fmt == IDX_RGB565) { R &= 31; G &= 63; B &= 31; } else { R = (uint8_t)(R - G); B = (uint8_t)(B - G); }
        res[o] = R; res[coded + o] = G; res[2 * coded + o] = B;
      }
    }
    q = res + coded * (size_t)bpp;
    free(mv);
  }
  memset(&zs, 0, sizeof zs);
  if (deflateInit(&zs, e->level) != Z_OK) return IDX_EMEM;
  zs.next_in = b; zs.avail_in = (uInt)(q - b); zs.next_out = e->out; zs.avail_out = (uInt)zn;
  y = deflate(&zs, Z_FINISH); zn = zs.total_out; deflateEnd(&zs);
  if (y != Z_STREAM_END) return IDX_EZLIB;
  memcpy(e->prev, px, area); if (!fmt) memcpy(e->palette, pal, 768);
  e->valid = 1;
  return (long)zn;
}

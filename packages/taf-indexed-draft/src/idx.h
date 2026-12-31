/* Decoder for IDX1 frames and the draft generalized profile ("IDX2").
 * C99, zlib only. No terminal I/O: pass it one complete zlib stream per frame.
 * SPDX-License-Identifier: MIT */
#ifndef IDX_H
#define IDX_H
#include <stddef.h>
#include <stdint.h>

enum { IDX_PAL8 = 0, IDX_RGB565 = 1, IDX_RGB24 = 2 };
enum {
  IDX_OK = 0,
  IDX_EZLIB = -1,   /* corrupt, truncated, or trailing compressed data */
  IDX_EFORMAT = -2, /* bad header, flags, length or tile mode */
  IDX_ESEQ = -3,    /* delta without its predecessor: wait for a key */
  IDX_EREF = -4,    /* reference outside the previous image */
  IDX_ELIMIT = -5,  /* larger than the caller's limits */
  IDX_EMEM = -6
};

typedef struct {
  /* The last accepted image. A rejected frame leaves all of this unchanged. */
  int valid, profile, format, width, height, seq;
  uint8_t palette[768];
  uint8_t *pixels;   /* PAL8: 1 byte. Others: 3 bytes R,G,B (RGB565: 5,6,5-bit values). */
  /* Private */
  uint8_t *next;
  size_t cap;
  uint32_t max_pixels;
} idx_ctx;

void idx_init(idx_ctx *c, uint32_t max_pixels); /* 0 selects 2048*1536 */
void idx_reset(idx_ctx *c);                     /* drop the reference */
void idx_free(idx_ctx *c);
int  idx1_frame(idx_ctx *c, const uint8_t *z, size_t n); /* fixed 320x200, 256 colors */
int  idx2_frame(idx_ctx *c, const uint8_t *z, size_t n); /* draft */
void idx_rgba(const idx_ctx *c, uint8_t *out);           /* width*height*4 bytes */
#endif

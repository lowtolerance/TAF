/* Reference encoder for the draft generalized profile. SPDX-License-Identifier: MIT */
#ifndef IDX2ENC_H
#define IDX2ENC_H
#include "idx.h"
typedef struct {
  int format, width, height, tile_log2, level, seq, valid;
  uint8_t palette[768], *prev, *body, *out;
  uint32_t *table;
  size_t out_cap;
} idx2_enc;
int  idx2_enc_init(idx2_enc *e, int format, int width, int height, int tile_log2, int zlib_level);
void idx2_enc_free(idx2_enc *e);
/* Pixels use the decoder's layout. Returns the compressed size in e->out, or a negative error.
 * The frame counts as sent: call with key=1 after dropping any frame. */
long idx2_encode(idx2_enc *e, const uint8_t *palette, const uint8_t *pixels, int key);
#endif

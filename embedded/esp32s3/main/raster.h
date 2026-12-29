#pragma once

#include "taf_client.h"
#include "taf_font.h"

enum { GLYPH_W = 8, GLYPH_H = 16, SPAN_PIXELS = TAF_COLS * GLYPH_W * GLYPH_H };

// Build a tightly packed RGB565 rectangle. A short span has no screen-width stride.
static inline void raster(uint16_t *pixels, const uint8_t *cells, unsigned count) {
    for (unsigned y = 0; y < GLYPH_H; y++) {
        for (unsigned i = 0; i < count; i++) {
            uint8_t bits = taf_font[cells[2 * i]][y];
            uint8_t colors = cells[2 * i + 1];
            uint16_t fg = taf_palette[colors & 15];
            uint16_t bg = taf_palette[colors >> 4];
            for (unsigned mask = 0x80; mask; mask >>= 1)
                *pixels++ = (bits & mask) ? fg : bg;
        }
    }
}

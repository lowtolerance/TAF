#pragma once

#include <stdbool.h>
#include <stdint.h>

// Shared panel contract. Cells are [CP437 glyph, background:4 | foreground:4].
enum {
    TAF_COLS = 40, TAF_ROWS = 15, TAF_CELLS = TAF_COLS * TAF_ROWS,
    TAF_BYTES = TAF_CELLS * 2
};

enum {
    TAF_UP, TAF_DOWN, TAF_LEFT, TAF_RIGHT, TAF_ENTER, TAF_ESCAPE, TAF_TAB, TAF_BACKTAB, TAF_BYPASS
};

// A synchronous sink consumes a contiguous span within one row. The pointer
// belongs to the caller. Finish any asynchronous DMA before returning.
typedef void (*taf_draw)(unsigned col, unsigned row, const uint8_t *cells, unsigned count);

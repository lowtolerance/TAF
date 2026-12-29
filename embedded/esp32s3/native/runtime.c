// Exercise the reusable runtime with an unrelated tiny view, then test
// repeated boots and the actual RGB565 raster path of the offline demo.
#include <assert.h>
#include <limits.h>
#include <stdio.h>
#include <string.h>
#include "pedalboard.h"
#include "raster.h"

_Static_assert(sizeof(taf_runtime) <= 2 * TAF_BYTES + 64, "Unexpected runtime storage");
enum { WIDTH = TAF_COLS * GLYPH_W, HEIGHT = TAF_ROWS * GLYPH_H };
static uint16_t lcd[HEIGHT][WIDTH], pixels[SPAN_PIXELS];
static unsigned writes, sent, rendered;

static void draw(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    assert(row < TAF_ROWS && col < TAF_COLS && count && count <= TAF_COLS - col);
    raster(pixels, cells, count);
    for (unsigned y = 0; y < GLYPH_H; y++)
        memcpy(&lcd[row*GLYPH_H + y][col*GLYPH_W], pixels + y*count*GLYPH_W,
               count*GLYPH_W*sizeof *pixels);
    sent += count;
    writes++;
}

static void check_lcd(const taf_runtime *rt) {
    for (unsigned row = 0; row < TAF_ROWS; row++) {
        raster(pixels, rt->shown.cells + row*2*TAF_COLS, TAF_COLS);
        assert(memcmp(lcd[row*GLYPH_H], pixels, sizeof pixels) == 0);
    }
}

static bool handle(void *state, uint8_t key) {
    if (key != TAF_ENTER) return false;
    bool *on = state;
    *on = !*on;
    return true;
}

static void view(taf_canvas *canvas, const void *state) {
    rendered++;
    if (*(const bool *)state) {
        taf_text(canvas, 0, 0, "ON", 15);
        taf_fill(canvas, 39, 14, UINT_MAX, 0xdb, 10);
    }
}

static void runtime_test(void) {
    taf_runtime rt = {0};
    bool on = false;
    assert(taf_dispatch(&rt, TAF_ENTER) == 0);
    assert(taf_start(&rt, &on, view, handle, draw) == TAF_CELLS);
    assert(writes == TAF_ROWS && sent == TAF_CELLS);
    assert(!taf_dispatch(&rt, TAF_UP) && !taf_dispatch(&rt, 255));
    assert(rendered == 1);
    assert(taf_dispatch(&rt, TAF_ENTER) == 3 && on);
    assert(writes == TAF_ROWS + 2);
    assert(taf_refresh(&rt, false) == 0);
    assert(taf_dispatch(&rt, TAF_ENTER) == 3 && !on);
    check_lcd(&rt);
    memset(lcd, 0xac, sizeof lcd);
    assert(taf_refresh(&rt, true) == TAF_CELLS);
    check_lcd(&rt);

    taf_canvas c = rt.shown;
    taf_fill(&c, UINT_MAX, 1, UINT_MAX, '!', 6);
    taf_meter(&c, 1, UINT_MAX, UINT_MAX, UINT_MAX, 9);
    taf_text(&c, TAF_COLS, 0, "x", 5);
    assert(!memcmp(c.cells, rt.shown.cells, TAF_BYTES));
    taf_text(&c, 39, 0, "no wrap", 1);
    assert(c.cells[78] == 'n' && c.cells[80] == ' ');
    taf_meter(&c, 39, 14, UINT_MAX, UINT_MAX, 3);
    assert(c.cells[TAF_BYTES-2] == 0xdb && c.cells[TAF_BYTES-1] == 3);
    taf_button(&c, 2, "a deliberately overlong label that exceeds forty cells", 1);
    assert(c.cells[2*2*TAF_COLS] == '[' && c.cells[2*3*TAF_COLS-2] == ']');
    uint8_t focus = 0;
    assert(!taf_navigate(TAF_DOWN, &focus, 0));
    assert(taf_navigate(TAF_UP, &focus, 255) && focus == 254);
    assert(taf_navigate(TAF_TAB, &focus, 255) && focus == 0);
}

int main(void) {
    runtime_test();
    static taf_runtime rt;
    pedalboard board;
    pedalboard_start(&rt, &board, draw);
    taf_canvas boot = rt.shown;
    check_lcd(&rt);
    uint32_t seed = 42;
    for (unsigned step = 0; step < 4096; step++) {
        seed = seed * 1664525u + 1013904223u;
        sent = writes = 0;
        unsigned changed = taf_dispatch(&rt, seed >> 29);
        assert(changed == sent && writes <= sent);
        assert(board.focus < PEDAL_COUNT);
        for (unsigned i = 0; i < PEDAL_COUNT; i++) assert(board.level[i] <= 5);
        if (step % 64 == 0) check_lcd(&rt);
    }
    check_lcd(&rt);
    memset(&board, 0xff, sizeof board);
    memset(&rt, 0xff, sizeof rt);
    pedalboard_start(&rt, &board, draw);
    assert(!memcmp(boot.cells, rt.shown.cells, TAF_BYTES));
    check_lcd(&rt);
    printf("Native runtime passed 4096 taps, clipped drawing, full refresh, RGB565 spans and reboot (%zu B runtime, %zu B app).\n",
           sizeof rt, sizeof board);
}

#include "taf_native.h"
#include <string.h>

void taf_fill(taf_canvas *canvas, unsigned x, unsigned y, unsigned count, uint8_t glyph, uint8_t color) {
    if (x >= TAF_COLS || y >= TAF_ROWS) return;
    if (count > TAF_COLS - x) count = TAF_COLS - x;
    uint8_t *p = canvas->cells + 2 * (y * TAF_COLS + x);
    for (unsigned i = 0; i < count; i++) {
        *p++ = glyph;
        *p++ = color;
    }
}

void taf_text(taf_canvas *canvas, unsigned x, unsigned y, const char *text, uint8_t color) {
    if (x >= TAF_COLS || y >= TAF_ROWS) return;
    uint8_t *p = canvas->cells + 2 * (y * TAF_COLS + x);
    for (; x < TAF_COLS && *text; x++) {
        *p++ = (uint8_t)*text++;
        *p++ = color;
    }
}

static unsigned length(const char *text, unsigned max) {
    unsigned n = 0;
    while (n < max && text[n]) n++;
    return n;
}

void taf_center(taf_canvas *canvas, unsigned y, const char *text, uint8_t color) {
    taf_text(canvas, (TAF_COLS - length(text, TAF_COLS)) / 2, y, text, color);
}

void taf_button(taf_canvas *canvas, unsigned y, const char *label, uint8_t color) {
    unsigned n = length(label, TAF_COLS - 4);
    unsigned x = (TAF_COLS - n - 4) / 2;
    taf_fill(canvas, 0, y, TAF_COLS, ' ', color);
    taf_text(canvas, x, y, "[ ", color);
    taf_text(canvas, x + 2, y, label, color);
    taf_text(canvas, x + n + 2, y, " ]", color);
}

void taf_meter(taf_canvas *canvas, unsigned x, unsigned y, unsigned width, unsigned filled, uint8_t color) {
    if (x >= TAF_COLS || y >= TAF_ROWS) return;
    if (width > TAF_COLS - x) width = TAF_COLS - x;
    if (filled > width) filled = width;
    taf_fill(canvas, x, y, filled, 0xdb, color);
    taf_fill(canvas, x + filled, y, width - filled, 0xb0, color);
}

bool taf_navigate(uint8_t key, uint8_t *focus, uint8_t count) {
    if (!count || *focus >= count) return false;
    if (key == TAF_UP || key == TAF_BACKTAB)
        *focus = *focus ? *focus - 1 : count - 1;
    else if (key == TAF_DOWN || key == TAF_TAB)
        *focus = (*focus + 1) % count;
    else return false;
    return true;
}

static bool differs(const uint8_t *a, const uint8_t *b, unsigned x) {
    return a[2*x] != b[2*x] || a[2*x+1] != b[2*x+1];
}

unsigned taf_refresh(taf_runtime *rt, bool force) {
    if (!rt || !rt->render || !rt->draw) return 0;
    for (unsigned y = 0; y < TAF_ROWS; y++)
        taf_fill(&rt->next, 0, y, TAF_COLS, ' ', 7);
    rt->render(&rt->next, rt->state);
    unsigned sent = 0;
    for (unsigned y = 0; y < TAF_ROWS; y++) {
        const uint8_t *next = rt->next.cells + 2*y*TAF_COLS;
        uint8_t *shown = rt->shown.cells + 2*y*TAF_COLS;
        unsigned x = 0;
        while (x < TAF_COLS) {
            if (!force && !differs(next, shown, x)) {
                x++;
                continue;
            }
            unsigned start = x++;
            while (x < TAF_COLS && (force || differs(next, shown, x))) x++;
            unsigned count = x - start;
            rt->draw(start, y, next + 2*start, count);
            memcpy(shown + 2*start, next + 2*start, 2*count);
            sent += count;
        }
    }
    return sent;
}

unsigned taf_start(taf_runtime *rt, void *state, taf_render render, taf_handler handle, taf_draw draw) {
    if (!rt || !render || !handle || !draw) return 0;
    rt->state = state;
    rt->render = render;
    rt->handle = handle;
    rt->draw = draw;
    return taf_refresh(rt, true);
}

unsigned taf_dispatch(taf_runtime *rt, uint8_t key) {
    if (!rt || !rt->handle || key > TAF_BACKTAB || !rt->handle(rt->state, key)) return 0;
    return taf_refresh(rt, false);
}

#include "taf_ansi.h"
#include "taf_panel.h"
#include <stdio.h>

static bool put(taf_rbi_write write, void *context, const char *s) {
    size_t n = 0;
    while (s[n]) ++n;
    return write(context, s, n);
}

bool taf_ansi_start(taf_rbi_write write, void *context) { return put(write, context, "\033[0m\033[2J\033[H\033[?25l"); }
bool taf_ansi_end(taf_rbi_write write, void *context) { return put(write, context, "\033[0m\033[?25h\r\n"); }

// The panel counts colors in CGA order. ANSI swaps red and blue.
static unsigned ansi(unsigned color, unsigned normal, unsigned bright) {
    return (color & 8 ? bright : normal) + ((color & 1) << 2 | (color & 2) | (color >> 2 & 1));
}

static char ascii(uint8_t c) {
    if (c >= 32 && c < 127) return (char)c;
    return c == 219 ? '#' : c == 176 ? '.' : ' ';
}

bool taf_ansi_span(taf_rbi_write write, void *context, unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    if (row >= TAF_ROWS || col >= TAF_COLS || count > TAF_COLS - col) return false;
    char out[32 + TAF_COLS * 12];
    size_t n = (size_t)snprintf(out, sizeof out, "\033[%u;%uH", row + 1, col + 1);
    for (unsigned i = 0; i < count; ++i) {
        const uint8_t color = cells[2 * i + 1];
        if (!i || color != cells[2 * i - 1])
            n += (size_t)snprintf(out + n, sizeof out - n, "\033[%u;%um", ansi(color & 15, 30, 90), ansi(color >> 4, 40, 100));
        out[n++] = ascii(cells[2 * i]);
    }
    return write(context, out, n);
}

// A simulated LCD, not a transport. Reconstruct only the spans the native
// application painted. Never inspect the runtime's private grid or state.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif
#include "pedalboard.h"

static uint8_t display[TAF_BYTES];
static unsigned painted, spans;

static void draw(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    assert(cells && row < TAF_ROWS && col < TAF_COLS);
    assert(count && count <= TAF_COLS - col);
    memcpy(display + 2 * (row * TAF_COLS + col), cells, 2 * count);
    painted += count;
    spans++;
}

// Each record is two little-endian counters and the complete visible grid.
static void snapshot(void) {
    assert(painted <= TAF_CELLS && spans <= painted);
    const uint8_t counts[] = {painted, painted >> 8, spans, spans >> 8};
    if (fwrite(counts, 1, sizeof counts, stdout) != sizeof counts ||
        fwrite(display, 1, sizeof display, stdout) != sizeof display ||
        fflush(stdout) != 0) exit(1);
    painted = spans = 0;
}

int main(void) {
#ifdef _WIN32
    if (_setmode(_fileno(stdin), _O_BINARY) == -1 || _setmode(_fileno(stdout), _O_BINARY) == -1)
        return 1;
#endif
    static taf_runtime runtime;
    static pedalboard state;
    memset(display, 0xff, sizeof display);
    pedalboard_start(&runtime, &state, draw);
    assert(painted == TAF_CELLS);
    snapshot(); // boot output must precede the first input read
    int key;
    while ((key = getchar()) != EOF) {
        unsigned count = taf_dispatch(&runtime, (uint8_t)key);
        assert(count == painted);
        snapshot();
    }
    return ferror(stdin) ? 1 : 0;
}

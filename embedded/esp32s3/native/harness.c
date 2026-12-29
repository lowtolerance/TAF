// Binary filter for host integration tests. Keep stdio byte-transparent on Windows.
#include "taf_client.h"
#include <stdio.h>
#include <stdlib.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static void draw(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    (void)col;
    (void)row;
    (void)cells;
    (void)count;
}

static void send_bytes(const uint8_t *data, size_t size) {
    if (fwrite(data, 1, size, stdout) != size) exit(1);
}

int main(int argc, char **argv) {
#ifdef _WIN32
    if (_setmode(_fileno(stdin), _O_BINARY) == -1 || _setmode(_fileno(stdout), _O_BINARY) == -1)
        return 1;
#endif
    taf_client client = {.draw = draw, .send = send_bytes};
    uint8_t chunk[71];
    size_t n;
    while ((n = fread(chunk, 1, sizeof chunk, stdin)) != 0) taf_feed(&client, chunk, n);
    if (ferror(stdin)) return 1;
    if (argc > 1) taf_tap(&client, (uint8_t)atoi(argv[1]));
    send_bytes(client.grid, TAF_BYTES);
    return fflush(stdout) == 0 ? 0 : 1;
}

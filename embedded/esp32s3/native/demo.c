// Desktop display adapter for the same C app the ESP32-S3 boots.
#include "pedalboard.h"
#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static uint8_t display[TAF_BYTES];

static void draw(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    if (row >= TAF_ROWS || col >= TAF_COLS || count > TAF_COLS - col) {
        fputs("Invalid panel span\n", stderr);
        exit(EXIT_FAILURE);
    }
    memcpy(display + 2 * (row * TAF_COLS + col), cells, count * 2);
}

static void show(void) {
    puts("+----------------------------------------+");
    for (unsigned y = 0; y < TAF_ROWS; ++y) {
        char line[TAF_COLS + 1];
        char marker = '|';
        for (unsigned x = 0; x < TAF_COLS; ++x) {
            const uint8_t *cell = display + 2 * (y * TAF_COLS + x);
            if (cell[0] == '[' && (cell[1] >> 4) == 14) marker = '>';
            unsigned c = cell[0];
            line[x] = c == 219 ? '#' : c == 176 ? '.' : c >= 32 && c < 127 ? (char)c : ' ';
        }
        line[TAF_COLS] = '\0';
        printf("%c%s|\n", marker, line);
    }
    puts("+----------------------------------------+");
    fflush(stdout);
}

int main(void) {
    static taf_runtime runtime;
    static pedalboard state;
    puts("W/S move  A/D level  E select  B back  N/P next/prev  Q quit");
    puts("Type commands and press Enter. E sends the panel Enter key.");
    pedalboard_start(&runtime, &state, draw);
    show();
    char line[128];
    while (fgets(line, sizeof line, stdin)) {
        for (const char *p = line; *p; ++p) {
            uint8_t key;
            switch (tolower((unsigned char)*p)) {
                case 'w': key = TAF_UP; break;
                case 's': key = TAF_DOWN; break;
                case 'a': key = TAF_LEFT; break;
                case 'd': key = TAF_RIGHT; break;
                case 'e': key = TAF_ENTER; break;
                case 'b': key = TAF_ESCAPE; break;
                case 'n': key = TAF_TAB; break;
                case 'p': key = TAF_BACKTAB; break;
                case 'q': return EXIT_SUCCESS;
                default: continue;
            }
            taf_dispatch(&runtime, key);
            show();
        }
    }
    return ferror(stdin) || ferror(stdout) ? EXIT_FAILURE : EXIT_SUCCESS;
}

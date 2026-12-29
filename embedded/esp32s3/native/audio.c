// Offline adapter for the board DSP. Stdout contains only interleaved S16LE PCM.
#include "taf_dsp.h"
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#else
#include <unistd.h>
#endif

static void usage(void) {
    fputs("Usage: audio [BOOST ECHO REVERB]\n"
          "Levels: 0 (off), 20, 40, 60, 80, 100. Default: 0 80 60.\n"
          "stdin and stdout: 48000 Hz stereo signed 16-bit little-endian raw PCM.\n", stderr);
}

static int settings(pedalboard *p, char **args) {
    static const char *const values[] = {"0", "20", "40", "60", "80", "100"};
    for (unsigned i = 0; i < PEDAL_COUNT; ++i) {
        unsigned step = 0;
        while (step < 6 && strcmp(args[i], values[step])) ++step;
        if (step == 6) return 0;
        p->enabled[i] = step != 0;
        p->level[i] = (uint8_t)step;
    }
    return 1;
}

// A pipe can split a stereo frame at any byte. Read what is available
// without holding a short write until the rest of a 64-frame block arrives.
static int read_pcm(uint8_t *dst, size_t capacity) {
#ifdef _WIN32
    return _read(_fileno(stdin), dst, (unsigned)capacity);
#else
    return (int)read(STDIN_FILENO, dst, capacity);
#endif
}

int main(int argc, char **argv) {
    static taf_dsp dsp;
    pedalboard pedals = {.level = {2, 4, 3}, .enabled = {false, true, true}};
    if (argc == 2 && !strcmp(argv[1], "--help")) {
        usage();
        return EXIT_SUCCESS;
    }
    if (argc != 1 && (argc != 4 || !settings(&pedals, argv + 1))) {
        usage();
        return EXIT_FAILURE;
    }
#ifdef _WIN32
    if (_setmode(_fileno(stdin), _O_BINARY) == -1 ||
        _setmode(_fileno(stdout), _O_BINARY) == -1) {
        perror("audio: binary mode");
        return EXIT_FAILURE;
    }
#endif
    taf_dsp_init(&dsp, &pedals);
    uint8_t bytes[4 * TAF_AUDIO_FRAMES];
    int16_t stereo[2 * TAF_AUDIO_FRAMES];
    size_t held = 0;
    for (;;) {
        int n = read_pcm(bytes + held, sizeof bytes - held);
        if (n < 0) {
            if (errno == EINTR) continue;
            perror("audio: read");
            return EXIT_FAILURE;
        }
        if (!n) break;
        held += (size_t)n;
        size_t frames = held / 4;
        if (!frames) continue;
        for (size_t i = 0; i < frames * 2; ++i) {
            int v = bytes[2*i] | (bytes[2*i+1] << 8);
            stereo[i] = (int16_t)(v < 32768 ? v : v - 65536);
        }
        taf_dsp_process(&dsp, stereo, frames);
        for (size_t i = 0; i < frames * 2; ++i) {
            uint16_t v = (uint16_t)stereo[i];
            bytes[2*i] = (uint8_t)v;
            bytes[2*i+1] = (uint8_t)(v >> 8);
        }
        if (fwrite(bytes, 4, frames, stdout) != frames || fflush(stdout) == EOF) {
            perror("audio: write");
            return EXIT_FAILURE;
        }
        held -= frames * 4;
        memmove(bytes, bytes + frames * 4, held);
    }
    if (held) {
        fputs("audio: incomplete stereo frame at end of input\n", stderr);
        return EXIT_FAILURE;
    }
    return EXIT_SUCCESS;
}

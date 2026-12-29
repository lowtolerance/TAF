// Exercise the actual I2S-mode pedalboard callbacks with an in-memory sink.
#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#else
#include <time.h>
#endif
#include "taf_dsp.h"
#include "taf_i2s.h"

static taf_dsp dsp;
static taf_runtime rt;
static pedalboard panel;
static unsigned changes;
static int16_t pcm[TAF_AUDIO_FRAMES*2];
static bool waiting;

void taf_i2s_update(const pedalboard *p) {
    assert(waiting);
    waiting = false;
    changes++;
    taf_dsp_control(&dsp, p);
}

static void draw(unsigned x, unsigned y, const uint8_t *cells, unsigned count) {
    assert(!waiting && cells && x + count <= TAF_COLS && y < TAF_ROWS);
}

static void tap(uint8_t key) {
    waiting = true;
    assert(taf_dispatch(&rt, key) && !waiting);
}

static bool row_contains(unsigned y, const char *label) {
    char line[TAF_COLS+1] = {0};
    for (unsigned i = 0; i < TAF_COLS; i++)
        line[i] = (char)rt.shown.cells[(y*TAF_COLS+i)*2];
    return strstr(line, label) != NULL;
}

static int sample(void) {
    for (int b = 0; b < 4; b++) {
        for (unsigned i = 0; i < 2*TAF_AUDIO_FRAMES; i++) pcm[i] = 1000;
        taf_dsp_process(&dsp, pcm, TAF_AUDIO_FRAMES);
    }
    return pcm[2*TAF_AUDIO_FRAMES-1];
}

static double now(void) {
#ifdef _WIN32
    LARGE_INTEGER ticks, frequency;
    QueryPerformanceFrequency(&frequency);
    QueryPerformanceCounter(&ticks);
    return (double)ticks.QuadPart / frequency.QuadPart;
#else
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (double)t.tv_sec + (double)t.tv_nsec / 1e9;
#endif
}

static int compare(const void *a, const void *b) {
    double x = *(const double *)a, y = *(const double *)b;
    return (x > y) - (x < y);
}

static void benchmark(void) {
    // Measure compute time, excluding the fake input source and display.
    // This does not measure device I/O or scheduling on an ESP32-S3.
    enum { SECONDS = 16, BLOCKS = SECONDS * TAF_SAMPLE_RATE / TAF_AUDIO_FRAMES };
    static double times[BLOCKS];
    uint32_t rng = 42;
    double total = 0;
    unsigned late = 0;
    for (int b = 0; b < BLOCKS; b++) {
        if (b % 250 == 0) {
            tap(TAF_DOWN);
            tap((b / 250) % 2 ? TAF_LEFT : TAF_RIGHT);
        }
        for (unsigned i = 0; i < 2*TAF_AUDIO_FRAMES; i++) {
            rng = 1664525u*rng + 1013904223u;
            pcm[i] = (int16_t)((int)(rng >> 16) - 32768);
        }
        double start = now();
        taf_dsp_process(&dsp, pcm, TAF_AUDIO_FRAMES);
        times[b] = now() - start;
        total += times[b];
        if (times[b] * TAF_SAMPLE_RATE >= TAF_AUDIO_FRAMES) late++;
    }
    qsort(times, BLOCKS, sizeof *times, compare);
    printf("Host stereo DSP (%zu bytes): %d s of PCM in %.3f s. %d blocks, "
           "p99 %.2f us, max %.2f us, %u over 1333 us.\n",
           sizeof dsp, SECONDS, total, BLOCKS, times[BLOCKS*99/100]*1e6,
           times[BLOCKS-1]*1e6, late);
    assert(total > 0 && total < SECONDS && times[BLOCKS*99/100] < 64.0 / 48000);
}

int main(void) {
    pedalboard_start(&rt, &panel, draw);
    taf_dsp_init(&dsp, &panel);
    assert(row_contains(2, "48 kHz STEREO") && sample() == 1000);
    tap(TAF_ENTER);
    int boosted = sample();
    assert(boosted > 1700 && boosted < 1800);
    tap(TAF_RIGHT);
    int raised = sample();
    assert(raised > boosted);
    tap(TAF_ESCAPE);
    assert(row_contains(2, "DRY BYPASS") && sample() == 1000);
    assert(!taf_dispatch(&rt, TAF_RIGHT));
    tap(TAF_ENTER);
    assert(sample() == raised && changes == 4);
    tap(TAF_ESCAPE);
    assert(sample() == 1000);
    tap(TAF_ESCAPE);
    assert(sample() == 1000 && !panel.enabled[0] && panel.enabled[1] && panel.enabled[2]);
    tap(TAF_ENTER);
    benchmark();
    return 0;
}

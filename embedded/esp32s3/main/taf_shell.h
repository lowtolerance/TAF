#pragma once
#include "pedalboard.h"
#include "taf_values.h"

enum { TAF_HOME = TAF_BYPASS+1, TAF_REMOTE = 0x80 };
typedef enum { PEDAL, TEMPO, PRESETS, LAUNCHER, DIAGNOSTICS, PORTABLE } taf_page;
typedef int (*taf_transport)(unsigned slot,const char *path);
typedef struct { pv_string strings[4], prior[4]; char fields[24][161]; int result[8], v[16], previous[16], items[4][12]; uint8_t focus; } taf_portable;
typedef struct {
    taf_core core;
    taf_portable portable;
    // Each slot has one owner. NULL path polls, empty path cancels.
    taf_transport http, https;
    struct { taf_transport send; unsigned slot; uint32_t deadline; bool live; } requests[8];
    struct { uint32_t keys, paints, cells, peak_us, last_us, switches; } stats;
    uint32_t after_wait;
    taf_hal device;
    pedalboard pedal;
    taf_page page, next;
    uint8_t selection, action;
    unsigned bpm, beat;
    const char *status, *directory, *wifi, *ble;
} taf_shell;

bool taf_shell_start(taf_shell *, const taf_hal *, const char *directory);
void taf_shell_step(taf_shell *, uint32_t wait);
bool taf_remote_key(const uint8_t *data, size_t len, uint8_t *out);

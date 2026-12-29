#pragma once

#include "taf_core.h"

enum { PEDAL_COUNT = 3 };
typedef struct {
    uint8_t focus, level[PEDAL_COUNT];
    bool enabled[PEDAL_COUNT], paused;
} pedalboard;

// Cold boot or explicit restart. The shell may restore effect settings after this reset.
void pedalboard_start(taf_runtime *runtime, pedalboard *state, taf_draw draw);

enum { PEDAL_UPDATE = 1 };
extern const taf_app pedal_app;
void pedalboard_reset(pedalboard *);
bool pedalboard_apply(pedalboard *, uint8_t);
void pedalboard_view(taf_canvas *, const void *);

#pragma once

#include "taf_native.h"

enum { PEDAL_COUNT = 3 };
typedef struct {
    uint8_t focus, level[PEDAL_COUNT];
    bool enabled[PEDAL_COUNT], paused;
} pedalboard;

// Cold boot or explicit restart. State is local to this instance and volatile.
void pedalboard_start(taf_runtime *runtime, pedalboard *state, taf_draw draw);

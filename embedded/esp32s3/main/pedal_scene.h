#pragma once
#include "pedalboard.h"
#include "taf_rbi.h"

// A second view of the pedalboard, drawn by an RBI client. It shares the state
// and controls with the LCD view and never changes them.
typedef struct {
    pedalboard shown;
    bool controls;
    uint32_t scroll, travel, blip; // Map and pulse positions in 1/1000 pixels, tone time left in ms
    int knob[PEDAL_COUNT];         // Eased level, 0 to 1000
} pedal_scene;

// Draw one frame. controls is false while this viewer's keys are ignored.
// Returns false when the session is not live or has ended.
bool pedal_scene_frame(pedal_scene *, taf_rbi *, const pedalboard *, bool controls, uint32_t elapsed_ms);

#pragma once

#include "pedalboard.h"
#include <stdatomic.h>
#include <stddef.h>

enum {
    TAF_SAMPLE_RATE = 48000, TAF_AUDIO_FRAMES = 64,
    TAF_ECHO_FRAMES = TAF_SAMPLE_RATE * 3 / 10,
    TAF_ROOM_SAMPLES = 1499 + 1723 + 1999 + 2111 + 149 + 211 + 223 + 307
};

// One instance per stereo stream. Place in static storage, never on a task
// stack. Only the packed control word is shared between the UI and DSP.
typedef struct {
    atomic_uint requested;
    unsigned applied, ramp;
    float current[PEDAL_COUNT], target[PEDAL_COUNT], delta[PEDAL_COUNT];
    int16_t delay[TAF_ECHO_FRAMES][2];
    unsigned delay_pos, delay_valid;
    float room[TAF_ROOM_SAMPLES], damp[4];
    unsigned cursor[8], room_valid;
} taf_dsp;

// Initialize before starting either task. The UI publishes one snapshot
// after each change. Neither the board nor its pointers are retained.
void taf_dsp_init(taf_dsp *d, const pedalboard *p);
void taf_dsp_control(taf_dsp *d, const pedalboard *p);

// Audio thread only. Forget delayed samples after an I/O discontinuity.
void taf_dsp_discontinuity(taf_dsp *d);

// Single audio thread. Interleaved signed 16-bit L,R pairs in place.
// Controls are sampled once per call. Use 64 frames for the I2S path.
void taf_dsp_process(taf_dsp *d, int16_t *stereo, size_t frames);

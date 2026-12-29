#pragma once

#include "taf_client.h"

typedef struct {
    uint8_t history[8];
    uint8_t held;
    uint8_t ab;
    int steps;
} controls;

// One tap per press, after eight consecutive active-low samples. No autorepeat.
static inline bool pressed(controls *c, unsigned button, bool down) {
    uint8_t bit = (uint8_t)(1u << button);
    uint8_t history = (uint8_t)((c->history[button] << 1) | down);
    c->history[button] = history;
    if (history == 0) c->held &= (uint8_t)~bit;
    if (history != 0xff || (c->held & bit)) return false;
    c->held |= bit;
    return true;
}

// Four legal Gray-code edges per detent. Diagonal jumps lose direction.
static inline int detent(controls *c, unsigned ab) {
    static const int direction[16] = {0,1,-1,0, -1,0,0,1, 1,0,0,-1, 0,-1,1,0};
    if ((c->ab ^ ab) == 3) c->steps = 0;
    c->steps += direction[c->ab * 4 + ab];
    c->ab = (uint8_t)ab;
    if (c->steps == 4 || c->steps == -4) {
        int change = c->steps / 4;
        c->steps = 0;
        return change;
    }
    return 0;
}

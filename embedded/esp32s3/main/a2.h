#pragma once
#include <stdbool.h>
#include <stdint.h>

// 64 stereo frames at 48 kHz. One owner, the I2S task.
enum { A2_COIL = 38, A2_RUN = 39, A2_SWITCH = 40,
       A2_BOOT = 450, A2_SETTLE = 18, A2_DRAIN = 12, A2_FADE = 256 };
typedef struct { unsigned boot, settle, drain, fade; bool coil, run; } a2_path;

static inline void a2_reset(a2_path *s) {
    *s = (a2_path){.boot = A2_BOOT};
}

static inline void a2_tick(a2_path *s, bool wet) {
    if (s->boot) { --s->boot; return; }
    if (s->drain) {
        if (!--s->drain) { s->coil = false; s->boot = A2_SETTLE; }
        return;
    }
    if (!wet) {
        if (s->coil && !s->fade) { s->run = false; s->drain = A2_DRAIN; }
        return;
    }
    if (!s->coil) { s->coil = true; s->settle = A2_SETTLE; }
    else if (s->settle) --s->settle;
    else s->run = true;
}

static inline void a2_frame(a2_path *s, bool wet) {
    if (wet && s->run) { if (s->fade < A2_FADE) ++s->fade; }
    else if (s->fade) --s->fade;
}

static inline int32_t a2_sample(const a2_path *s, int32_t sample, unsigned permille) {
    // Bound the first product to 32-bit signed range. Avoid unsigned promotion.
    return (sample * (int32_t)s->fade / A2_FADE) * (int32_t)permille / 1000;
}

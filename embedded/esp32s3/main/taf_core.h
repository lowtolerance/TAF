#pragma once
#include "taf_native.h"
#include <stddef.h>

// All hooks are synchronous on the UI owner. Only input may block, up to wait_ms.
// Audio publishes a control snapshot. The driver owns streaming and DMA.
typedef struct {
    void *context;
    taf_draw draw;
    uint32_t (*millis)(void *);
    bool (*input)(void *, uint32_t wait_ms, uint8_t *key);
    bool (*read)(void *, const char *key, void *dst, size_t exact_size);
    bool (*write)(void *, const char *key, const void *src, size_t size);
    bool (*audio)(void *, unsigned command, const void *data, size_t size);
    uint32_t (*micros)(void *); // optional profiling clock
} taf_hal;

typedef enum { TAF_KEY_EVENT, TAF_TIMER_EVENT, TAF_USER_EVENT } taf_kind;
typedef struct { taf_kind kind; uint16_t id; int32_t value; } taf_event;
typedef struct taf_core taf_core;
typedef struct {
    bool (*mount)(taf_core *);
    bool (*event)(taf_core *, taf_event); // true requests a repaint
    taf_render view;
    void (*unmount)(taf_core *);
} taf_app;

enum { TAF_TIMERS = 8, TAF_QUEUE = 16 };
typedef struct { uint32_t due, period; bool live; } taf_timer_slot;
struct taf_core {
    taf_runtime screen;
    taf_hal hal;
    taf_app app;
    void *state;
    unsigned char *arena;
    size_t capacity, used;
    taf_timer_slot timers[TAF_TIMERS];
    taf_event queue[TAF_QUEUE];
    unsigned first, count;
    bool mounted, busy;
};

// Zero-initialize the core. State and optional arena are borrowed until close.
// A failed mount also invokes unmount. No recursive open/step/close.
bool taf_open(taf_core *, const taf_app *, const taf_hal *, void *state, void *arena, size_t bytes);
void taf_close(taf_core *);
unsigned taf_step(taf_core *, uint32_t max_wait_ms);
bool taf_post(taf_core *, uint16_t id, int32_t value);
bool taf_schedule(taf_core *, unsigned slot, uint32_t delay_ms, uint32_t period_ms);
void taf_cancel(taf_core *, unsigned slot);
void *taf_alloc(taf_core *, size_t bytes);

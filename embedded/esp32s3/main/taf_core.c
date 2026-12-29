#include "taf_core.h"
#include <string.h>

void *taf_alloc(taf_core *c, size_t bytes) {
    if (!c || !c->mounted || !bytes || bytes > c->capacity - c->used) return NULL;
    const size_t align = _Alignof(max_align_t);
    unsigned char *p = c->arena + c->used;
    size_t pad = (align - (uintptr_t)p % align) % align;
    if (pad > c->capacity - c->used - bytes) return NULL;
    c->used += pad + bytes;
    return memset(p + pad, 0, bytes);
}

bool taf_post(taf_core *c, uint16_t id, int32_t value) {
    if (!c || !c->mounted || c->count == TAF_QUEUE) return false;
    c->queue[(c->first + c->count) % TAF_QUEUE] = (taf_event){TAF_USER_EVENT,id,value};
    ++c->count;
    return true;
}

bool taf_schedule(taf_core *c, unsigned slot, uint32_t delay, uint32_t period) {
    if (!c || !c->mounted || slot >= TAF_TIMERS || delay > INT32_MAX || period > INT32_MAX)
        return false;
    c->timers[slot] = (taf_timer_slot){c->hal.millis(c->hal.context) + delay,period,true};
    return true;
}

void taf_cancel(taf_core *c, unsigned slot) {
    if (c && slot < TAF_TIMERS) c->timers[slot].live = false;
}

static void paint(taf_canvas *canvas, const void *ctx) {
    const taf_core *c = ctx;
    c->app.view(canvas, c->state);
}

static bool key_event(void *ctx, uint8_t key) {
    taf_core *c = ctx;
    return c->app.event(c, (taf_event){TAF_KEY_EVENT,key,0});
}

static void release(taf_core *c) {
    c->busy = true;
    if (c->app.unmount) c->app.unmount(c);
    memset(c, 0, sizeof *c);
}

bool taf_open(taf_core *c, const taf_app *app, const taf_hal *hal, void *state,
              void *arena, size_t bytes) {
    if (!c || c->busy || c->mounted || !app || !app->event || !app->view ||
        !hal || !hal->millis || !hal->draw || (!arena && bytes)) return false;
    c->app = *app;
    c->hal = *hal;
    c->state = state;
    c->arena = arena;
    c->capacity = bytes;
    c->mounted = c->busy = true;
    if (c->app.mount && !c->app.mount(c)) {
        release(c);
        return false;
    }
    taf_start(&c->screen, c, paint, key_event, c->hal.draw);
    c->busy = false;
    return true;
}

void taf_close(taf_core *c) {
    if (c && c->mounted && !c->busy) release(c);
}

// Unsigned half-range comparison keeps deadlines valid across clock rollover.
static bool due(uint32_t now, uint32_t deadline) {
    return now - deadline <= INT32_MAX;
}

unsigned taf_step(taf_core *c, uint32_t wait) {
    if (!c || !c->mounted || c->busy) return 0;
    c->busy = true;
    uint32_t now = c->hal.millis(c->hal.context);
    if (wait > INT32_MAX) wait = INT32_MAX;
    if (c->count) wait = 0;
    for (unsigned i=0; i<TAF_TIMERS; i++) {
        taf_timer_slot t = c->timers[i];
        if (!t.live) continue;
        uint32_t left = due(now,t.due) ? 0 : t.due - now;
        if (left < wait) wait = left;
    }
    unsigned sent = 0;
    uint8_t key;
    if (c->hal.input && c->hal.input(c->hal.context,wait,&key))
        sent = taf_dispatch(&c->screen,key);

    bool dirty = false;
    // Capture queue depth so self-posting callbacks cannot starve the clock.
    for (unsigned n=c->count; n; --n) {
        taf_event event = c->queue[c->first];
        c->first = (c->first + 1) % TAF_QUEUE;
        --c->count;
        dirty |= c->app.event(c,event);
    }
    now = c->hal.millis(c->hal.context);
    for (unsigned i=0; i<TAF_TIMERS; i++) {
        taf_timer_slot *t = &c->timers[i];
        if (!t->live || !due(now,t->due)) continue;
        // Re-arm before callback so it can cancel or replace its own slot.
        uint32_t late = now - t->due;
        if (t->period) t->due = now + (t->period - late % t->period);
        else t->live = false;
        dirty |= c->app.event(c,(taf_event){TAF_TIMER_EVENT,i,(int32_t)late});
    }
    if (dirty) sent += taf_refresh(&c->screen,false);
    c->busy = false;
    return sent;
}

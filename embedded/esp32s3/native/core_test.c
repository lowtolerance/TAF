#include "pedalboard.h"
#include "taf_ui.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static uint32_t hash = 2166136261u, now;
static int pending = -1;
static void mix(const uint8_t *p,unsigned n) {
    while (n--) hash = (hash ^ *p++) * 16777619u;
}
static void draw(unsigned x,unsigned y,const uint8_t *p,unsigned n) {
    assert(x+n <= TAF_COLS && y < TAF_ROWS);
    mix((uint8_t[]){x,y,n},3);
    mix(p,n*2);
}
void taf_i2s_update(const pedalboard *p) {
    mix(&p->focus,1);
    mix(p->level,3);
    for (int i=0;i<3;i++) mix((uint8_t[]){p->enabled[i]},1);
    mix((uint8_t[]){p->paused},1);
}
static bool publish(void *ctx,unsigned op,const void *data,size_t n) {
    assert(ctx == data && op == PEDAL_UPDATE && n == sizeof(pedalboard));
    taf_i2s_update(data);
    return true;
}
static uint32_t clock_ms(void *ctx) { (void)ctx; return now; }
static bool poll_key(void *ctx,uint32_t wait,uint8_t *key) {
    (void)ctx;
    if (pending < 0) { now += wait; return false; }
    *key = pending;
    pending = -1;
    return true;
}

static unsigned events,ticks,closed;
static bool mount(taf_core *c) {
    unsigned char *p = taf_alloc(c,7);
    if (!p) return false;
    assert((uintptr_t)p % _Alignof(max_align_t) == 0 && !*p);
    *p = 42;
    assert(!taf_alloc(c,SIZE_MAX));
    return taf_schedule(c,0,6,10);
}
static void cleanup(taf_core *c) { ++closed; taf_close(c); }
static bool receive(taf_core *c,taf_event e) {
    assert(!taf_step(c,20));
    if (e.kind == TAF_USER_EVENT) {
        assert(e.id == events && e.value == -(int)events);
        if (!events++) assert(taf_post(c,TAF_QUEUE,-TAF_QUEUE));
        return false;
    }
    assert(e.kind == TAF_TIMER_EVENT && e.id == 0);
    assert(e.value == (ticks ? 23 : 0));
    if (++ticks == 2) taf_cancel(c,0);
    return true;
}
static void view(taf_canvas *screen,const void *state) {
    (void)state;
    taf_node items[] = {
        {.type=TAF_BAR,.x=39,.width=8,.color=1,.value='-'},
        {.type=TAF_LABEL,.x=39,.color=2,.text=ticks ? "on" : "idle"}
    };
    taf_layout(screen,items,2);
}
int main(void) {
    taf_core c = {0};
    pedalboard p;
    taf_hal hal = {.context=&p,.draw=draw,.audio=publish,.millis=clock_ms,.input=poll_key};
    assert(taf_open(&c,&pedal_app,&hal,&p,NULL,0));
    uint32_t seed = 43;
    for (int i=0;i<1024;i++) {
        seed = seed*1664525u + 1013904223u;
        pending = (seed >> 16) % 9;
        taf_step(&c,0);
    }
    // Golden LCD spans interleaved with I2S snapshots from A2 at 5ebf2db.
    assert(hash == 0x774d93c9u);
    taf_close(&c);
    taf_app app = {mount,receive,view,cleanup};
    unsigned char arena[65];
    now = UINT32_MAX - 3;
    assert(!taf_open(&c,&app,&hal,NULL,NULL,0) && closed == 1);
    assert(taf_open(&c,&app,&hal,NULL,arena+1,64));
    assert(!taf_schedule(&c,0,UINT32_MAX,0));
    for (int i=0;i<TAF_QUEUE;i++) assert(taf_post(&c,i,-i));
    assert(!taf_post(&c,42,0));
    assert(!taf_step(&c,50) && events == TAF_QUEUE && c.count == 1);
    assert(!taf_step(&c,50) && events == TAF_QUEUE+1);
    assert(taf_step(&c,50) == 1 && ticks == 1 && now == 2);
    now += 33;
    assert(!taf_step(&c,50) && ticks == 2);
    assert(!taf_step(&c,50) && now == 85);
    taf_close(&c);
    assert(!taf_post(&c,1,1) && !c.used && closed == 2);
    assert(taf_open(&c,&app,&hal,NULL,arena+1,64));
    taf_close(&c);
    printf("E1-E3 and A2 trace passed, core %u bytes\n",(unsigned)sizeof c);
}

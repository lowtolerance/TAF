#include "taf_shell.h"
#include "taf_presets.h"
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
static taf_shell shell;
static uint8_t saved[TAF_PRESET_BYTES];
static unsigned writes;
static bool save(void *ctx,const char *key,const void *src,size_t n) {
    assert(ctx==&shell.pedal && !strcmp(key,"pedal_v1") && n==sizeof saved);
    memcpy(saved,src,n);
    ++writes;
    return true;
}
static bool restore(void *ctx,const char *key,void *dst,size_t n) {
    assert(ctx==&shell.pedal && !strcmp(key,"pedal_v1") && n==sizeof saved);
    if (!writes) return false;
    memcpy(dst,saved,n);
    return true;
}
static void tap(unsigned key) {
    pending = key;
    taf_shell_step(&shell,0);
    assert(pending==-1);
}
static void services(taf_hal hal) {
    hal.context = &shell.pedal;
    hal.write = save;
    hal.read = restore;
    hash = 2166136261u;
    assert(taf_shell_start(&shell,&hal,"."));
    uint32_t seed = 43;
    for (int i=0;i<1024;i++) {
        seed = seed*1664525u + 1013904223u;
        tap((seed >> 16) % 9);
    }
    assert(hash==0x774d93c9u && !writes);
    taf_close(&shell.core);
    assert(taf_shell_start(&shell,&hal,"."));
    uint8_t remote;
    for (unsigned i=0;i<256;i++) {
        uint8_t b = i;
        assert(taf_remote_key(&b,1,&remote)==(i>='0' && i<='4'));
    }
    assert(!taf_remote_key((const uint8_t *)"30",2,&remote));
    assert(taf_remote_key((const uint8_t *)"3",1,&remote));
    tap(remote);
    assert(shell.pedal.level[0]==3);
    tap(TAF_ESCAPE);
    tap(TAF_REMOTE|TAF_ENTER);
    assert(shell.pedal.paused);
    tap(TAF_HOME);
    tap(TAF_REMOTE|TAF_ENTER);
    assert(shell.page==LAUNCHER);
    tap(TAF_DOWN);
    tap(TAF_DOWN);
    tap(TAF_ENTER);
    assert(shell.page==PRESETS);
    tap(TAF_REMOTE|TAF_ENTER);
    assert(!writes);
    tap(TAF_ENTER);
    assert(writes==1);
    tap(TAF_BYPASS);
    assert(shell.page==PEDAL && !shell.pedal.paused && shell.pedal.level[0]==3);
    tap(TAF_HOME);
    tap(TAF_DOWN);
    tap(TAF_ENTER);
    assert(shell.page==TEMPO);
    taf_shell_step(&shell,1000);
    assert(shell.beat==1);
    tap(remote);
    assert(shell.bpm==121);
    tap(TAF_ESCAPE);
    assert(!shell.core.timers[0].live);
    tap(TAF_DOWN);
    tap(TAF_ENTER);
    tap(TAF_ENTER);
    assert(writes==1);
    taf_close(&shell.core);
    assert(taf_shell_start(&shell,&hal,NULL));
    assert(shell.pedal.level[0]==3 && !shell.pedal.paused);
    saved[5]^=1;
    taf_close(&shell.core);
    assert(taf_shell_start(&shell,&hal,NULL) && shell.pedal.level[0]==2);
    pedalboard p = shell.pedal;
    // Never overwrite caller files if launched outside the disposable test directory.
    FILE *guard = fopen("TAFPED0.BIN","rb");
    assert(!guard);
    guard = fopen("TAFPED1.BIN","rb");
    assert(!guard);
    assert(!taf_export_preset(NULL,&p) && !taf_import_preset(".",&p));
    assert(taf_export_preset(".",&p));
    p.level[0]=4;
    assert(taf_export_preset(".",&p));
    p.level[0]=1;
    assert(taf_import_preset(".",&p) && p.level[0]==4);
    FILE *f = fopen("TAFPED1.BIN","ab");
    assert(f && fputc(0,f)==0 && !fclose(f));
    assert(taf_import_preset(".",&p) && p.level[0]==2);
    assert(!remove("TAFPED0.BIN") && !remove("TAFPED1.BIN"));
    taf_close(&shell.core);
    puts("E4-E6 preset recovery, remote restrictions, launcher and A2 trace passed");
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
    services(hal);
    printf("E1-E3 and A2 trace passed, core %u bytes\n",(unsigned)sizeof c);
}

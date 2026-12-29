#include "a2.h"
#include "controls.h"
#include "pedalboard.h"
#include <assert.h>
#include <stdio.h>

static void sink(unsigned x, unsigned y, const uint8_t *data, unsigned n) {
    assert(data && x+n<=TAF_COLS && y<TAF_ROWS);
}
static a2_path s;
static void block(bool wet) {
    a2_tick(&s, wet);
    for (int i=0;i<64;++i) {
        a2_frame(&s,wet);
        assert(s.fade<=256 && (!s.fade || s.run) && (!s.run || s.coil));
        if (!s.run) assert(a2_sample(&s,32767,505)==0);
    }
}
int main(void) {
    pedalboard p;
    taf_runtime rt={0};
    pedalboard_start(&rt,&p,sink);
    assert(!p.paused && taf_dispatch(&rt,TAF_BYPASS) && p.paused);
    assert(taf_dispatch(&rt,TAF_BYPASS) && !p.paused);
    controls foot={0};
    int events=0;
    for (int i=0;i<100;i++) events+=pressed(&foot,0,i<50 || i>=70);
    assert(events==2);
    a2_reset(&s);
    for(int i=0;i<A2_BOOT;i++){block(true); assert(!s.coil);}
    for(int i=0;i<=A2_SETTLE;i++){block(true);assert(s.coil&&!s.run);}
    for(int i=0;i<4;i++) block(true);
    assert(a2_sample(&s,10000,505)==5050 && a2_sample(&s,-32768,1000)==-32768);
    for(int i=0;i<4;i++) block(false);
    assert(s.coil && !s.fade);
    block(false);
    assert(!s.run && s.coil);
    for(int i=0;i<A2_DRAIN;i++) block(false);
    assert(!s.coil);
    for(int i=0;i<12000;i++) {
        if(i%1103==0) a2_reset(&s);
        block((i%129)<(i%105));
    }
    puts("A2 host PASS: input, relay, mute, gain, rapid changes and recovery");
}

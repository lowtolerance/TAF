#include "taf_shell.h"
#include "taf_presets.h"
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

bool taf_remote_key(const uint8_t *data, size_t len, uint8_t *out) {
    if (!data || !out || len!=1 || *data<TAF_UP+'0' || *data>TAF_ENTER+'0') return false;
    *out = TAF_REMOTE | (*data-'0');
    return true;
}

static void publish(taf_shell *s) {
    if (s->device.audio)
        s->device.audio(s->device.context,PEDAL_UPDATE,&s->pedal,sizeof s->pedal);
}
static uint32_t clock_ms(void *ctx) {
    taf_shell *s = ctx;
    return s->device.millis(s->device.context);
}

// Poll on the UI clock. The socket adapter never blocks or touches app state.
// INT_MIN means pending, nonnegative values succeed, -(status+1) rejects.
static inline void portable_get(taf_core *c,unsigned id,unsigned slot,const char *path) {
    taf_shell *s=c->hal.context;
    bool secure=path[0]=='h';
    taf_transport send=secure?s->https:s->http;
    s->requests[id].send=send;
    s->requests[id].slot=slot;
    s->requests[id].deadline=clock_ms(s)+(secure?12000:3000);
    s->requests[id].live=true;
    s->portable.result[id]=send ? send(slot,path) : -1;
    taf_schedule(c,id,1,0);
}
static inline int portable_poll(taf_core *c,unsigned id) {
    taf_shell *s=c->hal.context;
    unsigned slot=s->requests[id].slot;
    int value=s->portable.result[id];
    if (value==INT_MIN) {
        if (clock_ms(s)-s->requests[id].deadline<=INT32_MAX) {
            s->requests[id].send(slot,"");
            value=-1;
        } else value=s->requests[id].send(slot,NULL);
    }
    if (value==INT_MIN) taf_schedule(c,id,20,0);
    else s->requests[id].live=false;
    return value;
}
#include "portable_apps.h"

static uint32_t microtime(taf_shell *s) {
    return s->device.micros ? s->device.micros(s->device.context) : clock_ms(s)*1000u;
}
static bool input(void *ctx, uint32_t wait, uint8_t *key) {
    taf_shell *s = ctx;
    bool ready = s->device.input(s->device.context,wait,key);
    s->after_wait = microtime(s);
    if (!ready) return false;
    if (*key & TAF_REMOTE) {
        if (s->page!=TEMPO && (s->page!=PEDAL || s->pedal.paused)) return false;
        *key &= ~TAF_REMOTE;
        if (*key>TAF_ENTER) return false;
    }
    if (s->page!=DIAGNOSTICS) s->stats.keys++;
    if (*key==TAF_HOME) {
        s->next = LAUNCHER;
        if (s->page!=PORTABLE) s->selection = s->page>=LAUNCHER ? 0 : s->page;
        return false;
    }
    if (*key==TAF_BYPASS && s->page!=PEDAL) {
        if (pedalboard_apply(&s->pedal,*key)) publish(s);
        s->next = PEDAL;
        return false;
    }
    if (*key==TAF_ESCAPE && s->page!=PEDAL) {
        s->next = s->page==LAUNCHER ? PEDAL : LAUNCHER;
        return false;
    }
    return true;
}
static bool audio(void *ctx,unsigned op,const void *data,size_t n) {
    taf_shell *s = ctx;
    return s->device.audio && s->device.audio(s->device.context,op,data,n);
}

static const char *const names[] = {"Pedalboard","Tempo light","Presets"};
enum { BUILTINS = sizeof names / sizeof *names, MENU_COUNT = BUILTINS + PORTABLE_COUNT };
static bool menu_event(taf_core *c, taf_event e) {
    taf_shell *s = c->state;
    if (e.kind!=TAF_KEY_EVENT) return false;
    if (e.id==TAF_RIGHT) s->next = DIAGNOSTICS;
    if (e.id==TAF_ENTER) s->next = s->selection<BUILTINS ? (taf_page)s->selection : PORTABLE;
    return taf_navigate(e.id,&s->selection,MENU_COUNT);
}
static void menu_view(taf_canvas *v,const void *state) {
    const taf_shell *s = state;
    taf_center(v,1,"TAF   /   APPS",0xe0);
    unsigned first=(s->selection/5)*5;
    for (unsigned i=first;i<MENU_COUNT && i<first+5;i++) {
        const char *title=i<BUILTINS ? names[i] : portable_apps[i-BUILTINS].title;
        taf_button(v,3+i-first,title,s->selection==i ? 0x1f : 7);
    }
    if (MENU_COUNT>5) {
        char page[24];
        snprintf(page,sizeof page,"%u / %u",first/5+1,(unsigned)((MENU_COUNT+4)/5));
        taf_center(v,8,page,7);
    }
    taf_center(v,9,s->pedal.paused ? "PEDAL PAUSED" : "PEDAL ACTIVE",11);
    if (s->wifi) taf_center(v,11,s->wifi,14);
    if (s->ble) taf_center(v,12,s->ble,14);
    taf_center(v,14,"Select opens   Right stats   Back",7);
}

static bool tempo_mount(taf_core *c) {
    taf_shell *s = c->state;
    s->beat = 0;
    unsigned ms = (60000+s->bpm/2)/s->bpm;
    return taf_schedule(c,0,ms,ms);
}
static bool tempo_event(taf_core *c, taf_event e) {
    taf_shell *s = c->state;
    if (e.kind==TAF_TIMER_EVENT) {
        s->beat = (s->beat+1+(unsigned)e.value/c->timers[0].period)%4;
        return true;
    }
    if (e.kind!=TAF_KEY_EVENT) return false;
    if ((e.id==TAF_UP || e.id==TAF_RIGHT) && s->bpm<240) ++s->bpm;
    else if ((e.id==TAF_DOWN || e.id==TAF_LEFT) && s->bpm>30) --s->bpm;
    else if (e.id!=TAF_ENTER) return false;
    return tempo_mount(c);
}
static void tempo_view(taf_canvas *v,const void *state) {
    const taf_shell *s = state;
    char text[24];
    snprintf(text,sizeof text,"%u BPM",s->bpm);
    taf_center(v,1,"TAF   /   TEMPO LIGHT",0xe0);
    taf_center(v,4,text,15);
    for (unsigned i=0;i<4;i++)
        for (unsigned y=6;y<10;y++)
            taf_fill(v,5+i*8,y,6,' ',i==s->beat ? (i ? 0xb0 : 0xe0) : 0x10);
    taf_center(v,12,"Arrows adjust    Select restarts",11);
    taf_center(v,14,"Back to apps",7);
}

static const char *const actions[] = {"Save for boot","Recall saved","Export to SD","Import from SD"};
static bool preset_event(taf_core *c,taf_event e) {
    taf_shell *s = c->state;
    if (e.kind!=TAF_KEY_EVENT) return false;
    s->status = NULL;
    if (e.id!=TAF_ENTER) {
        taf_navigate(e.id,&s->action,s->directory ? 4 : 2);
        return true;
    }
    if (!s->pedal.paused) { s->status = "Pause pedal before changing presets"; return true; }
    if (s->action>=2 && !s->directory) { s->status = "SD unavailable"; return true; }
    bool ok;
    switch (s->action) {
    case 0: ok = taf_save_preset(&s->device,&s->pedal); break;
    case 1: ok = taf_load_preset(&s->device,&s->pedal); break;
    case 2: ok = taf_export_preset(s->directory,&s->pedal); break;
    default: ok = taf_import_preset(s->directory,&s->pedal); break;
    }
    if (ok && (s->action & 1)) publish(s);
    s->status = ok ? "Done" : "Failed or invalid preset";
    return true;
}
static void preset_view(taf_canvas *v,const void *state) {
    const taf_shell *s = state;
    taf_center(v,1,"TAF   /   PRESETS",0xe0);
    for (unsigned i=0;i<(s->directory ? 4u : 2u);i++) taf_button(v,3+i*2,actions[i],s->action==i ? 0x1f : 7);
    taf_center(v,12,s->status ? s->status : "Select to confirm",14);
    taf_center(v,14,"Back to apps",7);
}

static bool diagnostic_event(taf_core *c,taf_event e) {
    if (e.kind!=TAF_KEY_EVENT || e.id!=TAF_ENTER) return false;
    taf_shell *s = c->state;
    s->stats.keys = s->stats.paints = s->stats.cells = 0;
    s->stats.switches = s->stats.last_us = s->stats.peak_us = 0;
    return true;
}
static void diagnostic_view(taf_canvas *v,const void *state) {
    const taf_shell *s = state;
    taf_center(v,1,"TAF   /   UI DIAGNOSTICS",0xe0);
    const char *const names[] = {"Keys","Paints","Cells sent","Last paint us","Peak paint us",
                                 "App switches","Shell bytes"};
    const uint32_t values[] = {s->stats.keys,s->stats.paints,s->stats.cells,s->stats.last_us,
                               s->stats.peak_us,s->stats.switches,sizeof *s};
    for (unsigned i=0;i<sizeof values/sizeof *values;i++) {
        char value[16];
        snprintf(value,sizeof value,"%lu",(unsigned long)values[i]);
        taf_text(v,4,i+3,names[i],7);
        taf_text(v,24,i+3,value,11);
    }
    taf_center(v,12,"UI + display, excluding input wait",7);
    taf_center(v,14,"Select resets    Back to apps",14);
}

static bool launch(taf_shell *s) {
    static const taf_app apps[] = {
        [DIAGNOSTICS] = {.event=diagnostic_event,.view=diagnostic_view},
        [TEMPO] = {.mount=tempo_mount,.event=tempo_event,.view=tempo_view},
        [PRESETS] = {.event=preset_event,.view=preset_view},
        [LAUNCHER] = {.event=menu_event,.view=menu_view}
    };
    for (unsigned i=0;i<TAF_TIMERS;i++) {
        if (s->requests[i].live && s->requests[i].send) s->requests[i].send(s->requests[i].slot,"");
        s->requests[i].live=false;
    }
    taf_close(&s->core);
    s->page = s->next;
    s->status = NULL;
    taf_hal h = {.context=s,.draw=s->device.draw,.input=input,.millis=clock_ms,.audio=audio};
    if (s->page==PORTABLE) {
        if (s->selection<BUILTINS || s->selection>=MENU_COUNT) return false;
        const taf_app *portable=&portable_apps[s->selection-BUILTINS].app;
        return taf_open(&s->core,portable,&h,&s->portable,NULL,0);
    }
    taf_app app = s->page==PEDAL ? pedal_app : apps[s->page];
    // The shell owns the retained pedal. Never cold-reset it on app reentry.
    if (s->page==PEDAL) app.mount = NULL;
    return taf_open(&s->core,&app,&h,s->page==PEDAL ? (void *)&s->pedal : (void *)s,NULL,0);
}
bool taf_shell_start(taf_shell *s,const taf_hal *device,const char *directory) {
    if (!s || !device || !device->draw || !device->millis || !device->input || s->core.mounted)
        return false;
    taf_hal copy=*device;
    memset(s,0,sizeof *s);
    s->device=copy;
    s->directory=directory;
    s->bpm=120;
    pedalboard_reset(&s->pedal);
    taf_load_preset(&s->device,&s->pedal);
    return launch(s);
}
void taf_shell_step(taf_shell *s,uint32_t wait) {
    taf_page before = s->page;
    unsigned cells = taf_step(&s->core,wait);
    if (before!=DIAGNOSTICS && s->next!=DIAGNOSTICS && s->next!=before) {
        s->stats.switches++;
        cells += TAF_CELLS;
    }
    if (s->next!=s->page && !launch(s)) {
        s->next = PEDAL;
        launch(s);
    }
    if (cells && before!=DIAGNOSTICS && s->page!=DIAGNOSTICS) {
        s->stats.paints++;
        s->stats.cells += cells;
        s->stats.last_us = microtime(s)-s->after_wait;
        if (s->stats.last_us>s->stats.peak_us) s->stats.peak_us = s->stats.last_us;
    }
}

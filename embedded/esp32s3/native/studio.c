// Local Studio bridge. Each input is a simulated time and one panel command.
#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#include "taf_shell.h"
#include "taf_presets.h"
#include <stdio.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#else
#include <time.h>
#endif

static uint32_t now;
static int pending;
static bool changed, saved;
static uint8_t preset[TAF_PRESET_BYTES];
static taf_shell shell;

static uint32_t milliseconds(void *ctx) { (void)ctx; return now; }
static uint32_t microseconds(void *ctx) {
    (void)ctx;
#ifdef _WIN32
    LARGE_INTEGER count,frequency;
    QueryPerformanceCounter(&count);
    QueryPerformanceFrequency(&frequency);
    return (uint32_t)((uint64_t)count.QuadPart*1000000u/frequency.QuadPart);
#else
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC,&t);
    return (uint32_t)t.tv_sec*1000000u+t.tv_nsec/1000;
#endif
}
static bool input(void *ctx,uint32_t wait,uint8_t *key) {
    (void)ctx; (void)wait;
    if (pending<0) return false;
    *key=pending;
    pending=-1;
    return true;
}
static void draw(unsigned x,unsigned y,const uint8_t *cells,unsigned n) {
    (void)x; (void)y; (void)cells; (void)n;
    changed=true;
}
static bool save(void *ctx,const char *key,const void *src,size_t n) {
    (void)ctx;
    if (strcmp(key,"pedal_v1") || n!=sizeof preset) return false;
    memcpy(preset,src,n);
    saved=true;
    return true;
}
static bool restore(void *ctx,const char *key,void *dst,size_t n) {
    (void)ctx;
    if (!saved || strcmp(key,"pedal_v1") || n!=sizeof preset) return false;
    memcpy(dst,preset,n);
    return true;
}
void taf_i2s_update(const pedalboard *p) { (void)p; }
static void report(void) {
    printf("%lu %lu %lu %lu ",(unsigned long)shell.stats.keys,(unsigned long)shell.stats.paints,
           (unsigned long)shell.stats.cells,(unsigned long)shell.stats.peak_us);
    const uint8_t *p=shell.core.screen.shown.cells;
    for (unsigned i=0;i<TAF_BYTES;i++) printf("%02x",p[i]);
    putchar('\n');
    fflush(stdout);
    changed=false;
}
int main(void) {
    taf_hal h={.draw=draw,.millis=milliseconds,.micros=microseconds,.input=input,.read=restore,.write=save};
    if (!taf_shell_start(&shell,&h,NULL)) return 1;
    report();
    char line[64];
    while (fgets(line,sizeof line,stdin)) {
        unsigned long stamp;
        int key;
        if (sscanf(line,"%lu %d",&stamp,&key)!=2 || key < -1 || key>TAF_HOME+1) return 2;
        now=(uint32_t)stamp;
        pending=key;
        if (key==TAF_HOME+1) {
            taf_close(&shell.core);
            if (!taf_shell_start(&shell,&h,NULL)) return 1;
        } else taf_shell_step(&shell,0);
        if (changed || key>=0) report();
    }
    taf_close(&shell.core);
    return 0;
}

#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#include <time.h>
#else
#include <winsock2.h>
#include <windows.h>
#endif
#include "esp_services.h"
#include <assert.h>
#include <limits.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>

extern unsigned taf_test_port;
static taf_shell shell;
static uint32_t now;
static uint32_t millis(void *ctx) { (void)ctx; return now; }
static bool input(void *ctx,uint32_t wait,uint8_t *key) {
    (void)ctx; (void)wait; (void)key;
    return false;
}
static void draw(unsigned x,unsigned y,const uint8_t *p,unsigned n) {
    (void)x; (void)y; (void)p; (void)n;
}
void taf_i2s_update(const pedalboard *p) { (void)p; }

extern int taf_json(const char *,const char *);
extern int taf_project(const char *,const char *,char [24][161]);
static const char *plan;
static int scenario;
static bool live;
static int secure(unsigned slot,const char *spec) {
    assert(slot==0);
    if (spec && !*spec) { live=false; return -1; }
    if (spec) {
        if (scenario==9) {
            plan=strstr(spec,"|@");
            assert(plan);
            plan+=2;
        } else assert(!strcmp(spec,"https://api.github.com/repos/lowtolerance/TAF|stargazers_count"));
        live=true;
        return INT_MIN;
    }
    assert(live);
    if (scenario==8) return INT_MIN;
    live=false;
    if (scenario==9) {
        char body[4096],fields[24][161]={0};
        assert(fgets(body,sizeof body,stdin));
        int result=taf_project(body,plan,fields);
        if (result==1) memcpy(shell.portable.fields,fields,sizeof fields);
        return result;
    }
    return scenario==6 ? taf_json("{\"stargazers_count\":73}","stargazers_count") : -404;
}
int main(int argc,char **argv) {
    if (argc==5) {
        char text[16385];
        size_t n=fread(text,1,sizeof text-1,stdin);
        text[n]=0;
        if (argv[4][0]=='@') {
            char fields[24][161]={0};
            int result=taf_project(text,argv[4]+1,fields);
            if (result<0) printf("error");
            else for (unsigned i=0;i<24;i++) printf("%s\n",fields[i]);
        } else printf("%d",taf_json(text,argv[4]));
        return 0;
    }
    assert(argc==4);
#ifdef _WIN32
    WSADATA data;
    assert(!WSAStartup(MAKEWORD(2,2),&data));
#endif
    taf_test_port=atoi(argv[1]);
    int mode=atoi(argv[3]);
    taf_hal h={.draw=draw,.millis=millis,.input=input};
    assert(taf_shell_start(&shell,&h,NULL));
    shell.selection=atoi(argv[2]);
    shell.next=PORTABLE;
    if (mode>=6) { scenario=mode; shell.https=secure; }
    else if (mode!=1) shell.http=taf_http;
    taf_shell_step(&shell,0);
    assert(shell.page==PORTABLE);
    taf_dispatch(&shell.core.screen,TAF_ENTER);
    assert(shell.requests[0].live);
    if (mode==2) {
        shell.next=LAUNCHER;
        taf_shell_step(&shell,0);
        assert(!shell.requests[0].live && taf_http(0,NULL)==-1);
        return 0;
    }
    if (mode>=6) {
        assert(live && shell.requests[0].deadline==12000);
        now=mode==8?12000:20;
        taf_shell_step(&shell,0);
        assert(!live);
    }
    if (mode==9) {
        for (unsigned i=1;i<taf_test_port;i++) {
            taf_dispatch(&shell.core.screen,TAF_ENTER);
            now+=20;
            taf_shell_step(&shell,0);
            assert(!live);
        }
    }
    if (mode==3) now=3000;
    if (mode==4) taf_dispatch(&shell.core.screen,TAF_ENTER);
    while (shell.requests[0].live && now<3100) {
#ifdef _WIN32
        Sleep(10);
#else
        struct timespec delay={0,10000000};
        nanosleep(&delay,NULL);
#endif
        now+=20;
        taf_shell_step(&shell,0);
    }
    assert(!shell.requests[0].live);
    for (unsigned j=0;j<TAF_BYTES;j++) printf("%02x",shell.core.screen.shown.cells[j]);
    taf_close(&shell.core);
#ifdef _WIN32
    WSACleanup();
#endif
    return 0;
}

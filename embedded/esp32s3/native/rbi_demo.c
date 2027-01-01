// The pedalboard as a network app. Relay draws the scene and any other terminal
// gets the same controls as text. Listens on this computer only.
#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#include "pedal_scene.h"
#include "rbi_profile.h"
#include "taf_ansi.h"
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
typedef SOCKET socket_t;
static uint32_t millis(void) { return (uint32_t)GetTickCount64(); }
#else
#include <arpa/inet.h>
#include <netinet/tcp.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>
typedef int socket_t;
#define INVALID_SOCKET (-1)
#define closesocket close
static uint32_t millis(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint32_t)((uint64_t)t.tv_sec * 1000 + (uint64_t)t.tv_nsec / 1000000);
}
#endif

static taf_rbi rbi;
static pedal_scene scene;
static pedalboard state;
static taf_runtime screen;
static socket_t client = INVALID_SOCKET;
static bool alive;
static unsigned long long total;

static bool send_all(void *context, const void *data, size_t size) {
    (void)context;
    const char *p = data;
    while (size) {
        const int n = (int)send(client, p, (int)size, 0);
        if (n <= 0) return alive = false;
        p += n;
        size -= (size_t)n;
        total += (unsigned)n;
    }
    return true;
}
static void press(void *context, uint8_t key) {
    (void)context;
    if (rbi.state == TAF_RBI_TEXT) taf_dispatch(&screen, key);
    else if (rbi.state == TAF_RBI_LIVE) pedalboard_apply(&state, key);
}
static bool apply(void *ctx, uint8_t key) { return pedalboard_apply(ctx, key); }
static void span(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    taf_ansi_span(send_all, NULL, col, row, cells, count);
}

static void serve(void) {
    bool text = false;
    uint32_t drawn = millis(), due = drawn;
    unsigned frames = 0;
    alive = true;
    total = 0;
    memset(&scene, 0, sizeof scene);
    pedalboard_reset(&state);
    taf_rbi_open(&rbi, &rbi_profile, send_all, press, NULL, drawn);
    while (alive && rbi.state != TAF_RBI_CLOSED) {
        uint32_t now = millis();
        const int32_t left = (int32_t)(due - now);
        struct timeval wait = {.tv_usec = (left > 0 ? left : 0) * 1000};
        fd_set ready;
        FD_ZERO(&ready);
        FD_SET(client, &ready);
        if (select((int)client + 1, &ready, NULL, NULL, &wait) < 0) break;
        now = millis();
        if (FD_ISSET(client, &ready)) {
            char data[256];
            const int n = (int)recv(client, data, sizeof data, 0);
            if (n <= 0) break;
            taf_rbi_feed(&rbi, data, (size_t)n, now);
        }
        if ((int32_t)(now - due) < 0) continue;
        due += 16;
        if ((int32_t)(now - due) > 0) due = now + 16; // Skip frames a slow client missed
        taf_rbi_tick(&rbi, now);
        if (rbi.state == TAF_RBI_TEXT && !text) {
            text = true;
            taf_ansi_start(send_all, NULL);
            taf_start(&screen, &state, pedalboard_view, apply, span);
        }
        if (pedal_scene_frame(&scene, &rbi, &state, now - drawn)) ++frames;
        drawn = now;
    }
    printf("%s session ended. %u frames, %llu bytes sent.\n", frames ? "RBI" : "Text", frames, total);
    fflush(stdout);
}

int main(int argc, char **argv) {
    const unsigned long port = argc > 1 ? strtoul(argv[1], NULL, 10) : 4766;
#ifdef _WIN32
    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2, 2), &wsa)) return EXIT_FAILURE;
#else
    signal(SIGPIPE, SIG_IGN);
#endif
    const socket_t server = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in address = {.sin_family = AF_INET, .sin_port = htons((uint16_t)port)};
    address.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
#ifndef _WIN32
    const int reuse = 1;
    setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof reuse);
#endif
    socklen_t size = sizeof address;
    if (port > 65535 || server == INVALID_SOCKET || bind(server, (struct sockaddr *)&address, size) || listen(server, 1) ||
        getsockname(server, (struct sockaddr *)&address, &size)) {
        fputs("Could not listen on that port. Pass another one.\n", stderr);
        return EXIT_FAILURE;
    }
    printf("In Relay choose Raw TCP, 127.0.0.1, port %u, TAF Auto. One caller at a time. Ctrl+C stops.\n", ntohs(address.sin_port));
    fflush(stdout);
    while ((client = accept(server, NULL, NULL)) != INVALID_SOCKET) {
        const int now = 1;
        setsockopt(client, IPPROTO_TCP, TCP_NODELAY, (const char *)&now, sizeof now);
        serve();
        closesocket(client);
    }
    return EXIT_SUCCESS;
}

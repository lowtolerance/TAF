// The pedalboard as a network app. Relay draws the scene and any other terminal
// gets the same controls as text. Listens on this computer only.
#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#define _DEFAULT_SOURCE
#endif
#include "rbi_serve.h"
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#ifndef _WIN32
#include <unistd.h>
#define closesocket close
#define INVALID_SOCKET (-1)
#endif

static uint32_t millis(void *context) {
    (void)context;
#ifdef _WIN32
    return (uint32_t)GetTickCount64();
#else
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (uint32_t)((uint64_t)t.tv_sec * 1000 + (uint64_t)t.tv_nsec / 1000000);
#endif
}
static bool look(void *context, pedalboard *out) {
    *out = *(pedalboard *)context;
    return true;
}
static void press(void *context, uint8_t key) { pedalboard_apply(context, key); }

int main(int argc, char **argv) {
    const unsigned long port = argc > 1 ? strtoul(argv[1], NULL, 10) : RBI_PORT;
#ifdef _WIN32
    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2, 2), &wsa)) return EXIT_FAILURE;
#else
    signal(SIGPIPE, SIG_IGN);
#endif
    const rbi_socket server = socket(AF_INET, SOCK_STREAM, 0);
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
    static rbi_server session;
    static pedalboard pedal;
    const rbi_host host = {.context = &pedal, .look = look, .press = press, .millis = millis};
    for (rbi_socket client; (client = accept(server, NULL, NULL)) != INVALID_SOCKET;) {
        pedalboard_reset(&pedal);
        rbi_serve(&session, client, &host);
        closesocket(client);
        printf("%s session ended. %lu frames, %llu bytes sent.\n", session.frames ? "RBI" : "Text",
               (unsigned long)session.frames, (unsigned long long)session.bytes);
        fflush(stdout);
    }
    return EXIT_SUCCESS;
}

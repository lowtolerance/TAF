#pragma once
#include "pedal_scene.h"

// One caller on a connected TCP socket. The same loop runs on the board, in the
// emulator and in the desktop demo.
#if defined(ESP_PLATFORM)
#include "lwip/sockets.h"
#elif defined(_WIN32)
#include <winsock2.h>
#include <ws2tcpip.h>
#else
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/time.h>
#endif
#ifdef _WIN32
typedef SOCKET rbi_socket;
#else
typedef int rbi_socket;
#endif

enum { RBI_PORT = 4766 };
typedef struct {
    void *context;
    // Copy the pedal and say whether this caller's keys count right now.
    bool (*look)(void *, pedalboard *);
    void (*press)(void *, uint8_t key);
    uint32_t (*millis)(void *);
} rbi_host;

typedef struct {
    taf_rbi rbi;
    pedal_scene scene;
    taf_runtime text;
    pedalboard pedal;
    const rbi_host *host;
    rbi_socket socket;
    bool alive, controls;
    uint32_t frames;
    uint64_t bytes;
} rbi_server;

// Returns when the caller leaves or stops reading for three seconds. The caller
// of this function still owns the socket. Keep the server in static storage.
void rbi_serve(rbi_server *, rbi_socket, const rbi_host *);

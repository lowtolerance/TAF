// SPDX-License-Identifier: GPL-2.0-or-later
// Native calls kept separate from the software renderer.
#include <stdint.h>
#include <limits.h>
#include <errno.h>
#include <fcntl.h>
#include <time.h>
#include <sys/stat.h>
#ifdef _WIN32
#if !defined(_WIN32_WINNT) || _WIN32_WINNT < 0x0602
#undef _WIN32_WINNT
#define _WIN32_WINNT 0x0602
#endif
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <winsock2.h>
#include <windows.h>
#include <io.h>
#include <direct.h>
typedef int addrlen_t;
int taf_stack_available(void) {
    ULONG_PTR low, high, current = (ULONG_PTR)&low;
    GetCurrentThreadStackLimits(&low, &high);
    return current < high && current > low + 512 * 1024;
}
#else
#include <unistd.h>
#include <arpa/inet.h>
#include <sys/socket.h>
typedef socklen_t addrlen_t;
typedef int SOCKET;
#define INVALID_SOCKET (-1)
#define closesocket close
#endif
#include "quakedef.h"
#include "net_udp.h"

void taf_start_io(void) {
#ifdef _WIN32
    _setmode(0, _O_BINARY);
    _setmode(1, _O_BINARY);
#else
    if (fcntl(0, F_SETFL, fcntl(0, F_GETFL, 0) | O_NONBLOCK) < 0)
        Sys_Error("cannot set up stdin");
#endif
}

// -1 on EOF, 0 on would-block, bytes read otherwise. No input thread.
int taf_read(char *bytes, int capacity) {
#ifdef _WIN32
    DWORD count;
    HANDLE pipe = GetStdHandle(STD_INPUT_HANDLE);
    if (!PeekNamedPipe(pipe, NULL, 0, NULL, &count, NULL)) return -1;
    if (!count) return 0;
    if (count > (DWORD)capacity) count = capacity;
    if (!ReadFile(pipe, bytes, count, &count, NULL)) return -1;
    return count ? (int)count : -1;
#else
    int count = read(0, bytes, capacity);
    if (count < 0 && (errno == EAGAIN || errno == EINTR)) return 0;
    return count > 0 ? count : -1;
#endif
}

double Sys_FloatTime(void) {
#ifdef _WIN32
    LARGE_INTEGER freq, ticks;
    QueryPerformanceFrequency(&freq);
    QueryPerformanceCounter(&ticks);
    return (double)ticks.QuadPart / freq.QuadPart;
#else
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec + t.tv_nsec * 1e-9;
#endif
}

void Sys_Sleep(void) {
#ifdef _WIN32
    Sleep(1);
#else
    struct timespec delay = {0, 1000000};
    nanosleep(&delay, NULL);
#endif
}

int Sys_FileTime(char *path) {
    struct stat info;
    return stat(path, &info) ? -1 : (int)info.st_mtime;
}
void Sys_mkdir(char *path) {
#ifdef _WIN32
    _mkdir(path);
#else
    mkdir(path, 0700);
#endif
}

// Only a trusted loopback arena is reachable. A slot table preserves Windows'
// pointer-sized socket handles across the engine's legacy int driver API.
_Static_assert(sizeof(struct sockaddr_in) == sizeof(struct qsockaddr), "IPv4 ABI");
static SOCKET sockets[64];
static int listener = -1, control = -1;

static struct sockaddr_in loopback(int port) {
    struct sockaddr_in a = {0};
    a.sin_family = AF_INET;
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    a.sin_port = htons(port);
    return a;
}

int UDP_OpenSocket(int port) {
    int id;
    for (id = 1; id < 64; id++) if (sockets[id] == INVALID_SOCKET) break;
    if (id == 64) return -1;
    SOCKET s = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (s == INVALID_SOCKET) return -1;
    struct sockaddr_in a = loopback(port);
#ifdef _WIN32
    unsigned long mode = 1;
    int result = ioctlsocket(s, FIONBIO, &mode);
#else
    int result = fcntl(s, F_SETFL, O_NONBLOCK);
#endif
    if (result || bind(s, (struct sockaddr *)&a, sizeof a)) {
        closesocket(s);
        return -1;
    }
    sockets[id] = s;
    return id;
}
int UDP_CloseSocket(int id) {
    int result = closesocket(sockets[id]);
    sockets[id] = INVALID_SOCKET;
    return result;
}
int UDP_Init(void) {
    if (COM_CheckParm("-noudp")) return -1;
#ifdef _WIN32
    WSADATA w;
    if (WSAStartup(MAKEWORD(2,2), &w)) Sys_Error("WSAStartup failed");
#endif
    for (int i = 0; i < 64; i++) sockets[i] = INVALID_SOCKET;
    strcpy(my_tcpip_address, "127.0.0.1");
    control = UDP_OpenSocket(0);
    if (control < 0) Sys_Error("Cannot open local control socket");
    tcpipAvailable = true;
    return control;
}
void UDP_Listen(qboolean enable) {
    if (enable && listener < 0) {
        listener = UDP_OpenSocket(net_hostport);
        if (listener < 0) Sys_Error("Cannot bind local game server");
    } else if (!enable && listener >= 0) {
        UDP_CloseSocket(listener);
        listener = -1;
    }
}
void UDP_Shutdown(void) {
    UDP_Listen(false);
    if (control >= 0) UDP_CloseSocket(control);
    control = -1;
#ifdef _WIN32
    WSACleanup();
#endif
}

int UDP_CheckNewConnections(void) {
    if (listener < 0) return -1;
    char c[8192];
    return recv(sockets[listener], c, sizeof c, MSG_PEEK) < 0 ? -1 : listener;
}
int UDP_Connect(int id, struct qsockaddr *dst) {
    return ((struct sockaddr_in *)dst)->sin_addr.s_addr == htonl(INADDR_LOOPBACK) ? 0 : -1;
}
int UDP_Read(int id, byte *data, int len, struct qsockaddr *src) {
    addrlen_t n = sizeof *src;
    int r = recvfrom(sockets[id], (char *)data, len, 0, (struct sockaddr *)src, &n);
    if (r < 0 || n != sizeof *src || UDP_Connect(id, src)) return 0;
    return r;
}
int UDP_Write(int id, byte *data, int len, struct qsockaddr *dst) {
    if (UDP_Connect(id, dst)) return -1;
    return sendto(sockets[id], (char *)data, len, 0, (struct sockaddr *)dst, sizeof *dst);
}
int UDP_Broadcast(int id, byte *data, int len) { return 0; }
int UDP_GetSocketPort(struct qsockaddr *addr) {
    return ntohs(((struct sockaddr_in *)addr)->sin_port);
}
int UDP_SetSocketPort(struct qsockaddr *addr, int port) {
    ((struct sockaddr_in *)addr)->sin_port = htons(port);
    return 0;
}
char *UDP_AddrToString(struct qsockaddr *addr) {
    static char str[32];
    snprintf(str, sizeof str, "127.0.0.1:%d", UDP_GetSocketPort(addr));
    return str;
}
int UDP_GetNameFromAddr(struct qsockaddr *addr, char *name) {
    strcpy(name, UDP_AddrToString(addr));
    return 0;
}
int UDP_GetAddrFromName(char *name, struct qsockaddr *addr) {
    if (strcmp(name, "127.0.0.1")) return -1;
    struct sockaddr_in a = loopback(net_hostport);
    memcpy(addr, &a, sizeof a);
    return 0;
}
int UDP_StringToAddr(char *name, struct qsockaddr *addr) {
    return UDP_GetAddrFromName(name, addr);
}
int UDP_GetSocketAddr(int id, struct qsockaddr *addr) {
    addrlen_t n = sizeof *addr;
    return getsockname(sockets[id], (struct sockaddr *)addr, &n);
}
int UDP_AddrCompare(struct qsockaddr *a, struct qsockaddr *b) {
    // Clients with different ephemeral ports must never drop each other.
    return memcmp(a, b, 8) ? -1 : 0;
}

#ifdef _WIN32
// A process owns a single game loop. Use its own one-shot timer rather
// than changing the system timer resolution for other applications.
#ifndef CREATE_WAITABLE_TIMER_HIGH_RESOLUTION
#define CREATE_WAITABLE_TIMER_HIGH_RESOLUTION 0x00000002
#endif
void taf_wait_until(double deadline) {
    static HANDLE timer;
    static int attempted;
    if (!attempted) {
        attempted = 1;
        timer = CreateWaitableTimerExW(NULL, NULL, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION,
            TIMER_MODIFY_STATE | SYNCHRONIZE);
    }
    double remaining = deadline - Sys_FloatTime();
    if (remaining <= 0) return;
    // Negative values specify a relative interval in 100 ns units.
    LARGE_INTEGER interval;
    interval.QuadPart = -(LONGLONG)(remaining * 10000000.0) - 1;
    if (timer && SetWaitableTimer(timer, &interval, 0, NULL, NULL, FALSE)
              && WaitForSingleObject(timer, 100) != WAIT_FAILED) return;
    // Older Windows releases lack high-resolution timers.
    Sys_Sleep();
}
#else
void taf_wait_until(double deadline) {
    struct timespec target;
    target.tv_sec = (time_t)deadline;
    target.tv_nsec = (long)((deadline - target.tv_sec) * 1e9);
    while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &target, NULL) == EINTR) {}
}
#endif

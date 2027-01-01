#include "rbi_serve.h"
#include "rbi_profile.h"
#include "taf_ansi.h"
#include <string.h>

enum { FRAME_MS = 16, STALL_MS = 3000 };
static rbi_server *showing; // taf_draw has no context. One server draws at a time.

static bool write_all(void *context, const void *data, size_t size) {
    rbi_server *s = context;
    const char *p = data;
    while (s->alive && size) {
        const int n = (int)send(s->socket, p, (int)size, 0);
        if (n <= 0) s->alive = false;
        else {
            p += n;
            size -= (size_t)n;
            s->bytes += (unsigned)n;
        }
    }
    return s->alive;
}

static void press(void *context, uint8_t key) {
    rbi_server *s = context;
    if (s->controls && (s->rbi.state == TAF_RBI_LIVE || s->rbi.state == TAF_RBI_TEXT))
        s->host->press(s->host->context, key);
}

static void span(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    taf_ansi_span(write_all, showing, col, row, cells, count);
}
static bool ignore(void *state, uint8_t key) {
    (void)state;
    (void)key;
    return false;
}

static void options(rbi_socket socket) {
    const int on = 1;
    setsockopt(socket, IPPROTO_TCP, TCP_NODELAY, (const char *)&on, sizeof on);
    // Text mode can be silent for hours, so let TCP notice a caller that vanished.
    setsockopt(socket, SOL_SOCKET, SO_KEEPALIVE, (const char *)&on, sizeof on);
#ifndef ESP_PLATFORM
    // Desktop systems queue megabytes, which would hide a stalled caller and lag
    // behind its keys. lwIP already holds only a few kilobytes.
    const int queue = 16384;
    setsockopt(socket, SOL_SOCKET, SO_SNDBUF, (const char *)&queue, sizeof queue);
#endif
#ifdef _WIN32
    const DWORD stall = STALL_MS;
#else
    const struct timeval stall = {.tv_sec = STALL_MS / 1000};
#endif
    setsockopt(socket, SOL_SOCKET, SO_SNDTIMEO, (const char *)&stall, sizeof stall);
#ifdef TCP_KEEPIDLE
    const int idle = 10, gap = 5, tries = 3;
    setsockopt(socket, IPPROTO_TCP, TCP_KEEPIDLE, (const char *)&idle, sizeof idle);
    setsockopt(socket, IPPROTO_TCP, TCP_KEEPINTVL, (const char *)&gap, sizeof gap);
    setsockopt(socket, IPPROTO_TCP, TCP_KEEPCNT, (const char *)&tries, sizeof tries);
#endif
}

void rbi_serve(rbi_server *s, rbi_socket socket, const rbi_host *host) {
    memset(s, 0, sizeof *s);
    s->socket = socket;
    s->host = host;
    s->alive = true;
    showing = s;
    options(socket);
    uint32_t drawn = host->millis(host->context), due = drawn;
    bool text = false;
    taf_rbi_open(&s->rbi, &rbi_profile, write_all, press, s, drawn);
    while (s->alive && s->rbi.state != TAF_RBI_CLOSED) {
        uint32_t now = host->millis(host->context);
        const int32_t left = (int32_t)(due - now);
        struct timeval wait = {.tv_usec = (left > 0 ? left : 0) * 1000};
        fd_set ready;
        FD_ZERO(&ready);
        FD_SET(socket, &ready);
        if (select((int)socket + 1, &ready, NULL, NULL, &wait) < 0) break;
        now = host->millis(host->context);
        if (FD_ISSET(socket, &ready)) {
            char data[128];
            const int n = (int)recv(socket, data, sizeof data, 0);
            if (n <= 0) break;
            taf_rbi_feed(&s->rbi, data, (size_t)n, now);
        }
        if ((int32_t)(now - due) < 0) continue;
        due += FRAME_MS;
        if ((int32_t)(now - due) > 0) due = now + FRAME_MS; // Skip frames a slow caller missed
        taf_rbi_tick(&s->rbi, now);

        const pedalboard before = s->pedal;
        s->controls = host->look(host->context, &s->pedal);
        if (s->rbi.state == TAF_RBI_TEXT) {
            if (!text) {
                text = taf_ansi_start(write_all, s);
                taf_start(&s->text, &s->pedal, pedalboard_view, ignore, span);
            } else if (memcmp(&before, &s->pedal, sizeof before)) taf_refresh(&s->text, false);
        } else if (pedal_scene_frame(&s->scene, &s->rbi, &s->pedal, s->controls, now - drawn)) ++s->frames;
        drawn = now;
    }
    taf_rbi_close(&s->rbi);
    showing = NULL;
}

#include "taf_client.h"
#include <string.h>

static uint16_t read16(const uint8_t *p) {
    return (uint16_t)(p[0] | ((unsigned)p[1] << 8));
}

static void write16(uint8_t *p, uint16_t value) {
    p[0] = (uint8_t)value;
    p[1] = (uint8_t)(value >> 8);
}

uint16_t taf_crc(const uint8_t *data, size_t size) {
    uint16_t crc = 0xffff;
    for (size_t i = 0; i < size; i++) {
        crc ^= (uint16_t)(data[i] << 8);
        for (unsigned bit = 0; bit < 8; bit++)
            crc = (uint16_t)((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0));
    }
    return crc;
}

static void reply(taf_client *c, uint8_t type, uint8_t key) {
    uint8_t buf[TAF_OVERHEAD + 1] = {'T', 'F', 1, type};
    size_t len = type == TAF_KEY ? 1 : 0;
    write16(buf + 4, c->seq);
    buf[6] = (uint8_t)len;
    buf[8] = key;
    write16(buf + 8 + len, taf_crc(buf, 8 + len));
    c->send(buf, TAF_OVERHEAD + len);
}

void taf_tap(taf_client *c, uint8_t key) {
    if (c->synced && key <= TAF_BACKTAB) reply(c, TAF_KEY, key);
}

void taf_resync(taf_client *c) {
    c->used = 0;
    c->synced = false;
    reply(c, TAF_RESYNC, 0);
}

// Validate every run before touching the panel or the retained grid.
static bool check_delta(const uint8_t *p, size_t len) {
    unsigned end = 0;
    if (!len) return false;
    while (len) {
        if (len < 4) return false;
        unsigned start = read16(p), count = read16(p + 2);
        if (!count || start < end || start + count > TAF_CELLS || count * 2 > len - 4)
            return false;
        end = start + count;
        p += 4 + count * 2;
        len -= 4 + count * 2;
    }
    return true;
}

static void paint(taf_client *c, unsigned pos, const uint8_t *src, unsigned count) {
    memcpy(c->grid + pos * 2, src, count * 2);
    while (count) {
        unsigned col = pos % TAF_COLS;
        unsigned span = TAF_COLS - col;
        if (span > count) span = count;
        c->draw(col, pos / TAF_COLS, c->grid + pos * 2, span);
        count -= span;
        pos += span;
    }
}

static bool apply(taf_client *c, const uint8_t *pkt, size_t len) {
    uint16_t seq = read16(pkt + 4);
    const uint8_t *p = pkt + 8;
    if (pkt[3] == TAF_FULL) {
        paint(c, 0, p, TAF_CELLS);
    } else {
        if (!c->synced || seq != (uint16_t)(c->seq + 1) || !check_delta(p, len))
            return false;
        while (len) {
            unsigned count = read16(p + 2);
            paint(c, read16(p), p + 4, count);
            p += 4 + count * 2;
            len -= 4 + count * 2;
        }
    }
    c->seq = seq;
    c->synced = true;
    reply(c, TAF_ACK, 0);
    return true;
}

// Return zero to retain a partial frame. A bad header or CRC may span a
// reconnect, so search its suffix for another packet. Once the CRC checks
// out, discard an invalid delta as a unit, never interpreting its payload.
static size_t consume(taf_client *c, const uint8_t *p, size_t available) {
    if (p[0] != 'T') return 1;
    if (available < 2) return 0;
    if (p[1] != 'F') return 1;
    if (available < 8) return 0;
    size_t len = read16(p + 6);
    size_t skip = 1;
    bool full = p[3] == TAF_FULL && len == TAF_BYTES;
    bool delta = p[3] == TAF_DELTA && len <= TAF_BYTES;
    if (p[2] == 1 && (full || delta)) {
        if (available < TAF_OVERHEAD + len) return 0;
        if (taf_crc(p, 8 + len) == read16(p + 8 + len)) {
            skip = TAF_OVERHEAD + len;
            if (apply(c, p, len)) return skip;
        }
    }
    c->synced = false;
    reply(c, TAF_RESYNC, 0);
    return skip;
}

void taf_feed(taf_client *c, const uint8_t *data, size_t size) {
    while (size) {
        // A complete packet fits. consume() can only retain a shorter prefix.
        size_t n = sizeof c->packet - c->used;
        if (n > size) n = size;
        memcpy(c->packet + c->used, data, n);
        c->used += n;
        data += n;
        size -= n;
        size_t offset = 0;
        while (offset < c->used) {
            size_t skip = consume(c, c->packet + offset, c->used - offset);
            if (!skip) break;
            offset += skip;
        }
        c->used -= offset;
        if (offset && c->used) memmove(c->packet, c->packet + offset, c->used);
    }
}

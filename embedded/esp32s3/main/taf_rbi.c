#include "taf_rbi.h"
#include "taf_panel.h"
#include <stdio.h>
#include <string.h>

// Operation numbers from wire.mjs in the RBI project. embedded/check-rbi.mjs
// compares every packet with the reference encoder.
enum { OP_TILES = 2, OP_SPRITES = 3, OP_FILL = 4, OP_RECT = 14, OP_DISC = 16, OP_GLOW = 18, OP_LINE = 20 };
enum { EDIT_TILES = 1, EDIT_BANK, EDIT_CELLS, EDIT_LOOKS, EDIT_PALETTE, EDIT_SPRITES };
enum { PLAIN, ESCAPE, CONTROL, STRING, STRING_END, AFTER_RETURN };
enum { PROBE_MS = 1500, SETUP_MS = 5000, ESCAPE_MS = 60, RETRIES = 3, SETTLED = 300 };

static uint8_t fields(uint8_t op) {
    switch (op) {
        case OP_TILES: return 8;
        case OP_SPRITES: case OP_LINE: return 7;
        case OP_RECT: return 6;
        case OP_DISC: case OP_GLOW: return 5;
        default: return 3; // fill
    }
}

// ---- Terminal framing. Large messages leave in chunks, so artwork can stream
// straight from flash.

static void drain(taf_rbi *r) {
    if (r->queued && r->state != TAF_RBI_CLOSED && !r->write(r->context, r->out, r->queued))
        r->state = TAF_RBI_CLOSED;
    r->queued = 0;
}

static void text(taf_rbi *r, const char *s) {
    for (; *s; ++s) {
        if (r->queued == TAF_RBI_OUT) drain(r);
        r->out[r->queued++] = *s;
    }
}

static void flush(taf_rbi *r, unsigned more) {
    static const char digits[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    char head[64];
    snprintf(head, sizeof head, "\033_RBI1;%c;%lu;%lu;%lu;%u;", r->kind, (unsigned long)r->session,
             (unsigned long)r->sequence, (unsigned long)r->part++, more);
    text(r, head);
    for (size_t i = 0; i < r->used; i += 3) {
        const size_t left = r->used - i;
        const uint32_t v = (uint32_t)r->chunk[i] << 16 | (uint32_t)(left > 1 ? r->chunk[i + 1] : 0) << 8 |
                           (left > 2 ? r->chunk[i + 2] : 0);
        const char four[5] = {digits[v >> 18], digits[v >> 12 & 63],
                              left > 1 ? digits[v >> 6 & 63] : '=', left > 2 ? digits[v & 63] : '=', 0};
        text(r, four);
    }
    text(r, "\033\\");
    r->used = 0;
}

static void store(taf_rbi *r, uint8_t b) {
    if (r->used == TAF_RBI_CHUNK) flush(r, 1);
    r->chunk[r->used++] = b;
}

static void sum(taf_rbi *r, uint8_t b) {
    static const uint32_t table[16] = {
        0x00000000, 0x1db71064, 0x3b6e20c8, 0x26d930ac, 0x76dc4190, 0x6b6b51f4, 0x4db26158, 0x5005713c,
        0xedb88320, 0xf00f9344, 0xd6d6a3e8, 0xcb61b38c, 0x9b64c2b0, 0x86d3d2d4, 0xa00ae278, 0xbdbdf21c
    };
    uint32_t c = r->crc ^ b;
    c = c >> 4 ^ table[c & 15];
    r->crc = c >> 4 ^ table[c & 15];
}

static void byte(taf_rbi *r, uint8_t b) {
    sum(r, b);
    store(r, b);
}

static void message(taf_rbi *r, char kind) {
    char prefix[40];
    r->kind = kind;
    r->part = 0;
    r->used = 0;
    r->crc = UINT32_MAX;
    snprintf(prefix, sizeof prefix, "RBI1;%c;%lu;%lu;", kind, (unsigned long)r->session, (unsigned long)r->sequence);
    for (const char *p = prefix; *p; ++p) sum(r, (uint8_t)*p);
}

static void finish(taf_rbi *r) {
    const uint32_t c = ~r->crc;
    for (unsigned i = 0; i < 32; i += 8) store(r, (uint8_t)(c >> i));
    flush(r, 0);
    drain(r);
}

// ---- Numbers

static void number(taf_rbi *r, uint64_t n) {
    for (; n > 127; n >>= 7) byte(r, (uint8_t)(n & 127) | 128);
    byte(r, (uint8_t)n);
}

static void change(taf_rbi *r, int64_t n) {
    number(r, n >= 0 ? (uint64_t)n * 2 : (uint64_t)-n * 2 - 1);
}

// ---- Session

static void setup(taf_rbi *r) {
    const taf_rbi_profile *p = r->profile;
    ++r->session;
    r->sequence = 0;
    r->drawing = r->bad = false;
    r->counts[0] = r->counts[1] = r->current = 0;
    // What the client assumes before the first edit.
    for (unsigned i = 0; i < TAF_RBI_SPRITES; ++i) r->sent[i] = (taf_rbi_sprite){0, 9999, 0, 0};
    memset(r->heard, 0, sizeof r->heard);
    r->state = TAF_RBI_SETUP;
    r->since = r->now;
    message(r, 'S');
    for (size_t i = 0; i < p->setup_size; ++i) byte(r, p->setup[i]);
    finish(r);
}

static void end(taf_rbi *r) {
    char line[32];
    r->used = 0;
    r->drawing = false;
    snprintf(line, sizeof line, "\033_RBI1;E;%lu\033\\", (unsigned long)r->session);
    text(r, line);
    drain(r);
}

static void fall_back(taf_rbi *r) {
    if (r->session) end(r);
    if (r->state != TAF_RBI_CLOSED) r->state = TAF_RBI_TEXT;
}

void taf_rbi_open(taf_rbi *r, const taf_rbi_profile *p, taf_rbi_write write, taf_rbi_key key, void *context, uint32_t now) {
    memset(r, 0, sizeof *r);
    if (!p || !write || p->sprites > TAF_RBI_SPRITES || p->voices > TAF_RBI_VOICES || !p->setup_size) return;
    r->profile = p;
    r->write = write;
    r->key = key;
    r->context = context;
    r->since = r->now = now;
    for (unsigned i = 0; i < TAF_RBI_SPRITES; ++i) r->sprites[i].y = 9999;
    r->state = TAF_RBI_PROBE;
    text(r, "\033[>q");
    drain(r);
}

void taf_rbi_close(taf_rbi *r) {
    if (r->session && (r->state == TAF_RBI_SETUP || r->state == TAF_RBI_LIVE)) end(r);
    r->state = TAF_RBI_CLOSED;
}

static void press(taf_rbi *r, uint8_t key) {
    if (r->key) r->key(r->context, key);
}

// The whole token must match, anywhere in the identification after "P>|".
static bool advertised(const char *s) {
    if (strncmp(s, "P>|", 3)) return false;
    for (s = strchr(s, ' '); s; s = strchr(s, ' '))
        if (!strncmp(++s, "RBI1", 4) && (!s[4] || s[4] == ' ')) return true;
    return false;
}

static void reply(taf_rbi *r) {
    r->line[r->length] = 0;
    if (r->state == TAF_RBI_PROBE && r->line[0] == 'P') {
        if (advertised(r->line)) setup(r);
        else r->state = TAF_RBI_TEXT;
        return;
    }
    if (r->state != TAF_RBI_SETUP && r->state != TAF_RBI_LIVE) return;
    char want[32];
    snprintf(want, sizeof want, "_RBI1;A;%lu;0", (unsigned long)r->session);
    if (r->state == TAF_RBI_SETUP && !strcmp(r->line, want)) {
        r->state = TAF_RBI_LIVE;
        return;
    }
    const int n = snprintf(want, sizeof want, "_RBI1;N;%lu;", (unsigned long)r->session);
    if (!strncmp(r->line, want, (size_t)n)) {
        if (r->retries++ < RETRIES) setup(r);
        else fall_back(r);
    }
}

static void control(taf_rbi *r, char c) {
    switch (c) {
        case 'A': press(r, TAF_UP); break;
        case 'B': press(r, TAF_DOWN); break;
        case 'C': press(r, TAF_RIGHT); break;
        case 'D': press(r, TAF_LEFT); break;
        case 'Z': press(r, TAF_BACKTAB); break;
        default: break;
    }
}

static void plain(taf_rbi *r, uint8_t c) {
    r->mode = PLAIN;
    switch (c) {
        case 27: r->mode = ESCAPE; r->escaped = r->now; break;
        case '\r': r->mode = AFTER_RETURN; press(r, TAF_ENTER); break;
        case '\n': press(r, TAF_ENTER); break;
        case '\t': press(r, TAF_TAB); break;
        case 8: case 127: press(r, TAF_ESCAPE); break;
        default: break;
    }
}

void taf_rbi_feed(taf_rbi *r, const void *data, size_t size, uint32_t now) {
    const uint8_t *p = data;
    r->now = now;
    for (; size && r->state != TAF_RBI_CLOSED; --size) {
        const uint8_t c = *p++;
        switch (r->mode) {
            case ESCAPE:
                if (c == '[' || c == 'O') r->mode = CONTROL;
                else if (c == 'P' || c == '_') {
                    r->mode = STRING;
                    r->line[0] = (char)c;
                    r->length = 1;
                } else {
                    press(r, TAF_ESCAPE);
                    plain(r, c);
                }
                break;
            case CONTROL:
                if (c < 0x40 || c > 0x7e) break;
                r->mode = PLAIN;
                control(r, (char)c);
                break;
            case STRING:
                // An overlong reply stays unmatched until its terminator.
                if (c == 27) r->mode = STRING_END;
                else if (r->length < TAF_RBI_LINE - 1) r->line[r->length++] = (char)c;
                else r->line[0] = '?';
                break;
            case STRING_END:
                r->mode = PLAIN;
                if (c == '\\') reply(r);
                else plain(r, c);
                break;
            case AFTER_RETURN: // Enter may arrive as CR LF or CR NUL
                r->mode = PLAIN;
                if (c != '\n' && c) plain(r, c);
                break;
            default: plain(r, c);
        }
    }
}

void taf_rbi_tick(taf_rbi *r, uint32_t now) {
    r->now = now;
    if (r->mode == ESCAPE && now - r->escaped >= ESCAPE_MS) {
        r->mode = PLAIN;
        press(r, TAF_ESCAPE);
    }
    if (r->state == TAF_RBI_PROBE && now - r->since >= PROBE_MS) r->state = TAF_RBI_TEXT;
    if (r->state == TAF_RBI_SETUP && now - r->since >= SETUP_MS) fall_back(r);
}

// ---- Frames

bool taf_rbi_fresh(const taf_rbi *r) { return r->drawing && r->sequence == 1; }

bool taf_rbi_begin(taf_rbi *r, uint32_t elapsed) {
    if (r->state != TAF_RBI_LIVE || r->drawing) return false;
    if (r->sequence == UINT32_MAX) {
        setup(r);
        return false;
    }
    ++r->sequence;
    r->drawing = true;
    r->bad = false;
    r->current ^= 1;
    r->counts[r->current] = 0;
    // A long stall would ask the client for a burst of sound.
    r->clocks = (elapsed > 250 ? 250 : elapsed) * r->profile->clock;
    message(r, 'F');
    byte(r, 0); // Stored, not deflated
    byte(r, 1); // One group of edits
    return true;
}

// Edits go straight into the packet, before the list that commit writes.
static bool edit(taf_rbi *r, bool valid) {
    if (!r->drawing) return false;
    if (!valid || r->counts[r->current]) r->bad = true;
    return !r->bad;
}

static bool inside(unsigned at, unsigned count, unsigned limit) { return at <= limit && count <= limit - at; }

void taf_rbi_tiles(taf_rbi *r, unsigned at, const uint8_t *planes, unsigned count) {
    if (!edit(r, planes && inside(at, count, r->profile->tiles)) || !count) return;
    byte(r, EDIT_TILES);
    number(r, at);
    number(r, count);
    for (size_t i = 0; i < (size_t)count * r->profile->depth * 8; ++i) byte(r, planes[i]);
}

void taf_rbi_bank(taf_rbi *r, unsigned at, unsigned tile, unsigned count) {
    if (!edit(r, inside(at, count, r->profile->banks) && inside(tile, count, r->profile->tiles)) || !count) return;
    byte(r, EDIT_BANK);
    number(r, at);
    number(r, tile);
    number(r, count);
}

void taf_rbi_palette(taf_rbi *r, unsigned at, const uint8_t *colors, unsigned count) {
    bool valid = colors && inside(at, count, r->profile->palette);
    for (unsigned i = 0; valid && i < count; ++i) valid = colors[i] < r->profile->colors;
    if (!edit(r, valid) || !count) return;
    byte(r, EDIT_PALETTE);
    number(r, at);
    number(r, count);
    for (unsigned i = 0; i < count; ++i) number(r, colors[i]);
}

static bool area(taf_rbi *r, uint8_t kind, unsigned page, unsigned x, unsigned y, unsigned w, unsigned h, bool valid) {
    const taf_rbi_profile *p = r->profile;
    if (!edit(r, valid && page < p->pages && inside(x, w, p->page_w) && inside(y, h, p->page_h)) || !w || !h) return false;
    byte(r, kind);
    number(r, page);
    number(r, x);
    number(r, y);
    number(r, w);
    number(r, h);
    return true;
}

void taf_rbi_cells(taf_rbi *r, unsigned page, unsigned x, unsigned y, unsigned w, unsigned h, const uint16_t *cells) {
    if (area(r, EDIT_CELLS, page, x, y, w, h, cells != NULL))
        for (size_t i = 0; i < (size_t)w * h; ++i) number(r, cells[i]);
}

void taf_rbi_looks(taf_rbi *r, unsigned page, unsigned x, unsigned y, unsigned w, unsigned h, uint8_t look) {
    if (area(r, EDIT_LOOKS, page, x, y, w, h, true))
        for (size_t i = 0; i < (size_t)w * h; ++i) number(r, look);
}

static void add(taf_rbi *r, uint8_t op, bool valid, const int32_t *v) {
    if (!r->drawing) return;
    uint8_t *count = &r->counts[r->current];
    if (!valid || *count == TAF_RBI_OPS) {
        r->bad = true;
        return;
    }
    taf_rbi_item *item = &r->lists[r->current][(*count)++];
    memset(item, 0, sizeof *item);
    item->op = op;
    memcpy(item->v, v, fields(op) * sizeof *v);
}
#define ADD(op, valid, ...) add(r, op, valid, (const int32_t[]){__VA_ARGS__})

static bool band(const taf_rbi *r, int y0, int y1) { return 0 <= y0 && y0 <= y1 && y1 <= r->profile->height; }
static bool near(int v) { return -4096 <= v && v <= 4096; }
static int32_t opacity(uint8_t a) { return (a * 8192 + 127) / 255; }
static int32_t rgb24(uint32_t c) { return (int32_t)(c & 0xffffff); }

void taf_rbi_map(taf_rbi *r, unsigned bank, unsigned palette, int y0, int y1, unsigned x, unsigned y, uint16_t pages) {
    bool valid = band(r, y0, y1) && bank < r->profile->banks && palette < r->profile->palette && x <= 65535 && y <= 65535;
    for (unsigned i = 0; i < 16; i += 4) valid = valid && (pages >> i & 15) < r->profile->pages;
    ADD(OP_TILES, valid, (int32_t)bank, (int32_t)palette, y0, y1, (int32_t)x, (int32_t)y, 0, pages);
}

void taf_rbi_show_sprites(taf_rbi *r, unsigned bank, unsigned palette, int y0, int y1, unsigned per_line) {
    ADD(OP_SPRITES, band(r, y0, y1) && bank < r->profile->banks && palette < r->profile->palette && per_line <= TAF_RBI_SPRITES,
        (int32_t)bank, (int32_t)palette, y0, y1, 1, (int32_t)per_line, 0);
}

void taf_rbi_fill(taf_rbi *r, int y0, int y1, unsigned color) {
    ADD(OP_FILL, band(r, y0, y1) && color < r->profile->colors, y0, y1, (int32_t)color);
}

void taf_rbi_rect(taf_rbi *r, int x, int y, int w, int h, uint32_t rgb, uint8_t alpha) {
    ADD(OP_RECT, near(x) && near(y) && near(w) && near(h) && w >= 0 && h >= 0, x, y, w, h, rgb24(rgb), opacity(alpha));
}

void taf_rbi_disc(taf_rbi *r, int x, int y, int radius, uint32_t rgb, uint8_t alpha) {
    ADD(OP_DISC, near(x) && near(y) && near(radius) && radius >= 0, x, y, radius, rgb24(rgb), opacity(alpha));
}

void taf_rbi_glow(taf_rbi *r, int x, int y, int radius, uint32_t rgb, uint8_t alpha) {
    ADD(OP_GLOW, near(x) && near(y) && near(radius) && radius > 0, x, y, radius, rgb24(rgb), opacity(alpha));
}

void taf_rbi_line(taf_rbi *r, int x0, int y0, int x1, int y1, uint32_t rgb, int thick, uint8_t alpha) {
    ADD(OP_LINE, near(x0) && near(y0) && near(x1) && near(y1) && 0 < thick && thick <= 64,
        x0, y0, x1, y1, rgb24(rgb), thick, opacity(alpha));
}

void taf_rbi_tone(taf_rbi *r, unsigned voice, unsigned wave, unsigned hertz, unsigned volume) {
    const taf_rbi_profile *p = r->profile;
    if (!p || voice >= p->voices || wave >= p->waves || volume > 15) return;
    const uint64_t rate = (uint64_t)hertz * p->wave_length;
    r->voices[voice] = (taf_rbi_voice){
        .step = rate ? (uint32_t)(((uint64_t)p->clock * 1000 + rate / 2) / rate) : 0,
        .volume = hertz ? (uint16_t)volume : 0, .wave = (uint8_t)wave
    };
}

// Changed sprites only. Every x comes first, then every y, tile and look.
static int32_t moved(const taf_rbi *r, unsigned i, unsigned field) {
    const taf_rbi_sprite *a = &r->sprites[i], *b = &r->sent[i];
    switch (field) {
        case 0: return a->x - b->x;
        case 1: return a->y - b->y;
        case 2: return a->tile - b->tile;
        default: return a->look - b->look;
    }
}

static void write_sprites(taf_rbi *r) {
    uint8_t ids[TAF_RBI_SPRITES], masks[TAF_RBI_SPRITES];
    unsigned count = 0;
    for (unsigned i = 0; i < r->profile->sprites; ++i) {
        unsigned mask = 0;
        for (unsigned f = 0; f < 4; ++f) mask |= (unsigned)(moved(r, i, f) != 0) << f;
        if (!mask) continue;
        ids[count] = (uint8_t)i;
        masks[count++] = (uint8_t)mask;
    }
    if (!count) return;
    byte(r, EDIT_SPRITES);
    number(r, count);
    for (unsigned i = 0; i < count; ++i) number(r, i ? ids[i] - ids[i - 1] - 1u : ids[i]);
    for (unsigned i = 0; i < count; ++i) byte(r, masks[i]);
    for (unsigned f = 0; f < 4; ++f)
        for (unsigned i = 0; i < count; ++i)
            if (masks[i] >> f & 1) change(r, moved(r, ids[i], f));
    memcpy(r->sent, r->sprites, sizeof r->sent);
}

static bool same(const taf_rbi_item *a, const taf_rbi_item *b) {
    return a->op == b->op && !memcmp(a->v, b->v, sizeof a->v);
}

// The new drawing list as edits to the last: keep a run, skip ahead, change
// some fields or add an operation. Same choices as the reference encoder.
static void write_list(taf_rbi *r) {
    const taf_rbi_item *now = r->lists[r->current], *was = r->lists[r->current ^ 1];
    const unsigned count = r->counts[r->current], old = r->counts[r->current ^ 1];
    unsigned p = 0, run = 0;
    for (unsigned i = 0; i < count; ++i) {
        const taf_rbi_item *q = now + i;
        const unsigned n = fields(q->op);
        if (p < old && same(q, was + p)) {
            ++run;
            ++p;
            continue;
        }
        if (run) byte(r, (uint8_t)(run - 1));
        run = 0;
        unsigned hit = p + 1;
        while (hit < old && !same(q, was + hit)) ++hit;
        if (hit < old) {
            byte(r, 254);
            change(r, hit - p);
            p = hit + 1;
            run = 1;
            continue;
        }
        unsigned at = p;
        while (at < old && at < p + 6 && was[at].op != q->op) ++at;
        if (at < old && was[at].op == q->op) {
            if (at != p) {
                byte(r, 254);
                change(r, at - p);
            }
            unsigned mask = 0;
            for (unsigned f = 0; f < n; ++f) mask |= (unsigned)(q->v[f] != was[at].v[f]) << f;
            byte(r, 192 | q->op);
            byte(r, (uint8_t)mask);
            for (unsigned f = 0; f < n; ++f)
                if (mask >> f & 1) change(r, (int64_t)q->v[f] - was[at].v[f]);
            p = at + 1;
        } else {
            byte(r, 128 | q->op);
            for (unsigned f = 0; f < n; ++f) change(r, q->v[f]);
        }
    }
    if (run) byte(r, (uint8_t)(run - 1));
    byte(r, 255);
}

static void write_sound(taf_rbi *r) {
    if (!r->profile->clock) return;
    uint8_t which[TAF_RBI_VOICES * 3];
    int64_t delta[TAF_RBI_VOICES * 3];
    unsigned count = 0;
    for (unsigned i = 0; i < r->profile->voices; ++i) {
        const taf_rbi_voice *a = &r->voices[i], *b = &r->heard[i];
        const int64_t d[3] = {(int64_t)a->step - b->step, a->volume - b->volume, a->wave - b->wave};
        for (unsigned f = 0; f < 3; ++f)
            if (d[f]) {
                which[count] = (uint8_t)(i << 2 | f);
                delta[count++] = d[f];
            }
    }
    number(r, r->clocks);
    number(r, count);
    for (unsigned i = 0; i < count; ++i) byte(r, 0); // All at the start of the frame
    for (unsigned i = 0; i < count; ++i) byte(r, which[i]);
    for (unsigned i = 0; i < count; ++i) change(r, delta[i]);
    memcpy(r->heard, r->voices, sizeof r->heard);
}

bool taf_rbi_commit(taf_rbi *r) {
    if (!r->drawing) return false;
    for (unsigned i = 0; i < r->profile->sprites; ++i)
        if (r->sprites[i].tile >= r->profile->banks) r->bad = true;
    // Chunks may already be on the wire, so a bad frame ends the scene.
    if (r->bad) {
        fall_back(r);
        return false;
    }
    write_sprites(r);
    byte(r, 0);
    write_list(r);
    byte(r, 0); // No pixel patches
    write_sound(r);
    finish(r);
    r->drawing = false;
    if (r->sequence == SETTLED) r->retries = 0;
    return r->state == TAF_RBI_LIVE;
}

#include "pedal_scene.h"
#include "taf_font.h"
#include <stdio.h>
#include <string.h>

// Colors from embedded/rbi.mjs
enum { NIGHT, TEXT, DIM, DEEP, TITLE, BOX, FOCUS, WHITE, BARS, BOOST, ECHO, REVERB, SOFT };
static const uint32_t accents[PEDAL_COUNT] = {0x35c2b0, 0xff8a5b, 0xb58cff};
static const char *const titles[PEDAL_COUNT] = {"BOOST", "ECHO", "REVERB"};

// Page 0 is the moving signal. Page 1 holds everything that stays put.
enum { MOVING, STILL };
enum { GLYPHS = 0, BAR = 192, DOT = 201, STAR = 202 };
enum { LOOK_TEXT, LOOK_TITLE, LOOK_OFF, LOOK_ON, LOOK_FOCUS, LOOK_SIGNAL, LOOK_HELP, SPRITE_COLORS = 32 };
enum { SIGNAL_TOP = 32, SIGNAL_END = 88, CABLE = 91, BOX_ROW = 12, BOX_W = 12, BOX_H = 14, PULSES = 8, GAP = 48 };

static const uint8_t box_col[PEDAL_COUNT] = {1, 14, 27};
static int center(unsigned i) { return (box_col[i] + BOX_W / 2) * 8; }

static void print(taf_rbi *r, unsigned x, unsigned y, const char *s) {
    uint16_t top[40], bottom[40];
    unsigned n = 0;
    for (; s[n] && n < 40; ++n) {
        top[n] = (uint16_t)(GLYPHS + 2 * ((uint8_t)s[n] - 32));
        bottom[n] = top[n] + 1;
    }
    taf_rbi_cells(r, STILL, x, y, n, 1, top);
    taf_rbi_cells(r, STILL, x, y + 1, n, 1, bottom);
}

static void artwork(taf_rbi *r) {
    uint8_t planes[32];
    for (unsigned c = 32; c < 128; ++c) {
        memset(planes, 0, sizeof planes);
        for (unsigned y = 0; y < 8; ++y) {
            planes[y] = taf_font[c][y];
            planes[16 + y] = taf_font[c][8 + y];
        }
        taf_rbi_tiles(r, GLYPHS + 2 * (c - 32), planes, 2);
    }
    for (unsigned height = 0; height <= 8; ++height) {
        memset(planes, 0, sizeof planes);
        for (unsigned y = 8 - height; y < 8; ++y) planes[y] = 0x7e;
        taf_rbi_tiles(r, BAR + height, planes, 1);
    }
    static const uint8_t dot[16] = {0x3c,0x7e,0xff,0xff,0xff,0xff,0x7e,0x3c, 0,0,0x18,0x3c,0x3c,0x18,0,0};
    static const uint8_t star[16] = {0,0,0,0,0,0,0,0, 0,0x10,0,0,0,0,0x02,0};
    taf_rbi_tiles(r, DOT, dot, 1);
    taf_rbi_tiles(r, STAR, star, 1);
    taf_rbi_bank(r, 0, 0, STAR + 1);

    static const uint8_t colors[] = {
        NIGHT, TEXT, TEXT, TEXT,   TITLE, DEEP, DEEP, DEEP,  BOX, DIM, DIM, DIM,      BOX, TEXT, TEXT, TEXT,
        FOCUS, WHITE, WHITE, WHITE, DEEP, BARS, SOFT, SOFT,  NIGHT, SOFT, SOFT, SOFT
    };
    taf_rbi_palette(r, 0, colors, sizeof colors);

    uint16_t row[40];
    for (unsigned x = 0; x < 40; ++x) row[x] = GLYPHS;
    for (unsigned y = 0; y < 30; ++y) taf_rbi_cells(r, STILL, 0, y, 40, 1, row);
    taf_rbi_looks(r, STILL, 0, 0, 40, 30, LOOK_TEXT);
    taf_rbi_looks(r, STILL, 0, 0, 40, 4, LOOK_TITLE);
    taf_rbi_looks(r, STILL, 0, 26, 40, 4, LOOK_HELP);

    // A level meter 64 columns wide. It repeats without a seam.
    taf_rbi_looks(r, MOVING, 0, 0, 64, 7, LOOK_SIGNAL);
    for (unsigned y = 0; y < 7; ++y) {
        uint16_t line[64];
        for (unsigned x = 0; x < 64; ++x) {
            const unsigned a = x * 7 % 64, b = x * 19 % 64;
            const int height = (int)((a < 32 ? a : 64 - a) + (b < 32 ? b : 64 - b) / 2) * 7 / 8 - (int)(6 - y) * 8;
            line[x] = height > 0 ? (uint16_t)(BAR + (height > 8 ? 8 : height)) : (x * 5 + y * 11) % 9 ? BAR : STAR;
        }
        taf_rbi_cells(r, MOVING, 0, y, 64, 1, line);
    }
}

// Words and box colors only travel when a control moves.
static void words(taf_rbi *r, const pedalboard *p, bool controls) {
    char line[41];
    snprintf(line, sizeof line, "%-40s", p->paused ? "           PEDALBOARD  PAUSED" : "          TAF   /   PEDALBOARD");
    print(r, 0, 1, line);
    snprintf(line, sizeof line, "%-40s", !controls ? "      Controls are with the pedal" :
             p->paused ? " Enter resumes      Esc resets pedals" : " Up/Down pedal  L/R level  Enter on/off");
    print(r, 0, 27, line);
    for (unsigned i = 0; i < PEDAL_COUNT; ++i) {
        const bool on = p->enabled[i] && !p->paused, focused = i == p->focus && !p->paused;
        taf_rbi_looks(r, STILL, box_col[i], BOX_ROW, BOX_W, BOX_H, focused ? LOOK_FOCUS : on ? LOOK_ON : LOOK_OFF);
        print(r, box_col[i] + 1, BOX_ROW + 1, titles[i]);
        snprintf(line, sizeof line, "%-3s   %3u%%", on ? "ON" : "OFF", p->level[i] * 20u);
        print(r, box_col[i] + 1, BOX_ROW + 11, line);
    }
    // The signal takes the color of the last pedal it passes through.
    uint8_t color = SOFT;
    for (unsigned i = 0; i < PEDAL_COUNT; ++i)
        if (p->enabled[i] && !p->paused) color = (uint8_t)(BOOST + i);
    const uint8_t sprite[3] = {color, WHITE, WHITE};
    taf_rbi_palette(r, SPRITE_COLORS + 1, sprite, 3);
}

// Quarter sine, 256 = 1. Angles count 64 to the turn.
static int sine(int a) {
    static const int16_t quarter[17] = {0,25,50,74,98,121,142,162,181,198,213,226,237,245,251,255,256};
    a &= 63;
    const int half = a & 31, v = quarter[half <= 16 ? half : 32 - half];
    return a < 32 ? v : -v;
}

bool pedal_scene_frame(pedal_scene *s, taf_rbi *r, const pedalboard *p, bool controls, uint32_t elapsed) {
    if (!taf_rbi_begin(r, elapsed)) return false;
    const bool fresh = taf_rbi_fresh(r);
    if (fresh) {
        artwork(r);
        for (unsigned i = 0; i < PEDAL_COUNT; ++i) s->knob[i] = p->level[i] * 200;
    }
    const bool changed = memcmp(&s->shown, p, sizeof *p) != 0;
    if (fresh || changed || controls != s->controls) words(r, p, controls);
    s->controls = controls;
    if (changed && !fresh) {
        s->blip = 60;
        taf_rbi_tone(r, 0, p->enabled[p->focus] ? 0 : 1, 330u + 110u * p->level[p->focus], 5);
    } else if (s->blip) {
        s->blip = s->blip > elapsed ? s->blip - elapsed : 0;
        if (!s->blip) taf_rbi_tone(r, 0, 0, 0, 0);
    }
    s->shown = *p;
    if (elapsed > 100) elapsed = 100;
    if (!p->paused) {
        s->scroll = (s->scroll + elapsed * 45) % 512000;
        s->travel = (s->travel + elapsed * 120) % (GAP * 1000);
    }

    taf_rbi_map(r, 0, 0, 0, SIGNAL_TOP, 0, 0, 0x1111);
    taf_rbi_map(r, 0, 0, SIGNAL_TOP, SIGNAL_END, s->scroll / 1000, 0, 0);
    taf_rbi_map(r, 0, 0, SIGNAL_END, 240, 0, SIGNAL_END, 0x1111);
    taf_rbi_rect(r, 0, CABLE, 320, 2, 0x5f718c, 255);
    for (unsigned i = 0; i < PEDAL_COUNT; ++i) {
        const int target = p->level[i] * 200, x = center(i), y = 152;
        const int step = (target - s->knob[i]) * (int)elapsed / 80;
        s->knob[i] = step ? s->knob[i] + step : target;
        const bool on = p->enabled[i] && !p->paused;
        const int angle = 40 + s->knob[i] * 48 / 1000; // Three quarters of a turn from lower left
        if (on) taf_rbi_glow(r, x, y, 42, accents[i], 90);
        taf_rbi_disc(r, x, y, 22, on ? accents[i] : 0x5f718c, 255);
        taf_rbi_disc(r, x, y, 19, 0x101d38, 255);
        taf_rbi_line(r, x, y, x + sine(angle) * 17 / 256, y - sine(angle + 16) * 17 / 256, 0xffffff, 3, 255);
    }
    if (!p->paused) taf_rbi_rect(r, box_col[p->focus] * 8, BOX_ROW * 8, BOX_W * 8, 3, accents[p->focus], 255);
    for (unsigned i = 0; i < PULSES; ++i)
        r->sprites[i] = (taf_rbi_sprite){(int16_t)(s->travel / 1000 + i * GAP - 8), p->paused ? 9999 : CABLE - 3, DOT, 0};
    taf_rbi_show_sprites(r, 0, SPRITE_COLORS, 0, 240, PULSES);
    return taf_rbi_commit(r);
}

#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Render by Instruction, sender half. The board describes a frame as tiles,
// maps, sprites, shapes and tones. A client such as Relay keeps the artwork and
// draws the picture, so no framebuffer exists here. See ../RBI.md.
//
// One owner task, no heap. The write hook receives terminal bytes in order and
// must consume or copy them before returning. Let it block for backpressure.
// Returning false closes the session.

enum {
    TAF_RBI_OPS = 24, TAF_RBI_FIELDS = 8, TAF_RBI_SPRITES = 32, TAF_RBI_VOICES = 4,
    TAF_RBI_CHUNK = 3072, TAF_RBI_OUT = 1024, TAF_RBI_LINE = 128
};

typedef bool (*taf_rbi_write)(void *context, const void *data, size_t size);
typedef void (*taf_rbi_key)(void *context, uint8_t key);

// Limits the client was told about, with the prebuilt setup message. Everything
// here is checked before it is sent. Built by embedded/rbi.mjs.
typedef struct {
    uint16_t width, height, page_w, page_h, pages, tiles, banks, palette, colors, sprites;
    uint8_t depth, voices, waves;
    uint32_t clock;      // Sound clocks per millisecond, 0 for a silent profile
    uint8_t wave_length; // Steps in every waveform
    const uint8_t *setup;
    size_t setup_size;
} taf_rbi_profile;

typedef enum {
    TAF_RBI_CLOSED, TAF_RBI_PROBE, TAF_RBI_SETUP,
    TAF_RBI_LIVE, // Draw frames
    TAF_RBI_TEXT  // This client has no RBI1. Draw cells instead.
} taf_rbi_state;

typedef struct { uint8_t op; int32_t v[TAF_RBI_FIELDS]; } taf_rbi_item;
typedef struct { int16_t x, y; uint16_t tile; uint8_t look; } taf_rbi_sprite;
typedef struct { uint32_t step; uint16_t volume; uint8_t wave; } taf_rbi_voice;
enum { TAF_RBI_FLIP_X = 16, TAF_RBI_FLIP_Y = 32, TAF_RBI_BEHIND = 64 }; // look, with a palette in the low bits

typedef struct {
    const taf_rbi_profile *profile;
    taf_rbi_write write;
    taf_rbi_key key;
    void *context;
    taf_rbi_state state;
    uint32_t session, sequence, since;
    uint8_t retries;
    bool drawing, bad;

    // Wanted sprites. Move them at any time. Commit sends what changed.
    taf_rbi_sprite sprites[TAF_RBI_SPRITES], sent[TAF_RBI_SPRITES];
    taf_rbi_voice voices[TAF_RBI_VOICES], heard[TAF_RBI_VOICES];
    taf_rbi_item lists[2][TAF_RBI_OPS];
    uint8_t current, counts[2];
    uint32_t clocks;

    uint8_t chunk[TAF_RBI_CHUNK];
    size_t used, queued;
    char out[TAF_RBI_OUT];
    char kind;
    uint32_t part, crc;

    char line[TAF_RBI_LINE]; // Incoming escape sequence
    uint8_t length, mode;
    uint32_t escaped, now;
} taf_rbi;

// Ask a new connection what it can draw. The key hook gets TAF_UP and friends.
void taf_rbi_open(taf_rbi *, const taf_rbi_profile *, taf_rbi_write, taf_rbi_key, void *context, uint32_t now_ms);
void taf_rbi_feed(taf_rbi *, const void *data, size_t size, uint32_t now_ms);
void taf_rbi_tick(taf_rbi *, uint32_t now_ms); // Timeouts and a lone Escape key
void taf_rbi_close(taf_rbi *);                 // Return the client to text

// A frame is begin, edits and drawing in any order of operations, then commit.
// Edits must come before the first drawing call. elapsed_ms sets how much sound
// the client makes. Begin returns false unless LIVE. When taf_rbi_fresh is true
// the client has no artwork yet, so send all of it in this frame.
bool taf_rbi_begin(taf_rbi *, uint32_t elapsed_ms);
bool taf_rbi_fresh(const taf_rbi *);
bool taf_rbi_commit(taf_rbi *);

// Tiles are 8x8 bit planes, 8 bytes per plane, leftmost pixel in the high bit.
// A bank entry names the tile a map or sprite number shows.
void taf_rbi_tiles(taf_rbi *, unsigned at, const uint8_t *planes, unsigned count);
void taf_rbi_bank(taf_rbi *, unsigned at, unsigned tile, unsigned count);
void taf_rbi_palette(taf_rbi *, unsigned at, const uint8_t *colors, unsigned count);
void taf_rbi_cells(taf_rbi *, unsigned page, unsigned x, unsigned y, unsigned w, unsigned h, const uint16_t *cells);
void taf_rbi_looks(taf_rbi *, unsigned page, unsigned x, unsigned y, unsigned w, unsigned h, uint8_t look);

// Screen coordinates in pixels. Alpha runs from 0 to 255.
// A map band shows lines y0 up to y1, starting at map position x,y. pages packs
// four page numbers, a two by two area that wraps.
void taf_rbi_map(taf_rbi *, unsigned bank, unsigned palette, int y0, int y1, unsigned x, unsigned y, uint16_t pages);
void taf_rbi_show_sprites(taf_rbi *, unsigned bank, unsigned palette, int y0, int y1, unsigned per_line);
void taf_rbi_fill(taf_rbi *, int y0, int y1, unsigned color);
void taf_rbi_rect(taf_rbi *, int x, int y, int w, int h, uint32_t rgb, uint8_t alpha);
void taf_rbi_disc(taf_rbi *, int x, int y, int radius, uint32_t rgb, uint8_t alpha);
void taf_rbi_glow(taf_rbi *, int x, int y, int radius, uint32_t rgb, uint8_t alpha);
void taf_rbi_line(taf_rbi *, int x0, int y0, int x1, int y1, uint32_t rgb, int thick, uint8_t alpha);

// A tone holds until it changes. Volume is 0 to 15 and frequency is in hertz.
void taf_rbi_tone(taf_rbi *, unsigned voice, unsigned wave, unsigned hertz, unsigned volume);

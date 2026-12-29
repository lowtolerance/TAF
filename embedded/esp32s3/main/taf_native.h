#pragma once

#include "taf_panel.h"

// One retained screen plus one drawing surface. Allocate the runtime and
// application state in static storage on the ESP32-S3, outside task stacks.
typedef struct { uint8_t cells[TAF_BYTES]; } taf_canvas;
typedef void (*taf_render)(taf_canvas *canvas, const void *state);
typedef bool (*taf_handler)(void *state, uint8_t key);

typedef struct {
    taf_canvas next, shown;
    void *state;
    taf_render render;
    taf_handler handle;
    taf_draw draw;
} taf_runtime;

// Single owner, synchronous callbacks. The handler returns true to invalidate
// the view. Each call returns the number of cells sent to the display.
unsigned taf_start(taf_runtime *rt, void *state, taf_render render, taf_handler handle, taf_draw draw);
unsigned taf_dispatch(taf_runtime *rt, uint8_t key);
unsigned taf_refresh(taf_runtime *rt, bool force);

// Drawing primitives clip at the panel edge. Strings are NUL-terminated
// CP437 with one glyph per cell. Colors are packed as (background<<4)|ink.
void taf_fill(taf_canvas *canvas, unsigned x, unsigned y, unsigned count, uint8_t glyph, uint8_t color);
void taf_text(taf_canvas *canvas, unsigned x, unsigned y, const char *text, uint8_t color);
void taf_center(taf_canvas *canvas, unsigned y, const char *text, uint8_t color);
void taf_button(taf_canvas *canvas, unsigned y, const char *label, uint8_t color);
void taf_meter(taf_canvas *canvas, unsigned x, unsigned y, unsigned width, unsigned filled, uint8_t color);

// Returns false for non-navigation keys and empty groups.
bool taf_navigate(uint8_t key, uint8_t *focus, uint8_t count);

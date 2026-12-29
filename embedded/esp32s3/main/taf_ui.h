#pragma once
#include "taf_native.h"
#include <stddef.h>

// Later nodes overlay earlier ones. Text is borrowed for the duration of paint.
typedef enum { TAF_LABEL, TAF_CENTER, TAF_BUTTON, TAF_METER, TAF_BAR } taf_widget;
typedef struct {
    taf_widget type;
    unsigned x, y;
    uint8_t color;
    const char *text;
    unsigned width, value;
} taf_node;

static inline void taf_layout(taf_canvas *canvas, const taf_node *nodes, size_t count) {
    if (!canvas || !nodes) return;
    for (size_t i=0; i<count; ++i) {
        const taf_node *n = nodes + i;
        const char *text = n->text ? n->text : "";
        switch (n->type) {
        case TAF_LABEL: taf_text(canvas,n->x,n->y,text,n->color); break;
        case TAF_CENTER: taf_center(canvas,n->y,text,n->color); break;
        case TAF_BUTTON: taf_button(canvas,n->y,text,n->color); break;
        case TAF_METER: taf_meter(canvas,n->x,n->y,n->width,n->value,n->color); break;
        case TAF_BAR: taf_fill(canvas,n->x,n->y,n->width,(uint8_t)n->value,n->color); break;
        }
    }
}

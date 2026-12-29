#include "pedalboard.h"
#include <string.h>
#include "taf_ui.h"

#ifdef ESP_PLATFORM
#include "sdkconfig.h"
#endif
#ifdef CONFIG_TAF_I2S
#include "taf_i2s.h"
#endif

// Native widgets for the JSX compiler. Labels are bounded at compile time.
enum { STEPS = 5 };
static void draw_effect(taf_canvas *screen, const pedalboard *p, unsigned i,
                        unsigned row, const char *name) {
    const uint8_t color = !p->paused && i == p->focus ? 0xe0 : p->enabled[i] ? 10 : 7;
    // Seven cells for the name, three for status, two for spacing and
    // five for the level. The button supplies the surrounding brackets.
    char label[] = "       OFF       ";
    memcpy(label, name, strlen(name));
    if (p->enabled[i]) memcpy(label + 7, " ON", 3);

    const unsigned x = (TAF_COLS - (sizeof label - 1) - 4) / 2 + 2 + 12;
    const taf_node controls[] = {
        {.type=TAF_BUTTON, .y=row, .text=label, .color=color},
        {.type=TAF_METER, .x=x, .y=row, .width=STEPS,
         .value=p->enabled[i] ? p->level[i] : 0, .color=color}
    };
    taf_layout(screen, controls, sizeof controls / sizeof *controls);
}

static void draw_level(taf_canvas *screen, const pedalboard *p, const char *name,
                       unsigned row, uint8_t color) {
    static const char *const percent[] = {"0%", "20%", "40%", "60%", "80%", "100%"};
    const char *value = percent[p->level[p->focus]];
    const unsigned len = strlen(name);
    const unsigned x = (TAF_COLS - len - 5 - strlen(value)) / 2;
    taf_text(screen, x, row, name, color);
    taf_text(screen, x + len, row, "  /  ", color);
    taf_text(screen, x + len + 5, row, value, color);
}

#include "pedal_program.h"

static bool input(void *state, uint8_t key) {
    if (!pedalboard_apply(state, key)) return false;
#ifdef CONFIG_TAF_I2S
    // Publish the complete setting before a potentially slow SPI repaint.
    taf_i2s_update(state);
#endif
    return true;
}

void pedalboard_reset(pedalboard *p) { *p = defaults; }

void pedalboard_start(taf_runtime *runtime, pedalboard *state, taf_draw draw) {
    pedalboard_reset(state);
    taf_start(runtime, state, pedalboard_view, input, draw);
}

#include "pedalboard.h"
#include <string.h>
#include "taf_ui.h"

#ifdef ESP_PLATFORM
#include "sdkconfig.h"
#endif
#ifdef CONFIG_TAF_I2S
#include "taf_i2s.h"
#endif

// Same controls as examples/panel/app.js at 40x15.
static const char *const names[PEDAL_COUNT] = {"Boost", "Echo", "Reverb"};
static const pedalboard defaults = {.level = {2,4,3}, .enabled = {false,true,true}};
static const char *const percent[] = {"0%", "20%", "40%", "60%", "80%", "100%"};
enum { STEPS = 5 };

bool pedalboard_apply(pedalboard *p, uint8_t key) {
#ifdef CONFIG_TAF_A2
    if (key == TAF_BYPASS) { p->paused = !p->paused; return true; }
#endif
    if (p->paused) {
        if (key == TAF_ESCAPE) *p = defaults;
        else if (key == TAF_ENTER) p->paused = false;
        else return false;
        return true;
    }
    if (taf_navigate(key, &p->focus, PEDAL_COUNT)) return true;
    unsigned i = p->focus;
    if (key == TAF_ENTER) p->enabled[i] = !p->enabled[i];
    else if (key == TAF_LEFT && p->level[i]) p->level[i]--;
    else if (key == TAF_RIGHT && p->level[i] < STEPS) p->level[i]++;
    else if (key == TAF_ESCAPE) p->paused = true;
    else return false;
    return true;
}

static bool input(void *state, uint8_t key) {
    if (!pedalboard_apply(state, key)) return false;
#ifdef CONFIG_TAF_I2S
    // Publish the complete setting before a potentially slow SPI repaint.
    taf_i2s_update(state);
#endif
    return true;
}

void pedalboard_view(taf_canvas *screen, const void *state) {
    const pedalboard *p = state;
    taf_center(screen, 1, p->paused ? "PEDALBOARD PAUSED" : "TAF   /   PEDALBOARD", 0xe0);
#ifdef CONFIG_TAF_I2S
#ifdef CONFIG_TAF_A2
    taf_center(screen, 2, p->paused ? "TRUE BYPASS   /   LEFT" : "A2   /   48 kHz STEREO", 11);
#else
    taf_center(screen, 2, p->paused ? "DRY BYPASS" : "I2S   /   48 kHz STEREO", 11);
#endif
#else
    taf_center(screen, 2, "SIMULATED CONTROLS", 8);
#endif
    for (unsigned i = 0; i < PEDAL_COUNT; i++) {
        const unsigned row = 4 + 2*i;
        const uint8_t color = !p->paused && i == p->focus ? 0xe0 : p->enabled[i] ? 10 : 7;
        // Seven cells for the name, three for status, two for spacing and
        // five for the level. The button supplies the surrounding brackets.
        char label[] = "       OFF       ";
        memcpy(label, names[i], strlen(names[i]));
        if (p->enabled[i]) memcpy(label + 7, " ON", 3);

        const unsigned x = (TAF_COLS - (sizeof label - 1) - 4) / 2 + 2 + 12;
        const taf_node controls[] = {
            {.type=TAF_BUTTON, .y=row, .text=label, .color=color},
            {.type=TAF_METER, .x=x, .y=row, .width=STEPS,
             .value=p->enabled[i] ? p->level[i] : 0, .color=color}
        };
        taf_layout(screen, controls, sizeof controls / sizeof *controls);
    }
    if (p->paused) {
        taf_center(screen, 11, "Select to resume", 11);
        taf_center(screen, 13, "Back again resets all pedals", 0x4f);
        return;
    }
    const char *name = names[p->focus];
    const char *value = percent[p->level[p->focus]];
    const unsigned len = strlen(name);
    const unsigned x = (TAF_COLS - len - 5 - strlen(value)) / 2;
    taf_text(screen, x, 11, name, 11);
    taf_text(screen, x + len, 11, "  /  ", 11);
    taf_text(screen, x + len + 5, 11, value, 11);
    taf_center(screen, 13, "Up/Down move  L/R level  Enter toggle", 0x4f);
}

void pedalboard_reset(pedalboard *p) { *p = defaults; }

void pedalboard_start(taf_runtime *runtime, pedalboard *state, taf_draw draw) {
    pedalboard_reset(state);
    taf_start(runtime, state, pedalboard_view, input, draw);
}

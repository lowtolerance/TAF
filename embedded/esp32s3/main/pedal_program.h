// Generated from examples/panel/app.jsx by npm run build:jsx. SHA256 545227da3731d294a3e0f1b336e10bdfd41e0f0aaf8dbb9fb41c5539c48ddd79
#pragma once
static const char *const names[PEDAL_COUNT] = {"Boost", "Echo", "Reverb"};
static const pedalboard defaults = {.level={2, 4, 3}, .enabled={false, true, true}};

bool pedalboard_apply(pedalboard *p, uint8_t key) {
    unsigned i = p->focus;
    if (p->paused) {
        switch (key) {
    case TAF_ENTER: p->paused = false; return true;
    case TAF_ESCAPE: *p = defaults; return true;
#ifdef CONFIG_TAF_A2
    case TAF_BYPASS: p->paused = !p->paused; return true;
#endif
        default: return false;
        }
    }
    switch (key) {
    case TAF_UP: return taf_navigate(TAF_UP, &p->focus, PEDAL_COUNT);
    case TAF_DOWN: return taf_navigate(TAF_DOWN, &p->focus, PEDAL_COUNT);
    case TAF_LEFT: if (p->level[i] > 0) { p->level[i] += -1; return true; } return false;
    case TAF_RIGHT: if (p->level[i] < 5) { p->level[i] += 1; return true; } return false;
    case TAF_ENTER: p->enabled[i] = !p->enabled[i]; return true;
    case TAF_ESCAPE: p->paused = true; return true;
#ifdef CONFIG_TAF_A2
    case TAF_BYPASS: p->paused = !p->paused; return true;
#endif
    case TAF_TAB: return taf_navigate(TAF_DOWN, &p->focus, PEDAL_COUNT);
    case TAF_BACKTAB: return taf_navigate(TAF_UP, &p->focus, PEDAL_COUNT);
    default: return false;
    }
}

void pedalboard_view(taf_canvas *screen, const void *state) {
    const pedalboard *p = state;
    taf_center(screen, 1, p->paused ? "PEDALBOARD PAUSED" : "TAF   /   PEDALBOARD", 224);
#if defined(CONFIG_TAF_I2S) && defined(CONFIG_TAF_A2)
    taf_center(screen, 2, p->paused ? "TRUE BYPASS   /   LEFT" : "A2   /   48 kHz STEREO", 11);
#elif defined(CONFIG_TAF_I2S)
    taf_center(screen, 2, p->paused ? "DRY BYPASS" : "I2S   /   48 kHz STEREO", 11);
#else
    taf_center(screen, 2, "SIMULATED CONTROLS", 8);
#endif
    draw_effect(screen, p, 0, 4, names[0]);
    draw_effect(screen, p, 1, 6, names[1]);
    draw_effect(screen, p, 2, 8, names[2]);
    if (p->paused) taf_center(screen, 11, "Select to resume", 11);
    else draw_level(screen, p, names[p->focus], 11, 11);
    taf_center(screen, 13, p->paused ? "Back again resets all pedals" : "Up/Down move  L/R level  Enter toggle", 79);
}

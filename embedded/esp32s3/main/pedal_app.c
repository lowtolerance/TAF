#include "pedalboard.h"

static bool mount(taf_core *core) {
    if (!core->state) return false;
    pedalboard_reset(core->state);
    return true;
}

static bool event(taf_core *core, taf_event e) {
    if (e.kind != TAF_KEY_EVENT || !pedalboard_apply(core->state,e.id)) return false;
    // Publish before the synchronous LCD transfer. Never call the DSP here.
    if (core->hal.audio)
        core->hal.audio(core->hal.context,PEDAL_UPDATE,core->state,sizeof(pedalboard));
    return true;
}

const taf_app pedal_app = {.mount=mount, .event=event, .view=pedalboard_view};

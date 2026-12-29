#pragma once

#include "pedalboard.h"

// UI task only. Start once, publish actions before drawing and report
// diagnostics periodically. The audio task owns all processing state.
void taf_i2s_start(const pedalboard *p);
void taf_i2s_update(const pedalboard *p);
void taf_i2s_report(void);

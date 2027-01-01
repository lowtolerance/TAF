#pragma once
#include "taf_shell.h"

// Serve the pedal scene to one caller at a time on TCP port 4766.
// address and mask are in network order. Only callers on that network get in,
// and a zero mask admits anyone. Call once, after the network is up.
bool taf_rbi_start(uint32_t address, uint32_t mask);
// The UI task publishes the pedal after each step and collects callers' keys.
void taf_rbi_share(const taf_shell *);
bool taf_rbi_poll(uint8_t *key);

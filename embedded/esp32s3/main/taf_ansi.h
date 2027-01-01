#pragma once
#include "taf_rbi.h"

// The same cells for a terminal without RBI: 16 colors and plain ASCII.
bool taf_ansi_start(taf_rbi_write write, void *context);
bool taf_ansi_span(taf_rbi_write write, void *context, unsigned col, unsigned row, const uint8_t *cells, unsigned count);
bool taf_ansi_end(taf_rbi_write write, void *context);

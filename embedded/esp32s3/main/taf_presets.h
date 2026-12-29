#pragma once
#include "pedalboard.h"

// Fixed, versioned wire format shared by NVS and removable media.
enum { TAF_PRESET_BYTES = 12 };
bool taf_save_preset(const taf_hal *, const pedalboard *);
bool taf_load_preset(const taf_hal *, pedalboard *);
bool taf_export_preset(const char *directory, const pedalboard *);
bool taf_import_preset(const char *directory, pedalboard *);

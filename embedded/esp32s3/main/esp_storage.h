#pragma once
#include "taf_core.h"

// Lazy NVS binding. Never format the partition or write on boot.
void taf_bind_nvs(taf_hal *hal);

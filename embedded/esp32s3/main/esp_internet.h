#pragma once
#include "taf_shell.h"
#include "esp_wifi.h"
bool taf_station(wifi_config_t *config);
void taf_internet(taf_shell *shell);

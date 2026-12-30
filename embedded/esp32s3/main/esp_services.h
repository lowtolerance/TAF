#pragma once
#include "taf_shell.h"

const char *taf_mount_sd(void);
void taf_start_remote(taf_shell *shell);
bool taf_poll_remote(uint8_t *key);
int taf_http(unsigned slot,const char *path);

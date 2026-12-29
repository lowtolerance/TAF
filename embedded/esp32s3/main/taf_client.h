#pragma once

#include <stddef.h>
#include "taf_panel.h"

enum {
    TAF_OVERHEAD = 10,
    TAF_FULL = 1, TAF_DELTA, TAF_ACK, TAF_RESYNC, TAF_KEY
};

// Initialize with zeroes and both callbacks. All calls are synchronous on one task.
// draw must finish using the span before returning, including any DMA transfers.
typedef struct {
    taf_draw draw;
    void (*send)(const uint8_t *data, size_t size);
    uint8_t grid[TAF_BYTES];
    uint8_t packet[TAF_OVERHEAD + TAF_BYTES];
    size_t used;
    uint16_t seq;
    bool synced;
} taf_client;

uint16_t taf_crc(const uint8_t *data, size_t size);
void taf_resync(taf_client *client);
void taf_feed(taf_client *client, const uint8_t *data, size_t size);
void taf_tap(taf_client *client, uint8_t key);

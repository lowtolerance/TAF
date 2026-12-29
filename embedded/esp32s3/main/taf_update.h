#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
#include <string.h>

// Stop-and-wait transfer. Only the final verified image may become bootable.
enum { UPDATE_BLOCK = 512, UPDATE_HEADER = 40, UPDATE_LIMIT = 2097152 };
typedef struct {
    bool (*receive)(uint8_t *,size_t);
    bool (*begin)(uint32_t);
    bool (*write)(const uint8_t *,size_t);
    void (*abort_write)(void);
    bool (*verify_end)(const uint8_t *);
    bool (*activate)(void);
    void (*ack)(void);
} taf_update_io;

static inline bool taf_install(const taf_update_io *io) {
    uint8_t header[UPDATE_HEADER], block[UPDATE_BLOCK];
    if (!io->receive(header,sizeof header) || memcmp(header,"TAF9",4)) return false;
    uint32_t left = (uint32_t)header[4] | (uint32_t)header[5]<<8 |
                    (uint32_t)header[6]<<16 | (uint32_t)header[7]<<24;
    if (left<UPDATE_BLOCK || left>UPDATE_LIMIT || !io->begin(left)) return false;
    while (left) {
        io->ack();
        size_t n = left<UPDATE_BLOCK ? left : UPDATE_BLOCK;
        if (!io->receive(block,n) || !io->write(block,n)) {
            io->abort_write();
            return false;
        }
        left -= n;
    }
    return io->verify_end(header+8) && io->activate();
}
typedef enum { TRIAL_WAIT, TRIAL_KEEP, TRIAL_REVERT } trial_decision;
static inline trial_decision taf_trial(uint32_t elapsed_ms,bool stable,bool select,bool back) {
    if (back || elapsed_ms>=30000) return TRIAL_REVERT;
    return select && stable ? TRIAL_KEEP : TRIAL_WAIT;
}

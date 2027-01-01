// Runs the encoder from a script. check-rbi.mjs writes the script and compares
// the bytes. Each line answers "state fresh ok length keys" and then the wire.
#include "taf_rbi.h"
#include "rbi_profile.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static taf_rbi rbi;
static uint8_t *wire;
static size_t used, room;
static char keys[64];
static bool broken;

static bool send(void *context, const void *data, size_t size) {
    (void)context;
    if (broken) return false;
    if (used + size > room) {
        room = (used + size) * 2;
        wire = realloc(wire, room);
        if (!wire) exit(EXIT_FAILURE);
    }
    memcpy(wire + used, data, size);
    used += size;
    return true;
}
static void key(void *context, uint8_t k) {
    (void)context;
    const size_t n = strlen(keys);
    if (n + 1 < sizeof keys) keys[n] = (char)('0' + k);
}

enum { MAX_ARGS = 6000, LINE = 65536 };
int main(void) {
#ifdef _WIN32
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    static char line[LINE];
    static long long a[MAX_ARGS];
    static uint8_t bytes[MAX_ARGS];
    static uint16_t words[MAX_ARGS];
    while (fgets(line, sizeof line, stdin)) {
        char *name = strtok(line, " \r\n");
        unsigned n = 0;
        memset(a, 0, sizeof a);
        for (char *s; n < MAX_ARGS && (s = strtok(NULL, " \r\n"));) a[n++] = strtoll(s, NULL, 10);
        if (!name) continue;
        bool ok = true;
        #define IS(s) (!strcmp(name, s))
        #define TAIL(out, from) for (unsigned i = from; i < n; ++i) out[i - from] = (void *)out == (void *)bytes ? (uint8_t)a[i] : (uint16_t)a[i]
        if (IS("open")) taf_rbi_open(&rbi, &rbi_profile, send, key, NULL, (uint32_t)a[0]);
        else if (IS("feed")) { TAIL(bytes, 1); taf_rbi_feed(&rbi, bytes, n - 1, (uint32_t)a[0]); }
        else if (IS("tick")) taf_rbi_tick(&rbi, (uint32_t)a[0]);
        else if (IS("close")) taf_rbi_close(&rbi);
        else if (IS("break")) broken = a[0];
        else if (IS("begin")) ok = taf_rbi_begin(&rbi, (uint32_t)a[0]);
        else if (IS("commit")) ok = taf_rbi_commit(&rbi);
        else if (IS("tiles")) { TAIL(bytes, 2); taf_rbi_tiles(&rbi, a[0], bytes, a[1]); }
        else if (IS("bank")) taf_rbi_bank(&rbi, a[0], a[1], a[2]);
        else if (IS("palette")) { TAIL(bytes, 1); taf_rbi_palette(&rbi, a[0], bytes, n - 1); }
        else if (IS("cells")) { TAIL(words, 5); taf_rbi_cells(&rbi, a[0], a[1], a[2], a[3], a[4], words); }
        else if (IS("looks")) taf_rbi_looks(&rbi, a[0], a[1], a[2], a[3], a[4], a[5]);
        else if (IS("sprite")) rbi.sprites[a[0]] = (taf_rbi_sprite){a[1], a[2], a[3], a[4]};
        else if (IS("map")) taf_rbi_map(&rbi, a[0], a[1], a[2], a[3], a[4], a[5], a[6]);
        else if (IS("show")) taf_rbi_show_sprites(&rbi, a[0], a[1], a[2], a[3], a[4]);
        else if (IS("fill")) taf_rbi_fill(&rbi, a[0], a[1], a[2]);
        else if (IS("rect")) taf_rbi_rect(&rbi, a[0], a[1], a[2], a[3], a[4], a[5]);
        else if (IS("disc")) taf_rbi_disc(&rbi, a[0], a[1], a[2], a[3], a[4]);
        else if (IS("glow")) taf_rbi_glow(&rbi, a[0], a[1], a[2], a[3], a[4]);
        else if (IS("line")) taf_rbi_line(&rbi, a[0], a[1], a[2], a[3], a[4], a[5], a[6]);
        else if (IS("tone")) taf_rbi_tone(&rbi, a[0], a[1], a[2], a[3]);
        else { fprintf(stderr, "Unknown command %s\n", name); return EXIT_FAILURE; }
        printf("%d %d %d %zu k%s\n", rbi.state, taf_rbi_fresh(&rbi), ok, used, keys);
        fwrite(wire, 1, used, stdout);
        used = 0;
        memset(keys, 0, sizeof keys);
    }
    free(wire);
    return EXIT_SUCCESS;
}

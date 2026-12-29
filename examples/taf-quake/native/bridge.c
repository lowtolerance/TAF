// SPDX-License-Identifier: GPL-2.0-or-later
// One existing WinQuake instance per process. stdin is a limited control
// protocol, never an engine console. stdout contains framed binary data only.
#include <stdint.h>
#include <limits.h>
#include "quakedef.h"
#include "d_local.h"

extern void taf_start_io(void);
extern int taf_read(char *, int);
extern sizebuf_t cmd_text;
int taf_saved, taf_loaded;
qboolean isDedicated;
static int solo, started, waiting_load;
static int width = 320, height = 200, dx, dy;
static FILE *files[64];
// Keep the VM's signed 32-bit string offsets in range of engine globals.
static _Alignas(64) byte arena[64 * 1024 * 1024];

static void packet_head(int kind, uint32_t size) {
    byte header[5] = {kind, size, size >> 8, size >> 16, size >> 24};
    if (fwrite(header, 1, 5, stdout) != 5) exit(1);
}
static void packet_tail(const void *bytes, uint32_t size) {
    if ((size && fwrite(bytes, 1, size, stdout) != size) || fflush(stdout)) exit(1);
}
static void packet(int kind, const void *bytes, uint32_t size) {
    packet_head(kind, size);
    packet_tail(bytes, size);
}

void Sys_Printf(char *format, ...) {
    va_list args;
    va_start(args, format);
    vfprintf(stderr, format, args);
    va_end(args);
}
void Sys_Error(char *format, ...) {
    va_list args;
    va_start(args, format);
    vfprintf(stderr, format, args);
    va_end(args);
    fputc('\n', stderr);
    exit(1);
}
void Sys_Quit(void) {
    if (cls.state == ca_connected) CL_Disconnect();
    exit(0);
}

static int openfile(char *path, const char *mode) {
    for (int i = 1; i < 64; i++) {
        if (files[i]) continue;
        files[i] = fopen(path, mode);
        return files[i] ? i : -1;
    }
    Sys_Error("Too many open files");
    return -1;
}
int Sys_FileOpenRead(char *path, int *handle) {
    int h = *handle = openfile(path, "rb");
    if (h < 0) return -1;
    if (fseek(files[h], 0, SEEK_END)) Sys_Error("Cannot seek file");
    long n = ftell(files[h]);
    if (n < 0 || n > INT_MAX) Sys_Error("Invalid file size");
    rewind(files[h]);
    return n;
}
int Sys_FileOpenWrite(char *path) {
    int h = openfile(path, "wb");
    if (h < 0) Sys_Error("Cannot write %s", path);
    return h;
}
void Sys_FileClose(int h) { fclose(files[h]); files[h] = NULL; }
void Sys_FileSeek(int h, int pos) {
    if (fseek(files[h], pos, SEEK_SET)) Sys_Error("Cannot seek file");
}
int Sys_FileRead(int h, void *data, int n) { return fread(data, 1, n, files[h]); }
int Sys_FileWrite(int h, void *data, int n) { return fwrite(data, 1, n, files[h]); }
void Sys_HighFPPrecision(void) {}
void Sys_LowFPPrecision(void) {}
char *Sys_ConsoleInput(void) { return NULL; }

viddef_t vid;
unsigned short d_8to16table[256];
unsigned d_8to24table[256];
static byte palette[256 * 3];
void VID_SetPalette(byte *pal) {
    memcpy(palette, pal, sizeof palette);
}
void VID_ShiftPalette(byte *pal) { VID_SetPalette(pal); }
void VID_Init(byte *pal) {
    vid.conwidth = vid.width = vid.conrowbytes = vid.rowbytes = width;
    vid.conheight = vid.height = height;
    vid.maxwarpwidth = WARP_WIDTH;
    vid.maxwarpheight = WARP_HEIGHT;
    vid.aspect = 4.0f * height / (3.0f * width);
    vid.numpages = 1;
    vid.colormap = host_colormap;
    vid.fullbright = 256 - LittleLong(((int *)host_colormap)[2048]);
    int pixels = width * height;
    vid.conbuffer = vid.buffer = Hunk_AllocName(pixels, "indexed");
    d_pzbuffer = Hunk_AllocName(pixels * sizeof(short), "zbuffer");
    int size = D_SurfaceCacheForRes(width, height);
    D_InitCaches(Hunk_AllocName(size, "surfaces"), size);
    VID_SetPalette(pal);
}
void VID_Update(vrect_t *rects) {
    if (!started) return;
    packet_head('I', sizeof palette + width * height);
    if (fwrite(palette, 1, sizeof palette, stdout) != sizeof palette) exit(1);
    packet_tail(vid.buffer, width * height);
}
void VID_Shutdown(void) {}
void D_BeginDirectRect(int x, int y, byte *p, int w, int h) {}
void D_EndDirectRect(int x, int y, int w, int h) {}

// Let the engine spatialize and mix. The emulated sink consumes stereo
// sample frames on the simulation clock, wrapping at the DMA boundary.
enum { RATE = 22050, FRAMES = 16384 };
static int16_t stereo[FRAMES * 2];
static dma_t sink;
static double fraction;
qboolean SNDDMA_Init(void) {
    shm = &sink;
    sink.soundalive = sink.gamealive = true;
    sink.samplebits = 16;
    sink.speed = RATE;
    sink.channels = 2;
    sink.samples = FRAMES * 2;
    sink.submission_chunk = 1;
    sink.buffer = (byte *)stereo;
    return true;
}
int SNDDMA_GetDMAPos(void) { return sink.samplepos; }
void SNDDMA_Shutdown(void) {}
void SNDDMA_Submit(void) {}
static void consume(double elapsed) {
    fraction += RATE * elapsed;
    int count = (int)fraction;
    fraction -= count;
    while (count > 0) {
        int n = FRAMES - sink.samplepos / 2;
        if (n > count) n = count;
        packet('A', stereo + sink.samplepos, n * 4);
        sink.samplepos = (sink.samplepos + 2 * n) % (FRAMES * 2);
        count -= n;
    }
}

static char *bindings[256] = {
    ['w'] = "+forward", ['s'] = "+back", ['a'] = "+moveleft", ['d'] = "+moveright",
    [K_UPARROW] = "+forward", [K_DOWNARROW] = "+back", [K_LEFTARROW] = "+left",
    [K_RIGHTARROW] = "+right", [K_PGUP] = "+lookup", [K_PGDN] = "+lookdown",
    [K_MOUSE1] = "+attack", [K_SPACE] = "+jump", [K_SHIFT] = "+speed",
    [K_TAB] = "+showscores", [K_ENTER] = "impulse 10",
    ['1'] = "impulse 1", ['2'] = "impulse 2", ['3'] = "impulse 3", ['4'] = "impulse 4",
    ['5'] = "impulse 5", ['6'] = "impulse 6", ['7'] = "impulse 7", ['8'] = "impulse 8"
};
// Different clocks can put multiple Node ticks in one pipe read. Preserve
// transitions per key, committing at most one per simulation frame. Drop
// complete pairs only when the bounded queue fills, retaining the final state.
static byte held[256], edges[256], hold_extra[256];
static int active(void) {
    // CL_SendMove intentionally discards the first two outgoing messages.
    return cls.state == ca_connected && cls.signon == SIGNONS &&
           cl.movemessages >= 2 && key_dest == key_game;
}

static int token(char *, int);
static void command(char *line) {
    int a, b;
    if (!strcmp(line, "Q")) Sys_Quit();
    if (isDedicated) {
        // Only the host may select a validated map. Never accept console text.
        if (!strncmp(line, "N ", 2) && token(line + 2, 24))
            Cbuf_AddText(va("changelevel %s\n", line + 2));
        return;
    }
    if (!strcmp(line, "H 1") || !strcmp(line, "H 0")) {
        static int text;
        static float size, aim;
        if (line[2]=='1' && !text) {
            size = Cvar_VariableValue("viewsize");
            aim = Cvar_VariableValue("crosshair");
            Cvar_SetValue("viewsize",120);
            Cvar_SetValue("crosshair",0);
            text = 1;
        } else if (line[2]=='0' && text) {
            Cvar_SetValue("viewsize",size);
            Cvar_SetValue("crosshair",aim);
            text = 0;
        }
        return;
    }
    if (sscanf(line, "K %d %d", &a, &b) == 2) {
        if (a < 0 || a > 255 || !bindings[a]) return;
        if ((held[a] ^ (edges[a] & 1)) != !!b) {
            if (++edges[a] > 8) edges[a] -= 2;
        }
    } else if (sscanf(line, "M %d %d", &a, &b) == 2) {
        if (active() && llabs((long long)a) <= 32767 && llabs((long long)b) <= 32767) {
            dx += a;
            dy += b;
        }
    } else if (!strcmp(line, "S") || !strcmp(line, "L")) {
        taf_saved = taf_loaded = 0;
        if (active() && solo) Cmd_ExecuteString(*line == 'S' ? "save taf" : "load taf", src_command);
        byte ok = *line == 'S' ? taf_saved : taf_loaded;
        if (*line == 'L' && ok) waiting_load = 1;
        else packet(*line, &ok, 1);
    }
}
void Sys_SendKeyEvents(void) {
    static char line[64];
    static int used;
    char buf[4096];
    int n = taf_read(buf, sizeof buf);
    if (n < 0) Sys_Quit();
    for (int i = 0; i < n; i++) {
        if (buf[i] == '\n') {
            line[used] = 0;
            command(line);
            used = 0;
        } else if (used < (int)sizeof line - 1) line[used++] = buf[i];
        else Sys_Error("Oversized control line");
    }
    if (active()) {
        for (int k = 0; k < 256; k++) {
            if (hold_extra[k]) { hold_extra[k] = 0; continue; }
            if (!edges[k]) continue;
            edges[k]--;
            held[k] ^= 1;
            Key_Event(k, held[k]);
            // A local UDP server may drain two movement packets at once.
            // Cover an extra simulation step for short multiplayer clicks.
            if (!solo && held[k] && (k == K_MOUSE1 || k == K_SPACE))
                hold_extra[k] = 1;
        }
    }
}
void IN_Move(usercmd_t *move) {
    if (dx || dy) {
        V_StopPitchDrift();
        cl.viewangles[YAW] -= dx * 0.1f;
        cl.viewangles[PITCH] = fminf(80, fmaxf(-70, cl.viewangles[PITCH] + dy * 0.1f));
        dx = dy = 0;
    }
}
void IN_Init(void) {}
void IN_Commands(void) {}
void IN_Shutdown(void) {}
void IN_ClearStates(void) { dx = dy = 0; }

static int token(char *p, int limit) {
    return *p && strlen(p) <= limit &&
        strspn(p, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-") == strlen(p);
}
int main(int argc, char **argv) {
    char *mode = "solo", *map = "start", *game = "id1", *name = "player";
    char *port = "26000", *players = "8", *rules = "dm";
    int team = 1, fps = 30;
    if (!(argc & 1)) Sys_Error("Missing option value");
    for (int i = 1; i < argc; i += 2) {
        char *key = argv[i], *value = argv[i+1];
        if (!strcmp(key, "--mode")) mode = value;
        else if (!strcmp(key, "--map")) map = value;
        else if (!strcmp(key, "--game")) game = value;
        else if (!strcmp(key, "--name")) name = value;
        else if (!strcmp(key, "--rules")) rules = value;
        else if (!strcmp(key, "--team")) team = atoi(value);
        else if (!strcmp(key, "--players")) players = value;
        else if (!strcmp(key, "--port")) port = value;
        else if (!strcmp(key, "--width")) width = atoi(value);
        else if (!strcmp(key, "--height")) height = atoi(value);
        else if (!strcmp(key, "--fps")) fps = atoi(value);
        else Sys_Error("Unknown option");
    }
    solo = !strcmp(mode, "solo");
    isDedicated = !strcmp(mode, "dedicated");
    int coop = !strcmp(rules, "coop"), teams = !strcmp(rules, "team");
    if ((!solo && !isDedicated && strcmp(mode, "client")) ||
        (!coop && !teams && strcmp(rules, "dm")) || (team != 1 && team != 2) ||
        !token(name, 15) || !token(map, 31) || !token(game, 24) ||
        !token(port, 5) || atoi(port) < 1024 || atoi(port) > 65535 ||
        !token(players, 2) || atoi(players) < 2 || atoi(players) > MAX_SCOREBOARD ||
        fps < 10 || fps > 60 || width < 320 || width > 1024 || width % 8 ||
        height < 200 || height > 768) Sys_Error("Invalid bridge options");
    taf_start_io();
    char *args[12] = {"taf", "-port", port};
    int count = 3;
    if (strcmp(game, "id1")) { args[count++] = "-game"; args[count++] = game; }
    if (isDedicated) { args[count++] = "-dedicated"; args[count++] = players; }
    if (solo) args[count++] = "-noudp";
    COM_InitArgv(count, args);
    quakeparms_t parms = {0};
    parms.argc = com_argc;
    parms.argv = com_argv;
    parms.basedir = ".";
    parms.membase = arena;
    parms.memsize = sizeof arena;
    Host_Init(&parms);
    // The standalone door owns startup. Never execute an existing user cfg.
    SZ_Clear(&cmd_text);
    if (!isDedicated) {
        for (int i = 0; i < 256; i++) if (bindings[i]) Key_SetBinding(i, bindings[i]);
        Cbuf_AddText(va("name %s\ncolor %d\nlookspring 0\n", name, team == 1 ? 4 : 13));
    }
    if (isDedicated) Cbuf_AddText(va("coop %d\ndeathmatch %d\nteamplay %d\n", coop, !coop, teams));
    Cbuf_AddText(isDedicated || solo ? va("map %s\n", map) : "connect 127.0.0.1\n");
    Host_Frame(1.0f / fps);
    if ((isDedicated || solo) && !sv.active) Sys_Error("Cannot start requested map");
    started = 1;
    packet('R', NULL, 0);
    int connected = 0;
    // Separate wall-clock scheduling from simulation. A late wake followed
    // by a short interval otherwise trips Host_FilterTime's 72 Hz guard.
    // Repay short scheduling stalls at no more than twice normal speed.
    // Abandon debt beyond one second (e.g. machine suspend).
    const double elapsed = 1.0 / fps;
    double due = Sys_FloatTime(), earliest = due;
    for (;;) {
        due += elapsed;
        double now;
        double wake = due > earliest ? due : earliest;
        while ((now = Sys_FloatTime()) < wake) {
            extern void taf_wait_until(double);
            taf_wait_until(wake);
        }
        if (now - due > 1.0) due = now;
        earliest = now + elapsed * 0.5;
        if (!isDedicated) consume(elapsed);
        Host_Frame(elapsed);
        if (isDedicated) {
            static char level[25];
            if (sv.active && strncmp(level, sv.name, sizeof level - 1)) {
                strncpy(level, sv.name, sizeof level - 1);
                packet('N', level, sizeof level);
            }
            continue;
        }
        if (cls.state == ca_disconnected) Sys_Error("Lost game connection");
        int signed_on = active();
        if (!connected && signed_on) {
            packet('C', NULL, 0);
            if (waiting_load) {
                byte ok = 1;
                waiting_load = 0;
                packet('L', &ok, 1);
            }
        }
        if (signed_on && cl.viewentity >= 0 && cl.viewentity < MAX_EDICTS) {
            static int last_frags = INT_MIN;
            if (!solo && cl.scores && cl.viewentity > 0 && cl.viewentity <= cl.maxclients) {
                int32_t frags = cl.scores[cl.viewentity - 1].frags;
                if (!connected || frags != last_frags) packet('F', &frags, sizeof frags);
                last_frags = frags;
            }
            const float *pos = cl_entities[cl.viewentity].origin;
            int32_t state[15] = {pos[0] * 100, pos[1] * 100, pos[2] * 100,
                cl.viewangles[YAW] * 100, cl.viewangles[PITCH] * 100,
                cl.stats[STAT_AMMO],cl.stats[STAT_HEALTH],cl.stats[STAT_ARMOR],
                cl.stats[STAT_ACTIVEWEAPON], cl.items, cl.stats[STAT_SHELLS],
                cl.stats[STAT_NAILS], cl.stats[STAT_ROCKETS], cl.stats[STAT_CELLS], cl.intermission};
            packet('T', state, sizeof state);
        }
        connected = signed_on;
    }
}

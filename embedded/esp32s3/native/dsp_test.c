// Host-only signal tests. Inputs are synthetic impulses, ramps and repeatable noise.
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "taf_dsp.h"

enum { RATE = TAF_SAMPLE_RATE, DELAY = RATE * 3 / 10, RAMP = RATE / 200 };
_Static_assert(RATE == 48000 && TAF_AUDIO_FRAMES == 64, "check the board audio format");

static taf_dsp fx;
static int16_t audio[2 * 5 * RATE], reference[2 * RATE];
static const pedalboard all = {.enabled = {true, true, true}, .level = {5, 5, 5}};

static void noise(unsigned frames) {
    uint32_t seed = 17;
    for (unsigned i = 0; i < frames * 2; i++) {
        seed = seed * 1664525u + 1013904223u;
        audio[i] = (int16_t)((int)(seed >> 16) - 32768);
    }
    audio[0] = INT16_MIN;
    audio[1] = INT16_MAX;
}

// Canaries make an off-by-one write observable even between adjacent blocks.
static void run(unsigned frames, bool irregular) {
    const unsigned sizes[] = {1, 7, 31, 64, 3, 59, 2, 16};
    unsigned block = 0, pos = 0;
    int16_t buf[2 * TAF_AUDIO_FRAMES + 4];
    while (pos < frames) {
        unsigned n = irregular ? sizes[block++ % (sizeof sizes / sizeof *sizes)] : TAF_AUDIO_FRAMES;
        if (n > frames - pos) n = frames - pos;
        memset(buf, 0x5a, sizeof buf);
        memcpy(buf + 2, audio + 2 * pos, n * 2 * sizeof *audio);
        taf_dsp_process(&fx, buf + 2, n);
        assert(buf[0] == 0x5a5a && buf[1] == 0x5a5a);
        for (unsigned i = 2 + 2 * n; i < sizeof buf / sizeof *buf; i++)
            assert(buf[i] == 0x5a5a);
        memcpy(audio + 2 * pos, buf + 2, n * 2 * sizeof *audio);
        pos += n;
    }
}

static void dry(void) {
    noise(RATE);
    memcpy(reference, audio, sizeof reference);
    for (unsigned mode = 0; mode < 3; mode++) {
        pedalboard p = all;
        if (mode == 0) memset(p.enabled, 0, sizeof p.enabled);
        if (mode == 1) memset(p.level, 0, sizeof p.level);
        if (mode == 2) p.paused = true;
        taf_dsp_init(&fx, &p);
        run(RATE, true);
        assert(!memcmp(audio, reference, sizeof reference));
    }
}

static void boost(void) {
    pedalboard p = {.enabled = {true, false, false}};
    int last = 64;
    for (unsigned level = 1; level <= 5; level++) {
        p.level[0] = level;
        taf_dsp_init(&fx, &p);
        // Opposite polarities sweep every nonnegative PCM value.
        for (int i = 0; i <= INT16_MAX; i++) {
            audio[2*i] = (int16_t)i;
            audio[2*i+1] = (int16_t)-i;
        }
        audio[2*INT16_MAX+1] = INT16_MIN;
        run(INT16_MAX + 1u, false);
        assert(audio[0] == 0 && audio[1] == 0);
        for (int i = 1; i <= INT16_MAX; i++) {
            assert(audio[2*i] >= audio[2*i-2] && audio[2*i+1] <= audio[2*i-1]);
            assert(abs(audio[2*i] + audio[2*i+1]) <= 2);
        }
        assert(audio[2*64] > last);
        last = audio[2*64];
    }
    // +12 dB is about 3.98x at low amplitude. The knee must limit louder inputs.
    assert(last >= 249 && last <= 260);
    assert(audio[2*8192] < 32600 && audio[2*INT16_MAX] > 20000);
}

static void echo(void) {
    pedalboard p = {.enabled = {false, true, false}};
    for (unsigned channel = 0; channel < 2; channel++) {
        int last = 0;
        for (unsigned level = 1; level <= 5; level++) {
            p.level[1] = level;
            taf_dsp_init(&fx, &p);
            const unsigned frames = 3 * DELAY + 1;
            memset(audio, 0, frames * 2 * sizeof *audio);
            audio[channel] = channel ? -12000 : 12000;
            run(frames, true);
            for (unsigned i = 0; i < frames; i++) {
                assert(!audio[2*i + 1 - channel]);
                if (i && i < DELAY) assert(!audio[2*i + channel]);
            }
            int first = abs(audio[2*DELAY + channel]);
            assert(first > last);
            last = first;
            if (level == 5) {
                int second = abs(audio[4*DELAY + channel]), third = abs(audio[6*DELAY + channel]);
                assert(first > second && second > third && third > 0);
            }
        }
    }
}

static uint64_t energy(unsigned first, unsigned end) {
    uint64_t sum = 0;
    for (unsigned i = 2 * first; i < 2 * end; i++) {
        int64_t sample = audio[i];
        sum += (uint64_t)(sample * sample);
    }
    return sum;
}

static void reverb(void) {
    pedalboard p = {.enabled = {false, false, true}};
    uint64_t last = 0;
    for (unsigned level = 1; level <= 5; level++) {
        p.level[2] = level;
        taf_dsp_init(&fx, &p);
        memset(audio, 0, sizeof audio);
        audio[0] = audio[1] = 12000;
        run(level == 5 ? 5 * RATE : RATE / 2, false);
        uint64_t tail = energy(1, RATE / 2);
        assert(tail > last);
        last = tail;
    }
    assert(energy(1, RATE / 20) > 0);
    unsigned left = 0, right = 0, different = 0;
    for (unsigned i = 1; i < RATE / 2; i++) {
        left += audio[2*i] != 0;
        right += audio[2*i+1] != 0;
        different += audio[2*i] != audio[2*i+1];
    }
    assert(left > 16 && right > 16 && different > 16);
    assert(energy(9 * RATE / 2, 5 * RATE) < last / 100);
}

static void chain(void) {
    taf_dsp_init(&fx, &all);
    noise(RATE);
    run(RATE, false);
    memcpy(reference, audio, sizeof reference);
    taf_dsp_init(&fx, &all);
    noise(RATE);
    taf_dsp_process(&fx, audio, 0);
    run(RATE, true);
    assert(!memcmp(reference, audio, sizeof reference));
    // Each effect must still contribute when all three are enabled.
    for (unsigned i = 0; i < 3; i++) {
        pedalboard p = all;
        p.enabled[i] = false;
        taf_dsp_init(&fx, &p);
        noise(RATE);
        run(RATE, false);
        assert(memcmp(reference, audio, sizeof reference));
    }
}

static void controls(void) {
    pedalboard p = {.level = {5, 0, 0}};
    taf_dsp_init(&fx, &p);
    for (unsigned i = 0; i < 2 * RAMP + 1; i++) {
        audio[2*i] = 1000;
        audio[2*i+1] = -1000;
        p.enabled[0] = i < RAMP;
        p.focus = i % PEDAL_COUNT;
        // UI updates with identical audio settings must not restart the fade.
        taf_dsp_control(&fx, &p);
        taf_dsp_process(&fx, audio + 2*i, 1);
        int prev = i ? audio[2*i-2] : 1000;
        int delta = audio[2*i] - prev;
        assert(i < RAMP ? delta >= 0 : delta <= 0);
        assert(abs(delta) < 64); // no abrupt jump between the two gains
        assert(audio[2*i] == -audio[2*i+1]);
    }
    assert(abs(audio[2*(RAMP-1)] - 3981) <= 1);
    assert(audio[4*RAMP] == 1000);
}

static void discontinuity(void) {
    // The resumed stream begins with silence longer than an echo, then
    // exercises the retained controls. It must equal a fresh stream exactly.
    pedalboard p = {.enabled = {true, true, true}, .level = {2, 5, 4}};
    taf_dsp_init(&fx, &p);
    noise(RATE);
    memset(audio, 0, 2 * (DELAY + 37) * sizeof *audio);
    run(RATE, false);
    assert(energy(0, DELAY + 37) == 0);
    memcpy(reference, audio, sizeof reference);

    const unsigned histories[] = {RATE, DELAY + 217};
    for (unsigned i = 0; i < sizeof histories / sizeof *histories; i++) {
        taf_dsp_init(&fx, &all);
        taf_dsp_control(&fx, &p);
        noise(histories[i]);
        run(histories[i], true);
        taf_dsp_discontinuity(&fx);
        noise(RATE);
        memset(audio, 0, 2 * (DELAY + 37) * sizeof *audio);
        run(RATE, true);
        assert(!memcmp(audio, reference, sizeof reference));
    }
}

static void bypass(void) {
    for (unsigned mode = 0; mode < 3; mode++) {
        pedalboard p = all;
        if (mode == 0) p.paused = true;
        if (mode == 1) memset(p.enabled, 0, sizeof p.enabled);
        if (mode == 2) memset(p.level, 0, sizeof p.level);
        taf_dsp_init(&fx, &all);
        noise(RATE);
        run(RATE, false); // fill the delay lines
        taf_dsp_control(&fx, &p);
        noise(RATE);
        memcpy(reference, audio, sizeof reference);
        run(RAMP + 64, true);
        assert(!memcmp(audio + RAMP * 2, reference + RAMP * 2, 64 * 2 * sizeof *audio));
        taf_dsp_control(&fx, &all);
        memset(audio, 0, sizeof audio);
        run(RATE, true);
        assert(energy(0, RATE) == 0); // no stale tails on resume
        noise(64);
        run(64, false);
        assert(memcmp(audio, reference, 64 * 2 * sizeof *audio));
    }
}

int main(void) {
    dry();
    boost();
    echo();
    reverb();
    chain();
    controls();
    discontinuity();
    bypass();
    puts("Native stereo DSP passed dry, gain, delay, reverb, block, discontinuity and control checks.");
    return 0;
}

#include "taf_dsp.h"
#include <string.h>

_Static_assert(ATOMIC_INT_LOCK_FREE == 2, "The audio control word must be lock-free");
_Static_assert(sizeof(taf_dsp) <= 96 * 1024, "DSP exceeds internal RAM budget");

enum { BOOST, ECHO, REVERB, RAMP = TAF_SAMPLE_RATE / 200 };
static unsigned snapshot(const pedalboard *p) {
    unsigned word = 0;
    if (!p->paused) {
        for (unsigned i = 0; i < PEDAL_COUNT; i++) {
            unsigned level = p->level[i] > 5 ? 5 : p->level[i];
            if (p->enabled[i]) word |= level << (3 * i);
        }
    }
    return word;
}

void taf_dsp_control(taf_dsp *d, const pedalboard *p) {
    atomic_store_explicit(&d->requested, snapshot(p), memory_order_relaxed);
}

static void set_target(taf_dsp *d, unsigned word) {
    // Gain in 2.4 dB steps. Only the gain above unity needs a ramp.
    static const float gain[] = {1.0f, 1.318257f, 1.737801f, 2.290868f, 3.019952f, 3.981072f};
    d->applied = word;
    d->target[BOOST] = gain[word & 7] - 1.0f;
    d->target[ECHO] = (float)((word >> 3) & 7) * 0.2f;
    d->target[REVERB] = (float)((word >> 6) & 7) * 0.1f;
}

void taf_dsp_init(taf_dsp *d, const pedalboard *p) {
    memset(d, 0, sizeof *d);
    set_target(d, snapshot(p));
    atomic_init(&d->requested, d->applied);
    memcpy(d->current, d->target, sizeof d->current);
}

static void reset_room(taf_dsp *d) {
    d->room_valid = 0;
    memset(d->damp, 0, sizeof d->damp);
}

void taf_dsp_discontinuity(taf_dsp *d) {
    d->delay_valid = 0;
    reset_room(d);
}

// PCM sample units throughout. Leave space for transients above the soft
// knee. Reduce the knee width to zero as the last pedal fades to bypass.
static float limit(float x, float width) {
    float mag = x < 0 ? -x : x;
    float knee = 32768.0f - width;
    if (mag <= knee) return x;
    float excess = mag - knee;
    float out = knee + width * excess / (width + excess);
    return x < 0 ? -out : out;
}

static int16_t pcm(float x) {
    if (x >= 32767.0f) return INT16_MAX;
    if (x <= -32768.0f) return INT16_MIN;
    return (int16_t)(x < 0 ? x - 0.5f : x + 0.5f);
}

static void echo(taf_dsp *d, float *l, float *r, float mix) {
    // Never read a pre-bypass sample. Invalidate in constant time without
    // clearing a 57,600-byte history on the audio thread.
    int16_t *pair = d->delay[d->delay_pos];
    float a = 0, b = 0;
    if (d->delay_valid == TAF_ECHO_FRAMES) {
        a = pair[0];
        b = pair[1];
    } else d->delay_valid++;
    pair[0] = pcm(0.60f * *l + 0.40f * a);
    pair[1] = pcm(0.60f * *r + 0.40f * b);
    if (++d->delay_pos == TAF_ECHO_FRAMES) d->delay_pos = 0;
    *l += mix * a;
    *r += mix * b;
}

// Four independently timed reflections, followed in memory by two
// short all-pass diffusers per input. A single warm-up counter covers
// all eight circular buffers because all advance once per wet frame.
static const unsigned lengths[8] = {1499, 1723, 1999, 2111, 149, 211, 223, 307};

static inline float exchange(taf_dsp *d, unsigned line, float *buf, float in, float feed) {
    unsigned i = d->cursor[line], n = lengths[line];
    float delayed = d->room_valid >= n ? buf[i] : 0;
    float out = delayed - feed * in;
    float next = in + feed * out;
    buf[i] = next > -1e-8f && next < 1e-8f ? 0 : next;
    d->cursor[line] = i + 1 == n ? 0 : i + 1;
    return out;
}

static void reverb(taf_dsp *d, float *l, float *r, float mix) {
    float *buf = d->room + lengths[0] + lengths[1] + lengths[2] + lengths[3];
    float x = exchange(d, 4, buf, *l, 0.65f);
    x = exchange(d, 5, buf + lengths[4], x, 0.65f);
    buf += lengths[4] + lengths[5];
    float y = exchange(d, 6, buf, *r, 0.65f);
    y = exchange(d, 7, buf + lengths[6], y, 0.65f);

    // The normalized Hadamard matrix preserves energy. Each trip through
    // the room loses at least 16%, with extra high-frequency absorption.
    float a = d->damp[0], b = d->damp[1], c = d->damp[2], e = d->damp[3];
    float input[] = {
        0.5f*x + 0.42f*(a+b+c+e), 0.5f*y + 0.42f*(a-b+c-e),
        0.5f*x + 0.42f*(a+b-c-e), -0.5f*y + 0.42f*(a-b-c+e)
    };
    buf = d->room;
    for (unsigned i = 0; i < 4; i++) {
        float reflection = exchange(d, i, buf, input[i], 0);
        float filtered = 0.65f * reflection + 0.35f * d->damp[i];
        d->damp[i] = (filtered > -1e-8f && filtered < 1e-8f) ? 0 : filtered;
        buf += lengths[i];
    }
    if (d->room_valid < lengths[3]) d->room_valid++;
    *l += mix * (a + b - c - e);
    *r += mix * (a - b + c - e);
}

void taf_dsp_process(taf_dsp *d, int16_t *stereo, size_t frames) {
    unsigned requested = atomic_load_explicit(&d->requested, memory_order_relaxed);
    if (requested != d->applied) {
        set_target(d, requested);
        for (unsigned i = 0; i < PEDAL_COUNT; i++)
            d->delta[i] = (d->target[i] - d->current[i]) * (1.0f / RAMP);
        d->ramp = RAMP;
    }
    for (size_t f = 0; f < frames; f++, stereo += 2) {
        if (d->ramp) {
            if (--d->ramp) {
                for (unsigned i = 0; i < PEDAL_COUNT; i++) d->current[i] += d->delta[i];
            } else {
                memcpy(d->current, d->target, sizeof d->current);
                if (!d->current[ECHO]) d->delay_valid = 0;
                if (!d->current[REVERB]) reset_room(d);
            }
        }
        if (!d->ramp && !requested) return; // bit-exact dry, including -32768
        float boost = d->current[BOOST], delay = d->current[ECHO], room = d->current[REVERB];
        float l = (float)stereo[0], r = (float)stereo[1];
        if (boost > 0) {
            float knee = boost < 1 ? boost * 8192 : 8192;
            l = limit(l * (1 + boost), knee);
            r = limit(r * (1 + boost), knee);
        }
        if (delay > 0) echo(d, &l, &r, delay);
        if (room > 0) reverb(d, &l, &r, room);
        if (delay + room > 0) {
            float knee = delay + room < 1 ? (delay + room) * 8192 : 8192;
            l = limit(l, knee);
            r = limit(r, knee);
        }
        stereo[0] = pcm(l);
        stereo[1] = pcm(r);
    }
}

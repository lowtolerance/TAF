#include "sdkconfig.h"
#include "taf_i2s.h"
#include "taf_dsp.h"
#include <stdatomic.h>
#include <string.h>
#include "driver/gpio.h"
#include "driver/i2s_std.h"
#include "esp_attr.h"
#include "esp_err.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

enum {
    DMA_BLOCKS = 4, IO_TIMEOUT_MS = 10, STARTUP_MUTE_BLOCKS = 8,
    RAMP_FRAMES = 256, SAMPLES = 2 * TAF_AUDIO_FRAMES
};
_Static_assert(TAF_SAMPLE_RATE == 48000 && TAF_AUDIO_FRAMES == 64, "Check I2S clocks and DMA sizing");

static const char *const tag = "taf-i2s";
static i2s_chan_handle_t tx, rx;
static taf_dsp dsp;
static uint32_t slots[SAMPLES];
static int16_t stereo[SAMPLES];

// One writer per counter. ISR callbacks never log, allocate, or touch DSP.
#ifdef CONFIG_TAF_UPDATE
static atomic_uint good_blocks;
bool taf_i2s_ready(void) { return atomic_load(&good_blocks)>=750; }
#endif
static atomic_uint overruns, underruns, incomplete, restarts;
static atomic_uint peak_us, late_blocks;
static bool IRAM_ATTR rx_overflow(i2s_chan_handle_t channel, i2s_event_data_t *event, void *ctx) {
    atomic_store_explicit(&overruns, atomic_load_explicit(&overruns, memory_order_relaxed) + 1,
                          memory_order_relaxed);
    return false;
}

static bool IRAM_ATTR tx_starved(i2s_chan_handle_t channel, i2s_event_data_t *event, void *ctx) {
    // A free descriptor was discarded without receiving fresh samples.
    atomic_store_explicit(&underruns, atomic_load_explicit(&underruns, memory_order_relaxed) + 1,
                          memory_order_relaxed);
    return false;
}

void taf_i2s_report(void) {
    static unsigned reported, last_late;
    static bool first = true;
    unsigned late = atomic_load(&late_blocks);
    if (first || late != last_late) {
        ESP_LOGI(tag, "Audio compute peak=%u us, blocks over budget=%u",
                 atomic_load(&peak_us), late);
        first = false;
        last_late = late;
    }
    unsigned count = atomic_load(&restarts);
    if (reported == count) return;
    reported = count;
    ESP_LOGW(tag, "RX overrun=%u TX starvation=%u short/error=%u restarts=%u",
             atomic_load(&overruns), atomic_load(&underruns), atomic_load(&incomplete), count);
}

static void prime(void) {
    // Both channels are stopped. Overwrite the whole TX ring, including
    // whichever buffer was partially filled when the stream was lost.
    memset(slots, 0, sizeof slots);
    for (unsigned i = 0; i < DMA_BLOCKS; i++) {
        size_t loaded = 0;
        ESP_ERROR_CHECK(i2s_channel_preload_data(tx, slots, sizeof slots, &loaded));
        if (loaded != sizeof slots) ESP_ERROR_CHECK(ESP_ERR_INVALID_SIZE);
    }
    ESP_ERROR_CHECK(i2s_channel_enable(rx));
    ESP_ERROR_CHECK(i2s_channel_enable(tx));
}

#ifdef CONFIG_TAF_A2
#include "a2.h"
static atomic_bool active;
static a2_path path;
static void drive_path(void) {
    if (!path.run) ESP_ERROR_CHECK(gpio_set_level(A2_RUN, 0));
    ESP_ERROR_CHECK(gpio_set_level(A2_COIL, path.coil));
    if (path.run) ESP_ERROR_CHECK(gpio_set_level(A2_RUN, 1));
}
#endif

static void process(unsigned *gain) {
#ifdef CONFIG_TAF_A2
    bool wet = atomic_load(&active);
    a2_tick(&path, wet);
    drive_path();
#endif
    // Philips I2S carries the signed sample at the MSB, even with a
    // 24-bit converter. Extract the high word without shifting a negative.
    for (unsigned i = 0; i < SAMPLES; i++) {
        int32_t word = (int32_t)(slots[i] >> 16);
        stereo[i] = (int16_t)(word >= 32768 ? word - 65536 : word);
    }
    taf_dsp_process(&dsp, stereo, TAF_AUDIO_FRAMES);
    for (unsigned i = 0; i < SAMPLES; i += 2) {
#ifdef CONFIG_TAF_A2
        a2_frame(&path, wet);
#endif
        if (*gain < RAMP_FRAMES) ++*gain;
        for (unsigned j = i; j < i + 2; j++) {
            int32_t sample = (int32_t)stereo[j] * (int32_t)*gain / RAMP_FRAMES;
#ifdef CONFIG_TAF_A2
            sample = a2_sample(&path, sample, CONFIG_TAF_A2_TRIM);
#endif
            slots[j] = (uint32_t)sample << 16;
        }
    }
}

static void audio_task(void *arg) {
    for (;;) {
#ifdef CONFIG_TAF_UPDATE
        atomic_store(&good_blocks,0);
#endif
        unsigned mute = STARTUP_MUTE_BLOCKS, gain = 0;
        unsigned lost_rx = atomic_load(&overruns), lost_tx = atomic_load(&underruns);
        prime();
        for (;;) {
            size_t bytes = 0;
            esp_err_t err = i2s_channel_read(rx, slots, sizeof slots, &bytes, IO_TIMEOUT_MS);
            if (err != ESP_OK || bytes != sizeof slots) {
                atomic_fetch_add(&incomplete, 1);
                break;
            }
            if (mute) {
                --mute;
                memset(slots, 0, sizeof slots);
            } else {
                int64_t start = esp_timer_get_time();
                process(&gain);
                unsigned elapsed = (unsigned)(esp_timer_get_time() - start);
                if (elapsed > atomic_load_explicit(&peak_us, memory_order_relaxed))
                    atomic_store_explicit(&peak_us, elapsed, memory_order_relaxed);
                if (elapsed > 1000000u * TAF_AUDIO_FRAMES / TAF_SAMPLE_RATE)
                    atomic_fetch_add(&late_blocks, 1);
            }
            // A DMA gap invalidates the timeline. Never replay a backlog or
            // splice half a stereo frame into the following transfer.
            if (atomic_load(&overruns) != lost_rx || atomic_load(&underruns) != lost_tx) break;
            bytes = 0;
            err = i2s_channel_write(tx, slots, sizeof slots, &bytes, IO_TIMEOUT_MS);
            if (err != ESP_OK || bytes != sizeof slots) {
                atomic_fetch_add(&incomplete, 1);
                break;
            }
#ifdef CONFIG_TAF_UPDATE
            if (atomic_load(&good_blocks)<750) atomic_fetch_add(&good_blocks,1);
#endif
        }
#ifdef CONFIG_TAF_A2
        a2_reset(&path);
        drive_path();
#endif
        ESP_ERROR_CHECK(i2s_channel_disable(tx));
        ESP_ERROR_CHECK(i2s_channel_disable(rx));
        taf_dsp_discontinuity(&dsp);
        atomic_fetch_add(&restarts, 1);
        vTaskDelay(1);
    }
}

void taf_i2s_update(const pedalboard *p) {
    taf_dsp_control(&dsp, p);
#ifdef CONFIG_TAF_A2
    atomic_store(&active, !p->paused);
#endif
}

void taf_i2s_start(const pedalboard *p) {
#ifdef CONFIG_TAF_A2
    a2_reset(&path);
    atomic_store(&active, !p->paused);
    drive_path();
    gpio_config_t out = {.mode = GPIO_MODE_OUTPUT,
        .pin_bit_mask = (1ULL << A2_COIL) | (1ULL << A2_RUN)};
    ESP_ERROR_CHECK(gpio_config(&out));
    drive_path();
#endif
    taf_dsp_init(&dsp, p);
    i2s_chan_config_t channel = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_MASTER);
    channel.dma_desc_num = DMA_BLOCKS;
    channel.dma_frame_num = TAF_AUDIO_FRAMES;
    channel.auto_clear_before_cb = true;
    ESP_ERROR_CHECK(i2s_new_channel(&channel, &tx, &rx));
    const i2s_std_config_t config = {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(TAF_SAMPLE_RATE),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_32BIT, I2S_SLOT_MODE_STEREO),
        .gpio_cfg = {
            .mclk = CONFIG_TAF_I2S_MCLK, .bclk = CONFIG_TAF_I2S_BCLK, .ws = CONFIG_TAF_I2S_WS,
            .dout = CONFIG_TAF_I2S_DOUT, .din = CONFIG_TAF_I2S_DIN
        }
    };
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(tx, &config));
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(rx, &config));
    // A disconnected ADC should idle at zero rather than sample a floating input.
    ESP_ERROR_CHECK(gpio_set_pull_mode(CONFIG_TAF_I2S_DIN, GPIO_PULLDOWN_ONLY));
    const i2s_event_callbacks_t rx_events = {.on_recv_q_ovf = rx_overflow};
    const i2s_event_callbacks_t tx_events = {.on_send_q_ovf = tx_starved};
    ESP_ERROR_CHECK(i2s_channel_register_event_callback(rx, &rx_events, NULL));
    ESP_ERROR_CHECK(i2s_channel_register_event_callback(tx, &tx_events, NULL));
    ESP_LOGI(tag, "48 kHz stereo, 32-bit Philips, %u frames x %u DMA", TAF_AUDIO_FRAMES, DMA_BLOCKS);
    if (xTaskCreatePinnedToCore(audio_task, "taf-audio", 6144, NULL, configMAX_PRIORITIES - 3,
                                NULL, portNUM_PROCESSORS - 1) != pdPASS)
        ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
}

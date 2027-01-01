#include "sdkconfig.h"
#include "esp_attr.h"
#include "esp_err.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_panel_vendor.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "controls.h"
#ifdef CONFIG_TAF_A2
#include "a2.h"
#endif
#include "raster.h"

#ifdef CONFIG_TAF_STANDALONE
#include "pedalboard.h"
#include "esp_storage.h"
#ifdef CONFIG_TAF_UPDATE
#include "esp_update.h"
#endif
#include "esp_services.h"
#include "esp_timer.h"
#ifdef CONFIG_TAF_RBI
#include "esp_rbi.h"
#endif
#ifdef CONFIG_TAF_I2S
#include "taf_i2s.h"
#endif
#else
#include <stdatomic.h>
#include "driver/usb_serial_jtag.h"
#include "taf_client.h"
#ifdef CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG_ENABLED
#error "Reserve USB Serial/JTAG for TAF. Disable both primary and secondary USB consoles."
#endif
#endif

static esp_lcd_panel_handle_t panel;
static SemaphoreHandle_t done;
static DMA_ATTR uint16_t pixels[SPAN_PIXELS];
static QueueHandle_t keys;

#ifdef CONFIG_TAF_STANDALONE
// Local taps survive every intervening redraw and are consumed in order.
typedef uint8_t tap;
enum { TAP_CAPACITY = 32 };
static void enqueue(uint8_t key) {
    xQueueSend(keys, &key, 0);
}
#else
static taf_client client;
typedef struct { unsigned frame; uint8_t key; } tap;
enum { TAP_CAPACITY = 8 };
// Zero until a FULL is acknowledged, then the last acknowledged sequence + 1.
static atomic_uint visible;

static void enqueue(uint8_t key) {
    tap event = {atomic_load(&visible), key};
    if (event.frame) xQueueSend(keys, &event, 0);
}

static void send_taps(void) {
    tap event;
    for (unsigned i = 0; i < TAP_CAPACITY && xQueueReceive(keys, &event, 0); i++)
        if (event.frame == client.seq + 1u) taf_tap(&client, event.key);
}
#endif

static bool finished(esp_lcd_panel_io_handle_t io, esp_lcd_panel_io_event_data_t *event, void *ctx) {
    BaseType_t wake = pdFALSE;
    xSemaphoreGiveFromISR(done, &wake);
    return wake == pdTRUE;
}

static void draw(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    raster(pixels, cells, count);
    ESP_ERROR_CHECK(esp_lcd_panel_draw_bitmap(panel, col * GLYPH_W, row * GLYPH_H,
        (col + count) * GLYPH_W, (row + 1) * GLYPH_H, pixels));
    // Pixel transfers run asynchronously. Never reuse the span early.
    if (!xSemaphoreTake(done, pdMS_TO_TICKS(500))) ESP_ERROR_CHECK(ESP_ERR_TIMEOUT);
#ifndef CONFIG_TAF_STANDALONE
    // A full refresh can span several input scans. Send taps before ACK so
    // they still belong to the frame that was visible when they were sampled.
    if (client.synced) send_taps();
#endif
}

static void init_lcd(void) {
    done = xSemaphoreCreateBinary();
    if (!done) ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
    spi_bus_config_t bus = {
        .sclk_io_num = CONFIG_TAF_SCLK, .mosi_io_num = CONFIG_TAF_MOSI, .miso_io_num = -1,
        .quadwp_io_num = -1, .quadhd_io_num = -1, .max_transfer_sz = sizeof pixels
    };
    ESP_ERROR_CHECK(spi_bus_initialize(SPI2_HOST, &bus, SPI_DMA_CH_AUTO));
    esp_lcd_panel_io_handle_t io;
    esp_lcd_panel_io_spi_config_t spi = {
        .dc_gpio_num = CONFIG_TAF_DC, .cs_gpio_num = CONFIG_TAF_CS,
        .pclk_hz = CONFIG_TAF_SPI_MHZ * 1000000, .trans_queue_depth = 1,
        .lcd_cmd_bits = 8, .lcd_param_bits = 8, .on_color_trans_done = finished
    };
    ESP_ERROR_CHECK(esp_lcd_new_panel_io_spi(SPI2_HOST, &spi, &io));
    esp_lcd_panel_dev_config_t dev = {
        .reset_gpio_num = CONFIG_TAF_RST, .bits_per_pixel = 16,
        .data_endian = LCD_RGB_DATA_ENDIAN_LITTLE,
#ifdef CONFIG_TAF_BGR
        .rgb_ele_order = LCD_RGB_ELEMENT_ORDER_BGR
#else
        .rgb_ele_order = LCD_RGB_ELEMENT_ORDER_RGB
#endif
    };
    ESP_ERROR_CHECK(esp_lcd_new_panel_st7789(io, &dev, &panel));
    ESP_ERROR_CHECK(esp_lcd_panel_reset(panel));
    ESP_ERROR_CHECK(esp_lcd_panel_init(panel));
    ESP_ERROR_CHECK(esp_lcd_panel_swap_xy(panel, true));
#ifdef CONFIG_TAF_ROTATE
    ESP_ERROR_CHECK(esp_lcd_panel_mirror(panel, false, true));
#else
    ESP_ERROR_CHECK(esp_lcd_panel_mirror(panel, true, false));
#endif
#ifdef CONFIG_TAF_INVERT
    ESP_ERROR_CHECK(esp_lcd_panel_invert_color(panel, true));
#endif
}

static const int buttons[] = {
    CONFIG_TAF_UP, CONFIG_TAF_DOWN, CONFIG_TAF_LEFT,
    CONFIG_TAF_RIGHT, CONFIG_TAF_ENTER, CONFIG_TAF_ESCAPE, CONFIG_TAF_TAB, CONFIG_TAF_BACKTAB
};

#ifdef CONFIG_TAF_ENCODER
static unsigned encoder(void) {
    return (gpio_get_level(CONFIG_TAF_ENC_A) << 1) | gpio_get_level(CONFIG_TAF_ENC_B);
}
#endif

static void sample(void *arg) {
    controls c = {0};
#ifdef CONFIG_TAF_STANDALONE
    unsigned held = 0;
#endif
#ifdef CONFIG_TAF_A2
    controls foot = {0};
#endif
#ifdef CONFIG_TAF_ENCODER
    c.ab = encoder();
#endif
    for (;;) {
        for (unsigned i = 0; i < sizeof buttons / sizeof *buttons; i++)
            if (pressed(&c, i, !gpio_get_level(buttons[i]))) enqueue(i);
#ifdef CONFIG_TAF_ENCODER
        int turn = detent(&c, encoder());
        if (turn) enqueue(turn > 0 ? TAF_DOWN : TAF_UP);
#endif
#ifdef CONFIG_TAF_A2
        if (pressed(&foot, 0, !gpio_get_level(A2_SWITCH))) enqueue(TAF_BYPASS);
#endif
#ifdef CONFIG_TAF_STANDALONE
        // A short Next stays immediate. Hold Next while paused to open apps.
        if (!(c.held & (1u<<TAF_TAB))) held = 0;
        else if (held < pdMS_TO_TICKS(900) && ++held == pdMS_TO_TICKS(900)) enqueue(TAF_HOME);
#endif
        vTaskDelay(1);
    }
}

static uint64_t pin_bit(int pin, uint64_t taken, bool output) {
    if (pin < 0 || pin > 48 || !GPIO_IS_VALID_GPIO(pin) || (output && !GPIO_IS_VALID_OUTPUT_GPIO(pin))
        || (taken & (1ULL << pin))) ESP_ERROR_CHECK(ESP_ERR_INVALID_ARG);
    return 1ULL << pin;
}

static void init_controls(void) {
    const int spi[] = {CONFIG_TAF_DC, CONFIG_TAF_CS, CONFIG_TAF_RST, CONFIG_TAF_MOSI, CONFIG_TAF_SCLK};
    uint64_t reserved = (1ULL << 19) | (1ULL << 20); // native USB
#ifdef CONFIG_TAF_I2S
    // Reserve S3 straps, flash/PSRAM (including octal), UART0 and potential 1.8 V GPIOs.
    const int unavailable[] = {0, 3, 43, 44, 45, 46, 47, 48};
    for (unsigned i = 0; i < sizeof unavailable / sizeof *unavailable; i++)
        reserved |= 1ULL << unavailable[i];
    for (unsigned i = 26; i <= 37; i++) reserved |= 1ULL << i;
#ifdef CONFIG_TAF_A2
    reserved |= (1ULL << A2_COIL) | (1ULL << A2_RUN) | (1ULL << A2_SWITCH);
#endif
    reserved |= pin_bit(CONFIG_TAF_I2S_BCLK, reserved, true);
    reserved |= pin_bit(CONFIG_TAF_I2S_WS, reserved, true);
    reserved |= pin_bit(CONFIG_TAF_I2S_DOUT, reserved, true);
    reserved |= pin_bit(CONFIG_TAF_I2S_DIN, reserved, false);
    if (CONFIG_TAF_I2S_MCLK != -1)
        reserved |= pin_bit(CONFIG_TAF_I2S_MCLK, reserved, true);
#endif
#ifdef CONFIG_TAF_SD
    reserved |= (1ULL<<38) | (1ULL<<39) | (1ULL<<40) | (1ULL<<21);
#endif
    for (unsigned i = 0; i < sizeof spi / sizeof *spi; i++)
        reserved |= pin_bit(spi[i], reserved, true);
    gpio_config_t cfg = {.mode = GPIO_MODE_INPUT, .pull_up_en = GPIO_PULLUP_ENABLE};
    for (unsigned i = 0; i < sizeof buttons / sizeof *buttons; i++)
        cfg.pin_bit_mask |= pin_bit(buttons[i], reserved | cfg.pin_bit_mask, false);
#ifdef CONFIG_TAF_ENCODER
    cfg.pin_bit_mask |= pin_bit(CONFIG_TAF_ENC_A, reserved | cfg.pin_bit_mask, false);
    cfg.pin_bit_mask |= pin_bit(CONFIG_TAF_ENC_B, reserved | cfg.pin_bit_mask, false);
#endif
#ifdef CONFIG_TAF_A2
    cfg.pin_bit_mask |= 1ULL << A2_SWITCH;
#endif
    ESP_ERROR_CHECK(gpio_config(&cfg));
    keys = xQueueCreate(TAP_CAPACITY, sizeof(tap));
    if (!keys) ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
}

#ifndef CONFIG_TAF_STANDALONE
static void send_bytes(const uint8_t *data, size_t size) {
    // The host can unplug. A missed ACK triggers its bounded full refresh retry.
    usb_serial_jtag_write_bytes(data, size, pdMS_TO_TICKS(20));
}
#endif

#ifdef CONFIG_TAF_STANDALONE
static uint32_t panel_micros(void *context) {
    (void)context;
    return (uint32_t)esp_timer_get_time();
}

static uint32_t panel_millis(void *context) {
    (void)context;
    return (uint32_t)(esp_timer_get_time() / 1000);
}

static bool panel_input(void *context, uint32_t wait_ms, uint8_t *key) {
    (void)context;
#ifdef CONFIG_TAF_REMOTE
    if (xQueueReceive(keys,key,0)==pdTRUE) return true;
    if (taf_poll_remote(key)) return true;
#ifdef CONFIG_TAF_RBI
    if (taf_rbi_poll(key)) return true;
#endif
    if (wait_ms>20) wait_ms = 20;
#endif
    TickType_t ticks = pdMS_TO_TICKS(wait_ms);
    return xQueueReceive(keys,key,wait_ms && !ticks ? 1 : ticks) == pdTRUE;
}

#ifdef CONFIG_TAF_I2S
static bool panel_audio(void *context, unsigned command, const void *data, size_t size) {
    (void)context;
    if (command != PEDAL_UPDATE || !data || size != sizeof(pedalboard)) return false;
    taf_i2s_update(data);
    return true;
}
#endif
#endif

void app_main(void) {
    init_controls();
    init_lcd();
#ifdef CONFIG_TAF_STANDALONE
    // Keep both cell planes and app state off the FreeRTOS main task stack.
    static taf_shell shell;
#ifdef CONFIG_TAF_UPDATE
    ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel,true));
    bool trial=taf_update_boot(draw);
#endif
    const char *directory = NULL;
#ifdef CONFIG_TAF_SD
    directory = taf_mount_sd();
#endif
    taf_hal hal = {.draw=draw, .millis=panel_millis, .micros=panel_micros, .input=panel_input};
    taf_bind_nvs(&hal);
#ifdef CONFIG_TAF_I2S
    hal.audio = panel_audio;
#endif
    if (!taf_shell_start(&shell,&hal,directory))
        ESP_ERROR_CHECK(ESP_ERR_INVALID_STATE);
#ifdef CONFIG_TAF_I2S
#ifdef CONFIG_TAF_UPDATE
    if (trial) shell.pedal.paused=true;
#endif
    taf_i2s_start(&shell.pedal);
#ifdef CONFIG_TAF_UPDATE
    if (trial) {
        taf_update_confirm(draw);
        shell.pedal.paused=false;
        taf_i2s_update(&shell.pedal);
        taf_refresh(&shell.core.screen,true);
    }
#endif
#endif
#ifdef CONFIG_TAF_REMOTE
    taf_start_remote(&shell);
#endif
#else
    client.draw = draw;
    client.send = send_bytes;
    uint8_t blank[TAF_COLS * 2] = {0};
    for (unsigned row = 0; row < TAF_ROWS; row++) draw(0, row, blank, TAF_COLS);
#endif
    ESP_ERROR_CHECK(esp_lcd_panel_disp_on_off(panel, true));
    if (xTaskCreate(sample, "taf-input", 2048, NULL, 3, NULL) != pdPASS)
        ESP_ERROR_CHECK(ESP_ERR_NO_MEM);
#ifdef CONFIG_TAF_STANDALONE
    // Keep diagnostic logging off the real-time audio task.
#ifdef CONFIG_TAF_I2S
    TickType_t last_report = xTaskGetTickCount();
    const TickType_t wait = pdMS_TO_TICKS(1000);
#endif
    for (;;) {
        taf_shell_step(&shell,1000);
#ifdef CONFIG_TAF_RBI
        taf_rbi_share(&shell);
#endif
#ifdef CONFIG_TAF_I2S
        TickType_t now = xTaskGetTickCount();
        if (now - last_report >= wait) {
            taf_i2s_report();
            last_report = now;
        }
#endif
    }
#else
    usb_serial_jtag_driver_config_t usb = {.rx_buffer_size = 4096, .tx_buffer_size = 256};
    ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&usb));
    taf_resync(&client);

    uint8_t chunk[128];
    TickType_t last = xTaskGetTickCount();
    for (;;) {
        int n = usb_serial_jtag_read_bytes(chunk, sizeof chunk, 1);
        if (n > 0) {
            taf_feed(&client, chunk, n);
            atomic_store(&visible, client.synced ? client.seq + 1u : 0);
            last = xTaskGetTickCount();
        } else if (client.used && xTaskGetTickCount() - last >= pdMS_TO_TICKS(250)) {
            atomic_store(&visible, 0);
            taf_resync(&client);
        }
        send_taps();
    }
#endif
}

#include "esp_rbi.h"
#include "rbi_serve.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include <unistd.h>

static portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;
static pedalboard shared;
static bool open_controls;
static QueueHandle_t taps;
static uint32_t home, network;

void taf_rbi_share(const taf_shell *s) {
    taskENTER_CRITICAL(&lock);
    shared = s->pedal;
    // Same rule as the other radios. Pause and bypass stay with the pedal.
    open_controls = s->page == PEDAL && !s->pedal.paused;
    taskEXIT_CRITICAL(&lock);
}

static bool look(void *context, pedalboard *out) {
    (void)context;
    taskENTER_CRITICAL(&lock);
    *out = shared;
    const bool controls = open_controls;
    taskEXIT_CRITICAL(&lock);
    return controls;
}

static void press(void *context, uint8_t key) {
    (void)context;
    if (key > TAF_ENTER) return;
    key |= TAF_REMOTE;
    xQueueSend(taps, &key, 0); // Drop keys that arrive faster than the UI
}
bool taf_rbi_poll(uint8_t *key) { return taps && xQueueReceive(taps, key, 0) == pdTRUE; }

static uint32_t millis(void *context) {
    (void)context;
    return (uint32_t)(esp_timer_get_time() / 1000);
}

static int listener(void) {
    const int fd = socket(AF_INET, SOCK_STREAM, 0);
    const int on = 1;
    struct sockaddr_in address = {.sin_family = AF_INET, .sin_port = htons(RBI_PORT), .sin_addr.s_addr = home};
    if (fd < 0) return fd;
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
    if (!bind(fd, (struct sockaddr *)&address, sizeof address) && !listen(fd, 1)) return fd;
    close(fd);
    return -1;
}

static void serve(void *arg) {
    static rbi_server server;
    const rbi_host host = {.look = look, .press = press, .millis = millis};
    int fd = (int)(intptr_t)arg;
    for (;;) {
        struct sockaddr_in peer = {0};
        socklen_t size = sizeof peer;
        const int caller = accept(fd, (struct sockaddr *)&peer, &size);
        if (caller < 0) {
            // The network stack may have restarted. Listen again at a gentle pace.
            vTaskDelay(pdMS_TO_TICKS(1000));
            close(fd);
            fd = listener();
            continue;
        }
        if (!((peer.sin_addr.s_addr ^ home) & network)) {
            rbi_serve(&server, caller, &host);
            ESP_LOGI("taf-rbi", "%s caller left after %lu frames and %llu bytes, stack free %u", server.frames ? "RBI" : "Text",
                     (unsigned long)server.frames, (unsigned long long)server.bytes, (unsigned)uxTaskGetStackHighWaterMark(NULL));
        }
        close(caller);
        xQueueReset(taps);
    }
}

bool taf_rbi_start(uint32_t address, uint32_t mask) {
    if (taps) return false;
    home = address;
    network = mask;
    const int fd = listener();
    if (fd < 0) return false;
    taps = xQueueCreate(8, sizeof(uint8_t));
    if (taps && xTaskCreate(serve, "taf-rbi", 5120, (void *)(intptr_t)fd, 2, NULL) == pdPASS) return true;
    if (taps) vQueueDelete(taps);
    taps = NULL;
    close(fd);
    return false;
}

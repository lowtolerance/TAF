#include "sdkconfig.h"
#include "esp_update.h"
#include "taf_update.h"
#include "esp_ota_ops.h"
#include "esp_partition.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "driver/uart.h"
#include "driver/gpio.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

static const esp_partition_t *dest;
static esp_ota_handle_t handle;
static taf_draw display;
static void show(const char *title,const char *detail) {
    static taf_canvas v;
    for (unsigned i=0;i<TAF_ROWS;i++) taf_fill(&v,0,i,TAF_COLS,' ',7);
    taf_center(&v,3,"TAF   /   A2 FIRMWARE",0xe0);
    taf_center(&v,7,title,15);
    taf_center(&v,10,detail,11);
    for (unsigned i=0;i<TAF_ROWS;i++) display(0,i,v.cells+2*i*TAF_COLS,TAF_COLS);
}
static bool read_exact(uint8_t *buf,size_t n) {
    int64_t deadline = esp_timer_get_time()+(n==UPDATE_HEADER ? 90000000LL : 8000000LL);
    while (n && esp_timer_get_time()<deadline) {
        int got = uart_read_bytes(UART_NUM_0,buf,n,pdMS_TO_TICKS(200));
        if (got<0 || !gpio_get_level(CONFIG_TAF_ESCAPE)) return false;
        buf+=got;
        n-=(size_t)got;
    }
    return !n;
}
static bool begin(uint32_t n) {
    dest=esp_ota_get_next_update_partition(NULL);
    return dest && dest!=esp_ota_get_running_partition() && n<=dest->size &&
           esp_ota_begin(dest,n,&handle)==ESP_OK;
}
static bool append(const uint8_t *p,size_t n) { return esp_ota_write(handle,p,n)==ESP_OK; }
static void cancel(void) { esp_ota_abort(handle); }
static bool finish(const uint8_t *hash) {
    esp_app_desc_t app;
    uint8_t actual[32];
    return esp_ota_end(handle)==ESP_OK &&
        esp_ota_get_partition_description(dest,&app)==ESP_OK &&
        !strncmp(app.project_name,"taf_a2_update",sizeof app.project_name) &&
        esp_partition_get_sha256(dest,actual)==ESP_OK && !memcmp(hash,actual,sizeof actual);
}
static bool activate(void) { return esp_ota_set_boot_partition(dest)==ESP_OK; }
static void reply(const char *s) { uart_write_bytes(UART_NUM_0,s,strlen(s)); }
static void ack(void) { reply("\nTAF9 NEXT\n"); }
static void revert(void) {
    if (esp_ota_check_rollback_is_possible())
        esp_ota_mark_app_invalid_rollback_and_reboot();
    show("Rollback unavailable","Restarting");
    vTaskDelay(pdMS_TO_TICKS(1500));
    esp_restart();
}
static bool held(int pin) { return gpio_get_level(pin)==0; }

bool taf_update_boot(taf_draw draw) {
    display=draw;
    const esp_partition_t *running=esp_ota_get_running_partition();
    esp_ota_img_states_t state;
    if (esp_ota_get_state_partition(running,&state)==ESP_OK &&
        state==ESP_OTA_IMG_PENDING_VERIFY) return true;
    if (!held(CONFIG_TAF_ENTER)) return false;
    bool up=held(CONFIG_TAF_UP), down=held(CONFIG_TAF_DOWN);
    if (up==down) return false;
    for (unsigned i=0;i<50;i++) {
        if (!held(CONFIG_TAF_ENTER) || held(CONFIG_TAF_UP)!=up || held(CONFIG_TAF_DOWN)!=down)
            return false;
        vTaskDelay(pdMS_TO_TICKS(20));
    }
    if (down) {
        if (running->subtype==ESP_PARTITION_SUBTYPE_APP_FACTORY) {
            show("Already on factory image","Release keys to continue");
            while (held(CONFIG_TAF_ENTER)) vTaskDelay(pdMS_TO_TICKS(20));
            return false;
        }
        revert();
    }
    show("UART update ready","Send from Studio   Back cancels");
    if (uart_driver_install(UART_NUM_0,2048,0,0,NULL,0)!=ESP_OK) return false;
    uart_set_baudrate(UART_NUM_0,115200);
    const taf_update_io io={read_exact,begin,append,cancel,finish,activate,ack};
    bool ok=taf_install(&io);
    reply(ok ? "\nTAF9 TRIAL\n" : "\nTAF9 FAILED\n");
    uart_wait_tx_done(UART_NUM_0,pdMS_TO_TICKS(500));
    show(ok ? "Image verified" : "Update cancelled or rejected", "Release keys   Restarting");
    vTaskDelay(pdMS_TO_TICKS(1500));
    esp_restart();
    return false;
}

void taf_update_confirm(taf_draw draw) {
    display=draw;
    show("Trial boot   Checking audio","Back rolls back   30 s timeout");
    int64_t start=esp_timer_get_time();
    bool ready=false, armed=false;
    for (;;) {
        bool stable=taf_i2s_ready();
        if (stable && !ready) show("Trial boot   Audio streaming","Select keeps   Back rolls back");
        ready=stable;
        if (!stable) armed=false;
        else if (!held(CONFIG_TAF_ENTER)) armed=true;
        trial_decision d=taf_trial((uint32_t)((esp_timer_get_time()-start)/1000),
                                   stable,armed && held(CONFIG_TAF_ENTER),held(CONFIG_TAF_ESCAPE));
        if (d==TRIAL_REVERT) revert();
        if (d==TRIAL_KEEP) {
            if (esp_ota_mark_app_valid_cancel_rollback()!=ESP_OK) revert();
            show("Update confirmed","Release Select");
            while (held(CONFIG_TAF_ENTER)) vTaskDelay(pdMS_TO_TICKS(20));
            return;
        }
        vTaskDelay(pdMS_TO_TICKS(20));
    }
}

// Boots the pedal shell and RBI service on an emulated ESP32-S3 with QEMU's
// network card. There is no LCD or switch, so callers supply the keys.
#include "esp_rbi.h"
#include "esp_eth.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_netif.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <stdio.h>
#include <stdlib.h>

static void draw(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {}
static uint32_t millis(void *context) { return (uint32_t)(esp_timer_get_time() / 1000); }
static bool input(void *context, uint32_t wait, uint8_t *key) {
    if (taf_rbi_poll(key)) return true;
    vTaskDelay(pdMS_TO_TICKS(wait < 20 ? wait : 20));
    return taf_rbi_poll(key);
}
static void online(void *arg, esp_event_base_t base, int32_t id, void *data) {
    const ip_event_got_ip_t *e = data;
    const bool ok = taf_rbi_start(e->ip_info.ip.addr, 0);
    printf("RBI %s on " IPSTR "\n", ok ? "ready" : "failed", IP2STR(&e->ip_info.ip));
}

void app_main(void) {
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_config_t config = ESP_NETIF_DEFAULT_ETH();
    esp_netif_t *netif = esp_netif_new(&config);
    eth_mac_config_t mac = ETH_MAC_DEFAULT_CONFIG();
    eth_phy_config_t phy = ETH_PHY_DEFAULT_CONFIG();
    phy.autonego_timeout_ms = 100;
    esp_eth_config_t eth = ETH_DEFAULT_CONFIG(esp_eth_mac_new_openeth(&mac), esp_eth_phy_new_dp83848(&phy));
    esp_eth_handle_t link;
    ESP_ERROR_CHECK(esp_eth_driver_install(&eth, &link));
    ESP_ERROR_CHECK(esp_netif_attach(netif, esp_eth_new_netif_glue(link)));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_ETH_GOT_IP, online, NULL));
    ESP_ERROR_CHECK(esp_eth_start(link));

    static taf_shell shell;
    const taf_hal hal = {.draw = draw, .millis = millis, .input = input};
    if (!taf_shell_start(&shell, &hal, NULL)) abort();
    for (;;) {
        taf_shell_step(&shell, 1000);
        taf_rbi_share(&shell);
    }
}

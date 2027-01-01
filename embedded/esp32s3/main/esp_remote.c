#include "esp_services.h"
#include "esp_random.h"
#include "bootloader_random.h"
#include <unistd.h>
#include "esp_wifi.h"
#include "esp_internet.h"
#include "esp_netif.h"
#include "esp_event.h"
#include "nvs_flash.h"
#include "lwip/sockets.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "nimble/nimble_port.h"
#include "nimble/nimble_port_freertos.h"
#include "host/ble_hs.h"
#include "host/ble_sm.h"
#ifdef ble_sm_inject_io
#error "TAF requires NimBLE security manager passkey support"
#endif
#include "services/gap/ble_svc_gap.h"
#include "services/gatt/ble_svc_gatt.h"
#ifdef CONFIG_TAF_RBI
#include "esp_rbi.h"
#endif
#include <stdio.h>
#include <string.h>

// A single pending remote key cannot fill the local switch queue.
static QueueHandle_t remote;
static uint32_t pin;
static uint8_t addr_type;
static bool submit(const uint8_t *data,size_t size) {
    uint8_t key;
    return taf_remote_key(data,size,&key) && xQueueSend(remote,&key,0)==pdTRUE;
}
bool taf_poll_remote(uint8_t *key) {
    return remote && xQueueReceive(remote,key,0)==pdTRUE;
}
static void receive_udp(void *arg) {
    int fd = (int)(intptr_t)arg;
    for (;;) {
        uint8_t msg[2];
        int n = recv(fd,msg,sizeof msg,0);
        if (n<0) break;
        if (n==1) submit(msg,1);
    }
    close(fd);
    vTaskDelete(NULL);
}
static bool start_ap(char *label,size_t cap,taf_shell *shell) {
    if (esp_netif_init()!=ESP_OK || esp_event_loop_create_default()!=ESP_OK ||
        !esp_netif_create_default_wifi_ap()) return false;
    wifi_config_t station={0};
    bool online=taf_station(&station);
    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
    if (esp_wifi_init(&cfg)!=ESP_OK || esp_wifi_set_storage(WIFI_STORAGE_RAM)!=ESP_OK ||
        esp_wifi_set_mode(online?WIFI_MODE_APSTA:WIFI_MODE_AP)!=ESP_OK) return false;
    wifi_config_t ap = {.ap={.ssid="TAF-Panel",.max_connection=1,.authmode=WIFI_AUTH_WPA2_PSK}};
    bootloader_random_enable();
    snprintf((char *)ap.ap.password,sizeof ap.ap.password,"%08lx%08lx",
             (unsigned long)esp_random(),(unsigned long)esp_random());
    bootloader_random_disable();
    if (online && esp_wifi_set_config(WIFI_IF_STA,&station)!=ESP_OK) return false;
    if (esp_wifi_set_config(WIFI_IF_AP,&ap)!=ESP_OK || esp_wifi_start()!=ESP_OK) return false;
    int fd = socket(AF_INET,SOCK_DGRAM,IPPROTO_UDP);
    struct sockaddr_in addr = {.sin_family=AF_INET,.sin_port=htons(4765)};
    addr.sin_addr.s_addr = inet_addr("192.168.4.1");
    if (fd<0 || bind(fd,(struct sockaddr *)&addr,sizeof addr)!=0 ||
        xTaskCreate(receive_udp,"taf-udp",3072,(void *)(intptr_t)fd,2,NULL)!=pdPASS) {
        if (fd>=0) close(fd);
        esp_wifi_stop();
        return false;
    }
#ifdef CONFIG_TAF_RBI
    // The scene is optional. Losing it must not take the other controls down.
    taf_rbi_start(addr.sin_addr.s_addr,htonl(0xffffff00));
#endif
    if (online) taf_internet(shell);
    snprintf(label,cap,"TAF-Panel  %.16s",(char *)ap.ap.password);
    return true;
}

static int write_key(uint16_t conn,uint16_t attr,struct ble_gatt_access_ctxt *ctxt,void *arg) {
    (void)conn; (void)attr; (void)arg;
    uint8_t data;
    if (ctxt->op!=BLE_GATT_ACCESS_OP_WRITE_CHR || OS_MBUF_PKTLEN(ctxt->om)!=1 ||
        os_mbuf_copydata(ctxt->om,0,1,&data)!=0) return BLE_ATT_ERR_INVALID_ATTR_VALUE_LEN;
    return submit(&data,1) ? 0 : BLE_ATT_ERR_UNLIKELY;
}
static const ble_uuid128_t service = BLE_UUID128_INIT(
    0x01,0x00,0xa4,0x1b,0xc4,0x61,0x54,0x81,0x13,0x49,0x7f,0x82,0x31,0x46,0x41,0x54);
static const ble_uuid128_t control = BLE_UUID128_INIT(
    0x02,0x00,0xa4,0x1b,0xc4,0x61,0x54,0x81,0x13,0x49,0x7f,0x82,0x31,0x46,0x41,0x54);
static const struct ble_gatt_chr_def chars[] = {
    {.uuid=&control.u,.access_cb=write_key,
     .flags=BLE_GATT_CHR_F_WRITE | BLE_GATT_CHR_F_WRITE_ENC | BLE_GATT_CHR_F_WRITE_AUTHEN},
    {0}
};
static const struct ble_gatt_svc_def services[] = {
    {.type=BLE_GATT_SVC_TYPE_PRIMARY,.uuid=&service.u,.characteristics=chars},
    {0}
};
static void advertise(void);
static int gap_event(struct ble_gap_event *e,void *arg) {
    (void)arg;
    if (e->type==BLE_GAP_EVENT_CONNECT) {
        if (e->connect.status) advertise();
        else ble_gap_security_initiate(e->connect.conn_handle);
    } else if (e->type==BLE_GAP_EVENT_DISCONNECT || e->type==BLE_GAP_EVENT_ADV_COMPLETE) {
        advertise();
    } else if (e->type==BLE_GAP_EVENT_PASSKEY_ACTION && e->passkey.params.action==BLE_SM_IOACT_DISP) {
        struct ble_sm_io io = {.action=BLE_SM_IOACT_DISP,.passkey=pin};
        return ble_sm_inject_io(e->passkey.conn_handle,&io);
    }
    return 0;
}
static void advertise(void) {
    struct ble_hs_adv_fields fields = {.flags=BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP,
        .name=(uint8_t *)"TAF-Panel",.name_len=9,.name_is_complete=1};
    struct ble_gap_adv_params params = {.conn_mode=BLE_GAP_CONN_MODE_UND,.disc_mode=BLE_GAP_DISC_MODE_GEN};
    if (!ble_hs_id_infer_auto(0,&addr_type) && !ble_gap_adv_set_fields(&fields))
        ble_gap_adv_start(addr_type,NULL,BLE_HS_FOREVER,&params,gap_event,NULL);
}
static void host_task(void *arg) {
    (void)arg;
    nimble_port_run();
    nimble_port_freertos_deinit();
}
void taf_start_remote(taf_shell *s) {
    static char wifi[40],ble[40];
    s->wifi = "Wi-Fi unavailable";
    s->ble = "BLE unavailable";
    remote = xQueueCreate(1,sizeof(uint8_t));
    if (!remote || nvs_flash_init()!=ESP_OK) return;
    if (start_ap(wifi,sizeof wifi,s)) { s->wifi = wifi; s->http = taf_http; }
    if (nimble_port_init()!=ESP_OK) return;
    pin = esp_random()%1000000;
    ble_hs_cfg.sync_cb = advertise;
    ble_hs_cfg.sm_io_cap = BLE_HS_IO_DISPLAY_ONLY;
    ble_hs_cfg.sm_mitm = 1;
    ble_hs_cfg.sm_sc = 1;
    ble_svc_gap_init();
    ble_svc_gatt_init();
    if (ble_svc_gap_device_name_set("TAF-Panel") || ble_gatts_count_cfg(services) ||
        ble_gatts_add_svcs(services)) return;
    snprintf(ble,sizeof ble,"BLE pairing  %06lu",(unsigned long)pin);
    s->ble = ble;
    nimble_port_freertos_init(host_task);
}

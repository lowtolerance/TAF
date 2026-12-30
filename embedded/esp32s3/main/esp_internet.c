#include "esp_internet.h"
#include "esp_crt_bundle.h"
#include "esp_http_client.h"
#include "esp_netif.h"
#include "esp_sntp.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "nvs_flash.h"
#include "nvs.h"
#include <limits.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <strings.h>
#include <string.h>
#include <time.h>

int taf_json(const char *text,const char *path);

// Credentials live only in the optional radio profile's dedicated NVS.
bool taf_station(wifi_config_t *config) {
    if (nvs_flash_init_partition("taf_net")!=ESP_OK) return false;
    nvs_handle_t h;
    if (nvs_open_from_partition("taf_net","wifi",NVS_READONLY,&h)!=ESP_OK) return false;
    size_t n=sizeof config->sta.ssid,m=sizeof config->sta.password;
    bool ok=nvs_get_str(h,"ssid",(char *)config->sta.ssid,&n)==ESP_OK && n>1 &&
            nvs_get_str(h,"password",(char *)config->sta.password,&m)==ESP_OK && m>=9;
    nvs_close(h);
    config->sta.threshold.authmode=WIFI_AUTH_WPA2_PSK;
    return ok && esp_netif_create_default_wifi_sta()!=NULL;
}

typedef struct { unsigned slot,version; int64_t deadline; const char *spec; } job;
int taf_project(const char *,const char *,char [24][161]);
typedef struct { unsigned version; int value; bool projected; char fields[24][161]; } answer;
static taf_portable *display; // Used only by the UI owner.
static QueueHandle_t inbox[2],outbox[2];
static atomic_uint generation[2];
static TaskHandle_t worker;
static bool current(const job *j) {
    return atomic_load(&generation[j->slot])==j->version && esp_timer_get_time()<j->deadline;
}

typedef struct { const job *j; char *body; size_t used; bool json,failed; } response;
static esp_err_t receive(esp_http_client_event_t *e) {
    response *r=e->user_data;
    if (!current(r->j)) r->failed=true;
    if (e->event_id==HTTP_EVENT_ON_HEADER) {
        if (!strcasecmp(e->header_key,"Content-Type")) {
            const char *v=e->header_value;
            size_t n=strcspn(v,"; \t");
            r->json=(n==16 && !strncasecmp(v,"application/json",16)) ||
                (n>17 && !strncasecmp(v,"application/",12) && !strncasecmp(v+n-5,"+json",5));
        }
        if (!strcasecmp(e->header_key,"Content-Encoding")) r->failed=true;
    }
    if (e->event_id==HTTP_EVENT_ON_DATA && e->data_len>0) {
        size_t n=e->data_len;
        if (n>16384-r->used || memchr(e->data,0,n)) r->failed=true;
        if (!r->failed) { memcpy(r->body+r->used,e->data,n); r->used+=n; }
    }
    return r->failed ? ESP_FAIL : ESP_OK;
}

static int perform(const job *j,answer *a) {
    const char *field=strchr(j->spec,'|');
    if (!field || field-j->spec>256 || time(NULL)<1704067200) return -1;
    char url[257]={0};
    memcpy(url,j->spec,field-j->spec);
    response r={.j=j,.body=malloc(16385)};
    if (!r.body) return -1;
    esp_http_client_config_t cfg={
        .url=url,.crt_bundle_attach=esp_crt_bundle_attach,.timeout_ms=4000,
        .disable_auto_redirect=true,.event_handler=receive,.user_data=&r,
        .user_agent="TAF-Embedded/14",.transport_type=HTTP_TRANSPORT_OVER_SSL
    };
    esp_http_client_handle_t h=esp_http_client_init(&cfg);
    int result=-1;
    if (h) {
        esp_http_client_set_header(h,"Accept","application/json");
        esp_http_client_set_header(h,"Accept-Encoding","identity");
        if (esp_http_client_perform(h)==ESP_OK && current(j)) {
            int status=esp_http_client_get_status_code(h);
            if (status!=200) result=status>=100 && status<=599 ? -status-1 : -1;
            else if (r.json && !r.failed && esp_http_client_is_complete_data_received(h)) {
                r.body[r.used]=0;
                a->projected=field[1]=='@';
                result=a->projected?taf_project(r.body,field+2,a->fields):taf_json(r.body,field+1);
            }
        }
        esp_http_client_cleanup(h);
    }
    free(r.body);
    return result;
}
static void run(void *arg) {
    (void)arg;
    for (;;) {
        ulTaskNotifyTake(pdTRUE,portMAX_DELAY);
        for (unsigned i=0;i<2;i++) {
            job j;
            if (xQueueReceive(inbox[i],&j,0)!=pdTRUE || !current(&j)) continue;
            static answer a;
            memset(&a,0,sizeof a);
            a.version=j.version;
            a.value=perform(&j,&a);
            if (current(&j)) xQueueOverwrite(outbox[i],&a);
        }
    }
}
static int request(unsigned slot,const char *spec) {
    if (slot>=2) return -1;
    if (spec) {
        unsigned version=atomic_fetch_add(&generation[slot],1)+1;
        if (!*spec) return -1;
        job j={slot,version,esp_timer_get_time()+12000000,spec};
        xQueueOverwrite(inbox[slot],&j);
        xTaskNotifyGive(worker);
    } else {
        static answer a;
        if (xQueueReceive(outbox[slot],&a,0)==pdTRUE && a.version==atomic_load(&generation[slot])) {
            if (a.projected && a.value==1) memcpy(display->fields,a.fields,sizeof a.fields);
            return a.value;
        }
    }
    return INT_MIN;
}
static void reconnect(void *ctx,esp_event_base_t base,int32_t id,void *data) {
    (void)ctx; (void)base; (void)id; (void)data;
    esp_wifi_connect();
}
void taf_internet(taf_shell *shell) {
    for (int i=0;i<2;i++) {
        inbox[i]=xQueueCreate(1,sizeof(job));
        outbox[i]=xQueueCreate(1,sizeof(answer));
        if (!inbox[i] || !outbox[i]) return;
    }
    if (xTaskCreate(run,"taf-api",12288,NULL,2,&worker)!=pdPASS) return;
    esp_event_handler_register(WIFI_EVENT,WIFI_EVENT_STA_DISCONNECTED,reconnect,NULL);
    esp_sntp_setoperatingmode(SNTP_OPMODE_POLL);
    esp_sntp_setservername(0,"pool.ntp.org");
    esp_sntp_init();
    esp_wifi_connect();
    display=&shell->portable;
    shell->https=request;
}

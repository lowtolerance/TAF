#include "esp_storage.h"
#include "nvs.h"
#include "nvs_flash.h"

static bool access_blob(const char *key, void *dst, const void *src, size_t size) {
    static bool ready;
    if (!key || !*key || (!src && !dst) || !size) return false;
    if (!ready) ready = nvs_flash_init() == ESP_OK;
    nvs_handle_t handle;
    if (!ready || nvs_open("taf",src ? NVS_READWRITE : NVS_READONLY,&handle) != ESP_OK)
        return false;
    bool ok;
    if (src) {
        ok = nvs_set_blob(handle,key,src,size) == ESP_OK && nvs_commit(handle) == ESP_OK;
    } else {
        size_t actual = 0;
        ok = nvs_get_blob(handle,key,NULL,&actual) == ESP_OK && actual == size &&
             nvs_get_blob(handle,key,dst,&actual) == ESP_OK && actual == size;
    }
    nvs_close(handle);
    return ok;
}

static bool read_blob(void *ctx, const char *key, void *dst, size_t size) {
    (void)ctx;
    return access_blob(key,dst,NULL,size);
}

static bool write_blob(void *ctx, const char *key, const void *src, size_t size) {
    (void)ctx;
    return access_blob(key,NULL,src,size);
}

void taf_bind_nvs(taf_hal *hal) {
    hal->read = read_blob;
    hal->write = write_blob;
}

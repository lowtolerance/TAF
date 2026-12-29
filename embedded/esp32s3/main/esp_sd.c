#include "esp_services.h"
#include "esp_vfs_fat.h"
#include "driver/sdspi_host.h"
#include "driver/spi_master.h"
#include "sdmmc_cmd.h"

const char *taf_mount_sd(void) {
    sdmmc_host_t host = SDSPI_HOST_DEFAULT();
    host.slot = SPI3_HOST;
    spi_bus_config_t bus = {.mosi_io_num=38,.miso_io_num=39,.sclk_io_num=40,
                            .quadwp_io_num=-1,.quadhd_io_num=-1};
    if (spi_bus_initialize(SPI3_HOST,&bus,SPI_DMA_CH_AUTO)!=ESP_OK) return NULL;
    sdspi_device_config_t dev = SDSPI_DEVICE_CONFIG_DEFAULT();
    dev.host_id = SPI3_HOST;
    dev.gpio_cs = 21;
    esp_vfs_fat_sdmmc_mount_config_t cfg = {.format_if_mount_failed=false,.max_files=2};
    sdmmc_card_t *card = NULL;
    if (esp_vfs_fat_sdspi_mount("/sd",&host,&dev,&cfg,&card)==ESP_OK) return "/sd";
    spi_bus_free(SPI3_HOST);
    return NULL;
}

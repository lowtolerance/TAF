# The board's own sources, with the display, switches and Wi-Fi left out.
set(app ../../main)
idf_component_register(SRCS main.c ${app}/esp_rbi.c ${app}/rbi_serve.c ${app}/taf_rbi.c ${app}/taf_ansi.c
    ${app}/pedal_scene.c ${app}/pedalboard.c ${app}/pedal_app.c ${app}/taf_native.c ${app}/taf_core.c
    ${app}/taf_shell.c ${app}/taf_presets.c INCLUDE_DIRS . ${app}
    REQUIRES esp_eth esp_netif esp_event esp_timer lwip nvs_flash)

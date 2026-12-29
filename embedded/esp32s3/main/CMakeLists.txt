# ESP-IDF's main component already receives the driver headers. Select
# sources after Kconfig so the offline app never links the protocol parser.
if(CONFIG_TAF_STANDALONE)
    set(panel_sources "taf_native.c" "taf_core.c" "pedal_app.c" "pedalboard.c" "esp_storage.c")
    if(CONFIG_TAF_I2S)
        list(APPEND panel_sources "taf_dsp.c" "taf_i2s.c")
    endif()
else()
    set(panel_sources "taf_client.c")
endif()
idf_component_register(SRCS "main.c" ${panel_sources} INCLUDE_DIRS ".")
if(CONFIG_TAF_I2S)
    set_source_files_properties(taf_dsp.c taf_i2s.c PROPERTIES COMPILE_OPTIONS "-O2")
endif()

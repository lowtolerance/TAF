# ESP-IDF's main component already receives the driver headers. Select
# sources after Kconfig so the offline app never links the protocol parser.
if(CONFIG_TAF_STANDALONE)
    set(panel_sources "taf_native.c" "pedalboard.c")
else()
    set(panel_sources "taf_client.c")
endif()
idf_component_register(SRCS "main.c" ${panel_sources} INCLUDE_DIRS ".")

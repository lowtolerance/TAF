// Pico 2 and Nucleo-F411RE. Display and controls only, no audio codec.
#include <Arduino.h>
#include <SPI.h>
#include <EEPROM.h>
extern "C" {
#include "taf_shell.h"
#include "taf_presets.h"
#include "raster.h"
#include "controls.h"
}

#if defined(ARDUINO_ARCH_RP2040)
static const int csPin=17, dcPin=20, resetPin=21;
static const int keys[]={2,3,4,5,6,7,8,9};
#elif defined(ARDUINO_ARCH_STM32)
static const int csPin=D10, dcPin=A0, resetPin=A1;
static const int keys[]={D2,D3,D4,D5,D6,D7,D8,D9};
#else
#error Unsupported panel
#endif

static taf_shell panel;
static uint16_t pixels[SPAN_PIXELS];
static void cmd(uint8_t op) {
    digitalWrite(dcPin,LOW);
    SPI.transfer(op);
    digitalWrite(dcPin,HIGH);
}
static void word16(uint16_t v) {
    SPI.transfer(v>>8);
    SPI.transfer(v&255);
}
static void beginTransfer() {
    SPI.beginTransaction(SPISettings(20000000,MSBFIRST,SPI_MODE0));
    digitalWrite(csPin,LOW);
}
static void endTransfer() {
    digitalWrite(csPin,HIGH);
    SPI.endTransaction();
}
static void drawSpan(unsigned x,unsigned y,const uint8_t *cells,unsigned n) {
    raster(pixels,cells,n);
    beginTransfer();
    cmd(0x2a); word16(x*8); word16((x+n)*8-1);
    cmd(0x2b); word16(y*16); word16((y+1)*16-1);
    cmd(0x2c);
    for (unsigned i=0;i<n*128;i++) word16(pixels[i]);
    endTransfer();
}
static uint32_t panelClock(void *) { return millis(); }
static uint32_t microClock(void *) { return micros(); }
static bool buttons(void *,uint32_t wait,uint8_t *out) {
    static controls state={};
    static uint32_t nextAt, since;
    static bool sent;
    static unsigned pending;
    uint32_t start=millis();
    do {
        uint32_t now=millis();
        if ((int32_t)(now-nextAt)>=0) {
            nextAt=now+1;
            for (unsigned i=0;i<8;i++)
                if (pressed(&state,i,digitalRead(keys[i])==LOW)) {
                    pending |= 1u<<i;
                    if (i==TAF_TAB) { since=now; sent=false; }
                }
            if ((state.held & (1u<<TAF_TAB)) && !sent && now-since>=900) {
                sent=true;
                pending |= 1u<<TAF_HOME;
            }
        }
        for (unsigned i=0;i<=TAF_HOME;i++) if (pending & (1u<<i)) {
            pending &= ~(1u<<i);
            *out=i;
            return true;
        }
        if (!wait) break;
        delay(1);
    } while (millis()-start<wait);
    return false;
}
static bool loadPreset(void *,const char *key,void *dst,size_t n) {
    if (strcmp(key,"pedal_v1") || n!=TAF_PRESET_BYTES) return false;
    for (size_t i=0;i<n;i++) ((uint8_t *)dst)[i]=EEPROM.read(i);
    return true;
}
static bool savePreset(void *,const char *key,const void *src,size_t n) {
    if (strcmp(key,"pedal_v1") || n!=TAF_PRESET_BYTES) return false;
    for (size_t i=0;i<n;i++) EEPROM.update(i,((const uint8_t *)src)[i]);
#ifdef ARDUINO_ARCH_RP2040
    if (!EEPROM.commit()) return false;
#endif
    uint8_t check[TAF_PRESET_BYTES];
    return loadPreset(nullptr,key,check,n) && !memcmp(check,src,n);
}
void setup() {
    for (int k: keys) pinMode(k,INPUT_PULLUP);
    pinMode(csPin,OUTPUT); digitalWrite(csPin,HIGH);
    pinMode(dcPin,OUTPUT); pinMode(resetPin,OUTPUT);
#ifdef ARDUINO_ARCH_RP2040
    EEPROM.begin(256);
    SPI.setTX(19);
    SPI.setSCK(18);
#endif
    SPI.begin();
    digitalWrite(resetPin,LOW); delay(20);
    digitalWrite(resetPin,HIGH); delay(120);
    beginTransfer(); cmd(0x11); endTransfer(); delay(120);
    beginTransfer();
    cmd(0x3a); SPI.transfer(0x55);
    cmd(0x36); SPI.transfer(0x60);
    cmd(0x21); cmd(0x13);
    endTransfer();
    taf_hal h={};
    h.millis=panelClock; h.micros=microClock; h.input=buttons; h.draw=drawSpan;
    h.read=loadPreset; h.write=savePreset;
    if (taf_shell_start(&panel,&h,nullptr)) {
        beginTransfer(); cmd(0x29); endTransfer();
    }
}
void loop() { taf_shell_step(&panel,20); }

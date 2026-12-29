#include "taf_presets.h"
#include <stdio.h>
#include <string.h>

typedef struct { uint8_t bytes[TAF_PRESET_BYTES]; } record;
static uint16_t checksum(const uint8_t *b) {
    unsigned crc = 0xffff;
    for (unsigned i=0;i<10;i++) {
        crc ^= b[i] << 8;
        for (unsigned j=0;j<8;j++)
            crc = (crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0);
    }
    return (uint16_t)crc;
}
static record encode(const pedalboard *p, uint16_t seq) {
    record r = {{'T','P',1,seq,seq>>8,0,0,0,0,0,0,0}};
    for (unsigned i=0;i<PEDAL_COUNT;i++) {
        r.bytes[5+i] = p->level[i];
        if (p->enabled[i]) r.bytes[8] |= 1u << i;
    }
    uint16_t sum = checksum(r.bytes);
    r.bytes[10] = sum;
    r.bytes[11] = sum >> 8;
    return r;
}
static bool valid(const record *r) {
    const uint8_t *b = r->bytes;
    return b[0]=='T' && b[1]=='P' && b[2]==1 && b[5]<=5 && b[6]<=5 &&
           b[7]<=5 && b[8]<8 && !b[9] && checksum(b)==(b[10] | b[11]<<8);
}
static void apply(pedalboard *p, const record *r) {
    for (unsigned i=0;i<PEDAL_COUNT;i++) {
        p->level[i] = r->bytes[5+i];
        p->enabled[i] = (r->bytes[8] & (1u<<i)) != 0;
    }
}
bool taf_save_preset(const taf_hal *h, const pedalboard *p) {
    if (!h || !h->write || !p) return false;
    record r = encode(p,0);
    return valid(&r) && h->write(h->context,"pedal_v1",&r,sizeof r);
}
bool taf_load_preset(const taf_hal *h, pedalboard *p) {
    record r;
    if (!h || !h->read || !p || !h->read(h->context,"pedal_v1",&r,sizeof r) || !valid(&r))
        return false;
    apply(p,&r);
    return true;
}

#ifdef ARDUINO
// Controls-only Arduino targets have no mounted filesystem.
bool taf_export_preset(const char *dir,const pedalboard *p) { (void)dir; (void)p; return false; }
bool taf_import_preset(const char *dir,pedalboard *p) { (void)dir; (void)p; return false; }
#else
// Two short FAT filenames. A failed save leaves the newest good copy intact.
static bool transfer(const char *dir, int slot, record *r, bool write) {
    char name[512];
    if (!dir || !*dir) return false;
    int n = snprintf(name,sizeof name,"%s/TAFPED%d.BIN",dir,slot);
    if (n<0 || (size_t)n>=sizeof name) return false;
    FILE *f = fopen(name,write ? "wb" : "rb");
    if (!f) return false;
    bool ok = write ? fwrite(r,sizeof *r,1,f)==1 :
        fread(r,sizeof *r,1,f)==1 && fgetc(f)==EOF && !ferror(f) && valid(r);
    return fclose(f)==0 && ok;
}
static uint16_t sequence(record r) { return r.bytes[3] | r.bytes[4]<<8; }
static int latest(const char *dir, record *r) {
    record other;
    bool first = transfer(dir,0,r,false);
    if (transfer(dir,1,&other,false) &&
        (!first || (uint16_t)(sequence(other)-sequence(*r)) < 32768)) {
        *r = other;
        return 1;
    }
    return first ? 0 : -1;
}
bool taf_export_preset(const char *dir, const pedalboard *p) {
    if (!p) return false;
    record old, check;
    int slot = latest(dir,&old);
    record r = encode(p,slot<0 ? 0 : sequence(old)+1);
    int next = slot==0 ? 1 : 0;
    return valid(&r) && transfer(dir,next,&r,true) && transfer(dir,next,&check,false)
        && !memcmp(&check,&r,sizeof r);
}
bool taf_import_preset(const char *dir, pedalboard *p) {
    record r;
    if (!p || latest(dir,&r)<0) return false;
    apply(p,&r);
    return true;
}
#endif

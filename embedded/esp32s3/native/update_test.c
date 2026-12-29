#include "taf_update.h"
#include <assert.h>
#include <stdio.h>

static uint8_t packet[UPDATE_HEADER+1025];
static unsigned cursor,received,acks,abort_count,activated;
static bool refuse_write,refuse_verify,refuse_begin;
static size_t available;
static bool receive(uint8_t *p,size_t n) {
    if (cursor+n>available) return false;
    memcpy(p,packet+cursor,n);
    cursor+=n;
    return true;
}
static bool begin(uint32_t n) { assert(n==1025); return !refuse_begin; }
static bool append(const uint8_t *p,size_t n) {
    assert(!memcmp(p,packet+UPDATE_HEADER+received,n));
    received+=n;
    return !refuse_write;
}
static void cancel(void) { abort_count++; }
static bool verify(const uint8_t *digest) {
    assert(received==1025 && acks==3 && !memcmp(digest,packet+8,32));
    return !refuse_verify;
}
static bool activate(void) { activated++; return true; }
static void ack(void) { acks++; }
static bool attempt(size_t n) {
    const taf_update_io io={receive,begin,append,cancel,verify,activate,ack};
    available=n;
    cursor=received=acks=abort_count=activated=0;
    return taf_install(&io);
}
int main(void) {
    memcpy(packet,"TAF9",4);
    packet[4]=1;
    packet[5]=4;
    for (unsigned i=8;i<sizeof packet;i++) packet[i]=(uint8_t)i;
    for (unsigned n=0;n<sizeof packet;n++) {
        assert(!attempt(n) && !activated);
        assert(abort_count==(n>=UPDATE_HEADER));
    }
    assert(attempt(sizeof packet) && activated==1);
    packet[7]=1;
    assert(!attempt(sizeof packet) && !activated);
    packet[7]=0;
    refuse_begin=true;
    assert(!attempt(sizeof packet) && !activated);
    refuse_begin=false;
    refuse_write=true;
    assert(!attempt(sizeof packet) && abort_count==1 && !activated);
    refuse_write=false;
    refuse_verify=true;
    assert(!attempt(sizeof packet) && !activated);
    assert(taf_trial(29999,true,true,false)==TRIAL_KEEP);
    assert(taf_trial(30000,true,true,false)==TRIAL_REVERT);
    assert(taf_trial(1,true,true,true)==TRIAL_REVERT);
    assert(taf_trial(20000,false,true,false)==TRIAL_WAIT);
    assert(taf_trial(2000,true,false,false)==TRIAL_WAIT);
    puts("A2 update passed all truncation points, write and verification failure, trial and rollback decisions");
}

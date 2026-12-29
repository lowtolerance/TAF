#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "taf_client.h"
#include "controls.h"
#include "raster.h"

static uint8_t display[TAF_BYTES], packet[TAF_BYTES + TAF_OVERHEAD], reply[TAF_OVERHEAD + 1];
static unsigned writes, painted, replies;

static void draw(unsigned col, unsigned row, const uint8_t *cells, unsigned count) {
    assert(count && col + count <= TAF_COLS && row < TAF_ROWS);
    memcpy(display + 2 * (row * TAF_COLS + col), cells, 2 * count);
    writes++;
    painted += count;
}

static void capture(const uint8_t *data, size_t n) {
    assert(n == TAF_OVERHEAD + (size_t)(data[3] == TAF_KEY));
    assert(data[0] == 'T' && data[1] == 'F' && data[2] == 1);
    assert(data[6] == n - TAF_OVERHEAD && data[7] == 0);
    assert(taf_crc(data, n - 2) == (data[n - 2] | (data[n - 1] << 8)));
    memcpy(reply, data, n);
    replies++;
}

static taf_client client = {.draw = draw, .send = capture};

static size_t frame(unsigned type, unsigned seq, const uint8_t *payload, size_t len) {
    uint8_t header[] = {'T','F',1,type,seq,seq >> 8,len,len >> 8};
    memcpy(packet, header, sizeof header);
    memcpy(packet + 8, payload, len);
    uint16_t crc = taf_crc(packet, 8 + len);
    packet[8 + len] = (uint8_t)crc;
    packet[9 + len] = (uint8_t)(crc >> 8);
    return len + TAF_OVERHEAD;
}

static void reset(void) {
    uint8_t all[TAF_BYTES];
    memset(all, 0x72, sizeof all);
    size_t n = frame(TAF_FULL, 65535, all, sizeof all);
    painted = writes = replies = 0;
    taf_feed(&client, packet, n - 1);
    assert(!writes && !replies);
    taf_feed(&client, packet + n - 1, 1);
    assert(replies == 1 && reply[3] == TAF_ACK && reply[4] == 255 && reply[5] == 255);
    assert(writes == TAF_ROWS && painted == TAF_CELLS);
    assert(!memcmp(display, all, sizeof all) && !memcmp(client.grid, all, sizeof all));
    painted = writes = replies = 0;
}

static void reject(const uint8_t *payload, size_t len) {
    reset();
    taf_feed(&client, packet, frame(TAF_DELTA, 0, payload, len));
    assert(!client.synced && !writes && !memcmp(display, client.grid, TAF_BYTES));
    assert(replies == 1 && reply[3] == TAF_RESYNC);
}

static void decoder(void) {
    const uint8_t delta[] = {39,0,2,0,'A',0x5e,'B',0x22, 0x57,2,1,0,'C',0xc1};
    assert(taf_crc((const uint8_t *)"123456789", 9) == 0x29b1);
    taf_tap(&client, TAF_UP);
    assert(!replies);
    taf_feed(&client, packet, frame(TAF_DELTA, 0, delta, sizeof delta));
    assert(!writes && reply[3] == TAF_RESYNC);
    reset();
    taf_feed(&client, packet, frame(TAF_DELTA, 0, delta, sizeof delta));
    assert(replies == 1 && reply[3] == TAF_ACK && !reply[4] && !reply[5]);
    assert(painted == 3 && writes == 3);
    assert(display[78] == 'A' && display[80] == 'B' && display[1198] == 'C');
    assert(!memcmp(display, client.grid, TAF_BYTES));
    for (unsigned i = 0; i < 8; i++) {
        taf_tap(&client, i);
        assert(reply[3] == TAF_KEY && reply[8] == i);
    }
    taf_tap(&client, 8);
    assert(replies == 9);
    taf_feed(&client, packet, sizeof delta + TAF_OVERHEAD); // stale sequence
    assert(!client.synced && replies == 10 && reply[3] == TAF_RESYNC && painted == 3);

    reject(delta, 0);
    reject(delta, sizeof delta - 1);
    reject((uint8_t[]){1,0,0,0}, 4);
    reject((uint8_t[]){0,0,1,0,'A',1, 0,0,1,0,'B',2}, 12);
    reject((uint8_t[]){0x57,2,2,0,1,2,3,4}, 8);
    reject((uint8_t[]){0,0,0xff,0xff}, 4);

    reset();
    size_t n = frame(TAF_DELTA, 0, delta, sizeof delta);
    packet[n - 1] ^= 1;
    taf_feed(&client, packet, n);
    assert(!writes && reply[3] == TAF_RESYNC);
    taf_feed(&client, (uint8_t[]){'T','F',1,1,8,8,255,255}, 8);
    assert(!client.used && replies == 2);
    taf_feed(&client, (const uint8_t *)"noiseT", 6);
    reset();
    taf_feed(&client, packet, 29); // a disconnected writer leaves a partial full frame
    taf_feed(&client, packet, TAF_BYTES + TAF_OVERHEAD);
    assert(client.synced && replies == 2 && reply[3] == TAF_ACK && painted == TAF_CELLS);
    taf_resync(&client);
    assert(!client.used && !client.synced && reply[3] == TAF_RESYNC);
}

static void controls_test(void) {
    controls c = {0};
    for (unsigned key = 0; key < 8; key++) {
        for (unsigned i = 0; i < 50; i++) assert(pressed(&c, key, true) == (i == 7));
        assert(!pressed(&c, key, false) && !pressed(&c, key, true));
        for (unsigned i = 0; i < 8; i++) assert(!pressed(&c, key, false));
        for (unsigned i = 0; i < 8; i++) assert(pressed(&c, key, true) == (i == 7));
    }
    assert(!detent(&c, 1) && !detent(&c, 3) && !detent(&c, 2) && detent(&c, 0) == 1);
    assert(!detent(&c, 2) && !detent(&c, 3) && !detent(&c, 1) && detent(&c, 0) == -1);
    assert(!detent(&c, 1) && !detent(&c, 2) && !c.steps);
}

static void raster_test(void) {
    const uint8_t cells[] = {0xdb, 0xc2, ' ', 0x93, 0xdd, 0x4f};
    uint16_t pixels[3 * 8 * 16];
    raster(pixels, cells, 3);
    for (unsigned i = 0; i < 16; i++) {
        for (unsigned x = 0; x < 8; x++) {
            assert(pixels[i * 24 + x] == taf_palette[2]);
            assert(pixels[i * 24 + 8 + x] == taf_palette[9]);
            assert(pixels[i * 24 + 16 + x] == taf_palette[x < 4 ? 15 : 4]);
        }
    }
}

int main(void) {
    decoder();
    controls_test();
    raster_test();
    puts("TAF ESP32-S3 protocol, raster, controls passed");
    return 0;
}

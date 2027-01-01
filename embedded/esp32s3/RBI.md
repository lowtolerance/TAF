# Sending RBI from the board

RBI (render by instruction) lets a board drive a full-motion picture it never holds. The firmware sends tiles, maps, sprites, shapes and tones. [Relay's experimental client](https://github.com/lowtolerance/Relay/tree/experimental/rbi) keeps the artwork and draws each frame. Terminals without RBI get the same app as text cells.

This is the sender and a desktop demo. **No firmware profile opens a network port with it yet**, and it has not run on a physical board.

## Try it on a computer

From the repository root, with Node and a C11 compiler, run `npm run rbi`. In Relay choose **Raw TCP**, **127.0.0.1**, port **4766** and **TAF Auto**. Use the arrows, Enter and Esc. Connect any other raw TCP terminal to see the text version. Pass another port with `npm run rbi -- 5000`. The demo accepts one caller from this computer only.

## Use it in an app

`main/taf_rbi.h` is the whole interface. `main/pedal_scene.c` is a complete example. Keep one zeroed `taf_rbi` in static storage per connection.

1. Call `taf_rbi_open` with `rbi_profile` and two hooks, one that writes bytes in order and one that takes keys. The write hook may block to slow the app down.
2. Pass received bytes to `taf_rbi_feed` and call `taf_rbi_tick` at least every 50 ms. The state settles on LIVE or TEXT.
3. In LIVE, call `taf_rbi_begin`, make any edits, draw the list, then call `taf_rbi_commit`. When `taf_rbi_fresh` is true the client has nothing, so send all artwork again. This also happens after the client asks to recover.
4. In TEXT, run the ordinary cell view through `taf_ansi_span`.

Repeat the whole drawing list every frame. Only the numbers that changed are sent. An argument outside the profile's limits ends the scene and falls back to text, because a client would reject that frame.

## RBI Micro

`embedded/rbi.mjs` defines the profile and writes `main/rbi_profile.h`. Run it after changing the profile.

| Resource | Limit |
| --- | --- |
| Picture | 320×240 |
| Tiles | 256, 8×8 with 4 colors |
| Maps | 2 pages of 64×32 |
| Sprites | 16 |
| Operations per frame | 24 |
| Sound | 4 voices, square or triangle |

Packets are sent without compression, which RBI allows. The sender uses no heap. In a 32-bit Arm build it takes about 8 KB of code and 6.6 KB of RAM per connection. An Xtensa build will differ.

## Check it

Clone [RBI](https://github.com/lowtolerance/RBI) next to this checkout, or set `TAF_RBI_ROOT`, and run `npm run check:rbi`. It compares 600 random frames with the reference encoder byte for byte, draws them with the reference engine, covers negotiation and recovery, and plays the demo over TCP. Set `TAF_RELAY_ROOT` to a checkout of Relay's `experimental/rbi` branch to draw every frame with its bounded engine too.

In the demo the setup message is 1,375 bytes and the first frame 12,301. After that a typical packet is 40 bytes, or 81 bytes on average with terminal framing and control changes. At 60 frames per second that is about 40 kbit/s.

Raw TCP has no password or encryption. Keep it on loopback or a private access point.

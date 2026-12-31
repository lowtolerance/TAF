# Render by instruction, draft

An experiment, December 2026. Not part of the TAF package, and no TAF runtime code uses it.

The client holds one small 2D and sound engine that knows nothing about any console or game. The server translates each game into the engine's terms and sends only what changed. NES, Game Boy and Game Boy Color games run on it, and so does Highball, a TAF game with soft lighting.

## What the engine knows

- **Tiles:** a store of 8x8 tiles, a lookup table for bank switching, and maps of tiles with palettes.
- **Bands:** a map shown through a range of lines at any scroll position. A split screen is two bands. A band can start partway across, for a window over the background.
- **Sprites:** flips, tall sprites, hiding behind the background, and a limit per line.
- **Pictures and shapes:** wrapped and sliding layers, stamps, lines, discs, glows, beams and washes.
- **Marks:** points in the drawing list where memory changes partway down the screen.
- **Patches:** exact pixels, sent when the general rules miss something.
- **Voices:** waveform and noise voices with timed changes, mixed through a loudness curve, in mono or stereo. Waveforms can be replaced while running.

The drawing list and all memory carry over from frame to frame. An unchanged frame is a few bytes.

## Results

Binary packets, picture and sound for the consoles, picture only for Highball. The modem column simulates 48,000 bits a second, a typical 56k connection, dialed directly.

| Game | Bytes a frame | KB a second | Added wait on the modem |
| --- | ---: | ---: | --- |
| Nova, level 1 script, 60 fps | 23.7 | 1.4 | over 50 ms on 2.5% of frames, 325 ms at worst |
| Thwaite, 60 fps | 39.7 | 2.4 | over 50 ms on 6.2%, 156 ms at worst |
| Tobu Tobu Girl Deluxe, Game Boy Color, 60 fps | 30.5 | 1.8 | over 50 ms on 15.3%, 443 ms at worst |
| Eight other Game Boy games, 60 fps | 6.5 to 15.3 | 0.4 to 0.9 | over 50 ms on 0.3 to 2.1% |
| Highball, 15 fps | 276 | 4.1 | under 84 ms for 95% of frames |
| Highball, 30 fps | 212 | 6.4 | does not fit, falls seconds behind |

- Every pixel matches the emulator in 58,500 frames of nine Game Boy and four NES games. Few frames need a patch.
- Sound has the same loudness and pitch, but is not sample exact. Timing is rounded to about 9 microseconds, so noise follows a different random pattern.
- About 50 of Highball's 85,654 pixels differ per frame, 10 of them by more than one shade. Its artwork is sent once, about 475 KB as base64 including the street.

The console translators are in TAF-Retro on `experimental/nes-stream`, under `experiments/general-stream`, because they build on GPL emulator code. The engine here was written separately and contains none of it.

## Files

- `engine.mjs`: the client. `encoder.mjs`: the server's packet writer. `wire.mjs`: number coding and the operation list.
- `canvas.mjs`: drawing operations, taken from Highball's painter.
- `engine.test.mjs`: run with `node --test`. No game files needed.
- `tools/`: the Highball measurements. Save the Highball page as `hb.html`, run `patch-highball.py`, `record-highball.mjs` (needs Playwright), then `check-highball.mjs`. No game artwork is in this repository.

## Before this could be a protocol

- The Game Boy needed four additions here, all general: partial bands, color 0 per palette, replaceable waveforms and stereo. The next console may need more. FM sound, sample playback and rotating layers are known gaps.
- The client limits packet size but not work. It needs limits on sizes, counts and ranges before it meets a network.
- Packets build on earlier ones. A late joiner needs a full copy of the engine's memory first. That is not written.
- Large artwork should arrive in pieces as the camera nears it.
- Real modems, real networks and button lag have not been measured.

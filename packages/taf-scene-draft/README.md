# Render by instruction, draft

An experiment, December 2026. Not part of the TAF package, and no TAF runtime code uses it.

The client holds one small 2D and sound engine that knows nothing about any console or game. The server translates each game into the engine's terms and sends only what changed. Two very different games run on it: Nova the Squirrel on the NES, and Highball, a TAF game with soft lighting.

## What the engine knows

- **Tiles:** a store of 8x8 tiles, a lookup table for bank switching, and maps of tiles with palettes.
- **Bands:** a map shown through a range of lines at any scroll position. A split screen is two bands.
- **Sprites:** flips, tall sprites, hiding behind the background, and a limit per line.
- **Pictures and shapes:** wrapped and sliding layers, stamps, lines, discs, glows, beams and washes.
- **Marks:** points in the drawing list where memory changes partway down the screen.
- **Patches:** exact pixels, sent when the general rules miss something.
- **Voices:** waveform and noise voices with timed changes, mixed through a loudness curve.

The drawing list and all memory carry over from frame to frame. An unchanged frame is a few bytes.

## Results

Binary packets, picture and sound for the NES, picture only for Highball. The modem column simulates 48,000 bits a second, a typical 56k connection, dialed directly.

| Game | Bytes a frame | KB a second | Added wait on the modem |
| --- | ---: | ---: | --- |
| Nova, level 1 script, 60 fps | 23.7 | 1.4 | over 50 ms on 2.5% of frames, 325 ms at worst |
| Thwaite, 60 fps | 39.7 | 2.4 | over 50 ms on 6.2%, 156 ms at worst |
| Highball, 15 fps | 276 | 4.1 | under 84 ms for 95% of frames |
| Highball, 30 fps | 212 | 6.4 | does not fit, falls seconds behind |

- Every NES pixel matches the emulator in 14,500 frames of four games. Between 2 and 90 frames per run needed a patch.
- NES sound has the same loudness and pitch, but is not sample exact. Timing is rounded to 9 microseconds, so noise follows a different random pattern.
- About 50 of Highball's 85,654 pixels differ per frame, 10 of them by more than one shade. Its artwork is sent once, about 475 KB as base64 including the street.

The NES translator is in TAF-Retro on `experimental/nes-stream`, because it builds on GPL emulator code. The engine here was written separately and contains none of it.

## Files

- `engine.mjs`: the client. `encoder.mjs`: the server's packet writer. `wire.mjs`: number coding and the operation list.
- `canvas.mjs`: drawing operations, taken from Highball's painter.
- `engine.test.mjs`: run with `node --test`. No game files needed.
- `tools/`: the Highball measurements. Save the Highball page as `hb.html`, run `patch-highball.py`, `record-highball.mjs` (needs Playwright), then `check-highball.mjs`. No game artwork is in this repository.

## Before this could be a protocol

- Only the NES and Highball have been tried. Other consoles should need only a server translator, but that is not proven. FM sound and sample playback would need new voice types.
- The client limits packet size but not work. It needs limits on sizes, counts and ranges before it meets a network.
- Packets build on earlier ones. A late joiner needs a full copy of the engine's memory first. That is not written.
- Large artwork should arrive in pieces as the camera nears it.
- Real modems, real networks and button lag have not been measured.

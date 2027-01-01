# Render by instruction, draft

An experiment, December 2026. Not part of the TAF package, and no TAF runtime code uses it.

The client holds one small 2D and sound engine that knows nothing about any console or game. The server translates each game into the engine's terms and sends only what changed. NES, Game Boy, Game Boy Color, Game Boy Advance, Genesis, SNES and DOS software runs on it, and so does Highball, a TAF game with soft lighting.

## What the engine knows

- **Tiles:** a store of 8x8 tiles, a lookup table for bank switching, and maps of tiles with palettes.
- **Bands:** a map shown through a range of lines at any scroll position. A split screen is two bands. A band can start partway across, for a window over the background.
- **Sprites:** flips, tall sprites, hiding behind the background, and a limit per line.
- **Pictures and shapes:** wrapped and sliding layers, stamps, lines, discs, glows, beams and washes.
- **Layers:** see-through maps in any order, with front tiles that can go on top. Sprites up to 64x64.
- **Tables:** one number a line for scroll, windows, colors and turning.
- **Turning and blending:** maps that rotate and scale, two pictures added or subtracted, and 16 brightness levels.
- **Painted surfaces:** pictures the program draws itself, changed by copies, boxes and new pixels. They can scroll, wrap like video memory, stretch and turn.
- **Covering:** each pixel remembers what it covered, for blending by sixteenths. Fades toward white or black.
- **Marks:** points in the drawing list where memory changes partway down the screen.
- **Redrawn tiles:** new artwork as its difference from the tile it replaces.
- **Columns:** a layer whose eight-pixel columns scroll separately.
- **Patches:** exact pixels, sent when the general rules miss something.
- **Voices:** waveform and noise voices with timed changes, mixed through a loudness curve, in mono or stereo. Waveforms can be replaced while running.
- **Recordings and FM:** packed sounds sent once in pieces, eight-tap echo, and FM voices with up to four operators, four waveforms, tremolo and vibrato.
- **Sound stream:** ready-made sound in compressed pieces. The host supplies the decoder.

The drawing list and all memory carry over from frame to frame. An unchanged frame is a few bytes.

## Results

Binary packets, picture and sound for the consoles, picture only for Highball. The modem column simulates 48,000 bits a second, a typical 56k connection, dialed directly.

| Game | Bytes a frame | KB a second | Added wait on the modem |
| --- | ---: | ---: | --- |
| Thwaite, 60 fps | 39.7 | 2.4 | over 50 ms on 6.2%, 156 ms at worst |
| Tobu Tobu Girl Deluxe, Game Boy Color, 60 fps | 30.5 | 1.8 | over 50 ms on 15.3%, 443 ms at worst |
| Eight other Game Boy games, 60 fps | 6.5 to 15.3 | 0.4 to 0.9 | over 50 ms on 0.3 to 2.1% |
| Dragon's Castle and Miniplanets, Genesis, 60 fps | 28.0 and 37.5 | 1.7 and 2.3 | over 50 ms on 4.2% and 10.6%, 457 ms at worst |
| Six Game Boy Advance games, 60 fps | 12.4 to 57.5 | 0.7 to 3.4 | over 50 ms on 0.5 to 23.7%, 2.2 s at worst |
| Attack on Voxelburg, a 3D GBA game, 60 fps | 424 | 25 | does not fit |
| Betrayed Alliance, a DOS adventure, 70 fps | 25.9 | 1.8 | over 50 ms on 10.6%, 1.4 s at worst |
| DOS games that scroll, 60 to 70 fps | 94 to 255 | 5.6 to 18 | does not fit |
| Minecraft remake and Celeste Classic on PlayStation, 30 fps games in 60 fps packets | 68 and 97 | 4.1 and 5.8 | over 50 ms on 51% and 88%, 1.7 s at worst |
| n00bDEMO on PlayStation, 3D logos, 60 fps | 38 | 2.3 | over 50 ms on 34%, 1.8 s at worst, after 3 s of loading |
| n00bDEMO, lit room and shaded model, 60 fps | 549 and 662 | 33 and 40 | does not fit |
| Walking over a 3D floor on PlayStation, 60 fps | 46 | 2.8 | under 50 ms |
| Highball, 15 fps | 276 | 4.1 | under 84 ms for 95% of frames |
| Highball, 30 fps | 212 | 6.4 | does not fit, falls seconds behind |

- Every pixel matches the emulator in 136,028 frames: nine Game Boy, seven Game Boy Advance, two NES and two Genesis games, six DOS programs, and 39 SNES test programs. Since then five complete SNES games and nine Super FX programs have matched too.
- PlayStation adds 27,460 frames from two homebrew games and 43 demos and test programs, also without a wrong pixel.
- Saturn adds 26,696 frames from 75 free samples, picture only, also without a wrong pixel. It needed `stack.mjs` (layers that cross at any pixel, and floors whose scale comes from a list) and `stretch.mjs` (pictures stretched between four corners). Its translator is in TAF-Retro under `experiments/saturn-stream`.
- Sound has the same loudness and pitch, but is not sample exact. Typical differences are 0.1 to 1.9 dB by console, and 2.6 to 5 dB for compressed streams.
- About 50 of Highball's 85,654 pixels differ per frame, 10 of them by more than one shade. Its artwork is sent once, about 475 KB as base64 including the street.

The console translators are in TAF-Retro on `experimental/nes-stream`, under `experiments/general-stream`, `experiments/dos-stream` and `experiments/psx-stream`, because they build on GPL emulator code. The engine here was written separately and contains none of it. For triangles, its rules for which pixel is inside and how colors round were checked against those emulators' source and output.

## Files

- `engine.mjs`, `layers.mjs`, `player.mjs`: the client. `encoder.mjs`: the server's packet writer. `wire.mjs`: number coding and the operation list.
- `paint.mjs`: painted surfaces, both halves. `repaint` finds the cheapest way from one picture to the next. `follow` does the same for separate things moving on a plain background.
- `shapes.mjs`: triangles, boxes and lines drawn into a painted surface, and their coding, both halves. Given 3D points and lamps, it sends the camera and the lamps instead of every corner and color.
- `canvas.mjs`: drawing operations, taken from Highball's painter.
- `engine.test.mjs`, `layers.test.mjs`, `paint.test.mjs`, `shapes.test.mjs`: run with `node --test`. No game files needed.
- `tools/`: the Highball measurements. Save the Highball page as `hb.html`, run `patch-highball.py`, `record-highball.mjs` (needs Playwright), then `check-highball.mjs`. No game artwork is in this repository.

## Before this could be a protocol

- Each new kind of console has needed additions here, all general. Known gaps are 512-pixel and interlaced modes, shadow and highlight, and looping FM envelopes.
- Games that work out every pixel themselves, such as 3D on the GBA and layered DOS games, need broadband. 3D fits a modem only when the server can see the points and the camera, as on PlayStation.
- The client limits packet size but not work. It needs limits on sizes, counts and ranges before it meets a network.
- Packets build on earlier ones. A late joiner needs a full copy of the engine's memory first. That is not written.
- Large artwork should arrive in pieces as the camera nears it.
- Real modems, real networks and button lag have not been measured.

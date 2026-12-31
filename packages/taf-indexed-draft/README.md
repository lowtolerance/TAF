# IDX2 draft and C decoder

Experimental. Not part of the TAF package, and no TAF runtime code uses it.

A small C99 decoder for IDX1 terminal frames, plus a draft that extends the idea to other sizes and
color depths. The only library dependency is zlib. MIT licensed, as the rest of the repository.

IDX1 sends a 320x200, 256-color picture as changes from the previous one, with a motion offset per
16x16 tile. It is lossless. The terminal keeps the last image and applies each update.

## Files

- `src/idx.c`, `src/idx.h`: the decoder. `idx1_frame` reads IDX1. `idx2_frame` reads the draft.
- `src/idx2enc.c`: a reference encoder for the draft.
- `SPEC.md`: the draft format. IDX1 is specified in [taf-indexed](../taf-indexed/README.md).
- `test/`, `tools/`: tests, benchmark and scene generator. No game data is included. The scene
  generator and DOOM captures need your own copy of Freedoom.

`make test` needs Node 22 or newer to create IDX1 streams with the TAF encoder. Run it, then `make` for the benchmark tool.

## Using the decoder

    idx_ctx c;
    idx_init(&c, 0);
    if (idx1_frame(&c, zlib_bytes, length) == IDX_OK) idx_rgba(&c, rgba);

The caller strips the terminal framing and base64. A rejected frame leaves the picture unchanged.
On `IDX_ESEQ`, ignore frames until a key arrives.

## Results

Average KB per update after the first frame, on the wire. Base64 is included for everything except
Sixel, which does not need it. Framing headers are left out. Lossless unless noted.

| Scene | IDX1 pinned in Nightline | IDX1 current, motion on | Draft | JPEG XL, changed area | JPEG XL, lossy | Sixel |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| DOOM, playing, 320x200 | 23.6 | 21.9 | 21.6 | 22.2 | 26.3 | 55 |
| DOOM, turning, 320x200 | 30.9 | 28.7 | 28.6 | 34.1 | 28.7 | 67 |
| Scrolling, 320x240 | n/a | n/a | 14.4 | 49.6 | 40.0 | 106 |
| Scrolling, 640x480 | n/a | n/a | 27.4 | 230.4 | 164.4 | 429 |
| Truecolor with moving light, 640x480 | n/a | n/a | 262.1 | 522.9 | 113.9 | n/a |

DOOM is Freedoom E1M1 in the TAF-DOOM engine at 17.5 frames a second. The scrolling scenes are
synthetic: a two-layer side-scroller with eight moving blocks, built from Freedoom floor textures.
"JPEG XL, changed area" sends only the rectangle that changed, which SyncTERM can already place.
JPEG XL is libjxl 0.13 at effort 1 (lossless) or distance 1, effort 3 (lossy). Sixel resends colors
only when the palette changes and rounds them to percentages. IDX figures use zlib level 1.

### Against terminals' own update commands

The table above compares IDX with simple image updates. Kitty and SyncTERM can do better by combining
their existing commands: partial updates, transparent pixels or masks, and rectangle copies. These
encoders try several combinations and keep the smallest for each frame. Average KB on the wire:

| Scene | IDX2 draft | Kitty commands | SyncTERM, JPEG XL effort 1 | SyncTERM, effort 4 |
| --- | ---: | ---: | ---: | ---: |
| DOOM, playing | 21.8 | 20.8 | 21.7 | 19.0 |
| DOOM, turning | 28.7 | 28.5 | 32.8 | 28.4 |
| DOOM, standing still | 0.7 | 0.8 | 1.4 | 1.1 |
| Scrolling, 320x240 | 14.5 | 18.5 | 28.4 | 23.4 |
| Scrolling, 640x480 | 27.5 | 36.2 | 49.2 | 40.4 |
| Palette cycling, 320x240 | 0.2 | 20.0 | 36.2 | 30.6 |
| Whole-screen fade, 320x200 | 0.9 | 32.9 | 55.8 | 42.5 |

The graphics engine from Kitty 0.51.1 replayed every Kitty frame exactly. The SyncTERM commands follow
its published CTerm spec (inline blobs need revision 1.329) and were replayed on a model screen, not in
SyncTERM. IDX2 and Kitty use zlib level 1. At level 6, IDX2 takes about 18.6 KB for DOOM while playing.
The palette and scrolling scenes are synthetic. Motion offsets came from the IDX2 encoder in all cases.

What this shows:

- IDX is not smaller for first-person 3D. Existing commands match or beat it.
- For 2D scrolling it is 21 to 24% smaller than Kitty's commands and 32 to 49% smaller than SyncTERM's.
- Palette effects are nearly free in IDX and expensive everywhere else.
- Each IDX frame is one message, with a much simpler sender than either combination.
- Truecolor with changing light is a poor fit. Lossy JPEG XL is less than half the size.
- RGB565 came out larger than RGB24 on the same scene (81 KB against 62 KB). It is probably not worth keeping.

On one ARM64 server core the C decoder took 0.2 ms for a DOOM frame, and lossless JPEG XL took 1.0 ms.

## Limits of these tests

Everything ran offline. No terminal, network or real game at 640x480 was involved. The draft has had
no outside review, and TAF does not implement it.

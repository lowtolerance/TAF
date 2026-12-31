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

What this shows:

- Scrolling 2D at a fixed palette is where motion offsets win clearly.
- In first-person 3D, IDX and a JPEG XL changed-area update are about the same size.
- Truecolor with changing light is a poor fit. Lossy JPEG XL is less than half the size.
- RGB565 came out larger than RGB24 on the same scene (81 KB against 62 KB). It is probably not worth keeping.

On one ARM64 server core the C decoder took 0.2 ms for a DOOM frame, and lossless JPEG XL took 1.0 ms.

## Limits of these tests

Everything ran offline. No terminal, network or real game at 640x480 was involved. The draft has had
no outside review, and TAF does not implement it.

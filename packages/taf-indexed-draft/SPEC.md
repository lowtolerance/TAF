# IDX2 draft: indexed and direct-color frames at any size

Experimental draft, December 2026. Nothing here is registered or shipped. IDX1 is unchanged.
One frame is one complete RFC 1950 zlib stream with no trailing bytes. Integers are little-endian.
The carrier (Kitty-style APC, a SyncTERM blob verb, a WebSocket) is separate.

## Header, 10 bytes

| Offset | Field |
| --- | --- |
| 0 | 0x82. IDX1 frames start with 0 to 29, so the two never collide |
| 1 | Flags. 1 = key, 2 = palette, 4 = pixels. Other bits are invalid |
| 2 | Sequence. A key may use any value. A delta must be the last accepted value plus one, modulo 256 |
| 3 | Format. 0 = 8-bit indexed, 1 = RGB565, 2 = RGB24 |
| 4, 6 | Width and height, u16, nonzero. A delta must match its reference |
| 8 | Tile size as a power of two, 3 to 6 (8 to 64 pixels). May change per frame |
| 9 | Zero |

## Palette (flag 2, format 0 only)

First index, count minus one, then R,G,B triples. The range must end at or before 255.
A key starts from an all-black palette and an indexed key must carry flag 2. Deltas keep other entries.

## Pixels (flag 4, required on a key)

1. One mode byte per tile, left to right, top to bottom. Edge tiles are cropped to the image.
2. For each tile with mode 1 or 2, in the same order: signed 16-bit dx, dy.
3. Residuals for tiles with mode 2 or 3.

| Mode | Meaning |
| --- | --- |
| 0 | Copy the same position from the previous image |
| 1 | Copy from (x+dx, y+dy) in the previous image |
| 2 | As mode 1, then apply a residual |
| 3 | No reference. The only mode allowed on a key |

A source rectangle must lie inside the previous image, or the whole frame is rejected.
All references read the previous image, never the one being built.

Residual pixels follow image rows from top to bottom. Within a row, skip tiles in modes 0 and 1.
Formats 1 and 2 store three planes: all first components, then all second, then all third.

- Format 0, mode 3: the index itself.
- Format 0, mode 2, prediction p: r=0 gives p, 1 <= r <= p gives r-1, r > p gives r (the IDX1 rule).
- Formats 1 and 2: the prediction is the reference pixel in mode 2. In mode 3 it is the pixel to the
  left in the same tile, else the pixel above in the same tile, else zero.
- Format 1: components are 5, 6 and 5-bit values, added modulo 32, 64 and 32. Higher bits must be zero.
- Format 2: stored values are R-G, G, B-G of the difference, modulo 256.

## Receiver rules

Check width x height against a limit before allocating. The inflated size after the header is at most
770 + 5 x tiles + width x height x bytes per pixel. Decode to a second buffer and swap only when the
whole frame is valid. A rejected frame changes nothing. After a sequence error, wait for a key.

There is no fixed key interval. On an ordered, reliable link only a lost reference needs one.

## Differences from IDX1

IDX1 is fixed at 320x200 with 256 colors, uses linear offsets for 16-pixel tiles, stores vectors and
residuals for unchanged tiles, resends whole palettes and requires a key at least every 30 frames.

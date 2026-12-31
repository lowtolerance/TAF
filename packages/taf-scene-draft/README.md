# Render by instruction, draft

An experiment, December 2026. Not part of the TAF package, and no TAF runtime code uses it.

A server sends artwork once, then each frame as a short list of drawing operations: move the camera, copy a layer, stamp a sprite, add a glow. The client draws the frame itself. Operations that match the previous frame cost almost nothing.

## Result with Highball

Highball is a side-scrolling platformer with layered scenery and soft lighting, 379x226 in full color. A bot played the first level. These are average KB per frame at 15 frames a second over the busy part, base64 included.

| Method | KB |
| --- | ---: |
| TAF to Kitty, whole pictures | 60.4 |
| IDX2 draft, full color | 60.6 |
| TAF to Kitty, changes only (`experimental/kitty-frames`) | 56.2 |
| IDX2 draft, reduced to 256 colors | 24.5 |
| Render by instruction | 0.44 |

Artwork is a further 432 KB, once. At 60 frames a second the instructions average 0.21 KB a frame over the whole recording. About 19 of 85,654 pixels differ per frame, nearly all by one shade, because positions are rounded to 1/64 pixel. The bot got stuck partway, so this is one level of evidence.

Pixel methods do poorly here because moving lamp light changes nearly every pixel by a shade.

## Files

- `scene.mjs`: `SceneEncoder` turns a list of operations into a packet. `SceneClient` turns packets and artwork into RGB565 pixels.
- `canvas.mjs`: the drawing operations, taken from Highball's own painter.
- `scene.test.mjs`: run with `node --test`. Uses a generated scene.
- `tools/`: how the Highball numbers were made. Save the Highball page as `hb.html`, run `patch-highball.py`, then `record-highball.mjs` (needs Playwright), then `check-highball.mjs`. No game code or artwork is in this repository.

## Before this could be a protocol

- `ground` and `world` still hold Highball's own texture rule, horizon line and window glass colors. They need general forms.
- `poly` is not encoded. Large artwork should arrive in pieces as the camera nears it.
- The client trusts its input. It needs limits on sizes, counts and asset numbers before it meets a network.
- Packets depend on earlier ones, so a late joiner needs a fresh start. That is not written.

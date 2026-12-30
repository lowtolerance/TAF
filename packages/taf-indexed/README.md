# TAF Indexed — IDX1

Experimental 1.7 · interoperability profile 1 · Relay Native reference receiver

IDX1 describes an opaque 320×200 indexed surface with a private 256-entry RGB palette. The frame codec is independent of the carrier. This profile preserves the existing Relay f=1001 extension to Kitty graphics framing. Generic Kitty support does not imply IDX1 support. No registration of 1001 is claimed.

## Negotiation and framing

Use ordered reliable octets. ESC means 1B, ST means ESC followed by backslash. Probe with ESC [ > q (spaces here separate tokens). Parse a complete XTVERSION DCS reply. Relay with graphics enabled answers ESC P > | TAF Relay Native IDX1 ST with literal spaces between words. Require a standalone IDX1 token. On timeout, negative response or a text-only preference, continue with negotiated ordinary graphics or ANSI. Never send frame data speculatively. The helper advertised() takes a complete reply, not arbitrary screen text.

Encode one frame as one RFC 1950 zlib stream, then standard padded base64. Split at multiples of four into chunks of at most 4096 characters. Each chunk is an ASCII APC terminated with ST. Example first header, in JS escape syntax:

    \x1b_Ga=T,i=1,C=1,f=1001,o=z,s=320,v=200,c=80,r=25,q=2,m=1;<data>\x1b\\

Continuations use only q=2,m=1 or q=2,m=0 after ESC _ G and before the semicolon. Set m=0 on the final or only chunk. Do not interleave chunks. The nonzero image ID i identifies a reference within one terminal session. For portability use 1–65535. c and r are positive cell dimensions fitting at the cursor. C=1 preserves cursor position. q=2 suppresses replies. Treat dimensions as pixels only for s and v.

SSH shell channels must preserve octets. Use Telnet application bytes after processing IAC negotiation. The wire alphabet contains no FF or newlines. For WebSocket use binary messages and concatenate payloads in order. Message boundaries have no decoding significance. No newline, pipe delimiter or transport-specific length belongs to the protocol.

## Inflated frame grammar

All sizes in bytes. No trailing compressed or inflated data. Bound compressed input (recommended 128 KiB), chunk count and incomplete assemblies. Reject output above 65,290 bytes before allocation beyond that limit.

| Sequence byte | Following fields |
| --- | --- |
| 0 | 768 palette bytes, then 64,000 pixel indices |
| 1 through 29 | flags byte, then selected fields in order |

Palette entries are R,G,B triples from index 0 through 255. Indices run left to right, top to bottom without padding. A key replaces all state. A delta must equal the last accepted sequence plus one for this ID. Bit 0 supplies a full replacement palette. Bit 1 supplies 520 vector bytes then 64,000 residual bytes. Other bits are invalid. Unspecified planes persist. Flags 0 advances sequence without changing the image. After 29 send a key. Earlier keys are valid.

Read 260 signed little-endian int16 displacements in tile row order (20 across, 13 down). Tiles are 16×16 except the final eight-row band. Residuals follow full image scan order, not tile order. At destination linear index i, displacement −32768 copies residual byte r literally. Otherwise read p from the immutable prior index plane at i+d. Reject the entire frame if any such address falls outside 0…63999. Offsets are linear, including across scanline boundaries.

- r = 0 copies p.
- 1 ≤ r ≤ p yields r − 1.
- r > p yields r.

For example, with p=4, residuals 0,1,4,5 decode to 4,0,3,5. Unchanged tiles still occupy space before compression. A flags-zero delta at sequence 1 inflates to hex 01 00.

Validate before atomically replacing the visible image and its reference. Reject bad input without advancing. Delete, clear, reset, resize, ordinary image replacement or disconnect retires the affected state. Recover with sequence zero. Quiet mode has no delivery ACK. A skipped delta can cause rejection until the next key. Never drop a queued predecessor while retaining dependent frames.

## Sender API

Node 22+, no runtime dependencies. Copy this directory independently. Use one Encoder per session and image. After capability confirmation:

    import {Encoder} from './index.mjs'
    const encoder = new Encoder({id:1,cols:80,rows:25})
    const candidate = encoder.prepare(rgb768, indices64000)
    stream.write(candidate.wire)
    candidate.commit()

Commit once after ordered enqueue, even if write returns false for backpressure. Wait for drain before sending further data. Discard unsent candidates without committing. Call reset() on reference loss. Pass {key:true} to force recovery or {offsets:[]} to force raw tiles for a changed delta. Placement changes require a fresh encoder. The sender searches a small set of linear offsets by exact pixel matches. Search strategy is not normative.

## Reference implementation

The companion Relay Native source contains src/indexed.hpp (codec), src/terminal.cpp (APC, negotiation, image lifecycle), tests/indexed.cpp (independent vectors) and tests/transports.mjs (interoperability). See IDX1-TESTS.md. This profile reserves no new formats for truecolor, sprite caching or layers.

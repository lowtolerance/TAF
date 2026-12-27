# Terminal fonts and APC (1.6)

Give a SyncTERM caller custom characters for tiles, icons or a board theme.
The app still draws ordinary text, so every other client shows the original
CP437 character. This is opt-in and host-only.

## Try it

From SyncTERM, connect to a shell and run
`taf start app.js --profile ansi --syncterm-font my.f16`. Use a raw CP437 font
of 2048 (8×8), 3584 (8×14) or 4096 (8×16) bytes that matches the current cell
height. TAF does not include one. Check the license of any font you distribute.

## In a host

```js
import {createSyncTermFont} from '@lowtolerance/taf/transport/syncterm-font';
import {patchFont} from '@lowtolerance/taf/term/font';

const tiles = patchFont(boardFont, {'≡': [
  '........', '........', '........', '########',
  '#......#', '#......#', '########', '#..##..#',
  '#..##..#', '#......#', '#......#', '########',
  '........', '........', '........', '........',
]});
const font = await createSyncTermFont(session, {granted:true, fonts:tiles});
try { await runApp(session, app); }
finally { font.dispose(); }
```

`patchFont` copies the font. It accepts only characters with their own CP437
position. A replacement affects that character everywhere on the screen, so
choose ones the interface does not otherwise use. Keep a meaningful original
for callers without the font.

Only use this on an identified SyncTERM connection. `active` is true after the
terminal reports the selection. A denied, plain, silent or unsupported session
keeps its font. Raw and binary transfers get the caller's font back, and the
custom one returns afterward. Dispose before closing the session.

## Upload and cache

The default sends the font inline (`DCS CTerm:Font`, CTerm 1.213+) on each
connection and stores nothing. `cache:true` permits a persistent file in
SyncTERM's cache for this BBS and loads it with `C;SetFont`. A matching
checksum avoids another upload. CTerm documents that `SetFont` may fill a slot
other than its argument. An unconfirmed selection falls back to inline upload.
A slot that already holds another font could still be mistaken for a success,
so leave the cache off if anything else on the board loads fonts.

## Shared APC layer

`TerminalSession` frames terminal replies once per connection. SyncTERM audio
and fonts attach to it. Complete APC, DCS and OSC strings that no protocol
claims are dropped, so a stray reply cannot type into an app. Escape and Alt
keep their timing unless a protocol is waiting. Pastes, raw transfers, plain
sessions and custom decoders bypass it. One reply may hold 4096 bytes.

Use `syncterm(body)` or `apc(body)` from `@lowtolerance/taf/term/apc` to build a
command. Both reject anything outside printable ASCII. Never give an app or
caller-supplied text a route to them.

## Verification

Run `node --test test/apc.test.js test/syncterm-font.test.js`. These use a
model of the documented commands. Physical SyncTERM versions still need testing.
See the [CTerm reference](https://syncterm.bbsdev.net/cterm.html).

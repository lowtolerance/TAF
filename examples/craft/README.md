# TAF-Craft · Sunspire

Explore a seeded world, mine materials, craft blocks and build with other
callers. Use Node 24 at the root of the experimental Craft checkout.

## First expedition

```sh
npm run craft -- --save sunspire.sqlite --player Finch
```

Press **F** to mine the crystal straight ahead. Press **I**, then **1** to
combine it with one stone for four sand. Close the bag with **I**, select
sand with **6** and press **E** to build against the exposed stone. For a
cave expedition, turn around and walk between the two crystal beacons. Jump
to climb the steps on your way out. On seed 1701, follow +X from spawn to
reach the Dunes. Follow −X for the Crags and the Grove.

| Input | Action |
| --- | --- |
| W / S, A / D | Walk forward / back, strafe left / right |
| Arrow keys | Turn and look vertically |
| Space | Jump |
| F / E | Mine / place on the face under the reticle |
| 1–7 | Stone, earth, moss, wood, leaf, sand, crystal |
| I | Open / close inventory, with recipe keys 1–4 |
| T | Cycle tiers up to the active host grant |
| H | Pause your controls for help or resume |
| Q / Escape | Leave the world |

Each player starts with four stone, earth, moss and wood. Each stack holds
999. A successful mine adds one block. Placement consumes one. An exclamation
mark beside a recipe means you lack ingredients or room in the output stack.

| Bag key | Ingredients | Result |
| --- | --- | --- |
| 1 | 1 stone + 1 crystal | 4 sand |
| 2 | 2 leaf + 1 earth | 2 moss |
| 3 | 2 sand + 1 earth | 2 stone |
| 4 | 2 moss + 1 leaf | 2 wood |

## Local multiplayer

```sh
npm run craft -- --listen 2323 --save sunspire.sqlite
```

Connect up to eight Telnet clients to **127.0.0.1** on port **2323**.
Enter a unique name of 1–12 letters, digits, underscores or hyphens.
Names are case-insensitive and select saved profiles. This plaintext demo
trusts local users and has no authentication. Keep it on loopback and use a
separate save from any real BBS. Use **Q** before stopping the host to save
your final position. The text demo negotiates terminal capabilities per
connection. Hosts that grant graphics can mix pixel and text callers in
the same room. Look for a name and @ or a small suit over visible players.

Omit `--save` for a temporary world. Reopen a save with the same seed
(default 1701) and generator version. One running host owns a save. A stale
writer fails if another process changed it. SQLite stores each successful
edit or recipe together with that player's inventory and position in one
transaction. Disconnect also saves position. After a crash, movement since
the last commit can be lost. An obstructed return point sends you back to
the shelf or open air above it. A mined hole is saved as air. Rebuilding
the original terrain removes that override.

## Presentation

The default local mode uses ANSI 16 and UTF-8 glyphs from the CP437
repertoire. Classic BBS transports use CP437 bytes. Try these local modes.

```sh
npm run craft
npm run craft -- --tier indexed256
npm run craft -- --tier truecolor --seed 42
npm run craft -- --tier detect
```

On a compatible terminal use `--tier kitty` or `--tier sixel --cell 8x16`
with the actual cell dimensions. For the TAF development preview install
dev dependencies and run `npm run craft:web`. A cell-only preview stays
in text tiers. Minimum grid 32×10, recommended 80×25. The bitmap HUD is
part of the image. Plain text includes recipe costs and stack counts.

## Embedding in a TAF host

```js
import {runApp} from '@lowtolerance/taf/runtime';
import craft from './app.js';
import {createRoom} from './room.js';
import {openStore} from './store.js';

const store=openStore('sunspire.sqlite',1701);
const room=createRoom({store});
function play(session,account) {
  return runApp(session,ui=>craft(ui,{
    room,id:account.id,name:account.handle,graphics:session.bitmapReady,
  }));
}
// Call store.close() after the last session finishes at host shutdown.
```

Pass a stable authenticated ID (1–64 ASCII letters, digits, dots, underscores
or hyphens) and a display name. A second active session for an ID is rejected.
Share one room in a single process. Each caller owns a viewport and a 30 Hz
simulation with up to 15 scheduled frames per second. Peers wake idle views
through each caller's own simulation clock. Pausing a menu affects only that
caller. Without a room, each invocation creates an isolated game.

See [the engine guide](../../docs/voxel.md). Run the focused checks with
`node --test "test/voxel*.test.js" "test/craft*.test.js"`.

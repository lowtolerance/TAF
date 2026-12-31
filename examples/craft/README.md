# TAF-Craft · Sunspire

Explore a seeded world, build with other callers and survive the night. Use Node 24 at the root of the experimental Craft checkout.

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
| I | Open / close inventory, with recipe keys 1–5 |
| X / R | Strike the creature in focus / eat one ration |
| Enter | Respawn after falling in battle or running out of health |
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
| 5 | 2 leaf | 1 ration |

## Surviving the night

A new world starts in daylight. Try a night expedition without creating a
save with `npm run craft -- --phase night`. The other starting phases are
`dawn`, `day` and `dusk`. A saved clock takes precedence. Each cycle lasts ten
minutes of occupied room time. Dawn lasts one minute, day four, dusk one and
night four. The clock and creatures keep moving while you read help or craft.
An incoming hit closes the panel.

- **Motes** are the winged creatures near the opening crystal. They flee
  when approached and drop one ration if you take one down.
- **Briars** have thorny silhouettes and hunt at night. Stay within five
  blocks of spawn or put a wall between you and a Briar to avoid its bite.
  Bites cost two HP, at most once every two seconds per player. Briars
  take two strikes to defeat, yield two rations and disperse at dawn.
- **Combat** works within four blocks. Aim for the body until the top bar
  shows the creature and its HP. Press X to strike. Wait 0.4 seconds between
  hits. Other callers cannot be attacked.
- **Supplies** start at ten health, ten food and two rations. Every 45 seconds
  you spend one food. At zero food you lose one HP every ten seconds. R
  restores up to four food and three HP. Carry up to 99 rations.
- **Falls** can cost health. Use the stairs and build short drops. At zero
  HP press Enter to return to Sunspire with your stock and rations intact.
  Logging out and back in preserves the need to respawn.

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
transaction. Vitals and world time are saved on these commits, on changes to health or
food and on disconnect. After a crash, movement and time since the last commit
can be lost. Wildlife is repopulated when a host reopens a world.
Opening a V6 save upgrades it to V7 in one transaction, retaining edits,
inventory and positions. Keep a copy first if you plan to return to V6. An obstructed return point sends you back to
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

The standalone preview can use an explicitly granted web pixel region.
A board still opts in per caller. The example reuses terrain samples while
the camera is still. Pass `reuseTerrain:false` to the app to retrace on each
render. Other callers can opt in as described in the [voxel guide](../../docs/voxel.md).

The room stages each recipe and checks that the store accepted the profile.
A refused or ignored SQLite update cannot award the result. Reconnect with
the same stable account ID to recover the last committed inventory.


## Embedding in a TAF host

Create one board per world in a single host process. Route all callers to
that board and await each game before resuming its caller's menu.

```js
import {runApp} from '@lowtolerance/taf/runtime';
import {createCraftBoard} from './board.js';
import {openStore} from './store.js';

const store=openStore('sunspire.sqlite',1701);
const board=createCraftBoard({store,capacity:8});
function play(session,account) {
  return runApp(session,ui=>board.play(ui,{
    id:account.id,name:account.handle,graphics:session.bitmapReady,
  }));
}
```

Inside an existing TAF app, use `await ui.push(child=>board.play(child,account))`
with the same host-supplied fields. Map authenticated accounts to stable,
case-sensitive string IDs of 1–64 ASCII letters, digits, dots, underscores
or hyphens. Display names are filtered to 12 characters and default to Guest.
The host controls each caller's capabilities. ANSI 16 works without a bitmap.
Graphics requires both `graphics:true` and a live session grant.

The board admits eight players by default. Handle admission errors by
`error.code` and let other errors reach the host's normal failure handling.

| Code | Meaning |
| --- | --- |
| `CRAFT_ID` | Missing or invalid account ID |
| `CRAFT_DUPLICATE` | Account already playing |
| `CRAFT_FULL` | All slots occupied |
| `CRAFT_CLOSED` | Board shut down |

`board.online` tracks current players. Quitting or disconnecting releases
the player's slot. At shutdown stop admitting callers, wait for games to
finish, then call `board.close()`. It returns false while busy. Once idle
it closes the store once, rejects future games and returns true. Omit
`store` to keep the world in memory only.

The shared room owns a 5 Hz clock while occupied. For deterministic tests
pass `automatic:false` to `createCraftBoard` and call `board.room.advance()`
once per 200 ms of simulation. Keep direct room access inside trusted host
code. Each caller owns a viewport and a 30 Hz simulation with up to 15
scheduled frames per second. Pausing a menu affects only that caller.

See [the engine guide](../../docs/voxel.md). Run the focused checks with
`node --test "test/voxel*.test.js" "test/craft*.test.js"`.

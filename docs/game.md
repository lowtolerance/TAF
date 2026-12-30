# TAF Game • experimental 1.7

Run `npm run star-ferry` in a terminal or `npm run star-ferry:web` in
development. Steer the white sail with the arrows or WASD. Collect two
gold stars on each chart, then sail into the green dock on the right.
Violet reefs block movement. V engages the pilot from the current position.
T changes the tier, R restarts and Q exits. The example fits 30 × 12 cells
and has a plain description for each turn.

[Star Ferry](../examples/star-ferry/app.js) uses [entities and systems](game-world.md),
scenes and [asset packs](game-assets.md). These APIs are optional. Import
`@lowtolerance/taf/game` explicitly. It requires no physics solver or Node
services. One simulation can be presented to multiple callers. Give unrelated
sessions separate games.

For decision systems, line of sight, hearing, pathfinding and steering, see
[Game AI and Night Watch](game-ai.md). Run `npm run night-watch` and press I
to inspect a guard without advancing the simulation.

## Edit a game

Press **D** in the Studio sample gallery or run `npm run game-studio`.
[Game Studio](game-studio.md) opens Skyglass in ANSI 16. Use **G** for
a test flight, **B** to rewind and **F** to replay. The offline editor
compares all four tiers on the same frame. See the [project format](game-studio-project.md)
and [debugger](game-studio-sim.md) for the optional G11 APIs.

## Play Ashwing

Run `npm run ashwing` or `npm run ashwing:web` at 40 × 14 or larger.
Ask Mara why the fire disappeared. Buy scale mail to soften each blow
or a lens to strengthen your flare. Forge a sunblade and train a skill.
Read the dragon’s next attack before acting. Guard blocks breath, clears
poison and recovers two mana. A dimmed Flare shows its remaining cooldown.

Choose with **X**, **Z** or **C**, or use arrows and Enter. **V** starts
or stops automatic play. **T** changes the display without spending a
turn. **R** restarts and **Q** exits. The web version opens in ANSI 16.
The [art](../examples/ashwing/art.js) uses separate compact silhouettes
and the same eclipse, forge and battle cues in all four tiers.

G10 adds ten optional modules. Import only the paths you need under
`@lowtolerance/taf/game/`. The [game rules](../examples/ashwing/run.js)
combine them independently of the [view](../examples/ashwing/app.js).

| Module | Use |
| --- | --- |
| [combat](game-combat.md) | Damage, armor, hitboxes and projectile sweeps |
| [inventory](game-inventory.md) | Stacks, containers and equipment |
| [abilities](game-abilities.md) | Costs, cooldowns and effects |
| [status](game-status.md) | Timed damage, buffs and debuffs |
| [quests](game-quests.md) | Prerequisites, objectives and event triggers |
| [dialogue](game-dialogue.md) | Conditional choices and branching conversations |
| [economy](game-economy.md) | Vendor stock, currencies and trades |
| [progression](game-progression.md) | Experience, levels and skill ranks |
| [factions](game-factions.md) | Player standing and relations between groups |
| [crafting](game-crafting.md) | Recipes, reserved ingredients and timed batches |

Run `npm run check:game-play` to compare an uninterrupted game to a JSON
reload at every choice. The replay covers 20 winning routes and a loss.
It prints a state digest and four frame digests for cross-platform checks.

## Run Tidepost

Run `npm run tidepost` or `npm run tidepost:web` at 40 × 14 or larger.
Build a lighthouse, leave a paid job and come back after another player's
shift. Use **V** to see the full handoff, **C** for the next login when
the crew is offline and **T** to change the display tier. The local demo
compresses an eight-hour gap into one button.

G9 adds [persistent worlds](game-persistent.md), [turns and player
missions](game-async-play.md), [ghosts and cross-board competition](game-competition.md),
and an optional [SQLite store](game-sqlite-store.md) for hosts. Use
`npm run check:game-persistence` to exercise restarts in separate processes.

## Explore Echo Vault

Run `npm run echo-vault` or `npm run echo-vault:web` at 40 × 14 or larger.
Use arrows or WASD to guide the white diver to the gold beacon and then the green exit.
Each diver has a separate beacon. All four must reach the exit. X toggles
the sonar trail and a spoken-reader hint. The HUD gives direction,
distance and wall occlusion even on silent terminals. V starts automatic
navigation. A manual move takes back control. N changes the seed, T changes
tier, R resets and Q exits.

[Echo Vault](../examples/echo-vault/app.js) seats three local navigators
beside you. The standalone file runs offline and can play stereo pings
after an audio grant. Use `npm run check:game-network` from the checkout
to exercise four independent loopback connections and a delayed spectator.

These optional modules have separate imports. The core game entry point
does not load them.

| Wave | Module | Use |
| --- | --- | --- |
| G6 | [Multiplayer](game-multiplayer.md) | Matchmaking, host authority, rewind, observers, reconnects, replay and [replication](game-replication.md) |
| G7 | [Spatial audio](game-spatial.md) | Listener cues, voice priority, zones and mixing with a text equivalent |
| G8 | [Generation](game-generation.md) | Seeded layouts, connected loot, constrained tiles and persistent terrain edits |

## Export the demos

Run `npm run export:game` from the checkout to write six standalone
HTML files in a new temporary directory. The command prints their paths.
Open a file in a browser with JavaScript. All six start in ANSI 16. Night Watch
shows the board immediately and waits for a move. T changes tiers without
advancing a turn.

Some mobile file viewers block scripts. The [web exporter](web.md) explains
how to start a game there. All six files contain a guided mode. The build
runs the simulation and encodes the ANSI board with both cell colors,
block geometry and shading. Star Ferry follows the pilot to both docks.
Night Watch offers a branching route using HTML labels and radio buttons. Choosing a route takes
several turns at once. Echo Vault provides a guided dive through seed 17,
one turn per tap, with a restart control. Tidepost includes the entire
handoff as a guided route without live saves. A read-only viewer may also
disable those controls. Roofline lets you step through the courier’s run.
Ashwing lets you choose the oath and the fate of the fire. Equipment,
training and combat follow the recommended moves in this guided version.

## Run the rooftops

Try `npm run roofline` or `npm run roofline:web` at 40 × 14 or larger.
Deliver a message to the green beacon. Hold Right or D to break into a run.
Press Z to jump and press it again in the air for a second jump. X dashes
in the current direction. The arrow pad also maps Up to jump and Down to
dash. Use V for a demonstration, R for a fresh attempt, and Q to leave.
The standalone page starts in ANSI 16. T cycles the available tiers.

[Roofline](../examples/roofline/app.js) updates at 40 ticks per second.
Its [course](../examples/roofline/course.js) reads buttons from either a
player or the demonstration. Both use the same controller, level collision,
animation cursor and footstep counter. Save the world mid-jump or mid-fade
and the next step resumes from those components.

- Choose a [tile or physics controller](game-controller.md). The tile
  controller needs no solver. The physics adapter accepts a shared 2D or
  3D world and reports the displacement that collisions actually allow.
- Map each motion to an [animation clip](game-animator.md). Keep frame
  events on the simulation clock so skipping a paint never drops a footstep.
  An action clip can drive a physics controller with root motion.
- The [renderer](../examples/roofline/art.js) uses the stride and facing
  to draw the courier and trailing scarf. The skyline scrolls behind the
  roof edges. Higher color tiers retain the same layout. With a web bitmap
  grant the same clip rotates nine bones. Two-link inverse kinematics plant
  both feet for idle and landing poses. See [rigs and ragdolls](game-rig.md)
  for procedural reach and recovery after a hit.

Run `npm run check:game` to replay all four presentations. The development
checkout includes both optional physics peers for these tests. Compare
`npm run bench:game-characters` on two hosts for separate simulation,
cell and pixel frame digests and timings. Timings exclude hashing,
transport and client display.

## Define and enter a scene

```js
import {createGame} from '@lowtolerance/taf/game'

const game = createGame({
  prefabs:{
    sailor:{components:{position:{x:0,y:0},sprite:'sailor'}},
    captain:{
      prefab:'sailor',
      components:{persistent:'captain',cargo:0},
      children:[{components:{item:'lamp'}}],
    },
  },
  scenes:{
    pier:{entities:[{prefab:'captain'},{components:{sprite:'crate'}}]},
    deck:{entities:[{components:{sprite:'mast'}}]},
  },
})
game.enter('pier')
const {world} = game
const [captain] = world.query('cargo')
world.system('move',(w,dx=0)=>{
  w.get(captain,'position').x += dx
})
game.step(1)
game.enter('deck')
const save = JSON.stringify(game.snapshot())
game.leave()
game.restore(JSON.parse(save))
```

The captain is still at x=1, with the same ID and lamp. The crate is gone.
Systems stay installed on the same world. Reacquire component references
after a transition or restore. The ECS tracks ownership. It does not
compose transforms or rewrite references to destroyed IDs.

- Each entity specification can name a base prefab. Local components replace
  whole components by name. Children append after inherited children.
  `game.spawn({prefab:'sailor'},{parent:captain})` returns the new root ID.
  Spawned components are independent. Names use 1–64 letters, digits or
  `_.:/-`. Scene and prefab data must be plain records. Expanded trees are
  limited to 64 levels and scenes to 4,096 authored entities after expansion.
- On entry, transient roots and all their children leave. A root with
  `persistent:true` always travels with its subtree. Use a nonempty string
  as a unique persistence key when revisiting a scene. A matching carried
  root takes precedence over the entire new definition. Duplicate keys
  among scene roots or among carried roots reject the transition.
- `game.leave()` clears transient entities and sets `game.scene` to null.
  The clock, pause state and persistent roots survive. Entering the same
  scene again recreates transient entities. Make a new game to start over.
- `game.pause()` stops `game.step(input)` until `game.resume()`. Calling
  `world.step()` directly bypasses this gate. Use a [fixed step](fixed-step.md)
  for real-time games. Star Ferry consumes one step per move. Request a
  transition in a system and perform it after the step returns.
- `game.snapshot()` contains the format version, scene name, pause state
  and world data. Create the game with matching definitions and register
  systems before restoring. The application owns storage, content versions
  and migration. No functions, art or native solver handles enter the save.

## Load in the background

```js
await game.preload('cove',async name=>readSceneFromHost(name))
game.enter('cove')
```

Supply a trusted loader that resolves to a scene definition. Concurrent
requests share a promise per name. Success caches the compiled definition
for this game. Failure permits a retry. Loading never changes the active
scene. Load a save's scene before restoring it. A failed transition or
restore leaves the previous world and scene active.

## Optional physics

Keep solver objects outside components. For example, step one solver per
simulation tick and read its positions into ordinary arrays for renderers.

```js
import {createPhysicsWorld} from '@lowtolerance/taf/physics/2d'

const physics = await createPhysicsWorld({tickRate:60})
const body = physics.ball({radius:0.5,position:[0,4]})
const ball = world.spawn({position:[0,4]})
const stop = world.system('physics',w=>{
  physics.step()
  w.set(ball,'position',body.position)
})
// At scene teardown, unregister before freeing the external resource.
stop()
physics.free()
```

Rebuild external resources when restoring or changing scenes. For a
physics replay use the [physics timeline](physics.md) alongside simulation
data. The ECS save alone cannot resume native contacts and constraints.

## Presentation and tests

Design the ANSI 16 cells and controls first. [Drawing with ANSI blocks](game-blocks.md)
shows how to draw two samples per cell, preserve bright foregrounds and
choose the background when two highlights meet. Test the smallest and
roomiest supported grids, then compare the same move in all four tiers.
Keep landmarks, actor poses, paths and HUD information at each tier.
Use extra colors to refine the lighting. Star Ferry uses the negotiated
ANSI 16, indexed 256 or truecolor text path and draws RGB565 art only with
a web image region. The HUD remains text. Other clients keep the cell path.
A plain reader can follow the available directions, objectives and coordinates.

Run `npm run check:game` for the headless suite. It includes terminal byte
checks and the web image transport, two complete charts, reset, saves,
invalid data and plain mode. Run `npm run check:package` for the installed
TypeScript and JavaScript consumers.

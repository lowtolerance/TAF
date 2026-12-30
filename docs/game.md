# TAF Game • experimental 1.7

Run `npm run star-ferry` in a terminal or `npm run star-ferry:web` in
development. Steer the ferry (@) with the arrows or WASD. Collect two
stars (*) on each chart, then sail through the dock (>) on the right.
Reefs (#) block movement. R restarts and Q exits. The example fits 30 × 12
cells and has a plain description for each turn.

[Star Ferry](../examples/star-ferry/app.js) uses [entities and systems](game-world.md),
scenes and [asset packs](game-assets.md). These APIs are optional. Import
`@lowtolerance/taf/game` explicitly. It requires no physics solver or Node
services. One simulation can be presented to multiple callers. Give unrelated
sessions separate games.

For decision systems, line of sight, hearing, pathfinding and steering, see
[Game AI and Night Watch](game-ai.md). Run `npm run night-watch` and press I
to inspect a guard without advancing the simulation.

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

Design the ANSI 16 cells and controls first. Star Ferry uses the negotiated
ANSI 16, indexed 256 or truecolor text path and draws RGB565 art only with
a web image region. The HUD remains text. Other clients keep the cell path.
A plain reader can follow the available directions, objectives and coordinates.

Run `npm run check:game` for the headless suite. It includes terminal byte
checks and the web image transport, two complete charts, reset, saves,
invalid data and plain mode. Run `npm run check:package` for the installed
TypeScript and JavaScript consumers.

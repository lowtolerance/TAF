# Character controllers

Import the controllers from `@lowtolerance/taf/game`. Both advance on the
simulation clock. Render the most recent state for every caller. Advancing
again to draw a second view would also consume another movement input.

## A tile character

```js
import {createTileController,createWorld} from '@lowtolerance/taf/game'

const hero = createTileController({
  tile:(x,y)=>y>=3 ? '#' : ' ',
  x:8,y:34,
  abilities:{dash:true,wallKick:true,doubleJump:true},
  tuning:{speed:2.5,acceleration:.5,coyoteTicks:5,bufferTicks:6},
  sprintSpeed:4,landTicks:3,
})
const world = createWorld()
const player = world.spawn({movement:hero.snapshot()})
world.system('move',(w,held)=>{
  w.set(player,'movement',hero.step(held))
})
world.step({right:true,sprint:true})
world.step({right:true,jump:true})
const save = JSON.stringify(world.snapshot())

// At a later tick, restore both the ECS and the external controller.
world.restore(JSON.parse(save))
hero.restore(world.get(player,'movement'))
```

This controller builds on the [platformer](platformer.md). Position is the
top-left corner of the collision box in pixels. Positive Y points down.
Supply held booleans once per tick. Omitted buttons count as released.
`left` and `right` cancel each other. A new `jump` press launches, including
during the short grace period after leaving an edge. A buffered press can
launch on the tick after landing. Hold `down` and press jump to drop through a
one-way platform. The optional `dash`, wall kick and double jump abilities
start disabled. Call `setAbilities({dash:true})` to unlock a dash at runtime.

Hold `sprint` for the higher speed profile. `sprintSpeed` defaults to 1.5
times the walking speed, subject to the platformer limit of 256 tiles per
tick. Switching profiles retains the collision state, button latches and
ability timers. Releasing sprint caps ordinary horizontal movement at walking
speed. The active dash or wall kick retains its own speed.

The state and snapshot are frozen, JSON-safe records. The snapshot includes
the complete platformer state. Restore against the same terrain and tuning.
`reset()` returns to the original spawn and starting abilities. Read
`events` after a step for `jump`, `doubleJump`, `wallKick`, `dash`, `drop`,
`land` or `ceiling`. Restore, reset and ability changes clear events.

## Motion and presentation

Start with a legible ANSI 16 representation. Draw the glyph and include the
motion name in the reading description. Pixel and enhanced text views can
instead choose sprites or a rig pose from the same motion.

```js
const glyphs = {
  idle:'@',walk:'>',run:'}',jump:'^',fall:'v',land:'_',dash:'=',slide:'|',
}
const {motion,facing} = hero.state
const glyph = facing<0 && motion==='walk' ? '<' :
  facing<0 && motion==='run' ? '{' : glyphs[motion]
```

`motionTicks` starts at 1 on entry to a motion. `landTicks` counts remaining
landing poses, including the current tick. The default is 3. A setting of
zero skips the landing pose while retaining the contact event. The tile
controller supports all eight motions above. The physics controller uses
the first six. The `jump` pose denotes upward travel. Use the jump event to
trigger a takeoff effect once.

## A physics character in 2D or 3D

Pass an existing [physics world](physics.md) to the controller. The game
module has no runtime import of either solver. The physics controller owns
one kinematic body. The host owns the shared world and clock.

```js
import {createPhysicsController} from '@lowtolerance/taf/game'
import {createPhysicsWorld} from '@lowtolerance/taf/physics/3d'

const physics = await createPhysicsWorld({tickRate:60})
physics.box({type:'fixed',position:[0,-.5,0],size:[30,1,30]})
const hero = createPhysicsController(physics,{
  position:[0,.91,0],speed:4,sprintSpeed:6,acceleration:30,friction:36,
  jumpSpeed:6,bufferTicks:5,stepHeight:.35,maxSlope:Math.PI/4,
})
try {
  hero.queue({x:1,z:-1,sprint:true,jump:true})
  // Queue all other characters, then step the shared world once.
  physics.step()
  const pose = hero.sync()
  // Read pose.x, pose.y and pose.z for the resolved body centre.
} finally {
  hero.free()
  physics.free()
}
```

Use the `/physics/2d` entry and two-element physics vectors for a side view.
The physics origin is the body centre in metres. Y points up. Provide
horizontal `x` and optional 3D `z` input in [-1,1]. Diagonal input is
normalized. Speeds are metres per second and acceleration and friction
are metres per second squared. The example shows the defaults.

The solver handles steps, slopes, moving supports, gravity and collisions.
Jumps require support and use an edge latch with a five-tick input buffer.
The first call to `sync()` establishes contact. Later landings emit `land`.
The resolved `vx`, `vy` and `vz` can differ from the desired horizontal
`driveX` and `driveZ` when blocked or riding a platform. `facing` retains the
last horizontal X direction. Use the drive vector for a 3D heading.

To drive movement from animation, pass one tick's displacement in metres
to `hero.queue({root:frame.root})`. Rotate or mirror local motion into world
space first. It replaces the input-driven horizontal velocity for this tick
and is limited to `sprintSpeed`. The controller ignores root Y and ignores
root Z in 2D. Always display the resolved position from `sync()` so a blocked
stride cannot pass through a wall.

Queue and sync each live character exactly once per physics tick. Use
`queue()` for neutral input. Call `free()` before releasing its world.
The pose is safe to copy into an entity component. Native solver contacts
and vertical momentum live in the physics world. Recreate that world and
replay the original inputs when resuming a physics run.

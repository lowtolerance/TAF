# Skeletons, reach and ragdoll recovery

Keep the character in simulation coordinates. Use a readable ANSI 16 glyph
and a short description for the action first. A second cell can mark the
hand or tool. High-resolution views can draw every segment of the same
skeleton. Perform procedural work once per simulation tick and project
the resulting pose separately for each caller.

## A hand that reaches

```js
import {createRig} from '@lowtolerance/taf/game'

const rig = createRig({bones:[
  {name:'arm',length:4,angle:Math.PI/2},
  {name:'forearm',parent:'arm',length:3},
]})
const root = {x:10,y:5}
const rest = rig.blend({},{},0)
const reach = rig.solveIK({pose:rest,root,end:'forearm',target:{x:15,y:7},bend:1})
const pose = rig.blend(rest,reach.pose,.75)
const {forearm} = rig.forward(pose,root)
const hand = {x:Math.round(forearm.endX),y:Math.round(forearm.endY)}
```

- A pose maps names to **local angles in radians**. Zero points along +X.
  Positive angles turn toward +Y. Insert a Y reflection at the renderer if
  the simulation uses Y up and the display uses Y down.
- Each bone begins at its parent's tip, or at the root for a top-level
  bone. An optional `offset:{x,y}` moves that attachment in the parent's
  coordinate system. The optional root angle rotates the whole rig.
- `forward(pose,root)` computes world-space starts, tips and absolute
  orientations, keyed by bone name. Supply bones in any order. Names
  must be unique and parents must form an acyclic forest. Each rig
  accepts 1–256 bones with lengths from 0.000001 through 1,000,000.
- Missing rotations use the bone's bind angle, which defaults to zero.
  `blend(a,b,weight)` takes the shortest arc per joint, with weights from
  zero to one. For a clip with sparse keys, pass the complete bind pose
  as the animator's `rest`. Keep pose names consistent with the rig.
- `solveIK` rotates the named end bone and its parent. The end bone must
  attach directly to the parent's tip. The parent may have its own offset.
  Use `bend:1` or `bend:-1` to choose the elbow direction. The target and
  returned tip use world coordinates. An unreachable target returns
  `reachable:false` with the chain folded or extended to the closest
  attainable radius. Segment lengths stay fixed. Check joint limits and
  collisions in gameplay code before using reach for an interaction.

## Blend animation with a physics ragdoll

Use an existing [physics world](physics.md) with its optional solver
installed. This example uses the default 2D solver. The same bridge can
sample the XY projection of a 3D doll.

```js
import {createPhysicsWorld,createRagdoll} from '@lowtolerance/taf/physics'
import {createRagdollRig,createRagdollBlend,driveRagdoll} from '@lowtolerance/taf/game'

const world = await createPhysicsWorld({gravity:[0,0]})
try {
  const scale = .5
  const rig = createRagdollRig({scale})
  const mixer = createRagdollBlend({fallTicks:4,recoveryTicks:12})
  const idle = {root:{x:2,y:3},pose:{}}
  let state = mixer.start(idle)
  const doll = createRagdoll(world,{position:[2,3],scale})
  doll.parts.leftForearm.applyImpulse([-2,0])
  for (let tick=0;tick<40;tick++) {
    if (tick===20) driveRagdoll(world,doll,idle.pose)
    world.step()
    state = mixer.step(state,idle,doll)
  }
  doll.free()
  for (let tick=0;tick<12;tick++) state = mixer.step(state,idle)
  const upright = rig.forward(state.pose,state.root)
} finally {
  world.free()
}
```

Use the same scale when creating the rig and the doll. The root is the
torso center. The torso points up, the head continues along the torso,
and the arms and legs hang downward in the bind pose. The skeleton uses
the ten names in `doll.parts`.

`readRagdollPose(doll)` reads live body rotations without stepping the
solver. It projects 3D body axes onto the XY plane, using upright as
the fallback for an axis pointing directly along Z. This planar display
retains segment lengths. Render detached bodies separately if the game
allows broken joints.

`driveRagdoll(world,doll,pose)` sets position motors on surviving hinges,
clamped to their limits. It returns the number of updated joints. Omitted
bones target their bind rotation. Pass `null` to disengage the motors.
The optional fourth argument accepts positive `stiffness`, `damping` and
`maxForce`, defaulting to 100, 20 and 1,000. The torso remains free. The
game decides when and where a character has clearance to stand up.

While a live doll is supplied, `step` moves from `falling` to `ragdoll`.
Omit the doll to transition from `recovering` to `animated`. A new hit
during recovery blends from the last displayed pose. Each transition
uses a smooth cubic weight over the requested ticks. Zero ticks gives
an immediate handoff. The mixer never steps or frees a physics world.

The mixer's returned state is JSON data suitable for a component.
It includes the root, local angles, mode, transition progress and source
frame. Recovery can finish after the caller frees the doll. A save taken
during active physics also needs the corresponding physics state to resume
the physical simulation.

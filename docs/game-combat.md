# Combat, hitboxes and projectiles

Use `@lowtolerance/taf/game/combat` to resolve one host-authorized attack.
Keep combat in simulation coordinates. For example, the same one-tile
projectile can be one block on a small terminal, a four-cell flare on
a larger screen or a sprite on a bitmap. Changing the display has no
effect on whom it hits.

## Damage and armor

```js
import {applyDamage} from '@lowtolerance/taf/game/combat'

const guard = {hp:9,armor:4}
const hit = applyDamage(guard,7,2)
// hit = {hp:4,blocked:2,dealt:5,defeated:false}
const next = {...guard,hp:hit.hp}
```

All amounts are nonnegative safe integers. Armor defaults to zero. The
third argument bypasses that many points of armor for this hit only.
The remaining armor absorbs damage up to the attack amount. `dealt`
counts actual HP lost. Lethal overkill earns no extra damage credit.
`defeated` means the resulting HP is zero. Award a kill only when a
previously living target crosses that boundary.

Use [status modifiers](game-status.md) and equipped items to derive
defenses before each hit. Clamp a reduced armor stat at zero.

## Contact

```js
import {hitboxesOverlap,stepProjectile} from '@lowtolerance/taf/game/combat'

const guardBox = {id:'guard',x:8,y:1,w:2,h:2}
const reach = {x:6,y:1,w:2,h:1}
const inReach = hitboxesOverlap(reach,guardBox) // false
const shot = {x:0,y:1,w:1,h:1,vx:10,vy:0,ttl:2}
const flight = stepProjectile(shot,[guardBox])
// {hit:'guard',projectile:null,x:7,y:1,time:0.7}
```

Boxes use top-left positions and positive width and height. Coordinates,
dimensions and velocities can be fractional. Both corners must be finite
and distinct. A static overlap requires positive shared area on both axes.

Each call advances one tick, sweeping the full box against stationary
targets. Velocity is displacement per tick. Keep targets fixed for that
query and decide movement order on the host. A shot that starts inside
a target hits at time zero. A shot entering at the very end hits at time
one, including on its final tick. Sliding along a border, grazing a corner
or moving away from an already touching edge does no damage.

Include walls and other blockers in the candidate list. Omit the shooter
and any targets the host rules let the shot pass through. Each candidate
needs a unique positive safe integer ID or a string ID of 1–128 code
units. The nearest contact wins. Equal entry times prefer the lowest
number, then strings in code-unit order. Candidate order does not affect
the result. Supply at most 65,536 boxes per call.

On a miss, `hit` is null. Retain `projectile` for the next tick, or remove
the shot if it is null after impact or expiry. Remaining lifetime `ttl`
starts at a positive safe integer. Keep [ability effects](game-abilities.md)
and ownership alongside the projectile. The returned projectile contains
only the new box, velocity and lifetime.

Results are frozen and inputs stay unchanged. Invalid simulation data
throws. The host decides whether to apply damage or a status on contact.

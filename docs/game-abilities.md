# Abilities, resources and cooldowns

Import `@lowtolerance/taf/game/abilities` to attach a resource pool and
timers to an actor. Store the returned state with the actor. Keep ability
definitions in host-owned content so players can request an ability by
ID without specifying its cost or power.

```js
import {
  advanceAbilities,checkAbility,createAbilities,useAbility
} from '@lowtolerance/taf/game/abilities'

const flare = {
  id:'flare',cost:{energy:3},cooldown:2,
  effects:[{kind:'bolt',power:6},{kind:'burn',damage:1,duration:3}]
}
let state = createAbilities({energy:6},{energy:4})
const cast = useAbility(state,flare)
if (cast) {
  state = cast.state
  // Attach cast.effects to the projectile in the same simulation step.
}
const hint = checkAbility(state,flare)
// {ready:false,cooldown:2,missing:{energy:2}}
state = advanceAbilities(state,{energy:1},2)
// Energy is back to three. Flare is available again.
```

## One simulation clock

- `createAbilities(maximum,initial)` starts each resource at its limit
  unless the optional initial map supplies a smaller amount.
- `checkAbility` previews readiness, remaining cooldown ticks and the
  additional quantity required for each resource in deficit. Use these
  numbers in a text HUD so availability is clear even without color.
- `useAbility` checks every resource and the cooldown before spending.
  It returns null if either check fails. On success it returns the new
  state and a frozen copy of the ordered effects. There is no callback or
  global queue. The host applies the effects to the chosen targets or
  carries them forward until a [projectile](game-combat.md) hits.
- `advanceAbilities(state,regen,ticks)` applies per-tick replenishment up
  to each maximum and removes expired timers. The defaults are no regen
  and one tick. A cooldown of two blocks a second cast until two ticks
  have elapsed. A zero cooldown creates no timer. Advance only on the
  simulation clock, never during paint or a display-tier change.

Persist the new state and downstream effects together. A host should
accept one valid input per applicable turn or action token. Two calls
with the same original state return identical results.

## Data limits

Amounts, cooldowns and tick counts are nonnegative safe integers. A state
holds up to 256 resources and 256 concurrent timers. Definitions have an
ID, optional cost and cooldown, and up to 128 effects in an array.
Each effect is plain JSON data with a `kind` and host-defined fields.
The whole definition must fit a 64 KiB data budget and depth 10.

Use letters, digits, periods, slashes, colons, underscores or hyphens
for names of 1–64 characters. The names `prototype`, `toJSON` and all
properties of `Object.prototype` are reserved. Unknown resource names, malformed
definitions, invalid saved states and capacity overflow throw. Inputs
are never mutated. Revalidate a loaded snapshot without aging it using
`advanceAbilities(saved,{},0)`.

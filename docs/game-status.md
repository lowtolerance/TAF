# Poison, healing, buffs and debuffs

Use `@lowtolerance/taf/game/status` for effects that last a number of
simulation ticks. Store a separate state for each actor. The functions
return detached frozen data that can be saved or replayed.

```js
import {
  advanceStatuses,applyStatus,clearStatus,createStatuses,statusValue
} from '@lowtolerance/taf/game/status'
import {applyDamage} from '@lowtolerance/taf/game/combat'

let state = createStatuses()
const acid = {id:'acid',duration:3,damage:2,maxStacks:2,modifiers:{armor:-1}}
state = applyStatus(state,acid)
state = applyStatus(state,acid)
state = applyStatus(state,{id:'ward',duration:2,modifiers:{armor:4}})
const armor = Math.max(0,statusValue(state,'armor',3)) // 5
const hit = applyDamage({hp:12,armor},7) // 10 HP left
const pulse = advanceStatuses(state)
const after = applyDamage({hp:hit.hp},pulse.damage) // 6 HP left
state = clearStatus(pulse.state,'acid') // A cure leaves the ward active.
```

## Stacking and timing

Each active status has a unique ID. Reapplying it refreshes the duration
and adds one stack up to `maxStacks`, which defaults to one. The latest
definition determines the strength and cap of every stack. Active entries
keep their original order. Read their `duration` for the remaining ticks
and `stacks` for the effective count.

`statusValue` adds signed modifiers to a base value, once per stack. An
absent stat contributes zero. Choose the final limits for each stat on
the host. Derive stats from base values each time so expired effects
leave no permanent adjustments.

Each tick pulses `damage` and `healing` per stack before removing effects
whose duration reaches zero. `advanceStatuses` returns these totals
separately along with the next `state` and the IDs that `expired`. Ties
use application order. The host decides whether a pulse bypasses armor,
which health change happens first and whether a defeated actor can heal.

Advance multiple ticks in one call only if nothing depends on the
intermediate health values. For example, `advanceStatuses(state,8)`
counts only three pulses on an effect with three ticks left. When death,
healing limits or a new trigger can intervene, resolve one tick at a
time. Zero ticks validates a snapshot without aging it. `clearStatus`
removes the entire named effect immediately without a final pulse.

## Data limits

There can be up to 64 active effects, 256 stacks per effect and 32 named
modifiers per definition. Use names of 1–64 letters, digits, periods,
slashes, colons, underscores or hyphens. The names `prototype`, `toJSON` and
properties of `Object.prototype` are reserved. Duration must be a positive safe
integer. Damage and healing are integers in 0–2,147,483,647. Modifiers
can be signed with the same magnitude limit. Base values and results
must be safe integers. Invalid data and overflow throw without modifying
the previous state.

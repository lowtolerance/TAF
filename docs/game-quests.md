# Quests and event triggers

Create one quest catalog for a game. Give each player or team a separate
log. In [Ashwing](../examples/ashwing/run.js), buying gear and forging
the blade open the duel. The dragon must yield before the player can
decide where the flame goes.

```js
import {createQuests} from '@lowtolerance/taf/game/quests'

const quests=createQuests({
  smith:{objectives:{buy:1,craft:1}},
  fire:{requires:['smith'],objectives:{yield:1}},
  oath:{requires:['fire'],objectives:{settle:1}}
})
let log=quests.accept(quests.start(),'smith')
log=quests.trigger(log,'buy')
console.log(quests.objectives(log,'smith'))
// [{event:'buy',goal:1,count:1},{event:'craft',goal:1,count:0}]
log=quests.trigger(log,'craft')
if (quests.status(log,'fire')==='available') log=quests.accept(log,'fire')
const restored=quests.restore(JSON.parse(JSON.stringify(log)))
```

| Status | What the player can do |
| --- | --- |
| `locked` | Complete every quest in `requires` |
| `available` | Accept the quest |
| `active` | Advance its objectives |
| `complete` | Accept dependent quests |

A quest starts tracking events when accepted. A successful action can
advance several active quests. For example, `trigger(log,'ore',3)` adds
up to three ore to each matching counter. Counts stop at their targets.
Unrelated events are ignored. A newly unlocked quest waits for acceptance
and receives no credit for earlier events. A repeated acceptance throws.

Emit events after a host-authorized action, never from a draw callback.
Use specific event names such as `defeat:ashwing` for named targets. For a
one-time reward, compare the status before and after the action and save
the new log and reward in the same transaction. Repeated host commands
need their own deduplication while a counter can still increase.

The catalog accepts 1–256 quests with at most 4,096 objectives in total.
Each quest requires at least one positive safe integer goal. Trigger
amounts are also positive safe integers and default to one. IDs and event
names use 1–128 ASCII letters, digits or `_.:/-`. Use ordinary JSON keys
and avoid reserved names such as `constructor`. Prerequisites can appear
in any declaration order. Unknown, repeated and cyclic dependencies fail
during catalog creation.

Operations return immutable data. Save the log alongside your game and
catalog revision. Restoration checks accepted quests, prerequisites and
counter bounds against the current catalog. The host owns the log and
decides which events have actually happened.

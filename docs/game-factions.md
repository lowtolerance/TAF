# Reputation and faction relations

[Ashwing](../examples/ashwing/run.js) tracks the hero's reputation
with Vale and Brood separately from the treaty between the two factions.
Giving the fire to one side changes the hero's standings. Sharing it also
changes the treaty.

```js
import {createFactions} from '@lowtolerance/taf/game/factions'

const town=createFactions(['Vale','Brood'])
const before=town.relate(town.start(),'Vale','Brood','hostile')
let shared=town.adjust(before,'Vale',30)
shared=town.adjust(shared,'Brood',30)
shared=town.relate(shared,'Vale','Brood','allied')
const saved=town.restore(JSON.parse(JSON.stringify(shared)))

console.log(town.score(saved,'Vale'))                 // 30
console.log(town.stance(saved,'Brood'))               // allied
console.log(town.relation(saved,'Brood','Vale'))      // allied
console.log(town.relation(before,'Brood','Vale'))     // hostile
```

A roster holds 1–64 distinct faction IDs. Use 1–128 ASCII letters,
digits or `_.:/-` per ID. Reserved JSON keys such as `constructor` are
rejected. Players initially have zero reputation with every faction.
`adjust` adds a signed safe integer and clamps the result to −100 through
100. The default thresholds are inclusive.

| Score | Stance |
| --- | --- |
| −100 to −25 | `hostile` |
| −24 to 24 | `neutral` |
| 25 to 100 | `allied` |

To change the thresholds, pass a second argument such as
`{hostileAt:-10,alliedAt:40}`. The hostile threshold must be negative
and the allied threshold positive, both inside the score range.

Distinct factions start neutral. A treaty works in both directions.
Setting `neutral` removes a treaty. Each faction is always its own ally.
Treaties never propagate to third parties or change personal reputation.
To make an ally react to an attack, query `relation` and apply the desired
reputation change explicitly.

Each operation returns immutable data. Store one snapshot per independent
story. If a multiplayer world shares treaties, use a shared world snapshot
for `relate` and `relation` and separate player snapshots for `adjust`,
`score` and `stance`. Restore each snapshot against the same roster.

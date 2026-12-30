# Crafting and production

Use `@lowtolerance/taf/game/crafting` with an [inventory](game-inventory.md).
The recipe book is host configuration. A workshop owns a single production
line, including the inventory that supplies it. For multiple independent
lines give each its own inventory.

```js
import {createInventory} from '@lowtolerance/taf/game/inventory'
import {createWorkshop} from '@lowtolerance/taf/game/crafting'

const forge = createWorkshop({
  plate: {ingredients:{ore:2},products:{plate:1},ticks:3}
})
const bag = createInventory({
  items:{ore:{stack:8},plate:{stack:4}},
  containers:{pack:2},stock:{pack:{ore:4}}
})
let line = forge.open(bag)
const work = forge.start(line,'pack','plate',2)
if (work) {
  line = forge.advance(work,6)
  line = forge.collect(line) ?? line
}
```

Omit ticks for an immediate atomic exchange. An explicit duration and
batch size must be positive safe integers. Each product and ingredient
quantity scales with the batch. Before taking anything, start checks both
the input counts and the output space after consuming those inputs. A
busy line, missing ingredients or insufficient room returns null. Mistyped
recipe, item or container identifiers throw.

A timed batch reserves its ingredients up front. Advance uses integer
simulation ticks. Cancel refunds a batch while it still has time remaining.
Collect succeeds once the timer reaches zero. Both return null if the
operation is unavailable. Keep the returned state on each successful
change, including the inventory. Use the host’s normal revision check
when committing it. Replaying an older snapshot recreates that older
state, so clients should only submit requested actions.

Save the whole workshop state. Restore with `forge.restore(snapshot)`
against the same recipe book and item definitions. Version or migrate
your own rules when recipes change. The [Ashwing example](../examples/ashwing/run.js)
uses instant crafting to turn two iron and one coal into a sunblade.

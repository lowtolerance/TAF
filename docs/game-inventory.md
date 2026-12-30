# Inventory · experimental 1.7

Use `@lowtolerance/taf/game/inventory` to give each character named containers
and equipment slots. Keep item definitions on the host. The item ID links
equipment to your game's armor, damage, icon and other data.

```js
import {createInventory, equipItem, moveItem, inventoryStacks}
  from '@lowtolerance/taf/game/inventory'

const pack = createInventory({
  items: {mail: {slot: 'body'}, herb: {stack: 3}},
  containers: {bag: 3, chest: 4},
  stock: {bag: {mail: 1, herb: 5}}
})
const equipped = equipItem(pack, 'bag', 'mail')
const stored = moveItem(equipped, 'bag', 'chest', 'herb', 2)
const rows = inventoryStacks(stored, 'bag')
```

The five herbs occupy two stacks of three and two. Once the player moves
two herbs into the chest, the bag contains one full stack. Mail occupies
the body slot. Dropping, selling or crafting with worn armor requires
moving it back into a container first.

## Rules

- Each container holds 1 to 4,096 stacks. An item stacks to one unless
  its definition sets a positive integer `stack`. Counts are exact, positive
  safe integers. Empty entries disappear from the snapshot.
- `inventoryCount(pack, 'bag', 'herb')` counts units in one container.
  `inventoryStacks` projects the counts into rows sorted by item ID, with
  full stacks first. Both queries require known IDs.
- `addItem`, `removeItem` and `moveItem` default to one unit. Use
  `exchangeItems(pack, 'bag', {take: {herb: 3}, give: {mail: 1}})`
  for a single exchange. The reducer checks all inputs, removes them,
  then checks capacity with the outputs included.
- `equipItem` replaces the currently worn item in the definition's slot.
  The old item must fit in the source container after the new item leaves.
  `unequipItem(stored, 'body', 'chest')` returns one piece to the chest.
- IDs use 1 to 64 letters, digits or characters from `_.:/-`. Reserve
  Object prototype names, `prototype` and `toJSON`.

## Saves and rejected moves

Changes return a new frozen inventory or `null` when a move is refused.
Keep the previous snapshot on refusal. Malformed definitions and invalid
snapshots throw. Round-trip with JSON and `restoreInventory(saved)` to
check counts, capacity, slot compatibility and the format version. This
validates structure. The host still owns the item catalog and decides
who may transfer, create or consume each item.

See [economy](game-economy.md) for vendor transfers and
[crafting](game-crafting.md) for recipes.

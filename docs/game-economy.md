# Economy · experimental 1.7

Give each participant an [inventory](game-inventory.md) and a balance for
each currency they accept. Store prices and balances in integer minor
units. A zero balance still permits incoming transfers.

```js
import {createInventory} from '@lowtolerance/taf/game/inventory'
import {createTrader, createVendor, buyItem} from '@lowtolerance/taf/game/economy'

const items = {mail: {slot: 'body'}}
const hero = createTrader({
  inventory: createInventory({items, containers: {bag: 3}}),
  balances: {gold: 12}
})
const vendor = createVendor({
  inventory: createInventory({
    items, containers: {shelf: 2}, stock: {shelf: {mail: 1}}
  }),
  balances: {gold: 0},
  prices: {mail: {currency: 'gold', buy: 8, sell: 4}}
})
const receipt = buyItem(hero, vendor, {
  item: 'mail', count: 1, container: 'bag', store: 'shelf'
})
```

On success, `receipt.hero` has one mail and four gold.
`receipt.vendor` has an empty shelf and eight gold. Pass both returned
accounts to the next transaction. `sellItem` uses the same request shape
and pays the hero four gold per mail. Omit either price to block that
direction. The host chooses the vendor and maintains the price list.
Prices are positive per-unit amounts and the count defaults to one.

## Peer trade

For two ordinary traders, `trade(left, right, request)` accepts the
following paired offer. Both players need to accept the currencies
involved. Each side names its source and receiving container.

```js
const request = {
  left: {container: 'bag', items: {ore: 2}, money: {gold: 1}},
  right: {container: 'chest', money: {silver: 8}}
}
```

Each party must possess what it offers before receiving the other
party's goods or money. Both catalogs must know each exchanged item and
agree on its equipment slot. Each container applies its own stack limits
to the final contents. A transfer can exchange goods between full
containers if the outgoing goods make enough room.

## Host responsibilities

A refused exchange returns `null` and leaves both snapshots intact.
A successful peer exchange returns a frozen pair `{left, right}`. The
host authenticates two distinct participants, confirms the exact offers,
checks the revisions and saves both accounts in **one transaction**.
Reject stale or repeated purchase requests before applying the reducers.
The same rule applies to a vendor and a hero. See [persistent worlds](game-persistent.md).

Use `restoreTrader` and `restoreVendor` for saved JSON. They throw on
malformed accounts. A restored account is a structural snapshot. Always
use the host's current accounts and prices when processing player input.

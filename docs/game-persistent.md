# Persistent worlds and asynchronous play

A board can keep a shared world without keeping an app open for every
player. Use a trusted host to supply identity, a clock in integer
milliseconds, game rules and a compare-and-swap store. A world commits a
move together with its notices, structures, scheduled work, balances and
next input sequence. Callers can return in a new process.

## Leave a gift for the next login

```js
import {openPersistentWorld,createMemoryGameStore} from '@lowtolerance/taf/game/persistent'

const store=createMemoryGameStore()
let time=0
const rules={
  key:'village',game:'gardens/1',store,clock:()=>time,
  initial:{fruit:0},
  update(state,op) {
    if (op.event==='ripe') {
      op.encounter(op.data.owner,{message:'Your tree has fruit'})
      return {fruit:state.fruit+1}
    }
    if (op.data==='plant' && op.build('tree',2,1,{kind:'pear'}) &&
        op.schedule('ripe',op.at+1000,{owner:op.player})) return state
  },
  project:state=>({fruit:state.fruit}),
}
const world=openPersistentWorld(rules)
const gardener=world.connect('Ada')
gardener.act(gardener.read().next,'plant')
gardener.disconnect()
world.close()

time=2000
const reopened=openPersistentWorld(rules)
reopened.advance()
const returning=reopened.connect('Ada')
const {view,notices}=returning.read()
console.log(view.fruit,notices[0].data.message)
returning.ack(notices[0].id)
returning.disconnect()
reopened.close()
```

For a durable board, replace the memory store with
`openGameStore(path,{namespace:'my-board'})` from
`@lowtolerance/taf/game/sqlite-store`. The host owns this [SQLite
handle](game-sqlite-store.md) and closes it after all worlds using it.
The optional adapter never enters the browser or the base game package.

## Host contract

- Use the authenticated account ID for `connect`. The same identity
  supersedes its earlier session everywhere sharing that store. A session
  expires after 60 seconds by default. Set `leaseMs` between 1 and
  86,400,000. Renew while a caller is present and disconnect on logout.
  Closing a world invalidates its handles locally. Durable leases that
  were never disconnected expire even after a crashed host.
- A connection's `read()` returns its expected sequence, private notices
  and the output of `project(state,{player,structures})`. The default view
  is null. It returns null for a disconnected or expired session.
  `world.read()` gives the host the entire committed snapshot. Never send
  this to a client or use caller-provided account names or clocks.
- `act(sequence,data)` takes only the next sequence, beginning at 1.
  A committed action returns true and renews the lease. A stale handle,
  wrong sequence, rejected move or scheduler backlog returns false. Use
  the last submitted sequence for retries. After an uncertain delivery,
  read the next sequence before deciding whether to retry.
- The synchronous reducer receives a frozen previous state and an
  operation. For a player move, `player` is the host identity and `event`
  is null. For a timer, `event` is the scheduled ID and `player` is null.
  Return new state to accept or undefined to reject a move. A thrown
  exception or rejected event leaves the entire transaction uncommitted.
  Validate stored game data with `validate(state)`. Change `game` for
  incompatible rules. Wrong versions and invalid saves fail on open.
- A stale write reruns the operation on a fresh snapshot, up to eight
  attempts. Use deterministic, side-effect-free reducers. Store intent
  inside the transaction and use an idempotent host dispatcher for
  external effects. Keep all state needed by one transaction under one
  key. Independent keys do not share a transaction.

## Run the clock

Call `advance()` from the host's timer and on startup. Re-arm according
to `nextAt` and wake the scheduler when a new earlier event is added.
After shutdown, the next advance or write catches up in due-time order,
breaking ties by ID. The reducer sees the scheduled instant in `op.at`.
`op.schedule(id,at,data,every)` requires a unique ID and a future instant.
Omit the recurrence interval for a one-shot. Repeating events advance
from their previous deadline. Use `op.cancel(id)` to stop a series.

A pass handles up to `batch` events (default 64, maximum 512). When
`pending` is true, yield to other callers and drain another batch before
accepting input. While work remains, connections may return null and
moves can be retried without consuming their sequence. Reads alone never
execute a timer. A host with no running process applies elapsed events on
reopen. No background daemon is installed.

## Persistent interactions

`build(id,x,y,data)` stamps the actor as owner and reserves a unique tile
and ID. `remove(id)` is owner-only for player moves. Timers may remove a
structure according to the game rules. `structures` describes the beginning
of the operation. Check terrain and construction costs in the reducer.

`online(id)` tests the account lease at the operation's time.
`encounter(id,data)` queues a notice for a known offline resident, excluding
the sender. Check its result before awarding an item. A full inbox refuses
a new encounter. Only the recipient can acknowledge the oldest notice by
its exact ID. This supports redelivery until acknowledgment. Settle rewards
in the transaction, independently of how many times the notice is read.

Identifiers use 1–128 ASCII letters, digits, periods, underscores, colons,
slashes and hyphens. Plan for 4,096 residents, 4,096 structures, 512 timers,
64 pending notices per player and a shared 8 MiB JSON record limit. Keep
actions, individual timer payloads, structure data and notice data within
4 KiB each. Bound application history too. Each write validates and replaces
the whole record, so partition unrelated matches by key.

## Try Tidepost

Run `npm run tidepost` or `npm run tidepost:web`. Take the white-capped sailor to the gold flag and press X
to build the lighthouse and offer six credits. C advances eight simulated
hours to Sol's login. Claim with X, follow the exposed sand to the tower and use X
to light the beacon. C brings Nia back to read her mail. A job left open or claimed for 72
hours expires, refunds Nia and resets this example for a new shift. V navigates
automatically, T changes tier, R resets the local example and Q quits.
The offline file simulates both accounts and two fictional boards. It
checkpoints progress in the page's scoped data when storage is available.
The guided HTML version uses precomputed boards and has no saved session.

[Harbor rules](../examples/tidepost/harbor.js) combine [turns and mission
escrow](game-async-play.md) with [ghosts and cross-board results](game-competition.md).
Only the local demo can switch seats. Actual boards must authenticate
their players and peers independently. Run `npm run check:game-persistence`
from the checkout to test an abrupt exit, a new host with no callers,
delivery by a second player and return after another restart in all tiers.

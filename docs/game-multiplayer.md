# Authoritative multiplayer

Use `@lowtolerance/taf/game/multiplayer` to run a match without a renderer.
A host owns the seats, clock and simulation. A client sends actions for its
own seat. It can predict the result while it waits for the host's answer.

## Start a room

```js
import {createGameServer,createGameReplica,replayGame} from '@lowtolerance/taf/game/multiplayer'

const rules = {
  game:'corridor/1', capacity:2, perTick:1, historyTicks:8,
  initial:{entities:[{id:1,x:0,y:0},{id:2,x:9,y:0}],meta:{width:10}},
  validate:dx=>dx===1 || dx===-1,
  update(state,{commands}) {
    const entities=state.entities.map(actor=>({...actor}))
    for (const {player,data} of commands) {
      const actor=entities.find(e=>e.id===player)
      if (actor) actor.x=Math.max(0,Math.min(state.meta.width-1,actor.x+data))
    }
    return {entities,meta:state.meta}
  },
}
const host=createGameServer(rules)
const alice=host.join('alice')
const bob=host.join('bob')
const view=createGameReplica()
function receive() {
  const packet=alice.read()
  if (packet && view.apply(packet)) alice.ack(packet.revision)
}
receive()
alice.input(1,1,view.state.tick)
bob.input(1,-1)
host.step()
receive()
const saved=host.recordingData()
host.close()
const final=saved && replayGame(saved,rules)
```

The example assigns two fixed seats at startup. Games with departures or
mid-match joins should use the `players` roster in each update to spawn and
retire their own actors. A player ID increases throughout a match. A later
arrival never inherits an earlier player's ID. Spectator IDs are zero.

## Run a match

1. Use the host's authenticated account key in `join` and `resume`. Keep
   the resulting connection on the host. The caller cannot select another
   seat through a move. Keys, lobby modes and versioned game names allow
   1–128 ASCII letters, digits, periods, underscores, colons, slashes and
   hyphens. An unavailable seat returns null.
2. For a lobby, call `createMatchmaker({size:4,minimum:2})`, then
   `join(identity,mode)` and `ready(identity)` on that queue. `take(mode)`
   removes the first ready group in arrival order once at least two are
   ready. `ready(identity,false)` and `leave(identity)` withdraw readiness
   and membership respectively. The default minimum equals the group size.
3. Call `link.input(sequence,action,seenTick)` with the client's last observed
   tick. Only the exact next sequence is accepted, starting at one. A
   rejected action returns false without consuming its sequence. Check
   `link.next` for the next expected number and `link.processed` for the
   last **committed** number. Check legal moves against the current world
   inside the reducer. A syntactically valid action may still hit a wall.
4. Advance the shared room once per simulation tick. The reducer receives
   immutable state and a turn containing `tick`, `players`, `commands` and
   `at(tick)`. Commands are ordered by player ID, then sequence. For a late
   hit, inspect `at(command.seen)` and apply the outcome to current state.
   The server rejects future, expired and pre-join ticks. Limit rewind to
   your game's tolerance and check that this viewer could see the target.
   A thrown update leaves the tick and queues intact. Keep external effects
   outside the reducer so retrying a step is safe.
5. Call `link.read()` for a viewer. Use `include(viewer,entity,state)` for
   interest filtering and `describe(viewer,state)` for public metadata.
   Both default to full visibility. Keep private fields off visible entities.
   Join with `{spectator:true}` for a read-only connection. A spectator
   receives null until `spectatorDelay` ticks are available. Both filters
   operate on the selected historical frame.
6. Acknowledge a revision **after** the client applies the packet.
   `link.resync()` forces a full frame. See [replication](game-replication.md)
   for delta snapshots, remote interpolation, prediction, reconciliation
   and separate reliable and disposable messages. Keep transport delivery
   acknowledgements separate from processed input numbers.
7. On a dropped transport, call `link.disconnect()`. The old handle stops
   working. A reserved player remains in the roster, including any accepted
   inputs. The same authenticated player can call `host.resume(identity)`
   before the grace period expires. Start a fresh replica on this new
   stream and use the returned sequence numbers. Spectators disconnect
   immediately. For an intentional exit call `link.leave()`. Close the
   room and release the host's timer and sockets when the match ends.

## Limits and recording

Each state contains up to 4,096 unique positive entity IDs with finite X
and Y, optional Z and JSON attributes. Provide `meta` even if it is null.
Keep state within 1 MiB and commands within 4 KiB. Use plain bounded JSON
with no custom serializers or reserved prototype keys. The host accepts
up to 256 players and 1,024 spectators, defaulting to 4 and 8. Defaults
are four commands per player per tick (maximum 16), 30 ticks of history
(maximum 120), no spectator delay and 120 ticks of reconnect grace.

The log contains the initial state, tick rosters and commands, including
data hidden from individual viewers. Protect it as host data. Its default
budget is 4 MiB. Set `recordBytes` to zero to disable it or up to 16 MiB
to expand it. When the budget runs out, `recording` becomes false and
`recordingData()` returns null. Live play continues. Keep seeds and other
state in the simulation, pin the rules version in `game`, and pass the
same deterministic update and validation to `replayGame`. Its optional
`onFrame` callback receives each reconstructed tick. Only load recordings
from sources trusted by the host. Structural checks cannot establish who
played a match.

## Check a real connection

Run `npm run check:game-network` from the checkout. A worker runs the
[Echo Vault rules](../examples/echo-vault/vault.js) with four TCP clients
and one delayed observer on an ephemeral loopback port. The harness
discards one application packet, forces a prediction error, requests a
keyframe and reconnects a player. It verifies every frame against a
separate replay and prints digests of the state, tier renders and stereo
cues. This uses a test clock and synthetic tickets. An internet service
must supply its own secure transport, authentication, bounded framing,
timeouts, admission policy and slow-client handling.

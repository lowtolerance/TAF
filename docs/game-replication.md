# Game replication and prediction

Give each authenticated player and spectator a separate stream. The
[game server](game-multiplayer.md) already creates one for each connection.
Use `connection.read()` and `connection.ack(revision)` there. For a custom
host, use the same stream directly.

## Reuse public changes safely

A room can share frozen entity lists and movement arrays for the same
simulation snapshot, ordered visible IDs and acknowledged projection. Each
read still evaluates the host's visibility policy and `describe` callback.
Keep private inventory in that callback. A snapshot's default `meta` is public.
Connection identifiers, revision counters, ACK history and resynchronization
remain per connection. A stalled peer cannot select another peer's baseline.
Room caches hold up to 16 projections and 16 patches per selected snapshot
and clear on step or close. Custom streams retain their own copies.

## Send only what this viewer can see

```js
import {createGameStream,createGameReplica} from '@lowtolerance/taf/game/multiplayer'

const stream = createGameStream()
const replica = createGameReplica({streamId:stream.streamId})
const snapshot = {
  tick:10,
  entities:[{id:1,x:5,y:6,team:1},{id:2,x:40,y:7,team:2}],
  meta:{score:2},
}
const visible = actor => actor.team===1 || actor.x<20
const first = stream.publish(snapshot,visible)
if (replica.apply(first)) stream.ack(replica.revision)

snapshot.tick++
snapshot.entities[0].x = 7
const next = stream.publish(snapshot,visible)
if (replica.apply(next)) stream.ack(replica.revision)
const halfway = replica.interpolate(.5) // Actor 1 at x=6
```

The example passes packets and acknowledgements directly. A network host
can encode them as JSON, send them through its authenticated transport and
acknowledge successful application on the receiving side. Keep the packet
revision, simulation tick and player input sequence separate. Reject old
connections at the transport boundary. The process-local default stream ID
distinguishes streams within one host lifetime. Supply a distinct
`streamId` of 1–128 characters when multiplexing multiple hosts.

- Use a nondecreasing integer tick and positive, unique, stable integer
  entity IDs. Never recycle an ID for a different actor within the stream.
  Entities require finite X and Y coordinates, with optional Z. The host
  can include more JSON fields, such as heading and animation state.
- An interest predicate runs on each frozen row and returns a boolean.
  A visible row includes every attribute on that row. Project private
  attributes and private metadata out before publishing. Metadata is sent
  in full on every packet. Server hosts can use `describe` to select it.
- A packet with `base:0` contains the full visible set. A delta names an
  acknowledged revision. Complete new or changed rows go in `entities`.
  A position-only change becomes `[id,x,y]` or `[id,x,y,z]` in `moves`.
  `removed` lists IDs that left the visible set. Every change refers to
  the specified base, so a dropped intermediate packet is harmless.
- `replica.apply(packet)` returns false for stale revisions, a different
  stream, invalid payloads or a missing base. Rejection keeps the previous
  snapshot and revision intact. An unbound replica binds on the first
  accepted keyframe. Acknowledging an old or unknown revision returns false.
  Both ends retain 16 revisions by default. Choose matching `capacity`
  values from 1 through 64. An expired sender baseline forces a keyframe.
- To recover immediately on the same stream, call `replica.reset()` and
  request `stream.reset()` or `connection.resync()`. The stream keeps its
  revision counter. The replica keeps its revision watermark and stream ID.
  After `server.resume(identity)`, use a **new replica** for the new stream.
- `state` and `interpolate(alpha)` return null before the first frame.
  State rows are sorted by ID. For remote actors choose alpha from 0 to 1
  between the previous accepted pose and the latest. Only position blends.
  The new visible set applies immediately, including disappearances and
  spawns. The host owns render timing. Use the same positions for ANSI
  cells, richer color tiers and pixel sprites.

## Predict the controlled actor

```js
import {createPredictor} from '@lowtolerance/taf/game/multiplayer'

const pilot = createPredictor({
  initial:{x:0},
  step:(state,input) => ({x:state.x+input.dx}),
})
pilot.predict(1,{dx:2})
pilot.predict(2,{dx:3})
pilot.reconcile(1,{x:1}) // A wall limited the first move
console.log(pilot.state.x,pilot.pending) // 4, 1
```

Use the server's movement rules inside the synchronous reducer. Inputs
and prior states are frozen. Keep effects and networking outside the
reducer because replay can call it again. Send only player commands to
the server. Choose the starting `sequence` from the processed input prefix,
default zero. On each new command use the next player sequence number.
A stale sequence or full history returns false. The queue holds 64
unconfirmed commands by default, configurable from 1 to 1,024.

After accepting an authoritative frame, reconcile with **the last processed
input sequence for this player at that frame**. Drop that prefix, restore the
authoritative state and replay the remaining commands. An unchanged sequence
can carry a newer state if the environment moved. Apply frames in revision
order. Invalid acknowledgements return false. A reducer error propagates
without replacing the previous state or pending queue.

## Send reliable events and disposable effects

```js
import {createGameChannel} from '@lowtolerance/taf/game/multiplayer'

const sender = createGameChannel()
const receiver = createGameChannel()
sender.send({kind:'objective',id:3})
sender.send({kind:'spark',x:9,y:1},{reliable:false})
const messages = receiver.receive(sender.flush())
sender.receive(receiver.flush()) // Return the acknowledgement
```

Use one paired channel per connection with matching `capacity` from 1 to
64 entries per lane, default 32. A reliable send returns its positive lane
sequence or zero if the queue is full. Handle backpressure in the host.
`pending` counts reliable entries. Every flush resends the outstanding
prefix and includes the local acknowledgement. Flush regularly in both
directions, even when one side has nothing to say.

Disposable sends evict their oldest queued entry at capacity. A flush
consumes those entries even when the transport drops the packet. The
receiver skips duplicates and stale effects. It returns new reliable
payloads in order, followed by new disposable payloads in order. Use
explicit event kinds in your payloads. Invalid packets and gaps in the
reliable sequence return null without updating either lane. A channel
acknowledges delivery only. Game command processing has its own sequence.
On reconnect, obtain current state from the server and start a fresh pair.

## Data limits

Use plain JSON records, dense arrays, booleans, finite numbers, strings and
null. Cycles, accessors, prototype keys and `toJSON` are rejected. State and
individual payloads support up to 32 levels. A snapshot or predicted state
can encode up to 1 MiB of UTF-8 JSON. A snapshot holds up to 4,096 entities.
A delta packet allows another 128 KiB for removals and its envelope.
Reconstruction checks the whole snapshot limit again. Each predictor input
and channel payload is limited to 4,096 bytes. Invalid local data throws.
Bound transport frames before parsing and validate application-specific
fields before acting on them. Generic types describe the expected schema.

# Shared store

Keep one copy of the state on the host, send it to each client once, then send only changes. This is experimental. The module works over any ordered transport, but no TAF session or client negotiates it yet.

```js
import {createStoreHost, createStoreReplica, drawStoreView} from '@lowtolerance/taf/store'

const host = createStoreHost()
const room = host.scope('chat/main', {topic:'value', who:'map', log:{list:200}})
const link = host.connect({write: text => socket.write(text), allow: name => mayRead(caller, name)})
link.subscribe('chat/main')
room.commit(tx => { tx.append('log', {h:'Ada', t:'hello'}); tx.patch('who', '1', {typing:false}) })
```

A commit is encoded once and the same text goes to every subscriber. Pass client messages to `link.receive(text)`, and call `link.drain()` when a full transport has room.

## Choosing a field

| Kind | Holds | When a caller falls behind |
| --- | --- | --- |
| `value` | one JSON value | gets the latest |
| `map` | rows by id, changed with `put`, `patch`, `remove` | gets the latest of each changed row |
| `{list:n}` | the last n rows | gets every row still held, in order |

Put positions, meters and presence in values or maps. Put chat and combat events in a list long enough to cover the longest stall you accept.

## Scopes are the privacy boundary

Everything in a scope can be read by everyone subscribed to it, whatever the view shows. Give private state its own scope per caller. Keep hidden game data out of the store, or in a scope only the host reads. `allow` runs for every subscription, including those a client requests. Call `link.recheck()` after an access change. What a client already received cannot be recalled.

## Recovery

A connection is a position in the log, not a queue. While a transport is full nothing is stored for it, and `drain()` sends one merged change. A replica that sees a gap, a bad change or a failed checksum keeps its last good state, reports `stale`, and asks for a snapshot. After a reconnect keep the replica and send `replica.resume()`. Resume requests carry `["o", name, epoch, seq, number]`, where `number` identifies this instance of the scope. A different host epoch, a missing or changed scope number, or a gap longer than `log` commits triggers a snapshot. Upgrade hosts first so older clients can reconnect safely. A failed checksum leaves the state and sequence as they were before that frame until the replacement snapshot arrives.

The checksum is for mistakes, not security. Use an authenticated transport. Hosts should limit how often a client may ask for snapshots.

## Views

A view is data with `{alias.field}` bindings. The client asks for one only if it does not hold that hash. `drawStoreView` draws it from a replica on the client, or from the scopes on the host for any other terminal, with identical cells. There are no expressions. An application that computes its screen in code should keep using the normal session output.

`frameStore` and `storeFrames` carry the text as printable `TAFS1` APC strings.

## Not done

Negotiation and fallback inside `TerminalSession`, a native client, local editing and prediction, and paging long history into the first snapshot.

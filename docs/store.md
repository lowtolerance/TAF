# Shared store

Keep one copy of the state on the host, send it to each client once, then send only changes. This is experimental. The module works over any ordered transport. Applications opt in and negotiate support before sending frames.

```js
import {createStoreHost, createStoreReplica, drawStoreView} from '@lowtolerance/taf/store'

const host = createStoreHost()
const room = host.scope('chat/main', {topic:'value', who:'map', log:{list:200}})
const link = host.connect({write: text => socket.write(text), allow: name => mayRead(caller, name)})
link.subscribe('chat/main')
room.commit(tx => { tx.append('log', {h:'Ada', t:'hello'}); tx.put('who', '1', {typing:false}) })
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

## Integration

Negotiation and fallback inside `TerminalSession`, automatic local editing and paging long history into the first snapshot remain application responsibilities. The prediction API below is opt-in.

## Actions and selectors

Use an action store for a small authoritative state. Publish only the fields each audience can read. Keep large lists in their existing bounded scopes. A reducer returns JSON data and has no external effects. Put timestamps, random choices and IDs into the accepted action before reducing it.

```js
import {createStoreActions, createStoreSelector, createStoreHost} from '@lowtolerance/taf/store'

const host = createStoreHost()
const status = host.scope('room/status', {total:'value'}, {total:0})
const total = createStoreSelector([s => s.counts], counts => counts.active + counts.idle)
const presence = createStoreActions({
  initial: {counts:{active:0,idle:0}},
  allow: ({actor}) => actor.mayManageRoom === true,
  middleware: [({action}) => action.type === 'join'],
  reduce: (state, action) => ({
    counts: {...state.counts, active:state.counts.active + 1}
  }),
  publish: ({state}) => status.set('total',total(state)),
  limit: 32
})
presence.dispatch({mayManageRoom:true}, {type:'join'})
```

Derive the actor from the authenticated session. Never take grants or actor identity from the action. The actor stays on the host. The request reaching `allow` and each middleware gate holds the actor, immutable action, current state and current revision. All gates run synchronously and must return exactly `true`, starting with `allow` which denies by default. Validate each action against the application's schema and limits. The existing scope subscription policy still controls reads.

Dispatch rejects invalid data and nested dispatch. Actions require a nonempty string type of at most 128 characters and fit within 16 KiB. State fits within 1 MiB. Use compact state because every new result is checked, copied and frozen. Unchanged branches preserve identity. A selector remembers its latest inputs, compares them with Object.is, and exposes `recomputations`. Use one selector per projection. Keep projected results immutable.

After a successful reduction the host advances the revision and calls the synchronous `publish` observer with the new state, previous state, actor, action and new revision. A publication error propagates after commit. Resend a fresh projection if needed. Retrying the action could apply it twice. Use one scope commit for changes that readers must see together. Separate scopes have independent revisions.

## Read-only time travel

The host keeps a checkpoint and up to `limit` recent transitions, default 64, maximum 1,024. Use 0 to keep only the current state. Keep the limit small for large states and sensitive applications. History contains the complete actions and states, so keep it private. `at(n)` reads the snapshot for any revision from `oldest` through `revision`. `history` lists the retained transitions. `replay(n)` reruns the reducer from the checkpoint through n, defaulting to the current revision. It reports the first divergent revision. Neither operation dispatches, calls policy or publication hooks, or changes live state. History is local to this process.

## Optimistic input and correction

Use one predictor per caller and ordered input stream. The reducer can model typing or movement on the client. The server decides what actually happened.

```js
import {createStorePrediction} from '@lowtolerance/taf/store'

const draft = createStorePrediction({
  initial: '', reduce: (text,action) => text + action.ch
})
const first = draft.predict({type:'type',ch:'a'})
const second = draft.predict({type:'type',ch:'b'})
// After sending first and second through the application's input transport,
// the server capitalizes the first letter. The prediction now reads Ab.
draft.reconcile({state:'A', revision:1, ack:first.id})
// The server declines the second letter. The prediction now reads A.
draft.reconcile({state:'A', revision:1, ack:second.id})
```

Send each returned request in order. Bind its ID to the authenticated stream. Process each ID once, reject gaps, and re-send the current acknowledgement for duplicates. In the caller's private scope publish the last processed ID as `ack` together with the authoritative projection and its revision in one commit. Advance ack for accepted and rejected inputs. Whenever authoritative state changes advance revision too. A catch-up may combine several acknowledged inputs into one update. No protocol change is required. The application supplies the input transport and idempotency policy.

Reconciliation ignores stale or duplicate updates and replays only unacknowledged actions. Invalid acknowledgements and failed reductions throw without changing either state. A full queue (64 by default, maximum 1,024) rejects new predictions. Pause input or wait for acknowledgement. Keep reducers total for valid actions even after correction, for example when a movement is now blocked. After a new host epoch, a replaced scope, or an irrecoverable conflict, start a fresh predictor with the authoritative initial state, revision and ack. Discard inputs from the old stream. See `test/store-actions.test.js` for the end-to-end TAFS1 example.

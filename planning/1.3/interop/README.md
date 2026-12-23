# W5c · Cross-app interaction experiment

Use @lowtolerance/taf/interop from the development pack. See [the host contract](../../../docs/foundations.md).

This standalone 1.3 prototype runs on one trusted host. It does not change the
TAF runtime, the published package or any real BBS. Run the tests from the
repository root with Node 22.5 or newer.

```sh
node --test planning/1.3/interop/interop.check.mjs
```

## Two callers, two apps

The host chooses every tenant, principal, app, invocation lifetime and grant.
Give each trusted application only its own port. Keep the hub private. Use
opaque IDs for authorization and resolve display names separately in real apps.

```js
import { createHub } from './planning/1.3/interop/index.js';

const hub = createHub({
  canSee: (viewer, subject, tenant) =>
    tenant === 'local' && viewer === 'Alex' && subject === 'Finch',
});
const dcc = hub.open({user:'Finch', app:'dcc', grants:['presence','offer']});
const board = hub.open({user:'Alex', app:'nightline', grants:['watch','join']});

let friends;
const refresh = () => { friends = board.snapshot(); };
const stop = board.watch(refresh);
refresh();
dcc.enter(({user}) => user === 'Alex'); // Demo admission policy
await Promise.resolve(); // Coalesced presence invalidation

// Only call this in response to a deliberate command outside a text editor.
function join(invite) {
  return board.join(invite);
}
// A UI can now display friends[0] and bind join to that exact invitation.

stop();
board.close();
dcc.close();
```

- **Presence.** Subscribe before reading. A watcher gets the latest local
  revision in a microtask when the filtered rows change. Read a fresh snapshot
  on each invalidation. There is one row per principal and app across devices.
  A port can enter without an offer. Calling `enter` again replaces the lease
  and its actions. Use `renew()` for heartbeats and `leave()` for departure.
- **Expiry.** The default lease lasts 60 seconds. Inject a monotonic `now`
  in milliseconds and set `leaseMs` for deterministic tests. The host calls
  `hub.sweep()` on policy changes and periodically to expire inactive leases.
  Snapshots and joins also check freshness. The hub starts no polling loop.
- **Actions.** Visibility defaults to denied. The host's synchronous, pure
  `canSee` policy filters both presence and event delivery within a tenant.
  A joining port needs both watch and join grants. A token belongs to one
  port and one offer. Admission rechecks visibility and reserves that token
  before calling a synchronous handler. Return true to admit or false for
  capacity. Outcomes are `joined`, `busy`, `expired`, `denied` or `unavailable`.
  Each attempt consumes the invitation, even on failure. Reissue an offer
  explicitly. The destination owns party membership and cross-device deduplication.
- **Events.** The host supplies separate `publish` and `subscribe` topic arrays
  to `open`, up to 16 each. For example, `port.publish('dcc.news.v1', 'Ready')`
  delivers a frozen `{topic,user,app,text}` to each authorized
  `port.subscribe('dcc.news.v1', fn)` listener. The returned function removes
  that subscription. Render text literally. Never interpret a notice as a
  command. The only payload schema here is a string without terminal controls.
- **Limits.** Up to 256 ports, one watcher per port, one listener per topic,
  4 KiB per serialized event and 64 queued events per port. Delivery runs in
  order on the next immediate turn and drops newest excess events. No durable
  replay. Use `hub.stats()` for aggregate counts. Keep handlers short. Callback
  failures are counted, but CPU-heavy or asynchronous work needs separate host
  controls. This experiment scans active ports on presence changes. It has no
  throughput or latency qualification.
- **Lifecycle.** Bind an optional `signal` at open or call `close()` on exit,
  revocation and generation replacement. Closing cancels pending delivery and
  clears leases. Open a fresh port on reconnect. These are trusted callbacks,
  without hostile-code containment, automatic migration or remote transport.
  A remote DCC bridge, rate controls, manifest binding, full input handling
  and live-generation verification remain separate work.

## Transient notices

Use `port.notify(topic, text, {level:'info',ttlMs:5000})` with the existing topic grants and subscription. Subscribers check `event.kind === 'notice'`. Info and warning notices allow 256 characters and 1–60,000 ms of queue lifetime. The hub rechecks policy and expiry before dispatch. The receiving app owns display and dismissal. Text never grants an action. Run `node --test planning/1.3/interop/notice.test.js` as well as the original checks.

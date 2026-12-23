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

## Spectator views

Try a synthetic race and mail app on one trusted host. With no arguments only the notice appears. Each argument supplies an explicit presentation choice.

```sh
node planning/1.3/interop/spectator.mjs
node planning/1.3/interop/spectator.mjs pip full
node planning/1.3/interop/spectator.mjs full
node --test test/services/live-views.test.js
```

1. Host policy checks both `canSee` and `canView` within the same tenant. Both default to deny. Use synchronous, pure checks of the viewer, source, topic and selected mode. Include caller preferences and the source's permission to broadcast. A publisher needs presence, share and publication rights. A viewer needs watch, spectate and subscription rights.
2. The source calls `enter()`, then `shareView(topic,text,{ttlMs})`. Give `feed.update(lines)` only public spectator content. Apply any game-specific filtering or delay before publication. All recipients see the same approved data. Limit each update to 1–24 literal lines of at most 256 UTF-16 units each, 4 KiB of serialized lines total. No input route, raw terminal bytes or game handles cross the boundary.
3. A notice with `event.view` offers a receiver-specific token and permitted modes. Bind a command only after the caller sees the prompt and acts outside a text editor. Call `viewer.openView(token,mode,invalidate)` once. A failed attempt consumes the token too. Ignore missing or expired actions. The most recent 16 offers per receiver are retained at most. Ordinary `notify()` text cannot specify an action.
4. Use `view.read()` on every repaint. It returns frozen public lines, revision and mode, or undefined after revocation. Draw the compact subset in a panel for `pip`, or give the same feed the whole view for `full`. Call `view.setMode(mode)` on the next explicit choice. The receiver owns the layout, clipping, overlay focus, plain text and return to its previous UI. Neither mode starts a new session or grants gameplay access.
5. Each port can publish one feed and watch one feed at once. Replacement retires its predecessor. A feed stores the latest frame and coalesces invalidations, even with a delayed subscriber. Keep the invalidator short. An accepted view can outlast the notice TTL while the publisher renews its presence. Sweep periodically and on policy changes. Loss of permission, lease, subscription or invocation invalidates the view. Use `view.close()` to dismiss, `feed.close()` to stop broadcasting, and close the ports on teardown.

This API handles in-process delivery. External game authorization, remote transport, spoiler delay and actual application rendering remain host responsibilities.

### Try the terminal handoff

Run `node src/dev/cli.js start examples/spectator/app.js` in a 40×16 or larger terminal. The synthetic scoreboard and mail app use the same in-memory hub. No host configuration, external accounts or remote service are needed.

Press **P** to watch in a small panel, **E** to edit a reply and **Esc** to hold it. The scoreboard keeps updating while you type. Press **F** for the full view, then **P** to shrink it or **Esc** to dismiss it. **R** issues another invitation and **Q** exits outside the editor. The unsent reply stays in memory until exit. Run `node --test test/ui/spectator.test.js` to exercise the handoff with a synthetic clock.

### Revocation and delivery under pressure

The 64-item limit applies to each port's waiting items plus callbacks that
have started and have yet to settle. A callback can publish another notice,
which waits until the next immediate turn. One blocked port cannot borrow
another port's capacity. `hub.stats().dropped` counts overflow and notices
that expire at dispatch. Cancelled work is removed separately.

Call `hub.sweep()` when the host changes permissions, even if the change is
temporary. It retires waiting events and notices that lose visibility and
narrows pending view invitations to the modes still permitted. This includes
later items in a batch already being delivered. Restoring permission cannot
revive cancelled work. Unsubscribe releases the waiting slots for that
listener. A replacement broadcast removes older queued invitations from
that publisher before capacity is checked. A queue full of unrelated work
can still reject the new invitation.

Callbacks receive only their documented arguments. Capture application
state explicitly or pass a bound method. Supply spectator lines in a dense
array of strings. Accessor slots and sparse arrays are rejected. Iterators
are ignored. The host still runs trusted code. A sweep cannot undo a
callback that has already started. Check the invocation signal before
committing work across an asynchronous boundary and dispose the invocation
on exit.

Run `node --test test/services/interop-lifecycle.test.js` to exercise a
200-subscriber storm, stalled and failing handlers, policy changes during
dispatch, repeated broadcast replacement and 100 invocation retirements.
The checks use a fixed clock and explicit event-loop turns.

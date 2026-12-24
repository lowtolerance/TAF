# TAF 1.3 application and host APIs

TAF 1.3.0 includes optional mouse input and the 1.2 live runtime. Hosts grant capabilities independently to each caller.

## A host and two callers

```js
import {createHub} from '@lowtolerance/taf/interop';

const hub = createHub({canSee:(viewer, subject) => viewer==='pat' && subject==='lee'});
const lobby = hub.open({user:'pat',app:'example.lobby',grants:['watch','join']});
const room = hub.open({user:'lee',app:'example.rooms',grants:['presence','offer']});
room.enter(({user}) => user==='pat');
const invitation = lobby.snapshot()[0]?.invite;
if (invitation) console.log(lobby.join(invitation));
room.close();
lobby.close();
```

In a real host derive identities and grants from verified sessions. Never accept principal or app IDs from a caller. Give apps only their own port and scoped services. The hub, catalog, adapters and storage factory stay with the trusted host. These are cooperative APIs inside a process. They do not sandbox untrusted code.

- **Lifetime** — from @lowtolerance/taf/host use createInvocation({tenant,user,app,generation,signal},providers) per launch. Optional providers are preferences and data stores, interop with a hub and grants, and audio options. Pass only the returned services to the app. A parent abort or dispose() revokes that invocation. Await run(work) for a final stale-result check. Backends must also honor cancellation before committing external effects. Authentication, migration and generation cutover remain host responsibilities.
- **Interop** — supply a tenant, abort signal and explicit visibility policy. Deny by default. A watch callback invalidates a previous read. Each watcher receives one callback at a time. Changes during an asynchronous callback trigger one follow-up with the latest revision when the callback settles. Refresh on demand, renew present callers and sweep after policy or time changes. Consume a one-use invitation only after a caller acts. The synchronous offer checks target eligibility again. Notices use explicit versioned publish and subscribe lists. Pair every cue with visible text. Check hub.stats() for delivery failures and drops.
- **Discovery** — import createCatalog and parseManifest from @lowtolerance/taf/manifest. Bind preinstalled functions using a Map of ID to {entry, version, app}. The policy returns a fresh Map of allowed services, or undefined. Discovery and launch recheck bindings and transitive dependency grants. Use a side-effect-free policy. Allocate per-invocation resources at launch and abort them on teardown. No downloaded code or arbitrary entry paths.
- **Storage** — @lowtolerance/taf/settings exports createSettings and sqliteSettings. Open a handle with {tenant,app,user,kind,signal}. Preferences and data have separate records. Use update(schema, (old, previousSchema) => next) for synchronous JSON changes or migrations. Empty records have schema 0 and null data. Writes use compare-and-swap. When saving an earlier edit, pass {expectedRevision} as the third argument to update. On conflict, reread before retrying. Exceptions, abort, downgrade and over-quota writes leave the previous record intact. Default quota is 16 KiB per record including metadata. The memory adapter is ephemeral. For durability pass {adapter:sqliteSettings(db)} with a host-owned DatabaseSync connection. Keep blocking work outside animation and input callbacks. Store neither secrets nor session checkpoints here.
- **Locale** — @lowtolerance/taf/locale exports createLocale({locale,fallback,timeZone,catalogs}). Use canonical language tags and keys like app.friends. Templates take named braces and optional plural forms keyed by count category. Selection follows exact locale, language, fallback, then the key. Use number and date for formatting. Apply @lowtolerance/taf/term/measure separately to clip whole graphemes for UTF-8 or CP437. RTL layout remains unqualified.
- **Input** — Use [mouse input](widgets.md#enable-mouse-input) with `runView` or `ui.openPointer()`. For a standalone host, `@lowtolerance/taf/term/events` decodes SGR, legacy reports and optional bounded bracketed paste. Keep paste as literal data. Use one reader per connection.
- **Accessibility** — call createView().describe() on the mounted controller for a detached, ordered list in the active modal scope. Give controls accessibleLabel text. For an imperative surface supply describe() to return its current text on demand. Unlabelled surfaces without a description are decorative. Use themes.contrast for high contrast. Confirmation options accept localized title, accept, cancel and resize text. Form messages support required and protectedError. Password values are omitted. Other text may be private. Do not log transcripts. Use renderPlain and createAnnouncer from @lowtolerance/taf/ui/semantics. Poll for status changes on host updates, including after a burst. Set motion mode off for a static view. Assistive-client trials and pre-login selection remain release checks.
- **Commands** — use createCommands from @lowtolerance/taf/ui/commands once per focus scope. Each entry has a namespaced id, label, run callback and optional key and enabled predicate. Use list() for menus, dispatch(key) for unhandled shortcuts after editing, and invoke(id) for named actions. Each activation rechecks availability. Pass the invocation signal for revocation.
- **Reading** — @lowtolerance/taf/ui/document exports createDocument([{id,text}]). Use find(query,after) or a saved {id,offset} as the anchor for viewport({width,height,profile,anchor}). The anchor counts UTF-16 source units. Reflow selects its enclosing row, even if encoding changes. Page forward with next. Plain literal blocks are limited to 8192 units each, 1024 blocks, 262144 total units and a 300 by 120 viewport. Formatted documents, lazy streaming and bookmarks in host storage can build on this API.
- **Motion** — [views](views.md) covers Timeline and motion.play(). A draw can compose one visible viewport of replacement cells up to 262144, with one more such allowance for interrupted snapshots. Excess layers cut immediately. Inspect motion.stats() for cells and cuts. Keep controls outside decorative surfaces. See [panels](panels.md) for scoped actions and reading order.
- **Audio** — @lowtolerance/taf/audio exports createAudio. Silence is the default. Pass granted, consent and individual effects, music and ambience flags with an asset allowlist and a synchronous, nonblocking adapter. Check supports(channel) before play(id,{channel}). Voices share the same limit. start(token,id,ended,{channel,level}) must arrange finite playback and signal completion. Optional pause and resume must be paired, otherwise pausing stops the voice. Optional setLevel(token,level) supports intermediate levels between zero and one. Zero stops that channel. stop(token) releases it. Use mute, stopAll before a transfer, then abort or dispose at teardown. Adapter loss is silent. No playback backend is installed.

## Application descriptors

The [CLI check](development.md) and `parseManifest` accept up to 8 KiB of JSON. This minimal descriptor targets the 1.3.0 API.

```json
{"schema":1,"id":"example.reader","label":"Reader","version":"1.0.0","taf":"^1.3.0","entry":"reader"}
```

Use a dotted lowercase ID, a symbolic entry, a visible ASCII label of up to 32 characters and three numeric version components. The TAF target accepts an exact version or a compatible 1.x caret range. Unknown fields are rejected.

| Optional fields | Meaning |
| --- | --- |
| `requires`, `optional` | Separate lists of service names. Discovery requires grants for every required service. |
| `actions`, `panels`, `events`, `locales` | Short identifiers, versioned topics such as `example.news.v1`, and locale tags. Each list has at most 16 distinct values. |
| `dependencies` | Object mapping up to 16 other app IDs to exact versions. The host checks the entire graph. |
| `storageSchema`, `lifecycle` | Positive storage schema number and an object with `policy` set to `drain` or `resume`. Resume requires a positive `checkpointSchema`. |
| `accessibility` | An object with the boolean `plain` to declare a plain presentation. Test that presentation with the intended clients. |

## Qualification

Run npm run verify from the checkout. The package test compiles and executes an external TypeScript consumer against an offline tarball. Run node scripts/bench-presence.js and node scripts/bench-transition.js for local measurements. The deterministic tests enforce call and allocation limits independently of machine speed. Transport byte budgets, end-to-end latency, real screen readers, reconnect and transfer behavior require qualification against the approved runtime.

## Detect the caller's terminal

A terminal name is only a hint. SyncTERM can show 24-bit color and Sixel graphics, but its name alone gets 16 colors. Ask before creating the session:

```js
import { TerminalSession } from '@lowtolerance/taf/session';
import { detectClient } from '@lowtolerance/taf/term/client';

async function connected(transport) {
  const caps = await detectClient(transport);
  const session = new TerminalSession(transport);
  // caps: encoding, color, blocks, sixel, mouse and, if it said, client.name
}
```

| Setting | How it is found |
| --- | --- |
| `encoding` | Print `é` as UTF-8 and see how far the cursor moved |
| `color` | Raised to `'truecolor'` if the terminal kept a 24-bit color, is known to support it, or is a SyncTERM with an extended palette. Never lowered |
| `sixel` | `true` only if the terminal lists it |
| `mouse` | `'sgr'` only if the terminal confirms it. The session then allows mouse input in views that ask for it |
| `blocks` | `'quadrant'` for UTF-8, `'half'` for CP437. No terminal can report its font, so `'sextant'` is always a choice |

- Detection takes one or two round trips. A terminal that never answers keeps its name-based profile after `timeoutMs` (1000 by default). A `dumb` terminal is not asked.
- Pass `{choices}` for settings the caller picked. They win over detection. They are plain JSON, so a host can save them per device. Use `clientCaps(caps, choices)` to apply them without asking.
- Anything typed during detection becomes the session's first input.
- Call it once, before the session and before drawing. Encoding cannot change during a session. Applications do not see these values. Grant what an app needs as a service.

# 1.3 API preview

These opt-in APIs are in a private development pack. The package retains its baseline version. This branch does not promote a release, change host defaults or adopt the 1.2 runtime.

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

- **Interop** — supply a tenant, abort signal and explicit visibility policy. Deny by default. A watch callback invalidates a previous read. Refresh on demand, renew present callers and sweep after policy or time changes. Consume a one-use invitation only after a caller acts. The synchronous offer checks target eligibility again. Notices use explicit versioned publish and subscribe lists. Pair every cue with visible text. Check hub.stats() for delivery failures and drops.
- **Discovery** — import createCatalog and parseManifest from @lowtolerance/taf/manifest. Bind preinstalled functions using a Map of ID to {entry, version, app}. The policy returns a fresh Map of allowed services, or undefined. Discovery and launch recheck bindings and transitive dependency grants. Use a side-effect-free policy. Allocate per-invocation resources at launch and abort them on teardown. No downloaded code or arbitrary entry paths.
- **Storage** — @lowtolerance/taf/settings exports createSettings and sqliteSettings. Open a handle with {tenant,app,user,kind,signal}. Preferences and data have separate records. Use update(schema, (old, previousSchema) => next) for synchronous JSON changes or migrations. Empty records have schema 0 and null data. Writes use compare-and-swap. On conflict, reread before retrying. Exceptions, abort, downgrade and over-quota writes leave the previous record intact. Default quota is 16 KiB per record including metadata. The memory adapter is ephemeral. For durability pass {adapter:sqliteSettings(db)} with a host-owned DatabaseSync connection. Keep blocking work outside animation and input callbacks. Store neither secrets nor session checkpoints here.
- **Locale** — @lowtolerance/taf/locale exports createLocale({locale,fallback,timeZone,catalogs}). Use canonical language tags and keys like app.friends. Templates take named braces and optional plural forms keyed by count category. Selection follows exact locale, language, fallback, then the key. Use number and date for formatting. Apply @lowtolerance/taf/term/measure separately to clip whole graphemes for UTF-8 or CP437. RTL layout remains unqualified.
- **Input** — @lowtolerance/taf/term/events exposes an explicit decoder with opt-in SGR pointer and bounded bracketed paste. Bump the layout revision on focus, modal or resize changes. Keep paste as literal data. Existing session readers still own live input.
- **Accessibility** — call createView().describe() on the mounted controller for a detached, ordered list in the active modal scope. Give controls accessibleLabel text. Unlabelled surfaces are decorative. Password values are omitted. Other text may be private. Do not log transcripts. Use renderPlain and createAnnouncer from @lowtolerance/taf/ui/semantics. Poll for status changes on host updates, including after a burst. Set motion mode off for a static view. Assistive-client trials and pre-login selection remain release checks.
- **Motion** — [views](views.md) covers Timeline and motion.play(). A draw can compose one visible viewport of replacement cells up to 262144, with one more such allowance for interrupted snapshots. Excess layers cut immediately. Inspect motion.stats() for cells and cuts. Keep controls outside decorative surfaces. See [panels](panels.md) for scoped actions and reading order.
- **Audio** — @lowtolerance/taf/audio exports createAudio. Silence is the default. Pass granted, consent and effects explicitly with an asset allowlist and a synchronous, nonblocking adapter. start(token,id,ended) must arrange finite playback and signal completion. stop(token) releases it. Use mute, stopAll before a transfer, then abort or dispose at teardown. Adapter loss is silent. No playback backend is installed.

## Qualification

Run npm run verify from the checkout. The package test compiles and executes an external TypeScript consumer against an offline tarball. Run node scripts/bench-presence.js and node scripts/bench-transition.js for local measurements. The deterministic tests enforce call and allocation limits independently of machine speed. Transport byte budgets, end-to-end latency, real screen readers, reconnect and transfer behavior require qualification against the approved runtime.

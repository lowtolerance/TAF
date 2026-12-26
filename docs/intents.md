# Navigation and application intents

Open a help topic, visit a door or ask another app to display a document. The caller keeps the same terminal session. The host selects trusted code, checks both applications and gives the child its own grants. Returning from the child restores the parent. The wire format and manifest schema stay unchanged.

Choose the API that matches the job.

| Need | API |
| --- | --- |
| Caller-local paths, aliases, history and links in an existing app | `@lowtolerance/taf/ui/routes` and `@lowtolerance/taf/ui/link` |
| Discover and invoke signed applications with bounded requests and replies | `@lowtolerance/taf/intents` and the [security host](security.md) |
| Offer a revisioned document or asset to one application | `port.share` and `port.invoke` |
| Notifications, invitations, presence and spectator feeds | The existing `@lowtolerance/taf/interop` hub. Retain its viewer, tenant and delay policies. |

## Link to a destination

For a standalone menu, create one navigator per caller. Register host-approved paths when mounting and call the returned disposers when removing routes. This example assumes a trusted menu host that can check a caller and open a door. Recheck access at the point of use, including after queueing.

```jsx
import {createNavigation} from '@lowtolerance/taf/ui/routes'
import {Link} from '@lowtolerance/taf/ui/link'

const navigation = createNavigation({
  signal: ui.signal,
  authorize: to => host.canVisit(caller, to),
  dispatch: to => host.visit(caller, to, ui.push)
})
const remove = navigation.register({name:'door', path:'/doors/:id'})
const to = navigation.href('door', {id:'arcade'})
const link = to && <Link id="play" navigation={navigation} to={to}
  onUnavailable={showUnavailable} onError={report}>Play</Link>
```

- `canonicalPath` accepts `/` or slash-separated ASCII slugs, each 1–64 characters beginning with a letter or digit. Hyphens and underscores are allowed after the first character. Paths are at most 512 characters and normalize to lowercase. Schemes, encoded escapes, fragments, queries, traversal and trailing slashes are rejected. Decode and validate any external origin and public prefix in the trusted host. TAF does not expose an HTTP listener or modify browser history.
- Register a lowercase static path or a static prefix with one final named parameter. The URL must supply that parameter. Static routes take precedence. Map two names and paths to the same handler for aliases. Standalone `resolve` and `href` describe syntax only.
- `open`, `back` and `forward` await authorization and dispatch. Only literal `true` permits a visit. Return `true` or `undefined` from dispatch to accept it. Denial, concurrent navigation, changed route identity and cancellation leave history unchanged. The default history holds 32 destinations, configurable from 1 to 256. Aborting the optional signal ends navigation. Once dispatch starts, the handler must honor its own lifetime.
- `Link` uses the ordinary button, focus and activation system. Keyboard activation works on a traditional terminal. Pointer activation uses the same command. Return or await the entire child lifetime from the handler so the parent cannot start a second input read. Use `onUnavailable` for declined visits and `onError` for faults. Request no special hyperlink capability.

## Bind two signed applications

The following snippets use the [signed registry and caller catalog](security.md#launch-an-approved-application). In this example the editor and reader each declare `"requires": ["intents"]`. The reader also declares `"actions": ["open", "view-document"]` in its existing schema 1 manifest. Review and approve each package with the `intents` grant. Both need matching trusted bindings. The sender never supplies its identity, caller, permissions or child function.

```js
import {openItem, viewDocument, intentsFor} from '@lowtolerance/taf/intents'
import {createSecurityHost} from '@lowtolerance/taf/security'

const open = openItem('example.reader')
const view = viewDocument('example.reader', ['text/plain'])
const host = createSecurityHost({
  registry, bindings, authorize: allowService,
  intents: {
    contracts: [open, view],
    routes: [
      {name:'help', path:'/help/:id', intent:open, input:to=>to.params.id},
      {name:'manual', path:'/manual/:id', intent:open, input:to=>to.params.id}
    ],
    authorize: q => q.source === 'example.editor' && q.target === 'example.reader' &&
      canExchange(q.tenant, q.user, q.action, q.operation),
    authorizeInput: (q, value) => q.action !== 'open' || mayReadTopic(q.tenant, q.user, value),
    exchange: {read: (scope, ref) => documents.readFor(scope, ref)}
  }
})
```

The host supplies `registry`, `bindings`, `allowService`, `canExchange`, `mayReadTopic` and `documents`. Keep the signed registry, key policy, caller authentication and secrets outside application code. A host with no `intents` option keeps the existing service behavior. An enabled router rejects a conflicting generic service of the same name.

Inside a trusted editor action, after the caller chooses to share the draft, use the actual application view.

```js
const port = intentsFor(ui)
const readers = port.discover()
const help = port.navigation.href('help', {id:'index'})
if (help) await port.navigation.open(help)
if (readers.some(d => d.app === view.app && d.action === view.action && d.version === view.version)) {
  const ticket = port.share(view, 'draft')
  try { await port.invoke(view, null, ticket) }
  finally { ticket.revoke() }
}
```

The reader processes the requested action through its own view. Handle normal catalog launches separately. The host has already validated the request. The application still validates its own domain data and renders user text literally.

```js
async function reader(ui) {
  const port = intentsFor(ui)
  switch (port.incoming?.action) {
    case 'open':
      await showTopic(ui, port.receive(open).input)
      return 'opened'
    case 'view-document': {
      const {document} = port.receive(view)
      const text = document.read()
      if (typeof text !== 'string') return 'cancelled'
      await showText(ui, text)
      return 'opened'
    }
    default:
      return browseTopics(ui)
  }
}
```

Both standard version 1 actions return `'opened'` or `'cancelled'`. `openItem` uses action `open` with a lowercase item slug. `viewDocument` uses action `view-document` with a null payload and a mandatory ticket of an accepted media type. A document action cannot be registered as a plain deep link. A successful visit records a completed dispatch even if the user cancelled inside the child. Never serialize a ticket, credential or private document into a path.

## Define a typed action

Register the same app, action and version on the host. Add the action name to the target manifest. Signed approval covers the manifest. The host owns the versioned validators. Increment the contract version for incompatible messages independently of the app version.

```ts
import {defineIntent} from '@lowtolerance/taf/intents'

const count = defineIntent({
  app:'example.reader', action:'count', version:1,
  input:(value): value is string => typeof value === 'string' && value.length <= 80,
  output:(value): value is number => typeof value === 'number' && Number.isSafeInteger(value)
})
const length: number = await port.invoke(count, 'Draft')
```

The recipient returns `port.receive(count).input.length`. Use JSON values. A caller's own validators cannot replace host validators. The host checks detached requests and replies, applies the W7 message size limit, suppresses application and provider errors at the caller boundary, and rejects malformed or oversized data, accessors, proxies, promises returned by policy and unsupported versions. Use `null` for an explicit empty value. A contract may declare up to 16 accepted media types and require a document.

## Authorization and lifetime

1. The host supplies the tenant and caller once. Only the exact view entered by an approved application receives a port through `intentsFor(ui)`. Sharing the services object with an ordinary child does not create another port. Use a single installed TAF instance across the host and bindings.
2. The signed catalog checks the full dependency graph, bindings, current approvals and grants. Both applications need `intents`. Discovery filters actions by manifest, registered version, active grants, available document exchange and host policy. It returns metadata only. The application navigator cannot register new routes.
3. The usual W7 service check and the pair policy must allow each operation. `intents.authorize` receives tenant, user, source and target IDs, publishers, archive digests, action, version and operation. Operations are `discover`, `send`, `receive`, `reply`, `share` and `read`. Both this policy and optional `authorizeInput` must be synchronous, side-effect free and return literal true. The latter receives a checked copy of the payload at dispatch and subsequent use. It applies to aliases, history and direct calls. Discovery cannot establish permission for a specific item. For delayed spectator access enforce eligibility from the host clock at use and keep privileged live data out of the feed.
4. Each child consumes a W7 invocation slot and has an independent lifetime linked to its parent. The host uses `ui.push` and awaits the child. Only one outgoing request may run per view. Cycles are rejected. Maximum depth includes the source and defaults to four, configurable from 1 to 16. The per-caller invocation limit may be lower. Up to 256 host contracts and 256 route mappings are accepted. Intent operations and authorized route lookups consume the W7 call budget. Compute links when building a menu and refresh on changes. Avoid querying signed inventory on each animation frame.
5. Revoking a child releases pending input and returns control to its parent. Revoking the source cancels descendants. After a policy or store change call `host.refresh()` for immediate withdrawal. The W7 periodic refresh also checks active invocations. Replies and document reads recheck current signed authority. Denied replies cannot undo effects already performed. Keep persistent writes and any external effects behind their own authorization checks.

## Documents and assets

The trusted reader receives a frozen scope containing tenant, user, source, target and the source signal, plus a lowercase reference slug such as `draft`. Return `{revision, type, data}` or deny with `undefined`. Verify access on every call, including conference membership, export rights and recipient policy. Use a positive safe integer or lowercase hyphenated UUID for the revision, a lowercase media type without parameters and stable JSON data. For binary assets use a bounded base64 string with an explicit media type. Validate content before use. No paths, URLs, sockets or storage adapters cross the API.

For an Office-style handoff, bind a local reference such as `draft` to the selected document in the host. Check the current caller, conference and export permission on every read. Pass the original revision through unchanged. TAF compares it for exact equality. A changed UUID invalidates the offer even if the contents are identical. When switching conference, withdraw outstanding access before reusing the same reference.

A ticket is tied to its issuing invocation, recipient, contract, target approval and binding. It exposes type, revision and revocation. One handoff consumes it. The recipient receives a read-only handle. Redemption and reads recheck authority and compare revision, type and the digest of serialized data. Expiry, revocation, a changed record or child exit invalidates access. Revocation cannot recall copies already read. An update or export back to the sender needs a separately approved action.

Defaults are 16 outstanding tickets per source, 60 seconds from issue and 16 KiB of serialized JSON per document. Limits are 256 tickets, one hour and 1 MiB. Configure `maxHandles`, `ttlMs` and `maxBytes` on `intents.exchange`. The provider is synchronous. Use trusted local bounded data. Stage slow resources separately.

## Rehearse and inspect

Run `npm run check:package` for a packed TypeScript editor and reader with disposable signed approvals. Run `node --test test/intents/*.test.js` for integration checks and `npm run bench:intents` for 200 synthetic caller pairs. The benchmark explicitly raises host capacity for 400 simultaneous invocations. Keep the separate activity log and monitor its [retention and checkpoint limits](security.md#audit-and-recovery).

Intent decisions add the reviewed peer, action and version to W7 service audit records. Paths, document references, payloads, results and exception details stay out of those records. An allowed service event records permission to attempt an operation. Use the close and revocation events to investigate the outcome. This is a trusted-code execution model. It supplies no OS sandbox, remote installation or automatic access to another caller's data.

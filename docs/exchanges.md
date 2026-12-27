# Clipboard and document handoffs in TAF 1.6

A user can select text in a menu, open another signed app to preview or paste it and return to the same control. A host owns the selection and any export decision. The clipboard here is a scoped, read-only document. TAF has no access to a system clipboard, filesystem paths or other callers' sessions.

## Register the exchange

Start with the [signed host, registry and intent grants](intents.md#bind-two-signed-applications). Both applications require `intents`. The recipient declares the actions `view-document` and `paste-clipboard` in its reviewed manifest. Register exact versions with the host. The action version selects a contract. A revision identifies the particular selected data.

```js
import {intentsFor, pasteClipboard, viewDocument} from '@lowtolerance/taf/intents'

const reader = 'office.deck'
const view = viewDocument(reader, ['text/plain'], 2)
const paste = pasteClipboard(reader, ['text/plain'], 2)
const intents = {
  contracts: [view, paste],
  authorize: q => q.source === 'nightline.menu' && q.target === reader &&
    q.version === 2 && policy.permits(q),
  exchange: {
    maxHandles: 1, maxBytes: 16384, ttlMs: 60000,
    read(scope, ref) {
      if (ref !== 'selection' || scope.version !== 2) return
      return selections.readAuthorized(scope)
    }
  }
}
```

The operator supplies `policy` and `selections`. Pass `intents` to `createSecurityHost`. Keep the caller, tenant, session, application pair, action and version in the selection policy. Use the source signal to end the selection's lifetime. Check conference membership, user consent, export rights and the current revision on **each** synchronous provider call. Return `undefined` on denial. Otherwise return a stable JSON representation such as `{type:'text/plain', revision:7, data:'Agenda'}`. Strip private fields before returning a copy. Revoke the selection before switching conference. Use a new revision for a new selection, even when the text matches.

## Await the child

In the sender's activation handler, await `intentsFor(ui).present(paste, 'selection')`. Use `view` for a preview. The host validates the registered contract against null input, issues one ticket and launches the signed recipient through the existing `ui.push` lifetime. A second launch from the same parent is denied while the child is active. The parent resumes with its original focus after the child returns or is withdrawn. Handle a rejected promise as an unavailable selection.

A minimal recipient for these two registered contracts can use the ordinary surface and keyboard controls.

```js
import {createElement as h, createSurface, Surface, runView} from '@lowtolerance/taf'

function preview(ui) {
  const port = intentsFor(ui)
  const contract = port.incoming?.action === paste.action ? paste : view
  const text = port.receive(contract).document.read()
  if (typeof text !== 'string') return 'cancelled'
  const frame = createSurface(30, 1)
  frame.put(0, 0, text)
  return runView(ui, ctx => h('column', null,
    h(Surface, {frame, describe: () => text, pointerEvents:'none'}),
    h('button', {id:'back', onActivate:() => ctx.exit('opened')}, 'Back')))
}
```

Handle a normal catalog launch separately. Validate the data before rendering or applying it. Use the same shared screen, one input reader and a keyboard path. The receiver gets a detached copy. Revocation prevents subsequent reads and successful acknowledgement. It cannot erase previously delivered data or undo application writes. Check authorization at the point of committing an edit.

- Both factories default to version 1. The host must register each supported version explicitly. Never silently retry with an older one.
- A successful `present` rechecks permission, media type, revision and content before accepting the reply. All paths release the ticket. An explicit `cancelled` reply need not reread the selection.
- Use `share` and `invoke` for a separately revocable ticket. Revoke it in a `finally` block if a launch might be skipped. Manual clipboard and version 2+ document handoffs also check successful replies. Existing manual version 1 document calls keep their original behavior.
- Use [bounded host services](security.md) for optional background work. Grant an operation explicitly and honor its cancellation signal. The host charges pending work until the provider settles. A lookup can run during the preview without an extra input loop. Keep exchange reads synchronous and small.

## Optional public aliases

A host can attach `publicURL:'https://demo.example.org/open'` to a static `IntentRoute` such as `{name:'index', path:'/index', intent:openItem(reader), input:()=>'index'}`. Register the `open` action and contract too. Call `await port.openURL(url)`. Only the exact configured public string resolves. The call uses normal navigation, authorization, dispatch and history. TAF makes no network request. Keep both public URL and route path free of identifiers for private data. Supply private inputs in host code. Queries, fragments, credentials, dynamic destination paths and encoded path segments are refused. Document contracts cannot be routed.

## Rehearse locally

Run `node --test test/intents/*.test.js` and `npm run check:agent`. The disposable Nightline menu and Office Deck fixture uses synthetic identities, a temporary signing key, an ANSI/CP437 memory transport and web cells. It checks the keyboard, embedded surface, focus return, resource cancellation and isolation. For a local integration check, set `TAF_NIGHTLINE_DECK` to a reviewed local Nightline `bbs/src/write/deck-format.js` and run `node --test test/intents/exchanges.test.js`. This optional test imports that module as trusted code and checks that a synthetic slide arrives without its private notes. It requires no live service or credentials.

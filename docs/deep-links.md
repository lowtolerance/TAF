# Destinations in TAF 1.6

Use one navigator per caller and permission scope. Bind a host-owned callback
to each known route. Never turn the input path into a module name or filename.

```js
import { createNavigation } from '@lowtolerance/taf/ui/routes';

const nav = createNavigation({
  signal: caller.signal,
  authorize: target => host.canView(caller, target),
  dispatch: target => host.openView(caller, target)
});
nav.register({name:'post', path:'/boards/:board/thread/:id/post/:post'});
const path = nav.href('post', {board:'general', id:'18', post:'54'});
if (path) await nav.open(path);
```

The host must recheck access at use and protect any mutating action separately.
Only lower-case static segments and named parameters are accepted in templates.
Path segments are ASCII letters, digits, hyphens and underscores beginning with
a letter or digit. Values are case-folded, with limits of 64 characters per
segment and 512 per path. Untrusted input cannot supply URLs, query strings,
escape sequences, dot segments, or percent-encoded paths. The most literal
matching pattern wins. Equal-specificity overlaps are registration errors.

Use `record(path)` for navigation performed by the app's own controls. It runs
authorization without dispatch. `snapshot()` returns a frozen, caller-local
history, with removed or shadowed routes replaced by null. Treat it as private.
Back and forward reauthorize. Failed visits do not advance the cursor.
Dispose of the navigator on logout or scope change.

Hosts may supply `ui.services.destination` as a canonical path. Office resolves
`/office/document/:id` only against authorized entries with stable IDs.
The development browser exposes bundled examples already present in its list,
including `/studio/project/bitmap/files`, `/office/grid` and
`/stepdeck/pattern/3`. Local workspace bindings and hot previews are excluded.
The terminal keyboard and declarative Link control remain available without
any browser transport.

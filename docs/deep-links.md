# Deep links in TAF 1.6

A deep link takes someone straight to a particular screen. For example, a friend wants to hear **Shuffle**, the third drum pattern in Stepdeck. You can give them a link that selects it for them. They still decide when to press Play.

## Try it in the gallery

[Start the example gallery](gallery.md#open-the-gallery). Add `/stepdeck/pattern/3` to its address and open the new URL. Look for **03 Shuffle**. Change the final `3` to `1` and open the URL again. The pattern changes to **Backbeat**.

<img src="readme/stepdeck.webp" width="650" alt="Stepdeck with Shuffle selected and the playhead moving across the drum pads after pressing P.">

The number identifies a slot in the pattern bank. To send somebody your edited notes and tempo, [share a pattern snapshot](editing.md#share-a-small-public-snapshot) from the standalone web app.

## Give a menu item and a URL the same destination

A **route** is a pattern for the paths your app understands. In `/stepdeck/pattern/:slot`, the last part can vary. TAF turns `/stepdeck/pattern/3` into a request for slot `'3'`. Your **host**, the program running the app, decides whether this caller can open that slot.

Save the following as `pattern-link.mjs` in the TAF folder and run `node pattern-link.mjs`. This small host prints the choice so you can follow the request without starting Stepdeck.

```js
import { createNavigation } from '@lowtolerance/taf/ui/routes'

const available = new Map([['1', 'Backbeat'], ['3', 'Shuffle']])
const nav = createNavigation({
  authorize: target => available.has(target.params.slot),
  dispatch: target => {
    console.log(target.path, available.get(target.params.slot))
  }
})

nav.register({ name: 'pattern', path: '/stepdeck/pattern/:slot' })

// A menu builds the path from a slot number.
const path = nav.href('pattern', { slot: '3' })
if (path) await nav.open(path)

// A browser supplies the path part of a URL.
await nav.open('/stepdeck/pattern/1')

// The caller loses access to Shuffle before pressing Back.
available.delete('3')
console.log('Back succeeded?', await nav.back())
console.log('Still on', nav.current.path)
```

You should see these four lines.

```text
/stepdeck/pattern/3 Shuffle
/stepdeck/pattern/1 Backbeat
Back succeeded? false
Still on /stepdeck/pattern/1
```

Both visits go through `authorize` before `dispatch`. Back checks again. When slot 3 becomes unavailable, Back leaves the caller on Backbeat. Try removing the `available.delete('3')` line and running the script again. This time Back opens Shuffle.

## Connect it to a real app

- Create one navigator per caller and permission scope. Pass the caller’s abort signal as `signal`. Discard the navigator on logout or when the scope changes.
- In `authorize`, check the caller’s current access to the requested item. In `dispatch`, open a known view and recheck access when using the resource. Check permission separately for actions such as saving or deleting. Never treat an incoming path as a filename or module name.
- A host can pass the canonical path to an app as `ui.services.destination`. See [how Stepdeck selects the slot](../examples/stepdeck/app.jsx). Office resolves `/office/document/:id` against authorized documents with stable IDs.
- Keyboard menus and the declarative `Link` control can open a destination without a browser. The development gallery only exposes its bundled examples. Local workspace bindings and hot previews are excluded.

## History and path rules

Use `record(path)` if an app’s own controls already opened a screen. It checks access and records the visit without opening the screen again. Both `back()` and `forward()` recheck access. A failed visit leaves the history position unchanged.

Keep `snapshot()` private to the caller. It returns a frozen history with `null` in place of entries whose routes have been removed or superseded.

Register lowercase literal segments and named parameters. The match with the most literal segments wins. Registration rejects overlapping patterns with equal specificity.

Pass just the path to `open()`. Each segment must start with an ASCII letter or digit and may contain ASCII letters, digits, hyphens and underscores. TAF lowercases the path and accepts up to 64 characters per segment and 512 per path. Full URLs, query strings, escape sequences, dot segments and percent encoding are rejected.

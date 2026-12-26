# Application catalog

Browse the applications approved for one caller, inspect a package and open a child in the same terminal. The interactive sample uses two built-in applications. It runs without a package directory or network connection.

Looking for new releases to install? Use [the operator registry](registry.md) outside caller sessions. A repository entry never grants caller access. For app-to-app links or read-only exchange, see [navigation and intents](intents.md). Use [createSecurityHost](security.md#launch-an-approved-application) for signed receipts, runtime authorization and revocable services.

## Try the sample

Run `npm run catalog` for a terminal session or `npm run catalog:web` for the browser preview. For an SGR-capable terminal, use `npm run catalog -- --mouse sgr`.

1. Press **Enter** on Workbench. Start a timer and press **Esc** to return to the catalog.
2. Press **Down** to select Community board. Its details show the app ID, version, compatible TAF range, services and available actions.
3. Press **Enter** to read the board. Press **N** for the next bulletin, then **Esc**. Community board stays selected.

Try `npm run catalog -- --locale es` to start in Spanish. Press **L** to switch between English and Spanish in place. Both demo children start with the current language and layout preference. For a [text-only terminal or browser reader](localization.md), use `--plain` with the terminal or run `npm run catalog:web`.

At 80 × 25 the apps and details appear side by side. At 40 × 16 the list sits above the details. Below that size you can resize or press Escape.

| Control | Action |
| --- | --- |
| Up, Down, Home, End or wheel | Browse the list or click a row to select it |
| Page Up, Page Down, Prev or Next | Cycle through detail pages |
| Enter on the list, click a selected row or choose Open | Launch the selected application |
| Tab and Shift+Tab | Move between the list and buttons |
| Left and Right | Move within a row of buttons |
| P, P Plain or P Panel | Toggle between the single-column plain view and the panel layout |
| L, L ES or L EN | Switch language and keep the same app selected |
| R or Refresh | Recheck availability and update the list |
| Esc or Quit | Close the catalog |

## Remember a layout

Press **P** or choose **P Plain** to put the list, details and actions in a single column without the decorative frame. The selection stays on the same app. Press **P** again for the panel. A child owns its own layout and keyboard shortcuts while open.

The demo keeps the choice for this visit. To remember it across visits, pass a dedicated `catalogPreferences` handle from the host via `runApp`. See [the SSH example](ssh.md#connect-an-account-to-the-jsx-catalog) for an account-scoped connection. This works on any transport. The catalog reads the record once per visit and writes schema 1 when a caller changes a preference. The boolean `plain` field remains compatible with existing records. An optional `locale` field stores `en` or `es` after an explicit language change. Otherwise each visit uses the host's `ui.services.locale` default. A stale revision, failed read or write, or unknown schema leaves the stored value alone and keeps the choice local. The catalog never passes this handle on to a child.

## Connect a host

The [sample source](../examples/catalog/app.jsx) exports `catalogApp(ui, catalog)`. Create a separate store catalog for each visit so callers have independent review snapshots and grant policies. Here is a host entry point in the checkout.

```js
import {catalogApp} from './examples/catalog/app.js'

export function launcher(store, bindings, servicesFor) {
  return ui => {
    const catalog = store.catalog(bindings, id => servicesFor(ui, id))
    return catalogApp(ui, catalog)
  }
}
```

The host supplies a map of installed IDs to reviewed `{entry, version, sha256, app}` bindings. The policy returns a map of services for the current caller and app, or `undefined` to deny access. **Package grants** shows the names approved for the installed package. Caller policy can narrow those grants. The application receives only the services passed by the catalog at launch.

Opening the catalog, refreshing and returning from a child read a new inventory. Choosing a different row requests its description. Paging and resizing reuse the current metadata. Installed packages show the full SHA-256 digest in two 32-character lines. Built-in demos use static function bindings and display **Source  Built in**.

The launch handler passes the displayed app ID to the host catalog, which checks the current package, dependencies, binding and authorization before calling `ui.push`. The child owns input until it returns. If the catalog changes or access is withdrawn, the view refreshes or prompts for a retry. Errors and service values stay out of the terminal. The view never installs packages or imports code named by a manifest.

Run `node --test test/reference/catalog.test.js` for keyboard, pointer, resize, CP437 and stale-record checks with in-memory transports.

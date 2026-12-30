# Localize a JSX application

Start with `npm ci` in the checkout. The application catalog, Workbench and Community board (Reader) include English and Spanish. In the catalog press **L** to switch language. Focus and the selected app stay put. Press **Down**, **Enter**, **N** and **Esc** to open the board, read another bulletin and return.

| Try it | What to expect |
| --- | --- |
| `npm run catalog -- --locale es` | Spanish in the normal terminal display. **P** switches the visual layout. |
| `npm run catalog -- --plain --locale es` | Text in the terminal scrollback. **Ctrl+L** repeats the last page. |
| `npm run catalog:web -- --locale es` | Local preview with a text pane and live announcements. From the canvas, **Shift+Esc** focuses the pane. **Esc** returns to the app. |

## Translate the view

Keep action IDs, keys and shortcuts stable. Translate visible labels, hints, errors, statuses and descriptions together. Choose the locale per caller and provide it to the mounted subtree.

```jsx
import {LocaleProvider, LocalizedText, useLocale} from '@lowtolerance/taf'
import {createLocale} from '@lowtolerance/taf/locale'

const catalogs = {
  en: {'mail.title':'Inbox for {name}', 'mail.open':'Read message'},
  es: {'mail.title':'Bandeja de {name}', 'mail.open':'Leer mensaje'}
}

function Inbox({name, open}) {
  const locale = useLocale()
  return <column language={locale.locale}>
    <LocalizedText message="mail.title" values={{name}} maxCells={24} />
    <button id="open" onActivate={open}>{locale.text('mail.open')}</button>
  </column>
}

export function Mail({tag, name, open}) {
  const locale = createLocale({locale:tag, catalogs})
  return <LocaleProvider value={locale}>
    <Inbox name={name} open={open} />
  </LocaleProvider>
}
```

A nested provider can override the outer language. Both helpers require a provider. Set `language` on the surrounding layout for controls and untranslated content. `LocalizedText` supplies the language and full accessible label for its own message. With `maxCells` it clips whole graphemes on each line independently. Templates preserve LF and normalize CRLF to LF. Substituted values remain single-line. Pass `encoding="cp437"` when sizing for that profile. The host still determines the actual wire encoding.

The locale tries the canonical tag, its language and then the fallback (English by default). Missing messages show their key. A plural template uses a numeric `count`. Use `locale.number(value)` and `locale.date(value)` for caller-specific formatting. Dates default to UTC. Reuse the locale while the language stays the same, as in the [catalog source](../examples/catalog/app.jsx).

Use [translation tools](translation-tools.md) to compare a pack with the source and rehearse long text. Check each target charset separately. The CLI passes `--locale TAG` through `ui.services.locale`. The demos select Spanish for Spanish tags and English otherwise. The [catalog](catalog.md#remember-a-layout) can save a caller's explicit language choice in the same scoped settings record as the layout. It forwards the presentation choices to its built-in demos. For installed apps the host must grant the relevant services explicitly.

## Translate kit controls

For `@lowtolerance/taf-kit`, merge the exported `kitCatalogs.en` and `kitCatalogs.es` messages into the matching app packs. Pass the locale object to `MenuBar`, `TreeView`, `SplitPane` and `DocumentView` using `locale={locale}`. This covers built-in commands, status and spoken descriptions, including the selected level and divider size. Provide application-specific labels separately. Omitted kit messages fall back to English.

## Choose output per connection

Standard ANSI, CP437 and UTF-8 sessions keep their existing output. A borderless layout still draws to the terminal. Use `taf start src/app.jsx --plain` for a stream of text with no screen redraws. In a host, use `new TerminalSession(transport, {plain:true})` on a byte transport, disable alternate screen mode on the adapter and pass `{plain:true, locale:'es'}` as app services when appropriate.

The text stream uses the [semantic view](semantics.md) from `runView`. A new app starts with a full page. After keyboard input, changed lines include the new focus. Background draws announce focus, status and errors without repeating an entire page. **Ctrl+L** requests a full page again. Mouse reporting and framework motion are disabled for this mode. Use the app's keyboard commands as usual.

The browser's `taf dev src/app.jsx --reader` option is restricted to loopback. It exposes a text review pane and a polite live region alongside the canvas. Both reading modes omit input and editor contents. Labels, app text, selections and errors are readable, so avoid including sensitive data there. A custom surface needs a description. An imperative screen without semantic data gets a fallback message in plain mode. Raw and binary handoffs remain separate host operations.

These examples cover left-to-right text. Right-to-left layout, physical terminal compatibility and actual assistive-technology behavior need separate qualification.

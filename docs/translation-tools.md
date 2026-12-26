# Check a translation pack

A translation pack is one UTF-8 JSON object per language. Use dotted message keys and a display string for each translation. Start with the [English application catalog](../examples/catalog/locales/en.json) and its [Spanish translations](../examples/catalog/locales/es.json).

## Try it from the checkout

```sh
node src/dev/cli.js locale check examples/catalog/locales/en.json examples/catalog/locales/es.json --locale es
node src/dev/cli.js locale pseudo examples/catalog/locales/en.json > expanded.json
node src/dev/cli.js locale check examples/catalog/locales/en.json expanded.json --locale en
npm run catalog:web -- --locale es
npm run catalog -- --locale es
```

The first command checks the translation against the source. Errors go to standard error and the command exits with a failure status. The second writes expanded JSON to standard output. Choose a new output path so the shell cannot truncate the source. Both commands read local files without loading the app. In a project with TAF installed, replace `node src/dev/cli.js` with `npx --no-install taf`.

Use `--locale TAG` with `taf start` or `taf dev` to pass a canonical locale tag through `ui.services.locale`. The app chooses its catalogs. The optional `--reader` flag belongs to the browser preview. Language and terminal encoding are independent.

## Write messages

```json
{
  "catalog.title": "APPLICATION CATALOG",
  "catalog.apps": "Apps   {current} / {total}",
  "catalog.approved": {
    "one": "{count} approved app",
    "other": "{count} approved apps"
  }
}
```

- Keep the same keys, message types and named values in every language. You can reorder or repeat a placeholder. Names are case-sensitive and use ASCII letters, digits and underscores, starting with a letter. Braces are reserved for placeholders.
- For a plural message, supply a numeric `count` at runtime. Every form must accept the same named values. Include `other` for fallback. Add language-specific forms such as `few` where supported by `Intl.PluralRules`. The checker validates the target language's cardinal categories. It allows a different set of categories in the source.
- Store one to 2,048 messages per pack, up to 256 KiB total. Each key is at most 128 ASCII characters. Start the namespace with a letter. Later parts may start with a letter or digit (for example `game.1.title`). Remaining characters can include ASCII letters, digits, underscores and hyphens.
- Each template must be nonblank and fit within 4,096 UTF-16 code units. Use JSON escapes `\n` or `\r\n` for line breaks. Duplicate JSON fields, malformed UTF-8, unpaired surrogates, other control characters, Unicode line separators and bidirectional controls fail validation. Keep terminal styling in the view.

## Load a pack and test narrow layouts

```js
import {readFileSync} from 'node:fs'
import {createLocale} from '@lowtolerance/taf/locale'
import {parseLocalePack, pseudoLocalePack} from '@lowtolerance/taf/locale-packs'

const source = readFileSync('examples/catalog/locales/en.json')
const en = parseLocalePack(source, {locale: 'en'})
const es = parseLocalePack(readFileSync('examples/catalog/locales/es.json'), {locale: 'es', base: en})
const catalogs = {en, es, 'en-XA': pseudoLocalePack(source)}

const locale = createLocale({locale: 'es-MX', catalogs})
console.log(locale.text('catalog.approved', {count: 2}))
```

Read known local assets once at startup, or supply already bounded bytes from the [package store](packages.md). The parser accepts a string or a `Uint8Array` and returns a frozen catalog. Create a locale per visit. In JSX pass that locale to `<LocaleProvider value={locale}>` and use `<LocalizedText message="catalog.title" />` or `useLocale().text(...)` inside the provider.

For a layout rehearsal use `en-XA` with the example catalogs. The pseudolocale surrounds each template with brackets and adds printable padding while preserving keys, plural forms, graphemes and interpolation names. Missing closing brackets expose clipped text. Test the shortest supported screen and compare UTF-8 with CP437. Generated packs follow the same limits, so split a pack if expansion exceeds them. Check translations with a fluent reader before release.

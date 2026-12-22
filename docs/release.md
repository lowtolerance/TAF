# TAF 1.0 release guide

`1.0.0-rc.1` is a release candidate for testing. The project keeps `private: true` in its package manifest. The package works from a checkout or a local npm archive.

## Run the candidate in another project

From a clean TAF checkout with Node.js 24.22 or newer and npm, run the following commands. Verification opens a temporary loopback listener.

```sh
npm ci
npm run verify
npm pack --ignore-scripts --pack-destination ..
```

In a sibling project, install the resulting archive. The CLI prints the same version as the package.

```sh
npm install ../lowtolerance-taf-1.0.0-rc.1.tgz
npx --no-install taf --version
```

## Compatibility

| Target | Expected behavior |
| --- | --- |
| Node.js 22.5+ | ES modules, terminal and memory sessions, JSX, widgets, CLI and development preview |
| Node.js 24.22+ recommended | Full SQLite Browser including web snapshot uploads. The browser requires `node:sqlite` with `setAuthorizer` and uploads also require `deserialize`. |
| TypeScript | Use NodeNext module resolution. For host and Node-specific APIs, install a matching `@types/node` as a development dependency. UI-only imports work with just the ES2022 library. |
| Terminals | Modern UTF-8 and classic ANSI/CP437 profiles. Width is measured per code point. Combining marks and joined emoji can differ across clients. |

On Node builds without the SQLite authorizer, the CLI omits SQLite from the gallery and the test suite skips the database-dependent tests. The remaining apps work independently of SQLite.

## Proposed 1.x API

Use the package name `@lowtolerance/taf` plus the suffix below. The public API consists of the documented behavior and declared exports on these entry points. The [application and hosting examples](../README.md) show how the layers fit together.

| Import suffix | Purpose |
| --- | --- |
| Package root | View creation, layout, widgets, forms, themes, drawing and application loops |
| `/jsx-runtime`, `/jsx-dev-runtime` | Automatic JSX transforms |
| `/ui/node`, `/ui/draw`, `/ui/view`, `/ui/theme` | View trees, stateless drawing, focus, input, styles and themes |
| `/term/screen`, `/term/width`, `/term/caps`, `/term/cp437` | Cell grid, widths, capabilities and encoding |
| `/term/painter`, `/term/ansi`, `/term/mci` | Cursor-based drawing and trusted artwork |
| `/term/input`, `/term/decoder` | Complete and incremental key decoding |
| `/session`, `/runtime` | TerminalSession, Disconnected, runApp, app views and explicit services |
| `/transport/memory`, `/transport/stdio` | In-process testing and locally owned streams |
| `/transport/web`, `/transport/ssh`, `/transport/telnet` | Adapters for host-supplied connections |
| `/sqlite` | Read-only database browser application and its service types |

The CLI contract includes the [documented commands and flags](development.md). Existing wildcard imports remain resolvable for compatibility. Undocumented helpers, development server messages, example internals and exact ANSI diff bytes may change. From 1.0 onward, the proposal is to reserve breaking changes to the public API for major versions, add compatible features in minor versions and deliver compatible fixes in patches.

## Before promoting to stable

1. Run `npm run verify` after a clean install on the declared minimum Node version and current 22, 24 and 26 builds. Include a run with all SQLite checks enabled. Verify the generated JSX, watch mode, offline starter reinstall and external TypeScript consumer.
2. Try an existing 0.5 app against the tarball. Exercise focus, resize, child return and terminal restoration after exit in a real terminal and the browser. Check one classic CP437 client and a UTF-8 client with the host providers used in deployment. The automated transport tests use simulated peers.
3. Exercise [SQLite Browser](sqlite.md) against a disposable file. Follow a link, run a query, inspect the plan, export a CSV and confirm that a write fails.
4. Resolve regressions and review the API table. Record the final changes and selected distribution method. Update the manifest, lockfile, archive examples and changelog together, then repeat verification on the exact stable tree.
5. Merge the reviewed tree, tag the verified commit and distribute the matching source and package archives. Registry publication requires a separate decision and a change to the package's private flag.

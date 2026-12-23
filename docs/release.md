# TAF 1.2 release guide

## Install the release

Build the archive from the verified 1.2.0 checkout with `npm pack --ignore-scripts` or select version 1.2.0 on the [GitHub releases page](https://github.com/lowtolerance/TAF/releases) when available. Choose `lowtolerance-taf-1.2.0.tgz` for an existing application or `TAF-1.2.0.zip` for the full source, tests and examples. Put the archive and checksum file in the same directory. On Linux, run `sha256sum --check --ignore-missing TAF-1.2.0-SHA256SUMS.txt` there and check that each downloaded archive reports `OK`.

In an ESM project next to the downloaded package, run the following commands. The package has no runtime dependencies and works offline.

```sh
npm install --offline ../lowtolerance-taf-1.2.0.tgz
npx --no-install taf --version
npx --no-install taf sqlite --web
```

The CLI prints `1.2.0`. Open the URL it prints to try the [SQLite Browser](sqlite.md). For a starter app, see [development](development.md). The package manifest keeps `private: true` to prevent accidental npm registry publication. The GitHub release is the distribution channel.

## Upgrade from 1.1

Install the 1.2.0 archive and update your lockfile. Existing applications can continue to use their current session and view loops. [Live updates](live.md) are opt-in. Start with a validated presentation change and test rollback on disposable data before enabling service handoffs.

Keep the connection and input queue in the host. Let active callers finish on the old generation by default. To move a caller, explicitly validate and restore their state at a safe checkpoint. Refresh an operator review after a failed action. Only activate trusted, preinstalled builds. If writer ownership or the durable commit is uncertain, stop the service and verify storage offline.

## Upgrade from 1.0

The default view loop now yields after 16 events or 8 ms of work. Await the resulting state when testing typeahead across turns. Frame coalescing, decorative quiet periods and diagnostics are opt-in. See [responsive input](widgets.md#responsive-input-and-bounded-dispatch) for the imperative loop and region APIs. Use `capsForTerm()` for terminal names because `makeCaps()` rejects unknown profiles. Test resize, interrupts, masked fields and slow output before rolling out a new pin.

## Upgrade from 0.5 or the release candidate

Install the stable tarball over the old package. Existing application imports, CLI command names and widget props carry forward. For generated projects, put the new archive in `vendor/`, run `npm install ./vendor/lowtolerance-taf-1.2.0.tgz`, and commit the updated manifest, lockfile and vendored archive together. Test the application with `npm start` and `npm run dev`.

Byte transports now decode the standard F11 and F12 sequences as `f11` and `f12`. Offscreen artwork clips partial wide glyphs to blanks and preserves neighboring cells. A typed memory transport that receives key objects needs `new MemoryTransport({cells:true})`. The default constructor accepts strings and bytes. The [changelog](../CHANGELOG.md) covers the other fixes.

## Compatibility

| Target | Expected behavior |
| --- | --- |
| Node.js 22.5+ | ES modules, terminal and memory sessions, JSX, widgets, CLI and development preview |
| Node.js 24.22+ recommended | Full SQLite Browser including web snapshot uploads. The browser requires `node:sqlite` with `setAuthorizer` and uploads also require `deserialize`. |
| TypeScript | Use NodeNext module resolution. For host and Node-specific APIs, install a matching `@types/node` as a development dependency. UI-only imports work with just the ES2022 library. |
| Terminals | Modern UTF-8 and classic ANSI/CP437 profiles. Width is measured per code point. Combining marks and joined emoji can differ across clients. |

On Node builds without the SQLite authorizer, the CLI omits SQLite from the gallery and the test suite skips the database-dependent tests. The remaining apps work independently of SQLite.

## Public 1.x API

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
| `/runtime/process` | Supervision and replacement of trusted Node workers |
| `/transport/memory`, `/transport/stdio` | In-process testing and locally owned streams |
| `/transport/web`, `/transport/ssh`, `/transport/telnet` | Adapters for host-supplied connections |
| `/sqlite` | Read-only database browser application and its service types |

The CLI contract includes the [documented commands and flags](development.md). Existing wildcard imports remain resolvable for compatibility. Undocumented helpers, development server messages, example internals and exact ANSI diff bytes may change. During 1.x, minor versions can add compatible features and patches can correct behavior. Breaking public API changes require a new major version.

## Verify a release from source

Use a clean checkout of the selected tag and run the following commands.

```sh
npm ci --ignore-scripts
npm run verify
npm pack --ignore-scripts --pack-destination ..
```

The [checks](development.md#verify-a-checkout) use ephemeral loopback ports. The client suite runs an SSH shell with an in-memory host key, exchanges WebSocket frames between a server and client, and negotiates a classic Telnet session. The Telnet test allows plaintext only on loopback. Reuse the [host transport guidance](../README.md#host-supplied-network-transports) for deployments. The test providers, interfaces and terminal emulator are development dependencies.

Before tagging an update, verify the minimum Node version and the supported release lines. Include a run with all SQLite checks active. Exercise a previous-version app with a real terminal, OpenSSH and a CP437 client. Check browser keyboard and touch input, resize, dialog focus, query plans, CSV export and write rejection against a disposable database. Confirm a clean offline install of the exact archive, match the CLI version to the tag and verify the release checksums.

# TAF 1.3.0 release candidate guide

## Install the release

Use **1.3.0-rc.2** in a disposable project. **1.2.0** remains the stable release. For RC2, select the archive artifact for the exact candidate commit in [GitHub Actions](https://github.com/lowtolerance/TAF/actions/workflows/verify.yml). Extract the artifact and keep the package, source ZIP and checksum file together. On Linux, run the following from the extracted directory.

```sh
sha256sum --check TAF-1.3.0-rc.2-SHA256SUMS.txt
```

Expect an `OK` for each listed file. For a local build, run `npm pack --ignore-scripts` from a verified checkout. In an ESM project alongside the archive directory, install the selected tarball and check the CLI.

```sh
npm install --offline --ignore-scripts ../dist/lowtolerance-taf-1.3.0-rc.2.tgz
npx --no-install taf --version
npx --no-install taf sqlite --web
```

Replace `../dist` with the extraction directory. The CLI should print `1.3.0-rc.2`. Open the URL it prints to try the [SQLite Browser](sqlite.md). The package has no runtime dependencies and keeps `private: true` to prevent registry publication. For stable builds see [GitHub releases](https://github.com/lowtolerance/TAF/releases).

## Upgrade from 1.2

Keep a copy of the working application, package archive and lockfile. Start the candidate with the same keyboard-only configuration and verify ordinary input before enabling features per caller.

- For [mouse support](widgets.md#enable-mouse-input), set `pointer:true` on participating views. Grant a compatible protocol explicitly for remote sessions. Local terminals can override detection with `--mouse none`, `sgr` or `legacy`. Keep keyboard alternatives for clicks and scrolling.
- For [motion](widgets.md#timelines-and-transitions-13-development), choose `full`, `reduced` or `off` per view. Keep actionable controls outside animated decoration. [Audio](foundations.md) defaults to silence and requires a host adapter, capability and consent.
- Use [trusted host services](foundations.md) to grant access per user, tenant, app and generation. Start with an empty grant set. Expire old leases and revoke services on replacement. Descriptors name preinstalled code and do not isolate it. Run `taf check taf.json` against the 1.3.0 API target even when testing this prerelease.
- Verify the packed application before changing a deployment pin. To roll back, drain the candidate, restore the previous application and lockfile with the matching 1.2.0 package, then test a fresh connection. Confirm storage compatibility before resuming writers. Follow the [live recovery procedure](live.md) for any service handoff.

## Upgrade from 1.1

Install the 1.2.0 archive and update your lockfile. Existing applications can continue to use their current session and view loops. [Live updates](live.md) are opt-in. Start with a validated presentation change and test rollback on disposable data before enabling service handoffs.

Keep the connection and input queue in the host. Let active callers finish on the old generation by default. To move a caller, explicitly validate and restore their state at a safe checkpoint. Refresh an operator review after a failed action. Only activate trusted, preinstalled builds. If writer ownership or the durable commit is uncertain, stop the service and verify storage offline.

## Upgrade from 1.0

The default view loop now yields after 16 events or 8 ms of work. Await the resulting state when testing typeahead across turns. Frame coalescing, decorative quiet periods and diagnostics are opt-in. See [responsive input](widgets.md#responsive-input-and-bounded-dispatch) for the imperative loop and region APIs. Use `capsForTerm()` for terminal names because `makeCaps()` rejects unknown profiles. Test resize, interrupts, masked fields and slow output before rolling out a new pin.

## Upgrade from 0.5 or a pre-1.0 build

Install the stable tarball over the old package. Existing application imports, CLI command names and widget props carry forward. For generated projects, put the new archive in `vendor/`, run `npm install ./vendor/lowtolerance-taf-1.2.0.tgz`, and commit the updated manifest, lockfile and vendored archive together. Test the application with `npm start` and `npm run dev`.

Byte transports now decode the standard F11 and F12 sequences as `f11` and `f12`. Offscreen artwork clips partial wide glyphs to blanks and preserves neighboring cells. A typed memory transport that receives key objects needs `new MemoryTransport({cells:true})`. The default constructor accepts strings and bytes. The [changelog](../CHANGELOG.md) covers the other fixes.

## Compatibility

| Target | Expected behavior |
| --- | --- |
| Node.js 22.5+ | ES modules, terminal and memory sessions, JSX, widgets, CLI and development preview |
| Node.js 24.22+ recommended | Full SQLite Browser including web snapshot uploads. The browser requires `node:sqlite` with `setAuthorizer` and uploads also require `deserialize`. |
| TypeScript | Use NodeNext module resolution. For host and Node-specific APIs, install a matching `@types/node` as a development dependency. UI-only imports work with just the ES2022 library. |
| Terminals | Modern UTF-8 and classic ANSI/CP437 profiles. Use an explicit grapheme profile for whole-cluster editing. Check actual display widths on each client. |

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
| `/term/input`, `/term/decoder`, `/term/events`, `/term/measure` | Key, paste and pointer decoding, grapheme measurement |
| `/ui/timeline`, `/ui/transition`, `/ui/panels` | Timelines, scene composition and panel groups |
| `/ui/commands`, `/ui/command-menu`, `/ui/document`, `/ui/semantics` | Action dispatch, menus, reading and text alternatives |
| `/host`, `/manifest`, `/interop` | Scoped services, trusted app catalog, presence, notices and spectator views |
| `/settings`, `/locale`, `/audio` | Storage adapters, localized text and optional sound |
| `/session`, `/runtime` | TerminalSession, Disconnected, runApp, app views and explicit services |
| `/runtime/process` | Supervision and replacement of trusted Node workers |
| `/transport/memory`, `/transport/stdio` | In-process testing and locally owned streams |
| `/transport/web`, `/transport/ssh`, `/transport/telnet` | Adapters for host-supplied connections |
| `/sqlite` | Read-only database browser application and its service types |

The CLI contract includes the [documented commands and flags](development.md). Existing wildcard imports remain resolvable for compatibility. Undocumented helpers, development server messages, example internals and exact ANSI diff bytes may change. During 1.x, minor versions can add compatible features and patches can correct behavior. Breaking public API changes require a new major version.

## Verify a release from source

Use a clean checkout of the selected commit or tag and run the following commands.

```sh
npm ci --ignore-scripts
npm run verify
node scripts/bench-mixed.js --seed 42
npm pack --ignore-scripts --pack-destination ..
```

The [checks](development.md#verify-a-checkout) use ephemeral loopback ports. The client suite runs an SSH shell with an in-memory host key, exchanges WebSocket frames between a server and client, and negotiates a classic Telnet session. The Telnet test allows plaintext only on loopback. Reuse the [host transport guidance](../README.md#host-supplied-network-transports) for deployments. The test providers, interfaces and terminal emulator are development dependencies.

Before tagging an update, verify the minimum Node version and the supported release lines. Include a run with all SQLite checks active. Exercise a previous-version app with a real terminal, OpenSSH and a CP437 client. Check browser keyboard and touch input, resize, dialog focus, query plans, CSV export and write rejection against a disposable database. Confirm a clean offline install of the exact archive, match the CLI version to the tag and verify the release checksums.

## Check terminal recovery

Use a fresh connection to a disposable test host. Run the keyboard-only check first, then repeat with a supported mouse protocol. After a normal exit, type at the shell prompt. The cursor should be visible and scrolling should no longer send reports to the shell. RC1 could leave the cursor hidden on remote sessions. RC2 restores it on a writable connection. A dropped connection or blocked writer can prevent delivery of a final reset. An active raw or binary transfer owns its byte stream until it finishes.

| Client | Try | Record |
| --- | --- | --- |
| Windows Terminal and Unix terminal | Run `npm run checklist` from source. Toggle an item by keyboard and mouse, cancel a delete, resize, quit and repeat with Ctrl+C. | Version, reporting mode, restored typing and cursor |
| OpenSSH and SyncTERM | Connect through the test host, try legacy CP437 and a supported modern profile, return from a raw door and exit. | Version, encoding, fallback, box glyphs, mouse and cursor state |
| Browser preview | Run `npm run dev`, open Checklist, scroll over tasks, click a tab and cancel a dialog. Resize, repeat and check touch controls on a touch device. | Browser, device, focus, selected row and any stray activation |
| Screen reader | Run the intended host's text presentation with speech enabled. Check a menu, failed form, dialog, protected field and reader with reduced motion. | Client and version, duplicate announcements, any missing action or private text exposure |

Use synthetic data. Keep the client and result in the review record and omit transcripts containing private text.

## Qualify 1.3.0 before promotion

1. Record the commit, OS, client version, encoding and mouse settings. Try Windows Terminal, an interactive Unix terminal, OpenSSH, a CP437 client such as SyncTERM and the web preview. Record unsupported modes as keyboard fallback. Check a click, wheel, dialog, resize, burst of keys, transfer handoff, interrupted exit and terminal mode restoration.
2. Check a menu, invalid form, dialog, reader and one application flow with a screen reader. Verify focus announcements, password masking and useful output with motion off and audio absent.
3. Inspect the mixed workload results and compare matched latency and cleanup against 1.2. Exercise two callers, delayed updates, replacement and rollback on isolated data. A memory transport measures host behavior only.
4. After approval, update the package, lockfile and archive job to the final version. Rebuild and verify the exact stable commit and its checksums before distributing it. Keep RC archives separate.

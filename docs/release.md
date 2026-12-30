# TAF 1.6.0 release guide

[Download 1.6.0](https://github.com/lowtolerance/TAF/releases/tag/v1.6.0) and verify the files against `SHA256SUMS` before installing. Use Core by itself or pair it with Kit 1.6.0. Audio 0.3.0-dev.1 is an optional development package. Distribution uses GitHub release archives. The packages remain private to npm.

## Consolidated qualification

The runtime matches [RC6 a0e362e](https://github.com/lowtolerance/TAF/commit/a0e362e851d1d7cda1e0b553a5af41688c5b7a28). [Run 52744408242](https://github.com/lowtolerance/TAF/actions/runs/52744408242) passed on Windows and Linux with Node 26.15.1. Each run kept 200 simulated callers active for 19,800 consecutive seconds (5½ hours).

Short Linux animation benchmarks showed intermittent stalls. Measure input latency under your own workload before increasing caller capacity. Do not treat the endurance runs as a latency guarantee. Physical terminal, speaker, touch and screen-reader acceptance and independent security and licensing signoffs remain open. Keep Studio limited to trusted projects and validate isolation on the target host. See the [original qualification plan](roadmap-1.6.md#reference-applications-and-qualification) and the [client checks](#check-terminal-recovery).

## Upgrade paths

| Starting point | What to check |
| --- | --- |
| 1.2 and earlier | Use the packed consumer fixtures, client recovery matrix and opt-in guidance below. |
| 1.3 | Keep the default descriptor target at 1.3.0 and test the previous API with core alone. |
| 1.4 | Keep compatible JSX starters on their 1.4.0 minimum. Recheck the localized Kit, playback consent, responsive layouts and rollback. |
| 1.5 | Use numeric `--target 1.5.0` for release-specific checks in a new store. The npm prerelease suffix belongs to the package version. Run `npm run check:sdk` for installed TSX, replay, capture, Studio and identical bundle checks across 1.4 and 1.5 targets. |

Keep developer tools on trusted projects. Check [signed application grants](security.md), [document handoffs](intents.md) and [graphics fallbacks](bitmap.md) before enabling them. Confirm the release with each consumer before changing its lock or vendor manifest.

## Build and verify the release

Start at the repository root on a clean, trusted checkout of the reviewed commit. Use Node 24.22+ or 26 for all checks, including SQLite. Git and an extractor (unzip on Unix, tar.exe on Windows) are needed to save archives.

```sh
npm ci --ignore-scripts
npm run verify
npm run check:archives -- ../taf-1.6
```

The last command builds the source ZIP and the core, kit and optional audio archives from the Git snapshot. It tests a strict TypeScript consumer in a temporary directory and writes a checksum file only after the tests pass. Use an empty destination outside your checkout. The source ZIP and npm archives contain no installed development dependencies. The first `npm ci` can require network access.

In the output directory run `sha256sum -c SHA256SUMS` on Linux. On Windows use PowerShell.

```powershell
Get-Content -LiteralPath .\SHA256SUMS | ForEach-Object {
  $hash, $name = $_ -split '  ', 2
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $name).Hash -ne $hash) { throw "Mismatch on $name" }
}
```

Confirm the source commit and obtain the expected checksums from a trusted build before using someone else's archives. Matching local checksums alone cannot establish who supplied them. In a new ESM project beside the output directory, install core alone or add the kit on the same command.

```sh
npm install --offline --ignore-scripts --no-audit --no-fund ../taf-1.6/lowtolerance-taf-1.6.0.tgz ../taf-1.6/lowtolerance-taf-kit-1.6.0.tgz
npx --no-install taf --version
npx --no-install taf sqlite --web
```

Expect `1.6.0`. The [SQLite Browser](sqlite.md) prints a local URL. Core has zero runtime dependencies. All packages keep `private: true`. The separately versioned `lowtolerance-taf-audio-0.3.0-dev.1.tgz` is optional. Install it from the same build only if needed. Local archive checks do not publish packages or tags.

## Upgrade from 1.3

1. Keep the exact previous tarballs, app, host bindings, settings, package store and lockfile. Install the release in a fresh directory. Run the old app with keyboard input and the existing encoding, motion and access policy first.
2. Keep the default 1.3.0 descriptor target for existing apps. To use the 1.4 API, validate with `taf check --target 1.4.0`. Give [local packages](package-cli.md) a separate 1.4 store and pass the same target on every operation. The target denotes API compatibility, independent of the prerelease suffix. Never retarget an existing store in place.
3. Review the [JSX lifecycle](components.md), [responsive layout](responsive.md), [animation](animation.md) and [semantic](semantics.md) contracts. Retain stable parent, key and widget ID when an editor changes shape. Give nested containers a size or growth weight. Preserve keyboard equivalents, reduced motion and a useful silent view. Test shrinking, expanding and leaving a modal mid-edit.
4. Check package digests, exact dependency pins and caller grants. The optional kit's field guide now declares app version `0.2.3` to distinguish this archive from earlier pins. Bind the new digest and version to the reviewed host code. Keep the earlier binding for rollback. Use a new app version whenever the installed bytes change.
5. Enable [SSH key authorization](ssh.md) and [audio](audio.md) explicitly. Preserve existing password access. Local speaker playback is for an explicitly opted-in local process. Bind remote playback only through a host-authorized, per-caller service with consent. Keep SSH and Telnet on the normal terminal byte stream.
6. For a failed trial, stop admitting new trial calls. Drain active sessions, restore the previous verified app, lockfile and matching store or roll back a staged app by digest with freshly reviewed grants. Rebind the exact host code, recheck caller settings and reconnect. Verify data compatibility before resuming writers. Follow the [live recovery procedure](live.md) for service changes.

## Upgrade from 1.2

Keep a copy of the working application, package archive and lockfile. Start the release with the same keyboard-only configuration and verify ordinary input before enabling features per caller.

- For [mouse support](widgets.md#enable-mouse-input), set `pointer:true` on participating views. Grant a compatible protocol explicitly for remote sessions. Local terminals can override detection with `--mouse none`, `sgr` or `legacy`. Keep keyboard alternatives for clicks and scrolling.
- For [motion](widgets.md#timelines-and-transitions), choose `full`, `reduced` or `off` per view. Keep actionable controls outside animated decoration. [Audio](foundations.md) defaults to silence and requires a host adapter, capability and consent.
- Use [trusted host services](foundations.md) to grant access per user, tenant, app and generation. Start with an empty grant set. Expire old leases and revoke services on replacement. Descriptors name preinstalled code and do not isolate it. Run `taf check taf.json` against the 1.3.0 API target in your project.
- Verify the packed application before changing a deployment pin. To roll back, drain the new sessions, restore the previous application and lockfile with the matching 1.2.0 package, then test a fresh connection. Confirm storage compatibility before resuming writers. Follow the [live recovery procedure](live.md) for any service handoff.

## Upgrade from 1.1

Install the release archive and update your lockfile. Existing applications can continue to use their current session and view loops. [Live updates](live.md) are opt-in. Start with a validated presentation change and test rollback on disposable data before enabling service handoffs.

Keep the connection and input queue in the host. Let active callers finish on the old generation by default. To move a caller, explicitly validate and restore their state at a safe checkpoint. Refresh an operator review after a failed action. Only activate trusted, preinstalled builds. If writer ownership or the durable commit is uncertain, stop the service and verify storage offline.

## Upgrade from 1.0

The default view loop now yields after 16 events or 8 ms of work. Await the resulting state when testing typeahead across turns. Frame coalescing, decorative quiet periods and diagnostics are opt-in. See [responsive input](widgets.md#responsive-input-and-bounded-dispatch) for the imperative loop and region APIs. Use `capsForTerm()` for terminal names because `makeCaps()` rejects unknown profiles. Test resize, interrupts, masked fields and slow output before rolling out a new pin.

## Upgrade from 0.5 or a pre-1.0 build

Rehearse the new tarball in a fresh project. Existing application imports, CLI command names and widget props carry forward. For generated projects, put the new archive in `vendor/`, run `npm install ./vendor/lowtolerance-taf-1.6.0.tgz`, and commit the updated manifest, lockfile and vendored archive together. Test the application with `npm start` and `npm run dev`.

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
| Package root | Views, responsive JSX, hooks, widgets, animation, forms, themes, drawing and application loops |
| `/jsx-runtime`, `/jsx-dev-runtime` | Automatic JSX transforms |
| `/ui/node`, `/ui/draw`, `/ui/view`, `/ui/theme` | View trees, stateless drawing, focus, input, styles and themes |
| `/term/screen`, `/term/width`, `/term/caps`, `/term/cp437` | Cell grid, widths, capabilities and encoding |
| `/term/painter`, `/term/ansi`, `/term/mci` | Cursor-based drawing and trusted artwork |
| `/term/input`, `/term/decoder`, `/term/events`, `/term/measure` | Key, paste and pointer decoding, grapheme measurement |
| `/ui/timeline`, `/ui/transition`, `/ui/panels` | Timelines, scene composition and panel groups |
| `/ui/commands`, `/ui/command-menu`, `/ui/document`, `/ui/semantics` | Action dispatch, menus, reading and text alternatives |
| `/host`, `/manifest`, `/interop` | Scoped services, trusted app catalog, presence, notices and spectator views |
| `/settings`, `/locale`, `/locale-packs`, `/audio` | Storage adapters, localized text, translation tools and optional sound |
| `/packages` | Trusted local archive review, staging, rollback and catalog bindings |
| `/session`, `/runtime` | TerminalSession, Disconnected, runApp, app views and explicit services |
| `/runtime/process` | Supervision and replacement of trusted Node workers |
| `/transport/memory`, `/transport/stdio` | In-process testing and locally owned streams |
| `/transport/web`, `/transport/ssh`, `/transport/telnet` | Adapters for host-supplied connections |
| `/sqlite` | Read-only database browser application and its service types |

The CLI contract includes the [documented commands and flags](development.md). Existing wildcard imports remain resolvable for compatibility. Undocumented helpers, development server messages, example internals and exact ANSI diff bytes may change. During 1.x, minor versions can add compatible features and patches can correct behavior. Breaking public API changes require a new major version.

## Run the W10 checks

After the clean build, run these checks sequentially on an otherwise idle machine. Choose a new output directory for each run.

```sh
npm run qualify:w10 -- --baseline --seconds=180 --out ../w10-results
node scripts/bench-mixed.js --seed 42 --cycles 10
npm run bench:animation:audio
```

The [checks](development.md#verify-a-checkout) use ephemeral loopback ports. The client suite runs an SSH shell with an in-memory host key, exchanges WebSocket frames between a server and client, and negotiates a classic Telnet session. The Telnet test allows plaintext only on loopback. Reuse the [host transport guidance](session-guide.md#connect-a-caller) for deployments. The test providers, interfaces and terminal emulator are development dependencies.

Before tagging an update, verify the minimum Node version and the supported release lines. Include a run with all SQLite checks active. Exercise a previous-version app with a real terminal, OpenSSH and a CP437 client. Check browser keyboard and touch input, resize, dialog focus, query plans, CSV export and write rejection against a disposable database. Confirm a clean offline install of the exact archive, match the CLI version to the tag and verify the release checksums.

## Check terminal recovery

Use a fresh connection to a disposable test host. Run the keyboard-only check first, then repeat with a supported mouse protocol. After a normal exit, type at the shell prompt. The cursor should be visible and scrolling should no longer send reports to the shell. TAF restores a cursor it hid on a writable connection. A dropped connection or blocked writer can prevent delivery of a final reset. An active raw or binary transfer owns its byte stream until it finishes.

| Client | Try | Record |
| --- | --- | --- |
| Windows Terminal and Unix terminal | Run `npm run checklist` from source. Toggle an item by keyboard and mouse, cancel a delete, resize, quit and repeat with Ctrl+C. | Version, reporting mode, restored typing and cursor |
| OpenSSH and SyncTERM | Connect through the test host, try legacy CP437 and a supported modern profile, return from a raw door and exit. | Version, encoding, fallback, box glyphs, mouse and cursor state |
| Browser preview | Run `npm run dev`, open Checklist, scroll over tasks, click a tab and cancel a dialog. Resize, repeat and check touch controls on a touch device. In [Survey](views.md#pick-a-surface-cell), click X for (8,3) and use Right and Enter for (9,3). | Browser, device, focus, selected row and any stray activation |
| Screen reader | Run the intended host's text presentation with speech enabled. Check a menu, failed form, dialog, protected field and reader with reduced motion. | Client and version, duplicate announcements, any missing action or private text exposure |

Use synthetic data. Keep the client and result in the review record and omit transcripts containing private text.

## Release checklist

1. Record the commit, OS, client version, encoding and mouse settings. Try Windows Terminal, an interactive Unix terminal, OpenSSH, a CP437 client such as SyncTERM and the web preview. Record unsupported modes as keyboard fallback. Check a click, wheel, dialog, resize, burst of keys, transfer handoff, interrupted exit and terminal mode restoration.
2. Check a menu, invalid form, dialog, reader and one application flow with a screen reader. Verify focus announcements, password masking and useful output with motion off and audio absent.
3. Inspect the mixed workload results and compare matched latency and cleanup on the same host with audio enabled, muted and motion off. Check both writable and stalled links. Exercise two callers, delayed updates, replacement and rollback on isolated data. A memory transport measures host behavior only.
4. Check that the package, lockfile and archive job agree on the version. After approval, rebuild and verify the exact stable commit and its checksums before distributing it. Keep RC archives separate.

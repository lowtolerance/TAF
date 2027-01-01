# TAF 1.8 R3 · Studio and shared runtimes

This experimental branch starts from the 1.7 R5 runtime and brings in the
1.8 AI interfaces through R2. Applications can continue to use the ordinary
core, UI and web profiles without installing any AI modules. A host chooses
whether to supply a model. Importing the framework starts no model server.

## Review the right SDK

Open a local project in Studio and press **F4** on a file or an unsaved
editor buffer. The panel follows the active Studio palette. Use PgUp and
PgDn to read, then Esc to return to the editor. F4 does local analysis only.
The CLI also supports an explicit package directory.

```sh
taf copilot src/app.jsx --json
taf copilot src/app.jsx --runtime ./node_modules/@lowtolerance/taf --json
```

Inspect the JSON `sdk` field. A verified result identifies a runtime digest,
a developer catalog digest and a profile. The version number alone cannot
distinguish the experimental builds. The developer SDK supplies the catalog.
The resolver compares full SDK entry points, declarations and catalogs or
verifies the selected runtime package and maps its exact exports. For
example, a small UI package maps the root import to its UI entry point.
The package does not gain a graphics API because the developer SDK has it.

If verification fails, check the installed files and choose the correct
package with `--runtime`. Automatic import edits are withheld for unknown
targets. A standalone snippet can be checked against the developer SDK.
For project-aware integrations, pass the handle returned by
`resolveProjectSDK` or `resolveCopilotSDK` into analysis and review.
A saved JSON report cannot stand in for this handle.

## Choose a runtime

From the framework checkout, create a new package directory and verify it
with the same app selection. Each example needs its own source files.

```sh
node src/dev/cli.js runtime ../demo-runtime --app ai-shared --json
node src/dev/cli.js runtime ../demo-runtime --app ai-shared --verify --json
```

Use a single name for one app, repeat `--app` to combine a subset, or use
`ai-shared` for all seven. Place the verified package where Node can resolve
`@lowtolerance/taf` for the examples. Keep their sibling directory layout.
Lookout reads a Last Light sample and needs both example directories.
Copilot and the development catalogs stay in the SDK.

| Preset | Offline interaction used in verification |
| --- | --- |
| ai-agent | Read the header color through a scripted agent |
| ai-board | Find the radio swap and open the original event |
| ai-orchestration | Complete the ferry dispatch and check its time |
| ai-search | Search the local board for radio by keyword |
| ai-vision | Cycle from the beacon to a log and screen changes |
| ai-voice | Ask about fog by keyboard and read the local answer |
| ai-world | Advance a day and check the game state |

## Verify the integration

Run `npm run check:ai` for AI, Studio and SDK regressions. Run
`npm run check:ai-integration` to build isolated packages, verify digests
and drive each app with keyboard input. Every interaction runs at 40×14
and 80×25 on ANSI 16, indexed 256, truecolor, graphics and plain text,
first individually and then with the shared runtime. These are headless
sessions using the ANSI 16 palette. They exercise the app path without a
live model, microphone, credentials or board data.

The size check counts the installed package files including declarations,
manifest and license. It excludes the application source, external
utilities, weights and caches. The limits are 555,000 bytes per example
and 680,000 bytes shared, with at least 80% savings over seven copies.
The normal bundle checks guard against AI dependencies in standard apps.
See [runtime profiles](integration-r5.md) and [opt-in AI](ai-1.8.md).

# Discover, diagnose and qualify an app

A human developer, shell script or coding agent can use the same commands. No provider account, credentials or network service is needed after setup. Use a trusted checkout and a disposable project. Builds load the project's compiler. Tests, previews and captures execute project code with developer privileges. Worker teardown bounds a capture's lifetime. It provides no security isolation for untrusted code.

## Find the installed contract

Create the [Set List example](sdk.md#run-set-list) with `npm run create -- ../set-list --template tsx`. Change to its directory. Both typed starters include AGENTS.md and project scripts. A first installation may need npm access for TypeScript. The following commands run against the installed package.

```sh
npm run --silent api -- --json
npm run --silent api -- --module @lowtolerance/taf/testing --symbol recordApp --json
npm run --silent api -- --component button --json
npm run --silent api -- --schema capabilities --json
npm run --silent api -- --diagnostic TAF_REPLAY --json
npm run --silent api -- --example "Night Harbor" --json
```

The first command returns the compact `api` index with version, module names, profiles, components, paths and a `discovery` menu. The other commands return `spec`. Choose one exact, case-sensitive selector. Omit `--symbol` for all exports of one module. Use `--all` alone for the complete reference. Unknown or mixed selectors fail. No selector is imported or used as a path. The installed CLI can also be launched directly when the app's package descriptor is broken.

| Selection | What to read |
| --- | --- |
| Module and optional symbol | `modules[].symbols[]` gives the public name, value or type, kind and declarations. Follow package-relative files and one-based lines for context. Overloads have separate signatures. Re-exports point to the declaring file. |
| Component | Use an alias like `Button` or its intrinsic `button`. Check required fields, inherited props, value types, complete literal choices where available, callback signatures and responsive override keys in `components[0].properties`. Use the compiler for generic constraints and inference. |
| Schema | `schemas` holds JSON Schema Draft 2020-12 documents with examples. Use `manifest`, `capabilities`, `intents` or `diagnostics`. The last covers project command failures. |
| Diagnostic | Look up a stable code in `diagnostics` for a repair hint. Compiler-specific codes such as TS2322 live under the parent TAF_COMPILE failure. |
| Example | `examples[]` identifies the installed relative path, entry export and topics. Read the implementation before borrowing its pattern. |

Always run the actual manifest validator. Byte limits, unique JSON keys, cross-field exclusions and host compatibility are listed under `x-taf-runtime`. Capability examples describe serializable profiles. They do not enable features on a live client. Intent descriptors describe discovery. See `x-taf-standard` for built-in action contracts and `x-taf-grants` for host checks. A descriptor cannot convey a grant or a live document ticket.

## Break and repair Set List

Use the interactive and [headless previews](sdk.md#run-set-list) first. Record the known good workflow with synthetic data and a new recording file.

```sh
npm run --silent capture -- --profile ansi --size 40x14 --key enter --key enter --seed 42 --reduced-motion --record cues.trace.json --json
npm run --silent capture -- --profile web --size 40x14 --tap 18,8 --inspect --json
```

Two activations reach Chorus. A single tap reaches Verse. Check the focused control and semantic actions as well as the text. Edit Verse in `src/cues.ts` to Wrong and run the following command.

```sh
npm run --silent capture -- --replay cues.trace.json --debug --json
```

Expect a nonzero exit and `TAF_REPLAY` at step 1 even though the final cue would match. Step 0 is startup. Inspect `error.diff.cells`, `error.diff.semanticIndices` and `error.debug.events`. Restore Verse and replay. Now substitute the number 5 for the first string in the typed cue list. Run qualification and check `error.stage` for build, `error.code` for TAF_COMPILE and `error.diagnostics` for TS2322. Restore the first string and repeat the same command.

```sh
npm run --silent qualify -- --size 40x14 --key enter --replay cues.trace.json --json
```

Check the process exit code and `ok`. A successful `qualification` contains the validated manifest, current build, completed checks, two capture summaries, optional replay counts and local archive path and digest. A failure includes the stage, completed stages and a repair hint for recognized codes. For a failing suite run `npm test` locally. For a replay failure the compact report retains positions and counts. Use the separate replay command for glyph-level evidence. Test output, source diagnostics, captures and traces can contain sensitive data. Review before sharing.

## Use the SDK

```js
import {apiSpec, qualifyProject} from '@lowtolerance/taf/dev'

const button = apiSpec({component:'Button'}).components[0]
console.log(button.properties.onActivate.signatures)
const result = await qualifyProject({
  target:'1.4.0', size:'40x14', keys:['enter'], progressive:true, replay:'cues.trace.json'
})
console.log(result.captures, result.bundle.sha256)
```

Run this in the trusted project. For a separate project supply `directory`. Trace paths resolve from that directory. The SDK and direct CLI default to host target 1.3.0. Generated scripts select 1.4.0 explicitly. Use repeated `--asset assets/name` flags or the `assets` array for portable files. Keep synchronous compiler and test work off a live session.

1. Read an optional baseline before executing the suite. Validate the manifest, compile and write the current JavaScript emit. Prepare a deterministic archive in memory to bind the descriptor, emit and selected assets.
2. Run the project's tests against the build. Missing suites, runner failures and altered output block the workflow. A project is responsible for asserting its own behavior. Add specific label, focus, responsive and budget expectations in tests.
3. Launch the compiled default export in fresh workers on ANSI16/CP437 and web cells with the same keyboard steps, seed 42 and reduced motion. Default size is 80×25. Check semantics, focus rules, observed motion when available and lifecycle cleanup. Frame digests cover logical cells, cursor and semantics. Wire byte counts are separate. Zero byte traffic is normal for the web cell transport.
4. Replay the optional recording using its original options and checkpoints. Compare a fresh compile and archive digest with the pre-test result. Save only matching bytes, using the same no-overwrite rules as `taf package`. A failed run can leave build output and pre-existing archives in place. Use a clean, exclusive project directory. These comparisons detect accidental drift and cannot police arbitrary test code or concurrent writers.

This workflow checks a local application. It grants no install permission, signs nothing and contacts no registry. Follow [package review](package-cli.md) and [operator trust policy](security.md) separately. Headless results alone cannot establish real browser, physical terminal or accessibility conformance.

## Qualify progressive enhancement

The JSX and TSX starters enable this gate in `npm run qualify`. For an existing trusted project with the updated SDK, use `taf qualify --progressive --target 1.4.0 --key enter --json` (choose the project's target) or pass `progressive:true` to `qualifyProject`. Without the flag the original two-profile report is unchanged.

The additional worker runs the same keys from a fresh session for each row below at **80×25**, **40×14** and **20×8**. The ordinary captures still use `--size`. Seed 42 and reduced motion apply throughout. Keep scripts short. The worker has a 15-second deadline and accepts up to 1023 keys, reserving one operation for grant withdrawal.

| Scenario | Evidence |
| --- | --- |
| Plain | Decoded CP437 reader output at startup and the new words after each input, without ANSI commands |
| ANSI 16 | The current screen reconstructed from actual CP437 transport deltas, including cursor movement and overwrites. Authored foregrounds 0–15 and backgrounds 0–7, or terminal default |
| Indexed 256 | UTF-8 byte session with 256-color capabilities. Both channels must be indices 0–255 or default before encoding |
| Truecolor | UTF-8 byte session with RGB available |
| Denied | Web cells without a pixel grant |
| Graphics | Web cells with an explicit 8×16 pixel grant per cell |
| Withdrawal | Revoke that grant in the same session, request a redraw at unchanged dimensions, then continue the script without images |

At each boundary, including startup, the helper checks accessibility, focus, actions, exit status and semantic content against plain mode at that size. Control records must also match across sizes. Keep decorative content out of the semantic tree. Layouts with intentionally different menus or semantic wording need their own task-specific tests. Exit results must agree, and each session must clean up. The compact `qualification.progressive.runs` contains counts, dimensions and whether pixels actually appeared. A grant alone does not demonstrate pixel rendering. A failure stops packaging. Inspect the named scenario, size and step locally with synthetic data.

### Specify what a caller must be able to do

The basic, JSX and TSX starters run `assertProgressiveApp` from `npm test`. Replace their expectations when changing the app. Identical but incorrect behavior can pass a comparison. Check actual words for state, choices, outcomes and the next action, including while narrow. For example, Set List must reach Verse and exit with index 1.

```js
import assert from 'node:assert/strict'
import {assertProgressiveApp} from '@lowtolerance/taf/testing'
import app from '../dist/app.js'

await assertProgressiveApp(app, {
  steps:[{key:'enter'}, {key:'tab'}, {key:'enter'}],
  withdrawAfter:1, expectedResult:1,
  check({tier, step, text}) {
    if (step === 1) assert.match(text, /2 \/ 4  Verse/)
    if (tier === 'plain' && step === 2) assert.match(text, /> button Quit/)
    if (tier !== 'plain' || step === 0) assert.match(text, /Next cue/)
  }
})
```

The synchronous callback sees the current visual cells or just the new plain output. `wireBase64` contains the bytes since the previous checkpoint. The withdrawal scenario repeats the selected step after revocation (default step 0). Choose a boundary before exit. For unsolicited events use `{advance:20}` to move the test clock by 20 ms. Assert that a `status` announces the outcome once and routine ticks stay quiet. Set `requirePixels:true` for a script that claims images on every size, including before withdrawal. The starter apps are cell-only.

### Separate visual review

Review the [progressive presentation](responsive.md#progressive-presentation) of each claimed tier on the intended clients. Inspect the decoded classic layout, legibility at narrow widths, preserved shapes, deliberate xterm palette choices, texture, contrast and the usefulness of optional artwork. Check source artwork for scaling or quantization from a richer tier. Record captures and any unreviewed tiers or clients separately. Headless assertions cannot judge these qualities or establish physical terminal, browser, Kitty or Sixel behavior.

## Rehearse a denied handoff

In the framework checkout, run `npm run --silent check:agent`. The [two-app rehearsal](https://github.com/lowtolerance/TAF/blob/integration/taf-1.5-dev/scripts/check-agent-intents.mjs) uses disposable signed bindings and a synthetic caller. The editor sends a display label as the item ID. The audit records INTENT_DENIED. Replay the denial, use the selected record's ID, replay the success and confirm that the original disallowed destination remains denied. Compare the first differing checkpoint and verify zero active host sessions after both profiles. Never loosen policy to repair an application mapping.

Maintainers should run `npm run build:api` after changing public declarations, review generated locations and props, then run `npm run verify`. The drift check, CLI suite, packed consumer, signed rehearsal and installed application checks run without an AI service.

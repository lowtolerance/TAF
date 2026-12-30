# Working on TAF

TAF is an ESM terminal application framework. This branch develops 1.5 against an isolated snapshot. See [decisions and release gates](docs/roadmap-1.5.md).

## First application

1. In a verified checkout run `npm ci --ignore-scripts` and `npm run create -- ../set-list --template tsx`. Use `--template jsx` for a JavaScript counter with strict JSX checks.
2. Work in the generated folder. Use the installed public exports. Discover them with `npm run --silent api -- --json`. Use `--module @lowtolerance/taf/testing --symbol recordApp`, `--component Button`, `--schema manifest` or `--diagnostic TAF_COMPILE` for [focused lookups](docs/agents.md). Read the referenced declarations for context. Keep UI imports separate from Node-only developer APIs.
3. Run `npm run dev -- --inspect --reader` on loopback. Use `npm start` for the keyboard path. Stop the preview after testing. A save restarts workers by default. Try [checked hot reload](docs/sdk.md#state-preserving-preview) with `npm run dev:hot -- --inspect --reader` on synthetic JSX or TSX fixtures. Version the root previewState, use stable ids and keys, and verify cold startup independently.
4. Replay a short trace with `npm run --silent capture -- --profile ansi --size 40x14 --key enter --inspect --json`. Repeat with `--profile web`. Check capture.text, frame attributes, semantics and queue diagnostics. Use decoded wireBase64 for CP437 claims. Never copy real caller data into fixtures.
5. Use `npm run --silent build -- --json` for compiler diagnostics. Fix the source at the reported file, line and column. Rerun the same interaction and `npm test`. Use `npm run --silent qualify -- --size 40x14 --key enter --json` to validate, rebuild, test, check both profiles and package matching bytes. Add `--replay` with a reviewed baseline to verify every checkpoint. Check exit status, completed stages and digest. Check the archive with a [read-only package plan](docs/package-cli.md#plan-a-change-before-approving-it) using the trusted digest. Check file hashes, permission changes, exact pins, warnings and blockers. Never auto-approve a review ID. Do not publish or activate it.

For repository work, use [the registry guide](docs/registry.md). Browse offline with `taf registry list --source FILE --json`. Treat publisher names as claims. Only use pins supplied by a trusted operator or generated inside a disposable fixture. Resolve exact releases, review each dependency and record blockers. Never infer approval from a digest or execute code from a snapshot.

Use [the signed workflow](docs/security.md) with ephemeral in-memory keys and disposable stores for tests. Keep real private keys outside projects, arguments, fixtures and diagnostics. A signed plan writes an audit event. Never use a live approval log for rehearsals. Exercise denial, stale approvals, revocation, pending reads and retained services. Bind trusted host functions only.

For application links, read [navigation and intents](docs/intents.md). Reuse the public router and Link. Test both direct invocation and history under a changed caller policy. Allow only signed host bindings, declare the action, and await the complete child lifetime. Use disposable read-only document tickets. Keep payloads and private references out of URLs and audit events. Check restored focus, denied replies and stale reads.

## Build up, never down

Progressive enhancement is a core tenet of 1.7. Build every view, game and example in this order. Finish and check each step before starting the next.

1. **Text.** The app is complete in plain mode: state, choices, results and what to do next. Put news that arrives without a keypress in a `status` element, because plain mode only announces live regions. Keep per-tick changes out of it.
2. **ANSI 16.** Compose for 80×25 CP437 with inks 0–15 and backgrounds 0–7. This drawing sets the layout and the shapes for the color tiers above it. Confirm it from decoded `wireBase64`.
3. **Indexed 256.** Keep the shapes and choose xterm indices by hand. Do not quantize truecolor art.
4. **Truecolor.** Add gradients, light and texture.
5. **Graphics.** Add pixels only where the host has granted them. The cells underneath stay usable if the grant is refused or withdrawn.

Never scale or quantize a richer tier to make a poorer one. No rule, control or piece of information may exist only in a higher tier. Select artwork with `presentationTier` and roles with `createProgressiveTheme`. See [progressive presentation](docs/responsive.md#progressive-presentation). Capture every tier you claim and list any you did not check.

## Regression checks

- In Set List, run `npm run --silent capture -- --size 40x14 --tap 18,8 --key enter --record example.trace.json`. Use synthetic data and a new file. A trace includes inputs, screen contents and, for byte transports, the transcript. Review it before sharing.
- Run `npm run --silent capture -- --replay example.trace.json --debug --json` after editing. For `TAF_REPLAY`, inspect error.step (0 is startup), error.diff.cells and error.diff.semanticIndices. Match error.debug.events to that step and check focus, activation and the next frame. [Diagnostics](docs/sdk.md#debug-a-session) are opt-in. Only select reviewed synthetic values and keep timing out of goldens. Repair the first mismatch and replay before updating a reference.
- Test motion with `advance`, `reducedMotion` and an observed mode. Check `assertAccessible` and `assertCleanCapture`. Scope optional resource counters to each caller. Read [the testing guide](docs/sdk.md#record-and-replay) for budgets and limits.

## Studio changes

- Keep [Studio](docs/studio.md) on public imports. Keep the loopback gallery limited to bundled samples. Use a disposable TSX starter for source edits and trusted execution. Exercise read-only denial, stale drafts, compiler jumps, preview teardown and exact bundle comparison. Run `npm run check:sdk` and `npm run bench:studio`.

## Graphics changes

- Use [Layer and Surface](docs/graphics.md) on the shared Screen. Check the true paint order, source-order keyboard focus, modal ownership, stale pointer reports, clipped wide glyphs and caret occlusion. Compare both still and animated frames in Light Table. Run `npm run bench:graphics` and report encoded bytes separately from timing.
- [Fullscreen bitmaps](docs/bitmap.md) require explicit per-caller host capabilities and an independent text path. Keep encoder imports out of ordinary views. Verify cleanup before returning to text, including a blocked writer. Never infer terminal support from a browser capture or an in-memory transcript.

## Framework changes

- Preserve the single input reader, keyed state, focus, lifecycle cleanup, clipping and shared screen. Keep terminal protocols out of application logic. Pair every pointer action with a keyboard path. Respect plain mode, reduced motion and caller-specific grants.
- Prefer public APIs in examples, tests and Studio. Update JS and declarations together. Test a packed consumer. Keep optional code out of runtime imports. Never run third-party archives to inspect them.
- After changing public declarations run `npm run build:api` and review the generated export and component diffs. Run `npm run check:agent` to replay a denied handoff, repair the item mapping and verify the denied control.
- Run the relevant focused tests, then `npm run verify`. Use `npm run check:sdk` for the installed workflow. After editing a compiled repository JSX example use `npm run build:jsx` and review generated diffs.
- Report OS, Node, revision, commands, failures and unrun checks. Distinguish headless simulations, browser runs and physical clients. Review scope before modifying upstream or downstream repositories.

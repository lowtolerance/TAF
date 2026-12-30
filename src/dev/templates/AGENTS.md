# Develop this TAF app

Work from this trusted project directory. Keep the pinned local SDK and compiler. Use synthetic data and loopback previews. Never execute an unknown archive, infer permission from a digest or approve an installation automatically.

Build up, never down. Finish plain text first, with every state, choice and result in words. Then compose for ANSI 16 in CP437 at 80×25. Then choose 256-color indices by hand, then add truecolor, then add pixels where the host grants them. Never shrink or quantize a richer version to make a simpler one, and never put information or controls only in a richer one. See [progressive presentation](node_modules/@lowtolerance/taf/docs/responsive.md#progressive-presentation).

1. Inspect `src/app`, the other source files, `taf.json` and `src/check.mjs`. Use `npm run --silent api -- --json` for the installed catalog. Request focused JSON with `--component button`, `--module @lowtolerance/taf/testing --symbol recordApp`, `--schema manifest` or `--example "Night Harbor"`. Use one selector at a time. Read package-relative references under `node_modules/@lowtolerance/taf`. Import only public entry points.
2. Preserve keyboard navigation, visible focus, accessible labels, narrow layouts, ANSI16 and reduced motion. Keep developer tools out of caller code. Use `npm run dev -- --inspect --reader` on loopback and stop it after use. Try `npm start` for the keyboard path.
3. Run `npm run --silent build -- --json`. Fix the first compiler diagnostic using its one-based line and column. Use `npm run --silent api -- --diagnostic TAF_COMPILE --json` for guidance.
4. From a known good state run `npm run --silent capture -- --profile ansi --size 40x14 --key enter --record baseline.trace.json --json`. Use a fresh filename. Inspect the text, semantics and frame. Repeat on web. Recordings contain inputs and screens. Keep recordings, debug reports and test output local.
5. After editing, run `npm run --silent capture -- --replay baseline.trace.json --debug --json`. Inspect the first differing step and cell coordinates. Review intentional changes before replacing a reference. Add tests for the change and run `npm test`.
6. Run `npm run --silent qualify -- --size 40x14 --key enter --replay baseline.trace.json --json`. Check exit status, both captures, progressive.runs, replay and the bundle digest. Keep app-specific checks in src/check.mjs. Review visual quality separately and list any clients or artwork you did not inspect. The starter uses target 1.4.0. A qualified local archive still requires separate operator review. Never publish or deploy from this workflow.

For the report format and troubleshooting see [the installed guide](node_modules/@lowtolerance/taf/docs/agents.md).

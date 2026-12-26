# Candidate showcase

Use Node 24 and npm ci. Run these examples locally in a disposable working directory. Lookout can make network requests and Studio writes projects. Keep them out of untrusted caller sessions until the board supplies per-caller storage and process limits.

| Command | Application | Source PR |
| --- | --- | --- |
| npm run office | Document editing | #42 |
| npm run sqlite | SQLite Browser | #25 |
| npm run studio | Animation editor | #32 |
| npm run taillight | Tracker | #7 |
| npm run lookout -- --demo | Service monitor | #8 |
| npm run stepdeck | Pad sequencer | #30 |

This branch overlays the example sources and their tests on 3cbf466. Stepdeck carries a local copy of the diagnostics helper from a5ad607. No 1.3.1 runtime or audio backend is required. The helper can be removed upon adoption of the corresponding upstream module.

Run node scripts/build-jsx.js --check and node --test --test-concurrency=1. Use the serial result alongside regular CI to distinguish host contention from repeatable failures. This staging branch is not a release artifact.

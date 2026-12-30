# Optional checkpoint eligibility

[optional.patch](optional.patch) targets the [pinned 1.2 preview](https://github.com/lowtolerance/TAF/tree/2d869383aaffdffa144e837db498645d1f4ef1f3). It makes `AppView.canCheckpoint` optional and read-only, updates the live guide and exercises migration with both kinds of views in the existing package check. The live getter and migration runtime stay unchanged.

A 1.1 host can supply its original view. Callers using the preview should change `canMigrate: () => ui.canCheckpoint` to `canMigrate: () => ui.canCheckpoint === true`. Read the property inside the callback on each attempt. A missing value denies migration.

## Reproduce in a disposable checkout

From the planning repository root with the pinned commit available locally, set up a detached copy and run the package comparison. The last command expects the temporary build to retain the old version string solely for this test.

```sh
git worktree add --detach ../taf-checkpoint-trial 2d869383aaffdffa144e837db498645d1f4ef1f3
patchfile="$PWD/planning/1.3/checkpoint/optional.patch"
(
  cd ../taf-checkpoint-trial &&
  git apply --check "$patchfile" &&
  git apply "$patchfile" &&
  npm ci --ignore-scripts &&
  npm run verify &&
  npm pack --offline --ignore-scripts
)
node planning/1.3/check.mjs 1.2.0-rc.1 ../taf-checkpoint-trial/lowtolerance-taf-1.2.0-rc.1.tgz --optional-checkpoint
```

The rebuilt archive passed the old structural view and guarded read checks on Linux x64 with Node 22.5.0, 22.24.0, 24.22.3 and 26.15.1. The negative fixture must report TS2322 for assigning the optional property directly to a boolean. The full patched checkout passed 196 tests, three client checks and offline package verification on Node 24.22.3. Native Windows validation remains pending.

Keep the trial archive private and disposable. The changed declarations and documentation change package bytes. Integration requires a new candidate identity, checksums, qualification and approval. This trial leaves RC1, downstream pins and certification evidence intact.

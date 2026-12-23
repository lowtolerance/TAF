# TAF 1.3 cross-branch review

**Decision.** The isolated drafts can run together on the 1.3 foundation
after one manual renderer resolution. Keep 1.2 qualification independent.
This review produces a disposable source directory. It makes no branch,
runtime, package version or service changes.

## Which changes to carry forward

Use the pinned [tree and commit list](build.mjs). The PR labels below refer
to the snapshots in that file. Moving branches can produce different results.

| Source | Finding and action |
| --- | --- |
| #10, #11, #12, #14, #15 | Already ancestors of #16 through [the assembly commit](https://github.com/lowtolerance/TAF/commit/e2123ee657adbcfff72c35bf151ccd94de75f90c). Avoid replaying the prototypes. Keep the manifest, audio and interop re-exports under planning pointed at their single implementations under src/services. |
| #16 | Common base at 457ab36ff3. Use the public service entry points and typed host grants. The development package still reports 1.1.0. Identify it by commit and contents. |
| #20 and #13 | The parent-dialog readiness change is duplicated in test/ui/session.test.js. The combined file matches #20, which also covers resize and external invalidation. Keep the reference desktop a consumer. |
| #17 and #18 | The downward transition compositor depends on the grapheme-aware surface writer. Exercise both UTF-8 and CP437 with a joined emoji, a decomposed accent and a clear between snapshots. |
| #18 and #20 | Git combines src/term/screen.js cleanly. Preserve both the indexed clear and wide-pair accounting. Resolve the widget writer conflict as described below. |
| #19 through #23 | Use the reader, descriptor diagnostics and modifier fix together. Virtual Ctrl/Alt character flags had been lost before command dispatch. The addition of KeyInput.alt and #17's motion budget combine cleanly in src/ui/view.d.ts. |
| #21 through #22 | Keep the live-view grant and queue fixes with the notification API. A host must sweep after permission changes. A callback already executing must cooperate with cancellation. |

### Manual resolution

In `src/ui/draw.js`, selecting either complete side loses behavior. Preserve
#18's widget writer arguments `runs`, `from` and `to`. Fill the visible span,
then draw only complete measured clusters and return if runs are present.
For ordinary strings, use #20's `measureLine(value)` and pass the array key
through to the overflow helper. Only an actual marquee serializes its key.
The script checks all four shared file results against reviewed Git blob IDs.
If they change, inspect the new inputs and rerun the checks before updating
the pins. Do not carry this textual resolution over blindly.

## Reproduce locally

Use a trusted clone with Git, tar, Node 24 and npm. A full clone that has
fetched the development branches normally has the required trees. With a
shallow checkout, obtain the reviewed histories first. The script does not
fetch them. From this branch, run the following in a POSIX shell.

```sh
out=$(node planning/1.3/rehearsal/build.mjs) || exit 1
printf '%s\n' "$out"
cd "$out" || exit 1
npm ci --ignore-scripts --no-audit --no-fund
node --test combined.mjs
node node_modules/typescript/bin/tsc --noEmit --strict --module NodeNext --target ES2022 consumer.ts planning/1.3/motion-effects/consumer.ts
npm run verify
npm pack --ignore-scripts --offline
node planning/1.3/check.mjs 1.1.0 ./lowtolerance-taf-1.1.0.tgz
node scripts/bench-mixed.js --seed 42
```

The printed path ends in `taf-review-*/source` under the system temporary
directory. Remove its temporary review directory after inspection. The
fixtures are outside the package. Ordinary shallow PR CI checks the draft's
base and does not perform the cross-branch rehearsal.

## Local evidence

Linux x64, Node 24.24.0, with the locked development dependencies.
The combined checkout passed 311 repository tests, 19 foundation checks,
three transport client checks, JSX, developer tooling and offline package
verification including the generated reader. The separate 1.1 consumer and
legacy host checks passed against the 152-file local archive. This exercises
the baseline declarations without certifying a live runtime.

Five [combined tests](combined.mjs) cover CLI validation against the desktop
catalog, denied launches, vertical replacements, focus, typed replies,
live feed updates during a reveal and permission loss. A [strict TypeScript
consumer](consumer.ts) checks that the motion, input, command menu and
read-only view declarations remain usable together.

One seeded run of the combined 200-caller scenario accounted for all 2,900
keys and 120 chat posts. Of 900 spectator publications, 885 reached distinct
frames and 15 were superseded. The feed is suitable for current state.
Retain a separate ordered log if every combat event matters. No production
throughput claim follows from this single simulated run.

The same local archive passed five [Nightline preview](https://github.com/lowtolerance/Nightline/pull/39)
checks, five [DCC preview](https://github.com/lowtolerance/Dungeon-Caller-Crawl/pull/22)
checks and one paired two-terminal run. The paired test follows a rescue
from notification through picture-in-picture and full view, then returns
to the intact mail draft. Both apps use a local host and synthetic identities.

## After 1.2 approval

A read-only comparison of #6 at 61344a5e82 with 1.1 at 1d3bb92c93
found five files changed on both lines. Reconcile README.md and package.json
with the approved metadata. Keep both consumer inventories in
scripts/check-package.js and scripts/fixtures/consumer.ts. In
src/runtime/index.js retain the approved checkpoint getter and live exports
alongside 1.3 motion suspension, display ownership and per-scope read
cancellation. Test pending input, queued keys, transfers, child return,
disconnect and stale generations before allowing rollout. Revisit the
[structural AppView finding](../compatibility.md) against the approved types.
No 1.2 code was applied in this rehearsal.

# TAF 1.3 · Foundation review

[Cross-branch rehearsal](rehearsal/README.md) covers the pinned 1.3 drafts, shared files and the checks still due after 1.2 approval.

**Release candidate.** Use the [current foundation API guide](../../docs/foundations.md) and [packed consumer](../../scripts/fixtures/foundations.ts) alongside the [W2 view controller](../../docs/widgets.md#pointer-and-modal-input-13-development). The earlier ADR sketches here describe goals and can differ from the tested APIs. The combined package is 1.3.0-rc.1, including mouse input. The rehearsal below records the original branch inputs. Keep test archives local and separate from stable artifacts. The [optional checkpoint patch](checkpoint/README.md) remains independent of this controller.

**Planning baseline.** This branch starts at the [roadmap commit](https://github.com/lowtolerance/TAF/commit/75a570f598d19930e03b09545073a0e452695f21) on top of stable 1.1. The files under `planning/` stay outside the package. The checkout runs the service tests and W2 checks as part of `npm run verify`. The alpha integrates those drafts on the released 1.2.0 runtime. The required canCheckpoint boolean remains part of AppView.

[The compatibility review](compatibility.md#review-finding--structural-appview-implementations) reproduces the 1.1 host break and tests a proposed declaration change. [The W2 experiments](w2/README.md) cover fragmented pointer reports, paste and grapheme measurement. The controller is available for development on this branch only.

Start with the decision about **who owns input**. A host can inspect the key queue while an app opens a child dialog and later resumes reading keys. A new pointer reader competing with it could steal a key or deliver a click to the wrong dialog. [ADR-01](interaction.md) proposes choosing one reader at construction. Review the transition between an event-aware parent and a legacy child before freezing that boundary.

| Review area | Proposed architecture decisions | Evidence for review |
| --- | --- | --- |
| [Interaction](interaction.md) | 01 input and capabilities, 02 semantics, 03 measurement, 06 extension APIs | Same command across renderers, stale geometry rejection, one width policy |
| [Host services](services.md) | 04 lifecycle, 05 principal and persistence, 07 manifest, 08 trust, 10 audio | Scoped grants, interruption and recovery cases, silent fallback |
| [Compatibility](compatibility.md) | 09 public API and upgrade policy | Import inventory, version pins and a reproducible TypeScript compatibility finding |

## Run the W1 consumer

Use Node 22.5+ and npm. From the planning checkout, run `npm ci --ignore-scripts` once for the locked compiler and Node declarations. Use only trusted local archives. The harness runs the installed CLI and application code.

For a local smoke check of the current branch, run from the repository root.

```sh
npm pack --offline --ignore-scripts
node planning/1.3/check.mjs 1.1.0 ./lowtolerance-taf-1.1.0.tgz
```

For a comparison with the recorded revisions, pack each [pinned checkout](compatibility.md) separately with `npm pack --offline --ignore-scripts` and place both archives in a sibling directory called `archives`. Run from the planning root.

```sh
node planning/1.3/check.mjs 1.1.0 ../archives/lowtolerance-taf-1.1.0.tgz
node planning/1.3/check.mjs 1.2.0-rc.1 ../archives/lowtolerance-taf-1.2.0-rc.1.tgz
```

[check.mjs](check.mjs) prints the input SHA-256, installs offline in a fresh directory with a space and non-ASCII character in its path, checks metadata and CLI, then compiles and runs a strict NodeNext consumer. Compare the printed digest to an independently approved record when testing release artifacts. Version mismatch fails. A 1.3 archive must pass both fixture sets unchanged.

- [Shared consumer](fixtures/consumer.ts) drives a menu through UTF-8, CP437 and cell sessions. It checks a child dialog, grant isolation, split keys, cancellation, resize, one pending read, backpressure, width and transfer boundaries.
- [Candidate consumer](fixtures/live.ts) exercises a generation lease, disposal and checkpoint eligibility under typeahead and a child dialog. It runs for 1.2 and 1.3.
- The [1.1](fixtures/surface.ts) and [candidate](fixtures/live-surface.ts) inventories check declared names and load runtime imports. The harness allows compatible additions. It samples behavior and signatures, so retain the full repository verification suite.
- [Legacy view probe](probe.mjs) checks structural assignability and the effect of making the RC1 property optional. The [migration check](fixtures/checkpoint.mjs) tests missing and non-boolean values in JavaScript.
- [W2 consumer](w2/consumer.ts) compiles and executes alongside the prototypes in the temporary directory. The harness also runs both W2 test files against the installed package.

## Evidence and remaining matrix

Local Linux x64 results with TypeScript 5.9.3 and source-built tarballs. These checks establish a planning baseline only. All 14 W2 tests passed with both packages on each Node line below. The shared and live columns exclude the separately reported [RC1 structural incompatibility](compatibility.md). The probe reproduced the same TS2741 on all four lines and TS2322 for the unguarded reader in the compiler simulation.

| Node | npm | 1.1 shared | RC1 shared + live | Native Windows W1 |
| --- | --- | --- | --- | --- |
| 22.5.0 | 10.9.4 | Pass | Pass | Pending |
| 22.24.0 | 10.9.4 | Pass | Pass | Pending |
| 24.22.3 | 11.19.1 | Pass | Pass | Pending |
| 26.15.1 | 10.9.4 | Pass | Pass | Pending |

The original planning checkout also passed `npm run verify` on Linux with Node 24.22.3, including 165 tests and three client checks. Its 103-file tarball matched the stable source build byte for byte. The existing [RC1 verification run](https://github.com/lowtolerance/TAF/actions/runs/51334785226) predates this harness.

1. Run both archives on native Windows for 22.5.0, latest 22.x, 24.x and 26.x. Add macOS 24.x and 26.x as supplementary coverage. Record OS, versions, archive hash, failures and skipped tests per job. Check modern SQLite support separately with the full suite.
2. For the implementation branch, repeat with the certified 1.2 archive and the proposed 1.3 build. Include unmodified previous app fixtures, both JSX transforms, SSH, WebSocket and Telnet loopback, path handling, process cleanup and offline install.
3. Log real client versions and effective profiles separately for OpenSSH, SyncTERM, Windows Terminal, a Unix terminal and web preview. Exercise 40×20, 80×25, 132×43 and 300×120, mixed 128-key bursts, fragmented paste, modal resize and transfer reset. Require no lost or duplicated keys. Compare keyboard and plain outcomes with NVDA and a second OS screen reader.

## Sequence after review

| Work | Depends on | First acceptance case |
| --- | --- | --- |
| W1 close | Decision review and certified baseline for final comparison | Reconcile the host mock finding, rerun unchanged consumers and record platform gaps before declaring contracts stable |
| W2 input and geometry | W1 | Fragment a pointer report across a resize. Reject stale hits and keep surrounding keys in order |
| W3 semantic output | W2 | Open and dismiss one masked dialog with keyboard and plain commands. Announce focus once and expose no value |
| W4 identity and storage | W1, parallel with W2 | Revoke a grant during a write. Verify atomic recovery and tenant isolation |
| W5 extensions and descriptor | W2–W4 | Load a trusted component through public APIs and reject a missing required grant before loading code |
| W5a optional audio | W2–W5 | A denied cue leaves the same input sequence, state and text as a silent session |
| W6 release evidence | W5 and W5a | Run external consumers and rehearse Nightline and DCC with reviewed pins and rollback evidence |

After certification, start runtime integration from the approved 1.2 revision. Carry forward the reviewed planning changes separately and compare with the [roadmap gates](../../docs/roadmap.md#6-release-gates). Keep the candidate branch, downstream pins and release artifacts untouched during W1.

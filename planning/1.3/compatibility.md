# ADR-09 · Preserve the documented 1.x surface

**Proposed.** The [release guide](../../docs/release.md#public-1x-api) defines the public entry points. Use the declarations and documented behavior together. Keep ESM, MIT, Node >=22.5, zero core runtime dependencies and the existing CLI. Make new interaction modes opt-in. Retain deprecated behavior throughout 1.x with a migration example. Reserve incompatible defaults for a major version.

## Comparison inputs

| Role | Pinned source | Locally packed SHA-256 |
| --- | --- | --- |
| 1.1.0 stable | [1d3bb92](https://github.com/lowtolerance/TAF/tree/1d3bb92c93a3b118dc131beb61c8c4d52d3b84f9) | `70276c4bf6dc8d75142964dc17da51aaec7272541199f76db9ad536e7388c7ad` |
| 1.2.0-rc.1 provisional | [2d86938](https://github.com/lowtolerance/TAF/tree/2d869383aaffdffa144e837db498645d1f4ef1f3) | `65710c3aa5936163b43bb415ecb753cdd9f6d3eb75c9ca1394d4a2d475b5973b` |

Packed on Linux with Node 24.22.3 and npm 11.19.1. These hashes identify local inputs. Verify release provenance independently. [PR #6](https://github.com/lowtolerance/TAF/pull/6) subsequently changed CI and a client fixture at its branch head. Keep the recorded candidate pin fixed until certification identifies the approved artifact.

## Stable surface and candidate delta

The package name is `@lowtolerance/taf`. The [executable 1.1 inventory](fixtures/surface.ts) lists value and type imports for all 24 documented entry points. The [RC1 supplement](fixtures/live-surface.ts) adds eight runtime values and fifteen named types across two paths. This includes one new path.

| Suffixes | Preserve in 1.x |
| --- | --- |
| Root, `/jsx-runtime`, `/jsx-dev-runtime` | Factories, aliases, automatic transforms, fragments and root UI types |
| `/ui/node`, `/ui/draw`, `/ui/view`, `/ui/theme` | Trees, region invalidation, focus, key dispatch, budgets, roles and loops |
| `/term/screen`, `/term/width`, `/term/caps`, `/term/cp437` | Cell snapshots, column widths, profiles and encoding |
| `/term/painter`, `/term/ansi`, `/term/mci` | Cursor drawing and trusted art parsing |
| `/term/input`, `/term/decoder` | Complete and fragmented key input |
| `/session`, `/runtime` | Session ownership, transports, transfers, app views, nested apps and explicit grants |
| `/transport/memory`, `/transport/stdio`, `/transport/web`, `/transport/ssh`, `/transport/telnet` | Host-provided adapters, existing password behavior, normalized cell keys and byte streams |
| `/sqlite` | Default application export and host/service types |
| RC1 additions to `/runtime` | Live resources and apps, JSON loading and watching, app registry and update manager |
| RC1 new `/runtime/process` | Process host and worker entry points for trusted modules |

The manifest has nine export patterns in 1.1 and ten in RC1. Keep existing wildcard paths resolvable. Exclude private declaration helpers and undocumented JS names such as `/ui/draw`'s `paint` from the supported extension surface. Preserve the [CLI](../../docs/development.md) commands `create`, `start`, `dev`, `sqlite` and documented flags. The smoke check covers help and version. Full command behavior stays in the repository tests.

## Review finding · structural AppView implementations

**[Ready-to-apply patch and archive checks](checkpoint/README.md).** The separate patched build also passes the structural probe. Use the guarded reader described below.

**Confirmed source incompatibility, limited to particular consumers.** RC1 adds a required `readonly canCheckpoint: boolean` to [AppView](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/runtime/index.d.ts#L5-L13). A host supplying the old shape now fails type checking even when its app never migrates. A normal app receiving its view through `runApp` still works.

The [probe](probe.mjs) compiles a [1.1 view with typed child apps](fixtures/legacy-view.ts) and two [RC1 readers](fixtures/rc-reader.ts). It reruns the RC1 comparison with only the property made optional in the compiler's in-memory file reader. The installed files, runtime and archive stay untouched.

| Strict TypeScript 5.9.3 consumer | 1.1.0 | RC1 | Optional field simulation |
| --- | --- | --- | --- |
| Assign supplied 1.1 view to `AppView` | Compiles | TS2741 | Compiles |
| Return `ui.canCheckpoint` as a boolean | Field absent | Compiles | TS2322 |
| Return `ui.canCheckpoint === true` as a boolean | Field absent | Compiles | Compiles |

The harness requires exactly the recorded diagnostic in the expected file for each RC1 comparison. It reports the incompatibility explicitly. Other versions must accept the old view. Rerun with the approved archive before closing W1.

**Runtime consequence.** The [live getter](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/runtime/index.js#L26) changes as input, suspension and transfers change. Check it at the migration boundary. Spreading the view into a plain object snapshots the getter and can retain stale eligibility. The [registry](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/runtime/migration.js#L112) requires an explicit true. The [runtime fixture](fixtures/checkpoint.mjs) publishes a new generation during an active step. Missing, false and numeric 1 each keep the old generation. Boolean true permits the handoff.

**Downstream scope.** Source review found no TypeScript implementations of `AppView` in either pinned application. [DCC](https://github.com/lowtolerance/Dungeon-Caller-Crawl/blob/e03d9a4de897f8102cf7d32f664591879f899015/src/service/application.js#L10) inherits the provided view and [compares the flag strictly](https://github.com/lowtolerance/Dungeon-Caller-Crawl/blob/e03d9a4de897f8102cf7d32f664591879f899015/src/games/dcc/door.js#L72). [Nightline](https://github.com/lowtolerance/Nightline/blob/1fd4b1dd3ae6849808ca5fea21f6b3d70034f1ff/bbs/src/live-lobby.js#L97-L109) supplies its own session predicate. This review covers those pins only.

**Recommendation for release review.** Protect existing structural callers under the [1.x contract](../../docs/release.md#public-1x-api). Before the first stable 1.2 release, prefer an optional field on the general view and a strict true check where migration is requested. Document the RC reader adjustment. Changing shipped declarations requires a separately pinned and qualified candidate. No candidate change is part of this branch.

If 1.2 ships with a required field, preserve its boolean guarantee in 1.3. Use an explicit legacy adapter for old hosts and document the outstanding structural break. A test double without migration support can supply `canCheckpoint: false` directly. For new 1.3 features, use a separate opt-in interface or service and test both providers and consumers before freezing a required member.

## Three independent checks

- **Source.** Run unchanged consumers, including type errors expected for incorrect transport input. Keep strict NodeNext and UI-only ES2022 compilation. New APIs need their own downstream fixture before adoption.
- **Wire.** Compare key order, screen content and restored terminal modes. Allow equivalent ANSI diffs. Unknown profiles retain keyboard access and legacy 80×25 ANSI/CP437 behavior without negotiation traffic.
- **Stored data.** Preserve host ownership and schema versions across upgrades and rollback. Test migration interruption and stale grants separately from transient checkpoint restore. Passing the import inventory says nothing about data recovery.

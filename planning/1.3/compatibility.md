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

RC1 adds a required read-only `canCheckpoint: boolean` to [AppView](https://github.com/lowtolerance/TAF/blob/2d869383aaffdffa144e837db498645d1f4ef1f3/src/runtime/index.d.ts). The shared application receives its view from `runApp` and passes on both revisions. A third-party test double that implements the [1.1 shape](../../src/runtime/index.d.ts) can fail at compile time. This separate probe compiled on 1.1 and reproduced TS2741 on RC1 under strict TypeScript 5.9.3.

```ts
import type { AppView } from '@lowtolerance/taf/runtime'
declare const supplied: Pick<AppView,
  'signal' | 'services' | 'screen' | 'cols' | 'rows' | 'key' | 'flush' | 'push'>
const mock: AppView = supplied
```

**Review question.** Does the compatibility promise cover hosts constructing their own views? If yes, model future required capabilities on a separately narrowed view and treat missing checkpoint evidence as unsafe. If only framework-provided views are supported, document that boundary and show how to build test doubles with `runApp` and a memory transport. Keep this open for release review. No change to RC1 is implied.

## Three independent checks

- **Source.** Run unchanged consumers, including type errors expected for incorrect transport input. Keep strict NodeNext and UI-only ES2022 compilation. New APIs need their own downstream fixture before adoption.
- **Wire.** Compare key order, screen content and restored terminal modes. Allow equivalent ANSI diffs. Unknown profiles retain keyboard access and legacy 80×25 ANSI/CP437 behavior without negotiation traffic.
- **Stored data.** Preserve host ownership and schema versions across upgrades and rollback. Test migration interruption and stale grants separately from transient checkpoint restore. Passing the import inventory says nothing about data recovery.

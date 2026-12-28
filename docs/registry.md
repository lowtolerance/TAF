# Discover applications across offline repositories

Use `taf registry` to compare releases from independent operators before installing anything. A repository is a local JSON snapshot and a set of sibling `.tgz` files. It can be your own build folder, a private team mirror or an offline copy of a public catalog. No account, registry server, connection or particular distribution channel is required.

The operator registry works with application versions. The [caller catalog](catalog.md) shows only installed applications that have a trusted host binding and caller authorization. Neither an advertisement nor an approved store change launches code.

## Try Set List

Use a trusted 1.5 checkout and a fresh directory. All commands below work in PowerShell and POSIX shells. Leave the sample ID on the disposable app only.

```sh
npm ci --ignore-scripts
npm run create -- ../set-list --template tsx
cd ../set-list
npm test
npm run package
npm run --silent registry -- build club.json taf-example.set-list-0.1.0.tgz --id club.apps --publisher example.club --visibility private
npm run --silent registry -- list --source club.json --target 1.4.0 --search Set
```

This creates a new snapshot beside the approved input archive. The listing shows one compatible, unpinned release. For this self-built example copy the **snapshot** SHA-256 from the build into `SNAPSHOT_HEX` below. The archive digest printed by `npm run package` identifies a different file. For someone else's snapshot establish provenance and verify the expected digest independently before pinning. Never run an unfamiliar project's npm scripts to inspect it.

```sh
npm run --silent registry -- resolve example.set-list@0.1.0 --from club.apps --source club.json --pin club.apps=SNAPSHOT_HEX --target 1.4.0
npm run --silent registry -- plan example.set-list@0.1.0 --from club.apps --source club.json --pin club.apps=SNAPSHOT_HEX --target 1.4.0 --store ../club-store
```

The suggested order contains just Set List. Review its origin, release, entry, archive hash, four files, grants, warnings and blockers. The store still does not exist. If an operator approves this exact change, replace `REVIEW_ID` with its reviewed registry ID.

```sh
npm run --silent registry -- apply example.set-list@0.1.0 --from club.apps --source club.json --pin club.apps=SNAPSHOT_HEX --target 1.4.0 --store ../club-store --approve REVIEW_ID
```

Never pipe review output into automatic approval. The store only activates verified package metadata and retains the original bytes. The host decides what can run, for whom, with which services.

## Compare two repositories

In the same trusted project change the version in `taf.json` to `0.2.0` and add `"requires": ["audio"]`. Build a second snapshot from this new version. Marking the visibility public only labels the local file. No command publishes it.

```sh
npm run package
npm run --silent registry -- build preview.json taf-example.set-list-0.2.0.tgz --id preview.apps --publisher example.club --visibility public
npm run --silent registry -- list --source club.json --source preview.json --pin club.apps=SNAPSHOT_HEX --pin preview.apps=PREVIEW_HEX --store ../club-store --target 1.4.0 --updates --json
```

Use the second snapshot's trusted digest for `PREVIEW_HEX`. The JSON shows one eligible upgrade, the installed version and the new service request. Use the same sources, pins, store and target for the next steps.

- Run `resolve example.set-list@0.2.0 --from preview.apps` to see the proposed order. Review each dependency separately before its dependent. Re-run resolution after each change.
- Run `plan example.set-list@0.2.0 --from preview.apps`. Expect `MISSING_GRANT`. Propose `--grant audio` only if appropriate. Repeat `--grant` per service and use `--policy FILE` for [operator limits](package-cli.md#operator-policy). Inspect the permission increase. An optional grant can be withheld.
- Use `apply` with identical options and a fresh approval to install the reviewed upgrade. A new `list --updates` then returns no releases. If a release is withdrawn, add `--revoke ARCHIVE_HEX` for its archive digest on every subsequent operation. A denied digest cannot be selected from a different mirror.
- Use [package review](package-cli.md#plan-a-change-before-approving-it) with `packages plan rollback example.set-list --sha256 ORIGINAL_ARCHIVE_HEX --store ../club-store --target 1.4.0` to review the retained original without trusting a new source. Recheck host policy and revocations explicitly for direct package operations. Rollback needs fresh grants. Protect data and plan migrations separately.

## Operator API

Use the Node-only `@lowtolerance/taf/registry` export. Host tools, a future Studio inspector and automation can work with the same immutable results. Keep synchronous filesystem and hashing work off the caller loop. The host supplies the trusted fingerprints below.

```js
import {createRegistry} from '@lowtolerance/taf/registry'

export function reviewNext(pins, revoked) {
  const registry = createRegistry({
    sources: ['club.json', 'preview.json'], pins, revoked,
    target: '1.4.0', store: '../club-store'
  })
  const updates = registry.discover({updatesOnly: true, id: 'example.set-list'})
  const selection = {source: 'preview.apps', id: 'example.set-list', version: '0.2.0'}
  const {steps, blockers} = registry.resolve(selection)
  if (blockers.length || !steps.length) return {updates, blockers, steps}
  const request = {...steps[0], policy: {allowServices: ['audio'], denyDowngrade: true}}
  return {updates, steps, request, review: registry.plan(request)}
}
```

This deliberately requests no grants. Review which step is first, add only explicitly proposed grants to the request, and review it again. Keep approval separate from the program that discovers updates. A trusted writer calls `registry.apply(request, approvedReviewId)` using the current trust policy and the exact reviewed request. A resolved step carries the expected archive digest. A changed digest requires a new decision.

| Operation | Contract |
| --- | --- |
| `writeSnapshot(path, {id, publisher, visibility, archives})` | Inspect explicit sibling basenames through the existing package reader and schema 1 parser. Create a new JSON file exclusively. Return the snapshot and exact file SHA-256. |
| `readSnapshot(path)` | Validate the metadata and return the same shape. No archive access. |
| `createRegistry({sources, pins, revoked, target, store})` | Supply local snapshot paths. Optional pins map repository IDs to trusted snapshot digests. Optional revoked is a list of denied archive digests. The default target is 1.3.0. Select 1.4.0 or 1.5.0 explicitly. Configure a store for installed state or changes. |
| `discover({search, id, compatibleOnly, updatesOnly})` | All filters are optional. Return sources and releases sorted by ID, newest numeric version first, then source. Search printable ASCII substrings in ID, label, source or publisher. Use the exact dotted ID for automation. |
| `resolve({source, id, version})` | Read the declared dependency graph and any installed versions. Return either ordered steps for independent review or blockers with no partial steps. Zero steps and zero blockers means the exact version is already satisfied. |
| `plan(request)` | Verify the selected file against its digest, size and entire normalized manifest. Return a [package plan](packages.md#reviewed-changes-from-code) with origin metadata and a registry review ID. Verify active transitive digests against source conflicts and revocations. |
| `apply(request, reviewId)` | Re-read snapshots, rebuild the review, then call the underlying store's guarded apply. One archive per transaction. An approval for another origin, set of trusted snapshots, revocations, store state, package policy or grants fails. |

With `--json`, all commands return `schema: 1` and `ok`. Build returns `snapshot` and `sha256`. List returns `sources` and `releases`. Resolve returns `steps` and `blockers`. Plan and apply return `plan` and `applied`. Invalid requests return `error.code` and `error.message`. A successful command exits 0. A blocked or invalid command exits 1. A failed apply writes no new active index.

### Reading a result

- An unpinned repository is browse-only. Its declarations cannot vote on a trusted release or supply a dependency. A pin must match one supplied snapshot exactly. Repeated repository IDs and missing or stale pins fail the operation.
- `compatible` tests the TAF version declaration. `eligible` also requires a pin, no revocation and no conflicting pinned declaration. `update` means an eligible, higher version of an installed ID. Each pinned repository may advertise any ID. Check the publisher independently even for a familiar name. Eligibility does not verify bytes, licensing, publisher continuity or service availability.
- Identical mirrors are allowed. Select the top-level origin explicitly. For a mirrored dependency the lowest repository ID in ASCII order wins. If pinned origins disagree on bytes, size or manifest for one ID and version, resolve the conflict before proceeding. Changing the order or filtering the list cannot hide a disagreement.
- `MISSING_PIN`, `INCOMPATIBLE`, `AMBIGUOUS_PIN` and `REVOKED` identify unusable dependencies. `VERSION_CONFLICT` means two branches require different exact versions. `VERSION_PINNED` means an active version has different bytes. `DEPENDENCY_CYCLE`, `REVERSE_PIN` and `CATALOG_LIMIT` stop unsafe orders. A change requiring simultaneous upgrades needs a coordinated migration. The tool never silently removes another application to satisfy a pin.
- An installed dependency can satisfy an exact pin without being advertised. Review `plan.resolved` for its verified manifest, size and digest. A denied installed dependency blocks a new decision with `REVOKED_DEPENDENCY`. A conflicting pinned advertisement produces `DEPENDENCY_SOURCE_CONFLICT`. Historical byte pins, actual files, package limits, service policy and the current graph are checked during each package review. Recheck the order after every change.

## Snapshot format and operating limits

Schema 1 is UTF-8 JSON with unique keys. The exact root fields are `schema`, `id`, `publisher`, `visibility` and `releases`. Repository and publisher identifiers follow the same dotted lowercase rules as application IDs. Every release contains `file`, `sha256` (64 lowercase hex digits), `size` (compressed bytes) and `manifest` (the full schema 1 descriptor). Whitespace and release order affect the file digest. The writer sorts releases deterministically. Keep exact snapshot bytes when copying a mirror. A provider can supply metadata alone for discovery and stage verified archives beside it for review.

- Up to eight snapshots per operation, each at most 2 MiB and 1–256 releases. A normalized descriptor must fit in 8 KiB. Each snapshot rejects duplicate ID/version pairs, archive digests and case-insensitive file names. The store still limits active applications to 256.
- Archives use portable ASCII basenames up to 240 characters ending in `.tgz`. They follow the existing [archive limits](packages.md#archive-and-store-limits). No routes, nested paths, credentials, imports or install scripts belong in a snapshot. Build requires a filesystem with hard links. Use operator-controlled, stable local directories without symlinks or junctions. Keep policies and trusted pins outside third-party directories.
- Pins are supplied by the operator. Keep them in trusted host configuration. Change a snapshot by creating a new file, verifying its provenance and updating the pin intentionally. Up to 4,096 unique revoked archive digests are accepted. Recreate the registry when trusted configuration changes. Protect direct store writes and enforce host policy on launch and throughout active sessions. Registry revocation alone leaves existing sessions and direct package commands unaffected.
- In pin-only mode `publisher` and `visibility` are claims. Enforce private access at the distribution and filesystem boundaries. Retain the reviewed JSON and operator decision in a protected audit log when needed. The existing store format records package pins and grants. The review ID detects stale decisions and carries no operator identity or single-use guarantee.
- For [signed review and launch](security.md), add `--trust FILE` to check each pinned snapshot against its sibling `.sig.json`, publisher keys, sources and namespaces. Visibility remains descriptive. Add `--actor ID --audit FILE` for operator decisions. Signed plans write audit events. Use `taf registry audit FILE --json` to inspect the checkpoint. After `TAF_AUDIT_COMMIT` the store changed but launch requires reconciliation. See [recovery](security.md#audit-and-recovery).
- Only the opt-in security host enforces signed receipts during launch and checks active sessions. Keep bypass paths operator-only. Remote fetching, automatic installation and execution of untrusted packages remain out of scope. No network service is required.

Run `npm run check:sdk` for a disposable two-repository upgrade and rollback. Use `npm run bench:registry` to measure metadata discovery and exact dependency ordering for 32 and 200 synthetic applications.

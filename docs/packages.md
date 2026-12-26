# Trusted local packages

A host installs the exact archive an operator reviewed. It keeps the app description, dependency pins and grant decision together. See [operator commands](package-cli.md) for a local installation rehearsal and [the JSX catalog](catalog.md) to browse approved apps on a terminal.

For publisher policy, audited approvals and per-caller launch authority, use [the signed workflow](security.md). A direct store write creates no signed approval receipt.

## Choose a trust boundary

Use a private local directory owned by the operator. Protect the directory, its ancestors, the release digests, the host bindings and backups from callers. Get the expected SHA-256 from a trusted source independent of a downloaded archive. The hash checks bytes. It cannot identify the publisher or establish that the code is safe.

The store reads archives as data. It never extracts a path to disk, follows an app entry to a module, calls npm or runs an installer. An operator separately reviews, builds and provisions the corresponding application and its code dependencies. Host functions run with the privileges of their process. The catalog cannot sandbox them or establish that a supplied function came from the archive.

To compare releases across repositories, use the [registry SDK](registry.md#operator-api). Reviewed changes also report the actual transitive dependency manifests, sizes and digests in `plan.resolved`. The registry uses these to check revocation and publisher metadata against the same graph that the writer revalidates.

## Reviewed changes from code

Use `store.plan(request)` to inspect an install, rollback or removal. The returned [PackagePlan](../src/packages/store.d.ts) is a frozen snapshot. The plan reads bounded archives in memory and does not create a store directory or take the writer lock. The CLI and SDK share the same checks and report schema. See [operator policy and result fields](package-cli.md#operator-policy).

```js
import {createPackageStore} from '@lowtolerance/taf/packages'

const store = createPackageStore('./approved-apps', {target: '1.4.0'})
const policy = {allowServices: ['settings'], denyStorageChange: true, maxFiles: 64}

export function propose(file, sha256) {
  return store.plan({action: 'install', file, sha256, policy, grants: []})
}

// Call only in the trusted operator process after reviewing the saved plan.
export function commitApproved(file, sha256, approvedReviewId) {
  return store.apply({action: 'install', file, sha256, policy, grants: []}, approvedReviewId)
}
```

Use `{action:'rollback',id,sha256,grants,policy}` for a retained inactive release or `{action:'remove',id,policy}` to withdraw it from the catalog. The report distinguishes `current`, `retained` and `candidate`. An inactive baseline has no service grants. A fresh install or rollback never inherits an earlier approval. A removal has no candidate and lists the files leaving the active release. The archives remain on disk.

A ready plan means the proposed store change passed the checks. It makes no guarantee about runtime bindings, authenticity, safe execution, available disk space, data conversion or active callers. Preserve a copy with your operator decision if an audit trail is needed. Keep the inventory private where filenames or app identities are sensitive.

`apply` accepts the original request and an independently approved review ID. It reads the archive again, verifies the expected digest and stages the exact verified bytes. Under the writer lock it recomputes the plan using the current index. The review ID binds the resolved store path, target, exact index including retained pins and other apps' grants, operation, normalized policy and report. Reordered equivalent grants or policy keys produce the same result. Any change to a bound input requires another review. A previous ID can match again if the identical state recurs. It provides neither single-use authorization nor a signature. The existing atomic index rename activates a successful change.

Keep the original store directory, source archive and operator policy under host control. The policy belongs to each request and is not persisted as a store rule. A trusted host must independently authorize writes and restrict alternative writer paths. The synchronous review rechecks active archives and the dependency graph. Schedule review outside caller input and render loops. In the checkout, run `npm run bench:packages` for 25 measured plans at each of 1, 32 and 200 synthetic installed apps. It also verifies reverse dependency conflicts and the unchanged index. The workload measures small local archives with warm caches.

## Review and activate

Use separate directories for the default 1.3.0 compatibility target and the 1.4.0 preview. A store records its target on first activation. For example, use the following function with a Reader archive you built from the checkout and its independently recorded digest.

```js
import {createPackageStore} from '@lowtolerance/taf/packages'

const store = createPackageStore('./approved-apps', {target: '1.4.0'})

export function reviewReader(file, sha256) {
  const report = store.review(file, {sha256})
  const {id, entry, version} = report.manifest
  if (id !== 'example.reader' || entry !== 'reader' || version !== '0.1.0')
    throw Error('Unexpected Reader release')
  return store.install(file, {sha256, grants: [], dryRun: true})
}
```

Review the returned manifest, digest, file count, requested services and previous digest. Neither call creates the directory. After approval, call `store.install(file, {sha256, grants: []})` with the same expected digest. For an app that needs services, supply the approved names in `grants`. Review reports missing requirements. Activation requires every mandatory grant and checks the whole resulting catalog for dependency cycles and exact version pins.

An ID and version always identify the same bytes within a store. Install can select an older version. Use `store.list()` for the active inventory and `store.history(id)` for retained inactive releases. To retire an app use `store.remove(id)`. To restore an inactive release use `store.rollback(id, {sha256, grants})` with a fresh approval. Both support `dryRun: true` in their options. Removal and rollback preserve host-owned caller data. Back up data and plan schema compatibility separately.

## Launch for one caller

Use a separate catalog per visit. In this example the host already has the reviewed Reader function, a pinned lowercase digest and a caller access check. An empty map permits the service-free Reader. Returning `undefined` denies access.

```js
export function readerVisit(ui, reader, sha256, canRead) {
  const id = 'example.reader'
  const entries = new Map([[id, {entry: 'reader', version: '0.1.0', sha256, app: reader}]])
  const catalog = store.catalog(entries, key =>
    key === id && canRead() ? new Map() : undefined)
  if (!catalog.discover().some(app => app.id === id)) return
  if (catalog.describe(id)?.sha256 !== sha256) return
  return catalog.launch(id, (app, services) => ui.push(app, services))
}
```

Pass this catalog to [the JSX launcher](catalog.md) for interactive selection. Discovery refreshes the installed snapshot. Descriptions and launches check it against the current index. On a change, refresh the inventory and let the caller choose again. Launch rechecks bindings, caller permissions and archive digests through the dependency chain. The app receives only services declared in its manifest, approved at activation and supplied by the host for this caller. An existing child continues until the host or app ends its session.

For a data file, `store.readFile(id, sha256, 'assets/help.txt')` returns a detached copy from the verified active archive. The name is relative to the enclosing directory. Validate the data for its intended use before rendering. Keep all filesystem operations, including discovery, off the per-frame and per-keystroke paths. They are synchronous and discovery verifies every active archive.

## Archive and store limits

Pack one enclosing directory with a UTF-8 schema 1 `taf.json` at its root and at least one payload file. Use gzip-compressed USTAR, for example from `npm pack --offline --ignore-scripts` or `git archive --format=tar.gz --prefix=reader/ HEAD:examples/reader`. Git's initial global commit comment is supported. Links, devices, extended path records, duplicate names, case collisions, traversal and Windows device names are rejected.

| Resource | Maximum |
| --- | --- |
| Compressed archive / expanded tar | 8 MiB / 32 MiB |
| One file / descriptor | 8 MiB / 8 KiB |
| Headers per archive | 2,048 |
| Relative path below the wrapper | 240 portable ASCII characters, 32 components |
| Active apps / total retained releases | 256 / 4,096 |
| Index | 2 MiB |

## Recover after an interrupted write

Use a local filesystem with exclusive file creation and atomic same-directory renames. One writer holds `.taf-writer`. Each new file is staged and flushed before renaming. The rename of `taf-store.json` activates the change. An abandoned `.stage-*` file or unreferenced archive cannot activate an app. A file flush alone cannot guarantee recovery after power loss.

If a terminated writer leaves a lock, stop writes, confirm no writer remains and back up the **entire** directory. Remove only the stale lock. Run `taf packages list` with the original store and target, inspect the active digests and check history before retrying. If verification fails, restore the original verified bytes or a consistent backup. Never change the recorded digest to accept damaged data. Retained releases consume disk space even after removal.

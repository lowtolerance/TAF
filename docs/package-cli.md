# Manage local TAF packages

For an application using 1.5 APIs, declare `"taf": "^1.5.0"`, pass `--target 1.5.0` in CLI validation and packaging, and use a new store for this target. Existing templates retain their minimum target.

Use `taf packages` to review a trusted local archive, choose services and manage the active release for each app. The commands read local files only. They never fetch a package, execute npm scripts, import app code or launch a session. The host still binds trusted functions to the selected ID, version, symbolic entry and digest, then authorizes services for each caller.

**Verify who supplied the archive before installing it.** A matching SHA-256 digest confirms that the bytes match the expected file. Anyone who can replace both the file and the expected digest can defeat that check. For a release from another developer, get the expected digest through a channel you trust independently.

When choosing among releases from several sources, [browse and pin local registry snapshots](registry.md) first. A registry approval is separate from a direct package approval.

## Plan a change before approving it

Use this path for an operator review or an automated preflight. It compares exact archive bytes and proposed service grants with the active release and checks the resulting catalog. If an app was removed, its last retained release supplies the data and version baseline without any grants. Use a trusted CLI installed outside the package under review. A generated JSX or TSX project includes the `packages` npm script for rehearsing its own build.

In a **trusted Set List project** run `npm run validate` and `npm run package`. Copy the printed SHA-256 into the command below in place of `EXPECTED_SHA256`. Use a fresh local directory outside the source tree for this rehearsal. This syntax works in PowerShell and POSIX shells.

```sh
npm run --silent packages -- plan install taf-example.set-list-0.1.0.tgz --store ../set-list-review --target 1.4.0 --sha256 EXPECTED_SHA256
```

Check the ID, version, symbolic entry, service changes and dependency pins. The starter contains `taf.json`, `package.json`, `dist/app.js` and `dist/cues.js`, with no service grants. The directory still does not exist. Add `--json` for a file-by-file inventory with SHA-256 digests. Use the same plan flags when applying. After independent approval, replace `REVIEW_ID` with the reviewed value.

```sh
npm run --silent packages -- apply install taf-example.set-list-0.1.0.tgz --store ../set-list-review --target 1.4.0 --sha256 EXPECTED_SHA256 --approve REVIEW_ID
```

Try changing the version in `taf.json` to `0.2.0` and adding `"requires": ["audio"]` in this disposable project. Rebuild and plan the new archive with its new digest. The plan reports `MISSING_GRANT`. Adding `--grant audio` proposes a new service grant. It does not provide an audio device or grant a caller consent. If a policy excludes audio, the change stays blocked. Restore the source descriptor after the rehearsal.

Use the first archive's trusted digest to plan a rollback after installing an upgrade. Use a fresh decision for every operation. No application code runs during these commands.

```sh
npm run --silent packages -- plan rollback example.set-list --store ../set-list-review --target 1.4.0 --sha256 ORIGINAL_SHA256
npm run --silent packages -- plan remove example.set-list --store ../set-list-review --target 1.4.0
```

### Operator policy

Supply the same `--policy FILE` for plan and apply. The file must be regular, local UTF-8 JSON up to 8 KiB, with unique fields and no unknown options. Keep it in operator-controlled storage. All constraints are optional. For example, this policy allows at most one named service and rejects a downgrade or a change to the stored data schema.

```json
{
  "allowServices": ["settings"],
  "maxFiles": 64,
  "maxBytes": 1048576,
  "denyDowngrade": true,
  "denyStorageChange": true,
  "requirePlain": false
}
```

| Rule | What it checks |
| --- | --- |
| `allowServices` | Permitted grant names. An empty list prohibits every grant. An optional service can be withheld. An allowlist never supplies a grant by itself. |
| `maxFiles`, `maxBytes` | Count and combined uncompressed size of regular files including metadata. The fixed archive limits always apply. |
| `denyDowngrade` | Rejects a lower numeric version, including an explicit rollback. |
| `denyStorageChange` | Rejects a change, addition or removal of a storage schema relative to the active or last removed release. Takes no action on stored data. |
| `requirePlain` | Requires an explicit `accessibility.plain: true` declaration. Test actual plain-mode behavior separately. |

Policy applies to this request only. Removal withdraws approvals without testing candidate limits. Protect the writer account, store, policy and all host entry points. An operator with direct write access or access to the older commands can bypass an optional review workflow. Run a trusted host service that owns the policy and exposes only the reviewed operations when approval is mandatory.

### Interpret the result

The CLI returns status 0 for a ready plan or a successful apply. A blocked plan returns status 1 with the report. Other failures also return 1. With `--json`, read `schema`, `ok`, `applied` and `plan` on standard output. An error instead supplies `error.code` and `error.message`. Check the status and the fields before taking another action. The same report is available from the [package SDK](packages.md#reviewed-changes-from-code).

- `permissions` separates declaration changes from actual approvals. `dependencies` compares exact pins. `conflicts` identifies apps that require an unavailable version, including dependents affected by replacement or removal.
- `blockers` include missing grants, policy violations, incompatible dependency graphs, immutable version collisions and catalog limits. Malformed data, incompatible TAF ranges, missing archives, changed digests and wrong store targets fail before a usable plan is produced.
- `warnings` highlight new grants or requirements, symbolic entry changes, downgrades, storage, checkpoint and lifecycle changes, and loss of declared plain support. Independently review migrations, backups, and active sessions before proceeding.
- Inventory warnings include hidden files, bundled `node_modules`, native add-ons, npm scripts and invalid or oversized npm metadata. The advisory parser reads at most 64 KiB per `package.json` and 512 KiB in total. Missing warnings cannot establish safety. No script, installer or application entry runs.
- A changed review ID requires a fresh review. Never copy a newly generated ID directly into an automatic approval command. A digest identifies content and the review ID detects stale decisions. Neither authenticates a publisher or operator.

The following direct commands remain available for trusted operators who already enforce a separate approval process.

## Try a local install

Only run `npm pack` on a source tree you trust. In our Node 22 checks, npm ran a project's `prepare` hook even with `--ignore-scripts`. For a third-party release, review the original archive directly with `taf packages review`. Repacking changes its digest and can execute build code.

Start in a TAF checkout with room for a disposable sibling project and store. The Reader starter targets 1.3.0 and requests no services. These shell commands calculate a digest for the archive you just built yourself.

```sh
npm run create -- ../reader-demo --template reader
cd ../reader-demo
npm pack --offline --ignore-scripts --pack-destination ..

archive=../reader-demo-0.1.0.tgz
store=../demo-store
digest=$(node -e "console.log(require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync(process.argv[1])).digest('hex'))" "$archive")
./node_modules/.bin/taf packages review "$archive" --store "$store" --sha256 "$digest"
./node_modules/.bin/taf packages install "$archive" --store "$store" --sha256 "$digest" --dry-run
```

Check the report for `example.reader@0.1.0`, the digest, `Missing  none` and the expected actions. Neither command creates the store. To activate this release in the demo store, run the install again without `--dry-run`.

```sh
./node_modules/.bin/taf packages install "$archive" --store "$store" --sha256 "$digest"
./node_modules/.bin/taf packages list --store "$store"
```

In PowerShell, after generating and packing the same starter, use the local command shim.

```powershell
$archive = '..\reader-demo-0.1.0.tgz'
$store = '..\demo-store'
$digest = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
& .\node_modules\.bin\taf.cmd packages review $archive --store $store --sha256 $digest
& .\node_modules\.bin\taf.cmd packages install $archive --store $store --sha256 $digest --dry-run
```

## Review permissions and versions

Every operation requires an explicit `--store DIR`. Use a local directory controlled by the operator and keep caller data elsewhere. The default compatibility target is `1.3.0`. For a JSX app declaring `^1.4.0`, use a separate store and pass `--target 1.4.0` on every command, including `list` and `history`. Changing the target flag cannot migrate an existing store.

| Command | What it checks or changes |
| --- | --- |
| `review FILE --sha256 HEX` | Checks the archive and descriptor, then shows the proposed grants and missing requirements. |
| `install FILE --sha256 HEX` | Checks the proposed active catalog, stores the verified archive and activates that version. |
| `list` | Shows the active releases, their digests, dependency pins and approved services. |
| `history ID` | Lists retained inactive releases for one app, most recently active first. |
| `rollback ID --sha256 HEX` | Rechecks a retained inactive release and its dependencies with fresh grant decisions. |
| `remove ID` | Deactivates the app, retains its archive and drops its service approvals. |

For `review`, `install` and `rollback`, repeat `--grant SERVICE` once per approved service. For example, if an app requires `settings` and optionally requests `audio`, pass `--grant settings` to approve only settings. Use `--grant settings --grant audio` to approve both. Unknown and duplicate grants fail. Review grants nothing. A real install or rollback requires all mandatory services and records the new choices. A host can still deny a service at launch.

Run `install`, `rollback` or `remove` with `--dry-run` to check the proposed change without writing. A review can succeed even when a dry run fails. The dry run also checks required approvals, exact dependency versions and the resulting catalog for cycles. Install dependencies first. To avoid breaking a dependent app, the store rejects changes that would leave a pin unsatisfied.

## Upgrade or undo a change

To upgrade, review and install another archive with the same app ID and a new version in `taf.json`. An ID and version remain pinned to the original archive digest, even after removal. The report shows the previous active digest when it differs.

Try removing and restoring the demo release in the same shell.

```sh
./node_modules/.bin/taf packages remove example.reader --store "$store" --dry-run
./node_modules/.bin/taf packages remove example.reader --store "$store"
./node_modules/.bin/taf packages history example.reader --store "$store"
./node_modules/.bin/taf packages rollback example.reader --store "$store" --sha256 "$digest" --dry-run
./node_modules/.bin/taf packages rollback example.reader --store "$store" --sha256 "$digest"
```

Rollback changes the active package selection only. Back up app data separately before any schema migration. The host controls when running sessions transition to new code.

## Archive format

Use a gzip-compressed USTAR archive with a single enclosing directory. Put one [schema 1 descriptor](foundations.md) named `taf.json` and the app payload directly under that directory. The descriptor supplies the app identity and exact TAF dependency pins. The store treats `package.json` as data. Planning reads bounded metadata to flag potential risks. Keep names portable and exclude links, devices and duplicate paths. The reader accepts up to 8 MiB compressed, 32 MiB of expanded tar data, 8 MiB per file and 2,048 entries. The descriptor limit is 8 KiB.

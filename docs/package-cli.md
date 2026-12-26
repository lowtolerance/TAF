# Manage local TAF packages

Use `taf packages` to review a trusted local archive, choose services and manage the active release for each app. The commands read local files only. They never fetch a package, execute npm scripts, import app code or launch a session. The host still binds trusted functions to the selected ID, version, symbolic entry and digest, then authorizes services for each caller.

**Verify who supplied the archive before installing it.** A matching SHA-256 digest confirms that the bytes match the expected file. Anyone who can replace both the file and the expected digest can defeat that check. For a release from another developer, get the expected digest through a channel you trust independently.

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

Use a gzip-compressed USTAR archive with a single enclosing directory. Put one [schema 1 descriptor](foundations.md) named `taf.json` and the app payload directly under that directory. The descriptor supplies the app identity and exact TAF dependency pins. The store treats `package.json` as ordinary data. Keep names portable and exclude links, devices and duplicate paths. The reader accepts up to 8 MiB compressed, 32 MiB of expanded tar data, 8 MiB per file and 2,048 entries. The descriptor limit is 8 KiB.

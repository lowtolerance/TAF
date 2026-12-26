# W10 offline consumer rehearsal

Run `npm run check:archives` after installing the checkout's locked development tools. This checks the current files, including from an extracted ZIP, and removes the temporary project at the end. To keep the candidate artifacts, run `npm run check:archives -- ../taf-rc1` from a clean checkout. Choose a new or empty directory. See [the release guide](release.md) for checksum verification and migration.

The second command archives the exact Git commit it prints. It disables automatic line-ending conversion for the archive and packs core, kit and audio from that extracted snapshot. It checks package and lockfile versions, verifies the installed CLI and writes `SHA256SUMS` after copying and rechecking the ZIP and three npm archives. The optional audio engine has an independent version. The app packages used for testing stay temporary.

## Bird count

The [strict TSX app](../scripts/fixtures/w10/app.tsx) and [host](../scripts/fixtures/w10/check.mjs) use the [session guide](../README.md#running-an-application), [responsive JSX](responsive.md), [kit reader](../packages/kit/document.md), [settings](foundations.md), [audio](audio.md) and [trusted package](packages.md) APIs. The rehearsal copies them to a project outside the checkout. Only the TypeScript compiler and Node declarations come from the development install. The consumer installs local tarballs offline with an empty npm cache and lifecycle scripts, audit and update checks disabled.

1. The host stages the kit guide and the app. It rejects a mismatched digest and a missing preferences grant. Before each launch it checks the prebuilt JS against the active archive and binds the exact entry, version and digest. The host selects trusted code independently of any archive path.
2. Enter records a heron sighting. The host checks the tally and field notes in a 40×14 window and again at 132×43. It uses both ANSI byte and virtual cell sessions. Q ends each visit.
3. Two users return across an app upgrade from 1.0.0 (development JSX) to 1.0.1 (production JSX), rollback, removal and reinstallation. Each user sees their own saved count. The test checks that separate app, tenant and data records keep their original contents and revision. Both builds use the same source and storage schema.
4. The test starts without audio, installs and removes the engine twice and compares the terminal frames across all five runs. A simulated consenting receiver checks the optional click on each count. The final offline clean install removes the kit too and reruns the [1.3 fixture](../scripts/fixtures/foundations.ts) on core alone. `npm run check:package` separately checks the unchanged 1.1 and 1.2 consumers.

This exercise uses local, trusted builds, in-memory settings and simulated terminals. Publisher identity, durable storage recovery, physical audio, real-client behavior and independent downstream acceptance need separate evidence. An operator must obtain the expected commit and digests through a trusted channel before installing a third-party build.

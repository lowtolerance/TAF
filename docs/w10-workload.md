# W10 combined application workload

Use a source checkout with the development dependencies installed. The W10 scenario extends the [W9c resize workload](responsive-qualification.md). Omitting `--w10` preserves the smaller workload for comparison.

```sh
npm run bench:responsive -- --w10 --quick
npm run bench:responsive -- --w10 --seconds=180
npm run bench:responsive -- --w10 --rounds=50
npm run bench:responsive -- --w10 --rounds=50 --silent
npm run bench:responsive -- --w10 --rounds=50 --silent --still
```

Run comparisons sequentially. For an equal amount of input, use the same round count for both runs. To match a timed run, copy its JSON `rounds` into the comparison command. For equal duration, use `--seconds` on both and report throughput as well as latency. The default duration is 120 seconds, with five rounds minimum. The quick version runs five rounds. Fixed counts from 5 to 10,000 take precedence over duration.

## What runs

Each of 200 sessions has a friends panel with caller-specific status, a live editor, a wrapped label and a vault scene. Two transparent sprites animate over a seeded dissolve. Changing the layout interrupts the transition and replaces the scene. The editor, its focus and the background subscription stay live across the change. The benchmark retains all five terminal sizes, the 25 one-slot writers, modal checks, stale pointer checks, full edit comparison and teardown assertions of W9c.

- The normal run has 150 full-motion, 25 reduced-motion and 25 plain callers. The real-time scheduler requests up to four frames per second, subject to the client's cell budget. The optional mixer runs offline on 25 full-motion cell links. The first cue requests a short PCM effect and the second deliberately requests an unavailable asset. The active loop has its own voice. Every accepted effect must produce a non-silent PCM block. The JSON `cuesDropped` includes callers without a grant, missing assets, late cues and blocked presentation. `grantedDrops` is the subset from callers with mixers.
- `--silent` removes the audio grants. `--still` disables scheduled motion on every link. Use both for a static and silent comparison. These switches affect the live workload. The virtual-clock checks always run separately.
- Every five rounds, a temporary store upgrades a data-only vault package, then rolls it back by digest. A candidate containing an invalid control character must fail frame decoding in a separate staging store. The benchmark checks that the active package survived, that cached launches reject stale bindings and that the retired digest stops serving files. The host binds a trusted function and loads the approved frames through the catalog. Each caller picks up the active version on its next scene change. No package code is imported. This exercises local package rollback during use, without switching the host runtime generation.

## Determinism and limits

Before live traffic, the harness advances a virtual clock at 5, 20 and 60 fps. It compares full cell snapshots, styles and semantic output at nine matching times from 0 to 1,600 ms. A second draw at 400 ms interrupts a dissolve and must preserve the exact scene under the new layer. The same scene runs with and without a cue adapter. Reduced and off modes must match each other visually and retain the full-motion semantic output.

The JSON distinguishes accepted cues from deliberately dropped cues and counts interrupted transitions when the old player reaches cancelled status. Preserve raw timing, queue, retained heap and RSS results alongside the input counts. Use a dedicated host for performance decisions. This in-memory exercise does not cover physical client latency, production traffic, audio device deadlines or live service deployment.

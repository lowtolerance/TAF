# Reference application qualification

Runs eight real applications against one exact TAF revision and records what happened. This is phase 1 of the [Reference Application Program](../docs/reference-application-program.md): audit, registry, harness and first baselines. It changes no application and no release.

Covered: TAF, Nightline, Dungeon-Caller-Crawl, Carrier, TAF-DOOM, TAF-SCI, TAF Office and SQLite Browser.

## Start

You need Git, npm and Node.js 22.5 or newer, on Linux or Windows. There is nothing to install.

```sh
node qualification/bin/qualify.mjs list
node qualification/bin/qualify.mjs node 24            # fetch Node 24 if yours is older
node qualification/bin/qualify.mjs run --app carrier  # one app, about a minute
node qualification/bin/qualify.mjs run                # everything, about 12 minutes
node qualification/bin/qualify.mjs mixed smoke        # all apps at once for a minute
```

Each run prints where it wrote `results.json` and `report.md`. It exits 1 if something failed, and 2 if it could not start. Add `--strict` to exit 1 for blocked scenarios too. Use `--help` for every option.

Nightline and Dungeon-Caller-Crawl are private. Your Git must be able to read them, or point to a clone with `--source nightline=../Nightline --source dcc=../Dungeon-Caller-Crawl`. Without either, their scenarios are blocked and the rest still runs.

## Outcomes

| Status | Meaning |
| --- | --- |
| **passed** | It ran here, on the pinned revisions, and met its checks |
| **failed** | It ran here and did not |
| **blocked** | It should run, but something is missing: a program, a repository, a Node version, a game file |
| **untested** | Nothing ran, and the report says why |

An app with anything blocked or untested is never shown as complete. No status means "qualified". That is a decision for a reviewer.

## Lanes

| Lane | What it runs |
| --- | --- |
| `candidate` | Each app on the TAF release candidate, whatever TAF it pins itself |
| `declared` | Each app's default branch on the TAF it pins today. TAF and SQLite Browser use the 1.2.0 release |

Nightline and Dungeon-Caller-Crawl have 1.3 integration branches, so the candidate lane uses those. The two lanes then differ in app code as well as TAF. Do not read a difference between them as a TAF regression.

## What a run does

1. Clones each app at its pinned commit into a disposable folder.
2. Installs its packages with install scripts off.
3. Puts the candidate TAF in place and checks its files against the digest in the registry.
4. Fetches free game files at pinned versions and checks them.
5. Runs the app's own tests and load tools, then the terminal profiles.
6. Measures every process it started, checks that they are gone, and deletes the checkouts.

Apps get a clean environment. Tokens, keys and settings from yours are not passed on, and home, settings and temporary folders point into the work folder. Apps under test get no proxy settings, but the network is not cut off by force.

Work goes to `taf-qualification` in the system's temporary folder. Set `QUALIFY_HOME` to move it, and choose a short path on Windows.

## Terminal profiles

`profiles.json` describes five kinds of terminal by encoding, colors, size and line speed. A probe starts the app with those settings, presses keys, and waits until the result is on the app's screen and its bytes have crossed the simulated line.

**No terminal is connected.** A pass means the app worked with those settings. It says nothing about SyncTERM, Windows Terminal or any other product.

| Measure | How |
| --- | --- |
| Input delay | From key press to the last byte that shows its effect. No network, no drawing |
| Bandwidth | Bytes the app sent, per caller |
| Frame rate | Only for DOOM, which draws all the time |
| CPU, memory | The whole process tree, from `/proc` or `Win32_Process`. Short peaks can fall between samples |
| Cleanup | Sessions still open, processes still running, memory kept after garbage collection |

Half of the calls quit from inside the app and half hang up. Both must end cleanly.

## Mixed workloads and soak tests

| Workload | Callers | Length |
| --- | --- | --- |
| `smoke` | 47 | 1 minute |
| `callers-200` | 200 | 5 minutes |
| `soak` | 47 | 12 hours |

Change the length with `--seconds`. Copy a file from `workloads/` to change the mix, and pass its path. Results are saved every ten seconds, so a stopped soak still leaves a report, marked untested. Memory trends need at least five minutes after warm-up.

The trend is of live heap after a forced collection every 30 seconds, in the probes, in Dungeon-Caller-Crawl and in Nightline's server. Those pauses are part of the measured delay. Worker threads and memory outside the JavaScript heap are not included.

A workload can change a setting in the disposable checkout with `adjust`. The report lists every change. The soak has Nightline's server report its own heap, and lifts two of its limits: 15 idle minutes, because a third of its load tool's callers never type, and 45 minutes per call for new callers.

## Compare two runs

```sh
node qualification/bin/qualify.mjs compare qualification/baselines/linux-candidate.json new/results.json
```

It flags a measure when most rounds are over 10% slower than the old median, the charter's limit, and the median grew by at least 0.25 ms. Two runs of identical code differed by up to 0.11 ms here. It gives no verdict when the processor, system or Node version differs. For a real comparison, run both revisions on the same quiet machine. The committed baselines show what was measured once. They are not targets.

## Publish a result

`publish <results.json>` writes a copy without measurements or test counts from private apps. This repository is public, so commit only those copies. A test checks the committed ones.

## Record a physical terminal

Add a JSON file to `evidence/`. Every field is required.

```json
{"schema": 1, "app": "taf", "scenario": "physical-terminals", "appRevision": "<full SHA>", "tafRevision": "<full SHA>",
 "date": "2026-12-26", "person": "Your name", "client": "SyncTERM", "clientVersion": "1.1", "os": "Windows 11",
 "encoding": "CP437", "result": "passed", "notes": "What you did and saw"}
```

It counts only for those exact revisions. One record passes a scenario that lists several clients, so say in `notes` what was left out. There is no evidence on file yet.

## Move a pin

Pins change only by review. `check` shows which branches have moved. Edit `registry.json`, then run once: a wrong `packageDigest` is refused, and the message gives the digest it found. Confirm that commit is the one you meant before you paste it.

## First results

See [the baselines](baselines/README.md) and [the audit of 25 December 2026](audit/2026-12-25.md).

## Audit

`audit` reads branches, open pull requests, checks and TAF pins. It needs the `gh` command for pull requests. By default it leaves out names, titles and commits from private repositories, because this repository is public. `--include-private` writes the full version, which must not be committed here.

## Limits

- **Nothing here is qualified.** No physical terminal, screen reader or commercial game was used, and the longest soak so far is one hour.
- Private apps cannot run in this repository's CI. They were measured on one Linux machine and never on Windows.
- Nightline's smoke test needs DOSBox-X. At the pinned commits it fails even then, because the script is out of date.
- Carrier and TAF-SCI have no lockfile, so npm resolves Carrier's two development packages afresh. The TAF they run on is always exact.
- The probe and the app share a process, so CPU figures include the harness.
- SSH, Telnet and WebSocket are covered by the existing suites of TAF and Nightline. The profile probes use memory only.
- Hosted CI machines vary. Use their results for pass or fail, not for speed.

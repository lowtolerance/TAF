# Mixed workload: callers-200

**8 passed, 0 failed, 0 blocked, 0 untested.** Every app on the TAF candidate. Started 2026-12-26T02:26:06.362Z.

No app is qualified by this report. Profiles are emulated: no physical or third-party terminal was connected, unless a scenario lists evidence. Figures describe this machine only.

Ran for 342 seconds, set-up of callers included. 300 were asked for.

## Apps

| App | Revision | TAF | Node | Passed | Failed | Blocked | Untested | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| SQLite Browser | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| TAF Office | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| Carrier | `9c5d91d584` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| TAF-DOOM | `80ab460a1f` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| TAF-SCI | `7e3dcd7332` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| Nightline | `36cbbc4fbc` | 1.3.0 `3cbf466cb3`, put in place of its own | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| Dungeon-Caller-Crawl | `de65df7754` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |

Measurements for Nightline and Dungeon-Caller-Crawl are left out of this copy, because their repositories are private.

## Terminal profiles

Input delay is in milliseconds, from the key press until the bytes that show its effect have left on a simulated line. It leaves out the network and the terminal's own drawing. Frames are given only for an app that draws all the time. CPU is a share of one core and includes the harness.

| App | Profile | Status | p50 | p95 | p99 | Sent per second | Frames per second | CPU | Peak memory | Sessions left | Processes left |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | 39 × classic-cp437 | passed | 0.151 | 0.19 | 0.271 | 19 KB | – | 10.04% | 180 MB | 0 | 0 |
| SQLite Browser | 20 × web-truecolor | passed | 0.252 | 0.317 | 0.804 | 0.5 KB | – | 1.3% | 1153 MB | 0 | 0 |
| TAF Office | 20 × xterm-256 | passed | 0.356 | 0.472 | 1.204 | 0.2 KB | – | 2.59% | 199 MB | 0 | 0 |
| Carrier | 8 × web-truecolor | passed | 0.47 | 0.675 | 1.539 | 2.2 KB | – | 1.69% | 286 MB | 0 | 0 |
| TAF-DOOM | 4 × web-truecolor | passed | 18.226 | 50.653 | 56.594 | 223 KB | 35 | 15.28% | 277 MB | 0 | 0 |
| TAF-SCI | 8 × classic-cp437 | passed | 9.009 | 16.698 | 17.55 | 0.1 KB | – | 4.86% | 287 MB | 0 | 0 |

- **TAF:** A key press, until the new count is on screen, with a clock redrawing ten times a second
- **SQLite Browser:** Down or Up in the sample table, until the new row number is on screen
- **TAF Office:** A letter typed into a new document, or deleted, until the page shows it
- **Carrier:** One line of scrolling in a 400-paragraph page, until the page has moved
- **TAF-DOOM:** A turn key, until the first frame after the player has turned
- **TAF-SCI:** A letter typed at the game's own name prompt, or deleted, until the picture shows it

## Memory over time

Live heap is what stays in use after a forced collection, so steady growth there matters. Process size also counts memory that Node keeps for later, and adds shared pages once per process.

| App | Part | Peak process size | Trend of | After warm-up | At the end | Trend |
| --- | --- | --- | --- | --- | --- | --- |
| TAF | 39 callers | 180 MB | live heap | – | – | Needs at least five minutes after warm-up |
| SQLite Browser | 20 callers | 1153 MB | live heap | – | – | Needs at least five minutes after warm-up |
| TAF Office | 20 callers | 199 MB | live heap | – | – | Needs at least five minutes after warm-up |
| Carrier | 8 callers | 286 MB | live heap | – | – | Needs at least five minutes after warm-up |
| TAF-DOOM | 4 callers | 277 MB | live heap | – | – | Needs at least five minutes after warm-up |
| TAF-SCI | 8 callers | 287 MB | live heap | – | – | Needs at least five minutes after warm-up |

## Candidate

TAF 1.3.0, commit `3cbf466cb3` on `integration/taf-1.3-alpha.1`. Package digest `cc747a2b7356884f85bfffb8c53c4df2930dacd4f9e8f80c2e97152399923ce4`.

## Machine

Intel(R) Xeon(R) Processor @ 2.10GHz, 2 cores, 8024 MB memory. linux x64 6.18.44-fc-v5705. Harness `443c70c387`. Process figures from /proc.

# Mixed workload: soak

**8 passed, 0 failed, 0 blocked, 0 untested.** Every app on the TAF candidate. Started 2026-12-26T06:33:34.232Z.

No app is qualified by this report. Profiles are emulated: no physical or third-party terminal was connected, unless a scenario lists evidence. Figures describe this machine only.

Ran for 3683 seconds, set-up of callers included. 3600 were asked for.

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
| TAF | 10 × classic-cp437 | passed | 0.141 | 0.176 | 0.2 | 19 KB | – | 2.88% | 179 MB | 0 | 0 |
| SQLite Browser | 5 × web-truecolor | passed | 0.236 | 0.287 | 0.327 | 0.5 KB | – | 0.54% | 332 MB | 0 | 0 |
| TAF Office | 5 × xterm-256 | passed | 0.347 | 0.421 | 0.528 | 0.2 KB | – | 0.85% | 196 MB | 0 | 0 |
| Carrier | 2 × web-truecolor | passed | 0.433 | 0.549 | 0.799 | 2.2 KB | – | 0.53% | 149 MB | 0 | 0 |
| TAF-DOOM | 2 × web-truecolor | passed | 17.54 | 48.096 | 55.906 | 207 KB | 35 | 6.48% | 228 MB | 0 | 0 |
| TAF-SCI | 2 × classic-cp437 | passed | 8.833 | 16.922 | 17.132 | 0.1 KB | – | 1.52% | 219 MB | 0 | 0 |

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
| TAF | 10 callers | 179 MB | live heap | 7.8 MB | 8.4 MB | 0.7 MB an hour, over 3000 s |
| SQLite Browser | 5 callers | 332 MB | live heap | 7.6 MB | 7.8 MB | 0.3 MB an hour, over 3000 s |
| TAF Office | 5 callers | 196 MB | live heap | 10.6 MB | 11.5 MB | 0.6 MB an hour, over 3000 s |
| Carrier | 2 callers | 149 MB | live heap | 16.9 MB | 17 MB | 0.2 MB an hour, over 2970 s |
| TAF-DOOM | 2 callers | 228 MB | live heap | 6.9 MB | 6.2 MB | -0.4 MB an hour, over 3000 s |
| TAF-SCI | 2 callers | 219 MB | live heap | 8.9 MB | 9.2 MB | 0.3 MB an hour, over 3000 s |

## Candidate

TAF 1.3.0, commit `3cbf466cb3` on `integration/taf-1.3-alpha.1`. Package digest `cc747a2b7356884f85bfffb8c53c4df2930dacd4f9e8f80c2e97152399923ce4`.

## Machine

Intel(R) Xeon(R) Processor @ 2.10GHz, 2 cores, 8024 MB memory. linux x64 6.18.44-fc-v5705. Harness `646928b624`. Process figures from /proc.

# Qualification run

**42 passed, 0 failed, 9 blocked, 20 untested.** Every app on the TAF candidate. Started 2026-12-26T02:27:00.771Z.

No app is qualified by this report. Profiles are emulated: no physical or third-party terminal was connected, unless a scenario lists evidence. Figures describe this machine only.

## Apps

| App | Revision | TAF | Node | Passed | Failed | Blocked | Untested | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 11 | 0 | 0 | 2 | incomplete |
| Nightline | `36cbbc4fbc` | – | – | 0 | 0 | 4 | 2 | blocked |
| Dungeon-Caller-Crawl | `de65df7754` | – | – | 0 | 0 | 5 | 1 | blocked |
| Carrier | `9c5d91d584` | 1.3.0 `3cbf466cb3` | 24.24.0 | 6 | 0 | 0 | 3 | incomplete |
| TAF-DOOM | `80ab460a1f` | 1.3.0 `3cbf466cb3` | 24.24.0 | 6 | 0 | 0 | 3 | incomplete |
| TAF-SCI | `7e3dcd7332` | 1.3.0 `3cbf466cb3` | 24.24.0 | 6 | 0 | 0 | 4 | incomplete |
| TAF Office | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 7 | 0 | 0 | 3 | incomplete |
| SQLite Browser | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 6 | 0 | 0 | 2 | incomplete |

## Blocked

| App | Scenario | Why |
| --- | --- | --- |
| Nightline | board-suite | Setup: Could not read lowtolerance/Nightline: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Nightline | loopback-reconnect | Setup: Could not read lowtolerance/Nightline: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Nightline | dos-smoke | Setup: Could not read lowtolerance/Nightline: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Nightline | callers-100 | Setup: Could not read lowtolerance/Nightline: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Dungeon-Caller-Crawl | game-suite | Setup: Could not read lowtolerance/Dungeon-Caller-Crawl: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Dungeon-Caller-Crawl | taf-suite | Setup: Could not read lowtolerance/Dungeon-Caller-Crawl: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Dungeon-Caller-Crawl | service-suite | Setup: Could not read lowtolerance/Dungeon-Caller-Crawl: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Dungeon-Caller-Crawl | callers-100 | Setup: Could not read lowtolerance/Dungeon-Caller-Crawl: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Dungeon-Caller-Crawl | soak-60s | Setup: Could not read lowtolerance/Dungeon-Caller-Crawl: fatal: could not read Username for 'https://github.com': terminal prompts disabled |

## Existing test suites

| App | Suite | Status | Tests passed | Time | Peak memory |
| --- | --- | --- | --- | --- | --- |
| TAF | Core test suite | passed | 419 of 419 | 11.9 s | 570 MB |
| TAF | SSH, WebSocket and Telnet clients on loopback | passed | 3 of 3 | 2.2 s | 166 MB |
| TAF | Packed release installs offline and runs | passed | 3 of 3 | 13.5 s | 471 MB |
| TAF | Host services and interop checks | passed | 19 of 19 | 0.6 s | – |
| Nightline | Login, social, doors, files, mail and recovery | blocked | – | – | – |
| Nightline | Web, SSH and Telnet callers on loopback, with drops and resizes | blocked | – | – | – |
| Nightline | Whole-board smoke test with a DOS door | blocked | – | – | – |
| Dungeon-Caller-Crawl | Rules, deterministic replay, saves and spectator delay of 120 seconds | blocked | – | – | – |
| Dungeon-Caller-Crawl | Screens on TAF | blocked | – | – | – |
| Dungeon-Caller-Crawl | Remote BBS sign-in, recovery, protocol and spectator privacy | blocked | – | – | – |
| Carrier | Pages, keyboard and mouse, sandbox, private-address guard and limits | passed | 39 of 39 | 15.1 s | 565 MB |
| TAF-DOOM | 36 levels, save and load, frame pacing, slow callers and the door process | passed | 12 of 12 | 21.1 s | 487 MB |
| TAF-SCI | Formats, parser, menus, save and restore | passed | 13 of 13 | 4.8 s | 207 MB |
| TAF Office | Editors, files, recovery, clipboard and dialogs | passed | 14 of 14 | 5.2 s | 140 MB |
| TAF Office | Markdown, formulas, CSV, workbooks, decks and charts | passed | 15 of 15 | 1.4 s | 138 MB |
| SQLite Browser | Browse, chart, CSV, read-only policy and cancelled queries | passed | 10 of 10 | 3.3 s | 140 MB |

## Terminal profiles

Input delay is in milliseconds, from the key press until the bytes that show its effect have left on a simulated line. It leaves out the network and the terminal's own drawing. Frames are given only for an app that draws all the time. CPU is a share of one core and includes the harness.

| App | Profile | Status | p50 | p95 | p99 | Sent per second | Frames per second | CPU | Peak memory | Sessions left | Processes left |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | classic-cp437 | passed | 0.3 | 0.599 | 0.689 | 18 KB | – | 2.66% | 58 MB | 0 | 0 |
| TAF | xterm-256 | passed | 0.29 | 0.465 | 0.726 | 18 KB | – | 3.07% | 56 MB | 0 | 0 |
| TAF | web-truecolor | passed | 0.304 | 0.461 | 0.78 | 19 KB | – | 1.41% | 57 MB | 0 | 0 |
| TAF | wide-truecolor | passed | 0.562 | 0.794 | 0.885 | 51 KB | – | 1.6% | 60 MB | 0 | 0 |
| TAF | classic-slow | passed | 152.15 | 318.404 | 333.859 | 9.6 KB | – | 1.14% | 59 MB | 0 | 0 |
| Carrier | classic-cp437 (degraded) | passed | 0.529 | 0.954 | 1.395 | 24 KB | – | 14.57% | 127 MB | 0 | 0 |
| Carrier | xterm-256 | passed | 0.524 | 1.09 | 1.35 | 28 KB | – | 15.84% | 124 MB | 0 | 0 |
| Carrier | web-truecolor | passed | 0.515 | 0.999 | 1.205 | 35 KB | – | 15.24% | 127 MB | 0 | 0 |
| Carrier | wide-truecolor | passed | 0.933 | 1.456 | 2.498 | 61 KB | – | 18.33% | 128 MB | 0 | 0 |
| Carrier | classic-slow (degraded) | passed | 232.378 | 267.507 | 388.941 | 11 KB | – | 7.48% | 128 MB | 0 | 0 |
| TAF-DOOM | classic-cp437 (degraded) | passed | 16.783 | 48.282 | 63.149 | 37 KB | 34.96 | 4.23% | 134 MB | 0 | 0 |
| TAF-DOOM | xterm-256 | passed | 17.37 | 45.086 | 63.574 | 175 KB | 34.98 | 5.37% | 132 MB | 0 | 0 |
| TAF-DOOM | web-truecolor | passed | 17.639 | 49.015 | 63.947 | 429 KB | 34.93 | 5.78% | 132 MB | 0 | 0 |
| TAF-DOOM | wide-truecolor | passed | 19.406 | 49.135 | 62.808 | 1,186 KB | 34.97 | 10.76% | 158 MB | 0 | 0 |
| TAF-DOOM | classic-slow (degraded) | passed | 307.285 | 448.846 | 468.395 | 11 KB | 5.79 | 3.62% | 133 MB | 0 | 0 |
| TAF-SCI | classic-cp437 (degraded) | passed | 16.425 | 32.481 | 32.775 | 0.3 KB | – | 6.76% | 94 MB | 0 | 0 |
| TAF-SCI | xterm-256 | passed | 16.505 | 32.545 | 32.802 | 0.3 KB | – | 6.3% | 94 MB | 0 | 0 |
| TAF-SCI | web-truecolor | passed | 16.414 | 32.127 | 32.358 | 0.4 KB | – | 6.06% | 93 MB | 0 | 0 |
| TAF-SCI | wide-truecolor | passed | 16.336 | 19.208 | 32.53 | 0.7 KB | – | 5.98% | 96 MB | 0 | 0 |
| TAF-SCI | classic-slow (degraded) | passed | 20.1 | 36.255 | 36.667 | 0.3 KB | – | 5.9% | 94 MB | 0 | 0 |
| TAF Office | classic-cp437 (degraded) | passed | 0.497 | 0.733 | 0.995 | 1.1 KB | – | 3.05% | 63 MB | 0 | 0 |
| TAF Office | xterm-256 | passed | 0.496 | 0.743 | 0.932 | 1.5 KB | – | 2.52% | 63 MB | 0 | 0 |
| TAF Office | web-truecolor | passed | 0.459 | 0.674 | 0.875 | 2 KB | – | 1.49% | 63 MB | 0 | 0 |
| TAF Office | wide-truecolor | passed | 0.837 | 1.119 | 1.403 | 2 KB | – | 4.01% | 71 MB | 0 | 0 |
| TAF Office | classic-slow (degraded) | passed | 4.02 | 13.921 | 127.579 | 1.1 KB | – | 2.22% | 63 MB | 0 | 0 |
| SQLite Browser | classic-cp437 | passed | 0.38 | 0.573 | 0.678 | 6 KB | – | 0.79% | 98 MB | 0 | 0 |
| SQLite Browser | xterm-256 | passed | 0.434 | 0.577 | 0.7 | 6.3 KB | – | 1.43% | 95 MB | 0 | 0 |
| SQLite Browser | web-truecolor | passed | 0.393 | 0.591 | 0.756 | 8.4 KB | – | 2.18% | 98 MB | 0 | 0 |
| SQLite Browser | wide-truecolor | passed | 0.73 | 1.039 | 1.184 | 13 KB | – | 2.74% | 100 MB | 0 | 0 |
| SQLite Browser | classic-slow | passed | 33.112 | 37.02 | 462.909 | 5.1 KB | – | 1.9% | 99 MB | 0 | 0 |

- **TAF:** A key press, until the new count is on screen, with a clock redrawing ten times a second
- **Carrier:** One line of scrolling in a 400-paragraph page, until the page has moved
- **TAF-DOOM:** A turn key, until the first frame after the player has turned
- **TAF-SCI:** A letter typed at the game's own name prompt, or deleted, until the picture shows it
- **TAF Office:** A letter typed into a new document, or deleted, until the page shows it
- **SQLite Browser:** Down or Up in the sample table, until the new row number is on screen

## Load tools

These numbers come from each repository's own tool. Names keep that tool's meaning, so do not compare them across apps.

| App | Workload | Measure | Value |
| --- | --- | --- | --- |
| TAF | 200 callers typing and bursting, in memory | sequentialInputMs.p95 | 8.179, 7.454, 7.398, 5.589, 5.201, 5.892 |
| – | – | burstInputMs.p95 | 225.585, 213.924, 235.374, 194.738, 198.31, 224.623 |
| – | – | queueHighWater | 127, 127, 127, 127, 127, 127 |
| TAF | 200 synthetic BBS and game callers, in memory | menuInputMs.p95 | 0.976 |
| – | – | chatInputMs.p95 | 1.099 |
| – | – | gameInputMs.p95 | 0.794 |
| – | – | queueHighWater | 0 |

## Untested

| App | Scenario | Why |
| --- | --- | --- |
| TAF | Windows Terminal, a Unix terminal, OpenSSH, SyncTERM | Needs a person at a real client. Record it in evidence/ to change this. |
| TAF | Menus, forms and dialogs with a screen reader | Needs a person at a real client. Record it in evidence/ to change this. |
| Nightline | Update an installed board and roll it back | Needs an isolated Windows installation. The board suite covers live-update rollback only. |
| Nightline | Browser, phone, SyncTERM, OpenSSH, Windows Terminal | Needs a person at a real client. Record it in evidence/ to change this. |
| Dungeon-Caller-Crawl | A board caller on real terminals | Needs a person at a real client. Record it in evidence/ to change this. |
| Carrier | Unmodified TodoMVC builds | The README reports 20 working builds. Their files are not in the repository, so nothing here can repeat it. |
| Carrier | Current public websites and Gemini capsules | Results would change from day to day, and this harness makes no outside requests while testing. |
| Carrier | Pictures and canvas on real terminals | Needs a person at a real client. Record it in evidence/ to change this. |
| TAF-DOOM | doom.wad and doom2.wad | Commercial files. They cannot be fetched or shared. |
| TAF-DOOM | A caller over SSH | The repository has no SSH host to start. |
| TAF-DOOM | SyncTERM, Windows Terminal, kitty key releases | Needs a person at a real client. Record it in evidence/ to change this. |
| TAF-SCI | All 93 room scripts | The README reports it, but the check is not in the repository. |
| TAF-SCI | Original pixels on a Sixel terminal | Needs a person at a real client. Record it in evidence/ to change this. |
| TAF-SCI | Any of Sierra's own games | Commercial files. They cannot be fetched or shared. |
| TAF-SCI | The free game from start to end | Nobody has finished it in this interpreter. |
| TAF Office | Large sparse sheets | No existing test opens one. A size budget has to be agreed first. |
| TAF Office | Storage kept apart for remote callers | Office offers local files only. The host contract does not exist yet. |
| TAF Office | OSC 52 clipboard and Shift selection on real terminals | Needs a person at a real client. Record it in evidence/ to change this. |
| SQLite Browser | A database larger than memory | No existing test opens one. A size budget has to be agreed first. |
| SQLite Browser | Real terminals and browser downloads | Needs a person at a real client. Record it in evidence/ to change this. |

## Candidate

TAF 1.3.0, commit `3cbf466cb3` on `integration/taf-1.3-alpha.1`. Package digest `cc747a2b7356884f85bfffb8c53c4df2930dacd4f9e8f80c2e97152399923ce4`.

## Machine

AMD EPYC 7763 64-Core Processor, 4 cores, 16379 MB memory. win32 x64 10.0.26100, GitHub Actions. Harness `61ee4beb82`. Process figures from Win32_Process.

---

# Mixed workload: smoke

**6 passed, 0 failed, 2 blocked, 0 untested.** Every app on the TAF candidate. Started 2026-12-26T02:40:19.548Z.

No app is qualified by this report. Profiles are emulated: no physical or third-party terminal was connected, unless a scenario lists evidence. Figures describe this machine only.

Ran for 77 seconds, set-up of callers included. 60 were asked for.

## Apps

| App | Revision | TAF | Node | Passed | Failed | Blocked | Untested | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| SQLite Browser | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| TAF Office | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| Carrier | `9c5d91d584` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| TAF-DOOM | `80ab460a1f` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| TAF-SCI | `7e3dcd7332` | 1.3.0 `3cbf466cb3` | 24.24.0 | 1 | 0 | 0 | 0 | all scenarios passed |
| Nightline | `36cbbc4fbc` | – | – | 0 | 0 | 1 | 0 | blocked |
| Dungeon-Caller-Crawl | `de65df7754` | – | – | 0 | 0 | 1 | 0 | blocked |

## Blocked

| App | Scenario | Why |
| --- | --- | --- |
| Nightline | mixed-7 | Setup: Could not read lowtolerance/Nightline: fatal: could not read Username for 'https://github.com': terminal prompts disabled |
| Dungeon-Caller-Crawl | mixed-8 | Setup: Could not read lowtolerance/Dungeon-Caller-Crawl: fatal: could not read Username for 'https://github.com': terminal prompts disabled |

## Terminal profiles

Input delay is in milliseconds, from the key press until the bytes that show its effect have left on a simulated line. It leaves out the network and the terminal's own drawing. Frames are given only for an app that draws all the time. CPU is a share of one core and includes the harness.

| App | Profile | Status | p50 | p95 | p99 | Sent per second | Frames per second | CPU | Peak memory | Sessions left | Processes left |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | 10 × classic-cp437 | passed | 0.244 | 0.426 | 1.021 | 17 KB | – | 3.84% | 94 MB | 0 | 0 |
| SQLite Browser | 5 × web-truecolor | passed | 0.481 | 0.751 | 1.597 | 0.5 KB | – | 0.85% | 304 MB | 0 | 0 |
| TAF Office | 5 × xterm-256 | passed | 0.634 | 1.069 | 4.508 | 0.2 KB | – | 1.26% | 72 MB | 0 | 0 |
| Carrier | 2 × web-truecolor | passed | 0.858 | 1.536 | 3.736 | 2.1 KB | – | 1.78% | 124 MB | 0 | 0 |
| TAF-DOOM | 2 × web-truecolor | passed | 18.279 | 49.775 | 64.224 | 212 KB | 34.54 | 9.3% | 153 MB | 0 | 0 |
| TAF-SCI | 2 × classic-cp437 | passed | 17.326 | 32.946 | 54.846 | 0.1 KB | – | 2.82% | 100 MB | 0 | 0 |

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
| TAF | 10 callers | 94 MB | live heap | – | – | Needs at least five minutes after warm-up |
| SQLite Browser | 5 callers | 304 MB | live heap | – | – | Needs at least five minutes after warm-up |
| TAF Office | 5 callers | 72 MB | live heap | – | – | Needs at least five minutes after warm-up |
| Carrier | 2 callers | 124 MB | live heap | – | – | Needs at least five minutes after warm-up |
| TAF-DOOM | 2 callers | 153 MB | live heap | – | – | Needs at least five minutes after warm-up |
| TAF-SCI | 2 callers | 100 MB | live heap | – | – | Needs at least five minutes after warm-up |
| Nightline | 20 callers | – | – | – | – | – |
| Dungeon-Caller-Crawl | 1 player, live updates | – | – | – | – | – |

## Candidate

TAF 1.3.0, commit `3cbf466cb3` on `integration/taf-1.3-alpha.1`. Package digest `cc747a2b7356884f85bfffb8c53c4df2930dacd4f9e8f80c2e97152399923ce4`.

## Machine

AMD EPYC 7763 64-Core Processor, 4 cores, 16379 MB memory. win32 x64 10.0.26100, GitHub Actions. Harness `61ee4beb82`. Process figures from Win32_Process.

# Qualification run

**50 passed, 1 failed, 0 blocked, 20 untested.** Every app on the TAF candidate. Started 2026-12-26T06:02:54.477Z.

No app is qualified by this report. Profiles are emulated: no physical or third-party terminal was connected, unless a scenario lists evidence. Figures describe this machine only.

## Apps

| App | Revision | TAF | Node | Passed | Failed | Blocked | Untested | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 11 | 0 | 0 | 2 | incomplete |
| Nightline | `36cbbc4fbc` | 1.3.0 `3cbf466cb3`, put in place of its own | 24.24.0 | 3 | 1 | 0 | 2 | failed |
| Dungeon-Caller-Crawl | `de65df7754` | 1.3.0 `3cbf466cb3` | 24.24.0 | 5 | 0 | 0 | 1 | incomplete |
| Carrier | `9c5d91d584` | 1.3.0 `3cbf466cb3` | 24.24.0 | 6 | 0 | 0 | 3 | incomplete |
| TAF-DOOM | `80ab460a1f` | 1.3.0 `3cbf466cb3` | 24.24.0 | 6 | 0 | 0 | 3 | incomplete |
| TAF-SCI | `7e3dcd7332` | 1.3.0 `3cbf466cb3` | 24.24.0 | 6 | 0 | 0 | 4 | incomplete |
| TAF Office | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 7 | 0 | 0 | 3 | incomplete |
| SQLite Browser | `3cbf466cb3` | 1.3.0 `3cbf466cb3` | 24.24.0 | 6 | 0 | 0 | 2 | incomplete |

Measurements for Nightline and Dungeon-Caller-Crawl are left out of this copy, because their repositories are private.

## Failed

| App | Scenario | Why |
| --- | --- | --- |
| Nightline | dos-smoke | ended with code 1. Details are in the local log only, because the repository is private. Known: the test script is out of date, not the board. Nightline draft PR #67 fixes it |

## Existing test suites

| App | Suite | Status | Tests passed | Time | Peak memory |
| --- | --- | --- | --- | --- | --- |
| TAF | Core test suite | passed | 419 of 419 | 16.8 s | 551 MB |
| TAF | SSH, WebSocket and Telnet clients on loopback | passed | 3 of 3 | 2.1 s | 205 MB |
| TAF | Packed release installs offline and runs | passed | 3 of 3 | 6.8 s | 716 MB |
| TAF | Host services and interop checks | passed | 19 of 19 | 0.5 s | 149 MB |
| Nightline | Login, social, doors, files, mail and recovery | passed | – | – | – |
| Nightline | Web, SSH and Telnet callers on loopback, with drops and resizes | passed | – | – | – |
| Nightline | Whole-board smoke test with a DOS door | failed | – | – | – |
| Dungeon-Caller-Crawl | Rules, deterministic replay, saves and spectator delay of 120 seconds | passed | – | – | – |
| Dungeon-Caller-Crawl | Screens on TAF | passed | – | – | – |
| Dungeon-Caller-Crawl | Remote BBS sign-in, recovery, protocol and spectator privacy | passed | – | – | – |
| Carrier | Pages, keyboard and mouse, sandbox, private-address guard and limits | passed | 39 of 39 | 15.7 s | 1675 MB |
| TAF-DOOM | 36 levels, save and load, frame pacing, slow callers and the door process | passed | 12 of 12 | 32.2 s | 319 MB |
| TAF-SCI | Formats, parser, menus, save and restore | passed | 13 of 13 | 3.7 s | 318 MB |
| TAF Office | Editors, files, recovery, clipboard and dialogs | passed | 14 of 14 | 3.6 s | 464 MB |
| TAF Office | Markdown, formulas, CSV, workbooks, decks and charts | passed | 15 of 15 | 0.6 s | 143 MB |
| SQLite Browser | Browse, chart, CSV, read-only policy and cancelled queries | passed | 10 of 10 | 2.5 s | 174 MB |

## Terminal profiles

Input delay is in milliseconds, from the key press until the bytes that show its effect have left on a simulated line. It leaves out the network and the terminal's own drawing. Frames are given only for an app that draws all the time. CPU is a share of one core and includes the harness.

| App | Profile | Status | p50 | p95 | p99 | Sent per second | Frames per second | CPU | Peak memory | Sessions left | Processes left |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | classic-cp437 | passed | 0.263 | 0.333 | 0.514 | 19 KB | – | 2.1% | 69 MB | 0 | 0 |
| TAF | xterm-256 | passed | 0.265 | 0.348 | 0.457 | 19 KB | – | 2.04% | 68 MB | 0 | 0 |
| TAF | web-truecolor | passed | 0.264 | 0.349 | 0.523 | 20 KB | – | 1.96% | 68 MB | 0 | 0 |
| TAF | wide-truecolor | passed | 0.436 | 0.533 | 0.583 | 55 KB | – | 2.64% | 72 MB | 0 | 0 |
| TAF | classic-slow | passed | 134.768 | 317.402 | 331.689 | 9.2 KB | – | 1.21% | 71 MB | 0 | 0 |
| Carrier | classic-cp437 (degraded) | passed | 0.535 | 0.693 | 0.879 | 27 KB | – | 12.5% | 163 MB | 0 | 0 |
| Carrier | xterm-256 | passed | 0.516 | 0.74 | 0.874 | 31 KB | – | 13.49% | 157 MB | 0 | 0 |
| Carrier | web-truecolor | passed | 0.513 | 0.66 | 0.764 | 38 KB | – | 11.85% | 164 MB | 0 | 0 |
| Carrier | wide-truecolor | passed | 0.769 | 1.069 | 2.878 | 67 KB | – | 12.55% | 161 MB | 0 | 0 |
| Carrier | classic-slow (degraded) | passed | 244.655 | 270.747 | 392.15 | 11 KB | – | 5.35% | 164 MB | 0 | 0 |
| TAF-DOOM | classic-cp437 (degraded) | passed | 16.295 | 48.632 | 55.873 | 39 KB | 34.97 | 3.82% | 149 MB | 0 | 0 |
| TAF-DOOM | xterm-256 | passed | 16.561 | 50.077 | 56.259 | 176 KB | 34.97 | 5.03% | 153 MB | 0 | 0 |
| TAF-DOOM | web-truecolor | passed | 16.666 | 50.346 | 56.559 | 433 KB | 34.97 | 5.25% | 151 MB | 0 | 0 |
| TAF-DOOM | wide-truecolor | passed | 19.367 | 47.7 | 56.683 | 1,230 KB | 34.97 | 8.72% | 178 MB | 0 | 0 |
| TAF-DOOM | classic-slow (degraded) | passed | 306.034 | 451.141 | 491.163 | 11 KB | 5.9 | 2.26% | 145 MB | 0 | 0 |
| TAF-SCI | classic-cp437 (degraded) | passed | 9.826 | 17.073 | 17.197 | 0.3 KB | – | 5.55% | 137 MB | 0 | 0 |
| TAF-SCI | xterm-256 | passed | 9.322 | 17.178 | 17.627 | 0.3 KB | – | 5.35% | 134 MB | 0 | 0 |
| TAF-SCI | web-truecolor | passed | 8.948 | 16.881 | 17.292 | 0.4 KB | – | 5.42% | 133 MB | 0 | 0 |
| TAF-SCI | wide-truecolor | passed | 9.314 | 17.495 | 18.681 | 0.7 KB | – | 5.67% | 136 MB | 0 | 0 |
| TAF-SCI | classic-slow (degraded) | passed | 13.749 | 21.107 | 22.321 | 0.3 KB | – | 5.41% | 137 MB | 0 | 0 |
| TAF Office | classic-cp437 (degraded) | passed | 0.476 | 0.616 | 0.816 | 1.2 KB | – | 2.67% | 82 MB | 0 | 0 |
| TAF Office | xterm-256 | passed | 0.486 | 0.628 | 0.816 | 1.6 KB | – | 2.72% | 80 MB | 0 | 0 |
| TAF Office | web-truecolor | passed | 0.475 | 0.628 | 0.674 | 2.2 KB | – | 2.73% | 80 MB | 0 | 0 |
| TAF Office | wide-truecolor | passed | 0.683 | 0.85 | 1.021 | 2.2 KB | – | 3.22% | 89 MB | 0 | 0 |
| TAF Office | classic-slow (degraded) | passed | 3.975 | 13.901 | 130.785 | 1.2 KB | – | 2.37% | 81 MB | 0 | 0 |
| SQLite Browser | classic-cp437 | passed | 0.326 | 0.433 | 0.528 | 6.5 KB | – | 2.02% | 124 MB | 0 | 0 |
| SQLite Browser | xterm-256 | passed | 0.313 | 0.459 | 0.508 | 6.8 KB | – | 1.91% | 124 MB | 0 | 0 |
| SQLite Browser | web-truecolor | passed | 0.31 | 0.412 | 0.454 | 9.1 KB | – | 1.89% | 125 MB | 0 | 0 |
| SQLite Browser | wide-truecolor | passed | 0.518 | 0.712 | 1.308 | 15 KB | – | 2.77% | 132 MB | 0 | 0 |
| SQLite Browser | classic-slow | passed | 33.053 | 37.067 | 462.935 | 5.5 KB | – | 1.63% | 125 MB | 0 | 0 |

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
| TAF | 200 callers typing and bursting, in memory | sequentialInputMs.p95 | 4.881, 5.093, 4.125, 3.421, 3.968, 4.374 |
| – | – | burstInputMs.p95 | 154.919, 169.369, 171.774, 153.675, 152.277, 158.811 |
| – | – | queueHighWater | 127, 127, 127, 127, 127, 127 |
| TAF | 200 synthetic BBS and game callers, in memory | menuInputMs.p95 | 0.352 |
| – | – | chatInputMs.p95 | 0.339 |
| – | – | gameInputMs.p95 | 0.267 |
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

Intel(R) Xeon(R) Processor @ 2.10GHz, 2 cores, 8024 MB memory. linux x64 6.18.44-fc-v5705. Harness `646928b624`. Process figures from /proc.

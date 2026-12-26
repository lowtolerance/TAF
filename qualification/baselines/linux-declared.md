# Qualification run

**47 passed, 1 failed, 0 blocked, 20 untested.** Every app on its default branch, with the TAF it pins today. Started 2026-12-26T06:18:33.651Z.

No app is qualified by this report. Profiles are emulated: no physical or third-party terminal was connected, unless a scenario lists evidence. Figures describe this machine only.

## Apps

| App | Revision | TAF | Node | Passed | Failed | Blocked | Untested | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | `a7997d026c` | 1.2.0 `a7997d026c` | 24.24.0 | 8 | 0 | 0 | 2 | incomplete |
| Nightline | `797614d9c4` | 1.2.0 `a7997d026c` | 24.24.0 | 3 | 1 | 0 | 2 | failed |
| Dungeon-Caller-Crawl | `f201a37414` | 1.2.0 `a7997d026c` | 24.24.0 | 5 | 0 | 0 | 1 | incomplete |
| Carrier | `9c5d91d584` | 1.3.0 `fe1bf97a46` | 24.24.0 | 6 | 0 | 0 | 3 | incomplete |
| TAF-DOOM | `80ab460a1f` | 1.3.0 `7c25066299` | 24.24.0 | 6 | 0 | 0 | 3 | incomplete |
| TAF-SCI | `7e3dcd7332` | 1.2.0 `784fff1aff` | 24.24.0 | 6 | 0 | 0 | 4 | incomplete |
| TAF Office | `a0c6ebff95` | 1.3.0 `a0c6ebff95` | 24.24.0 | 7 | 0 | 0 | 3 | incomplete |
| SQLite Browser | `a7997d026c` | 1.2.0 `a7997d026c` | 24.24.0 | 6 | 0 | 0 | 2 | incomplete |

Measurements for Nightline and Dungeon-Caller-Crawl are left out of this copy, because their repositories are private.

## Failed

| App | Scenario | Why |
| --- | --- | --- |
| Nightline | dos-smoke | ended with code 1. Details are in the local log only, because the repository is private. Known: the test script is out of date, not the board. Nightline draft PR #67 fixes it |

## Existing test suites

| App | Suite | Status | Tests passed | Time | Peak memory |
| --- | --- | --- | --- | --- | --- |
| TAF | Core test suite | passed | 196 of 196 | 8.6 s | 349 MB |
| TAF | SSH, WebSocket and Telnet clients on loopback | passed | 3 of 3 | 1.7 s | 205 MB |
| TAF | Packed release installs offline and runs | passed | – | 3.7 s | 558 MB |
| Nightline | Login, social, doors, files, mail and recovery | passed | – | – | – |
| Nightline | Web, SSH and Telnet callers on loopback, with drops and resizes | passed | – | – | – |
| Nightline | Whole-board smoke test with a DOS door | failed | – | – | – |
| Dungeon-Caller-Crawl | Rules, deterministic replay, saves and spectator delay of 120 seconds | passed | – | – | – |
| Dungeon-Caller-Crawl | Screens on TAF | passed | – | – | – |
| Dungeon-Caller-Crawl | Remote BBS sign-in, recovery, protocol and spectator privacy | passed | – | – | – |
| Carrier | Pages, keyboard and mouse, sandbox, private-address guard and limits | passed | 39 of 39 | 15.3 s | 1766 MB |
| TAF-DOOM | 36 levels, save and load, frame pacing, slow callers and the door process | passed | 12 of 12 | 32.2 s | 317 MB |
| TAF-SCI | Formats, parser, menus, save and restore | passed | 13 of 13 | 3.7 s | 322 MB |
| TAF Office | Editors, files, recovery, clipboard and dialogs | passed | 14 of 14 | 3.5 s | 468 MB |
| TAF Office | Markdown, formulas, CSV, workbooks, decks and charts | passed | 15 of 15 | 0.6 s | 146 MB |
| SQLite Browser | Browse, chart, CSV, read-only policy and cancelled queries | passed | 10 of 10 | 2.5 s | 174 MB |

## Terminal profiles

Input delay is in milliseconds, from the key press until the bytes that show its effect have left on a simulated line. It leaves out the network and the terminal's own drawing. Frames are given only for an app that draws all the time. CPU is a share of one core and includes the harness.

| App | Profile | Status | p50 | p95 | p99 | Sent per second | Frames per second | CPU | Peak memory | Sessions left | Processes left |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TAF | classic-cp437 | passed | 0.279 | 0.36 | 0.439 | 19 KB | – | 2.05% | 66 MB | 0 | 0 |
| TAF | xterm-256 | passed | 0.293 | 0.382 | 0.502 | 19 KB | – | 2.04% | 66 MB | 0 | 0 |
| TAF | web-truecolor | passed | 0.307 | 0.399 | 0.586 | 20 KB | – | 2% | 65 MB | 0 | 0 |
| TAF | wide-truecolor | passed | 0.554 | 0.636 | 0.702 | 55 KB | – | 2.91% | 69 MB | 0 | 0 |
| TAF | classic-slow | passed | 135.507 | 317.393 | 329.761 | 9.2 KB | – | 1.27% | 65 MB | 0 | 0 |
| Carrier | classic-cp437 (degraded) | passed | 0.495 | 0.747 | 2.06 | 27 KB | – | 12.41% | 166 MB | 0 | 0 |
| Carrier | xterm-256 | passed | 0.513 | 0.707 | 2.418 | 31 KB | – | 12.07% | 162 MB | 0 | 0 |
| Carrier | web-truecolor | passed | 0.512 | 0.64 | 1.055 | 38 KB | – | 11.87% | 165 MB | 0 | 0 |
| Carrier | wide-truecolor | passed | 0.765 | 0.948 | 1.216 | 67 KB | – | 12.43% | 160 MB | 0 | 0 |
| Carrier | classic-slow (degraded) | passed | 244.77 | 270.726 | 391.9 | 11 KB | – | 5.22% | 165 MB | 0 | 0 |
| TAF-DOOM | classic-cp437 (degraded) | passed | 16.216 | 48.785 | 57.423 | 39 KB | 34.97 | 3.59% | 147 MB | 0 | 0 |
| TAF-DOOM | xterm-256 | passed | 16.523 | 49.88 | 56.76 | 175 KB | 34.97 | 4.88% | 153 MB | 0 | 0 |
| TAF-DOOM | web-truecolor | passed | 16.631 | 49.302 | 56.686 | 435 KB | 34.97 | 4.94% | 152 MB | 0 | 0 |
| TAF-DOOM | wide-truecolor | passed | 18.232 | 51.216 | 56.264 | 1,200 KB | 34.97 | 8.45% | 179 MB | 0 | 0 |
| TAF-DOOM | classic-slow (degraded) | passed | 304.069 | 446.847 | 485.972 | 11 KB | 5.86 | 2.27% | 149 MB | 0 | 0 |
| TAF-SCI | classic-cp437 (degraded) | passed | 8.909 | 17.182 | 17.267 | 0.3 KB | – | 5.63% | 134 MB | 0 | 0 |
| TAF-SCI | xterm-256 | passed | 9.103 | 17.165 | 17.295 | 0.3 KB | – | 5.23% | 136 MB | 0 | 0 |
| TAF-SCI | web-truecolor | passed | 8.955 | 17.031 | 17.209 | 0.4 KB | – | 4.97% | 131 MB | 0 | 0 |
| TAF-SCI | wide-truecolor | passed | 9.292 | 17.237 | 17.639 | 0.7 KB | – | 5.5% | 137 MB | 0 | 0 |
| TAF-SCI | classic-slow (degraded) | passed | 12.98 | 21.139 | 22.357 | 0.3 KB | – | 5.47% | 136 MB | 0 | 0 |
| TAF Office | classic-cp437 (degraded) | passed | 0.47 | 0.64 | 0.742 | 1.2 KB | – | 2.6% | 81 MB | 0 | 0 |
| TAF Office | xterm-256 | passed | 0.447 | 0.596 | 0.812 | 1.6 KB | – | 2.53% | 80 MB | 0 | 0 |
| TAF Office | web-truecolor | passed | 0.448 | 0.6 | 0.688 | 2.2 KB | – | 2.59% | 80 MB | 0 | 0 |
| TAF Office | wide-truecolor | passed | 0.695 | 0.834 | 1.057 | 2.2 KB | – | 3.27% | 87 MB | 0 | 0 |
| TAF Office | classic-slow (degraded) | passed | 3.954 | 13.816 | 130.527 | 1.2 KB | – | 2.36% | 81 MB | 0 | 0 |
| SQLite Browser | classic-cp437 | passed | 0.329 | 0.421 | 0.478 | 6.5 KB | – | 1.78% | 118 MB | 0 | 0 |
| SQLite Browser | xterm-256 | passed | 0.309 | 0.393 | 0.481 | 6.8 KB | – | 1.83% | 118 MB | 0 | 0 |
| SQLite Browser | web-truecolor | passed | 0.322 | 0.4 | 0.469 | 9.1 KB | – | 1.79% | 117 MB | 0 | 0 |
| SQLite Browser | wide-truecolor | passed | 0.543 | 0.712 | 0.851 | 15 KB | – | 2.66% | 123 MB | 0 | 0 |
| SQLite Browser | classic-slow | passed | 33.044 | 37.057 | 462.938 | 5.5 KB | – | 1.49% | 118 MB | 0 | 0 |

- **TAF:** A key press, until the new count is on screen, with a clock redrawing ten times a second
- **Carrier:** One line of scrolling in a 400-paragraph page, until the page has moved
- **TAF-DOOM:** A turn key, until the first frame after the player has turned
- **TAF-SCI:** A letter typed at the game's own name prompt, or deleted, until the picture shows it
- **TAF Office:** A letter typed into a new document, or deleted, until the page shows it
- **SQLite Browser:** Down or Up in the sample table, until the new row number is on screen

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

## Machine

Intel(R) Xeon(R) Processor @ 2.10GHz, 2 cores, 8024 MB memory. linux x64 6.18.44-fc-v5705. Harness `646928b624`. Process figures from /proc.

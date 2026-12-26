# First baselines

Measured on 26 December 2026 (UTC). TAF candidate 1.3.0 at `3cbf466cb3`.

| Run | Machine | Passed | Failed | Blocked | Untested |
| --- | --- | --- | --- | --- | --- |
| [Candidate lane](linux-candidate.md) | Linux, 2 cores | 50 | 1 | 0 | 20 |
| [Declared lane](linux-declared.md) | Linux, 2 cores | 47 | 1 | 0 | 20 |
| [200 callers, 5 minutes](linux-callers-200.md) | Linux, 2 cores | 8 | 0 | 0 | 0 |
| [Soak, 1 hour](linux-soak-1-hour.md) | Linux, 2 cores | 8 | 0 | 0 | 0 |
| [Candidate lane and smoke mix](windows-ci-candidate.md) | Windows, GitHub Actions | 48 | 0 | 11 | 20 |

Figures for Nightline and Dungeon-Caller-Crawl are left out, because their repositories are private. The Linux runs have a `.json` file beside them for `compare`. The Windows page comes from the job log, and its JSON is in that job's artifact for as long as GitHub keeps it.

## What they show

- Every existing suite passed on the candidate, except Nightline's smoke test. See below. Nothing outlived its app.
- Between the two lanes, no input delay grew by more than 10% and 0.25 ms. For Nightline and Dungeon-Caller-Crawl the lanes also differ in app code.
- DOOM held 35 frames a second in every profile without a speed limit. At 115,200 bit/s it dropped to about 6, as designed.
- On that slow line, most delays in Carrier, DOOM and the plain TAF view run from about 0.14 to 0.5 seconds. The line itself is the limit.

- In the one-hour soak, no app measured by live heap grew by more than 1 MB after warm-up. Dungeon-Caller-Crawl ended lower than it began.
- TAF Office's heap grows until its undo history is full at 500 steps, then stays level.
- Nightline's server was checked separately for an hour, with 20 callers. Its live heap levelled off within 20 minutes and its process size nearly did. The committed soak is older than that check, so it shows process size only.

## What needs a look

- **Nightline smoke test:** the one failure in both lanes. The script counts key presses to find a door, and the door list has grown. Nightline draft PR #67 fixes the script. With that change, all 72 checks passed on this TAF candidate and on Nightline's `main`, DOS doors included.

## What they do not show

No physical terminal was used. The soak ran for one hour, not the charter's 12. Nightline and Dungeon-Caller-Crawl were not run on Windows by this harness. One machine was measured, once per lane.

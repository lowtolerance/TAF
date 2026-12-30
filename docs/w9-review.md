# W9 independent review and dedicated endurance run

Scope is [PR 69](https://github.com/lowtolerance/TAF/pull/69) into integration/taf-1.6-dev only. Freeze the full head SHA from the PR before inspection. Review the entire diff from its merge base, including workflows and native helpers, before running anything. Use a different reviewer from the author. Record reviewer, date, SHA, base, machines, evidence paths, findings with severity and disposition, unresolved risks and a separate accept or block decision. A new SHA needs a new decision. Never use production data, caller code, signing keys, writable registries or a live approval log.

## Independent checks

Read [the transport contract](studio.md#third-party-project-intake) and trace one fresh proposal through these boundaries. Record the observed result and source location for every row. Keep synthetic fixtures and the two digests with the report.

| Boundary | Evidence to check |
|---|---|
| Caller and scheduler | Inspect examples/studio/host.js and admission.js. Verify tenant and app scoping, queue bounds, fairness, revocation during work, cancelled waiters, cleanup before slot reuse and shutdown. |
| Submission | Inspect scripts/isolation/submission.mjs. Confirm only copied bounded bytes enter, manifest and assigned app agree, duplicate names, Windows aliases and path conflicts fail closed, and caller metadata cannot set authority. |
| Guest | Inspect session.mjs, cell/project.mjs and native launchers under scripts/isolation/cell. Check read-only staged inputs, isolated scratch space, absent secrets and host sockets, network restrictions, deadlines and failure cleanup. Check the actual runtime and Windows image identity on each host. |
| Rebuild | Compare the supplied archive with clean output before tests. Confirm the second guest rebuilds from the same snapshot. Treat test success as diagnostic only. Inspect compiler configuration, archive parsing and size limits on the privileged side. |
| Operator | Trace examples/studio/review.js through registry planning. Confirm separate identities, inspect a copy, deny a changed digest, expired grant, replay and stale plan. Check endorsement, signing and approval order. Verify no caller launch authority, real installation or publication. |
| Endurance | Check scripts/soak-w9.mjs, isolation/entry.mjs and bench-w9-studio.mjs against the raw logs. Verify resource caps, process teardown and stable retained memory. |

On each provisioned machine run these separately before endurance testing. Keep stdout, stderr and exit codes. Compare the generated IDs and hashes across fresh submissions. Check the denial assertions in the source independently. Record any untested cases. An automated pass alone cannot sign off the review.

```sh
node scripts/isolation/check-cell.mjs
node scripts/isolation/check-cell.mjs --hosted
node scripts/isolation/check-operator.mjs
node scripts/isolation/check-handoff.mjs
```

## Provisioning

Use separate disposable, dedicated machines, one Windows and one Linux, on AC power with sleep disabled. Allow more than 13 hours. Use an ordinary account, stock Node 24 or 26 with bundled npm, Git and a fresh clean detached checkout of the reviewed SHA. Match Node major across machines. Install with `npm ci --ignore-scripts --no-audit --no-fund`. Use a fresh cache and new sibling output directories for each attempt. Avoid other tests and scheduled restarts. Record CPU, memory, OS, tool versions, virtualization and available disk. Capture OS resource counters externally if possible.

Linux needs GCC, systemd with PrivatePIDs support, unified cgroup v2 and authorized noninteractive sudo for the reviewed transient service commands throughout the run, including after 12 hours. Never grant general sudo to callers. Use paths without spaces, colons or percent signs.

```bash
set -e
SHA=REPLACE_WITH_REVIEWED_40_HEX_SHA
export TAF_STUDIO_CACHE="$(mktemp -d)"
npm cache add typescript@5.9.3 --ignore-scripts --cache "$TAF_STUDIO_CACHE"
node scripts/soak-w9.mjs "$SHA" ../w9-linux-trial --rehearse
```

After reviewing the rehearsal and independent checks, in the same shell run

```
node scripts/soak-w9.mjs "$SHA" ../w9-linux-12h --12h
```

Windows uses the system Windows PowerShell 5.1 supervisor for Job Objects. Keep PowerShell 7 for the Docker checks. Windows also needs gcc.exe (MinGW-w64), Job Objects with CPU rate control and a local Windows Docker daemon supporting Hyper-V isolated Server Core LTSC 2025. Verify the image digest against the reviewed image before testing. Keep the same local image throughout.

```powershell
$sha = 'REPLACE_WITH_REVIEWED_40_HEX_SHA'
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
docker.exe --host 'npipe:////./pipe/docker_engine' pull mcr.microsoft.com/windows/servercore:ltsc2025
$env:TAF_STUDIO_CACHE = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
npm cache add typescript@5.9.3 --ignore-scripts --cache "$env:TAF_STUDIO_CACHE"
node scripts/soak-w9.mjs $sha ../w9-windows-trial --rehearse
```

After reviewing the rehearsal and independent checks, in the same shell run

```
node scripts/soak-w9.mjs $sha ../w9-windows-12h --12h
```

Run the last command only after reviewing the trial and independent checks. Use Get-Content -Wait or tail -f on workload.log from a second terminal. Ctrl+C cancels the attempt. Verify the service, guest and descendants have exited, retain partial logs and start in a new directory. Never concatenate partial runs.

## Reading the evidence

The short path writes rehearsal.json. Only --12h writes complete.json after preflight, at least 43,200 seconds on one resource-capped Studio host, teardown and repeated guest checks. Each round reopens leases and simulates 200 callers with live preview, two compiler slots and one queued project. Sessions rotate. Only bundled trusted examples run in this long-lived process. The separate guest checks use synthetic untrusted projects before and after the timed window. Windows Job Objects alone do not confine files or networking.

Keep environment.json, all logs and the result together. Verify the workload SHA-256 and matching source pins. Check consecutive round numbers, 1,700 inputs and 1,900 flushes per round, live activity during contention, zero residual worker ports and verified descendant teardown. Missing completion, errors, suspension or changed revisions invalidate the run. Inspect any interval near the 180-second stall guard. A completion file records workload completion only.

For each platform compare hourly post-GC heap and RSS medians and peaks after warmup, concurrent compiler waits, p95 caller maxima and every input over 500 ms. Investigate sustained growth, increasing queue delay, missing samples or slow rounds against host counters before accepting. Report both runs separately. Keep sign-off pending for unexplained regressions, incomplete evidence or unresolved security findings. No automatic merge, activation or promotion.

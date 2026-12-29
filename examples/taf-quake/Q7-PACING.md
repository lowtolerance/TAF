# Q7 desktop frame pacing retest

The two final isolated VPS runs passed the unchanged 29.95–30.05 visible FPS, p95 gap ≤50 ms and maximum gap ≤100 ms limits for each caller. No native frame shedding or rejected writes before disconnect occurred. The [previous Q7 results](Q7.md) missed one desktop target per run.

The WebSocket client now keeps the source clock through late refreshes, allows half a source interval on startup at 30 Hz, and decodes on an ordered worker. A bounded pool keeps the prediction reference separate from queued frames. A local decoder remains available when workers cannot start. No encoder or audio format changed. Forty-one local tests passed, including worker buffer transfer, resync and resolution changes. The separate encoder comparison matched 11,520,000 pixels and 132,300 stereo pairs, using 37.70% fewer payload bytes than legacy on that capture. Savings vary with game content.

The [clock-only run](https://github.com/lowtolerance/TAF/actions/runs/52579907717) and [buffer reuse run](https://github.com/lowtolerance/TAF/actions/runs/52580847607) still had individual 110.3 and 197.7 ms desktop gaps. Browser callback pauses coincided with the misses. New client machines and routes were used for each run, so these tests do not isolate the cause of every pause.

Each final run used four remote machines, each running one Chrome 158 desktop and one WebKit 27.2 mobile profile. The phone and tablet profiles are emulated. Standby hosts and incomplete connection attempts contributed no samples. Browser measurements count distinct canvas updates per animation callback. Input times are keypress to server acknowledgment, excluding presentation. Bandwidth covers media payload only. Stereo checks require nonzero left and right signals and differing samples.

## [120 seconds](https://github.com/lowtolerance/TAF/actions/runs/52584348302)

13.40 Mbps combined. 5926 acknowledged probes. All times in milliseconds.

| Caller | Visible FPS | Gap p95 | Max gap | Input median | Input p95 | Mbps | L/R peaks |
|---|---|---|---|---|---|---|---|
| [Desktop 1](https://github.com/lowtolerance/TAF/actions/runs/52584348302/job/162709214827) | 29.99 | 33.6 | 54.4 | 34 | 36.9 | 1.1 | 0.6774/0.7763 |
| [Desktop 2](https://github.com/lowtolerance/TAF/actions/runs/52584348302/job/162709214958) | 30 | 33.5 | 50.1 | 42.5 | 44.6 | 1.95 | 0.97/0.97 |
| [Desktop 3](https://github.com/lowtolerance/TAF/actions/runs/52584348302/job/162709213792) | 30 | 33.7 | 53.7 | 67.5 | 71.6 | 2.19 | 0.97/0.97 |
| [Desktop 4](https://github.com/lowtolerance/TAF/actions/runs/52584348302/job/162709215199) | 29.99 | 36.1 | 55.3 | 3.8 | 7.9 | 1.26 | 0.6861/0.97 |
| [Phone 5](https://github.com/lowtolerance/TAF/actions/runs/52584348302/job/162709214827) | 30 | 34 | 40 | 34 | 38 | 2.1 | 0.97/0.97 |
| [Phone 6](https://github.com/lowtolerance/TAF/actions/runs/52584348302/job/162709214958) | 30 | 34 | 36 | 43 | 46 | 1.59 | 0.97/0.97 |
| [Tablet 7](https://github.com/lowtolerance/TAF/actions/runs/52584348302/job/162709213792) | 30 | 34 | 42 | 68 | 72 | 1.84 | 0.97/0.97 |
| [Tablet 8](https://github.com/lowtolerance/TAF/actions/runs/52584348302/job/162709215199) | 30 | 34 | 44 | 4 | 8 | 1.37 | 0.97/0.97 |

## [90 seconds](https://github.com/lowtolerance/TAF/actions/runs/52585438480)

14.08 Mbps combined. 4446 acknowledged probes. All times in milliseconds.

| Caller | Visible FPS | Gap p95 | Max gap | Input median | Input p95 | Mbps | L/R peaks |
|---|---|---|---|---|---|---|---|
| [Desktop 1](https://github.com/lowtolerance/TAF/actions/runs/52585438480/job/162712978490) | 29.99 | 34 | 52.9 | 3 | 5 | 1.95 | 0.6876/0.97 |
| [Desktop 2](https://github.com/lowtolerance/TAF/actions/runs/52585438480/job/162712978725) | 30 | 33.5 | 50.5 | 3.6 | 6.2 | 1.7 | 0.97/0.97 |
| [Desktop 3](https://github.com/lowtolerance/TAF/actions/runs/52585438480/job/162712978390) | 30 | 34.4 | 52.3 | 28.9 | 31.9 | 2.07 | 0.7471/0.97 |
| [Desktop 4](https://github.com/lowtolerance/TAF/actions/runs/52585438480/job/162712978456) | 30 | 35.1 | 50.1 | 30.6 | 34 | 1.79 | 0.97/0.97 |
| [Phone 5](https://github.com/lowtolerance/TAF/actions/runs/52585438480/job/162712978490) | 30 | 34 | 37 | 3 | 6 | 1.7 | 0.97/0.97 |
| [Phone 6](https://github.com/lowtolerance/TAF/actions/runs/52585438480/job/162712978725) | 30 | 34 | 38 | 3 | 6 | 1.97 | 0.97/0.7787 |
| [Tablet 7](https://github.com/lowtolerance/TAF/actions/runs/52585438480/job/162712978390) | 30 | 34 | 37 | 29 | 33 | 1.66 | 0.97/0.97 |
| [Tablet 8](https://github.com/lowtolerance/TAF/actions/runs/52585438480/job/162712978456) | 30 | 34 | 50 | 30 | 35 | 1.24 | 0.97/0.97 |


# Direct Linux internet verification

Four independent Linux pairs passed the eight-caller timing and stereo checks. The [earlier stalls](LINUX-INTERNET.md) did not recur. No renderer, codec, audio quality, buffering or frame-rate change was needed. The different routes and browser audio paths prevent attributing the earlier stalls solely to the relay.

Each pair used two public standard Ubuntu runners, with one game host and eight separate Chrome 158 contexts sharing a client machine. STUN discovered public UDP endpoints. The peers exchanged public keys via job metadata and established a direct WireGuard link. No third party carried gameplay. The game endpoint used HTTPS and WSS with an ephemeral certificate pinned for this test. Job logs include peer handshakes, routes, byte counters and browser measurements. A separate pair of connection attempts failed before gameplay and contributed no samples. Synchronizing discovery allowed both repeats to connect.

The workload used LibreQuake Lite on lq_e0m1, indexed lossless frames, stereo and simultaneous scripted movement and fire. The checks required 29.95–30.05 distinct visible canvas updates per second, p95 frame gap at most 50 ms and maximum at most 100 ms on every page. All callers had nonzero signals in both channels and measured left/right differences through Web Audio. Input RTT ends at receipt of a session enqueue acknowledgment, before the rendered response. Mbps counts media payload at Chrome, excluding headers, encryption and control traffic. Combined rates sum rounded per-caller averages. These are short cloud-to-cloud tests, not residential or endurance results.

All 21,008 measured input probes were acknowledged. No measured probe interval reported a rejected media write. The full host logs include one rejected video write before socket close outside the observed intervals on the first pair. No host reported native frame shedding. A separate local lossless test matched 11,520,000 pixels and 132,300 stereo pairs with 38.32% smaller payload than legacy.

## [90 s A](https://github.com/lowtolerance/TAF/actions/runs/52565407916/job/162643214583)

Combined 15.87 Mbps. All times in ms.

| Caller | FPS | Gap p95 | Max gap | Input median | Input p95 | Peak RTT | Mbps | L/R peaks | Distinct stereo samples |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 30 | 35.8 | 50.8 | 2 | 6.3 | 9.7 | 2.17 | 0.97/0.97 | 897 |
| 2 | 30 | 35.9 | 52.9 | 2 | 6.5 | 10.7 | 2.14 | 0.97/0.97 | 72 |
| 3 | 30 | 35.9 | 51.8 | 1.9 | 6.3 | 9.1 | 1.95 | 0.97/0.97 | 900 |
| 4 | 30 | 35.9 | 51.6 | 2 | 6.4 | 12.7 | 1.47 | 0.97/0.97 | 728 |
| 5 | 30 | 36.1 | 52.6 | 1.9 | 6.7 | 9.6 | 2.51 | 0.97/0.97 | 900 |
| 6 | 30 | 36 | 51.3 | 2 | 6.4 | 8.8 | 1.93 | 0.97/0.97 | 899 |
| 7 | 30 | 36 | 52.2 | 2 | 6.7 | 8.9 | 2.06 | 0.97/0.97 | 896 |
| 8 | 30 | 36.2 | 51.3 | 1.9 | 6.5 | 11.5 | 1.64 | 0.97/0.97 | 900 |

## [90 s B](https://github.com/lowtolerance/TAF/actions/runs/52565407916/job/162643214628)

Combined 16.15 Mbps. All times in ms.

| Caller | FPS | Gap p95 | Max gap | Input median | Input p95 | Peak RTT | Mbps | L/R peaks | Distinct stereo samples |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 29.99 | 34.9 | 51.2 | 38.3 | 42.5 | 74.1 | 2.91 | 0.97/0.97 | 897 |
| 2 | 29.99 | 35.1 | 52.2 | 38.5 | 41.7 | 49.4 | 1.59 | 0.97/0.97 | 900 |
| 3 | 29.99 | 35.1 | 52 | 38.5 | 41.6 | 49.2 | 2.81 | 0.97/0.97 | 849 |
| 4 | 29.99 | 35 | 52.1 | 38.3 | 42.4 | 50.9 | 2 | 0.97/0.97 | 895 |
| 5 | 30 | 35.2 | 52.2 | 38.5 | 41.5 | 72.4 | 1.83 | 0.97/0.97 | 900 |
| 6 | 29.99 | 35 | 52 | 38.1 | 42.1 | 73.5 | 2.07 | 0.97/0.97 | 112 |
| 7 | 29.99 | 35.1 | 51.7 | 38.5 | 41.5 | 72.2 | 1.64 | 0.97/0.97 | 873 |
| 8 | 29.99 | 35.2 | 52.1 | 38.2 | 42 | 73.5 | 1.3 | 0.7658/0.97 | 897 |

## [120 s A](https://github.com/lowtolerance/TAF/actions/runs/52566651967/job/162647614376)

Combined 15.04 Mbps. All times in ms.

| Caller | FPS | Gap p95 | Max gap | Input median | Input p95 | Peak RTT | Mbps | L/R peaks | Distinct stereo samples |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 30 | 34.7 | 57 | 45 | 46.3 | 51.5 | 2.99 | 0.97/0.97 | 1069 |
| 2 | 30 | 34.7 | 50.8 | 44.8 | 47.6 | 59.3 | 2.6 | 0.97/0.97 | 1022 |
| 3 | 29.99 | 34.6 | 50.8 | 44.9 | 46.8 | 50.7 | 1.74 | 0.97/0.97 | 1200 |
| 4 | 29.99 | 34.3 | 50.8 | 44.9 | 47.4 | 51.5 | 1.21 | 0.97/0.97 | 1096 |
| 5 | 30 | 34.5 | 51.3 | 44.8 | 47.4 | 50.5 | 1.35 | 0.9205/0.97 | 1047 |
| 6 | 29.99 | 34.6 | 51.2 | 44.9 | 46.7 | 50.3 | 1.74 | 0.97/0.97 | 1193 |
| 7 | 30 | 34.6 | 51.3 | 44.9 | 47 | 52 | 1.87 | 0.97/0.97 | 1158 |
| 8 | 29.99 | 34.6 | 51.5 | 44.8 | 47.8 | 51.6 | 1.54 | 0.97/0.97 | 1200 |

## [120 s B](https://github.com/lowtolerance/TAF/actions/runs/52566651967/job/162647613941)

Combined 14.01 Mbps. All times in ms.

| Caller | FPS | Gap p95 | Max gap | Input median | Input p95 | Peak RTT | Mbps | L/R peaks | Distinct stereo samples |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 29.99 | 35.7 | 74.7 | 44.3 | 48.2 | 51.5 | 1.75 | 0.97/0.97 | 559 |
| 2 | 30.01 | 35.6 | 39.9 | 43.7 | 47.4 | 50.7 | 1.73 | 0.97/0.97 | 1200 |
| 3 | 30 | 35.8 | 52.1 | 43.8 | 47.5 | 51.1 | 1.57 | 0.97/0.97 | 1200 |
| 4 | 30.01 | 35.6 | 49 | 44.4 | 48.3 | 50.6 | 1.91 | 0.97/0.97 | 1198 |
| 5 | 30 | 35.4 | 51.5 | 44.1 | 48 | 51.3 | 1.86 | 0.97/0.97 | 1134 |
| 6 | 30 | 35.7 | 51 | 44.4 | 48.2 | 50.7 | 2.31 | 0.97/0.97 | 1082 |
| 7 | 30 | 35.7 | 53.1 | 44.2 | 47.9 | 51.2 | 1.69 | 0.97/0.97 | 1200 |
| 8 | 30 | 35.7 | 52.5 | 44.2 | 48.1 | 50.6 | 1.19 | 0.97/0.97 | 1073 |



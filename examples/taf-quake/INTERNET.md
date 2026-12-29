# TAF-Quake internet test, 2026-12-29

Windows passed both visible-frame tests. Linux passed once and failed the repeat. Both systems produced distinct left and right audio for every caller in the repeat. Neither test establishes a low-latency guarantee.

Each OS used one game runner and one separate Chrome runner with eight independent browser contexts for 90 seconds of simultaneous play. The public HTTPS/WSS path used a temporary Pinggy relay. Windows used WebSocket fallback on all pages. Both OSes used the fallback Web Audio mixer. Game data was LibreQuake Lite on lq_e0m1. This measures one shared internet route per group, not eight residential networks.

The browser counts distinct canvas updates at animation frames. Each caller must average 29.95–30.05 FPS with a p95 frame gap at most 50 ms and no gap above 100 ms. Run completion only confirms data collection. Input timing covers a scripted key press through server session enqueue to browser acknowledgment, excluding subsequent rendering. Media Mbps counts incoming audio and video payload only. Stereo checks sample both channels before output. The repeat also counts samples with a channel difference above 0.001 at 100 ms intervals. This does not establish continuous glitch-free audio.

In the Linux repeat, incoming video gaps reached 600 ms and acknowledgment times reached 5.94 seconds. Server logs on both systems show rejected writes before socket close during the full session, which includes startup and shutdown. The logs do not isolate their timing within the measurement window. The relay, network and hosts were not timed separately.

## [Windows first run](https://github.com/lowtolerance/TAF/actions/runs/52557240029/job/162614823670)

Combined media averaged approximately 15.51 Mbps. All times are in milliseconds. Each caller recorded 563 input acknowledgments.

| Caller | FPS | Gap p95 | Max gap | Input p50 | Input p95 | Max input | Mbps | L/R peaks | Different samples |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 30 | 35 | 55.5 | 144.7 | 171.5 | 209 | 1.9 | 0.97/0.97 | unmeasured |
| 2 | 29.99 | 35 | 52.1 | 144.2 | 167.6 | 199.3 | 1.65 | 0.97/0.97 | unmeasured |
| 3 | 30 | 35.1 | 52.8 | 146.2 | 167.8 | 192.2 | 1.61 | 0.97/0.97 | unmeasured |
| 4 | 30 | 35.1 | 52 | 143.5 | 169.2 | 203.9 | 2.29 | 0.97/0.97 | unmeasured |
| 5 | 29.99 | 35.1 | 51 | 144.5 | 170.4 | 209.2 | 1.87 | 0.97/0.97 | unmeasured |
| 6 | 30 | 35.4 | 51.5 | 145.8 | 167.1 | 195.1 | 2.49 | 0.97/0.97 | unmeasured |
| 7 | 30 | 35.4 | 52.4 | 148.7 | 169.2 | 205.7 | 1.78 | 0.9163/0.97 | unmeasured |
| 8 | 30 | 35.7 | 50.9 | 146.7 | 166.7 | 192.8 | 1.92 | 0.97/0.97 | unmeasured |

## [Linux first run](https://github.com/lowtolerance/TAF/actions/runs/52557240029/job/162614823033)

Combined media averaged approximately 17.75 Mbps. All times are in milliseconds. Each caller recorded 563 input acknowledgments.

| Caller | FPS | Gap p95 | Max gap | Input p50 | Input p95 | Max input | Mbps | L/R peaks | Different samples |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 29.99 | 35.2 | 50.5 | 102.9 | 138.7 | 173.2 | 2.24 | 0.97/0.97 | unmeasured |
| 2 | 30 | 35.7 | 52.6 | 102 | 135.4 | 160.5 | 2.43 | 0.97/0.97 | unmeasured |
| 3 | 30 | 35.7 | 53.7 | 96.4 | 131.9 | 173.4 | 1.65 | 0.97/0.97 | unmeasured |
| 4 | 29.99 | 35.6 | 51.9 | 102.3 | 136.3 | 174.1 | 2.33 | 0.97/0.97 | unmeasured |
| 5 | 29.99 | 35.5 | 51.2 | 102 | 132.6 | 173.3 | 2.77 | 0.97/0.97 | unmeasured |
| 6 | 29.99 | 35.5 | 51.4 | 104.9 | 142.8 | 173.9 | 1.76 | 0.8134/0.97 | unmeasured |
| 7 | 29.99 | 35.5 | 52.4 | 102.4 | 134.5 | 168.4 | 2.69 | 0.97/0.97 | unmeasured |
| 8 | 29.99 | 35.4 | 52.4 | 103.8 | 138.4 | 172.2 | 1.88 | 0.97/0.97 | unmeasured |

## [Windows repeat](https://github.com/lowtolerance/TAF/actions/runs/52558078501/job/162617753431)

Combined media averaged approximately 16.53 Mbps. All times are in milliseconds. Each caller recorded 563 input acknowledgments.

| Caller | FPS | Gap p95 | Max gap | Input p50 | Input p95 | Max input | Mbps | L/R peaks | Different samples |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 30 | 34.9 | 67.1 | 243.9 | 283.2 | 353 | 1.7 | 0.97/0.8797 | 761 |
| 2 | 30 | 34.8 | 84.2 | 235.4 | 274.3 | 343.8 | 1.53 | 0.97/0.97 | 898 |
| 3 | 30 | 35 | 83 | 242.3 | 272.8 | 351.4 | 1.52 | 0.97/0.97 | 895 |
| 4 | 30 | 35 | 82.2 | 243.3 | 272.3 | 362.7 | 1.85 | 0.97/0.97 | 884 |
| 5 | 30 | 34.9 | 83.7 | 237.6 | 279 | 342.9 | 2.08 | 0.9064/0.97 | 822 |
| 6 | 30 | 35.2 | 68.4 | 235 | 274.8 | 345.7 | 2.96 | 0.8923/0.97 | 893 |
| 7 | 30 | 35.2 | 84 | 242.6 | 271.1 | 350.6 | 1.99 | 0.97/0.97 | 859 |
| 8 | 30 | 35.6 | 85.4 | 234.9 | 275.4 | 345.5 | 2.9 | 0.97/0.97 | 828 |

## [Linux repeat](https://github.com/lowtolerance/TAF/actions/runs/52558078501/job/162617753737)

Combined media averaged approximately 18.03 Mbps. All times are in milliseconds. Each caller recorded 563 input acknowledgments.

| Caller | FPS | Gap p95 | Max gap | Input p50 | Input p95 | Max input | Mbps | L/R peaks | Different samples |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 29.7 | 50.1 | 516.8 | 165.1 | 3720 | 4583 | 1.99 | 0.97/0.97 | 217 |
| 2 | 30.24 | 49.9 | 565.2 | 160.6 | 2320 | 2673.3 | 2.88 | 0.97/0.97 | 779 |
| 3 | 29.88 | 50 | 566.7 | 165.1 | 1886.7 | 2449 | 2.15 | 0.97/0.97 | 779 |
| 4 | 29.71 | 50.1 | 552.2 | 161.1 | 4405.6 | 4944.7 | 2.18 | 0.97/0.97 | 617 |
| 5 | 30.09 | 49.6 | 549.9 | 163.7 | 2915.6 | 3875.4 | 1.68 | 0.97/0.97 | 653 |
| 6 | 29.44 | 51.6 | 566.4 | 161.6 | 4890 | 5937.2 | 2.99 | 0.97/0.97 | 781 |
| 7 | 30.3 | 49.9 | 583.3 | 163.1 | 1905.8 | 2247.2 | 2.07 | 0.97/0.97 | 819 |
| 8 | 29.84 | 49.6 | 551.6 | 162.4 | 3491.7 | 4279.9 | 2.09 | 0.97/0.97 | 818 |



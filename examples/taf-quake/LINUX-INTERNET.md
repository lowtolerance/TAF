# Linux internet stall investigation

Four independent Linux runner pairs each used eight Chrome 158 contexts on one client machine, a separate Ubuntu game host, and an HTTPS/WSS Pinggy relay for 90 seconds. Same map, stereo, lossless indexed video and scripted input as [the initial tests](INTERNET.md). The diagnostics change benchmark traffic only. Media Mbps excludes probe traffic, transport overhead and bytes arriving after the window.

| Browser log | FPS range | Longest frame production gap (ms) | Longest incoming video gap (ms) | Longest visible gap (ms) | Combined Mbps | Callers passing timing |
|---|---:|---:|---:|---:|---:|---:|
| [1A](https://github.com/lowtolerance/TAF/actions/runs/52561236640/job/162628725226) | 30–30 | 41 | 174 | 102.4 | 21.09 | 5/8 |
| [1B](https://github.com/lowtolerance/TAF/actions/runs/52561236640/job/162628725777) | 29.98–30 | 45 | 132 | 102.8 | 16.71 | 7/8 |
| [2A](https://github.com/lowtolerance/TAF/actions/runs/52561930239/job/162631121201) | 29.44–29.46 | 47 | 783 | 766 | 19.30 | 0/8 |
| [2B](https://github.com/lowtolerance/TAF/actions/runs/52561930239/job/162631120543) | 29.99–30 | 41 | 127 | 99.6 | 18.28 | 8/8 |

Only 2B passed the full timing gate. All 32 caller sessions showed distinct left and right samples. Workflow success indicates successful data collection. Apply the 29.95–30.05 FPS, p95 gap ≤50 ms and maximum gap ≤100 ms requirements to every caller.

## Severe incident in 2A

- The eight worst input acknowledgments were for presses sent at 88.33–88.49 seconds, taking 1.875–1.972 seconds. An independent authenticated HTTP GET on the same route at 87.946 seconds took 1.737 seconds against a median near 133 ms. In 2B the slowest such GET took 183 ms.
- Server frame offers were at most 47 ms apart in reported intervals. No native frame shedding was reported. Browser animation callbacks stayed within 39 ms while incoming video stopped for up to 783 ms. Visible frame gaps reached 766 ms.
- Variation from host enqueue to browser acknowledgment was 1,790–1,833 ms per caller, versus 199–482 ms in the other direction. Subtracting the minimum from the maximum cancels a constant clock offset. The values include scheduling and clock drift. They are not absolute one-way delays or key-to-photon measurements.
- Every caller sent 563 probes. Only 553–555 replies per caller were observed by collection time, so late probes can bias latencies downward. Reported intervals showed zero media rejections and zero sampled WebSocket buffered bytes before frame writes. Full sessions still logged rejected writes before close. Unobserved tails, startup, teardown and buffers below the application remain outside the interval evidence.

The simultaneous slowdown on a separate request implicates a common delivery path. A single SSH tunnel carried all eight sessions. A relay queue, TCP retransmission, shared host networking and the route between machines remain possible. This setup cannot attribute the stall to Linux or a specific provider. The most useful comparison is the same workload over direct TLS between isolated hosts, with no shared reverse tunnel. Adding a fixed playout delay to hide the worst stall would severely increase input latency.


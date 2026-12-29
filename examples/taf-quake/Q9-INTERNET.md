# Q9 direct internet test — 2026-12-29

[90-second measurement](https://github.com/lowtolerance/TAF/actions/runs/52601355782)

The isolated Linux VPS hosted a temporary board and LibreQuake Lite. One
standard Ubuntu runner hosted eight independent Chrome 158 processes. Each
created a fresh account and launched through the real board. The board database
confirmed eight unique game starts. All eight were playing simultaneously.
The test used a direct authenticated WireGuard peer connection with local TCP
forwarding at each endpoint. STUN and GitHub metadata assisted setup only.
The VPS peer recorded a renewed handshake during play. No gameplay relay,
production listener, firewall change or persistent network configuration.
Earlier setup attempts without gameplay are excluded.

Test-only changes selected fixed loopback ports, provided a login prompt list,
and acknowledged each tagged input after posting it to the host session.
The endpoints and test workflow were removed. This tests one internet route,
not eight different ISPs. The game and codecs were unchanged.

| Caller | Visible FPS | Gap p95 ms | Max gap ms | Input RTT median ms | RTT p95 ms | RTT max ms | Media Mbps | Distinct stereo checks |
|---|---|---|---|---|---|---|---|---|
| 1 | 30 | 35.8 | 52.3 | 65.1 | 68.7 | 71.3 | 2.26 | 899 |
| 2 | 30 | 35.8 | 51.9 | 65.1 | 69.1 | 72.5 | 2.54 | 900 |
| 3 | 30 | 35.8 | 52.6 | 65.5 | 69.1 | 72.8 | 2.32 | 834 |
| 4 | 30 | 35.7 | 52.7 | 65.6 | 69.6 | 72.8 | 2.02 | 896 |
| 5 | 30 | 35.7 | 52.5 | 65.8 | 69.8 | 72.9 | 2.11 | 892 |
| 6 | 30 | 35.7 | 52 | 65.8 | 69.6 | 77.8 | 2.03 | 896 |
| 7 | 30 | 35.2 | 51.1 | 65.9 | 69.7 | 78 | 1.85 | 875 |
| 8 | 30 | 35.7 | 53 | 65.9 | 69.8 | 77.9 | 1.14 | 877 |

All callers displayed 2,700 distinct canvas updates with zero hidden samples.
Each acknowledged 563 of 563 tagged inputs. The next observed distinct frame
after acknowledgment occurred 82.2–84.6 ms from keypress at the median per
caller. It may not yet show the input's effect. RTT is browser to host queue
and back, not input-to-photon latency. Audio was verified at the browser mix.

Combined incoming media payload was about 16.27 Mbps before protocol overhead.
A separate lossless comparison matched 11,520,000 pixels and 132,300 stereo
pairs, saving 37.87% relative to legacy encoding on that capture. All 45 game
tests and both board door tests passed.

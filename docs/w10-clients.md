# W10 client and reference application checks

Start in a source checkout with the development dependencies installed. The first command links the optional kit to this checkout. The portable check also runs in `npm run check:w10`.

```sh
npm run kit:setup
node --expose-gc --test scripts/check-w10-clients.mjs
node --test scripts/check-w10-clients-pty.mjs scripts/check-openssh.mjs scripts/check-clients.js test/kit/*.test.js test/reference/*.test.js test/jsx/locale.test.js test/dev/locales.test.js
```

The last command is for a Linux shell with OpenSSH, `ssh-keygen` and Python 3.11 or 3.12 on PATH. The PTY test reports skips when a client is unavailable. Python 3.13 removed `telnetlib`. Check the skip count before recording a pass. The separate Catalog check requires OpenSSH. The servers listen on ephemeral ports on 127.0.0.1. The SSH checks pin temporary keys, ignore user configuration and disable the agent. Plaintext Telnet is confined to the local fixture.

## Client observations

A Linux x86-64 run used Node 24.24.0, OpenSSH 10.0p2, Python 3.12.16 and headless xterm 6.0.0. The portable matrix and the four external resize sessions passed. Each resize session visited 40×14, 80×25, 132×43, 160×50 and 240×80, then returned to 40×14.

| Path | What the check verifies |
| --- | --- |
| Linux OpenSSH | The system client reads a PTY, receives a window change signal, sends new dimensions and exits cleanly. Both `ansi` and `xterm-256color` are tested. |
| TCP Telnet | Python's independent Telnet client negotiates the same terminal types and sends window sizes via NAWS. The harness supplies the negotiation callback and keyboard input. |
| Liner Notes over both connections | At every size, compare the visible terminal glyphs and active caret with the application frame. Check editor focus, open Proof, ensure modal scope excludes the editor, return to editing and insert into the draft. The classic profile reserves the bottom-right cell. |
| In-memory clients | Compare logical cells, styles, caret and semantic snapshots for equivalent input on cells, UTF-8, CP437 and both plain byte profiles. Request a full text page with Ctrl+L. Check that draft text and escape sequences stay out of the plain stream. Reduced motion and plain mode provide a static baseline. |
| Cell pointers | Reject stale revisions, activate the current toolbar, isolate modal clicks and drag a divider at fixed viewport size wherever the paired layout is available. The 40×14 workspace has one pane. |
| Kit and examples | Exercise keyboard-only menu, tree, split and document controls. Keep a selected tree node across all five sizes. Test Spanish, expanded pseudolocale and English fallback labels, CP437 round trips, local date and time formatting and modal announcements. English remains the default for kit hints. The focused suites also exercise pointer activation, wheel scrolling, rejected links, inert markup, Catalog, Workbench and Reader. |

## Reader sample

The kit `createReader` fixture has 100,000 source blocks. The three-post Reader starter uses a separate, smaller fixture. A literal search finds a match in block `line-99900`. The check serializes the source bookmark to JSON, jumps away, restores it and checks the same logical offset after reflow. The match moves from a continuation row at 40 columns to the first row at 80. Both the screen and the document description contain only the requested page.

A single portable run on the shared Linux host took 330.31 ms to load the fixture and 8.26 ms to find the late match. Heap usage rose by 19,823,176 bytes and resident memory by 50,929,664 bytes across loading, with explicit garbage collection before each sample. These are process deltas. The reader keeps the source and its index in memory. Only page layout and output are viewport bounded.

| Viewport | CP437 draw (ms) | UTF-8 draw (ms) |
| --- | ---: | ---: |
| 40×14 | 8.91 | 2.08 |
| 80×25 | 3.18 | 2.29 |
| 132×43 | 3.66 | 1.69 |
| 160×50 | 4.18 | 2.46 |
| 240×80 | 13.84 | 14.39 |

Each number times one view draw, with CP437 first and no warmup. The script prints raw diagnostics on each run. Use repeated runs on dedicated hardware for performance decisions.

## Remaining review

These checks use scripted keys and pointer reports. Physical keyboard, touch, screen-reader announcements, Windows client behavior, SyncTERM and native terminal rendering still need independent review. Record terminal version, configuration, encoding, actual negotiated size and any rejected sizes on the hardware. The selection assertions cover tree and record identity. The workspace editor test covers insertion position and undo history. See the [combined workload](w10-workload.md) for multi-caller animation and audio checks.

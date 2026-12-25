# TAF: 2027 architecture and roadmap (proposal)

Status: draft for review, not an implementation commitment. Existing 1.x release plans remain authoritative. Reconcile this proposal with active branches and existing roadmap before scheduling work.

## Vision
What would textmode computing look like if it had never stopped evolving? TAF is an MIT-licensed general-purpose application platform, equally suited to a hex editor, shell, spreadsheet, adventure or action game. Target desktop-class application functionality and SNES-class gameplay complexity in 2.0, not SNES pixel fidelity. Preserve classic terminal access and progressive enhancement. Keep core small; optional packages own domain-specific features.

## Developer experience
The aspirational JSX entry point is:
```jsx
await run(() => <Text>Hello, world!</Text>);
```
Provide reactive state, predictable lifecycles, composable application components, layout, focus, hooks and explicit escape hatches. Declarative UI, imperative graphics and embedded terminal streams must coexist. Avoid reconciling a component tree for every simulation tick. These examples are proposed, not current APIs.

## Core architecture
- Session/runtime: separate application lifetime from connections; cancellation, resource budgets, reconnect, isolated caller state, explicit capabilities and host services.
- UI: responsive split/dock/floating panels, virtualized lists/tables, rich editing, selection, undo, clipboard, accessibility, themes, pointer capture, drag, touch and keyboard navigation.
- Graphics: native glyph surfaces alongside optional subcell raster targets; stable z-order, clipping, transforms, offscreen buffers, alpha and blend modes (normal, additive, multiply, screen, overlay, difference); primitives, paths, solid/gradient/pattern/glyph/procedural brushes. Define glyph coverage, color space, premultiplication and quantization contracts. Preserve native text. Bound effects and dirty regions; avoid whole-screen redraws for local effects.
- Timing: independent simulation and presentation rates, fixed-step simulation support, monotonic clocks, backpressure, bounded work, animation and optional capability-aware audio.
- Interoperability: manifests, deep links, typed intents, resource handles and notifications. OSC 8 for supported external links, keyboard fallback, internal routing via a proposed taf URI scheme. Host chooses full screen, panel or PiP. Authenticate and authorize each destination; never execute commands from untrusted links.
- Domain packages: game scenes, sprites, tilemaps, cameras, collision, physics, entities, dialogue, inventory, cutscenes, deterministic world simulation and persistence. Application-specific data models remain outside core.

## Transport and presentation
Separate carrier, session, logical channels and presentation codec. Preserve local terminal, memory, SSH, Telnet and WebSocket compatibility. Optional middleware for metrics, recording, fault injection, throttling and compression. Do not invent cryptography; use authenticated secure carriers. Telnet/serial are not secure by default.
- Reliable ordered channels for commands, chat, transactions, assets and shell bytes; replaceable frames only when self-contained or based on acknowledged state. Sequence, acknowledge and resynchronize deltas; bound queues and prioritize input.
- ANSI is universal fallback; structured cells, raster regions and eventually scene commands are negotiated alternatives. Capability changes require full resync.
- WebTransport/QUIC independent streams and datagrams, WebRTC where useful, Unix sockets/named pipes, serial/USB CDC, BLE and MQTT adapters are optional experiments, not interchangeable guarantees.
- Reconnect across devices with authenticated session binding; multi-view access, input ownership and spectator authorization. Never bypass DCC's 120-second spectator delay via alternate transports.
- Native terminal can cache assets and compose locally; server remains authoritative for gameplay and permissions. Version protocols and enforce message size, resource quotas and untrusted content boundaries.

## Release sequence
### 1.x — foundation
Finish current stability work, capability negotiation, backpressure, lifecycle and compatibility. Do not divert frozen releases or production. Establish baselines and inventory existing APIs before changing them.

### 2.0 — desktop-class applications and SNES-class gameplay
Deliver core composability, reactive state, layered graphics, alpha/blend modes, z-order, brushes/primitives, clipping/transforms, offscreen surfaces, input capabilities, audio interfaces, structured cells, transport middleware, reconnectable sessions and routing/intents. Deliver optional game libraries for 2D worlds and deterministic simulation. Keep native text and terminal stream embedding first-class.
Acceptance: small polished reference hex editor (virtualized large files, synchronized hex/text, selection and undo), shell (PTY, resize, scrollback, raw input and isolation), spreadsheet/database view, and four original games exercising action adventure, platforming, RPG and scrolling shooter. Demonstrate app/game embedding without bespoke host integration. Proposed performance targets: fixed 60 Hz simulation where appropriate, up to 60 FPS web, 20–30 FPS modern terminal where bandwidth permits, local input-to-display p95 under 50 ms on declared hardware. Classic ANSI adapts; no universal frame-rate guarantee. Keyboard-only fallback for terminals without key-up or simultaneous keys.

### 2.1 — effects and enhanced transport
Advanced filters, masks, lighting, particles, procedural brushes, audio playback/mixing, WebTransport and native graphics protocol experiments, cached assets and independent channels. Qualify recovery from dropped frames, asset invalidation, negotiated fallback and bounded CPU/memory/bandwidth.

### 2.2 — creative ecosystem and distributed/embedded targets
TAF Creative Engine and Studio: original modern textmode equivalent of SCI, with scene/sprite editors, asset pipeline, scripting, dialogue, playtest and portable packages. Keep SCI/AGI compatibility engines independent; reuse only general graphics primitives. Authoring must work without AI; optional AI is bounded and nonessential. Publish an original flagship adventure. Explore multi-device sessions, peer-to-peer, serial and microcontroller thin clients; a native embedded runtime is separate feasibility work, not Node running unchanged on an MCU.

### 3.0 — 3D textmode
Optional raycasting and software triangle rasterization, depth, camera, geometry, lighting and scene commands; reuse 2D compositor. Benchmark terminal bandwidth and CPU before expanding. DCC may offer alternate presentation of the same authoritative world; Nightline may embed 3D scenes without changing its identity.

## Independent ecosystem projects
Nightline (community), DCC (multiplayer game), TAF-SCI/AGI (compatibility), TAF Creative Engine (original games), TAF Studio (application/game authoring), TAF Terminal (reference client), TAF Embedded (resource-constrained clients/runtime). TAF Terminal should be standards-compatible first: CP437/ANSI, Unicode, truecolor, OSC 8, Sixel with independent scaling including native pixel mapping, large grids, keyboard/mouse/touch/gamepad, optional audio and negotiated cached graphics surfaces. Explore 1/6 scaling as a client feature with explicit semantics, not a standard Sixel guarantee. Do not require the native client for ordinary TAF apps. TAFOS is not a required product.

## Qualification and governance
Before each release: reconcile active PRs and dependency graph; document public contracts, migrations and compatibility; run Windows/Linux CI on supported Node versions, physical terminal checks when available, visual parity and reduced-motion/accessibility checks, deterministic replay, network fault tests, bounded queues, security review and 200-caller mixed workload/extended soak where applicable. Record p50/p95/p99 latency, CPU, memory growth, bytes/sec and hardware/network conditions. Test disconnect/resume, permissions, malformed input and asset limits. Publish measured results rather than claiming targets achieved. Preserve rollback, user data and production isolation. No implementation, deployment or release authorization is implied by this document.

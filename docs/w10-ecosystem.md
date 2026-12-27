# W10 client compatibility audit

27 December 2026 · TAF 1.6 · Public repositories and bundled examples

[Terminal negotiation](client-negotiation.md) belongs at the physical connection. Pass effective display facts through embedded boundaries. Keep simulation, browser delivery, service permissions and raw traffic separate. The priority is to replace color-based keyboard switches in the game hosts, followed by graphics selection and vendored launcher updates. This is a source audit. No downstream package, door or installation changed.

## W10.9 adoption in TAF

The following changes apply to the SDK and applications in this repository.
The standalone repositories below still need their own SDK upgrades and tests.

| Boundary | Effective behavior |
| --- | --- |
| Terminal startup | Studio, start/run, SQLite, Office, Bitmap, Signal Atlas (both versions), Checklist, Logbook and TinyCode use openLocalSession. Detection is opt-in. Explicit mouse choices take precedence. Office requires a separate --clipboard grant for OSC 52. |
| Every runApp view | ui.capabilities exposes an immutable snapshot on each read, including current size, frame budget, link pressure, encoding, color, pointer, drag, key phases and scoped audio. Nested apps do not inherit audio services. No terminal identity or probe replies cross this boundary. |
| Reader, Catalog and Workbench | Honor plain output independently of app preferences. Reader and Catalog use the negotiated encoding to measure lines. The kit workspace already supplies the view encoding to DocumentView. |
| Studio | Inspection and report wrapping follow the display encoding. Trusted live previews receive only encoding, color, click/drag limits and a frame ceiling sampled at launch. The cell writer still adapts independently. Recorded preview profiles remain selectable. Older peers may use the legacy preview path. |
| Night Harbor and Stepdeck | Show applicable keyboard and seek instructions. Skip muted or blocked Stepdeck cues without stopping the sequencer. Other motion and fixed-step apps inherit the session scheduler. |

Run `node --test test/term/ecosystem.test.js test/term/adoption.test.js test/dev/embedded.test.js`.
The gallery plus seven additional entries exercise ANSI, modern and web captures.
SQLite runs only where Node exposes database authorization. These are headless
startup and cleanup checks. Physical client display and playback remain separate.

## Original bundled inventory

Source inventory at `7b631dd3814134a596499f5f88ad80b92198575e`. The gallery in `src/dev/project.js` lists 13 entries. Additional examples and package demos exercise separate paths. Physical client qualification remains separate.

| Host or application | Evidence and next step |
| --- | --- |
| Terminal launchers | `src/dev/cli.js` routes start, run, SQLite and terminal Studio through stdio. Signal Atlas (including JSX), Checklist, Logbook and TinyCode also construct sessions directly in `examples/run.js` and their own `run.js` files. Share detection at the transport boundary. Preserve explicit profile, plain and mouse choices. |
| Browser, embedded previews and Studio | `src/dev/worker.js` sends cells, enables pointers and sets key phases according to embedding. `examples/studio/preview.js` projects web, ANSI and modern captures. Keep the outer client separate from the simulated profile. Keep `src/dev/capture.js` and `src/dev/qualify.js` deterministic and probe-free. |
| Office | `examples/office/run.js` handles mouse overrides and writes OSC 52 on copy below 70,000 bytes. Require host permission for clipboard writes independently of discovery. Keep internal copy usable in Write, Grid, Deck and Base. |
| Text and interaction | `examples/catalog/app.jsx` and `examples/reader/app.js` measure UTF-8 explicitly. Test CP437 wrapping and focus after resize alongside Workbench, SQLite and the Spectator mail view. Exercise basic, Horizon, JSX, TSX and Reader starters via `src/dev/project.js`. |
| Graphics and motion | `examples/{animation,harbor,horizon,light-table,surface,tinycode}/` use the shared display path. Keep cell rendering and test reduced motion and 16-color fallback. `examples/components/cell-grid.jsx` and `examples/pulse-lab/src/app.js` pair keys with pointer actions. Pulse Lab also exercises the 20 Hz simulation. |
| Kit | `packages/kit/document.jsx` accepts CP437 or UTF-8 and defaults to UTF-8. Supply the effective encoding for wrapping. Check keyboard alternatives to menus, wheel and divider drag in the guide, post and workspace examples under `packages/kit/example/`. |
| Audio | Night Harbor and Stepdeck use optional audio services. `packages/audio/src/session.js` manages per-session grants, with local and browser paths in `local.js` and `remote.js`. Keep device selection and consent separate from client identity. `packages/audio/examples/soundcheck/app.jsx` has a silent clock for fallback tests. |

## Standalone applications and connectors

Source review of input, rendering and service boundaries. Each revision identifies the inspected snapshot. Adoption steps are pending downstream work.

| Repository and revision | Evidence | Finding and next test |
| --- | --- | --- |
| [DCC-BBS-Connectors #2 · f9b3f096](https://github.com/lowtolerance/DCC-BBS-Connectors/tree/f9b3f096fc69611abaaae8637004f55f0957de8f) | `terminal.js`, `board.js` | Board settings choose CP437 or UTF-8 and the vendored profile. Keep drop-file defaults and Telnet sizing. Only the byte endpoint could negotiate, subject to board policy. |
| [TAF-SCI #4 · b70dd5f9](https://github.com/lowtolerance/TAF-SCI/tree/b70dd5f987b119cbff441a000caba492984207f5) | `src/cli.js`, `src/taf/player.js` | Sixel, scale, blocks and EGA are switches. Gate pixels on a compatible output path and geometry. Keep cells and keyboard pointer emulation. Audio in #2 (`d46436d8`) is a separate line. |
| [Carrier #3 · 921c0609](https://github.com/lowtolerance/Carrier/tree/921c0609016af99343f600e09884b430abcac41a) | `src/cli.js`, `src/app.jsx` | The browser maps encoding to glyphs and a width profile. Pass a consistent hosted encoding and test mixed-width links and resize independently of browser network permissions. |
| [TAF-DOOM #3 · 0beefaf1](https://github.com/lowtolerance/TAF-DOOM/tree/0beefaf17c21326369b3f3f4eeaa1f370f86955a) | `src/host.js`, `src/door.js` | The host enables Kitty keys whenever the resolved color setting differs from 16, even if unspecified. Separate key events from color. Keep cell IPC and sound grants independent. `b0221873` uses the same host code as #3 but lacks its music channel. |
| [TAF-Retro #3 · 694e328e](https://github.com/lowtolerance/TAF-Retro/tree/694e328e3d938c157be699e21c1ceaafaabe2cc1) | `src/host.js`, `src/cli.js`, `src/door.js` | The CLI infers Kitty graphics from TERM in auto mode and the host switches keyboard mode by color. Gate each separately. Retain explicit graphics opt-in, RGB565 IPC and text fallback. |
| [TAF-Paint · 7b117229](https://github.com/lowtolerance/TAF-Paint/tree/7b117229af203e03ea60d5e44b6bb2a406dd7947) | `paint.js` | The canvas accepts a pointer or keys. Preserve export encoding independently of preview color and glyph support. |
| [TAF-Tracker · a259f5a8](https://github.com/lowtolerance/TAF-Tracker/tree/a259f5a8c4cf2cf6bd982c67312468885fedfad1) | `tracker.js`, `main.js` | Pointer input and local WAV playback are separate. Keep local player availability distinct from remote playback grants. |
| [TAF-Commander · afe30d23](https://github.com/lowtolerance/TAF-Commander/tree/afe30d23f9b458c7da8976a1b3b24f45890f7448) | `commander.js` | The UI accepts a pointer. File preview falls back to CP437 on decode errors. Keep file encodings independent from terminal encodings. |
| [TAF-IRC · 4501fe5f](https://github.com/lowtolerance/TAF-IRC/tree/4501fe5fe52f0b226add01d3882b4eb417e42855) | `irc.js` | Pointer navigation coexists with ASCII-only draft editing. UTF-8 output alone cannot enable Unicode editing. |
| [TAF-Reader · e55fda17](https://github.com/lowtolerance/TAF-Reader/tree/e55fda17950c02f8dd96e0de81871825d75c9143) | `reader.js` | The optional pointer depends on the input adapter. Test reflow at its 40-column layout floor and preserve key-only reading. |
| [TAF-Terminal · 175ae3bb](https://github.com/lowtolerance/TAF-Terminal/tree/175ae3bb1dbf76dc7cc47b821946d3cdd579b75c) | `connection.js`, `terminal.js` | The inner SSH/Telnet session advertises ANSI or xterm-256color and renders a virtual screen. Do not forward outer probes, replies or permissions to remote boards. |
| [TAF-Hex #1 · 1ddb8ff5](https://github.com/lowtolerance/TAF-Hex/tree/1ddb8ff50eeed2c875ff351fce3dc64079f080ee) | `hex.js` | Custom input can replace the pointer reader. Verify compact controls and preserve byte offsets across glyph profiles. |
| [TAF-Player · af831af3](https://github.com/lowtolerance/TAF-Player/tree/af831af37c11a76fabaaa5b632767b9caed88669) | `player.js`, `native.js` | The deck can use native playback or report a missing audio service. Expose backend availability independently of the display. |
| [Soundings · 7880585f](https://github.com/lowtolerance/Soundings/tree/7880585f19b65f1186fab2500a36e345702a4148) | `src/app.jsx`, `package.json` | JSX combines keys, pointer, drag, reduced motion and audio cues. Requalify the packaged SDK with silent, reduced-motion and keyboard-only profiles. |

DOOM and Retro also send device status queries for latency. Schedule discovery before their custom decoders take ownership of input. Test late replies and pasted input during handoff.

Paint, Tracker, Commander, IRC, Reader, Terminal, Hex and Player each import vendored stdio from `main.js`. Update and test these copies explicitly. Upgrading the framework alone will leave those standalone launchers unchanged.

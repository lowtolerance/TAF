# TAF-Craft · Sunspire

A first-person, single-caller sandbox on the experimental TAF-Voxel engine.
Use Node 24 at the root of the TAF checkout. The local game has no third-party
runtime dependencies.

```sh
npm run craft
npm run craft -- --tier indexed256
npm run craft -- --tier truecolor --seed 42
npm run craft -- --tier detect
```

The default local mode uses ANSI 16 colours and UTF-8 glyphs from the CP437
repertoire. Classic BBS transports use actual CP437 bytes. Detection is opt-in.
Only on a known compatible terminal, use `--tier kitty` or
`--tier sixel --cell 8x16` with the actual cell dimensions. For the TAF
development preview install dev dependencies and run `npm run craft:web`.
A cell-only preview remains in text tiers.

Walk to the golden outline, or start by pressing **F** to remove the glowing
crystal. **4** selects wood. **E** builds on the exposed stone. Look down and
jump to build steps. Changes stay in memory until you exit.

| Input | Action |
| --- | --- |
| W / S, A / D | Walk forward / back, strafe left / right |
| Arrow keys | Turn and look vertically |
| Space | Jump |
| F / E | Mine / place on the face under the reticle |
| 1–7 | Stone, earth, moss, wood, leaf, sand, crystal |
| T | Cycle tiers up to the active host grant |
| H | Pause for help or resume |
| Q / Escape | Exit |

**Hosting.** Pass the default export of app.js to runApp. A host with an
installed bitmap surface can pass `ui => craft(ui,{graphics:true})` to
enable the negotiated graphics path. Each call owns its own world, player
and buffers. Input uses the TAF reader and simulation clock. On byte links a
tap moves for up to three ticks with a capped repeat tail. Phase-aware clients
can combine held actions. Physics runs at 30 Hz, with at most 15 scheduled
frames per second before transport constraints. The clock pauses at rest.
Minimum grid 32×10, recommended 80×25. The bitmap HUD is part of the image.

See [the engine guide](../../docs/voxel.md) in the checkout. This experiment
does not install a Nightline application, host a multiplayer server, persist
worlds or implement inventory and recipes.

```sh
node --test test/voxel-world.test.js test/voxel-motion.test.js test/voxel-viewport.test.js test/craft.test.js
```

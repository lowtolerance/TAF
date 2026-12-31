# TAF 1.7 integration R4

R4 carries the Game Studio comparison view, bounded viewport reuse and inventory rollback checks into earlier 1.7 examples. ANSI 16 is the baseline. A host can withdraw graphics at any time.

## Compare the same moment

Try an 80×25 window in Studio. The web preview needs a measured pixel region to show all four views together.

| Example | Keys | What to check |
| --- | --- | --- |
| [Scene Workshop](studio.md#scene-workshop) | A for all views, P for pixels, L for light, brackets for shot, U to undo | Every pane uses one scene, camera and light. Toggle help without rendering the scene again. |
| [Star Ferry](../examples/star-ferry/app.js) | C to compare, WASD to sail, V for pilot | The same trip, cargo, tick and destination appear in each pane. |
| [Night Watch](../examples/night-watch/app.js) | C to compare, WASD to move, X to whistle, I for intel | Each input advances at most one turn. Watch the guards and key as the grid changes. |

Press the comparison key again to return. Narrow windows fall back to a single view. Resizing and losing a grant preserve the underlying session. Plain readers retain their text path. Full-screen terminal image protocols do not place pixels alongside other panes.

In a custom view, call `tierGrid(ui.capabilities,{x:0,y:1,w:cols,h:rows-3,minWidth:30,minHeight:9})` from `@lowtolerance/taf/ui/tier-grid` when there are at least three rows. The result is an array of equally sized `{tier,x,y,w,h}` rectangles with one heading row above each. Draw a single view when it returns an empty array. Recompute on each redraw and keep input and simulation outside the pane loop. A grant for pixels on a 256-color host still excludes truecolor text.

The workshop retains only visible panes for one caller. It reuses the static skyline across edits. Camera moves reuse the scene. A change in size or tier replaces the viewport. Toggling a legend reuses the projection. The editor retains at most 40 undo steps.

## Terrain and inventory

The optional [voxel engine](voxel.md) and [Sunspire example](../examples/craft/README.md) build on [Craft V8](https://github.com/lowtolerance/TAF/commit/90204c46fdf12712583a72c2e5d2bd491c70d438). Run `npm run craft` for the classic terminal. The smaller `@lowtolerance/taf/voxel/world` entry still works independently. Import `@lowtolerance/taf/voxel` for the renderer, movement, daylight and wildlife.

Sunspire reuses terrain samples for a stationary camera. Each frame still recomputes the sky, fog, peers, occlusion, creatures and HUD. A turn, movement, nearby edit, missed revision or changed reader forces a new trace. A single distant edit can reuse a frame only when it falls outside the camera volume and its shadow margin. Reuse is optional for other voxel callers.

Use one authoritative room per world. A recipe stages costs and rewards together. It publishes the new profile after the store accepts it. A failed profile, block or revision write leaves the previous commit intact. The room rejects stale sessions. Materials cap at 999 each and rations at 99. The example uses its own stack and survival rules without adding an inventory dependency to the engine.

## Reproduce

Use Node 24 or newer in a disposable checkout. Run `npm ci --ignore-scripts` and `npm run pretest`.

- `npm run check:r4` covers all four tiers, frame and palette assertions, plain output, key sequences, live withdrawal, shadows, moving peers, reconnects and injected SQLite failures.
- `npm run bench:r4` compares fresh and reused projections. The first JSON record checks every Workshop frame and semantic label before timing four passes per mode. Counts are per pass. Times include in-memory capture.
- The second record compares terrain and composed frames before timing a 24-frame route per tier. It alternates execution order and reports median and p95 times for render, projection, cell copy and HUD. It excludes simulation, validation, hashing and transport. Cache bytes count retained typed arrays per viewport. An idle camera benefits more than a moving one.
- `npm run check:package` installs the packed module locally and exercises the Craft board and both voxel entry points.

These checks measure software output and local work. Review artwork, motion and readability separately on target displays. The benchmarks do not measure network latency or terminal refresh.

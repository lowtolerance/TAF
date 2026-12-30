# Skyglass scene documents

The [TAF Game](game.md) Studio editor uses a versioned JSON document.
It holds the map, spawns, clips, warden behavior, particles, mixer and
simulated connection settings. Runtime positions, collected shards, input,
cursor selection and undo history belong to the session.

## Open a local project

From a TAF checkout, run `npm run game-studio` for an in-memory session.
Use **S** to checkpoint the scene and **L** to restore that checkpoint.
**Q** exits. Pass file paths explicitly to keep work across sessions.

```sh
npm run game-studio -- --out skyglass.json
npm run game-studio -- --load skyglass.json --out daybreak.json
```

Press **S** in each session to create the named file. Choose a new name
in an existing directory. A second save to the same file fails and leaves
the first export intact. The input must be a regular UTF-8 JSON file up
to 256 KiB. The launcher rejects symbolic links at the file name.
Pass `--profile ansi` for CP437 or `--profile modern` for UTF-8. Use
`--mouse sgr`, `--mouse legacy` or `--mouse none` to override mouse
reporting. Use `--plain` for the text description.

## Make an edit

```js
import {createEditor,writeProject} from '@lowtolerance/taf/game/studio'

const editor = createEditor()
editor.paint(5,4,'*')
editor.paint(15,4,'O')
editor.pixel('ship',0,9,4,'e')
editor.edit(draft => {
  draft.entities[0].shape = 'circle'
  draft.entities[0].radius = 0.35
  draft.network.lag = 5
  draft.sprites.ship.period = 3
})
const json = writeProject(editor.project)
editor.undo()
editor.redo()
```

Each call that changes the document returns true. A no-op returns false
and keeps the redo history. An edit callback receives a mutable draft.
Finish work synchronously. A thrown error, a nested edit or an invalid
result leaves the document and its history unchanged. Group a brush
stroke or several dependent changes into one edit to undo them together.
The editor retains up to 64 changes. A new change after undo starts a
new branch and drops the abandoned redo steps.

## Import without losing work

Use `readProject(input)` to validate a JSON string or plain data and get
a deeply frozen copy. `starterProject()` returns a fresh example.
Pass either result to `createEditor(project)`. To apply an incoming scene
to an existing session, remember the revision **before** starting the read.

```js
async function reloadFile(editor, simulation, file) {
  const expected = editor.revision
  const text = await file.text()
  if (editor.load(text, expected)) simulation.reload(editor.project)
}
```

A revision conflict throws before replacing the document. Keep the local
draft available and let the user compare it with the incoming file.
Every accepted change, undo and redo increments the revision. Passing
no expected revision allows replacement of the current document.
Undo can restore the previous scene after a successful load. Apply its
new snapshot to the [simulation](game-studio-sim.md) too.

The loader accepts up to 256 KiB of JSON text and rejects unsupported
versions and unknown fields. The editor performs no file I/O, executes
no project scripts and loads no external assets.

## Version 1

Coordinates and frame indices start at zero. Each project has one scene
named with 1–32 printable ASCII characters, including at least one
non-space character.

| Field | Rules |
| --- | --- |
| Tiles | Nine rows of 16 symbols. A dot is clear sky, `#` marks solid terrain, `*` is a shard and `O` is the only exit. Painting a gate moves it and clears the old cell. |
| Entities | Pilot, wing and warden, in that order. Use distinct integer spawn cells clear of solids. Speed ranges from 1 to 6 tiles per second. Set a circle radius or box half extent from 0.15 to 0.45 tiles. |
| Sprites | Ship, kite and wisp. Each clip has 1–6 frames, held for 1–12 ticks each. Each frame has eight rows of ten pixels. A dot is transparent. Lowercase hexadecimal digits select ANSI colors, including opaque black at zero. |
| Behavior | A selector or sequence with 1–6 ordered nodes chosen from `near`, `seek`, `patrol` and `idle`. The detection range is 1–16 tiles. |
| Particles | Count 0–8, life 1–24 ticks and one opaque color. |
| Mixer | Master, engine, pickup and impact volumes in integer percentages. |
| Network | Enable or disable the wing pilot. Set lag to 0–12 ticks and loss to 0–100 percent. |

The editor enforces structure. It allows unfinished maps, including
unreachable exits, so the path preview can help diagnose blocked routes.

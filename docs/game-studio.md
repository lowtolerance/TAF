# Game Studio • experimental 1.7

Build and debug **Skyglass**, a small flying game with an editable 16 × 9
map. The pilot collects shards and flies through the gate. A simulated
second pilot follows on a delayed link, and a warden patrols the ruins.
The [editor](game-studio-project.md) and [simulation](game-studio-sim.md)
are available separately through `@lowtolerance/taf/game/studio`.

## Start

* In TAF Studio’s bundled gallery, press **D** for the full editor. **Q**
  returns. To inspect the app itself, select Game Studio with **G** or
  open `/studio/project/game-studio/preview` on the local Studio server.
  Use **I** to send keys and **F8** to release them. The enclosing
  simulator displays cells. Open the standalone page for pixel comparison.
* Run `npm run game-studio` in a terminal. Use `-- --profile ansi` for
  CP437, `-- --mouse sgr` for pointer input or `-- --plain` for descriptions.
  Start at 80 × 25 or larger for an inspector dock. The compact view fits
  40 × 14. Press **Tab** for the next tool or click a tab.
* For a loopback preview use `npm run game-studio:web`. For the standalone
  editor run `npm run audio:setup` once, then `npm run export:game-studio`.
  Open the printed HTML file in a browser with JavaScript. The project,
  art and audio engine run locally. A script-blocked preview contains a
  guided tour with captured ANSI frames and no live editing.

## Test flight

Press **G** to fly the recorded route on the current map. It resets the
flight and sends real pilot inputs. The starter reaches the gate on tick
66. An edit can put an obstacle in its path. Press **P** to pause or resume.
While flying in Scene, arrows take the controls. **R** resets the flight
without discarding project edits.

**N** pauses and steps one tick. **B** goes back, **F** replays one recorded
input. There are 180 ticks of history. A new step branches from the
current tick. A document change clears this debug history. **U** and **Y**
undo and redo project edits independently of the flight timeline.

**T** cycles the available tiers from ANSI 16 up to the client's limit.
**V** on a pixel-capable web page compares ANSI 16, indexed 256, truecolor
and RGB565 graphics simultaneously. Every quadrant reads one frozen
simulation frame. Choose a quadrant header to expand it. Changing the
display costs no game ticks. **?** shows help.

## Edit while playing

| Key | Tool | Try it |
| --- | --- | --- |
| 1 | Scene | Pause, pick an actor with Z, aim with the arrows and use X to place it. C changes its costume, plus and minus change speed. You can also drag an actor. |
| 2 | Tiles | Z cycles between island, shard, eraser and gate. X paints, C erases. Click or drag a straight line. One stroke creates one undo entry. |
| 3 | Sprite | Edit a 10 × 8 frame. Arrows move the brush. Z cycles 16 inks and transparency. X paints. D duplicates, Delete removes and C advances. Plus and minus change ticks per frame. |
| 4 | Body | Z selects an actor, X changes box or circle, plus and minus adjust the half extent or radius. C steps the pilot to the right. Read position, velocity and contacts in the inspector. |
| 5 | Routes | X switches between the mesh and the warden's path, Z adds collision shapes. Plus and minus adjust the detection range. |
| 6 | Brain | C changes selector or sequence. Z selects a child, X changes its action or condition. D adds a node, Delete cuts one and plus or minus reorders it. Watch the active node while playing. |
| 7 | FX | Adjust particles per event with plus or minus. Up and down change lifetime, Z changes the color, X thrusts the pilot. |
| 8 | Mix | Z selects master, engine, pickup or impact. Adjust gain with plus or minus, C mutes and restores, X auditions on an audio-enabled host. The master test uses the pickup cue. |
| 9 | Peers | X enables the wing. Left and right tune input latency, up and down tune packet loss. Watch sent, delivered, queued and dropped counts. |
| 0 | Stats | Inspect update and artwork time, draw frequency, dropped simulation steps, contacts, particles and sound events. Arrow inputs advance a paused pilot one tick. |
| A | Assets | Choose a sprite or sound with arrows and open its editor with X. |

The browser **Export** button saves a JSON scene, and **Open** reloads a
selected JSON scene into the running editor. **S** saves a checkpoint
and uses an available export grant. **L** restores the checkpoint. For
terminal file options see [local project files](game-studio-project.md).
An invalid document or an import that races another edit leaves the live
scene intact. Load a valid project or undo an edit to replace authored
data without restarting the clock. A new or obstructed spawn can reposition
a body. Changes to peer settings clear the simulated input queue.

## Scope and checks

The editor targets the Skyglass schema with three actor slots and a
one-level behavior tree. Use the standalone [Physics Lab](physics.md)
for rigid-body solver inspection. The peer simulator models a delayed
second pilot in-process. For separate connections use [multiplayer](game-multiplayer.md).
The profiler measures local simulation updates and art construction over
the last 60 samples. It excludes the terminal encoder, transport and final
screen refresh. Reduced motion freezes environmental and sprite animation
and suppresses particle trails while retaining gameplay.

Run `npm run check:game-studio` to simulate the winning route, rewind and
replay it, apply edits and compare host-independent state and frame digests.
Run `npm run check:game` for the editor, rendering and integration tests.

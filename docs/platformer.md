# Platformer movement

Use `@lowtolerance/taf/platformer` for a tile-based runner. It needs no renderer, browser, clock or Rapier installation. [Lantern Run](../examples/lantern-run/app.js) uses the same controller for live play, route search and replay.

## Start on a ledge

```js
import {createPlatformer} from '@lowtolerance/taf/platformer';

const map = [
  '          ',
  '      === ',
  '          ',
  '####  ####',
];
const hero = createPlatformer({
  tile: (column, row) => map[row]?.[column],
  x: 16, y: 34,
  abilities: {dash: true},
  tuning: {bufferTicks: 4},
});

hero.step({right: true, jump: true});
hero.step({right: true, jump: true});
hero.step({right: true}); // Releasing Jump early shortens the arc.
```

Coordinates start at the top left of the player's box, with Y increasing downward. The default box is 10×14 pixels. Here its feet start at Y 48 on the fourth row of 16-pixel tiles. `#` or `1` blocks all sides. `=` or `2` supports descending feet. All other values are empty. The lookup can receive negative coordinates. Return a solid tile beyond the edges for a closed room, or leave the edge open and check for a fall in your game.

## Connect input

Call `hero.step(input)` once per simulation tick. Keep rendering separate. Supply the held booleans `left`, `right`, `jump`, `dash` and `down`. Missing controls count as released. For terminals that send taps, keep each direction active for a few ticks and send a release between jumps. See the [fixed-step loop](fixed-step.md).

- **Jump** starts on a fresh press. A short grace period after leaving an edge is called coyote time. The jump buffer remembers a press shortly before landing.
- **Down + Jump** drops through the current one-way platform. A solid tile under either foot prevents the drop.
- **Wall kick** slows a fall when pressing toward the wall. Jump pushes off it and briefly locks the horizontal velocity.
- **Double jump** gives one extra jump before landing. A ground jump or wall kick takes precedence.
- **Dash** moves in the facing direction with gravity suspended. A wall stops it immediately. An airborne dash recharges on landing, and every dash has a cooldown.

Dash, wall kick and double jump start disabled. Unlock one with `hero.setAbilities({wallKick: true})`. Set it to `false` to disable it again. The other flags keep their values.

The returned `hero.state` contains position, velocity, contact flags, timers and abilities. Read `hero.events` after each step to drive effects. Events include `jump`, `doubleJump`, `wallKick`, `dash`, `drop`, `land` and `ceiling`.

## Tune the movement

The defaults assume 60 updates per second. Velocity is in pixels per tick. Acceleration, friction and gravity change velocity each tick. Pass only the settings you want to change in `tuning`.

| Settings | Defaults | Effect |
| --- | --- | --- |
| `speed`, `acceleration`, `friction` | 2.5, 0.5, 0.5 | Run speed, steering and braking |
| `gravity`, `fallSpeed` | 0.4, 8 | Downward acceleration and maximum descent speed |
| `jumpSpeed`, `jumpCut` | 6.5, 3 | Takeoff speed and upward speed limit on early release |
| `coyoteTicks`, `bufferTicks` | 5, 6 | Late jump and early press windows |
| `dashSpeed`, `dashTicks`, `dashCooldown` | 7, 8, 12 | Speed, duration and wait after a dash |
| `wallSpeed`, `kickSpeed`, `kickTicks` | 1.5, 3.5, 6 | Slide limit, horizontal kick and steering lock |
| `corner` | 3 | Maximum sideways nudge in pixels to clear a ceiling edge. Use zero to disable |

A full jump rises 49.6 pixels and lands on a level floor after 32 ticks. Motion checks every crossed tile boundary horizontally, then vertically. The box can span up to 64 tiles per axis. Pixel tuning values are limited to 256 tile widths to bound the work per tick.

## Resume and replay

`hero.snapshot()` returns a frozen, JSON-safe state. Restore it with `hero.restore(saved)` on a controller with the same map, box and settings. For a changing map, restore the corresponding terrain first. Keep the map version, objective, seed and any game state outside the controller with your save. Replay the same inputs and ability changes at the same ticks. `hero.reset()` returns to the starting position and original abilities.

For level tests, return a new controller from the level's `create` function, give each move a name, input and hold duration, and define your own goal and failure conditions. A successful route can then be checked from the original spawn.

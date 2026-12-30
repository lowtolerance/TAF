# Find and replay a route

Use `@lowtolerance/taf/levels` to check whether a sequence of real inputs can finish a level. A solved route has already reached the goal twice, once during search and again from a fresh spawn. An unresolved search leaves the question open.

## Try Lantern Run

In [Lantern Run](../examples/lantern-run/app.js), press **V** to find a route and watch the same controller play it. Press **R** to reset. Use the arrows, **Z** and **X** to move, jump and dash yourself.

From the repository root, run this example with Node in module mode.

```js
import {solveLevel, replayRoute} from '@lowtolerance/taf/levels'
import {course} from './examples/lantern-run/app.js'

const result = solveLevel(course, {seed: 0, width: 12, maxTicks: 240, maxSteps: 12000})
if (result.status === 'solved') {
  const saved = JSON.stringify(result.route)
  const check = replayRoute(course, JSON.parse(saved))
  console.log(check.verified, check.tick)
} else {
  console.log('No route found after', result.simulated, 'simulated ticks')
}
```

Save the route as a regression fixture. After changing a jump or a platform, replay the fixture first. If it fails, search again to see whether a different route still works. A failed replay tells you which previously successful sequence broke.

## Connect your simulation

- Give the level a stable `id` of 1–128 characters. Change it when the meaning of saved moves or the starting rules changes.
- `create(seed)` returns an independent game with `state`, `step(input)`, `snapshot()` and `restore(snapshot)`. Use the same fixed tick, collision checks and action logic as gameplay. Set starting abilities explicitly. Keep the simulation independent of clocks, rendering and external side effects.
- A snapshot must preserve everything needed to resume, including held buttons, timers and any random generator state. The search reuses snapshots across branches. Keep them immutable. Implement `free()` if a game owns resources. Both search and replay call it on exit, including exceptions.
- Define 1–64 `moves`. Each has a unique `name` of 1–48 ASCII letters, digits, underscores or dashes, an `input` and a duration of 1–240 `ticks`. Each tick passes that input to `step`. Include moves that release buttons. For example, use `{name:'run', ticks:8, input:{right:true}}` to release Jump while moving right with the [platformer controller](platformer.md).
- `goal(state)` returns true on a win. The optional `failed(state)` takes precedence, even on the same tick. The last move ends as soon as the player wins.
- `key(state)` returns a string or number used to merge equivalent states. Include distinctions that affect future moves, such as whether a dash is available. A coarse key saves work but may discard the only winning route.
- Optional `score(state)` returns a finite number. Higher scores keep a state in contention. For equal scores the solver favors fewer ticks and then discovery order. The result need not be the shortest path.

## Set a search budget

| Option | Default | Range | Purpose |
| --- | ---: | ---: | --- |
| `seed` | 0 | 0–4,294,967,295 | Recreate the starting game |
| `maxTicks` | 600 | 1–4,096 | Longest candidate route in ticks |
| `maxSteps` | 30,000 | 1–1,000,000 | Total simulated ticks across all candidates |
| `width` | 32 | 1–256 | States retained after each round of moves |

All four options take integers. The reported `simulated` count covers search work. A successful search also performs one independent replay. Pass an optional `signal` to request cooperative cancellation. The search runs synchronously, so use a worker for large checks that would block the UI.

## Verify saved input

A version 1 route stores the level ID, seed, total ticks and ordered steps containing only `move` and `ticks`. Replay resolves each move against the current game's own bindings and advances from spawn without loading search snapshots. Up to 4,096 steps and 60,000 ticks are accepted. Invalid headers, unknown moves, excessive holds and inconsistent totals throw before the game starts.

`replayRoute` returns `{verified, tick}`. Verification requires reaching the goal on the exact final tick. A premature win, a failed state or a route ending short returns false. If a search candidate wins but fails its fresh replay, `solveLevel` throws. Check omitted snapshot state, mutable inputs and unseeded randomness before trusting the result.

Run `node --test test/levels.test.js` to check deterministic search, replay, budgets, cancellation, cleanup and the example course.

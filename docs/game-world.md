# Entities and systems

Use one world per independent simulation. Each caller can render the same game
state with a different palette, glyph set or camera. Run systems once per tick,
even when a caller skips a frame.

```js
import {createWorld} from '@lowtolerance/taf/game';

const world = createWorld();
const cart = world.spawn({position:{x:2,y:4}, velocity:{x:0,y:0}});
const lamp = world.spawn({sprite:'lantern'}, {parent:cart});

world.system('steer', (w, dx=0)=>{
  w.get(cart,'velocity').x = dx;
}, {priority:-10});

world.system('move', w=>{
  for (const id of w.query('position','velocity')) {
    const position = w.get(id,'position'), velocity = w.get(id,'velocity');
    position.x += velocity.x;
    position.y += velocity.y;
  }
});

world.step(1);
const saved = JSON.stringify(world.snapshot());
world.destroy(cart);
world.restore(JSON.parse(saved));
// The cart is at (3, 4) and world.parent(lamp) is cart again.
```

## Ownership and queries

- `spawn(components, {parent})` returns a positive numeric ID. The first ID is
  1. Destroyed IDs stay retired until you rewind or replace the world.
- `get(id, name)` returns a live component or `undefined`. Mutate positions in
  place. Use `set(id, name, value)` to add or replace a component.
  Both spawn and set copy their inputs. Component presence is independent
  of a value such as `false`, `0` or `null`.
- `has(id)` checks entity lifetime. `has(id, name)` checks membership.
  `remove(id, name)` and `destroy(id)` return whether anything was removed.
- `query(...names)` returns an ascending list of IDs matching **all** names
  when called. It starts with the smallest membership set. Omit the names
  to select all entities. Changes apply immediately, so recheck `has` if an
  earlier iteration could remove another match.
- `parent(id)` returns an ID or `null`. `children(id)` lists immediate children
  in ascending ID order. Use `reparent(id, parent)` to attach a subtree or
  `reparent(id, null)` to detach one. Cycles are rejected. Destroying an
  entity destroys its descendants. Systems decide how to apply transforms.

## Timing

Feed `world.step(input)` from the simulation update in a
[fixed-step view](fixed-step.md). The host owns time and input. Systems run
synchronously by ascending priority (default zero), then registration order.
Use the returned function to unregister a system. Registration changes take
effect on the next step. System names must be unique within a world.

`world.tick` counts completed steps and starts at zero. If a system throws,
the step stops and the counter stays unchanged. Earlier writes remain visible.
For recovery, restore a known good snapshot before retrying. Reentrant steps
are rejected. Keep host I/O and asynchronous work outside systems.

## Save and restore

Use `snapshot()` and `restore(save)` between steps. Version 1 stores the tick,
next ID and entity records with parent IDs and components. A restore validates
the complete hierarchy before replacing live data. It keeps the installed
systems. Reacquire component references afterwards. Install equivalent systems
in a fresh world before continuing a save. Store gameplay timers and random
generator state as components if a replay needs them.

Component and system names accept 1–64 ASCII letters, digits, underscores,
periods, colons, slashes or hyphens. Values are plain JSON data with finite
numbers and dense arrays. Each component can contain up to 65,536 values and
64 levels of nesting. Shared branches become independent copies.
`__proto__`, `prototype` and `constructor` are reserved at all levels of
component data. Keep runtime handles and callbacks in host-owned tables.
Validate game-specific rules and limit incoming save sizes in the host.

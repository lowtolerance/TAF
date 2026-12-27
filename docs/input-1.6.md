# Action input in TAF 1.6

Supply `actions` and `onAction` together on `runView`. Bind each command to
at least one keyboard alternative. Keep normal view navigation and Escape in
`onKey`. The existing input reader, focus route and widget handlers run first.
An unhandled mapped key reaches `onAction` instead of the root `onKey`.

```js
import {createElement as h,runView} from '@lowtolerance/taf';

export default function steering(ui) {
  let x=8;
  return runView(ui,()=>h('text',{},'Position '+x),{
    actions:{left:['left','a'],right:['right','d']},
    onAction({name,phase},ctx) {
      if (phase!=='release' && !ctx.simulation.enqueue(name)) ctx.exit('input busy');
    },
    simulation:{tickRate:20,update(dt,tick,actions) {
      for (const action of actions) x+=action==='left' ? -1 : 1;
    }},
    onKey({key},ctx) { if (key.name==='escape') ctx.exit(); },
  });
}
```

Use at most 128 distinct bindings. Use lowercase ASCII key names such as
`left`, `enter`, `space` or a single printable ASCII character such as `a`.
Action names follow the [simulation token rules](fixed-step.md). The map
is copied when the view starts. Ctrl, Alt and modified navigation stay on
the keyboard route.

- **Tap** (`tap`) is one discrete command. ANSI/CP437, UTF-8 terminals,
  plain mode, touch shortcut buttons, recorded key steps and ordinary
  virtual keys use taps. Repeats remain separate taps. Byte clients never
  infer releases or acquire held state. The existing Escape decoding
  timeout and `tickMs` idle waits are independent of action state.
- **Press and release** (`press`, `release`) require a cell host with
  physical key events. Read `ctx.actions.held(name)` for simultaneous
  actions. Duplicate presses and overlapping aliases count as one action
  until the last binding is released. A quick press can end before a tick,
  so enqueue its initial command when every edge matters.
- **Cancellation** clears held state without inventing key releases.
  Blur, focus changes, modal changes, resize, child ownership and view
  teardown clear holds. Call `ctx.actions.clear()` when changing game modes.
  Previously enqueued commands remain in the simulation queue.

## Cell hosts

Only enable `new TerminalSession(transport,{keyPhases:true})` when the
cell host handles key-up and loss of focus. The web preview does so for
action views. Echo the displayed frame's `actionRevision` in each key
event with `phase:'press'` or `phase:'release'` and the original key.
Send `{name:'cancel',phase:'cancel',actionRevision}` on blur. Missing,
stale and ungranted reports are ignored. Without an advertised revision,
send ordinary keys. The browser reserves Shift+Esc to leave the terminal.
Studio retains F8 for the host and forwards ordinary Esc in Live mode.

Pointer and touch input keep the single primary capture and existing
pointer revision. A cancelled drag cannot become a click. Pair a gesture
with a keyboard command, as in Pulse Lab's arrow and B controls.

Run `node --test test/action-map.test.js` to exercise byte and cell profiles,
real loopback preview messages, simultaneous actions, stale events and handoff.

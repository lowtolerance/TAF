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

- **Tap** (`tap`) is one discrete command. ANSI/CP437, ordinary UTF-8 terminals,
  plain mode, touch shortcut buttons, recorded key steps and ordinary
  virtual keys use taps. Repeats remain separate taps. TAF never infers releases from silence. The existing Escape decoding
  timeout and `tickMs` idle waits are independent of action state.
- **Press and release** (`press`, `release`) require a cell host with
  physical key events or a negotiated keyboard on a UTF-8 byte session. Read `ctx.actions.held(name)` for simultaneous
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

By default, pointer and touch input keep the single primary capture and existing
pointer revision. A cancelled drag cannot become a click. Pair a gesture
with a keyboard command, as in Pulse Lab's arrow and B controls.

Run `node --test test/action-map.test.js` to exercise byte and cell profiles,
real loopback preview messages, simultaneous actions, stale events and handoff.

## Advanced byte input

Call [detectClient](client-negotiation.md) before opening the session. The host grants
`keyboard`, `mouse` and `pixelMouse` independently under `allow`. The terminal CLI
opts in with `--detect`. Explicit CLI mouse settings retain cell coordinates.
Ordinary hosts send no additional queries without opt-in.

An affirmative Kitty keyboard reply and resettable focus reporting enable
the built-in UTF-8 action path. Only a view with an action map pushes Kitty
flags 31 and enables focus reporting. Leaving that owner pops the keyboard
mode and restores focus reporting. CSI-u and navigation reports support
simultaneous presses, release and focus cancellation. Repeat reports are
suppressed. Unrecognized private key codes are ignored. The existing
`keyPhases` session option is still for cell hosts. Custom decoders remain
responsible for their own input modes.

For pixel mouse input the host must allow both mouse and pixelMouse.
TAF requires SGR, resettable mode 1016 and measured cell dimensions.
Coordinates are one-based pixels on the wire and zero-based cell positions
in the existing pointer API. Drag capture, wheel, modifiers and stale-layout
checks still apply. Cell size is fixed at session creation. Renegotiate on
reconnect after a font change or keep cell reporting for mutable fonts.

Plain, CP437 and unconfirmed terminals retain discrete input. CTerm physical
key reports are a separate protocol and are not enabled by this path.

With all five Kitty flags active, key presses expose shift, alt, ctrl, super,
hyper, meta, capsLock and numLock when active. Modified shortcuts stay out
of action bindings except for lock state. The primary character remains
in ch for character keys. shiftedKey and baseKey carry alternate characters.
A bound base-layout key takes precedence for actions. Editors insert the
associated printable Unicode string (text) in one edit, including composition
reports with key code zero. Reports are bounded to 512 bytes. Control text,
invalid scalars and unsupported private keys are discarded.

## Optional browser inputs

[Touch controls](touch.md) and [controller bindings](editing.md#game-controllers)
share the physical action reader. Two-finger canvas contacts are a separate
opt-in for apps that own their own hit testing. [MIDI](midi.md) delivers
device events through a separately granted service. None of these changes
enables new escape sequences on a traditional terminal.

# MIDI input

An application can use a MIDI controller alongside its usual keyboard commands.
The host owns permission and device lifetimes. The app receives an optional
`MidiInput` from `@lowtolerance/taf/midi` in `ui.services.midi`. No synth,
audio permission, serial port or terminal extension is required.

## Export a page

Export `midi = true` from the app entry module and run
[`taf build --web`](web.md). The page offers **Enable MIDI**. Only that
button asks the browser for access. Opening the page, playing sound and typing
into the app do not prompt. Use **Stop MIDI** to release the inputs.

This example counts presses from either a controller or the keyboard.
The keyboard still works if the service is absent, permission is denied,
the visitor unplugs a device or the browser lacks Web MIDI.

```js
export const midi = true

export default async function app(ui) {
  let hits = 0
  const off = ui.services.midi?.subscribe(event => {
    if (event.type === 'noteon') hits++
  })
  try {
    for (;;) {
      ui.screen.clear()
      ui.screen.put(0, 0, 'Hits ' + hits + '   Space +1   Esc exit')
      ui.flush()
      const key = await ui.key(100)
      if (key?.name === 'escape') return
      if (key?.ch === ' ') hits++
    }
  } finally {
    off?.()
  }
}
```

For a custom page, create a backend with `createPageMidi({signal})` from
`@lowtolerance/taf/web/midi`. Pass `backend.service` as the app's `midi`
service. Disable the control when `backend.supported` is false. Call
`await backend.start(event)` immediately inside a dedicated trusted click
or keydown handler. It requires current browser user activation and a visible
document. Use a secure origin and allow MIDI in the embedding page's policy.
A denied or unsuccessful request returns false and the visitor can retry.

`backend.running` indicates active access. `backend.service.connected` indicates
at least one open input. Plugging in a device while access is active attaches
it automatically. Blur and hiding the document release sounding notes and
suppress input until focus and visibility return. Page exit or `backend.stop()`
detaches the devices. Restarting requires another gesture. Abort the supplied
signal or call `backend.close()` to end the session permanently.

## Handle events

`subscribe(listener)` returns an unsubscribe function. Each event is immutable
and carries a numeric `port` scoped to this session. Use `port`, `channel` and
`note` together to identify a sounding note. Channels run from 1 to 16.

| Event type | Fields in addition to port |
| --- | --- |
| `connect`, `disconnect` | None |
| `noteon`, `noteoff` | `channel`, `note` and `velocity`, with note and velocity from 0 to 127 |
| `control` | `channel`, `control` and `value`, with controller and value from 0 to 127 |
| `pitchbend` | `channel` and signed `value` from −8192 to 8191, centered at 0 |

Read `service.notes` for an immutable snapshot, including a `sustained` flag.
A note-on with zero velocity releases its key. Sustain (controller 64 at 64
or above) defers note-off until pedal release. Retriggering ends the previous
note first. All Notes Off (123) respects sustain. All Sound Off (120) ends
the channel immediately. Reset All Controllers (121) clears sustain.
Disconnect releases the affected port's notes before its disconnect event.

The service does not expose device names, identifiers, system-exclusive data,
MIDI outputs or raw packets. The browser requests `sysex: false`. The input
path ignores unsupported and malformed messages.

## Attach a host input

A trusted host can route a physical or virtual input to one caller after
obtaining consent. Create a separate host per session and retain the port
outside application code.

```js
import {createMidiInput} from '@lowtolerance/taf/midi'

const host = createMidiInput({signal: session.signal})
const port = host.connect()
try {
  // The adapter supplies one complete three-byte channel message per call.
  const unsubscribe = adapter.listen(port.receive, port.disconnect)
  try {
    await runApp(session, app, {midi: host.service})
  } finally {
    unsubscribe()
  }
} finally {
  host.close()
}
```

Call `host.release()` when suspending input. Disconnect a lost source with
`port.disconnect()` and use a fresh port on reconnect. Give the app only the
read-only service. Continue to use the session's existing terminal reader for
keyboard input.

## Check the integration

Run `node --test test/services/midi.test.js test/services/page-midi.test.js`
for the host and simulated browser adapters. In a checkout, run
`node scripts/check-midi.mjs DIRECTORY` with `playwright-core` installed in
`DIRECTORY`. Set `TAF_CHROMIUM` to a Chromium executable if needed. The check
builds two disposable pages and uses real browser gestures with simulated
devices and permission responses. Physical controllers need separate checks.

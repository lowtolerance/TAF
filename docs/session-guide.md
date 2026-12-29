# Running a TAF session

A **transport** carries input and output for one caller. A **session** owns the
screen, keyboard queue and connection lifetime. An **app** gets a view of that
session for as long as it runs. You can swap a test transport for SSH without
changing the app.

Use this guide when you want to [host an app](#connect-a-caller),
[draw directly](#draw-a-screen) or [run a legacy door](#hand-the-connection-to-a-door-or-file-transfer).
If you're building a user interface, the [widget guide](widgets.md) covers
layout, focus and keyboard handling.

## Run Signal Atlas in memory

Run `npm run demo` from the TAF checkout. Tune a station with the arrow keys.
Press **Enter** to open the receiver, then **Enter** again to bookmark the
station or **Esc** to go back. Press **Q** from the list to quit.

Watch who receives each key in [Signal Atlas](../examples/signal-atlas.js).
Only one app reads input at a time.

```mermaid
sequenceDiagram
    participant H as Host
    participant S as Session
    participant A as Station list
    participant R as Receiver
    H->>A: Start Signal Atlas
    S->>A: Enter on Low tide
    A->>R: Open with ui.push
    S->>R: Enter to save
    R-->>A: Return true
    A->>S: Redraw with a bookmark
    S->>A: Q
    A-->>H: Return saved station 0
```

To repeat that interaction without a terminal, save this as `atlas-test.mjs`
in the checkout root and run `node atlas-test.mjs`.

```js
import { TerminalSession } from '@lowtolerance/taf/session'
import { runApp } from '@lowtolerance/taf/runtime'
import { MemoryTransport } from '@lowtolerance/taf/transport/memory'
import { atlas } from './examples/signal-atlas.js'

const transport = new MemoryTransport({ cells: true })
const session = new TerminalSession(transport)
try {
  const result = runApp(session, atlas)
  transport.send({ name: 'enter' })
  transport.send({ name: 'enter' })
  transport.send({ name: 'char', ch: 'q' })
  console.log(await result)             // [ 0 ]
  console.log(transport.take().length)  // 3
} finally {
  session.close()
}
```

The result contains the first station's zero-based index. The three frames
show the list, the receiver and the updated list. Try sending
`{ name: 'down' }` before the first Enter. You'll get `[ 1 ]` and four frames.
Bookmarks last for one run.

`take()` empties the output queue and signals that a full queue can accept
more frames. It holds 16 writes by default. For longer tests, consume output
as you go or use [record and replay](sdk.md#record-and-replay).

### What happens when a child app opens

- An app is an async function receiving `ui`. Draw into `ui.screen`, then call
  `ui.flush()`. Read `ui.cols` and `ui.rows` on each redraw so a resize takes effect.
- Await `ui.key()` for the next event. A timed read such as `await ui.key(250)`
  returns `null` on timeout. A disconnect rejects a pending read with `Disconnected`.
- Finish the read before calling `await ui.push(child, childServices)`.
  The parent waits while the child handles input. The child receives only the
  services you pass explicitly. Its return value becomes the result of `push`.
- Redraw the parent on return. TAF restores the saved grid and cursor if the
  size still matches. After a resize the parent starts with a cleared grid.
- Pass `ui.signal` to background work and release resources in `finally`. The
  view expires when the app finishes. The host can run another app on a
  connected session or close it.

## Connect a caller

Start the session **before the first asynchronous wait** in the connection
callback so it catches buffered typing. For SSH and Telnet, `openRemoteSession`
handles [terminal discovery](client-negotiation.md) before constructing the
session. Pass `{ detect: false }` as the second argument to skip probing.
WebSocket and local transports use `TerminalSession` directly.

Here's the host callback for the same sample. Your host supplies the listener,
credentials, access checks, connection limits and any TLS configuration.
Run only trusted code. Each app runs with the Node process's permissions.

```js
import { openRemoteSession } from '@lowtolerance/taf/term/client'
import { TerminalSession, Disconnected } from '@lowtolerance/taf/session'
import { runApp } from '@lowtolerance/taf/runtime'
import { atlas } from './examples/signal-atlas.js'

export async function connected(transport) {
  const session = ['ssh', 'telnet'].includes(transport.kind) && !transport.cells
    ? await openRemoteSession(transport)
    : new TerminalSession(transport)
  try {
    await runApp(session, atlas)
  } catch (error) {
    if (!(error instanceof Disconnected)) {
      console.error('Signal Atlas failed', error.name)
    }
  } finally {
    session.close()
  }
}
```

The network adapters close the affected connection if the callback rejects.
Import the adapter you need from the subpath under `@lowtolerance/taf/transport/`.

| Subpath | Where to call it | Host responsibilities |
| --- | --- | --- |
| `stdio` | Pass `stdioTransport()` to `connected` in an interactive terminal. | Own the input and output streams. Provide explicit `caps` for redirected streams. |
| `ssh` | Call `sshTransport(socket, { Server, hostKeys, authenticate }, connected)` for each accepted TCP socket. | Supply the `ssh2` server constructor, host keys and login policy. The adapter permits one interactive shell and rejects command execution. |
| `telnet` | Call `telnetTransport(socket, {}, connected)` for each accepted TLS socket. | Handle caller authentication. Plain TCP requires `allowPlaintext: true` and a trusted link. For a custom parser the same module exports `TelnetParser` and `escapeIAC`. |
| `web` | Call `attachWebTransport({ WebSocketServer, server, verifyClient }, connected)` once. | Supply the `ws` constructor and HTTP(S) server. Check origin and access at upgrade. Coordinate upgrades on a shared server. The default path is `/ws`. |

### SSH login

Use [`authorizePublicKey`](ssh.md) alone for key-only access. Supplying
`authenticate` as well gives callers an alternative login method.
`authenticate` receives `method`, `username`, `remote`, an abort `signal` and,
for password login, `password`. A keyboard-interactive request carries no
password. Deny access unless your policy explicitly accepts the request.
Returning `true` or `{ allow: true, principal }` from `authenticate` grants
access. The latter passes the host identity to `connected` as its second
argument. Treat terminal and environment hints only as display preferences.

### WebSocket messages

Use HTTPS outside loopback. Send JSON text for input. The server sends
terminal output as binary UTF-8 frames. A host that enables negotiated
[client effects](client-negotiation.md) can also send effect messages as text.

| Client message | Purpose |
| --- | --- |
| `{"t":"hello","cols":80,"rows":25}` | Set the initial grid. The session starts with defaults if the greeting times out. |
| `{"t":"r","cols":100,"rows":30}` | Resize the grid after startup. |
| `{"t":"d","d":"q"}` | Type the letter **q**. |

Enable `allowEvents` only when the host validates custom `x` payloads.
The remote address defaults to the socket peer. If you supply
`resolvePeer(request)`, verify the proxy before trusting forwarded headers.

### Custom transports and slow connections

A local transport supplies `cols`, `rows`, `write`, `close` and event subscriptions
for `resize`, `drain` and `close`. Validate remote input before forwarding it.

| Transport | Input | Output |
| --- | --- | --- |
| Byte | Emit `data` and supply `caps` for the caller's encoding. | Encoded changes since the last screen update. |
| Cell | Set `cells: true` and emit normalized `key` events. | A detached snapshot of the entire grid and cursor on each flush. |

A `false` return from `write` means **accepted, now wait**. Sending that frame
again would duplicate it. On `drain`, TAF sends waiting controls in order,
then resumes a transfer or draws the latest screen. A five-second stall
disconnects that caller.

| Resource | Limit or default |
| --- | --- |
| Session dimensions | 1–300 columns and 1–120 rows. The WebSocket adapter enforces a 20×10 minimum. |
| Input queue | 1,024 events by default. Set `maxKeys` per session. |
| Network adapters | 4 KiB of early input, 64 KiB per input chunk or message, 2 MiB per terminal write |
| Setup | WebSocket greeting and Telnet negotiation each allow at most 2 seconds. SSH defaults to 15 seconds through shell startup. |
| Queued control output | 256 items and 64 KiB total. Overflow closes the session. |

Use `session.control(bytes)` for a trusted, already encoded command such as a
bell. Cell sessions and active transfers ignore it. The host can inspect
`session.queue` for typeahead or use `session.post(event)` for validated local
notifications. Posting during a transfer has no effect.

## Choose what a caller can open

A host checks identity and permissions before starting an app. Decide which operation the caller needs.

- **Visit a screen.** Register a [named destination](deep-links.md) for a menu item or browser link. Keep a separate history for each caller and check permission again on Back and Forward.
- **Ask an app for a result.** An [intent](intents.md) is a request that names the receiving app and an action. A menu could ask an approved reader to display a document and then return focus to the menu. A [document handoff](exchanges.md) gives the reader temporary access to the selection without putting its contents in a URL.
- **Remember a choice.** Scope [settings and storage](foundations.md) to the app and caller. Dispose of those services when the app finishes.

### Installing and updating apps

The operator compares [registry snapshots](registry.md) and reviews the [package plan](package-cli.md#plan-a-change-before-approving-it) before installation. The [caller catalog](catalog.md) shows apps available to that person. The host checks [authorization](security.md) at launch, even if the app was visible a moment ago.

For a running system, decide when new sessions get an update and how to handle existing sessions. The [live update guide](live.md) covers checkpoints, version changes and rollback.

## Draw a screen

Inside an app, `ui.flush()` handles rendering and encoding. To use the renderer
on its own, create a `Screen` per display. Coordinates start at zero. This
example draws a border and changes a single digit.

```js
import { Screen } from '@lowtolerance/taf/term/screen'
import { makeCaps } from '@lowtolerance/taf/term/caps'

const caps = makeCaps('ansi')
const screen = new Screen(80, 25)
screen.box(1, 1, 78, 23, { fg: 11 }, { kind: 'double' })
screen.center(12, 'Station 01', { fg: 14 })
const first = caps.encode(screen.render(caps))
const unchanged = caps.encode(screen.render(caps))
screen.center(12, 'Station 02', { fg: 14 })
const update = caps.encode(screen.render(caps))
console.log(first.length, unchanged.length, update.length)
```

On this profile the example produces **518, 0 and 28 bytes**. The renderer
remembers what it sent. The last update includes positioning and style
commands for the changed digit. Encode each result once with the same profile.
Call `screen.invalidate()` after switching profiles or interrupting the display
so the next render repaints it.

- `makeCaps()` defaults to `ansi` for 16 colors and CP437. The `modern` and
  `web` profiles use UTF-8 and truecolor. An unknown profile throws `RangeError`.
  For a remote TERM or TTYPE hint, use `capsForTerm(term, env)` with that
  caller's environment.
- The `term/painter`, `term/width` and `term/cp437` modules help with styled
  text, column measurements and encoding. Use `term/ansi` for trusted ANSI
  artwork and SAUCE metadata. Check artwork dimensions and file size first.
- Display caller text as literal printable characters. If you support color
  codes, use `term/mci` with `{ mode: 'colors', ansi: false }` and omit template
  callbacks. Reserve full markup and injected values for trusted system text.

## Read a stream of keys

A session already decodes input. When writing a standalone reader, use
`parseKeys` from `term/input` for complete strings. On a stream, an arrow key
can arrive in two packets. Use one decoder per connection.

```js
import { createKeyDecoder } from '@lowtolerance/taf/term/decoder'

const decoder = createKeyDecoder(key => console.log(key.name), { encoding: 'utf8' })
decoder.write('\x1b[')
decoder.write('A\r')
decoder.write('\n')
decoder.reset()
```

This prints `up` and `enter` once each. Stick to either bytes or text for a
stream. The decoder waits up to 50 ms by default to distinguish a lone
Escape from a sequence. Incomplete or oversized sequences can produce
`unknown`. Reset on teardown and before switching to byte transfers to
discard partial input and cancel the timer.

For a legacy host input policy, pass a `createDecoder(emit, options)` factory
to `TerminalSession`. It receives the encoding and clock and returns `write`
and `reset` methods. Session mouse reporting on byte transports requires the
built-in decoder.

## Hand the connection to a door or file transfer

A **door** is an external program that temporarily takes over the terminal.
The host grants it exclusive use of a byte connection. Finish pending reads
before starting, then await the operation before reading or opening a child
again. Keep the underlying socket and transfer methods in the host.

| Host method | Use it for | What happens to bytes |
| --- | --- | --- |
| `session.raw` | A legacy door expecting CP437 | Enter becomes CR, including CR LF and CR NUL split across packets. DEL becomes BS unless you choose `backspace: 'del'`. Supply CP437 output. TAF converts it for UTF-8 callers. |
| `session.binary` | File transfer over a byte-transparent connection | Payload bytes stay intact. Use SSH or confirm Telnet binary negotiation. Cell sessions, the browser text protocol and interactive stdio reject binary transfers. |

These host helpers expect your own `door.input(bytes)`, async iterable
`door.output(signal)` and file receiver. TAF handles the handoff, while your
receiver implements the file protocol.

```js
export async function runDoor(session, door) {
  await session.raw(async io => {
    const off = io.onData(bytes => door.input(bytes))
    try {
      for await (const chunk of door.output(io.signal)) {
        if (!io.write(chunk)) await io.drain()
      }
    } finally {
      off()
    }
  }, { backspace: 'bs' })
}

export async function receive(session, receiveFiles) {
  await session.binary(io => receiveFiles(io))
}
```

Register input synchronously, honor `io.signal` and finish the protocol before
returning. Each write accepts a `Uint8Array` up to 256 KiB. Await `io.drain()`
after a false return. The waiting queue holds up to 256 chunks and 256 KiB
total. Overflow or a five-second stall disconnects the caller. Only an explicit
host `observe(text)` option can mirror decoded raw output. Binary transfers
have no observer.

For an event-driven door, keep the handle from
`session.openRaw(onInput, options)`. It exposes `write`, `signal` and `close`.
Always `await handle.close()` on exit so pending output can drain. When the
writer is ready, closing restores text input synchronously. TAF discards
typeahead and partial key sequences, preserves resize notifications and
invalidates the screen. Redraw on the next flush.

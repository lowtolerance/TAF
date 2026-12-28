# Optional audio in TAF 1.4

The JSX controls ship with core. The player and decoders live in a separate, optional package, `@lowtolerance/taf-audio`. A keyboard-only app can run without the package, a sound device or a browser.

## Try Soundcheck

In the TAF checkout, run `npm ci` once. Soundcheck builds a four-channel MOD from short noise pulses. It needs no external media.

| Command | Output |
| --- | --- |
| `npm run soundcheck:web` | Open the loopback URL. Press **P** to run the tracker, then choose **Sound** to listen. |
| `npm run soundcheck` | Silent terminal with visible position and channel activity |
| `npm run soundcheck -- --plain` | Keyboard controls and text updates without ANSI redraws |
| `npm run soundcheck -- --audio` | Request this machine's speakers for a local interactive terminal |

**P** plays, pauses or resumes. **S** stops. **T** triggers a test effect. **M** toggles app mute. **+** and **−** adjust music level separately from effects. **Esc** exits. The buttons support Tab, arrow keys, Enter and pointer input. Use a 40×14 or larger terminal. The text view reports playback state and test count. Changing tracker rows stay out of live announcements.

## Give a component ownership of a cue

```jsx
import {
  AudioProvider, AudioControls, TrackerPosition, useCue, useState, runView
} from '@lowtolerance/taf'
import {readFileSync} from 'node:fs'

export const sounds = {
  intro: {module: readFileSync(new URL('./intro.tracker.json', import.meta.url)), loop: true}
}

function Deck() {
  const [state, setState] = useState('stopped')
  const cue = useCue('intro', {channel: 'music', state})
  return <column>
    <AudioControls id="deck" state={state} onChange={setState} autoFocus />
    <TrackerPosition position={cue?.position} fallback="No tracker position" />
    <status>{state}</status>
  </column>
}

export default function app(ui) {
  return runView(ui, () => <AudioProvider value={ui.services.audio}>
    <Deck />
  </AudioProvider>, {
    pointer: true,
    tickMs: 120,
    onKey({key}, {exit}) { if (key.name === 'escape') exit() }
  })
}
```

Use a project you own for `intro.tracker.json`. The file in this example is required by the application. Optional media can be omitted from the export when absent. Export plain descriptors to keep the app independent of the engine. The host also accepts a validated `defineBank(...)` result.

- `useAudio()` reads the nearest service and falls back to a silent service. `useCue` starts after a committed draw. Its first return can be undefined. Pause and resume keep the same cue. Stopping, replacing an asset or unmounting releases the owned handle.
- For a one-shot, mount `<AudioCue asset="hit" channel="effects" revision={hitCount} />` after the first hit. Change the revision to replay it. Ordinary redraws and reordering keyed components preserve the cue. The component occupies no terminal cells.
- `AudioControls` is controlled by the app. Its states are `stopped`, `playing` and `paused`. Localize the buttons with `labels={{play, pause, resume, stop}}`. Provide a formatter or a translated fallback to `TrackerPosition`.
- A tracker cue exposes `position` with zero-based order, pattern and row plus per-channel instrument hits. Read it during the view's normal redraw. Keep application timing independent of the audio device. See the [Soundcheck source](https://github.com/lowtolerance/TAF/blob/feature/taf-1.4-w7/packages/audio/examples/soundcheck/app.jsx) for an independent clock on silent terminals.

## Schedule a cue in 1.6

```js
const hit = ui.services.audio?.play('test', {delayMs:7})
// If the action is cancelled before playback
hit?.stop()
```

`delayMs` accepts a finite number from 0 to 1000, including fractions.
Zero or an omitted delay requests immediate playback. Invalid delays return
an inactive handle. A delayed voice reserves its normal slot immediately.
A stop, mute, revoked grant or disposal can cancel a pending effect. The
engine freezes a countdown on pause, reports zero elapsed seconds before
onset and withholds tracker position until the first sample is due.

`useCue('test', {delayMs:7})` and `<AudioCue asset="test" delayMs={7} />`
start their countdown after commit. Changing the delay replaces the owned
cue. A timeline mapping uses the marker's time. A [simulation cue](tick-audio.md)
uses its tick. For those mappings, `maxLateMs` is a separate late budget.

A core host adapter can declare `scheduled:true` to receive the remaining
`delayMs` and optional `maxLateMs` with `start`. It must support cancelling
a pending start through `stop`. Other adapters use a cancellable host timer
and may run late when the event loop is busy. The browser's four-effect
preview uses the local Web Audio clock. The optional engine targets the
nearest render frame on the worklet. Remote batches subtract known queue
time before sending a relative delay. Network transit, previously buffered
output and speaker latency still affect when a listener hears the sound.
Never advance the interaction from audio callbacks.

## Install the optional package

For local development, run `npm pack --ignore-scripts` in the TAF checkout and again in `packages/audio`. Install the two archives together in your app with `npm install --offline --ignore-scripts` followed by their paths. These are private development packages. Use the app's installed CLI.

```sh
npx --no-install taf dev src/app.jsx --audio --reader
npx --no-install taf start src/app.jsx
npx --no-install taf-audio info intro.tracker.json
npx --no-install taf-audio render intro.tracker.json excerpt.wav --seconds 5
```

`taf dev --audio` enables the app bank for one loopback preview. Without the flag, the existing four-effect Stepdeck preview remains available. A missing optional package, invalid bank, denied browser gesture or lost device leaves keyboard input available. A static import of a missing dependency inside the app itself would still fail during loading.

## Host responsibilities

Create a separate audio session for each caller and grant only approved IDs and channels. Keep asset choice, consent and volume changes under host policy. Keep the host's grant and disposal controls private. The app receives only the service.

- **Browser**. Each tab starts silent. The Sound button requires a user gesture. The preview serves declared files by ID only while the caller, app generation and consent number match. A separate request fetches each asset, with effects primed after consent and tracks loaded on demand. An authorized browser receives the actual asset bytes. Use content approved for distribution. Muting in the toolbar, hiding the page, reconnecting or restarting closes the device. Re-enabling can join a running loop at its current row. Old effects are discarded.
- **Local terminal**. Only request speakers with `taf start --audio` at the local machine. The CLI requires an interactive TTY and checks conventional SSH environment variables. Hosts must enforce locality themselves. Never grant a local speaker service to a remote application.
- **Traditional terminals**. SSH, Telnet, ANSI, CP437 and plain text need no client changes. Audio events and file bytes stay out of terminal output. Keep every essential cue visible or described. Plain CLI sessions are silent.
- **Lifetime**. Stop owned cues when leaving a view. Dispose the caller's service on cancellation, transfer or disconnect. Await `close()` on a local player. Pause or stop an app's cues before a nested visit when background playback is unwanted. Only explicitly granted services cross into a child.

See the [engine reference](https://github.com/lowtolerance/TAF/blob/feature/taf-1.4-w7/packages/audio/README.md) for supported files, host adapters and limits. Browser signal measurements and local PCM capture do not verify physical speakers.

## Negotiated media in 1.6

Use `taf studio --detect --syncterm-audio` on an interactive client. This asks
for playback only after a CTerm identification reply. Add `--syncterm-cache`
to allow persistent assets and tracker playback. Without that flag this path
allows inline WAV and synth only. Detection alone never requests sound.
The explicit, non-detecting mode below retains the original #70 cache defaults.

Use this sequence in the host connection callback. Import the modules before
accepting input. The initial [terminal handshake](client-negotiation.md) and
the following sound queries share the session's existing input reader.

```js
import {detectClient,capabilitiesFor} from '@lowtolerance/taf/term/client';
import {negotiateMedia} from '@lowtolerance/taf/term/media';
import {TerminalSession} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';

export async function connect(transport,app,policy,sounds) {
  let session, media;
  try {
    await detectClient(transport,{plain:policy.plain,allow:policy.displayGrants});
    session=new TerminalSession(transport,{plain:policy.plain});
    media=await negotiateMedia(session,{
      granted:policy.audio,consent:policy.playbackConsent,
      cacheConsent:policy.cacheConsent,sounds,graphics:'auto',
    });
    await runApp(session,app,{audio:media.audio});
  } finally {
    media?.dispose();
    if (session) session.close();
    else transport.close();
  }
}
```

`media.snapshot()` reports the host route, effective channels, mute state,
backpressure, cache permission and preferred graphics path. Graphics and sound
are independent. The [adaptive display](bitmap.md) still checks frame size
and writer readiness. Pass the optional `host` field with an approved
`createAudio` adapter, assets and channels for a local or browser backend.
It takes precedence and never starts terminal playback on failure. A host must
supply per-caller permission and playback consent for either route. Dispose on
withdrawal before opening another bank. A timeout applies per query round.
A positive report cannot establish audibility.

An app can use `capabilitiesFor(ui).audio.effects` and the corresponding
`music` and `ambience` fields. Only the supplied service is visible. An
ungranted child stays silent. Keep the visual and keyboard paths functional
through mute, pause, disconnect, denied consent and unsupported formats.

## Opt-in SyncTERM terminal playback (1.6)

On a SyncTERM connection with Audio APC support, run
`taf studio --profile ansi --syncterm-audio`. Open **6 Tools** and select
**Y Test audio**. A short 660 Hz tone should sound. “Sent” means the host
queued a command. Check actual audibility on the client. This checks the
Studio terminal itself. In a trusted project, press **L** for live audio.
The worker sends bounded descriptors from the project’s sounds export and
cue IDs to the host. It receives no terminal handle. Pausing or stepping
silences active voices. Restart a cue after resuming. Captures remain silent.
Older pinned SDKs can fall back to silent live preview.

Use `taf start app.js --profile ansi --syncterm-audio` with an ordinary
export such as `export const sounds = {ping:{synth:{wave:'sine',freq:880}}}`.
Play it through the usual effects channel. The flag explicitly grants this
session terminal playback. It cannot be combined with local speakers,
plain mode or web preview. No probing occurs by default.

A BBS host can import `createSyncTermAudio` from
`@lowtolerance/taf/transport/syncterm-audio`. Only use on an identified
SyncTERM connection. Before running the app, await
`createSyncTermAudio(session,{granted,consent,sounds})` with a host-approved
bank. Pass the returned service as `services.audio` and call its `dispose()`
in finally before closing the session. Dispose on consent withdrawal.
Reserve channels 2–5 and slots 242–245. Raw transfers stop playback.

A libsndfile feature reply identifies the audio protocol even when the
decoder is absent. PCM16 WAV requires a separate positive format reply
(CTerm 1.331+). The default timeout is 750 ms. No response means silence.
Only canonical mono/stereo PCM16 WAV files up to 8192 bytes at 8–48 kHz
use the cache by default. Sine, square and saw use native synthesis with rounded
frequency and combined envelope duration up to five seconds. Complex
modulation and envelope shape are omitted. Gain is limited to unity.
The host estimates completion from duration. Pause stops the cue.
Effects and ambience share four voices. New cues drop during backpressure.

### Native tracker playback

In the checkout, run `node src/dev/cli.js start packages/audio/examples/soundcheck/app.js --profile ansi --syncterm-audio`.
Press **P** to play the channel probe and **S** to stop. A normal tracker
cue uses `{module:bytes,loop:true}` and the music channel. Use binary MOD,
S3M or XM with a recognized signature up to 45,000 bytes. The terminal
needs a positive module report. TAF-Tracker JSON and streaming PCM are
unsupported. Reserve channel 0 exclusively for the app. One track owns
the FIFO. An idle report ends playback or restarts a loop. Repeats can
have a gap. Pause stops playback and a new play starts at the beginning.

**Cache consent.** Enabling this backend permits persistent storage in
SyncTERM’s cache for this BBS. Only supply assets approved for copying
to the caller’s device. The host can pass `cache:false` for inline WAV
and synth only. Queries list exact content-derived filenames. A matching
CTerm checksum avoids retransmission. Misses and stale entries are stored
on first playback. Storage is assumed after a successful write to the
transport and checked again on the next attachment. No other files are
listed or deleted. The per-bank budget is 16 files and 128 KiB before
base64 encoding. Large uploads can delay display on slow connections.
The default negotiation limit applies separately to features and listings.

See the [CTerm audio APC reference](https://syncterm.bbsdev.net/cterm.html).

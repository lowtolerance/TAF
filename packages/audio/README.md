# TAF audio

Optional playback for TAF 1.4. The engine is a separate private package with TAF as its only peer. See [the JSX guide](https://github.com/lowtolerance/TAF/blob/feature/taf-1.4-w7/docs/audio.md) for installation, caller consent and keyboard controls.

From the TAF checkout, use `npm run soundcheck:web` and choose **Sound** in the preview. Press **P** to start or pause the moving tracker display and **T** to test an effect. The [example](examples/soundcheck/app.jsx) builds its own four-channel noise probe. It contains no recorded music.

## Declare approved assets

```js
import {readFileSync} from 'node:fs'
import {defineBank} from '@lowtolerance/taf-audio'

const bank = defineBank({
  scene: {module: readFileSync('scene.tracker.json'), loop: true, fadeOut: .25},
  click: {synth: {wave: 'noise', decay: .04}, gain: .25},
  alert: {sample: readFileSync('alert.wav'), duck: .5}
})
console.log(bank.trackInfo('scene'))
```

Pass bytes from trusted, app-owned files. Bind the bank before accepting input. Reuse a prepared bank across visits and create a fresh player per session. Use `defineBank(entries, {onskip(id, error) { … }})` to omit unreadable optional entries. At least one valid entry must remain.

| Source | Supported input |
| --- | --- |
| `module` | TAF-Tracker projects, 31-sample MOD, PCM S3M and XM |
| `sample` | Mono or stereo WAV, or raw mono PCM with `raw: {rate, bits}` for unsigned 8-bit or signed little-endian 16-bit |
| `synth` | Sine, triangle, square, saw, noise and FM patches, layered patches and BASIC PLAY strings |
| `fm` | MUS, MIDI or SCI0 song bytes with a matching GENMIDI or SCI0 patch bank and 9 or 18 voices |

TAF-Tracker project bytes contain UTF-8 JSON with a tempo of 60–240 BPM and one to eight linear patterns of 32 rows by eight lanes. The engine checks each cell, renders the editor's mono 22,050 Hz PCM at bank creation and keeps row activity separately. A remote player gets the rendered sample. No editable project is sent. `trackInfo(id)` returns a frozen summary or null. `position(id, seconds)` returns order, pattern, row and hits. Instruments are one-based. Zero means no hit.

## Compose an XM module

The optional `@lowtolerance/taf-audio/composer` entry point compiles notes into standalone XM 1.04 bytes in Node or a web export. Build each arrangement once when preparing the bank. This isolated tone demonstrates the interface.

```js
import {composeXM, composeVariants} from '@lowtolerance/taf-audio/composer'
import {defineBank} from '@lowtolerance/taf-audio/bank'

const score = {
  title: 'Tone check',
  parts: [{id: 'probe', notes: 'A4 . - .', wave: 'sine'}]
}
const bytes = composeXM(score)
const versions = composeVariants(score, {
  full: {},
  silent: {exclude: ['probe']}
})
const bank = defineBank({
  full: {module: versions.full},
  silent: {module: versions.silent}
})
```

A part represents one channel. Separate note tokens with spaces or bar lines. Use `C0` through `B7`, including sharps and flats such as `C#4` or `Db4`. A dot sustains the current note and a dash releases it. A part ends with a release if another part runs longer. For chords, assign each note its own part. The writer pads odd channel counts to the next even number.

| Setting | Meaning |
| --- | --- |
| `bpm`, `speed` | Tempo 32–255 and ticks per row 1–31. Defaults of 125 and 6 yield 120 ms per row. Each row lasts `2.5 * speed / bpm` seconds. |
| Part `step` | Rows per token from 1 to 256. Defaults to one. |
| Part `volume`, `pan` | Volume 0–64 and panning 0–255. Defaults are 32 and 128. |
| Part `wave` | A looping sine, triangle, square or saw. The default is sine. |
| Part `sample` | Supply `{data, rate, root, loop}` in place of a waveform. Use mono Int16 or normalized Float32 arrays of 2–1,048,576 frames at 1,000–192,000 Hz. The default native pitch is C4. Set `loop: true` to repeat the whole sample. |

Pass an optional arrangement to `composeXM(score, arrangement)` or name up to 64 arrangements by bank ID in `composeVariants`. Use `include` to select part IDs, then `exclude` to remove any of them. Muted parts retain their channel and instrument numbers but omit their sample data. The optional `pitches` array allows pitch classes across octaves, for example `['A']`. A blocked note releases the previous sound. All versions keep the same row timing. Starting a new version with ordinary `play` begins at row zero.

Use 1–32 parts, unique printable ASCII part IDs of up to 22 characters and a title of up to 20 printable ASCII characters. A score can span 16,384 rows or one hour, whichever comes first. One variant set shares the bank's limit of 1,048,576 pattern cells and 8,388,608 sample frames. The bank applies its combined limits again when mixing these with other assets.

## Play and stop

```js
const track = audio.play('scene', {channel: 'music'})
track.pause()
track.resume()
track.adjust({gain: .7, pan: -.2})
audio.setLevel('music', .6)
track.stop()
```

Modules and FM songs default to music. Synths and samples default to effects. Set `channel` to music, effects or ambience. A bank entry can also set `loop`, `gain`, `pan`, `fadeIn`, `fadeOut`, `room`, `echo`, `duck` and `priority`. Fade times are seconds. At the voice limit an eligible lower or equal priority effect may give way. Playback handles expose `active`, `paused`, `elapsed` and `position`. Music and loops keep time while silent. A host's timing can differ from the actual output device.

## Choose an adapter

- `createRemoteAudio({bank, send})` sends one batch at a time. Call `drain()` after delivery. Call `configure({enabled, nonce})` on authenticated changes of consent with increasing positive integers. Send controls only to that caller. Provide a separate asset endpoint scoped to the visit and current consent. The loopback development preview implements this pattern. It uses AudioWorklet where available with an in-page mixer fallback.
- `createLocalAudio({bank})` starts a mixer worker for explicitly local use. Linux supports PipeWire, PulseAudio, ALSA, SoX or FFplay. macOS can use SoX or FFplay. Windows uses PowerShell and waveOut. The optional `player` override is a trusted host setting. Never derive a command or arguments from caller input.
- `createPageAudio({bank})` from `@lowtolerance/taf-audio/web/page` is for a bundled page running the app itself. Call `start()` from every gesture, since a phone can ignore the first. Only a host that sets `playbackSession:true` explicitly requests playback through Silent mode. Ordinary exports follow the device setting. A local or in-page service can also use `stream()` for interleaved stereo Int16 samples. Remote sessions cannot open a live stream.
- `render` returns stereo Float32 arrays. `renderWav` returns a WAV byte array. Neither requires speakers.

## Scheduled starts in 1.6

`service.play('click', {delayMs:7})` reserves a voice now and waits 7 ms
before the first sample. Delays accept fractions and range from 0 to 1000 ms.
An optional `maxLateMs` bounds extra waiting after the target, in the same
range. Stopping a waiting voice discards it without a fade. Pausing freezes
its countdown. Offline events add `delayMs` to their `at` time in seconds.

The worklet computes the remaining frames against the receiving context's
clock. The mixer splits blocks at each onset, including fades and ducking.
The in-page fallback can only change samples outside its submitted buffers.
Local workers account for message delay and still have mixer and device
latency. Remote batches subtract time in the sender's queue. Network transit
is unknown. Custom `createSession` sinks receive the remaining `delayMs`
with `start` and must honor it and cancel pending starts on `stop`. All
paths share the existing voice limits and consent rules.

## Browser radio

A receiver follows one station or local playlist. Give each caller their own receiver and supply
a music gain node if the host already has a mixer. The host owns the context and resumes it on
a caller gesture. Forward a fresh cue after resuming, on track changes and periodically during playback.

```js
import {createRadio} from '@lowtolerance/taf-audio/web/radio'

const radio = createRadio({context, destination: musicBus})
// Pass the current station position in seconds. Keep id and URL stable until media changes.
const playing = await radio.play({id: track.id, url: track.url, offset: elapsedSeconds})
radio.volume(.6)
radio.duck(true)  // entering a door
radio.duck(false) // returning to the lobby
const bars = radio.spectrum(24)
```

The receiver compensates for loading time. Repeated cues share an in-flight request, with the
latest offset winning. Drift under 250 ms leaves the source playing. Larger corrections reuse the
decoded buffer. Tracks loop unless the cue sets `loop: false`. Use `position()` for elapsed seconds
and `spectrum(1…128)` for normalized peaks after the receiver's own gain. `stop()` fades to silence.
`dispose()` immediately releases the graph on disconnect and leaves the host context open.

Pass only approved, same-origin HTTP(S) media. Redirects are disabled. Validate duration, metadata
and resource cost before serving files. The receiver limits downloads to 16 MiB, allows 20 seconds
to start, and checks for mono or stereo, up to five minutes and 64 MiB of decoded samples after
decoding. Browser codec support varies. To render a custom format, pass a trusted
`decode(bytes, {context, signal, id, url})` returning an AudioBuffer or a promise of one. Handle
abort promptly. A failed or cancelled `play` resolves to false. A future cue can retry. The receiver
never fetches a playlist or opens a network connection on its own.

## Inspect and render

```sh
npx --no-install taf-audio info scene.tracker.json
npx --no-install taf-audio render scene.tracker.json excerpt.wav --seconds 10 --rate 48000
npx --no-install taf-audio play scene.tracker.json
```

The last command requests local speakers. Rendering refuses to overwrite an existing file. The offline renderer accepts up to 4,096 events and 16,777,216 stereo frames at 8,000–192,000 Hz. Use a shorter excerpt for long tracks.

## Limits and tests

A bank has up to 1,024 entries, 32 MiB of file data including rendered native projects, and 1 MiB of descriptor data. A native project is limited to 64 KiB. Decoded tracker patterns, sample memory and timeline work have separate limits. Session voices default to 12 with a maximum of 16. Unsupported formats include IT, 15-sample MODs and S3M AdLib instruments. Glissando and FM rhythm mode are unsupported.

Run `npm test` in this directory after `npm run audio:setup` in the root. With FFmpeg and libopenmpt available, `npm run check:reference` compares generated module fixtures. 78 of 83 cases matched the 5% level and eight-cent thresholds in this development build. The remaining differences involve MOD and XM tremolo, XM envelope looping and two sample-offset endings. No game assets or third-party recordings are required for these checks. Speaker output on physical devices remains unverified.

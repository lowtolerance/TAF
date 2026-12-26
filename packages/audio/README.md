# TAF audio

An optional sound engine for TAF. TAF decides who may hear what. This package makes the sound. An app that uses it still runs, in silence, wherever it is missing.

- **Synth patches.** Small instruments written as data, plus tunes in the `PLAY` language of BASIC and ANSI music.
- **Samples.** WAV files and raw 8 or 16-bit PCM.
- **Tracker modules.** MOD, S3M and XM.
- **AdLib music.** MUS, MIDI and SCI0 songs through an emulated YM3812, with Doom's or Sierra's own instruments.
- **Three outputs.** A caller's browser, this machine's speakers, or a WAV file.

There are no runtime dependencies beyond TAF and no native modules.

## Try it

From `packages/audio` in a checkout:

```
npm install
npm run dev                        # open the URL and press Sound
npx taf-audio play song.xm         # MOD, S3M, XM or WAV
npx taf-audio say "T140 L8 CEG>C"
```

## Use it in an app

Export a bank named `sounds` beside your app. IDs are the only thing an app can play.

```js
import { readFileSync } from 'node:fs'
import { defineBank } from '@lowtolerance/taf-audio'

export const sounds = defineBank({
  floor:{module:readFileSync(new URL('./floor.xm',import.meta.url)), loop:true, fadeOut:1},
  hit:{synth:{wave:'noise', freq:900, to:80, decay:.3, lowpass:3000}},
  levelup:{synth:{wave:'square', play:'T180 L16 O4 CEG>C'}, duck:.5},
})

export default async function game(ui) {
  const audio = ui.services?.audio
  const music = audio?.play('floor')
  audio?.play('hit', {pan:-.4, gain:.8})
}
```

Run `taf dev app.js --audio` for the browser preview or `taf start app.js --audio` for this machine's speakers.

`play` returns a cue with `active`, `paused`, `elapsed`, `position`, `pause()`, `resume()` and `stop()`. For a module, `position` gives the order, row and the instruments struck, so a view can follow the music. Take game timing from the game, never from a cue.

Music and loops keep their place while sound is off. A caller who presses Sound a minute in joins at the right bar. Effects missed in silence are dropped.

| Sound option | Meaning |
| --- | --- |
| `channel` | `effects`, `music` or `ambience`. Modules default to music, the rest to effects. |
| `loop`, `fadeIn`, `fadeOut` | Repeat, and seconds to fade. |
| `gain`, `pan`, `room`, `echo` | Level, position and sends to the shared reverb and echo. |
| `duck` | Turn music and ambience down to this level while the sound plays. |
| `priority` | When voices run out, a sound replaces the oldest effect of equal or lower priority. |

### AdLib music

Doom and early Sierra games sent their music to an FM chip. Give the engine a song and the instrument bank from the same game.

```js
defineBank({
  e1m1:{fm:{song:wad.D_E1M1, instruments:wad.GENMIDI}, voices:18, loop:true},
  theme:{fm:{song:sound001, instruments:patch003}, loop:true},
})
```

An AdLib card has nine voices, which is the default. `voices:18` matches the later OPL3 cards and drops fewer notes in busy songs. At the limit the oldest note gives way, and doubled voices go first.

### Live sound

`cue.adjust({gain, pan})` moves a sound while it plays. For sound an app makes itself, such as an emulator's, open a stream and feed it as it comes. The engine evens out the pieces and stays about 45 ms behind.

```js
const stream = audio.stream({gain:.7})
stream.push(samples, 32768)   // Int16Array, left and right by turns
stream.stop()
```

A stream plays on this machine or in a page. It stays silent for a remote caller, because no audio crosses the wire.

## Connect a host

For a browser terminal, create one service per session. `send` puts a batch on your connection. Call `drain` when the connection has taken it.

```js
import { createRemoteAudio } from '@lowtolerance/taf-audio'

const sound = createRemoteAudio({bank:app.sounds, send:batch => connection.send(batch)})
connection.on('audio', grant => sound.configure(grant))   // {enabled, nonce}
await runApp(session, app.default, {audio:sound.service})
sound.dispose()
```

In the page, `bindSound` from `web/bind.js` runs the button. It opens the device only on a click. Serve the bank's files by ID to that session alone. TAF's own preview server is a working example. The engine runs in an AudioWorklet, which needs HTTPS or localhost. Elsewhere the page mixes for itself.

For an app that runs in the page with no server behind it, use `createPageAudio({bank})` from `web/page.js`. Call its `start()` from a click and give the app its `service`.

The wire carries IDs, levels and times. It never carries audio, code, paths or addresses.

**Telnet and SSH callers hear nothing**, and get no extra bytes. `createLocalAudio` plays on the machine that runs the app, so give it only to a session at that machine.

## Accuracy and limits

`npm run check:reference` renders 83 single-effect modules and compares them with libopenmpt a tick at a time. It needs FFmpeg built with libopenmpt. 78 match within 5% of level and 8 cents. The other five are three volume-smoothing differences and two sample endings, where libopenmpt fades for about 17 ms and this engine stops at once.

The chip is written from its data sheet and published behaviour. `node check/chip.js <folder>` compares it with DOSBox's emulator over 61 register settings. 51 match within 5% of level and 98% of waveform. The rest are very slow attacks, where this one follows the data sheet and DOSBox rounds, the single fastest decay, one-sample timing at high pitch, the free-running vibrato phase, and full feedback, which is close to noise. Note levels, instruments and drums were checked against libADLMIDI using the same bank, and all 76 songs in Freedoom 0.13 play.

- SCI0 music has been played from one free fan-made game, Betrayed Alliance, but never from a game by Sierra. Songs that wait on game cues need an interpreter to drive them, as TAF-SCI does.
- Rhythm mode is not emulated. Doom does not use it.
- IT modules, AdLib instruments in S3M, 15-sample MODs and glissando are not supported.
- Local playback uses PipeWire, PulseAudio, ALSA, SoX or FFplay on Linux, and SoX or FFplay on macOS. Windows goes through PowerShell and waveOut, which **has not been run on a Windows machine yet**.

`examples/soundcheck` is the demo. Its tune and every sample in it are generated by `compose.js`.

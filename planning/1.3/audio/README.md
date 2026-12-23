# Optional effects service

Use @lowtolerance/taf/audio from the development pack. See [the host contract](../../../docs/foundations.md).

Run `node --test planning/1.3/audio/audio.test.js`. Construct one service per session. Only explicit host grant, caller consent, support for the chosen channel and a supplied adapter enable approved cue IDs. The default is silent. Always provide meaningful text.

The trusted adapter implements synchronous nonblocking start(token, id, onEnded, {channel,level}) and stop(token). It owns finite asset durations and calls onEnded on completion. Wrap asynchronous engines behind this interface. Use mute for preferences, stopAll before transfers and dispose or abort on teardown. The test backend records voices in memory. There is no browser or native output, renderer, filesystem, session or transport integration.

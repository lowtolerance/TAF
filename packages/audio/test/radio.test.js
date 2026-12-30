import test from 'node:test';
import assert from 'node:assert/strict';
import {createRadio} from '@lowtolerance/taf-audio/web/radio';

const a = {id:'a', url:'/radio/a.wav'};
const b = {id:'b', url:'/radio/b.wav'};
const clip = {duration:10, numberOfChannels:2, length:480000};
const reply = () => new Response(Uint8Array.of(1, 2));

function fixture(t, {fetch = async () => reply(), decode} = {}) {
  const gains = [], sources = [], requests = [];
  let elapsed = 0;
  const node = () => ({
    connect(to) { this.destination = to; },
    disconnect() { this.destination = null; }
  });
  const analyser = {
    ...node(), frequencyBinCount:1024,
    getByteFrequencyData(data) { data[0] = 255; data[20] = 153; }
  };
  const context = {
    currentTime:0, state:'running', destination:node(),
    createGain() {
      const gain = {...node(), gain:{
        value:1, cancelScheduledValues() {},
        setValueAtTime(value) { this.value = value; },
        linearRampToValueAtTime(value, time) { this.value = value; this.until = time; }
      }};
      gains.push(gain);
      return gain;
    },
    createAnalyser:() => analyser,
    createBufferSource() {
      const source = {
        ...node(),
        start(time, offset) { this.at = time; this.offset = offset; },
        stop(time) { this.stopAt = time; }
      };
      sources.push(source);
      return source;
    },
    async decodeAudioData() { return clip; }
  };
  const previous = globalThis.location;
  globalThis.location = new URL('https://radio.example/player');
  t.after(() => {
    if (previous === undefined) delete globalThis.location;
    else globalThis.location = previous;
  });
  t.mock.method(performance, 'now', () => elapsed * 1000);
  t.mock.method(globalThis, 'fetch', (url, init) => {
    requests.push({url, ...init});
    return fetch(url, init);
  });
  const music = node();
  const player = createRadio({context, destination:music, decode});
  t.after(() => player.dispose());
  assert.equal(analyser.destination, music);
  return {player, analyser, context, gains, sources, requests,
    advance(n) { elapsed += n; context.currentTime += n; }};
}

test('station joins compensate for latency, coalesce, wrap and correct a suspended listener', async t => {
  const download = Promise.withResolvers();
  const {player, sources, advance, requests} = fixture(t, {fetch:() => download.promise});
  const first = player.play({...a, offset:2});
  advance(1);
  const updated = player.play({...a, offset:8});
  advance(.5);
  download.resolve(reply());
  assert.equal(await first, true);
  assert.equal(await updated, true);
  assert.equal(sources[0].offset, 8.5);
  assert.equal(sources[0].loop, true);
  advance(1.5);
  assert.equal(player.position(), 0);
  assert.equal(await player.play({...a, offset:9.95}), true);
  assert.equal(sources.length, 1);
  assert.equal(await player.play({...a, offset:4}), true);
  assert.equal(sources.length, 2);
  assert.equal(sources[1].buffer, sources[0].buffer);
  assert.equal(player.position(), 4);
  assert.equal(requests.length, 1);
});

test('changes crossfade, retire obsolete voices and keep duck independent of caller gain', async t => {
  const {player, sources, gains, analyser, advance} = fixture(t);
  assert.equal(await player.play(a), true);
  advance(1);
  assert.equal(await player.play({...b, loop:false}), true);
  assert.equal(sources[1].loop, false);
  assert.equal(gains[1].gain.value, 0);
  assert.equal(gains[2].gain.value, 1);
  assert.equal(gains[2].gain.until, sources[0].stopAt);
  sources[0].onended();
  assert.equal(sources[0].destination, null);
  assert.equal(Math.max(...player.spectrum()), .6);
  assert.equal(player.spectrum(500).length, 128);
  player.volume(.5);
  player.duck(true);
  assert.equal(gains[0].gain.value, .09);
  player.volume(0);
  assert.equal(Math.max(...player.spectrum()), 0);
  player.duck(false);
  assert.equal(gains[0].gain.value, 0);
  player.stop();
  assert.ok(sources[1].stopAt > 1);
  assert.equal(player.position(), 0);
  player.dispose();
  assert.equal(analyser.destination, null);
  assert.ok(gains.every(g => !g.destination));
  assert.equal(await player.play(a), false);
});

test('a slow fetch cannot start after a change, and a failed cue can retry', async t => {
  const slow = Promise.withResolvers();
  let count = 0;
  const {player, sources, requests} = fixture(t, {fetch:async () => {
    if (++count === 1) return slow.promise;
    if (count === 2) return new Response(null, {status:404});
    return reply();
  }});
  const obsolete = player.play(a);
  const failure = player.play(b);
  assert.equal(await obsolete, false);
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(await failure, false);
  slow.resolve(reply());
  assert.equal(await player.play(b), true);
  assert.equal(sources.length, 1);
  assert.equal(requests[2].redirect, 'error');
  assert.equal(requests[2].mode, 'same-origin');
});

test('stop during decode aborts the custom decoder and discards its result', async t => {
  const started = Promise.withResolvers(), decoded = Promise.withResolvers();
  const {player, sources} = fixture(t, {decode:(bytes, info) => {
    started.resolve({bytes, info});
    return decoded.promise;
  }});
  const waiting = player.play(a);
  const {bytes, info} = await started.promise;
  assert.equal(bytes.byteLength, 2);
  assert.equal(info.id, a.id);
  player.stop();
  assert.equal(info.signal.aborted, true);
  assert.equal(await waiting, false);
  decoded.resolve(clip);
  assert.equal(await player.play(b), true);
  assert.equal(sources.length, 1);
});

test('reject non-local URLs, bad offsets, oversized replies and expired or large buffers', async t => {
  let count = 0;
  const {player, requests, sources} = fixture(t, {
    fetch:async () => ++count === 1
      ? new Response('short', {headers:{'content-length':'20000000'}})
      : reply(),
    decode:() => count === 2 ? {...clip, duration:301} :
      count === 3 ? {...clip, length:8388609} : clip
  });
  for (const url of ['//other.example/x', 'data:,x', 'blob:https://radio.example/media']) {
    assert.equal(await player.play({id:'a', url}), false);
  }
  assert.equal(await player.play({...a, offset:Infinity}), false);
  assert.equal(requests.length, 0);
  for (let n = 0; n < 3; n++) assert.equal(await player.play(a), false);
  assert.equal(await player.play({...a, offset:10, loop:false}), false);
  assert.equal(sources.length, 0);
});

test('a chunked reply cannot exceed its byte budget or reach the decoder', async t => {
  let decoded = false;
  const chunk = new Uint8Array(1024 * 1024);
  const {player, requests} = fixture(t, {
    fetch:async () => ({
      ok:true, headers:{get:() => null},
      body:{getReader() {
        let n = 0;
        return {async read() { return {done:n++ === 17, value:chunk}; }, releaseLock() {}};
      }}
    }),
    decode() { decoded = true; return clip; }
  });
  assert.equal(await player.play(b), false);
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(decoded, false);
});

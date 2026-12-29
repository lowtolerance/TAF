// Optional browser receiver. The host supplies the audio graph, caller consent,
// approved media URLs and a fresh offset each time the station sends a cue.
const maxBytes = 16 * 1024 * 1024;
const same = (a, b) => a && a.id === b.id && a.url === b.url;
const clock = () => performance.now() / 1000;

async function download(url, signal) {
  const response = await fetch(url, {
    signal, mode:'same-origin', redirect:'error', referrerPolicy:'no-referrer'
  });
  const size = Number(response.headers.get('content-length'));
  if (!response.ok || size > maxBytes || !response.body) {
    throw new Error('Cannot load radio track');
  }

  // Check the actual decoded HTTP body too. Chunked and compressed replies
  // may lack a useful length, and a list of tiny chunks can itself grow large.
  const reader = response.body.getReader();
  let bytes = new Uint8Array(size > 0 ? size : 65536), used = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      const end = used + value.byteLength;
      if (end > maxBytes || signal.aborted) throw new Error('Radio download limit');
      if (end > bytes.length) {
        const next = new Uint8Array(Math.min(maxBytes, Math.max(end, bytes.length * 2)));
        next.set(bytes);
        bytes = next;
      }
      bytes.set(value, used);
      used = end;
    }
  } finally {
    reader.releaseLock();
  }
  if (!used) throw new Error('Empty radio track');
  return used === bytes.length ? bytes.buffer : bytes.buffer.slice(0, used);
}

export function createRadio({context, destination = context.destination,
  decode = bytes => context.decodeAudioData(bytes)}) {
  const bus = context.createGain(), analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = .68;
  bus.connect(analyser);
  analyser.connect(destination);
  const data = new Uint8Array(analyser.frequencyBinCount);
  let active, fading, pending, decoding, disposed = false;
  let level = 1, ducked = false;

  function ramp(param, value, seconds) {
    const t = context.currentTime;
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(t);
    else {
      const before = param.value;
      param.cancelScheduledValues(t);
      param.setValueAtTime(before, t);
    }
    param.linearRampToValueAtTime(value, t + seconds);
  }

  function release(voice) {
    if (!voice) return;
    if (active === voice) active = undefined;
    if (fading === voice) fading = undefined;
    voice.source.onended = null;
    try { voice.source.stop(); } catch { /* Start failed. */ }
    voice.source.disconnect();
    voice.gain.disconnect();
  }

  function fadeOut(seconds) {
    if (!active) return;
    // At most two voices, including during rapid station changes.
    release(fading);
    fading = active;
    active = undefined;
    ramp(fading.gain.gain, 0, seconds);
    fading.source.stop(context.currentTime + seconds);
  }

  function position() {
    if (!active) return 0;
    const time = active.offset + context.currentTime - active.started;
    return active.loop ? time % active.buffer.duration : Math.min(time, active.buffer.duration);
  }

  function tune(cue, buffer) {
    const {duration} = buffer;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 300 ||
        ![1,2].includes(buffer.numberOfChannels) ||
        !(buffer.length * buffer.numberOfChannels <= 16 * 1024 * 1024)) {
      throw new Error('Radio buffer limit');
    }
    // The cue timestamp precedes fetching and decoding. Only use monotonic
    // clocks here, even if listeners' system clocks differ from the station.
    let offset = cue.offset + clock() - cue.received;
    if (cue.loop) offset %= duration;
    else if (offset >= duration) {
      fadeOut(.1);
      return false;
    }
    const resync = same(active, cue);
    if (resync && active.loop === cue.loop) {
      const error = Math.abs(position() - offset);
      if (error < .25 || (cue.loop && duration - error < .25)) return true;
    }

    // A large discontinuity (for example a resumed tab) reuses the decoded
    // buffer. Normal clock updates leave the playing source alone.
    const seconds = Math.min(resync ? .06 : .4, cue.loop ? 1 : (duration - offset) / 4);
    const source = context.createBufferSource(), gain = context.createGain();
    const voice = {id:cue.id, url:cue.url, loop:cue.loop, offset, buffer, source, gain,
      started:context.currentTime};
    try {
      source.buffer = buffer;
      source.loop = cue.loop;
      source.connect(gain);
      gain.connect(bus);
      gain.gain.setValueAtTime(0, voice.started);
      gain.gain.linearRampToValueAtTime(1, voice.started + seconds);
      source.onended = () => release(voice);
      source.start(voice.started, offset);
    } catch (error) {
      release(voice);
      throw error;
    }
    fadeOut(seconds);
    active = voice;
    return true;
  }

  function cancel() {
    const old = pending;
    pending = undefined;
    old?.controller.abort();
  }

  async function load(cue) {
    const {signal} = cue.controller;
    // decodeAudioData cannot be aborted. Never start a second native decode
    // while a superseded one is still consuming resources.
    if (decoding) await decoding.catch(() => {});
    if (signal.aborted) return false;
    const bytes = await download(cue.url, signal);
    if (signal.aborted) return false;
    const task = decoding = Promise.resolve(decode(bytes, {context, signal, id:cue.id, url:cue.url}));
    try {
      const buffer = await task;
      return pending === cue && !signal.aborted && tune(cue, buffer);
    } finally {
      if (decoding === task) decoding = undefined;
    }
  }

  async function play({id, url, offset = 0, loop = true}) {
    const validId = typeof id === 'string' ? id.length > 0 && id.length <= 256 : Number.isSafeInteger(id);
    if (disposed || context.state === 'closed' || !validId ||
        typeof url !== 'string' || !url || url.length > 4096 ||
        typeof loop !== 'boolean' || !Number.isFinite(offset) || offset < 0) return false;
    let target;
    try { target = new URL(url, location.href); } catch { return false; }
    if (target.origin !== location.origin || !['http:', 'https:'].includes(target.protocol) ||
        target.username || target.password) return false;
    const cue = {id, url:target.href, offset, loop, received:clock()};
    if (same(pending, cue)) {
      Object.assign(pending, cue);
      return pending.result;
    }
    cancel();
    if (same(active, cue)) {
      try { return tune(cue, active.buffer); } catch { return false; }
    }
    const controller = cue.controller = new AbortController();
    pending = cue;
    const timer = setTimeout(() => controller.abort(), 20000);
    const aborted = new Promise(resolve => {
      controller.signal.addEventListener('abort', () => resolve(false), {once:true});
    });
    cue.result = Promise.race([load(cue), aborted]).catch(() => false).finally(() => {
      clearTimeout(timer);
      if (pending === cue) {
        pending = undefined;
        // Also terminate any unread HTTP body after rejecting an oversized file.
        if (!same(active, cue)) {
          controller.abort();
          fadeOut(.15);
        }
      }
    });
    return cue.result;
  }

  function spectrum(bins = 24) {
    bins = Number.isFinite(bins) ? Math.min(128, Math.max(1, Math.floor(bins))) : 24;
    const bars = Array(bins).fill(0);
    if (disposed || !active || !level) return bars;
    analyser.getByteFrequencyData(data);
    // Log-spaced bands, excluding DC, with at least one FFT bin per band.
    let start = 1;
    for (let i = 0; i < bins; i++) {
      const end = Math.max(start + 1, Math.round(data.length ** ((i + 1) / bins)));
      let peak = 0;
      for (; start < end; start++) peak = Math.max(peak, data[start]);
      bars[i] = peak / 255;
    }
    return bars;
  }

  return {
    play, position, spectrum,
    volume(value) {
      if (disposed || !Number.isFinite(value)) return;
      level = Math.min(1, Math.max(0, value));
      ramp(bus.gain, level * (ducked ? .18 : 1), .05);
    },
    duck(value) {
      if (disposed || ducked === Boolean(value)) return;
      ducked = Boolean(value);
      ramp(bus.gain, level * (ducked ? .18 : 1), ducked ? .1 : .45);
    },
    stop() {
      cancel();
      fadeOut(.15);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancel();
      release(active);
      release(fading);
      bus.disconnect();
      analyser.disconnect();
    }
  };
}

// One instance per caller. Only service crosses the application boundary.
// A host port accepts a single complete channel message, never a byte stream.
export function createMidiInput({signal} = {}) {
  const listeners = new Set(), ports = new Map();
  let closed = false, next = 1;

  function emit(event) {
    Object.freeze(event);
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      try {
        const result = listener(event);
        if (typeof result?.then === 'function') Promise.resolve(result).catch(()=>{});
      } catch { /* A failed subscriber cannot prevent other listeners from releasing notes. */ }
    }
  }

  const service = Object.freeze({
    get connected() { return ports.size > 0; },
    get notes() {
      const result = [];
      for (const {notes} of ports.values()) {
        for (const {port,channel,note,velocity,release} of notes.values())
          result.push(Object.freeze({port,channel,note,velocity,sustained:release !== undefined}));
      }
      return Object.freeze(result);
    },
    subscribe(listener) {
      if (typeof listener !== 'function') throw TypeError('Expected a MIDI input listener');
      // Separate subscriptions of the same callback have independent lifetimes.
      const deliver = event => listener(event);
      if (!closed) listeners.add(deliver);
      return () => { listeners.delete(deliver); };
    },
  });

  function connect() {
    if (closed) throw Error('MIDI input is closed');
    const port = next++, notes = new Map(), pedal = new Set();
    function off(key,velocity,force = false) {
      const held = notes.get(key);
      if (!held) return;
      const {channel,note} = held;
      if (!force && pedal.has(channel)) {
        held.release ??= velocity;
        return;
      }
      notes.delete(key);
      emit({type:'noteoff',port,channel,note,velocity:held.release ?? velocity});
    }
    function sustain(channel,down) {
      if (down) return pedal.add(channel);
      if (!pedal.delete(channel)) return;
      for (const [key,held] of notes)
        if (held.channel === channel && held.release !== undefined) off(key,held.release);
    }
    function release() {
      pedal.clear();
      for (const key of notes.keys()) off(key,0,true);
    }
    function disconnect() {
      if (!ports.delete(port)) return;
      release();
      emit({type:'disconnect',port});
    }

    function receive(bytes) {
      if (closed || !ports.has(port) || !(Array.isArray(bytes) || ArrayBuffer.isView(bytes)) || bytes.length !== 3) return;
      const status = bytes[0], a = bytes[1], b = bytes[2];
      if (!Number.isInteger(status) || status < 128 || status >= 240 ||
          !Number.isInteger(a) || a < 0 || a > 127 || !Number.isInteger(b) || b < 0 || b > 127) return;
      const channel = (status & 15) + 1, key = channel * 128 + a;
      switch (status >> 4) {
        case 8: return off(key,b);
        case 9:
          if (!b) return off(key,0);
          // Rearticulation replaces a sounding note, even with the pedal down.
          off(key,0,true);
          if (!ports.has(port)) return;
          notes.set(key,{port,channel,note:a,velocity:b});
          return emit({type:'noteon',port,channel,note:a,velocity:b});
        case 11:
          if (a === 64 || a === 121) sustain(channel,a === 64 && b >= 64);
          // All Sound Off bypasses sustain. All Notes Off behaves like key-up.
          if (a === 120 || a === 123) {
            for (const [k,held] of notes) if (held.channel === channel) off(k,0,a === 120);
          }
          if (ports.has(port)) emit({type:'control',port,channel,control:a,value:b});
          return;
        case 14: return emit({type:'pitchbend',port,channel,value:(b << 7) + a - 8192});
      }
    }
    ports.set(port,{notes,release,disconnect});
    emit({type:'connect',port});
    return Object.freeze({id:port,receive,disconnect});
  }

  function release() {
    for (const input of ports.values()) input.release();
  }
  function close() {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort',close);
    for (const input of ports.values()) input.disconnect();
    listeners.clear();
  }
  if (signal?.aborted) close();
  else signal?.addEventListener('abort',close,{once:true});
  return Object.freeze({service,connect,release,close});
}

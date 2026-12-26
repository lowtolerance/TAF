// Plays the events of createRemoteAudio in a browser. It accepts only the
// sounds the server announced, and fetches files only from the host's `load`.
const finite = (n,low,high) => typeof n === 'number' && n >= low && n <= high;
const optional = (n,low,high) => n === undefined || finite(n,low,high);

async function mixHere(context) {
  const {createEngine} = await import('./engine.js'), engine = createEngine(context.sampleRate), n = 1024;
  let next = 0;
  const timer = setInterval(() => {
    if (next < context.currentTime+.005) next = context.currentTime+.04;
    while (next < context.currentTime+.1) {
      const buffer = context.createBuffer(2,n,context.sampleRate), source = context.createBufferSource();
      engine.mixer.render(buffer.getChannelData(0),buffer.getChannelData(1),n);
      source.buffer = buffer; source.connect(context.destination); source.start(next);
      next += n/context.sampleRate;
    }
  },15);
  return {here:true, disconnect() { clearInterval(timer); }, port:{postMessage(m) { if (m.op !== 'close') engine.receive(m); }}};
}

export async function createPlayer({load, Context = globalThis.AudioContext, Node = globalThis.AudioWorkletNode, onlost = () => {}}) {
  // The constructor and resume() both belong to the caller's click.
  const context = new Context({latencyHint:'interactive'});
  const resumed = context.resume();
  let closed = false, node;
  const sounds = new Map(), voices = new Map();
  function close() {
    if (closed) return;
    closed = true;
    context.onstatechange = null;
    voices.clear();
    try { node?.port.postMessage({op:'close'}); node?.disconnect(); } catch { /* Device lost. */ }
    try { Promise.resolve(context.close()).catch(() => {}); } catch { /* Already closed. */ }
  }
  try {
    // A worklet has its own thread, but needs HTTPS or localhost. Elsewhere the
    // page mixes for itself.
    try {
      await context.audioWorklet.addModule(new URL('./worklet.js',import.meta.url));
      node = new Node(context,'taf-audio',{numberOfInputs:0,outputChannelCount:[2]});
      node.connect(context.destination);
    } catch { node = await mixHere(context); }
    await resumed;
    if (context.state !== 'running') throw new Error('Sound is blocked');
    context.onstatechange = () => { if (context.state !== 'running') { close(); onlost(); } };
    node.onprocessorerror = () => { close(); onlost(); };
  } catch (error) { close(); throw error; }

  function fetchSound(sound) {
    sound.ready ??= (sound.bytes ? Promise.resolve(load(sound.id)) : Promise.resolve()).then(data => {
      if (closed) return;
      if (sound.bytes && data.byteLength !== sound.bytes) throw new Error('Incomplete sound');
      node.port.postMessage({op:'asset',asset:{...sound.info,...data && {data:new Uint8Array(data)}}});
      sound.loaded = true;
    });
    sound.ready.catch(() => { sound.ready = undefined; });
    return sound.ready;
  }
  return {
    close, context, node, get worklet() { return !node.here; },
    get voices() { return voices.size; },
    receive(m) {
      if (closed || !m || typeof m !== 'object') return;
      if (m.op === 'ready') {
        for (const info of m.sounds.slice(0,1024)) sounds.set(info.id,{id:info.id,bytes:info.bytes,info});
        // Effects must be ready at once. Music loads when it is wanted.
        for (const sound of sounds.values()) if (sound.info.channel === 'effects') fetchSound(sound).catch(() => {});
        return;
      }
      const id = m.voice;
      if (m.op === 'open' || m.op === 'push') {
        if (m.op === 'open') { voices.set(id,{held:null}); node.port.postMessage({op:'open',voice:id,channel:m.channel,level:m.level,gain:m.gain}); }
        else if (voices.has(id)) { const samples = Int16Array.from(m.samples); node.port.postMessage({op:'push',voice:id,samples,rate:m.rate},[samples.buffer]); }
        return;
      }
      if (!Number.isSafeInteger(id) || id < 1) return;
      if (m.op === 'start') {
        const sound = sounds.get(m.asset);
        if (!sound || voices.has(id) || voices.size >= 64 || !finite(m.level,0,1) || !optional(m.gain,0,4) || !optional(m.pan,-1,1) ||
            !optional(m.speed,.25,4) || !optional(m.at,0,1e6) || !['effects','music','ambience'].includes(m.channel)) return;
        const voice = {held:[],loop:sound.info.loop}, message = {op:'start',voice:id,asset:m.asset,channel:m.channel,level:m.level,gain:m.gain,pan:m.pan,speed:m.speed,at:m.at};
        voices.set(id,voice);
        // Nothing reports the end of a one-shot, so forget its number in time.
        if (!voice.loop) setTimeout(() => voices.delete(id),(sound.info.seconds/(m.speed ?? 1)+1)*1000);
        if (sound.loaded) { voice.held = null; node.port.postMessage(message); return; }
        const asked = performance.now();
        fetchSound(sound).then(() => {
          if (closed || voices.get(id) !== voice) return;
          const late = (performance.now()-asked)/1000;
          // A late effect is worse than none. Late music joins at the right bar.
          if (m.channel === 'effects' && !voice.loop && late > .25) return voices.delete(id);
          node.port.postMessage({...message,at:(m.at ?? 0)+late});
          for (const next of voice.held) node.port.postMessage(next);
          voice.held = null;
        }).catch(() => voices.delete(id));
        return;
      }
      const voice = voices.get(id);
      if (!voice || !['stop','pause','resume','level','adjust'].includes(m.op) || m.op === 'level' && !finite(m.level,0,1) ||
          m.op === 'adjust' && !(finite(m.gain,0,4) && finite(m.pan,-1,1))) return;
      if (m.op === 'stop') voices.delete(id);
      const message = {op:m.op,voice:id,level:m.level,gain:m.gain,pan:m.pan};
      if (voice.held) voice.held.push(message); else node.port.postMessage(message);
    },
  };
}

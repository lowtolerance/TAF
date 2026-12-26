// Plays the events of createRemoteAudio in a browser. It accepts only the
// sounds the server announced, and fetches files only from the host's `load`.
const finite = (n,low,high) => typeof n === 'number' && n >= low && n <= high;
const optional = (n,low,high) => n === undefined || finite(n,low,high);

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
    if (!context.audioWorklet) throw new Error('Sound needs HTTPS or localhost');
    await context.audioWorklet.addModule(new URL('./worklet.js',import.meta.url));
    await resumed;
    if (context.state !== 'running') throw new Error('Sound is blocked');
    node = new Node(context,'taf-audio',{numberOfInputs:0,outputChannelCount:[2]});
    node.connect(context.destination);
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
    close, context, node,
    get voices() { return voices.size; },
    receive(m) {
      if (closed || !m || typeof m !== 'object') return;
      if (m.op === 'ready') {
        for (const info of m.sounds.slice(0,256)) sounds.set(info.id,{id:info.id,bytes:info.bytes,info});
        for (const sound of sounds.values()) fetchSound(sound).catch(() => {});
        return;
      }
      const id = m.voice;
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
      if (!voice || !['stop','pause','resume','level'].includes(m.op) || m.op === 'level' && !finite(m.level,0,1)) return;
      if (m.op === 'stop') voices.delete(id);
      const message = {op:m.op,voice:id,level:m.level};
      if (voice.held) voice.held.push(message); else node.port.postMessage(message);
    },
  };
}

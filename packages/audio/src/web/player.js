// Plays the events of createRemoteAudio in a browser. It accepts only the
// sounds the server announced, and fetches files only from the host's load.
const finite = (n,low,high) => typeof n === 'number' && n >= low && n <= high;
const optional = (n,low,high) => n === undefined || finite(n,low,high);
const channel = name => ['effects','music','ambience'].includes(name);

// Render up to a consistent lead before adding each voice. A partial
// last buffer lets events keep their spacing between 15 ms timer callbacks.
async function mixHere(context, lost) {
  const {createEngine} = await import('./engine.js'), rate=context.sampleRate;
  const engine=createEngine(rate), queued=new Set();
  let next=0;
  function clear() {
    for (const source of queued) source.disconnect();
    queued.clear();
    next=0;
  }
  function fill(now) {
    if (next<now+rate*.005) next=now+Math.round(rate*.04);
    const end=now+Math.round(rate*.06);
    while (next<end) {
      const n=Math.min(256,end-next);
      const buffer=context.createBuffer(2,n,rate), source=context.createBufferSource();
      engine.mixer.render(buffer.getChannelData(0),buffer.getChannelData(1),n);
      queued.add(source);
      source.onended=()=>queued.delete(source);
      source.buffer=buffer;
      source.connect(context.destination);
      source.start(next/rate);
      next+=n;
    }
  }
  const timer=setInterval(()=>{
    try { fill(Math.round(context.currentTime*rate)); }
    catch { lost(); }
  },15);
  return {here:true,disconnect(){clearInterval(timer);clear();},port:{postMessage(m){
    if (m.op==='close') return;
    if (m.op==='clear') clear();
    const now=Math.round(context.currentTime*rate);
    if (m.op==='start') fill(now);
    // The 60 ms lead is shared by immediate and delayed starts. Compare
    // requested times to the audio clock, excluding already rendered output.
    engine.receive(m,now);
  }}};
}

// A single-file page has no neighbouring worklet.js, so it passes its own address.
export async function createPlayer({load, worklet, Context = globalThis.AudioContext, Node = globalThis.AudioWorkletNode, onlost = () => {}, signal, resume = context => context.resume()}) {
  signal?.throwIfAborted();
  const context = new Context({latencyHint:'interactive'});
  let closed = false, node, loading = 0, pending = 0;
  const sounds = new Map(), voices = new Map(), queue = new Set();
  function close() {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort',close);
    context.onstatechange = null;
    voices.clear();
    sounds.clear();
    queue.clear();
    try { node?.port.postMessage({op:'close'}); node?.disconnect(); } catch { /* Device lost. */ }
    try { Promise.resolve(context.close()).catch(() => {}); } catch { /* Already closed. */ }
  }
  function lost() { if (!closed) { close(); onlost(); } }
  signal?.addEventListener('abort',close,{once:true});
  try {
    // Both creation and resume belong to the gesture. Handle an autoplay
    // rejection before doing asynchronous work on the mixer.
    await resume(context);
    signal?.throwIfAborted();
    if (context.state !== 'running') throw new Error('Sound is blocked');
    try {
      await context.audioWorklet.addModule(worklet ?? new URL('./worklet.js',import.meta.url));
      signal?.throwIfAborted();
      node = new Node(context,'taf-audio',{numberOfInputs:0,outputChannelCount:[2]});
      node.connect(context.destination);
    } catch {
      signal?.throwIfAborted();
      node = await mixHere(context,lost);
      if (closed) node.disconnect();
    }
    signal?.throwIfAborted();
    if (context.state !== 'running') throw new Error('Sound is blocked');
    context.onstatechange = () => { if (context.state !== 'running') lost(); };
    node.onprocessorerror = lost;
    node.port.onmessage = ({data}) => {
      if (data?.op === 'error') lost();
      else if (data?.op === 'drain') pending--;
    };
  } catch (error) { close(); throw error; }

  function post(message,move) {
    if (closed) return;
    try { node.port.postMessage(message,move); }
    catch { lost(); }
  }

  // Only the player assigns an absolute render frame. A remote clock is
  // never compared with this context's clock or trusted as a frame number.
  const clock = () => Number.isFinite(context.currentTime) ? context.currentTime*1000 : performance.now();
  function start(message,asked) {
    if ((message.delayMs || message.maxLateMs !== undefined) && Number.isFinite(context.sampleRate))
      message.startFrame = Math.round((asked+(message.delayMs ?? 0))*context.sampleRate/1000);
    post(message);
  }

  // A slow download retains one current state per voice. Pause time is
  // excluded when seeking a late track and stopped assets cannot restart.
  function begin(voice) {
    const m = voice.waiting;
    if (!m || voice.paused || !voice.sound.loaded) return;
    voice.waiting = undefined;
    const late = Math.max(0,clock()-voice.asked-(m.delayMs ?? 0))/1000, at = (m.at ?? 0)+late;
    const info = voice.sound.info;
    if (!info.loop && (at >= info.seconds/(m.speed ?? 1) || (m.channel === 'effects' && late > .25))) {
      voices.delete(m.voice);
      return;
    }
    start({...m,at},voice.asked);
  }
  async function fetchSound(sound) {
    loading++;
    sound.loading = true;
    try {
      const {info} = sound;
      const data = info.bytes ? await load(info.id) : null;
      if (closed) return;
      if (info.bytes && data?.byteLength !== info.bytes) throw new Error('Incomplete sound');
      post({op:'asset',asset:{...info,...data && {data:new Uint8Array(data)}}});
      sound.loaded = true;
      for (const v of voices.values()) if (v.sound === sound) begin(v);
    } catch {
      for (const [id,v] of voices) if (v.sound === sound) voices.delete(id);
    } finally {
      sound.loading = false;
      loading--;
      queueMicrotask(pump);
    }
  }
  function pump() {
    while (!closed && queue.size && loading < 4) {
      const [sound] = queue;
      queue.delete(sound);
      fetchSound(sound);
    }
  }

  return {
    close, context, node, get worklet() { return !node.here; },
    get voices() { return voices.size; },
    get blocked() { return pending >= 8; },
    receive(m) {
      if (closed || !m || typeof m !== 'object') return;
      if (m.op === 'ready') {
        if (sounds.size || !Array.isArray(m.sounds) || m.sounds.length > 1024) return;
        let total = 0;
        for (const info of m.sounds) {
          if (typeof info?.id !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(info.id) ||
              !channel(info.channel) || !Number.isFinite(info.seconds) || info.seconds <= 0 ||
              !['sample','synth','module','fm'].includes(info.kind) || sounds.has(info.id)) return lost();
          if (info.bytes !== undefined && (!Number.isSafeInteger(info.bytes) || info.bytes <= 0 ||
              (total += info.bytes) > 32*1024*1024)) return lost();
          sounds.set(info.id,{info});
        }
        // Prime effects while leaving the larger tracker files on demand.
        for (const sound of sounds.values()) if (sound.info.channel === 'effects') queue.add(sound);
        pump();
        return;
      }
      if (m.op === 'clear') { voices.clear(); post({op:'clear'}); return; }
      const id = m.voice;
      if (!Number.isSafeInteger(id) || id < 1) return;
      if (m.op === 'open' || m.op === 'start') {
        if (voices.has(id) || voices.size >= 18 || !channel(m.channel) || !finite(m.level,0,1) ||
            !optional(m.gain,0,4) || !optional(m.pan,-1,1) || !optional(m.speed,.25,4) || !optional(m.at,0,1e6)) return;
        if (m.op === 'open') {
          voices.set(id,{stream:true});
          post({op:'open',voice:id,channel:m.channel,level:m.level,gain:m.gain});
          return;
        }
        if (!optional(m.delayMs,0,1000) || !optional(m.maxLateMs,0,1000)) return;
        const sound = sounds.get(m.asset);
        if (!sound) return;
        // A tick cue is useful now. Prime a cold asset for the next hit
        // without keeping this one alive until a download completes.
        if (m.transient === true && !sound.loaded) {
          if (!sound.loading) { queue.add(sound); pump(); }
          return;
        }
        const message = {op:'start',voice:id,asset:m.asset,channel:m.channel,level:m.level,gain:m.gain,pan:m.pan,speed:m.speed,at:m.at};
        if (m.delayMs) message.delayMs = m.delayMs;
        if (m.maxLateMs !== undefined) message.maxLateMs = m.maxLateMs;
        const voice = {sound,asked:clock()};
        voices.set(id,voice);
        if (sound.loaded) return start(message,voice.asked);
        voice.waiting = message;
        if (!sound.loading) { queue.add(sound); pump(); }
        return;
      }
      const voice = voices.get(id);
      if (!voice) return;
      if (m.op === 'push') {
        if (!voice.stream || pending >= 8 || !(m.samples instanceof Int16Array) || !m.samples.length ||
            m.samples.length%2 || !Number.isInteger(m.rate) || !finite(m.rate,4000,192000) || m.samples.length > m.rate) return;
        const samples = Int16Array.from(m.samples);
        if (!node.here) pending++;
        return post({op:'push',voice:id,samples,rate:m.rate},[samples.buffer]);
      }
      if (m.op === 'ended') { voices.delete(id); return; }
      if (!['stop','pause','resume','level','adjust'].includes(m.op) || m.op === 'level' && !finite(m.level,0,1) ||
          m.op === 'adjust' && !(finite(m.gain,0,4) && finite(m.pan,-1,1))) return;
      if (m.op === 'stop') voices.delete(id);
      if (!voice.waiting) return post({op:m.op,voice:id,level:m.level,gain:m.gain,pan:m.pan,immediate:m.immediate === true});
      if (m.op === 'pause' && !voice.paused) { voice.paused = true; voice.at = clock(); }
      if (m.op === 'resume' && voice.paused) { voice.paused = false; voice.asked += clock()-voice.at; begin(voice); }
      if (m.op === 'level') voice.waiting.level = m.level;
      if (m.op === 'adjust') Object.assign(voice.waiting,{gain:m.gain,pan:m.pan});
    },
  };
}

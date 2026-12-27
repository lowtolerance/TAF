import {createAudio} from '../services/audio.js';
import {audioPort} from '../session/audio-port.js';

const apc = body => '\x1b_SyncTERM:'+body+'\x1b\\';
const command = body => apc('A;'+body);
const replies = new Map([
  ['\x1b[=7;100;0n','synth'], ['\x1b[=7;100;1n','synth'],
  ['\x1b[=7;101;1;2;0n','no-wav'], ['\x1b[=7;101;1;2;1n','wav'],
]);

// Strip only complete replies, preserving byte encoding and adjacent input.
// A lone Esc must still reach the keyboard decoder promptly.
function reader(report) {
  let pending='', timer, forward;
  function flush() {
    clearTimeout(timer);
    const value=pending;
    pending='';
    if (value) forward(value);
  }
  return {
    flush,
    input(data,emit) {
      const binary=typeof data!=='string';
      const text=binary ? Buffer.from(data).toString('latin1') : data;
      forward=s=>emit(binary ? Buffer.from(s,'latin1') : s);
      clearTimeout(timer);
      const input=pending+text;
      pending='';
      let start=0, output='';
      for (;;) {
        const i=input.indexOf('\x1b',start);
        if (i<0) { output+=input.slice(start); break; }
        output+=input.slice(start,i);
        const prefix=input.slice(i,i+20);
        let match;
        for (const key of replies.keys()) {
          if (prefix.startsWith(key)) { match=key; break; }
          if (key.startsWith(prefix)) { pending=prefix; break; }
        }
        if (pending) { timer=setTimeout(flush,60); break; }
        if (match) { report(replies.get(match)); start=i+match.length; }
        else { output+='\x1b'; start=i+1; }
      }
      if (output) forward(output);
    },
  };
}

function patch(asset,wav) {
  const gain=asset?.gain ?? 1;
  if (!Number.isFinite(gain) || gain<=0 || gain>1) return;
  const s=asset?.synth;
  if (s) {
    const wave=new Map([['sine','SIN'],['square','SQ'],['saw','SAW']]).get(s.wave);
    const freq=s.freq ?? 440;
    const times=[s.attack ?? .002,s.hold ?? .04,s.decay ?? .15];
    if (!wave || !Number.isFinite(freq) || freq<10 || freq>12000 ||
        !times.every(v=>Number.isFinite(v) && v>=0)) return;
    const ms=Math.round(times.reduce((a,b)=>a+b)*1000);
    if (ms<1 || ms>5000) return;
    return {ms,gain,load:slot=>'Synth;S='+slot+';W='+wave+';F='+Math.round(freq)+';T='+ms};
  }
  if (!wav || !(asset.sample instanceof Uint8Array) || asset.sample.length>8192) return;
  const b=Buffer.from(asset.sample);
  const tag=i=>b.toString('latin1',i,i+4);
  if (b.length<46 || tag(0)!=='RIFF' || b.readUInt32LE(4)!==b.length-8 || tag(8)!=='WAVE' ||
      tag(12)!=='fmt ' || b.readUInt32LE(16)!==16 || b.readUInt16LE(20)!==1 ||
      b.readUInt16LE(34)!==16 || tag(36)!=='data' || b.readUInt32LE(40)!==b.length-44) return;
  const rate=b.readUInt32LE(24), channels=b.readUInt16LE(22);
  if (![1,2].includes(channels) || rate<8000 || rate>48000 || (b.length-44)%(channels*2) ||
      b.readUInt16LE(32)!==channels*2 || b.readUInt32LE(28)!==rate*channels*2) return;
  const ms=Math.ceil((b.length-44)*500/(rate*channels));
  const data=b.toString('base64');
  return {ms,gain,load:slot=>'LoadBlob;S='+slot+';'+data};
}

// Attach before runApp. The host owns the bank, consent and terminal.
export async function createSyncTermAudio(session,{granted,consent,sounds={},timeout=750}={}) {
  const silent=()=>createAudio();
  if (granted!==true || consent!==true) return silent();
  let finish, ready=false, wav=false, service;
  const probe=new Promise(resolve=>{finish=resolve;});
  const filter=reader(kind=>{
    ready=true;
    if (kind==='wav') wav=true;
    if (kind!=='synth' || !samples) finish();
  });
  const entries=Object.entries(sounds ?? {}).slice(0,128);
  const samples=entries.some(([,a])=>a?.sample instanceof Uint8Array);
  filter.suspend=()=>{ filter.flush(); service?.stopAll(); };
  const port=session[audioPort](filter);
  if (!port) return silent();
  function cleanup() {
    finish();
    port.detach();
    filter.flush();
    session.signal.removeEventListener('abort',cleanup);
  }
  session.signal.addEventListener('abort',cleanup,{once:true});
  const timer=setTimeout(finish,Math.max(1,Math.min(timeout,2000)));
  const query=apc('Q;libsndfile')+(samples ? apc('Q;libsndfileFormat;1;2') : '');
  if (!port.write(Buffer.from(query))) finish();
  await probe;
  clearTimeout(timer);
  // Stop intercepting escape prefixes as soon as negotiation finishes.
  filter.flush();
  filter.input=(data,emit)=>emit(data);
  const bank=new Map();
  if (ready && !session.closed && !session.transferring) for (const [id,asset] of entries) {
    const p=patch(asset,wav);
    if (p) bank.set(id,{...p,loop:asset.loop===true});
  }
  if (!bank.size) { cleanup(); return silent(); }
  const voices=new Map(), free=[5,4,3,2];
  const volume=(c,level)=>command('Volume;C='+c+';V='+Math.round(level*25));
  function release(token) {
    const v=voices.get(token);
    if (!v) return;
    clearTimeout(v.timer);
    voices.delete(token);
    free.push(v.c);
    return v;
  }
  const adapter={
    start(token,id,end,{level}) {
      const p=bank.get(id), c=free.pop();
      const bytes=command(p.load(240+c))+volume(c,level*p.gain)+
        command('Queue;C='+c+';S='+(240+c)+(p.loop?';L':''));
      if (!port.write(Buffer.from(bytes))) { free.push(c); end(); return; }
      const timer=p.loop ? undefined : setTimeout(()=>{release(token);end();},p.ms);
      voices.set(token,{timer,c,gain:p.gain});
    },
    stop(token) {
      const v=release(token);
      if (v) session.control(Buffer.from(command('Flush;C='+v.c)));
    },
    setLevel(token,level) {
      const v=voices.get(token);
      if (v) port.write(Buffer.from(volume(v.c,level*v.gain)));
    },
  };
  service=createAudio({granted,consent,effects:true,ambience:true,assets:[...bank.keys()],adapter,signal:session.signal});
  return Object.freeze({...service,get supported(){return service.supported;},get muted(){return service.muted;},
    dispose(){service.dispose();cleanup();}});
}

import {createHash} from 'node:crypto';
import {createAudio} from '../services/audio.js';
import {audioPort} from '../session/audio-port.js';

const apc = body => '\x1b_SyncTERM:'+body+'\x1b\\';
const command = body => apc('A;'+body);
const listing='\x1b_SyncTERM:C;L\n', st='\x1b\\';
const replies = new Map([
  ['\x1b[=7;103;0n','no-module'], ['\x1b[=7;103;1n','module'],
  ['\x1b[=7;0;0n','idle'],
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
        if (prefix.startsWith(listing)) {
          const end=input.indexOf(st,i+listing.length);
          if (end<0 && input.length-i<=256) { pending=input.slice(i); break; }
          if (end>=0) {
            report('list',input.slice(i+listing.length,end));
            start=end+st.length;
            continue;
          }
        } else if (listing.startsWith(prefix)) { pending=prefix; break; }
        let match;
        for (const key of replies.keys()) {
          if (prefix.startsWith(key)) { match=key; break; }
          if (key.startsWith(prefix)) { pending=prefix; break; }
        }
        if (pending) break;
        if (match) { report(replies.get(match)); start=i+match.length; }
        else { output+='\x1b'; start=i+1; }
      }
      // All incomplete prefixes, including the first byte of an APC,
      // must eventually fall through to the ordinary key decoder.
      if (pending) timer=setTimeout(flush,60);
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
  return {ms,gain,bytes:b,ext:"wav",load:slot=>'LoadBlob;S='+slot+';'+data};
}


// The filename never comes from an app. MD5 is only the CTerm listing
// checksum. Use the complete SHA-256 content identity for the actual path.
function cached(p) {
  const hash=algorithm=>createHash(algorithm).update(p.bytes).digest('hex');
  const name='taf-'+hash('sha256')+'.'+p.ext;
  return {...p,name,checksum:hash('md5'),stored:false};
}
function tracker(asset) {
  const b=asset?.module;
  if (!(b instanceof Uint8Array) || b.length>45000 || b.length<80) return;
  const bytes=Buffer.from(b), text=(i,n)=>bytes.toString('latin1',i,i+n);
  let ext;
  if (bytes.length>=336 && text(0,17)==='Extended Module: ') ext='xm';
  else if (bytes.length>=96 && text(44,4)==='SCRM') ext='s3m';
  else if (bytes.length>=1084 && /^(M\.K\.|M!K!|[1-9]CHN|\d\dCH)$/.test(text(1080,4))) ext='mod';
  const gain=asset.gain ?? 1;
  if (ext && Number.isFinite(gain) && gain>0 && gain<=1) return {bytes,ext,gain,music:true};
}

// Attach before runApp. The host owns the bank, consent and terminal.
export async function createSyncTermAudio(session,{granted,consent,sounds={},timeout=750,cache=true}={}) {
  const silent=()=>createAudio();
  if (granted!==true || consent!==true) return silent();
  const entries=Object.entries(sounds ?? {}).filter(([id])=>/^[a-z][a-z0-9.-]{0,63}$/.test(id)).slice(0,128);
  const samples=entries.some(([,a])=>a?.sample instanceof Uint8Array);
  const modules=cache && entries.some(([,a])=>a?.module instanceof Uint8Array);
  let finish,ready=false,wav=false,music=false,service,current,disposed=false;
  const requests=new Set(['synth',...(samples?['wav']:[]),...(modules?['module']:[])]);
  const bank=new Map(), files=new Map(), voices=new Map(), free=[5,4,3,2];
  let remaining=0;
  const filter=reader((kind,line)=>{
    if (kind==='idle') {
      const v=voices.get(current);
      if (v) {
        if (!v.loop) { release(current); v.end(); }
        else if (!v.timer) {
          // Coalesce duplicate idle notifications and bound retries when
          // the terminal cannot decode a particular file.
          v.timer=setTimeout(()=>{
            if (!release(v.token)) return;
            start(v.token,v.id,v.end,v.options);
          },Math.max(0,250-(performance.now()-v.started)));
        }
      }
      return;
    }
    if (kind==='list') {
      if (!remaining) return;
      const [name,sum]=line.trimEnd().split('\t');
      const p=files.get(name);
      if (p && sum?.toLowerCase()===p.checksum) p.stored=true;
      if (!--remaining) finish();
      return;
    }
    if (!requests.delete(kind.replace('no-',''))) return;
    ready=true;
    if (kind==='wav') wav=true;
    if (kind==='module') music=true;
    if (!requests.size) finish();
  });
  filter.suspend=()=>{ filter.flush(); service?.stopAll(); };
  const port=session[audioPort](filter);
  if (!port) return silent();
  function cleanup() {
    disposed=true;
    finish?.();
    port.detach();
    filter.flush();
    session.signal.removeEventListener('abort',cleanup);
  }
  session.signal.addEventListener('abort',cleanup,{once:true});
  async function ask(query) {
    const probe=new Promise(resolve=>{finish=resolve;});
    const timer=setTimeout(finish,Math.max(1,Math.min(timeout,2000)));
    if (!port.write(Buffer.from(query))) finish();
    await probe;
    clearTimeout(timer);
  }
  await ask(apc('Q;libsndfile')+(samples?apc('Q;libsndfileFormat;1;2'):'')+(modules?apc('Q;module'):''));
  requests.clear();
  let budget=128*1024;
  if (ready && !disposed && !session.transferring) for (const [id,asset] of entries) {
    let p=music && tracker(asset) || patch(asset,wav);
    if (!p) continue;
    if (cache && p.bytes) {
      if (files.size>=16 || p.bytes.length>budget) continue;
      budget-=p.bytes.length;
      try { p=cached(p); } catch { if (p.music) continue; }
      if (p.name) {
        if (!files.has(p.name)) files.set(p.name,p);
        p.file=files.get(p.name);
      }
    }
    bank.set(id,{...p,loop:asset.loop===true});
  }
  if (files.size) {
    remaining=files.size;
    await ask([...files.keys()].map(name=>apc('C;L;'+name)).join(''));
  }
  if (disposed || session.transferring || !bank.size) { cleanup(); return silent(); }
  filter.flush();
  const hasMusic=[...bank.values()].some(p=>p.music);
  const effects=[...bank.values()].some(p=>!p.music);
  if (!hasMusic && !remaining) filter.input=(data,emit)=>emit(data);
  const volume=(c,level)=>command('Volume;C='+c+';V='+Math.round(level*25));
  function release(token) {
    const v=voices.get(token);
    if (!v) return;
    clearTimeout(v.timer);
    voices.delete(token);
    if (v.c===0) current=undefined;
    else free.push(v.c);
    return v;
  }
  function start(token,id,end,options) {
    const p=bank.get(id);
    if (Boolean(p.music)!==(options.channel==='music') || (p.music?current!==undefined:!free.length)) return end();
    const c=p.music?0:free.pop();
    const store=p.file && !p.file.stored ? apc('C;S;'+p.name+';'+p.bytes.toString('base64')) : '';
    const play=p.music ? command('QueueModule;'+p.name)+command('Update;C=0') :
      command(p.file?'Load;S='+(240+c)+';'+p.name:p.load(240+c))+
      command('Queue;C='+c+';S='+(240+c)+(p.loop?';L':''));
    if (!port.write(Buffer.from(store+volume(c,options.level*p.gain)+play))) {
      if (c) free.push(c);
      end();
      return;
    }
    if (p.file) p.file.stored=true;
    if (!c) current=token;
    const timer=c && !p.loop ? setTimeout(()=>{release(token);end();},p.ms) : undefined;
    voices.set(token,{timer,c,started:performance.now(),gain:p.gain,token,id,end,options,loop:p.loop});
  }
  const adapter={
    get blocked() { return port.blocked; },
    start,
    stop(token) {
      const v=release(token);
      if (v) session.control(Buffer.from(command('Flush;C='+v.c)));
    },
    setLevel(token,level) {
      const v=voices.get(token);
      if (v) {
        v.options={...v.options,level};
        port.write(Buffer.from(volume(v.c,level*v.gain)));
      }
    },
  };
  service=createAudio({granted,consent,effects,ambience:effects,music:hasMusic,limit:hasMusic?5:4,
    assets:[...bank.keys()],adapter,signal:session.signal});
  return Object.freeze({...service,get blocked(){return service.blocked;},get supported(){return service.supported;},get muted(){return service.muted;},
    dispose(){service.dispose();cleanup();}});
}

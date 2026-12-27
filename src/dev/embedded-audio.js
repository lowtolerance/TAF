import {createAudio} from '../services/audio.js';
import {cues} from './web/percussion.js';

// Keep entry imports inside the trusted preview worker. Send only a bounded
// subset of the audio descriptors, never their original backing stores.
function descriptors(sounds) {
  const bank=Object.create(null);
  let bytes=128*1024;
  for (const [id,a] of Object.entries(sounds ?? {}).slice(0,128)) {
    if (!/^[a-z][a-z0-9.-]{0,63}$/.test(id) || !a) continue;
    const item={loop:a.loop===true,gain:Number.isFinite(a.gain)?a.gain:1};
    if (a.synth && ['sine','square','saw'].includes(a.synth.wave)) {
      item.synth={wave:a.synth.wave};
      for (const k of ['freq','attack','hold','decay']) if (Number.isFinite(a.synth[k])) item.synth[k]=a.synth[k];
    } else {
      const key=a.module?'module':'sample',data=a[key];
      if (!(data instanceof Uint8Array) || data.length>bytes || data.length>(key==='module'?45000:8192)) continue;
      item[key]=new Uint8Array(data);
      bytes-=data.length;
    }
    bank[id]=item;
  }
  if (!sounds) for (const [id,ms] of Object.entries(cues)) {
    bank[id]={synth:{wave:'sine',freq:{kick:90,snare:220,hat:1200,clap:500}[id],attack:0,hold:0,decay:ms/1000}};
  }
  return bank;
}

export async function workerAudio(port,sounds) {
  const bank=descriptors(sounds);
  const live=new Map(), voices=new Map();
  let serial=0;
  const grant=await new Promise(resolve=>{
    function receive(message) {
      if (message.type==='audioGrant' || message.type==='close') {
        port.off('message',receive);
        resolve(message);
      }
    }
    port.on('message',receive);
    port.postMessage({type:'audioBank',bank});
  });
  const send=data=>port.postMessage({type:'cue',...data});
  function ended({type,voice}) {
    if (type!=='cueEnd') return;
    const token=voices.get(voice);
    voices.delete(voice);
    live.get(token)?.end();
    live.delete(token);
  }
  port.on('message',ended);
  const service=createAudio({granted:true,consent:true,assets:Object.keys(bank),limit:5,
    effects:grant.effects,ambience:grant.ambience,music:grant.music,
    adapter:{
      start(token,id,end,{channel,level}) {
        const voice=++serial;
        live.set(token,{voice,end,channel});
        voices.set(voice,token);
        send({op:'start',voice,id,channel,level});
      },
      stop(token) {
        const v=live.get(token);
        if (!v) return;
        live.delete(token);
        voices.delete(v.voice);
        send({op:'stop',voice:v.voice});
      },
      setLevel(token,level) {
        const {voice,channel}=live.get(token);
        send({op:'level',voice,channel,level});
      },
    }});
  return {service,dispose(){port.off('message',ended);service.dispose();}};
}

// The parent owns the terminal and revalidates every request. A stopped or
// stale worker cannot retain handles after the preview exits.
export function audioBridge(worker,openAudio) {
  let closed=false, opening=false, audio, timer, paused=false;
  const voices=new Map();
  function finish(voice) {
    voices.delete(voice);
    if (!closed) worker.postMessage({type:'cueEnd',voice});
    if (!voices.size) { clearInterval(timer);timer=undefined; }
  }
  function sweep() {
    for (const [voice,v] of voices) if (!v.active) finish(voice);
  }
  function silence() {
    for (const v of voices.values()) v.stop();
    sweep();
  }
  return {
    pause(value) { paused=value; if (value) silence(); },
    close() { closed=true;clearInterval(timer);audio?.dispose();voices.clear(); },
    async receive(m) {
      if (closed) return;
      if (m.type==='audioBank' && !opening) {
        opening=true;
        try { audio=await openAudio(m.bank); } catch { /* silent preview */ }
        if (closed) return audio?.dispose();
        worker.postMessage({type:'audioGrant',effects:audio?.supports('effects'),
          ambience:audio?.supports('ambience'),music:audio?.supports('music')});
        return;
      }
      const {voice,id,op,channel,level}=m;
      if (m.type!=='cue' || !Number.isSafeInteger(voice) || voice<1) return;
      if (op==='stop') { voices.get(voice)?.stop();finish(voice);return; }
      if (paused || !audio || !['effects','music','ambience'].includes(channel) ||
          !Number.isFinite(level) || level<0 || level>1) return finish(voice);
      if (op==='level' && voices.has(voice)) return audio.setLevel(channel,level);
      if (op!=='start' || voices.has(voice)) return;
      if (voices.size>=5 || typeof id!=='string' || !audio.setLevel(channel,level)) return finish(voice);
      const v=audio.play(id,{channel});
      if (!v.active) return finish(voice);
      voices.set(voice,v);
      timer??=setInterval(sweep,40);
    },
  };
}

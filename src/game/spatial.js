// G7. One listener per mix. No decoder, audio device, clocks or host grants
// here. The same spatial query drives terminal captions and stereo samples.
const origin=Object.freeze({x:0,y:0,z:0});
const north={x:0,y:-1,z:0}, above={x:0,y:0,z:1};
const compass=['N','NE','E','SE','S','SW','W','NW'];
const channels=['effects','ambience','voice','music'];
const clamp=(value,low,high)=>Math.max(low,Math.min(value,high));

function check(ok,key) {
  if (!ok) throw RangeError('Invalid spatial audio '+key);
}
function number(value,key,min=0,max=1) {
  check(Number.isFinite(value) && value>=min && value<=max,key);
  return value;
}
function integer(value,key,min,max) {
  check(Number.isInteger(value),key);
  return number(value,key,min,max);
}
function name(value) {
  check(typeof value==='string' && /^[a-zA-Z0-9_.-]{1,64}$/.test(value),'id');
  return value;
}
function point({x,y,z=0}) {
  for (const value of [x,y,z]) number(value,'vector',-1e9,1e9);
  return Object.freeze({x,y,z});
}
function unit({x,y,z}) {
  const length=Math.hypot(x,y,z);
  check(length>1e-9,'listener orientation');
  return {x:x/length,y:y/length,z:z/length};
}
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;

function ears({position,velocity=origin,forward=north,up=above}) {
  const front=unit(point(forward));
  const right=unit(cross(unit(point(up)),front));
  return {position:point(position),velocity:point(velocity),front,right,up:cross(front,right)};
}
function emitter({position,velocity=origin,label='Sound',bus='effects',range=bus==='voice'?12:32,
  gain=1,priority=0,loop=false,zone}) {
  check(channels.includes(bus),'bus');
  check(typeof label==='string' && /^[ -~]{1,48}$/.test(label),'label');
  check(typeof loop==='boolean','loop');
  check(bus!=='voice' || position!==undefined,'voice position');
  check(zone===undefined || (bus==='ambience' && loop && name(zone)),'ambience zone');
  return {position:position===undefined ? null : point(position),velocity:point(velocity),
    label,bus,range:number(range,'range',.001,1e6),gain:number(gain,'gain'),
    priority:integer(priority,'priority',0,255),loop,zone};
}
function acoustics({speedOfSound=343,occlusion}) {
  check(occlusion===undefined || typeof occlusion==='function','occlusion test');
  return {speed:number(speedOfSound,'speed of sound',1,1e6),occlusion};
}

function locate(listener,source,{speed,occlusion},enabled=true) {
  const {position:to,label,bus,range}=source;
  let gain=enabled ? source.gain : 0;
  let pan=0,rate=1,blocked=0,distance=0,direction='HERE';
  if (to) {
    const from=listener.position;
    const x=to.x-from.x,y=to.y-from.y,z=to.z-from.z;
    distance=Math.hypot(x,y,z);
    if (distance>0) {
      const ray={x:x/distance,y:y/distance,z:z/distance};
      pan=clamp(dot(ray,listener.right),-1,1);
      const elevation=dot(ray,listener.up);
      const heading=Math.round(Math.atan2(pan,dot(ray,listener.front))*4/Math.PI);
      direction=Math.abs(elevation)>Math.SQRT1_2 ? (elevation>0?'UP':'DOWN') : compass[(heading+8)%8];
      // Only radial velocity changes pitch. Avoid a singularity for an
      // object moving as fast as sound and bound the resampling workload.
      const radial=v=>Math.max(.05*speed,speed+dot(v,ray));
      rate=clamp(radial(listener.velocity)/radial(source.velocity),.5,2);
      const near=Math.min(1,range/2);
      if (distance>near) gain*=near/distance*Math.max(0,(range-distance)/(range-near));
      if (gain && occlusion) blocked=number(occlusion(from,to),'occlusion');
      gain*=1-blocked;
    }
  }
  const hint=to ? ' '+direction+' '+Math.round(distance)+'m' : '';
  return Object.freeze({label,bus,direction,distance,pan,gain,rate,occlusion:blocked,
    left:gain*Math.sqrt((1-pan)/2),right:gain*Math.sqrt((1+pan)/2),
    delayMs:distance*1000/speed,audible:gain>0,
    caption:gain ? label+hint+(blocked?' (muffled)':'') : ''});
}

export function spatialCue(listener,source,options={}) {
  return locate(ears(listener),emitter(source),acoustics(options));
}

function regions(zones,wet) {
  check(Array.isArray(zones) && zones.length<=64,'zones');
  const ids=new Set();
  const ordered=Array.from(zones,({id,min,max,priority=0,reverb=wet})=>{
    check(!ids.has(name(id)),'duplicate zone');
    ids.add(id);
    const a=point(min),b=point(max);
    const flat=min.z===undefined && max.z===undefined;
    check(a.x<b.x && a.y<b.y && (flat || (min.z!==undefined && max.z!==undefined && a.z<b.z)),'zone bounds');
    return {id,priority:integer(priority,'zone priority',0,255),reverb:number(reverb,'reverb'),
      contains:({x,y,z})=>x>=a.x && x<b.x && y>=a.y && y<b.y && (flat || (z>=a.z && z<b.z))};
  }).sort((a,b)=>b.priority-a.priority);
  const outside={id:null,reverb:wet};
  return {ids,at:p=>ordered.find(zone=>zone.contains(p))??outside};
}

// Two coupled delay lines. The feedback matrix is a scaled orthogonal
// transform so each reflection loses energy. Keep each bus's tail private.
function room(sampleRate) {
  const left=new Float32Array(Math.round(sampleRate*.029));
  const right=new Float32Array(Math.round(sampleRate*.037));
  let l=0,r=0;
  return {
    clear() { left.fill(0); right.fill(0); l=r=0; },
    apply(buffer,wet) {
      for (let i=0;i<buffer.length;i+=2) {
        const a=left[l], b=right[r];
        left[l]=buffer[i]+.43*(a+b);
        right[r]=buffer[i+1]+.43*(b-a);
        buffer[i]+=a*wet;
        buffer[i+1]+=b*wet;
        l=(l+1)%left.length;
        r=(r+1)%right.length;
      }
    },
  };
}

function mixVoice(v,buffer,cue) {
  const {samples,sound}=v;
  const start=Math.min(v.wait,buffer.length/2);
  v.wait-=start;
  // Linear interpolation keeps fractional playback position across blocks.
  // Material between listener and source also rolls off the high end.
  const coefficient=1-.94*cue.occlusion;
  for (let i=start*2;i<buffer.length;i+=2) {
    const k=Math.floor(v.position), a=samples[k];
    const b=samples[k+1]??(sound.loop ? samples[0] : 0);
    const sample=a+(b-a)*(v.position-k);
    v.filtered+=coefficient*(sample-v.filtered);
    buffer[i]+=v.filtered*cue.left;
    buffer[i+1]+=v.filtered*cue.right;
    v.position+=cue.rate;
    if (v.position>=samples.length) {
      if (!sound.loop) return false;
      v.position%=samples.length;
    }
  }
  return true;
}

export function createSpatialMixer(options={}) {
  const {sampleRate=48000,maxVoices=16,listener={position:origin},zones=[],reverb=0}=options;
  integer(sampleRate,'sample rate',8000,96000);
  integer(maxVoices,'voice limit',1,32);
  const model=acoustics(options);
  const space=regions(zones,number(reverb,'reverb'));
  let receiver=ears(listener), zone=space.at(receiver.position), serial=0;
  const tails={effects:room(sampleRate),ambience:room(sampleRate)};
  const levels={master:1,effects:1,music:1,voice:1,ambience:1};
  const pool=new Map();
  const hear=s=>locate(receiver,s,model,s.zone===undefined || s.zone===zone.id);
  function clearRoom() {
    tails.effects.clear();
    tails.ambience.clear();
  }
  function listen(next) {
    receiver=ears(next);
    const current=space.at(receiver.position);
    if (current!==zone) clearRoom();
    zone=current;
  }
  function play(source,pulse) {
    const sound=emitter(source);
    check(sound.zone===undefined || space.ids.has(sound.zone),'unknown zone');
    const cue=hear(sound);
    if (pulse===undefined) return {id:null,cue};
    check(pulse instanceof Float32Array && pulse.length>0 && pulse.length<=262144,'mono samples');
    if (!cue.audible && !(sound.loop && sound.bus==='ambience')) return {id:null,cue};
    let victim;
    if (pool.size===maxVoices) {
      // Map order resolves equal priorities in favour of newer events.
      for (const v of pool.values())
        if (!victim || v.sound.priority<victim.sound.priority) victim=v;
      if (sound.priority<victim.sound.priority) return {id:null,cue};
    }
    const samples=new Float32Array(pulse);
    for (let i=0;i<samples.length;i++) number(samples[i],'sample',-1,1);
    check(Number.isSafeInteger(serial+1),'voice id');
    if (victim) pool.delete(victim.id);
    const id=++serial;
    pool.set(id,{id,sound,samples,position:0,filtered:0,wait:Math.round(cue.delayMs*sampleRate/1000)});
    return {id,cue};
  }
  function move(id,position,velocity=origin) {
    const v=pool.get(id);
    if (!v) return false;
    v.sound={...v.sound,position:point(position),velocity:point(velocity)};
    return true;
  }
  function setBus(bus,level) {
    check(typeof bus==='string' && Object.hasOwn(levels,bus),'bus');
    levels[bus]=number(level,'level');
  }
  function render(frames) {
    integer(frames,'frame count',1,65536);
    // Check all host-provided occlusion values before consuming any audio.
    const voices=[...pool.values()].map(v=>[v,hear(v.sound)]);
    const output=new Float32Array(frames*2);
    const buffer=new Float32Array(frames*2);
    for (const bus of channels) {
      buffer.fill(0);
      for (const [v,cue] of voices) {
        if (v.sound.bus===bus && !mixVoice(v,buffer,cue)) pool.delete(v.id);
      }
      if (zone.reverb) tails[bus]?.apply(buffer,zone.reverb);
      for (let i=0;i<buffer.length;i++) output[i]+=buffer[i]*levels[bus];
    }
    for (let i=0;i<output.length;i++) output[i]=clamp(output[i]*levels.master,-1,1);
    return output;
  }
  function renderPCM(frames) {
    const samples=render(frames),out=new Int16Array(samples.length);
    for (let i=0;i<samples.length;i++) out[i]=Math.round(samples[i]*(samples[i]<0?32768:32767));
    return out;
  }
  return Object.freeze({
    sampleRate,listen,play,move,setBus,render,renderPCM,
    get zone() { return zone.id; },
    get active() { return pool.size; },
    cues:()=>[...pool.values()].map(v=>hear(v.sound)).filter(cue=>cue.audible),
    stop:id=>pool.delete(id),
    clear() { pool.clear(); clearRoom(); },
  });
}

// Purely a control signal. The host owns the tracks and playback clock.
export function createMusicDirector({layers,fadeTicks=12,hysteresis=.05}) {
  check(Array.isArray(layers) && layers.length>0 && layers.length<=32,'music layers');
  integer(fadeTicks,'fade duration',0,65535);
  number(hysteresis,'hysteresis');
  const ids=new Set();
  let last=-1;
  const tracks=Array.from(layers,({id,threshold})=>{
    check(!ids.has(name(id)) && number(threshold,'threshold')>last && (ids.size || threshold===0),'music sequence');
    ids.add(id);
    last=threshold;
    return {id,threshold,gain:threshold===0 ? 1 : 0};
  });
  let current=0,remaining=0;
  return Object.freeze({
    step(intensity) {
      number(intensity,'intensity');
      let next=current;
      while (next+1<tracks.length && intensity>=tracks[next+1].threshold) next++;
      while (next>0 && (intensity===0 || intensity<tracks[next].threshold-hysteresis)) next--;
      if (current!==next) {
        current=next;
        remaining=fadeTicks;
      }
      const levels=tracks.map((track,i)=>{
        const target=Number(i===current);
        track.gain=remaining>1 ? track.gain+(target-track.gain)/remaining : target;
        return {id:track.id,gain:track.gain};
      });
      if (remaining) remaining--;
      return {track:tracks[current].id,levels};
    },
  });
}

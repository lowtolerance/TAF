// A compiled library is shared. Every playback cursor and interrupted blend
// lives in ordinary JSON, so a restored character resumes on the same tick.
function check(ok,reason) {
  if (!ok) throw TypeError('Invalid animator '+reason);
}
function record(obj,allowed) {
  check(obj && typeof obj==='object' && [null,Object.prototype].includes(Object.getPrototypeOf(obj)),'record');
  for (const key of Reflect.ownKeys(obj)) {
    const field=Object.getOwnPropertyDescriptor(obj,key);
    check(typeof key==='string' && field.enumerable && Object.hasOwn(field,'value') &&
      (!allowed || allowed.includes(key)),'field');
  }
  return obj;
}
const count=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n) && n>=min && n<=max;
const finite=n=>Number.isFinite(n) && Math.abs(n)<=1e6;
function name(key) {
  check(typeof key==='string' && /^[a-zA-Z0-9_.:/-]{1,64}$/.test(key) &&
    !['__proto__','prototype','constructor'].includes(key),'name');
  return key;
}

function frameAt(clip,tick) {
  let lo=0, hi=clip.frames.length-1;
  while (lo<hi) {
    const mid=(lo+hi)>>1;
    if (tick<clip.frames[mid].end) hi=mid;
    else lo=mid+1;
  }
  return clip.frames[lo];
}

function mix(a,b,t) {
  if (t===0 || a===b) return a;
  if (t===1) return b;
  const d=b-a;
  const angle=a+t*(Math.abs(d)<=Math.PI ? d : Math.atan2(Math.sin(d),Math.cos(d)));
  // A long chain of interrupted shortest-arc blends may wind many turns.
  return finite(angle) ? angle : Math.atan2(Math.sin(angle),Math.cos(angle));
}

export function createAnimator(options) {
  const {initial,clips,fadeTicks=0,assets,rest={}}=record(options,['initial','clips','fadeTicks','assets','rest']);
  const library=new Map(), bones=new Set();
  check(count(fadeTicks,0,65535),'fade duration');
  const ids=Object.keys(record(clips));
  check(count(ids.length,1,1024),'clip count');
  let remaining=65536, anglesLeft=262144;
  function angles(source) {
    const out=Object.create(null);
    for (const key of Object.keys(record(source))) {
      bones.add(name(key));
      check(bones.size<=256 && --anglesLeft>=0 && finite(source[key]),'bone angle');
      out[key]=source[key] || 0;
    }
    return out;
  }
  const bind=angles(rest);

  for (const id of ids) {
    const def=record(clips[id],['loop','next','frames','animation','events']);
    const {loop=true,next,frames,animation,events=[]}=def;
    check(typeof loop==='boolean' && (!loop || next===undefined),'loop or next');
    check(Array.isArray(frames) && count(frames.length,1,4096) && Array.isArray(events) &&
      events.length<=4096 && (remaining-=frames.length+events.length)>=0,'key count');
    if (animation!==undefined) {
      check(assets && typeof assets.frame==='function','animation assets');
      assets.frame(name(animation),0);
    }
    const markers=new Map();
    function marker(at,label) {
      const list=markers.get(at)??[];
      check(list.length<16,'events per tick');
      list.push(name(label));
      markers.set(at,list);
    }
    let duration=0;
    const keys=Array.from(frames,source=>{
      const {ticks,sprite,root={},event,pose={}}=record(source,['ticks','sprite','root','event','pose']);
      check(count(ticks,1,65535),'key duration');
      if (sprite!==undefined) {
        check(animation===undefined,'mixed sprite sources');
        name(sprite);
        if (assets) assets.cell(sprite);
      }
      if (event!==undefined) marker(duration,event);
      const {x=0,y=0,z=0}=record(root,['x','y','z']);
      check(finite(x) && finite(y) && finite(z),'root motion');
      const start=duration;
      duration+=ticks;
      return {start,end:duration,ticks,sprite:sprite??null,pose:angles(pose),
        dx:x/ticks,dy:y/ticks,dz:z/ticks};
    });
    for (const source of events) {
      const {tick,name:label}=record(source,['tick','name']);
      check(count(tick,0,duration-1),'event tick');
      marker(tick,label);
    }
    library.set(name(id),{loop,next,animation,frames:keys,markers,duration});
  }

  function lookup(id) {
    const clip=library.get(id);
    check(clip,'clip');
    return clip;
  }
  lookup(initial);
  for (const clip of library.values()) if (clip.next!==undefined) lookup(clip.next);

  function read(previous) {
    const {version,clip,tick,elapsed,fade}=record(previous,['version','clip','tick','elapsed','fade']);
    const def=lookup(clip);
    check(version===1 && count(tick) && count(elapsed,0,tick) &&
      (def.loop || elapsed<=def.duration),'cursor');
    const state={version,clip,tick,elapsed,fade:null};
    if (fade!==null) {
      const {duration,pose,sprite}=record(fade,['duration','pose','sprite']);
      check(elapsed>0 && count(duration,elapsed+1,65535) && (def.loop || duration<=def.duration),'blend');
      if (sprite!==null) name(sprite);
      check(Object.keys(record(pose)).length===bones.size,'blend pose');
      for (const bone of bones) check(Object.hasOwn(pose,bone) && finite(pose[bone]),'blend angle');
      state.fade={duration,pose:{...pose},sprite};
    }
    return state;
  }

  function view({clip,elapsed,fade}) {
    const def=lookup(clip);
    const at=Math.max(0,elapsed-1)%def.duration;
    const frame=frameAt(def,at);
    const following=frame.end<def.duration ? frameAt(def,frame.end) : def.loop ? def.frames[0] : frame;
    const fraction=(at-frame.start)/frame.ticks;
    const targetSprite=def.animation===undefined ? frame.sprite : assets.frame(def.animation,at);
    const weight=fade ? elapsed/fade.duration : 1;
    const pose={};
    for (const bone of bones) {
      const a=frame.pose[bone]??bind[bone]??0, b=following.pose[bone]??bind[bone]??0;
      const angle=mix(a,b,fraction);
      pose[bone]=fade ? mix(fade.pose[bone],angle,weight) : angle;
    }
    return {clip,pose,sprite:weight<.5 ? fade.sprite : targetSprite,
      sourceSprite:fade?.sprite??null,targetSprite,weight,finished:!def.loop && elapsed===def.duration};
  }

  function step(previous,options={}) {
    const state=read(previous);
    const {ticks=1,clip=state.clip,restart=false,fadeTicks:blend=fadeTicks}=
      record(options,['ticks','clip','restart','fadeTicks']);
    check(count(ticks,1,4096) && count(state.tick+ticks) && typeof restart==='boolean' &&
      count(blend,0,65535),'step');
    const events=[],root={x:0,y:0,z:0};
    function enter(id,requested) {
      const def=lookup(id);
      const duration=def.loop ? requested : Math.min(requested,def.duration);
      // Freeze the last mixed pose, so interrupting another fade has no pop.
      const old=duration>1 ? view(state) : null;
      state.fade=old ? {duration,pose:old.pose,sprite:old.sprite} : null;
      state.clip=id;
      state.elapsed=0;
    }
    if (restart || clip!==state.clip) enter(clip,blend);
    for (let i=0;i<ticks;i++,state.tick++) {
      let def=lookup(state.clip);
      if (!def.loop && state.elapsed===def.duration) {
        if (def.next===undefined) continue;
        enter(def.next,fadeTicks);
        def=lookup(state.clip);
      }
      const at=state.elapsed%def.duration, frame=frameAt(def,at);
      // Gameplay belongs to the destination, including during a visual fade.
      root.x+=frame.dx;
      root.y+=frame.dy;
      root.z+=frame.dz;
      for (const label of def.markers.get(at)??[])
        events.push({name:label,clip:state.clip,tick:state.tick});
      state.elapsed++;
      if (state.elapsed===state.fade?.duration) state.fade=null;
    }
    return {...view(state),state,root,events};
  }

  return Object.freeze({
    start:()=>({version:1,clip:initial,tick:0,elapsed:0,fade:null}),
    sample:state=>view(read(state)),step,
  });
}

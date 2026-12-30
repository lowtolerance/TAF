// One clock drives the picture, the tune and the sound. It counts physics
// steps. At full speed 11,025 pass each second and a string is a pitch. Slow
// it 256 times and the same numbers are something you can watch.
import {RATE} from './string.js';

export const OUT=44100, SLOWEST=1/256;
// DADGAD, highest string first, as in tablature.
export const strings=[['D4',293.66],['A3',220],['G3',196],['D3',146.83],['A2',110],['D2',73.42]]
  .map(([name,hz],i)=>({name,hz,pan:0.42-0.17*i}));

// [string, fret] pairs in eighths. String 0 is the highest.
const tune=[
  [5,0],[3,0],[1,0],[2,0],[4,0],[3,0],[0,0],[1,0],
  [5,0],[3,0],[2,2],[1,0],[4,0],[3,0],[0,2],[0,0],
  [4,2],[2,2],[1,0],[0,0],[4,2],[2,2],[0,4],[1,0],
  [5,5],[3,0],[2,4],[1,0],[5,5],[3,0],[0,0],[2,4],
  [5,0],[3,0],[1,0],[0,4],[4,0],[3,0],[0,2],[1,0],
  [5,0],[3,0],[2,2],[0,0],[4,0],[3,0],[1,2],[1,0],
  [4,0],[3,2],[2,0],[0,2],[4,0],[3,2],[0,0],[1,0],
  [5,5],[3,0],[2,4],[0,0],[5,5],[2,0],[1,2],[2,0],
];
const EIGHTH=Math.round(RATE*0.262);
const accents=[1,0.72,0.84,0.7,0.9,0.7,0.95,0.74];
const lost=f=>1-2**(-f/12);            // Share of the string behind a fret
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

// Four short echoes feeding each other, for a small wooden room.
function createRoom() {
  const [a,b,c,d]=[1427,1789,2143,2801].map(n=>new Float32Array(n)), out={l:0,r:0};
  let i=0, j=0, k=0, m=0, la=0, lb=0, lc=0, ld=0;
  return (l,r)=>{
    la+=(a[i]-la)*0.42; lb+=(b[j]-lb)*0.42; lc+=(c[k]-lc)*0.42; ld+=(d[m]-ld)*0.42;
    const half=(la+lb+lc+ld)/2;
    a[i]=l+(la-half)*0.86; b[j]=r+(lb-half)*0.86; c[k]=l+(lc-half)*0.86; d[m]=r+(ld-half)*0.86;
    if(++i===1427) i=0;
    if(++j===1789) j=0;
    if(++k===2143) k=0;
    if(++m===2801) m=0;
    out.l=la-lc; out.r=lb-ld;
    return out;
  };
}

export function createEngine(bakery) {
  const voices=strings.map(()=>undefined), tails=[], prep=strings.map(()=>undefined), frets=strings.map(()=>0);
  const strum=[]; // Plucks waiting on the step clock
  let t=0, log=Math.log(SLOWEST), aim=log, glide=Math.log(256)/2.3, playing=false, next=Infinity, beat=0;
  let room=true, dcL=0, dcR=0, inL=0, inR=0;
  const reverb=createRoom();

  function local(string,fret) {
    const p=prep[string];
    if(!p) return;
    const at=(p.at-lost(fret))/(1-lost(fret));
    return {kind:p.kind,at:Math.round(clamp(at,0.06,0.94)*40)/40};
  }
  const options=(string,fret,at)=>({hz:Math.round(strings[string].hz*2**(fret/12)*100)/100,at,
    ...(prep[string] && {prep:local(string,fret)})});
  const recent=new Map();
  function sound(string,fret,at,level,when,urgent) {
    const id=string+':'+fret;
    let note=bakery.get(options(string,fret,at),urgent);
    // While a changed string is being worked out, the tune keeps its old one.
    if(!urgent && note.ready<1500 && !note.done && recent.get(id)?.done) note=recent.get(id);
    else recent.set(id,note);
    const old=voices[string];
    if(old) tails.push({...old,fade:1});
    voices[string]={string,fret,note,start:when,level,at};
    frets[string]=fret;
  }
  function prepare() {
    const wanted=new Set(), list=tune.map(([s,f])=>options(s,f,0.14));
    for(const o of list) wanted.add(JSON.stringify(o));
    bakery.prune(note=>wanted.has(note.key));
    for(const o of list) bakery.get(o);
  }

  // Cubic between steps, so a slowed string glides instead of stepping.
  function sample(voice,pos) {
    const {note}=voice, i=Math.floor(pos), f=pos-i, s=note.sound;
    const a=s[i?i-1:0], b=s[i], c=s[i+1], d=s[i+2];
    const y=b+0.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)));
    return y*voice.level*Math.min(1,(note.total-pos)/900);
  }

  return {
    voices,prep,frets,
    get rate() { return Math.exp(log); },
    get aim() { return Math.exp(aim); },
    get lever() { return 1-log/Math.log(SLOWEST); },
    get playing() { return playing; },
    get room() { return room; },
    get time() { return t; },
    prepare,
    begin() {
      // Open strings first, so there is something to watch.
      strings.forEach((_,i)=>bakery.get(options(5-i,0,0.14)));
      prepare();
      for(let i=0;i<6;i++) strum.push({string:5-i,when:12+i*34});
    },
    lever01(value) { aim=Math.log(SLOWEST)*(1-clamp(value,0,1)); glide=Math.log(256)/0.5; },
    swoop() {
      aim=aim<Math.log(0.3) ? 0 : Math.log(SLOWEST);
      glide=Math.log(256)/2.3;
      return aim===0;
    },
    play(on=!playing) {
      playing=on; beat=0;
      // Let a rising note arrive before the first beat.
      next=on ? t+(log<-1 ? 4700 : 300) : Infinity;
    },
    toggleRoom() { room=!room; },
    pluck(string,at,level=1) {
      const fret=frets[string], from=lost(fret);
      const where=Math.round(clamp((at-from)/(1-from),0.05,0.95)*14)/14;
      sound(string,fret,clamp(where,0.07,0.93),level,t,true);
    },
    place(string,kind,at) {
      const old=prep[string];
      prep[string]=old?.kind===kind && Math.abs(old.at-at)<0.09 ? undefined : {kind,at};
      prepare();
      return prep[string];
    },
    clear() { prep.fill(undefined); prepare(); },
    /** Move time on by real milliseconds and return interleaved stereo. */
    advance(ms) {
      const n=Math.round(ms*OUT/1000), out=new Int16Array(n*2), slew=glide/OUT;
      for(let i=0;i<n;i++) {
        if(log!==aim) log=Math.abs(aim-log)<=slew ? aim : log+Math.sign(aim-log)*slew;
        const move=(log===0 ? 1 : Math.exp(log))*RATE/OUT;
        t+=move;
        while(strum.length && t>=strum[0].when) { const s=strum.shift(); sound(s.string,0,0.14,0.8,s.when,false); }
        if(t>=next) {
          const [s,f]=tune[beat%tune.length];
          sound(s,f,0.14,accents[beat%8],next,false);
          beat++; next+=EIGHTH;
        }
        let l=0, r=0;
        for(let k=0;k<6;k++) {
          const v=voices[k];
          if(!v) continue;
          const pos=t-v.start;
          if(pos<0) continue;
          if(pos+3>=v.note.ready || (!v.held && v.note.ready<400)) {
            if(v.note.done) voices[k]=undefined; else v.start+=move; // Wait for the solver.
            continue;
          }
          v.held=true;
          const y=sample(v,pos), pan=strings[k].pan;
          l+=y*(1-pan); r+=y*(1+pan);
        }
        for(let k=tails.length-1;k>=0;k--) {
          const v=tails[k], pos=t-v.start;
          v.fade-=1/260;
          if(v.fade<=0 || pos<0 || pos+3>=v.note.ready) { tails.splice(k,1); continue; }
          const y=sample(v,pos)*v.fade, pan=strings[v.string].pan;
          l+=y*(1-pan); r+=y*(1+pan);
        }
        dcL=0.9975*(dcL+l-inL); dcR=0.9975*(dcR+r-inR); inL=l; inR=r;
        l=dcL*1.5; r=dcR*1.5;
        if(room) { const wet=reverb(l*0.4,r*0.4); l+=wet.l*0.3; r+=wet.r*0.3; }
        out[i*2]=Math.tanh(l)*32000; out[i*2+1]=Math.tanh(r)*32000;
      }
      return out;
    },
  };
}
export {lost};

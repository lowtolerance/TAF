// One guitar string as rigid bodies. A world step is one audio sample, so the
// recorded motion of the bodies is the sound. Nothing here makes a waveform.
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

export const RATE=11025;           // World steps in one second of sound
export const SHAPE_EVERY=2;        // Keep every second step for the picture
export const SECONDS=2.2;
const TICKS=240;                   // The solver's own idea of a second
const GRAVITY=16, BEAD=0.2, MARBLE=0.85;
export const AMP=0.34;             // How far a finger pulls the string

/** Beads between the two ends. Nearly one step of travel per bead keeps the
 * partials in tune. Low strings stop at 44 to stay affordable. */
export const beadsFor=hz=>Math.max(9,Math.min(44,Math.floor(0.9*RATE/(2*hz))-1));

/** prep: {kind:'marble'|'weight'|'bar', at:0..1}. onChunk gets sound and shapes. */
export async function createNote({hz,at,force=1,prep,seconds=SECONDS}) {
  const n=beadsFor(hz), span=n+1, total=Math.round(seconds*RATE);
  const world=await createPhysicsWorld({dimensions:2,tickRate:TICKS,gravity:[0,-GRAVITY]});
  const w0=2*Math.PI*hz/RATE*TICKS, k=(w0*span/Math.PI)**2;
  const dt=1/TICKS, pull=AMP*force, pluck=Math.max(1,Math.min(n,at*span));
  const near=prep && Math.max(2,Math.min(n-1,Math.round(prep.at*span)));
  const heavy=prep?.kind==='weight' ? 9 : 0;
  // A hanging weight pulls the line into a shallow V before anyone plays it.
  const sag=heavy ? heavy*GRAVITY*near*(span-near)/(k*span) : 0;
  const start=i=>pull*(i<pluck ? i/pluck : (span-i)/(span-pluck))-sag*(i<near ? i/near : (span-i)/(span-near) || 0);
  const beads=[];
  for(let i=0;i<=span;i++) {
    const end=i===0||i===span;
    beads.push(world.ball({position:[i,end?0:start(i)],radius:BEAD,friction:0,restitution:0.97,
      mass:heavy&&i===near?1+heavy:1,type:end?'fixed':'dynamic'}));
  }
  let marble;
  if(prep?.kind==='marble') marble=world.ball({position:[near+0.5,Math.max(start(near),start(near+1))+BEAD+MARBLE],
    radius:MARBLE,mass:1.1,friction:0,restitution:0.97});
  // Posts at the nut and bridge keep a lively marble on the line.
  if(marble) for(const end of [0,span]) world.box({type:'fixed',size:[0.4,16],position:[end,8.3],friction:0,restitution:0.9});
  if(prep?.kind==='bar') world.box({type:'fixed',size:[2.4,0.5],position:[near,-BEAD-0.25-0.09],friction:0,restitution:0});

  const x=new Float64Array(span+1), y=new Float64Array(span+1), px=new Float64Array(span+1), py=new Float64Array(span+1);
  const read=()=>{ for(let i=0;i<=span;i++) [x[i],y[i]]=beads[i].position; };
  read(); px.set(x); py.set(y);
  const air=2*1.15/RATE, core=0.00022*(1+n/60);  // Loss to the air and inside the wire
  const width=n+2;                                // Beads, then the marble's x and y
  let step=0, freed=false;
  return {
    n,total,width,
    get step() { return step; },
    /** Advance and return at most `count` steps of bridge force and shapes. */
    run(count) {
      const m=Math.min(count,total-step), sound=new Float32Array(m);
      const first=Math.ceil(step/SHAPE_EVERY), frames=Math.ceil((step+m)/SHAPE_EVERY)-first;
      const shapes=new Int16Array(frames*width);
      for(let s=0,f=0;s<m;s++,step++) {
        // The string pulls on the bridge with the slope of its last segment.
        sound[s]=y[n]*span/12;
        if(step%SHAPE_EVERY===0) {
          for(let i=1;i<=n;i++) shapes[f++]=Math.max(-32767,Math.min(32767,y[i]*16384));
          if(marble) { const [a,b]=marble.position; shapes[f++]=Math.max(-32767,Math.min(32767,a*512)); shapes[f++]=Math.max(-32767,Math.min(32767,b*2048)); }
          else { shapes[f++]=0; shapes[f++]=-32767; }
        }
        for(let i=1;i<=n;i++) {
          // Tension from both neighbours, as an impulse for this one step.
          const lx=x[i-1]+x[i+1]-2*x[i], ly=y[i-1]+y[i+1]-2*y[i];
          const vx=x[i]-px[i], vy=y[i]-py[i];
          const wx=x[i-1]-px[i-1]+x[i+1]-px[i+1]-2*vx, wy=y[i-1]-py[i-1]+y[i+1]-py[i+1]-2*vy;
          beads[i].applyImpulse([k*dt*lx+(core*wx-air*vx)*TICKS,k*dt*ly+(core*wy-air*vy)*TICKS+GRAVITY*dt]);
        }
        px.set(x); py.set(y);
        world.step();
        read();
      }
      return {from:step-m,first,sound,shapes};
    },
    free() { if(!freed) { freed=true; world.free(); } },
  };
}

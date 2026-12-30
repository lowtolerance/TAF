// One input stream with four independent presentations. Hash raw values
// before a terminal or browser scales, encodes or drops any frames.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {createCourse} from '../examples/roofline/course.js';
import {bitmap,cells} from '../examples/roofline/art.js';

const names=['simulation','ansi16','indexed256','truecolor','graphics'];
const hashes=names.map(()=>createHash('sha256')),times=names.map(()=>[]);
const screen=createRenderer2D({width:320,height:160,tier:'graphics'});
const course=createCourse();
function measure(i,run) {
  const start=performance.now(),result=run();
  times[i].push(performance.now()-start);
  return result;
}
while (!course.result() && course.world.tick<400) {
  const frame=measure(0,()=>{
    course.step({demo:true});
    return course.frame();
  });
  hashes[0].update(JSON.stringify(course.world.snapshot()));
  for (let i=1;i<=3;i++) {
    const {ch,fg,bg}=measure(i,()=>cells(frame,names[i]));
    hashes[i].update(ch.join('')).update(fg).update(bg);
  }
  const {pixels}=measure(4,()=>bitmap(frame,screen));
  hashes[4].update(pixels);
}
assert.equal(course.result(),'delivered');
const traces={};
for (const [i,name] of names.entries()) {
  const ms=times[i].slice(20).sort((a,b)=>a-b);
  const percentile=p=>Number(ms[Math.ceil(ms.length*p)-1].toFixed(4));
  traces[name]={sha256:hashes[i].digest('hex'),p50ms:percentile(.5),p99ms:percentile(.99)};
}
console.log(JSON.stringify({os:process.platform,node:process.version,ticks:course.world.tick,traces}));

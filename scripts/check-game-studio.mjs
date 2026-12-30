// Exercise the same editor commands on every host. Hash game data and
// rendered output separately. Do not include wall times from the profiler.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {readProject} from '@lowtolerance/taf/game/studio';
import {createDesk,tiers} from '../examples/game-studio/desk.js';
import {cells,bitmap,size} from '../examples/game-studio/art.js';

const d=createDesk(),renderer=createRenderer2D(size);
const hashes=tiers.map(()=>createHash('sha256')),trace=createHash('sha256');
let frames=0;
function inspect(overlay={}) {
  const p=d.project,f=d.state;
  trace.update(JSON.stringify([p,f]));
  for (let i=0;i<3;i++) {
    for (const [w,h] of [[40,8],[80,21]]) {
      const art=cells(p,f,tiers[i],w,h,overlay);
      hashes[i].update(art.ch.join('')).update(art.fg).update(art.bg);
    }
  }
  hashes[3].update(bitmap(p,f,overlay,renderer).pixels);
  assert.equal(f,d.state);
  frames++;
}
const command=(...keys)=>{for (const k of keys) d.key(k);};
inspect();
d.key('g');
for (let i=0;i<66;i++) {
  d.update();
  inspect();
}
assert.ok(d.state.won);
assert.equal(d.state.score,3);
const win=d.state;
assert.ok(d.sim.rewind(66));
for (let i=0;i<66;i++) assert.ok(d.sim.replay());
assert.deepEqual(d.state,win);
command('r','n','n','s');
for (const [keys,overlay] of [
  [['1','right','x'],{}],[['2','right','x'],{}],[['3','d','x'],{}],
  [['4','x','+'],{collision:true}],[['5','+'],{nav:true}],[['6','c','x'],{path:true}],
  [['7','+','x'],{}],[['8','z','-'],{}],[['9','z','c','n'],{}],
]) {
  const before=d.editor.revision;
  command(...keys);
  assert.ok(d.editor.revision>before,d.title);
  inspect(overlay);
}
const updated=d.export(),tick=d.state.tick;
assert.deepEqual(readProject(updated),d.project);
command('l','u');
assert.equal(d.export(),updated);
assert.equal(d.state.tick,tick);
assert.equal(d.load('{'),false);
assert.equal(d.export(),updated);
const output=Object.fromEntries(tiers.map((t,i)=>[t,hashes[i].digest('hex')]));
assert.equal(new Set(Object.values(output)).size,4);
console.log(JSON.stringify({os:process.platform,node:process.version,win:win.tick,shards:win.score,
  frames,revisions:d.editor.revision,trace:trace.digest('hex'),output}));

// A cross-platform replay fixture. Compare the trace and frame hashes across
// hosts. No clocks, OS fonts, session IDs or terminal escape codes enter them.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {start,choose,options,recommend,describe} from '../examples/ashwing/run.js';
import {cells,bitmap,size} from '../examples/ashwing/art.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];
const hashes=Object.fromEntries(tiers.map(tier=>[tier,createHash('sha256')]));
const renderer=createRenderer2D(size);
const trace=createHash('sha256'),seen=new Set();
let wins=0,losses=0,moves=0;

function capture(s) {
  const signature=[s.stage,s.ending,s.action,s.turn,s.hero.inventory.equipped.body,
    s.hero.inventory.equipped.charm].join('/');
  if (seen.has(signature)) return;
  seen.add(signature);
  const tick=seen.size*3;
  for (const tier of tiers) {
    const hash=hashes[tier].update(signature);
    if (tier==='graphics') {
      const {pixels}=bitmap(s,tick,.5,false,renderer);
      assert.equal(pixels.length,size.width*size.height);
      hash.update(pixels);
    } else {
      for (const [w,h] of [[40,9],[80,19]]) {
        const {ch,fg,bg}=cells(s,tier,w,h,tick,.5);
        assert.equal(ch.length,w*h);
        hash.update(ch.join('')).update(fg).update(bg);
      }
    }
  }
}

function run(ask,gear,skill,ending) {
  let live=start(),restored=start();
  const setup=[...(ask?['ask']:[]),'accept',gear,'craft',skill];
  for (let i=0;i<24;i++) {
    capture(live);
    trace.update(JSON.stringify([live,describe(live),options(live)]));
    if (!options(live).length) break;
    const move=setup[i]??(live.stage==='fate'?ending:ending?recommend(live):'slash');
    const next=choose(live,move);
    assert.notEqual(next,live,move);
    restored=choose(JSON.parse(JSON.stringify(restored)),move);
    assert.deepEqual(next,restored);
    live=next;
    moves++;
  }
  assert.equal(live.stage,ending?'end':'lost');
  assert.equal(live.ending,ending);
  if (ending) wins++; else losses++;
}

for (const gear of ['mail','lens']) for (const skill of ['edge','guard']) {
  for (const ask of [false,true]) for (const ending of ['vale','brood','share']) {
    if (ask || ending!=='share') run(ask,gear,skill,ending);
  }
}
run(false,'mail','edge',null);
assert.equal(wins,20);
assert.equal(losses,1);
const frames=Object.fromEntries(tiers.map(tier=>[tier,hashes[tier].digest('hex')]));
assert.equal(new Set(Object.values(frames)).size,4);
console.log(JSON.stringify({os:process.platform,node:process.version,wins,losses,moves,
  scenes:seen.size,trace:trace.digest('hex'),frames}));

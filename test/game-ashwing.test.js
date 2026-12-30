import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {assertAccessible,assertCleanCapture,captureApp,createTestClock} from '@lowtolerance/taf/testing';
import {presentation} from '../src/session/presentation.js';
import {start,choose,options,recommend} from '../examples/ashwing/run.js';
import {cells} from '../examples/ashwing/art.js';
import ashwing from '../examples/ashwing/app.js';

const reload=s=>JSON.parse(JSON.stringify(s));
const duel=()=>['accept','mail','craft','edge'].reduce(choose,start());

test('every kit survives a reload after every decision, with three different treaties',()=>{
  for (const ask of [true,false]) for (const gear of ['mail','lens']) for (const skill of ['edge','guard']) {
    let s=start();
    for (const id of [...(ask?['ask']:[]),'accept',gear,'craft',skill]) s=choose(reload(s),id);
    assert.equal(s.stage,'duel');
    assert.equal(s.hero.balances.gold+s.vendor.balances.gold,8);
    assert.equal(s.hero.inventory.equipped.hand,'blade');
    assert.deepEqual(s.hero.inventory.stock.bag,{});
    assert.equal(s.growth.ranks[skill],1);
    for(let i=0;i<16 && s.stage==='duel';i++) {
      const before=reload(s),next=choose(s,recommend(s));
      assert.deepEqual(s,before);
      assert.deepEqual(choose(before,recommend(before)),next);
      s=next;
    }
    assert.equal(s.stage,'fate');
    assert.equal(s.growth.xp,30);
    assert.equal(s.enemy,0);
    assert.ok(s.hp>0);
    assert.equal(options(s).length,ask?3:2);
    if (!ask) assert.equal(choose(s,'share'),s);
    for (const {id} of options(s)) {
      const end=choose(reload(s),id);
      assert.equal(end.rep.relations['Brood|Vale'],id==='share'?'allied':'hostile');
      assert.equal(end.log.progress.oath.settle,1);
      assert.equal(choose(end,id),end);
    }
  }
});

test('a blocked cast cannot cost a turn, a guard absorbs breath, and reckless attacks lose',()=>{
  const s=duel(),cast=choose(s,'flare');
  assert.equal(choose(cast,'flare'),cast);
  assert.equal(cast.power.resources.mana,2);
  const shield=choose(cast,'brace');
  assert.equal(shield.hp,cast.hp);
  assert.equal(shield.enemy,cast.enemy-2);
  assert.equal(shield.power.resources.mana,4);
  const poison=choose(shield,'slash');
  assert.equal(poison.playerStatus.active[0].id,'poison');
  assert.equal(choose(poison,'brace').playerStatus.active.length,0);
  let reckless=s;
  for(let i=0;i<8;i++) reckless=choose(reckless,'slash');
  assert.equal(reckless.stage,'lost');
  assert.equal(reckless.hp,0);
});

test('compact and wide ANSI 16 screens preserve both fighters, bright inks and the classic byte repertoire',()=>{
  const caps=makeCaps('ansi');
  for (const [w,h] of [[40,9],[40,12],[80,16],[80,19],[119,30]]) {
    const s=duel(),f=cells(s,'ansi16',w,h);
    assert.ok(f.bg.every(n=>n>=0 && n<8));
    assert.ok(f.fg.every(n=>n>=0 && n<16));
    assert.equal(caps.decode(caps.encode(f.ch.join(''))),f.ch.join(''));
    assert.ok(f.fg.some((c,j)=>c===14 && j%w<w/2),'visor');
    assert.ok(f.fg.some((c,j)=>c===9 && j%w>w/2),'scales');
    const still=t=>cells(choose(s,'flare'),'ansi16',w,h,t,.5,true).snapshot();
    assert.deepEqual(still(1),still(8));
  }
});

for (const [label,caps] of [
  ['ANSI 16',makeCaps('ansi')],['ANSI 256',makeCaps('modern',{color:256})],
  ['RGB',makeCaps('modern')],['PIXEL',makeCaps('web')],
]) test('Ashwing 40x14 full interactive run on '+label,async t=>{
  const pixel=label==='PIXEL',clock=createTestClock();
  const wire=new MemoryTransport({cols:40,rows:14,caps,cells:pixel});
  if (pixel) wire.pixels={width:8,height:16};
  const session=new TerminalSession(wire,{clock});
  presentation.get(session).viewClock=clock;
  t.after(()=>session.close());
  const running=runApp(session,ashwing);
  running.catch(()=>{});
  async function key(ch) {
    wire.send(pixel?{name:'char',ch}:caps.encode(ch));
    await turn();
  }
  const text=()=>session.screen.ch.join('');
  await turn();
  assert.match(text(),/ASHWING/);
  const opening=wire.take();
  if (pixel) {
    assert.match(text(),/ANSI 16/);
    for (const name of ['ANSI 256','RGB','PIXEL']) {
      await key('t');assert.ok(text().includes(name));
    }
    const image=wire.take().at(-1).images[0];
    assert.equal(image.pixels.length,320*160);
    assert.ok(new Set(image.pixels).size>50);
  } else {
    const raw=Buffer.concat(opening).toString('latin1');
    if (label==='ANSI 16') {
      assert.doesNotMatch(raw,/\x1b\[(?:\d+;)*(?:38|48);[25];/);
      assert.match(caps.decode(Buffer.concat(opening)),/[▄▀█]/u);
    } else assert.match(raw,label==='ANSI 256'?/38;5;\d+/:/38;2;\d+;/);
  }
  let s=start();
  for(let n=0;n<24 && recommend(s);n++) {
    const id=recommend(s);
    await key('xzc'[options(s).findIndex(c=>c.id===id)]);
    wire.take();
    s=choose(s,id);
    assert.ok(text().includes(label));
  }
  assert.match(text(),/Vale and Brood allied/);
  await key('r');
  assert.match(text(),/Take oath/);
  await key('q');
  await running;
});

test('plain mode reports the first choice and the next blow without relying on color',async()=>{
  const result=await captureApp(ashwing,{profile:'ansi',cols:40,rows:14,plain:true,
    steps:[...'xxxxz'].map(key=>({key}))});
  assertCleanCapture(result);
  assertAccessible(result);
  assert.match(result.text,/Breath 14 next/);
  assert.match(result.text,/C Guard/);
  assert.match(result.text,/HP 20 of 24/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {apiSpec} from '@lowtolerance/taf/dev';
import {assertAccessible,assertCleanCapture,captureApp,createTestClock} from '@lowtolerance/taf/testing';
import {presentation} from '../src/session/presentation.js';
import studio from '../examples/studio/app.js';
import {referenceProject} from '../examples/studio/project.js';
import {samples} from '../examples/studio/samples.js';
import app,{studioApp} from '../examples/game-studio/app.js';
import {createDesk,shortcuts} from '../examples/game-studio/desk.js';
import {layout} from '../examples/game-studio/panel.js';

const keys=text=>Array.from(text,key=>({key}));
async function capture(entry,steps,config={}) {
  const result=await captureApp(entry,{profile:'ansi',cols:80,rows:25,steps,mouse:true,...config});
  assertCleanCapture(result);
  assertAccessible(result);
  return result;
}

test('installed Studio gallery, read-only sources, direct D shortcut and return',async()=>{
  const [sample]=apiSpec({example:'Game Studio'}).examples;
  assert.ok(sample.topics.includes('studio-sample'));
  const project=referenceProject(samples.findIndex(([,id])=>id==='game-studio'));
  for (const path of project.files) assert.ok(project.read(path).text.length);
  assert.throws(()=>project.read('game-studio/../studio/app.js'));
  assert.equal((await project.test()).length,2);
  const opened=await capture(studio,keys('d2xn'));
  assert.match(opened.text,/SKYGLASS.*REV 1.*HOLD 001/);
  assert.match((await capture(studio,keys('dq'))).text,/Light Table/);
});

test('tap and arrow input place the same tile, save inert data, undo and reload',async()=>{
  const saved=[];
  const local=studioApp({save:text=>saved.push(JSON.parse(text))});
  const tap=await capture(local,[{key:'2'},{tap:[15,8]},...keys('sul')],{profile:'web'});
  const key=await capture(local,[{key:'2'},...['right','right','right','up','x','s','u','l'].map(key=>({key}))]);
  assert.equal(saved.length,2);
  assert.deepEqual(saved[0],saved[1]);
  assert.equal(saved[0].tiles[3][4],'*');
  for (const r of [tap,key]) assert.match(r.text,/REV 3.*HOLD 000/);
});

test('game tools stay usable in a compact cell view, with full plain descriptions',async()=>{
  for(const [cols,rows] of [[40,14],[40,25],[59,16],[74,17],[80,25],[119,35]]) {
    const desk=createDesk(),caps=makeCaps('ansi');
    for (const k of shortcuts) {
      desk.key(k);
      const {pane,summary}=layout(desk,cols,rows,{max:0});
      assert.ok(summary.includes(desk.title));
      assert.ok(pane.fg.every(n=>n>=0 && n<16));
      assert.ok(pane.bg.every(n=>n>=0 && n<8));
      const s=pane.ch.join('');
      assert.ok(s.includes(desk.title),desk.title+' at '+cols);
      assert.equal(caps.decode(caps.encode(s)),s);
      assert.ok(s.includes('X ') && s.includes('N Step'));
    }
  }
  const result=await capture(app,keys('4xn'),{plain:true,cols:40,rows:14,mouse:false});
  assert.match(result.text,/Tick 1/);
  assert.match(result.text,/circle/);
});

test('pixel pointer conversion ignores letterboxing and uses the visible picture',()=>{
  const d=createDesk();
  d.key('2');d.slot=3;
  const screen=layout(d,80,14,{cellPixels:{width:10,height:20}});
  screen.hit(1,4);
  assert.equal(d.editor.revision,0);
  screen.hit(29,6);
  assert.equal(d.editor.revision,1);
  assert.equal(d.project.tiles[5][8],'*');
});

for(const [tier,index,caps] of [
  ['ANSI 16',0,makeCaps('ansi')],['ANSI 256',1,makeCaps('modern',{color:256})],
  ['RGB',2,makeCaps('modern')],['PIXEL',3,makeCaps('web')],
]) test('live game editor and debugger at 40x14 on '+tier,async t=>{
  const clock=createTestClock(),pixel=index===3;
  const wire=new MemoryTransport({cols:40,rows:14,caps,cells:pixel});
  if (pixel) wire.pixels={width:8,height:16};
  const session=new TerminalSession(wire,{clock});
  presentation.get(session).viewClock=clock;
  const running=runApp(session,app);
  running.catch(()=>{});
  t.after(()=>session.close());
  await turn();
  const text=()=>session.screen.ch.join('');
  const press=async ch=>{wire.send(pixel?{name:'char',ch}:caps.encode(ch));await turn();};
  assert.match(text(),/ANSI 16/);
  for (let n=0;n<index;n++) {wire.take();await press('t');}
  assert.ok(text().includes(tier));
  const data=wire.take();
  if (pixel) {
    assert.equal(data.at(-1).images[0].pixels.length,384*216);
    await press('v');
    for (const label of ['ANSI 16','ANSI 256','RGB','PIXEL']) assert.ok(text().includes(label));
    assert.ok(wire.take().at(-1).images[0].pixels.length);
    await press('v');
  } else {
    const raw=Buffer.concat(data);
    if (!index) {
      assert.match(caps.decode(raw),/[▀▄█]/u);
      assert.doesNotMatch(raw.toString('latin1'),/\x1b\[(?:\d+;)*(?:38|48);[25];/);
    } else assert.match(raw.toString('latin1'),index===1?/38;5;\d+/:/38;2;\d+;/);
  }
  for (const key of '2x') await press(key);
  assert.match(text(),/Shard +r1/);
  for (const key of 'unbf') await press(key);
  assert.match(text(),/HOLD 001/);
  for(const k of '13xdc4567890arg') {await press(k);wire.take();}
  for (let i=0;i<27;i++) {clock.advance(250);await turn();wire.take();}
  assert.match(text(),/Gate reached/);
  assert.ok(text().includes(tier));
  await press('b');assert.match(text(),/HOLD 065/);
  await press('f');assert.match(text(),/HOLD 066/);
  await press('q');
  await running;
});

test('a drag is atomic across cells, including an invalid stroke over the gate',()=>{
  const d=createDesk();
  d.key('2');
  const view=layout(d,80,25);
  const initial=d.export();
  view.hit(15,8,{x:1,y:8});
  assert.equal(d.project.tiles[3].slice(0,5),'*****');
  assert.equal(d.editor.revision,1);
  d.key('u');
  assert.equal(d.export(),initial);
  view.hit(56,11,{x:1,y:11});
  assert.equal(d.export(),initial);
  assert.equal(d.editor.revision,2);
  d.key('3');
  d.stroke({x:0,y:1},{x:9,y:1});
  assert.equal(d.clip.frames[0][1],'bbbbbbbbbb');
  d.key('u');
  assert.equal(d.export(),initial);
  d.key('1');
  d.stroke({x:12,y:3},{x:11,y:3});
  assert.equal(d.entity.id,'warden');
  assert.equal(d.body.x,11);
});

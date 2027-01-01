import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createView,runView} from '@lowtolerance/taf/ui';
import {Screen} from '@lowtolerance/taf/term/screen';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {createDemo} from '../examples/ai-orchestration/app.js';

function panel(t,options={}) {
  const demo=createDemo(options), screen=new Screen(40,14);
  let updates=0;
  const view=createView({onKey:event=>demo.onKey(event,screen)});
  t.after(()=>{demo.dispose();view.dispose();});
  function draw() {
    screen.clear();
    view.draw(screen,demo.render({cols:screen.cols,rows:screen.rows,invalidate:()=>updates++}));
    assert.ok([...screen.fg,...screen.bg].every(value=>value>=-1 && value<=15));
    return screen.ch.join('');
  }
  async function press(key) {
    await view.dispatch(typeof key==='object' ? key : key.length===1 ? {name:'char',ch:key} : {name:key});
    return draw();
  }
  draw();
  return {screen,draw,press,current:demo.current,updates:()=>updates,dispose:demo.dispose};
}

test('Night Shift accepts input during two independent checks and joins their actual reports',async t=>{
  const pending=[];
  const {updates,draw,press,current,screen}=panel(t,{pause:(_,signal)=>new Promise(resolve=>{
    pending.push(resolve);
    signal.addEventListener('abort',resolve,{once:true});
  })});
  assert.match(draw(),/NIGHT SHIFT.*AI OFF.*Q Quit/);
  await press({name:'char',ch:'S',alt:true});
  assert.equal(current(),undefined);
  await press('enter');
  const first=current();
  assert.deepEqual(first.snapshot().steps.map(s=>s.status),['running','running','waiting']);
  await press('s');
  assert.equal(current(),first);
  assert.match(await press('2'),/Cove \*.*Mill.*4 riders/);
  assert.equal(current(),undefined);
  assert.match(await press('s'),/Scheduled/);
  const other=current();
  await press('x');
  assert.equal((await other.done).status,'cancelled');
  const before=updates();
  pending[1]();
  await turn();
  assert.ok(updates()>before);
  assert.equal(pending.length,2);
  assert.match(await press('1'),/Clock +Working.*Docks +Done +Pier 3.*Desk +Waiting/);
  pending[0]();
  await turn();
  assert.equal(pending.length,3);
  assert.match(draw(),/21:40.*Pier 3.*Desk +Working/);
  pending[2]();
  assert.equal((await first.done).status,'succeeded');
  for (const [w,h] of [[40,14],[58,16],[64,22],[78,24],[80,25],[100,30]]) {
    screen.resize(w,h);
    assert.match(draw(),/Cove \/ 21:40 \/ Pier 3.*Q Quit/);
  }
  assert.match(await press('2'),/Job cancelled/);
});

test('Night Shift uses independent A5 agents with a data-only handoff on explicit opt-in',async t=>{
  const calls=[];
  async function* provider(messages) {
    const {input,results}=JSON.parse(messages.at(-1).content);
    assert.equal(JSON.parse(input).name,'Reef');
    calls.push(results);
    const task=messages[0].content;
    const answer=task.includes('sailing') ? '22:20' : task.includes('first pier') ? 'Pier 6' :
      'Reef / '+results.clock+' / '+results.dock;
    yield JSON.stringify({answer});
  }
  const {draw,press,current}=panel(t,{provider});
  assert.equal(calls.length,0);
  assert.match(await press('3'),/LOCAL AI.*Reef/);
  await press('enter');
  const result=await current().done;
  assert.equal(result.status,'succeeded');
  assert.ok(result.steps.every(step=>step.mode==='agent'));
  assert.deepEqual(calls,[{},{},{clock:'22:20',dock:'Pier 6'}]);
  assert.match(draw(),/DRAFT BULLETIN.*Reef \/ 22:20 \/ Pier 6/);
});

test('Night Shift aborts in-flight checks and skips scheduling below the minimum size',async t=>{
  const signals=[];
  const {press,current,screen,dispose}=panel(t,{pause:(_,signal)=>new Promise(resolve=>{
    signals.push(signal);
    signal.addEventListener('abort',resolve,{once:true});
  })});
  screen.resize(32,10);
  assert.match(await press('enter'),/Resize to 40x14/);
  assert.equal(current(),undefined);
  screen.resize(80,25);
  await press('enter');
  const first=current();
  await press('2');
  await press('s');
  const second=current();
  dispose();
  assert.equal((await first.done).status,'cancelled');
  assert.equal((await second.done).status,'cancelled');
  assert.equal(signals.length,2);
  assert.ok(signals.every(s=>s.aborted));
});

for (const [profile,plain] of [['ansi',false],['web',false],['ansi',true]]) {
  test('Night Shift schedules and cancels in '+(plain?'plain text':profile)+' with clean teardown',async()=>{
    const demo=createDemo();
    const result=await captureApp(async ui=>{
      try { await runView(ui,demo.render,{onKey:demo.onKey}); }
      finally { demo.dispose(); }
    },{profile,plain,cols:80,rows:25,reducedMotion:true,
      steps:[{key:'s'},{key:'2'},{resize:[40,14]},{key:'1'},{key:'x'}]});
    assertCleanCapture(result);
    assertAccessible(result,{labels:['Selected 1 Cove Stopped','Job cancelled. Enter starts again.']});
    assert.match(result.text,/Job cancelled/);
    if (plain) assert.doesNotMatch(result.text,/[█▀▄]/);
    else if (profile==='ansi') {
      const wire=decodeCP437(Buffer.from(result.wireBase64,'base64'));
      assert.match(wire,/NIGHT SHIFT/);
      assert.match(wire,/[▀▄]/);
      assert.doesNotMatch(wire,/\x1b\[[\d;]*(?:38|48);[25];/);
    }
  });
}

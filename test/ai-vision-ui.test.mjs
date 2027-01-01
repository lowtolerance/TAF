import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,createView} from '@lowtolerance/taf/ui';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createInvocation} from '@lowtolerance/taf/host';
import {createVision} from '@lowtolerance/taf/ai/vision';
import {VisionPanel} from '@lowtolerance/taf/ai/vision-ui';
import {createDemo,scripted} from '../examples/ai-vision/app.js';

function panel(t,render,cols=40,rows=14) {
  const view=createView(), screen=new Screen(cols,rows);
  t.after(()=>view.dispose());
  function draw() {
    screen.clear();
    view.draw(screen,render());
    const text=screen.ch.join('');
    assert.match(text,/^[ -~█▀▄]*$/);
    assert.ok([...screen.fg,...screen.bg].every(n=>n>=-1 && n<=15));
    return text;
  }
  async function press(key) {
    await view.dispatch(typeof key==='string' ? key.length===1 ? {name:'char',ch:key} : {name:key} : key);
    await turn();
    return draw();
  }
  draw();
  draw();
  return {draw,screen,press};
}

for (const [cols,rows] of [[40,14],[80,25]]) {
  test('Lookout inspects pixels, finds a document line and compares A7 screens offline at '+cols+'x'+rows,async t=>{
    const demo=await createDemo();
    t.after(demo.dispose);
    const {draw,screen,press}=panel(t,demo.render,cols,rows);
    assert.match(draw(),/AI OFF.*Beacon at dusk.*288x128 landscape/);
    assert.doesNotMatch(draw(),/F3 Ask/);
    const caps=makeCaps('ansi');
    const wire=caps.encode(screen.render(caps));
    const decoded=caps.decode(wire);
    assert.match(decoded,/█/);
    assert.match(decoded,/[▀▄]/);
    assert.ok(new Set([...screen.fg,...screen.bg]).size>=10);
    assert.ok(screen.bg.every(n=>n<8));
    assert.doesNotMatch(decoded,/\x1b\[[0-9;]*(38|48);(2|5);/);
    assert.match(await press('pagedown'),/Main ANSI preview/);
    assert.match(await press('f2'),/Evening log.*10 lines/);
    await press({name:'paste',text:'relief ferry'});
    assert.match(await press('enter'),/L10  The relief ferry leaves Pier 3 at +21:40/);
    const screenInfo=await press('f2');
    assert.match(screenInfo,/Last Light.*7 rows changed.*R4 \* +###/);
    assert.doesNotMatch(screenInfo,/Iva|relief ferry/);
    assert.match(await press('pagedown'),/press +Space/);
    assert.match(await press('f2'),/Beacon at dusk/);
  });

  test('a separate single-use confirmation is required for every model request at '+cols+'x'+rows,async t=>{
    const requests=[];
    const demo=await createDemo({provider:async function*(messages,opts){
      requests.push({messages,image:opts.image});
      yield* scripted(messages);
    }});
    t.after(demo.dispose);
    const {press}=panel(t,demo.render,cols,rows);
    await press({name:'paste',text:'Describe'});
    assert.match(await press('f3'),/Enter to review/);
    await press('enter');
    assert.match(await press('f3'),/Send full image \+ text/);
    await press('enter');
    await press({name:'paste',text:'y'});
    for (const extra of [{text:'yes'},{ctrl:true},{meta:true},{alt:true},{repeat:true}])
      await press({name:'char',ch:'y',...extra});
    await press('escape');
    assert.equal(requests.length,0);
    const proposed=await press('f3');
    if (cols===40) {
      assert.match(proposed,/Send full image \+ text.*1\/2.*PgDn Next/);
      assert.doesNotMatch(proposed,/Y Send/);
      await press('y');
      assert.equal(requests.length,0);
      assert.match(await press('pagedown'),/Send full image \+ text.*2\/2.*Y Send/);
    } else assert.match(proposed,/Y Send/);
    assert.match(await press('y'),/Model \/ IMG.*A lighthouse/);
    assert.equal(requests.length,1);
    assert.ok(requests[0].image instanceof Uint8Array);
    assert.equal(JSON.parse(requests[0].messages[1].content).question,'Describe');
    assert.match(await press('f3'),/Enter to review/);
    await press('f2');
    const text=await press('f3');
    assert.match(text,/Send reviewed text/);
    if (cols===40) assert.match(await press('pagedown'),/Y Send/);
    assert.match(await press('y'),/Model \/ L1/);
    assert.equal(requests.length,2);
    assert.equal(requests[1].image,undefined);
  });
}

test('Esc, source replacement and revocation discard stale context and release pending work',async t=>{
  const host=createInvocation({tenant:'test',user:'keeper',app:'desk',generation:1});
  t.after(host.dispose);
  const grant=new AbortController();
  const calls=[];
  const session=createVision({identity:host.identity,grant:grant.signal,enabled:true,
    provider:async function*(_,{signal}) {
      calls.push(signal);
      await new Promise(()=>{});
    }});
  let items=[{label:'one',read:()=>({kind:'document',text:'private line'})}];
  const {press,draw}=panel(t,()=>h(VisionPanel,{session,items}));
  await press('f3');
  assert.match(await press('y'),/Waiting/);
  assert.match(await press('escape'),/Cancelled/);
  assert.ok(calls[0].aborted);
  await press('enter');
  await press('f3');
  await press('y');
  items=[{label:'two',read:()=>({kind:'document',text:'replacement'})}];
  draw();
  assert.ok(calls[1].aborted);
  assert.doesNotMatch(draw(),/private/);
  await press('f3');
  await press('y');
  grant.abort();
  assert.ok(calls[2].aborted);
  assert.doesNotMatch(draw(),/replacement/);
  assert.match(draw(),/Inspection ended/);
});

test('shrinking the screen releases an armed review before the confirmation can be clipped',async t=>{
  let sent=false;
  const demo=await createDemo({provider:async function*(){sent=true;}});
  t.after(demo.dispose);
  const {draw,screen,press}=panel(t,demo.render);
  assert.match(await press('f3'),/Send full image/);
  screen.resize(34,10);
  assert.match(draw(),/Resize/);
  await press('y');
  screen.resize(40,14);
  draw();
  assert.doesNotMatch(draw(),/Send full image/);
  await press('y');
  assert.equal(sent,false);
});

test('an eight-row Lookout request needs a complete review and a single final Y',async t=>{
  const host=createInvocation({tenant:'test',user:'keeper',app:'desk',generation:1});
  t.after(host.dispose);
  const sent=[];
  const session=createVision({identity:host.identity,enabled:true,provider:async function*(messages) {
    sent.push(JSON.parse(messages[1].content));
    yield '{"answer":"Row eight.","refs":["L8"]}';
  }});
  const text=Array.from({length:8},(_,i)=>'Row '+(i+1)+' '+'data '.repeat(50)).join('\n');
  const items=[{label:'Log',read:()=>({kind:'document',text})}];
  const {press}=panel(t,()=>h(VisionPanel,{session,items}));
  const first=await press('f3');
  assert.match(first,/1\/6.*PgDn Next/);
  assert.doesNotMatch(first,/Row 8|Y Send/);
  await press('y');
  assert.match(await press({name:'pagedown',repeat:true}),/1\/6/);
  for (let i=2;i<=6;i++) {
    const page=await press('pagedown');
    assert.ok(page.includes(i+'/6'));
    if (i===6) {
      assert.match(page,/Y Send/);
    } else {
      assert.doesNotMatch(page,/Y Send/);
      await press('y');
    }
  }
  await press('pageup');
  await press('y');
  await press('pagedown');
  await press({name:'paste',text:'Y'});
  for (const extra of [{text:'yes'},{phase:'release'},{phase:'repeat'},{repeat:true},{ctrl:true},{super:true},{hyper:true}])
    await press({name:'char',ch:'Y',...extra});
  assert.equal(sent.length,0);
  await press('Y');
  await press('Y');
  assert.equal(sent.length,1);
  assert.equal(sent[0].evidence.length,8);
});

test('a resize invalidates consent even on returning to the original size, without losing the draft',async t=>{
  const host=createInvocation({tenant:'test',user:'keeper',app:'desk',generation:1});
  t.after(host.dispose);
  const sent=[];
  const session=createVision({identity:host.identity,enabled:true,provider:async function*(messages) {
    sent.push(JSON.parse(messages[1].content).question);
    yield '{"answer":"Nine.","refs":["L1"]}';
  }});
  const items=[{label:'Log',read:()=>({kind:'document',text:'The ferry leaves at nine.'})}];
  const {press,draw,screen}=panel(t,()=>h(VisionPanel,{session,items}));
  await press({name:'paste',text:'ferry'});
  await press('enter');
  for (const [w,h] of [[41,14],[40,15],[32,10]]) {
    assert.match(await press('f3'),/Q> ferry.*Y Send/);
    screen.resize(w,h);
    assert.doesNotMatch(draw(),/Y Send/);
    screen.resize(40,14);
    draw();
    const first=draw();
    assert.match(first,/Q> ferry.*ferry.*F3 Ask/);
    assert.doesNotMatch(first,/Y Send/);
  }
  screen.resize(41,14);
  draw();
  await press('f3');
  screen.resize(40,14);
  draw();
  await press('y');
  assert.deepEqual(sent,[]);
  await press('backspace');
  await press('enter');
  await press('f3');
  await press('y');
  assert.deepEqual(sent,['ferry']);
});

test('Lookout rejects replaced, unavailable or changed evidence before sending and before display',async t=>{
  const host=createInvocation({tenant:'test',user:'keeper',app:'desk',generation:1});
  t.after(host.dispose);
  let calls=0,text='Old text';
  const items=[{label:'Log',read:()=>{
    if (!text) throw Error('private details');
    return {kind:'document',text};
  }}];
  const session=createVision({identity:host.identity,enabled:true,provider:async function*() {
    calls++;
    text='Changed during reply';
    yield '{"answer":"Stale response","refs":["L1"]}';
  }});
  const {press}=panel(t,()=>h(VisionPanel,{session,items}));
  for (const next of ['Replacement',null]) {
    await press('f3');
    text=next;
    const result=await press('y');
    assert.match(result,/Refresh with Enter/);
    assert.doesNotMatch(result,/Old text|private details|Replacement/);
    text='Old text';
    await press('enter');
  }
  assert.equal(calls,0);
  await press('f3');
  const result=await press('y');
  assert.equal(calls,1);
  assert.match(result,/Refresh with Enter/);
  assert.doesNotMatch(result,/Old text|Stale response|Changed during reply/);
});

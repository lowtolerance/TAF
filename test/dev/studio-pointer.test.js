import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createElement as h,runView} from '@lowtolerance/taf';
import {captureProject,openPreviewSession} from '@lowtolerance/taf/dev';
import {assertCleanCapture,recordApp,replayApp} from '@lowtolerance/taf/testing';

// A moving surface and a sibling whose changing label revises the hit map.
// The original surface must retain capture without a synthetic second press.
function pad(ui,replace=false,maxKeysPerTurn) {
  const frame = ui.screen.snapshot();
  let log = '', moves = 0;
  return runView(ui,({drag})=>h('layer',null,
    h('text',{w:76,h:1},(drag?'held ':'idle ')+log),
    h('surface',{id:replace && moves?'replacement':'pad',x:2,y:1,w:20,h:5,frame,
      onPointer:e=>{log+=e.action==='wheel'?'W'+e.deltaRows:'C'+e.col;},
      onDrag:e=>{
        if (e.action==='move') moves++;
        log+=(e.action==='move'?'M':'E')+e.startCol+'>'+e.col+(e.shift?'s':'');
      }}),
    h('button',{x:33,y:2,w:12,id:'state'},moves%2?'Dragging':'Ready')
  ),{maxKeysPerTurn,pointer:true,onKey:({key},ctx)=>{ if (key.ch==='q') ctx.exit(); }});
}

const steps = [
  {drag:[[3,2],[4,2],[5,2],[6,2],[7,2],[3,2]]},
  {drag:[[3,2],[28,3]]}, {click:[5,2]}, {wheel:[4,2,-1]}, {key:'q'},
];
for (const profile of ['web','ansi','modern']) {
  test(profile+' drag paths, endpoint-only gesture, click and wheel replay through the normal reader',async()=>{
    const {capture,trace} = await recordApp(pad,{profile,steps});
    assert.match(capture.text,/idle M1>2M1>3M1>4M1>5E1>1E1>26C3W-1/);
    assert.equal(trace.checkpoints.length,steps.length+1);
    assert.equal(trace.options.mouse,true);
    assertCleanCapture(capture);
    assertCleanCapture(await replayApp(pad,trace));
    if (profile!=='web') {
      const raw = Buffer.from(capture.wireBase64,'base64').toString('latin1');
      assert.ok(raw.includes('\x1b[?1002h'));
      assert.ok(raw.includes('\x1b[?1002l'));
    }
  });
}

test('reject malformed gestures, stationary drags and unavailable protocols before starting a project',async()=>{
  for (const step of [
    {drag:[[0,1]]}, {drag:[[0,1],[0,1]]}, {drag:[[2,1],[80,2]]}, {drag:[[1,1],null]},
    {drag:[[0,1],[3,1.5]]}, {drag:Array(65).fill([0,1])}, {wheel:[2,1,2]}, {wheel:[3,-1,1]},
  ]) await assert.rejects(captureProject({steps:[step]}),{code:'TAF_OPTIONS'});
  for (const step of [steps[0],steps[3]]) {
    await assert.rejects(captureProject({profile:'ansi',plain:true,steps:[step]}),{code:'TAF_OPTIONS'});
    await assert.rejects(captureProject({mouse:false,steps:[step]}),{code:'TAF_OPTIONS'});
  }
  const {trace} = await recordApp(pad,{profile:'ansi',steps});
  trace.options.mouse=false;
  await assert.rejects(replayApp(pad,trace),/requires mouse/);
});

async function start(t,replace=false,maxKeysPerTurn) {
  const directory=mkdtempSync(join(tmpdir(),'taf pad '));
  const entry=join(directory,'pad.mjs');
  const framework=import.meta.resolve('@lowtolerance/taf');
  writeFileSync(entry,`import {createElement as h,runView} from ${JSON.stringify(framework)};
    ${pad.toString()}
    export default ui=>pad(ui,${replace},${maxKeysPerTurn});`);
  const events = new EventEmitter();
  let frame, session;
  t.after(async()=>{
    await session?.close();
    rmSync(directory,{recursive:true,force:true,maxRetries:5});
  });
  session = await openPreviewSession({directory,entry,onFrame:s=>{
    frame=s.frame;
    events.emit('frame');
  }});
  assert.equal(frame.pointerDrag,true);
  async function until(matches) {
    const signal=AbortSignal.timeout(10000);
    while (!matches(frame.ch.join(''),frame)) await once(events,'frame',{signal});
    return frame.pointerRevision;
  }
  return {session,until,token:frame.pointerRevision};
}

const gesture=(action,col,previousCol=3)=>({type:'drag',action,button:0,target:'picture',col,row:2,
  startCol:3,startRow:2,previousCol,previousRow:2,shift:true,alt:false,ctrl:false});

test('live drag follows a fresh revision, releases outside the pad, and never duplicates clicks',async t=>{
  const {session,until,token}=await start(t);
  assert.equal(session.drag(gesture('move',4),token+1),false);
  assert.equal(session.drag(gesture('move',80),token),false);
  assert.equal(session.drag(gesture('move',4),token),true);
  const fresh=await until(s=>s.startsWith('held M1>2s'));
  assert.notEqual(fresh,token);
  assert.equal(session.drag(gesture('end',30,4),fresh),true);
  await until(s=>s.startsWith('idle M1>2sE1>28s'));
  assert.equal(session.wheel(2,1,0,fresh),false);
  assert.equal(session.wheel(2,1,1,fresh),true);
  assert.equal(session.drag(gesture('end',5),fresh),true);
  assert.equal(session.click(4,2,fresh),true);
  await until(s=>s.startsWith('idle M1>2sE1>28sW1E1>3sC2'));
});

test('interruption cancels a live drag without a late release, click or stuck preview',async t=>{
  const {session,until,token}=await start(t);
  let current=token, log='';
  for (const interrupt of [
    ()=>session.cancelDrag(),
    ()=>!session.drag(gesture('end',5,4),current+1),
    ()=>!session.drag(gesture('end',-1,4),current),
    ()=>session.key({name:'escape'}),
    ()=>session.resize(72,20),
  ]) {
    assert.equal(session.drag(gesture('move',4),current),true);
    log+='M1>2s';
    current=await until(s=>s.startsWith('held '+log));
    assert.equal(interrupt(),true);
    assert.equal(session.drag(gesture('end',5,4),current),false);
    current=await until(s=>s.startsWith('idle '+log+' '));
    assert.equal(session.cancelDrag(),false);
  }
  assert.equal(session.drag(gesture('end',4),token),false);
  await session.close();
  assert.equal(session.drag(gesture('end',4),current),false);
});

// One key per turn forces a dispatch yield between the press and the
// move. The release can already be queued when that move revises the map.
for (const budget of [undefined,1]) {
  test('queued motion and release survive sibling redraws without activating a replacement surface'+
    (budget?' across a dispatch yield':''),async t=>{
    for (const replace of [false,true]) {
      const {session,until,token}=await start(t,replace,budget);
      assert.equal(session.drag(gesture('move',4),token),true);
      assert.equal(session.drag(gesture('end',8,4),token),true);
      const fresh=await until(s=>s.startsWith(replace?'held M1>2s':'idle M1>2sE1>6s'));
      assert.notEqual(fresh,token);
      assert.equal(session.wheel(4,2,1,fresh),true);
      await until(s=>s.startsWith(replace?'idle M1>2sW1':'idle M1>2sE1>6sW1'));
    }
  });
}

test('queued cancel clears a captured drag across a dispatch yield',async t=>{
  const {session,until,token}=await start(t,false,1);
  assert.equal(session.drag(gesture('move',4),token),true);
  assert.equal(session.cancelDrag(),true);
  const fresh=await until(s=>s.startsWith('idle M1>2s '));
  assert.notEqual(fresh,token);
  assert.equal(session.click(4,2,fresh),true);
  await until(s=>s.startsWith('idle M1>2sC2 '));
});

import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {assertAccessible,assertCleanCapture,captureApp,recordApp,replayApp} from '@lowtolerance/taf/testing';
import {formatDebug} from '@lowtolerance/taf/dev';
import pulse from '../../examples/pulse-lab/src/app.js';
import {projectStudio} from '../../examples/studio/app.js';
import {inspectionLines} from '../../examples/studio/inspect.js';
import {captureDrag} from '../../examples/studio/preview.js';

const directory=fileURLToPath(new URL('../../examples/pulse-lab',import.meta.url));
const app=projectStudio({directory,trust:true});
const steps=keys=>keys.map(k=>typeof k==='string'?{key:k}:k);
async function see(profile,keys,options={}) {
  const r=await captureApp(app,{profile,steps:steps(keys),timeoutMs:45000,inspect:true,...options});
  assertCleanCapture(r);
  assertAccessible(r);
  return r;
}

for (const profile of ['web','ansi','modern']) {
  test('Pulse Lab '+profile+' captures keys, frame time, wheel and one whole drag across profiles',async()=>{
    const cycle={web:[],ansi:['c'],modern:['c','c']}[profile];
    // The 40x14 child starts at (33,5) in the 80x25 Studio deck.
    const result=await see(profile,['2',...cycle,'i','left','s','space','f8',',','[','.',
      {wheel:[41,10,1]},{drag:[[40,11],[42,12],[45,13]]}]);
    assert.match(result.text,/Probe 7,4  Ping 100ms/);
    assert.match(result.text,/Target 12,6/);
    assert.match(result.text,/Step 7 +\/ +drag/);
    if (profile==='ansi') assert.ok(Buffer.from(result.wireBase64,'base64').includes('\x1b[?1002h'));
  });
  test('Pulse Lab '+profile+' replays modified keys and application Escape',async()=>{
    const {capture,trace}=await recordApp(pulse,{profile,steps:steps(['shift-right','ctrl-g','escape'])});
    assert.match(capture.text,/Menu open/);
    assert.match(capture.text,/Key Ctrl\+g/);
    assertCleanCapture(await replayApp(pulse,trace));
    assert.ok(trace.checkpoints[1].snapshot.semantics.some(item=>item.label==='Target 15,3'));
  });
  test('Pulse Lab '+profile+' keeps simulation ticks in the debugger and typed text out',async()=>{
    // Replay fixtures intentionally contain the inputs. Only detached diagnostics
    // should be shared, and only after checking their metadata.
    const secret='key-742';
    const {capture,trace}=await recordApp(pulse,{profile,debug:true,mouse:false,
      steps:steps(['left','space',{advance:200},{text:secret},'b'])});
    const replay=await replayApp(pulse,trace,{debug:true});
    const frames=r=>r.debug.events.filter(e=>e.kind==='frame').map(e=>[e.step,e.tick]);
    assert.deepEqual(frames(replay),frames(capture));
    for (const result of [capture,replay]) {
      assertCleanCapture(result);
      assert.match(result.text,/Target 7,3/);
      assert.equal(result.debug.frame.simulation.tick,4);
      assert.ok(result.debug.events.some(e=>e.input==='text'));
      assert.equal(JSON.stringify(result.debug).includes(secret),false);
      assert.match(formatDebug(result.debug),/tick 4/);
      assert.match(inspectionLines(result,'trace',36,true).join(' '),/tick 4/);
    }
  });
}

test('Preview reserves no application shortcut while sending keys and has a byte-only escape hatch',async()=>{
  const r=await see('ansi',['2','i','l','q','tab','escape','ctrl-g','5','2'],{mouse:false});
  assert.match(r.text,/Menu open/);
  assert.match(r.text,/Key tab/);
  assert.match(r.text,/Step 4/);
  assert.equal(r.exited,false);
  const literal=await see('web',['2','f8']);
  assert.match(literal.text,/Key f8/);
  const small=await see('web',['2','i','space','f8','.',','],{cols:40,rows:14,reducedMotion:true});
  assert.match(small.text,/Ping 150ms/);
  assert.doesNotMatch(small.text,/\*/);
});

test('Live tools leave the same worker active across pause, slow motion, resize and dock changes',async()=>{
  const first=await see('web',['l','f8','p','5','f8'],{cols:100,rows:27});
  assert.match(first.text,/LIVE +Paused/);
  assert.match(first.text,/LIVE \/ stats/);
  assert.match(first.text,/Budget .*ms/);
  assert.match(first.text,/Tick \d+ +\/ +\d+ dropped/);
  assert.match(first.text,/Actions 0 queued/);
  const second=await see('ansi',['l','ctrl-g','p',',','.','p','s','3',{resize:[80,25]},'f8'],{mouse:false});
  assert.match(second.text,/LIVE +0.5x/);
  assert.match(second.text,/LIVE \/ tree/);
  const small=await see('ansi',['l','f8','p','f8'],{cols:40,rows:12,mouse:false});
  assert.match(small.text,/LIVE +Paused +#\d+ +[\d.]+ms/);
  const stopped=await see('ansi',['l','ctrl-g','q'],{plain:true,mouse:false});
  assert.match(stopped.text,/Live session stopped/);
});

test('a completed long drag is bounded and a lost press cannot create a new path',()=>{
  let path;
  const frame={cols:120,rows:24};
  for (let col=1;col<100;col++) path=captureDrag(path,
    {col,row:1,startCol:0,startRow:1,previousCol:col-1,previousRow:1},frame);
  assert.ok(path.length<=64);
  assert.deepEqual(path[0],[0,1]);
  assert.deepEqual(path.at(-1),[99,1]);
  const end={col:120,row:1,startCol:0,startRow:1,previousCol:99,previousRow:1};
  assert.equal(captureDrag(path,end,frame),undefined);
  assert.equal(captureDrag(undefined,{...end,col:100},frame),undefined);
});

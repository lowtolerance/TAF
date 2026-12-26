import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h, Timeline, runView} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {formatInspection, inspectSession} from '../../src/dev/inspect.js';
import {cleanInput} from '../../src/dev/server.js';
import {inputQueue} from '../../src/dev/web/responsive.js';

test('inspection accepts only bounded commands and coalesces consecutive scrub positions',async()=>{
  const seek = {type:'motion',action:'seek',ms:300,token:11};
  assert.deepEqual(cleanInput({...seek,extra:'secret'}),seek);
  for (const bad of [{ms:-1},{ms:Infinity},{ms:2**31},{ms:1.2},{token:0},{action:'remove'}])
    assert.equal(cleanInput({...seek,...bad}),null);
  const session = {}, sent = [];
  const send = inputQueue(()=>session,async (_,command)=>sent.push(command));
  const play = {type:'motion',action:'play',token:11};
  send(play);
  for (let ms=0;ms<100;ms++) send({...seek,ms});
  send({...seek,token:12});
  send(play);
  await turn();
  assert.deepEqual(sent,[play,{...seek,ms:99},{...seek,token:12},play]);
});

test('inspector tokens control the active player, expire on replacement and expose only numeric sampling data',async t=>{
  let revision = 0, ctx;
  const wire = new MemoryTransport({cells:true}), session = new TerminalSession(wire);
  t.after(()=>session.close());
  const report = inspectSession(session);
  const spec = {id:'private',loop:true,tracks:[
    {target:'secret',property:'x',from:0,to:10,durationMs:1000},
  ]};
  const done = runApp(session,ui=>runView(ui,c=>{
    ctx=c;
    return h(Timeline,{spec,revision,cues:[{name:'hidden-hit',asset:'sensitive'}]},
      h('text',{id:'secret'},'hidden-data'));
  },{now:()=>0}));
  const first = report();
  assert.doesNotMatch(JSON.stringify(first),/private|secret|sensitive|hidden-hit|hidden-data/);
  assert.match(formatInspection(first),/Timeline 1 .*1 track .*0 skipped frames/);
  const [{token,channelMs}] = first.motion.timelines;
  assert.ok(token>0 && channelMs.length===1 && channelMs[0]>=0);
  report.control({token,action:'seek',ms:400});
  await turn();
  const p = ctx.motion.get('private');
  assert.equal(p.status,'paused');
  assert.equal(p.positionMs,400);
  report.control({token,action:'next'});
  await turn();
  assert.equal(p.positionMs,450);
  revision++;
  ctx.invalidate();
  await turn();
  assert.equal(p.status,'cancelled');
  assert.notEqual(report().motion.timelines[0].token,token);
  report.control({token,action:'pause'});
  assert.equal(ctx.motion.get('private').status,'playing');
  ctx.exit();
  await done;
  report.control({token,action:'next'});
  assert.equal(session.reading,false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {workspace,taskSwitcher} from '@lowtolerance/taf/term/workspace';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {runApp} from '@lowtolerance/taf/runtime';
function fixture(){
  let raw,time=1;
  const a={title:'Counter',start:()=>({n:0}),valid:s=>Number.isInteger(s.n),
    input:s=>s.n++,tick:s=>s.n++,summary:s=>String(s.n),paint:(screen,s)=>screen.put(0,0,'Value '+s.n)};
  return {opts:{owner:'a',apps:{one:a,two:{...a,background:true}},load:()=>raw,
    save:(_,s)=>{raw=s;},now:()=>time},advance:()=>time+=86400000,corrupt:()=>raw='{'};
}
test('foreground, suspended and background tasks survive a fresh host and refuse stale owners',()=>{
  const f=fixture(),d=workspace(f.opts);
  d.enter(); d.select('one');d.dispatch({name:'enter'});d.select('two');d.tick();
  d.select(null);d.tick();
  assert.deepEqual(d.list().map(r=>r.detail),['1','2']);
  d.select('one');d.detach();
  assert.throws(()=>d.select(null));
  assert.equal(workspace(f.opts).active,'one');
  assert.equal(workspace({...f.opts,owner:'b'}).active,null);
  f.advance();assert.equal(workspace(f.opts).active,null);
  f.corrupt();assert.equal(workspace(f.opts).interrupted,false);
});
test('failed writes and task limits preserve last committed state',()=>{
  const f=fixture(),d=workspace({...f.opts,limit:1});
  d.enter();d.select('one');assert.throws(()=>d.select('two'));
  assert.equal(d.active,'one');d.stop('one');assert.equal(d.active,null);
  const broken=workspace({...f.opts,save(){throw Error('full');}});
  assert.throws(()=>broken.select('two'));assert.equal(broken.active,null);
});
for (const profile of ['ansi','modern']) test('one reader, switch, discard and return on '+profile,async()=>{
  const f=fixture(),d=workspace(f.opts);
  const wire=new MemoryTransport({caps:makeCaps(profile),cols:40,rows:14,capacity:100});
  const session=new TerminalSession(wire);
  try {
    const task=runApp(session,ui=>taskSwitcher(ui,d));
    for(const key of ['1','a','escape','2','escape','x','y','escape'])
      session.post(key==='escape'?{name:key}:{name:'char',ch:key});
    await task;
    assert.equal(session.reading,false);
    assert.deepEqual(d.list().map(r=>r.detail),['1','']);
    assert.equal(workspace(f.opts).interrupted,false);
    assert.doesNotMatch(Buffer.concat(wire.take()).toString(),/\x1b(?:_|P)/);
  } finally {session.close();}
});

function hosted(){
  const f=fixture(),log=[];
  let access=true;
  f.opts.apps=Object.fromEntries(['editor','chat','audio','files'].map((id,i)=>[id,{
    title:id,start:()=>({}),valid:s=>!!s,background:i>0,available:()=>access,
    summary:()=>id+' ready',
    async open(ui){
      log.push(id);
      const k=await ui.key();
      if (k.name==='f7') return 'parked';
    },
    async stop(){log.push('close '+id);}
  }]));
  return {...f,log,lock(){access=false;}};
}
for(const profile of ['ansi','modern']) test('hosted apps yield one reader and recover after a drop on '+profile,async()=>{
  const f=hosted(),d=workspace(f.opts);
  const make=()=>new TerminalSession(new MemoryTransport({caps:makeCaps(profile),cols:40,rows:14,capacity:128}));
  const first=make(),second=make();
  const post=(s,...keys)=>keys.forEach(ch=>s.post(ch.length===1?{name:'char',ch}:{name:ch}));
  try {
    const run=runApp(first,ui=>taskSwitcher(ui,d,{initialTask:'editor'}));
    post(first,'f7','2','f7','3','f7','4','f7','1');
    await new Promise(r=>setImmediate(r));
    assert.deepEqual(f.log,['editor','chat','audio','files','editor']);
    assert.deepEqual(d.list().map(r=>r.status),['active','background','background','background']);
    assert.throws(()=>d.select('files'),/progress/);
    await assert.rejects(d.launch({}),/progress/);
    first.close();await assert.rejects(run);
    const next=workspace(f.opts);
    assert.equal(next.active,'editor');
    const resume=runApp(second,ui=>taskSwitcher(ui,next));
    post(second,'f7','x','y','escape');
    await resume;
    assert.deepEqual(f.log.slice(-2),['editor','close editor']);
    assert.equal(next.list()[0].status,'start');
    assert.equal(second.reading,false);
    assert.equal(next.interrupted,false);
  } finally {first.close();second.close();}
});
test('hosted cleanup failure, disconnect and permission loss keep private checkpoints safe',async()=>{
  const f=hosted(),d=workspace(f.opts);
  d.enter();d.select('chat');
  f.opts.apps.chat.stop=async()=>{throw Error('busy');};
  await assert.rejects(d.discard('chat'),/busy/);
  assert.equal(d.active,'chat');
  const ac=new AbortController();
  f.opts.apps.chat.open=async()=>{ac.abort();};
  await assert.rejects(d.launch({signal:ac.signal}));
  assert.equal(workspace(f.opts).active,'chat');
  f.lock();
  assert.equal(await d.launch({}),'locked');
  assert.equal(d.active,null);
  assert.equal(d.list()[1].detail,'');
  assert.throws(()=>d.select('chat'),/unavailable/);
  assert.deepEqual(f.log,[]);
});
test('direct launch returns to parent on normal exit',async()=>{
  const f=hosted(),d=workspace(f.opts);
  const s=new TerminalSession(new MemoryTransport({caps:makeCaps('modern'),cols:80,rows:25}));
  try {
    const task=runApp(s,ui=>taskSwitcher(ui,d,{initialTask:'audio'}));
    s.post({name:'escape'});await task;
    assert.equal(d.interrupted,false);
    assert.equal(d.list()[2].status,'start');
  } finally {s.close();}
});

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

import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createHub} from '@lowtolerance/taf/interop';
import {createInvocation} from '@lowtolerance/taf/host';

const topic = 'arena.spectate.v1';
const publisher = {user:'Lee',app:'example.arena',publish:[topic],grants:['presence','share']};
const reader = {user:'Pat',app:'example.lobby',subscribe:[topic],grants:['watch','spectate']};
const allowed = ({viewer,source,topic:name,tenant})=>viewer.user==='Pat' &&
  viewer.app==='example.lobby' && source.user==='Lee' && source.app==='example.arena' &&
  name===topic && tenant==='local';

function pair(options={}) {
  const hub = createHub({canSee:()=>true,canView:allowed,...options});
  const source = hub.open(publisher), viewer = hub.open(reader), events=[];
  const unsubscribe = viewer.subscribe(topic,event=>events.push(event));
  source.enter();
  return {hub,source,viewer,events,unsubscribe};
}

test('explicit mode selection, one-use receiver tokens and independent full-screen consent',async()=>{
  let full = true;
  const {hub,source,viewer,events}=pair({canView:q=>allowed(q) && (q.mode==='pip' || full)});
  const other = hub.open(reader), second=[];
  other.subscribe(topic,e=>second.push(e));
  const feed=source.shareView(topic,'Final lap');
  const lines=['Lap 9'];
  assert.ok(feed.update(lines));
  lines[0]='changed';
  assert.equal(events.length,0);
  await turn();
  const {token,modes}=events[0].view;
  assert.deepEqual(modes,['pip','full']);
  assert.ok(Object.isFrozen(modes) && Object.isFrozen(events[0].view));
  assert.notEqual(token,second[0].view.token);
  assert.equal(other.openView(token,'full'),undefined);
  const pip=viewer.openView(token,'pip');
  assert.deepEqual(pip.read(),{mode:'pip',revision:1,lines:['Lap 9']});
  assert.throws(()=>pip.read().lines.push('write'));
  assert.equal(viewer.openView(token,'full'),undefined);
  assert.equal(other.openView(second[0].view.token,'full').read().mode,'full');
  full=false;
  assert.equal(pip.setMode('full'),false);
  assert.equal(pip.read().mode,'pip');
  full=true;
  assert.equal(pip.setMode('full'),true);
  assert.equal(pip.read().mode,'full');
  full=false;
  assert.equal(pip.read(),undefined);
  full=true;
  assert.equal(pip.read(),undefined);
  assert.throws(()=>viewer.join(token),/grant/);
});

test('grants, same-tenant visibility and host permission are required before queuing and on delivery',async()=>{
  let consent = false, visible = true;
  const {hub,viewer,source,events}=pair({canSee:()=>visible,
    canView:q=>consent && allowed(q) && q.mode==='pip'});
  let leaks=0;
  for (const o of [{tenant:'other'},{user:'someone'},{app:'elsewhere'},{grants:['watch']},{grants:['spectate']}])
    hub.open({...reader,...o}).subscribe(topic,()=>leaks++);
  source.shareView(topic,'No consent');
  consent=true;
  await turn();
  source.shareView(topic,'Revoked before dispatch');
  consent=false;
  hub.sweep();
  consent=true;
  await turn();
  assert.equal(events.length,0);
  source.shareView(topic,'Restricted');
  await turn();
  assert.equal(leaks,0);
  assert.deepEqual(events[0].view.modes,['pip']);
  assert.equal(viewer.openView(events[0].view.token,'full'),undefined);
  assert.equal(viewer.openView(events[0].view.token,'pip'),undefined);
  source.shareView(topic,'Restricted');
  await turn();
  visible=false;
  assert.equal(viewer.openView(events[1].view.token,'pip'),undefined);
  assert.throws(()=>viewer.shareView(topic,'not allowed'),/grant/);
  const quiet=createHub({canSee:()=>true});
  const s=quiet.open(publisher);
  s.enter();
  quiet.open(reader).subscribe(topic,()=>leaks++);
  s.shareView(topic,'No host policy');
  await turn();
  assert.equal(leaks,0);
});

test('notice lifetime is separate from a revocable, renewable spectator lease',async()=>{
  let ms = 0;
  const {source,viewer,events,hub}=pair({now:()=>ms,leaseMs:20});
  source.shareView(topic,'Brief',{ttlMs:2});
  await turn();
  ms=2;
  assert.equal(viewer.openView(events[0].view.token,'pip'),undefined);
  const feed = source.shareView(topic,'Ready',{ttlMs:2});
  await turn();
  const frames=[];
  const view = viewer.openView(events[1].view.token,'full',()=>frames.push(view.read()));
  ms=19;
  assert.ok(source.renew());
  ms=20;
  assert.ok(feed.update(['Held']));
  await turn();
  assert.equal(frames[0].lines[0],'Held');
  ms=39;
  hub.sweep();
  await turn();
  assert.equal(frames.length,2);
  assert.equal(frames[1],undefined);
  assert.equal(feed.update(['Late']),false);
  assert.equal(view.read(),undefined);
  assert.throws(()=>source.shareView(topic,'Expired'),/Presence/);
});

test('snapshots are bounded and literal, invalid replacements keep the last good feed',async()=>{
  const {source,viewer,events}=pair();
  const feed=source.shareView(topic,'Ready');
  await turn();
  const view=viewer.openView(events[0].view.token,'pip');
  assert.throws(()=>source.shareView(topic,'\x1b[2J'));
  assert.throws(()=>source.shareView('other.topic.v1','Hidden'),/grant/);
  for (const bad of [[],['\x1b[2J'],['\u202e'],['line\n'],['\ud800'],[{}],['x'.repeat(257)],
    Array(25).fill('line'),Array(24).fill('界'.repeat(128))]) assert.throws(()=>feed.update(bad));
  assert.equal(view.read().revision,0);
  assert.ok(feed.update(['Visible']));
  assert.equal(view.read().revision,1);
  feed.close();
  assert.equal(view.read(),undefined);
});

test('a blocked spectator coalesces updates independently, without retaining a backlog',async()=>{
  const {source,viewer,events,hub}=pair();
  const other=hub.open(reader), inbox=[];
  other.subscribe(topic,event=>inbox.push(event));
  const feed=source.shareView(topic,'Starting');
  await turn();
  const gate=Promise.withResolvers(), seen=[];
  let fast=0;
  const view=viewer.openView(events[0].view.token,'pip',async()=>{
    seen.push(view.read()?.revision);
    await gate.promise;
  });
  const full=other.openView(inbox[0].view.token,'full',()=>{fast++;});
  for (let batch=0;batch<3;batch++) {
    for (let i=0;i<1000;i++) feed.update([String(i)]);
    await turn();
  }
  assert.deepEqual(seen,[1000]);
  assert.equal(fast,3);
  assert.equal(hub.stats().queued,0);
  gate.resolve();
  await turn();
  await turn();
  assert.deepEqual(seen,[1000,3000]);
  full.close();
  full.close();
  feed.update(['Stop']);
  view.close();
  await turn();
  assert.equal(fast,3);
  assert.equal(seen.length,2);
});

test('lease replacement, loss of visibility, unsubscribe and teardown retire stale handles',async()=>{
  for (const action of ['replace','leave','close','abort','deny','unsubscribe']) {
    let visible=true;
    const {source,viewer,events,hub,unsubscribe}=pair({canSee:()=>visible});
    const ctl=new AbortController(), inbox=[];
    const board=createInvocation({tenant:'local',user:'Pat',app:reader.app,generation:1,signal:ctl.signal},
      {interop:{hub,grants:reader.grants,subscribe:[topic]}});
    const port=board.services.interop;
    port.subscribe(topic,e=>inbox.push(e));
    const feed=source.shareView(topic,'Watch');
    await turn();
    const view=viewer.openView(events[0].view.token,'pip');
    let calls=0;
    const child=port.openView(inbox[0].view.token,'pip',()=>{calls++;});
    feed.update(['Pending']);
    if (action==='replace') source.enter();
    if (action==='leave') source.leave();
    if (action==='close') source.close();
    if (action==='abort') ctl.abort();
    if (action==='deny') { visible=false; hub.sweep(); visible=true; }
    if (action==='unsubscribe') unsubscribe();
    await turn();
    if (action==='abort') assert.equal(calls,0);
    else assert.equal(view.read(),undefined);
    if (action!=='unsubscribe') assert.equal(child.read(),undefined);
    board.dispose();
    source.close();
    viewer.close();
    assert.equal(hub.stats().ports,0);
  }
});

test('a new broadcast invalidates queued actions and failed policy checks disclose nothing',async()=>{
  const {source,viewer,events}=pair();
  const old = source.shareView(topic,'Stale');
  source.shareView(topic,'Current');
  await turn();
  assert.deepEqual(events.map(e=>e.text),['Current']);
  assert.equal(old.update(['Retry']),false);
  const token=events[0].view.token;
  source.shareView(topic,'Replacement');
  assert.equal(viewer.openView(token,'pip'),undefined);
  for (const policy of ['canSee','canView']) {
    const denied=pair({[policy]:async()=>{throw Error('Policy backend unavailable');}});
    denied.source.shareView(topic,'Secret');
    await turn();
    assert.equal(denied.events.length,0);
    assert.ok(denied.hub.stats().failures>0);
  }
});

test('one active view and the latest sixteen offers per recipient',async()=>{
  const {hub,viewer,events}=pair({canView:()=>true});
  const sources=[];
  for (let i=0;i<17;i++) {
    const source=hub.open({...publisher,user:'player'+i});
    source.enter();
    sources.push(source);
  }
  for (const source of sources) source.shareView(topic,'Watch?');
  await turn();
  assert.equal(events.length,17);
  assert.equal(viewer.openView(events[0].view.token,'pip'),undefined);
  const pip = viewer.openView(events[1].view.token,'pip');
  assert.equal(pip.read().mode,'pip');
  const full = viewer.openView(events[2].view.token,'full');
  assert.equal(pip.read(),undefined);
  assert.equal(full.read().mode,'full');
});

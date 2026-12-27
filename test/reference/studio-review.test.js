import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {parseManifest} from '@lowtolerance/taf/manifest';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';
import {createStudioReview} from '../../examples/studio/review.js';

const app='studio.notes', tenant='demo', user='author', reviewer='operator';
const reader={tenant,user:'reader'};
const authorize=q=>q.user===(q.action==='launch' ? reader.user : q.action==='submit' ? user : reviewer);
const options={tenant,user,app,reviewer,authorize};
const denied=/denied/i;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

// Synthetic broker inputs isolate failed report and byte checks. The M3
// end-to-end rehearsal supplies the actual qualification job's report.
function fixture(version='0.1.0',overrides={}) {
  const json=JSON.stringify({schema:1,id:app,label:'Notes',entry:'notes',version,taf:'^1.4.0',...overrides});
  const bytes=archive(entry('package/taf.json',json),entry('package/dist/app.js','throw Error("never import an archive")'));
  const report={schema:1,target:'1.4.0',manifest:parseManifest(json,{target:'1.4.0'}),
    checks:['options','manifest','build','tests','ansi','web','package'],
    captures:['ansi','web'].map(profile=>({profile,frameSha256:sha(profile)})),
    bundle:{sha256:sha(bytes),size:bytes.length,files:2}};
  return [report,bytes];
}

function review(t,extra) {
  const result=createStudioReview({...options,...extra});
  t.after(result.close);
  return result;
}

test('Studio drops submissions cancelled during the operator digest check before staging',t=>{
  const grant=new AbortController();
  const host=review(t,{authorize:q=>{
    if (q.action==='submit') grant.abort();
    return authorize(q);
  }});
  const [report,bytes]=fixture();
  assert.throws(()=>host.submit(report,bytes,grant.signal),{name:'AbortError'});
  assert.deepEqual(host.submissions(),[]);
});

test('Studio signs only the assigned app, complete report and exact archive in its own store',t=>{
  assert.throws(()=>createStudioReview({...options,reviewer:user}),denied);
  const [report,bytes]=fixture(), host=review(t);
  assert.throws(()=>review(t,{authorize:async()=>true}).submit(report,bytes),denied);
  assert.throws(()=>host.submit({...report,checks:report.checks.filter(k=>k!=='tests')},bytes),denied);
  assert.throws(()=>host.submit({...report,captures:report.captures.slice(0,1)},bytes),denied);
  const size=1024*1024+1;
  assert.throws(()=>host.submit({...report,bundle:{...report.bundle,size}},Buffer.alloc(size)),denied);
  assert.throws(()=>host.submit(...fixture('0.1.0',{id:app+'.other'})),denied);
  assert.throws(()=>host.submit({...report,manifest:{...report.manifest,label:'Other'}},bytes),denied);
  const changed=Buffer.from(bytes);
  changed[0]^=1;
  assert.throws(()=>host.submit(report,changed),/SHA-256/);
  assert.deepEqual(host.submissions(),[]);
  const ticket=host.submit(report,bytes);
  assert.deepEqual(ticket,{id:app,version:'0.1.0',sha256:sha(bytes)});
  assert.ok(Object.isFrozen(ticket));
  const peer=review(t,{tenant:'other'});
  assert.throws(()=>peer.plan(ticket.sha256),denied);
  peer.submit(report,bytes);
  bytes.fill(0);
  const plan=host.plan(ticket.sha256);
  assert.ok(plan.origin.proof && plan.origin.visibility==='private' && plan.ready);
  assert.equal(plan.candidate.sha256,ticket.sha256);
  assert.throws(()=>peer.approve(ticket.sha256,plan.reviewId),/changed/i);
  assert.deepEqual(peer.list(),[]);
  assert.deepEqual(host.list(),[]);
});

test('Studio requires an independent, current decision, including on rollback and launch',async t=>{
  let blocked;
  const host=review(t,{authorize:q=>authorize(q) && blocked!==q.action});
  const a=host.submit(...fixture()), b=host.submit(...fixture('0.2.0'));
  const bind={...a,entry:'notes',app:async ui=>(await ui.key()).name};
  const never=()=>assert.fail('Unexpected host invocation');
  await assert.rejects(host.launch(reader,bind,never),denied);
  const first=host.plan(a.sha256), stale=host.plan(b.sha256);
  for (blocked of ['approve','submit']) assert.throws(()=>host.approve(a.sha256,first.reviewId),denied);
  blocked=undefined;
  host.approve(a.sha256,first.reviewId);
  assert.throws(()=>host.approve(b.sha256,stale.reviewId),/changed/i);
  const second=host.plan(b.sha256);
  assert.equal(second.direction,'upgrade');
  host.approve(b.sha256,second.reviewId);
  await assert.rejects(host.launch(reader,bind,never),denied);
  const rollback=host.plan(a.sha256);
  assert.equal(rollback.direction,'downgrade');
  assert.ok(rollback.warnings.includes('DOWNGRADE'));
  assert.throws(()=>host.approve(a.sha256,first.reviewId),/changed/i);
  assert.equal(host.list()[0].sha256,b.sha256);
  host.approve(a.sha256,rollback.reviewId);
  assert.equal(host.list()[0].sha256,a.sha256);
  await assert.rejects(host.launch({tenant,user},bind,never),denied);
  await assert.rejects(host.launch({...reader,tenant:'other'},bind,never),denied);
  await assert.rejects(host.launch(reader,{...bind,entry:'other'},never),denied);
  const wire=new MemoryTransport({cells:false,caps:makeCaps('ansi')});
  const session=new TerminalSession(wire);
  t.after(()=>session.close());
  const done=runApp(session,ui=>host.launch({...reader,signal:ui.signal},bind,ui.push));
  assert.ok(session.reading);
  await assert.rejects(host.launch(reader,bind,never),denied);
  wire.send(wire.caps.encode('\r'));
  assert.equal(await done,'enter');
  assert.equal(session.reading,false);
});

test('Studio review revokes immediately and drains the last child before cleanup',async t=>{
  const host=review(t);
  const ticket=host.submit(...fixture());
  const plan=host.plan(ticket.sha256);
  host.approve(ticket.sha256,plan.reviewId);
  const session=new TerminalSession(new MemoryTransport({cells:true}));
  t.after(()=>session.close());
  const cleanup=Promise.withResolvers();
  const binding={...ticket,entry:'notes',async app(ui) {
    try { await ui.key(); }
    finally { await cleanup.promise; }
  }};
  const launch=runApp(session,ui=>host.launch(reader,binding,ui.push));
  assert.ok(session.reading);
  const closing=host.close();
  let closed=false;
  closing.then(()=>{closed=true;});
  try {
    assert.equal(host.close(),closing);
    assert.throws(host.list,denied);
    await assert.rejects(host.launch(reader,binding,()=>assert.fail()),denied);
    assert.equal(session.reading,false);
    assert.equal(closed,false);
  } finally { cleanup.resolve(); }
  await assert.rejects(launch,{name:'AbortError'});
  await closing;
  assert.equal(closed,true);
});

test('Studio caps submissions and retains blocked permissions for sysop review only',t=>{
  const host=review(t);
  const ticket=host.submit(...fixture('0.1.0',{requires:['data']}));
  assert.throws(()=>host.submit(...fixture()),/version/);
  const plan=host.plan(ticket.sha256);
  assert.ok(!plan.ready && plan.blockers.includes('MISSING_GRANT'));
  assert.throws(()=>host.approve(ticket.sha256,plan.reviewId),/blocked/i);
  assert.deepEqual(host.list(),[]);
  for (let i=1;i<8;i++) host.submit(...fixture('0.1.'+i));
  assert.throws(()=>host.submit(...fixture('0.1.8')),/full/);
  assert.equal(host.submissions().length,8);
});

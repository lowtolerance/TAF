// Rehearse signed embedded launches on a shared host. All users, documents
// and release identities are synthetic. No network or persistent store.
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {statSync} from 'node:fs';
import {setImmediate as turn} from 'node:timers/promises';
import {defineIntent,intentsFor} from '@lowtolerance/taf/intents';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {intentHost} from './fixtures/intent-host.mjs';

const count = 200, sender = 'bench.writer', reader = 'bench.reader';
const view = defineIntent({app:reader,action:'view',version:1,
  input:value=>value===null,output:value=>typeof value==='string',accepts:['text/plain']});
const content = ({tenant,user})=>'private-note-'+tenant+'-'+user;
const ms = n=>Math.round(n*100)/100;
function distribution(values) {
  assert.equal(values.length,count);
  values.sort((a,b)=>a-b);
  const pct = n=>ms(values[Math.ceil(values.length*n/100)-1]);
  return {samples:values.length,p50:pct(50),p95:pct(95),max:pct(100)};
}

async function measure() {
  const calls = [], owners = new WeakMap(), launch = [], reads = [];
  async function write(ui) {
    const c = owners.get(ui.screen);
    const port = intentsFor(ui);
    ui.screen.put(0,0,'Writer');
    c.start = performance.now();
    const ticket = port.share(view,'bulletin');
    const reply = port.invoke(view,null,ticket);
    if (c.revoke) await assert.rejects(reply);
    else assert.equal(await reply,content(c.principal));
    assert.equal(ui.signal.aborted,false);
    assert.equal(ui.screen.ch.slice(0,6).join(''),'Writer');
    assert.throws(()=>c.document.read());
    c.restored = true;
    assert.equal((await ui.key()).name,'escape');
  }

  async function read(ui) {
    const c = owners.get(ui.screen);
    launch.push(performance.now()-c.start);
    const {source,input,document} = intentsFor(ui).receive(view);
    assert.equal(source,sender);
    assert.equal(input,null);
    c.document = document;
    const before = performance.now();
    const text = document.read();
    reads.push(performance.now()-before);
    assert.equal(text,content(c.principal));
    ui.screen.put(0,0,'Reader');
    assert.equal((await ui.key()).name,'enter');
    return text;
  }

  const fixture = intentHost({
    apps:{[sender]:{app:write},[reader]:{app:read,actions:['view']}},
    limits:{maxActive:2*count,maxPerApp:count,maxPerCaller:2,refreshMs:60000},
    intents:{contracts:[view],authorize:q=>q.source===sender && q.target===reader &&
        q.action==='view' && q.version===1,
      exchange:{read(scope,ref) {
        if (scope.source!==sender || scope.target!==reader || ref!=='bulletin') return;
        return {type:'text/plain',revision:1,data:content(scope)};
      }}},
  });
  const {host} = fixture;
  let failure;
  async function gate(ready) {
    for (let i=0;!calls.every(ready);i++) {
      if (failure) throw failure;
      assert.ok(i<100,'A caller did not reach the input gate');
      await turn();
    }
  }

  try {
    for (let i=0;i<count;i++) {
      const tr = new MemoryTransport({cells:true,cols:40,rows:14});
      const session = new TerminalSession(tr,{diagnostics:true});
      // Every pair shares a user ID and document reference across two tenants.
      const principal = {tenant:'club'+i%2,user:'user'+Math.floor(i/2)};
      const catalog = host.catalog({...principal,signal:session.signal});
      const c = {principal,tr,session,catalog,revoke:i%10===0};
      owners.set(session.screen,c);
      calls.push(c);
    }
    const start = performance.now();
    for (const c of calls) {
      c.done = c.catalog.launch(sender,(app,services)=>runApp(c.session,app,services));
      c.done.catch(error=>{failure ??= error;});
    }
    await gate(c=>c.document && c.session.reading);
    assert.equal(host.active,2*count);
    for (const c of calls) {
      if (c.revoke) host.revoke({...c.principal,app:reader});
      else c.tr.send({name:'enter'});
    }
    await gate(c=>c.restored && c.session.reading);
    assert.equal(host.active,count);
    for (const c of calls) c.tr.send({name:'escape'});
    await Promise.all(calls.map(c=>c.done));
    const elapsedMs = ms(performance.now()-start);
    assert.equal(host.active,0);
    for (const {session} of calls) {
      assert.equal(session.reading,false);
      assert.equal(session.queue.length,0);
      assert.equal(session.diagnostics.overflows,0);
      assert.equal(getEventListeners(session.signal,'abort').length,0);
    }
    const revoked = calls.filter(c=>c.revoke).length;
    const audit = fixture.events();
    const events = (action,outcome)=>audit.filter(e=>e.action===action && e.outcome===outcome).length;
    assert.equal(events('launch','allowed'),2*count);
    assert.equal(events('revoke','committed'),revoked);
    assert.equal(events('close','committed'),2*count-revoked);
    assert.equal(events('close','failed'),revoked);
    const accepted = audit.filter(e=>e.action==='service' && e.service==='intents' &&
      e.operation==='send' && e.outcome==='allowed');
    assert.equal(accepted.length,count);
    assert.equal(new Set(accepted.map(e=>e.tenant+'/'+e.actor)).size,count);
    assert.ok(accepted.every(e=>e.app===sender && e.peer===reader &&
      e.intent===view.action && e.intentVersion===String(view.version)));
    assert.ok(!JSON.stringify(audit).includes('private-note-'));
    return {node:process.version,platform:process.platform,callers:count,revoked,elapsedMs,
      shareToChildMs:distribution(launch),documentReadMs:distribution(reads),
      staleReadsDenied:count,parentsRestored:count,activityEntries:audit.length,
      activityBytes:statSync(fixture.activity).size};
  } finally {
    host.close();
    for (const c of calls) c.session.close();
    await Promise.allSettled(calls.map(c=>c.done));
    fixture.close();
    for (const c of calls) assert.deepEqual(c.tr.eventNames(),[]);
  }
}

console.log(JSON.stringify(await measure()));

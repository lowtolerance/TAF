// Two synthetic caller identities, a separate operator and no network service.
// All installations, signatures, sources and receipts live in disposable roots.
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {buildProject,packageProject} from '@lowtolerance/taf/dev';
import {runApp} from '@lowtolerance/taf/runtime';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import {createStudioHost} from '../examples/studio/host.js';

const tenant='lab', reviewer='operator', grant=new AbortController();
const author={tenant,user:'author',app:'lab.set-list',reviewer,trusted:true,signal:grant.signal};
const reader={...author,user:'reader',app:'lab.other',signal:new AbortController().signal};
const projects=[author,reader];
const denied={code:'TAF_STUDIO_DENIED'}, stale={code:'TAF_STUDIO_STALE'};
const asset='assets/help.md', cues='src/cues.ts';
let block,declineResult=false,decision,hook;
function during(action,callback) {
  hook=next=>{
    if (next!==action) return;
    hook=undefined;
    callback();
  };
}
function authorize({user,app,action,sha256}) {
  hook?.(action);
  if (block===action || !projects.some(p=>p.app===app)) return false;
  if (action==='approve') return user===reviewer && decision===sha256;
  if (['list','plan'].includes(action)) return user===reviewer;
  if (action==='launch') return user===reader.user && app===author.app;
  if (action==='qualify' && declineResult && host.stats().running===0 && !host.stats().queued) {
    if (declineResult==='started') return false;
    declineResult='started';
  }
  return projects.some(p=>p.user===user && p.app===app);
}

const text='Harbor';
const notes='# Harbor cues\n\nPress Enter for the next cue.\n';
const edit=(p,name,change)=>{
  const original=p.read(name);
  return p.save(name,{...original,text:change(original.text)});
};

// Rebuild from independently chosen, known-good source. Never import an
// applicant's submission, a project path, or code found in a package store.
async function reproduce(directory,ticket) {
  const root=join(import.meta.dirname,'..');
  const template=join(root,'src/dev/templates/tsx');
  const file=name=>readFileSync(join(template,name),'utf8');
  mkdirSync(join(directory,'node_modules/@lowtolerance'),{recursive:true});
  symlinkSync(root,join(directory,'node_modules/@lowtolerance/taf'),'junction');
  symlinkSync(join(root,'node_modules/typescript'),join(directory,'node_modules/typescript'),'junction');
  mkdirSync(join(directory,'assets'));
  mkdirSync(join(directory,'src'));
  copyFileSync(join(template,'app.tsx'),join(directory,'src/app.tsx'));
  copyFileSync(join(template,'../jsx/tsconfig.json'),join(directory,'tsconfig.json'));
  writeFileSync(join(directory,cues),file('cues.ts').replace('Intro',text));
  writeFileSync(join(directory,'package.json'),'{"type":"module"}');
  writeFileSync(join(directory,asset),notes);
  const descriptor={...JSON.parse(file('taf.json')),id:author.app};
  writeFileSync(join(directory,'taf.json'),JSON.stringify(descriptor,null,2)+'\n');
  const {sha256}=packageProject({directory,target:'1.4.0',assets:[asset]});
  assert.equal(ticket.sha256,sha256);
  const {entry}=buildProject({directory});
  return {...ticket,entry:descriptor.entry,app:(await import(pathToFileURL(join(directory,entry)))).default};
}

// Send real ANSI bytes through the normal single session reader. Wait for
// acknowledged state changes instead of assigning a fixed time to compilation.
async function terminal(host,caller,steps) {
  const wire=new MemoryTransport({caps:makeCaps('ansi'),cols:80,rows:25,capacity:512});
  const session=new TerminalSession(wire,{mouse:false,diagnostics:true});
  const done=runApp(session,host.studio(caller));
  done.catch(()=>{});
  async function send(keys,expected) {
    if (keys) wire.send(wire.caps.encode(keys));
    const end=Date.now()+45000;
    for (;;) {
      const screen=session.screen.ch.join('');
      if (session.reading && !session.queue.length && expected.test(screen)) return screen;
      if (Date.now()>end || /TAF_(?:JOB_|COMPILE|QUALIFY|STUDIO_|TESTS|PACKAGE)/.test(screen))
        assert.fail('Expected '+expected+' in '+screen.trim());
      await Promise.race([delay(10),done.then(()=>assert.fail('Unexpected exit'))]);
    }
  }
  try {
    await send('',/Editable/);
    await steps(send,done,wire);
    assert.equal(session.reading,false);
    assert.equal(session.diagnostics.overflows,0);
    assert.equal(session.diagnostics.blockedWrites,0);
    assert.ok(Buffer.concat(wire.take().map(b=>Buffer.from(b))).includes(27));
  } finally { session.close(); await done.catch(()=>{}); }
}

assert.throws(()=>createStudioHost({projects:[{...author,trusted:false}],authorize}),denied);
assert.throws(()=>createStudioHost({projects,authorize:async()=>true}),denied);
const host=createStudioHost({projects,authorize,limits:{concurrency:1,maxQueued:1,previewConcurrency:1,maxPreviewQueued:1}});
const root=mkdtempSync(join(tmpdir(),'taf-independent-'));
try {
  const review=host.review(author);
  assert.equal(review.submit,undefined);
  assert.throws(()=>host.open({...author,user:reader.user}),denied);
  assert.throws(()=>host.open({...author,tenant:'other'}),denied);
  const withdrawn=new AbortController(), disconnect=new AbortController();
  during('open',()=>withdrawn.abort());
  assert.throws(()=>host.open({...author,signal:withdrawn.signal}),denied);
  let nested;
  during('open',()=>{nested=host.open(author);});
  assert.throws(()=>host.open(author),denied);
  await nested.close();
  const a=host.open(author), b=host.open({...reader,signal:disconnect.signal});
  assert.throws(()=>host.open(author),denied);
  const p=a.project, other=b.project;
  for (const name of ['../starter/taf.json','package.json','tsconfig.json','assets/private.md','/src/app.tsx'])
    assert.throws(()=>p.read(name),denied);
  await assert.rejects(p.submit(),stale);
  const draft=p.read(cues);
  edit(p,cues,s=>s.replace('Intro',text));
  assert.throws(()=>p.save(cues,draft),{code:'TAF_SOURCE_STALE'});
  assert.match(p.read(cues).text,/Harbor/);
  assert.doesNotMatch(other.read(cues).text,/Harbor/);
  edit(p,asset,()=>notes);
  assert.doesNotMatch(other.read(asset).text,/Harbor/);
  block='save';
  assert.throws(()=>p.save(asset,p.read(asset)),denied);
  block=undefined;
  const compiling=p.build();
  const cancel=new AbortController();
  const queued=assert.rejects(other.test({signal:cancel.signal}),{name:'AbortError'});
  assert.deepEqual(host.stats(),{running:1,queued:1,closed:false});
  cancel.abort();
  await queued;
  assert.throws(()=>p.save(asset,p.read(asset)),{code:'TAF_JOB_BUSY'});
  const next=assert.rejects(other.test(),denied);
  block='test';
  assert.deepEqual(await compiling,['dist/app.js','dist/cues.js']);
  await next;
  block=undefined;
  const capture=await p.capture({profile:'ansi',cols:40,rows:14,mouse:false,entry:'../bad.js'});
  assertCleanCapture(capture);
  assert.match(capture.text,/Harbor/);
  assert.ok(Buffer.from(capture.wireBase64,'base64').includes(0xdb));
  const display={encoding:'cp437',color:16,pointer:false,drag:false,maxFPS:5};
  await assert.rejects(p.live({cols:40,rows:14,display:{...display,drag:true},onFrame(){}}),{code:'TAF_OPTIONS'});
  const live=await p.live({cols:40,rows:14,display,onFrame(){}});
  const waiting=assert.rejects(other.capture({}),{name:'AbortError'});
  assert.deepEqual(host.previewStats(),{running:1,queued:1,closed:false});
  await assert.rejects(p.build(),{code:'TAF_JOB_BUSY'});
  disconnect.abort();
  assert.equal(host.previewStats().queued,0);
  await waiting;
  await b.close();
  const resumed=host.open(reader);
  const queuedCapture=resumed.project.capture({cols:40,rows:14});
  block='live';
  assert.equal(live.key({name:'enter'}),false);
  block=undefined;
  const retiring=a.close();
  assert.throws(()=>host.open(author),denied);
  await Promise.all([retiring,live.finished]);
  assert.equal(live.key({name:'enter'}),false);
  assertCleanCapture(await queuedCapture);
  await resumed.close();
  assert.deepEqual(host.previewStats(),{running:0,queued:0,closed:false});
  assert.throws(()=>p.read(asset),{name:'AbortError'});
  console.log('Two scoped projects passed stale save recovery, path denials, queue cancellation and withdrawal.');

  const preview=await captureApp(host.studio(reader),{profile:'web',cols:120,rows:36,timeoutMs:30000,
    steps:['l','f8','p','5','.'].map(key=>({key}))});
  assertCleanCapture(preview);
  assertAccessible(preview);
  assert.match(preview.text,/LIVE \/ stats/);
  assert.match(preview.text,/Paused/);
  assert.match(preview.text,/Intro/);
  assert.doesNotMatch(preview.text,/Harbor/);
  const plain=await captureApp(host.studio(author),{profile:'ansi',plain:true,cols:40,rows:14,
    steps:['6','down','down','down','down'].map(key=>({key}))});
  assertCleanCapture(plain);
  assert.match(plain.text,/Submit for review/);
  assert.ok(!Buffer.from(plain.wireBase64,'base64').includes(27));
  await terminal(host,author,async(send,done)=>{
    await send('\r',/F2 Save/);
    grant.abort();
    await assert.rejects(done,{name:'AbortError'});
  });
  author.signal=new AbortController().signal;
  await terminal(host,author,async(send,done,wire)=>{
    await send('l',/Harbor/);
    await send('\r',/Verse/);
    await send('\x07q',/Live session stopped/);
    await send('6',/Project tools/);
    await send('k\t\r',/Package verified/);
    assert.deepEqual(review.submissions(),[]);
    await send('s\t\r',/Submitted for review/);
    wire.send(Buffer.from('qq'));
    await done;
  });
  const [ticket]=review.submissions();
  assert.equal(ticket.id,author.app);
  assert.deepEqual(review.list(),[]);
  assert.deepEqual(host.review(reader).submissions(),[]);
  const binding=await reproduce(root,ticket);
  const rejectLaunch=()=>review.launch(reader,binding,()=>assert.fail('premature launch'));
  await assert.rejects(rejectLaunch(),/denied/i);
  const plan=review.plan(ticket.sha256);
  assert.equal(plan.ready,true);
  assert.equal(plan.candidate.sha256,ticket.sha256);
  assert.ok(plan.origin.proof);
  assert.throws(()=>review.approve(ticket.sha256,plan.reviewId),/denied/i);
  // Synthetic sysop decision for the independently reproduced fixture only.
  decision=binding.sha256;
  review.approve(ticket.sha256,plan.reviewId);
  decision=undefined;
  assert.equal(review.list()[0].sha256,binding.sha256);
  for (const profile of ['ansi','web']) {
    const result=await captureApp(ui=>review.launch({...reader,signal:ui.signal},binding,ui.push),
      {profile,mouse:false,cols:40,rows:14,steps:[{key:'enter'}]});
    assertCleanCapture(result);
    assert.match(result.text,/Verse/);
  }
  console.log('ANSI Studio, web debugger, plain tools, independent rebuild and authorized second caller passed.',ticket);
  const submitGrant=new AbortController();
  const lease=host.open({...reader,signal:submitGrant.signal});
  const q=lease.project;
  declineResult=true;
  await assert.rejects(q.qualify(),denied);
  declineResult=false;
  await assert.rejects(q.submit(),stale);
  edit(q,asset,s=>s+'\nRevised after denial.\n');
  await q.qualify();
  edit(q,asset,s=>s+'\nUpdated text.\n');
  await assert.rejects(q.submit(),stale);
  await q.qualify();
  block='qualify';
  await assert.rejects(q.qualify(),denied);
  block=undefined;
  await assert.rejects(q.submit(),stale);
  await q.qualify();
  await assert.rejects(q.qualify({signal:AbortSignal.abort()}),{name:'AbortError'});
  await assert.rejects(q.submit(),stale);
  await q.qualify();
  during('submit',()=>submitGrant.abort());
  await assert.rejects(q.submit(),{name:'AbortError'});
  await lease.close();
  assert.deepEqual(host.review(reader).submissions(),[]);
  assert.deepEqual(host.stats(),{running:0,queued:0,closed:false});
  await terminal(host,reader,async(send,done)=>{
    await send('\r',/F2 Save/);
    const stopped=assert.rejects(done,{name:'AbortError'});
    let shuttingDown;
    during('open',()=>{shuttingDown=host.close();});
    assert.throws(()=>host.open(author),denied);
    assert.equal(host.close(),shuttingDown);
    await shuttingDown;
    await stopped;
  });
  assert.throws(review.list,/denied/i);
  assert.deepEqual(host.previewStats(),{running:0,queued:0,closed:true});
  console.log('Edits invalidated qualification. Requalification and shutdown passed.',host.stats());
} finally {
  await host.close();
  rmSync(root,{recursive:true,force:true,maxRetries:5});
}

import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
import {createStudioAuthor} from './examples/studio/host.js';
import {writeStarter} from './src/dev/project.js';

const {expected,sentinel,port}=JSON.parse(readFileSync('control.json'));
const caller={tenant:'lab',user:'author',app:'lab.witness',trusted:true,signal:new AbortController().signal};
let submitted=false,permit=false;
function prepare(dir) {
  mkdirSync(dir);
  writeStarter(dir,'starter','tsx','unused.tgz');
  const sdk=join(dir,'node_modules/@lowtolerance/taf');
  mkdirSync(sdk,{recursive:true});
  for (const file of ['src','package.json']) cpSync(file,join(sdk,file),{recursive:true});
  cpSync('node_modules/typescript',join(dir,'node_modules/typescript'),{recursive:true});
  return dir;
}
let phase=80;
process.on('uncaughtException',error=>{
  if (process.env.TAF_LOCAL_DIAGNOSTICS==='1') console.error(error);
  process.exit(phase);
});
const host=createStudioAuthor({project:caller,prepare,expected,authorize(q) {
  if (q.tenant!==caller.tenant || q.user!==caller.user || q.app!==caller.app) return false;
  if (q.action==='submit') return submitted=permit && q.sha256===expected;
  return ['provision','open','read','save','validate','build','test','capture','live','qualify'].includes(q.action);
}});
try {
  assert.throws(()=>host.review(caller),{code:'TAF_STUDIO_DENIED'});
  assert.throws(()=>host.open({...caller,tenant:'neighbor'}),{code:'TAF_STUDIO_DENIED'});
  phase=81;
  const screen=await captureApp(host.studio(caller),{profile:'ansi',cols:80,rows:25,
    steps:['enter','x','f2'].map(key=>({key}))});
  assertCleanCapture(screen);
  assert.match(screen.text,/Saved src\/app.tsx/);
  phase=82;
  const lease=host.open(caller),p=lease.project;
  try {
    assert.equal(p.approve,undefined);
    const save=(file,text)=>p.save(file,{...p.read(file),text});
    const app='src/app.tsx',test='src/check.mjs',cues='src/cues.ts';
    // Editor snapshots are LF text even when the checkout uses CRLF.
    const clean=readFileSync('src/dev/templates/tsx/app.tsx','utf8').replaceAll('\r\n','\n');
    assert.notEqual(p.read(app).text,clean);
    save(app,'this is invalid TSX !!!');
    phase=83;
    await assert.rejects(p.build(),{code:'TAF_COMPILE'});
    await assert.rejects(p.submit(),{code:'TAF_STUDIO_STALE'});
    phase=91;
    save(app,clean);
    save(cues,p.read(cues).text.replace('Intro','Witness'));
    const original=p.read(test).text;
    save(test,original+`
import fs from 'node:fs';
import net from 'node:net';
import {once} from 'node:events';
test('compiler descendant is confined',async()=>{
  assert.equal(process.env.TAF_FAKE_KEY,undefined);
  assert.throws(()=>fs.readFileSync(${JSON.stringify(sentinel)}),{code:/ENOENT|EPERM|EACCES/});
  const socket=net.connect({host:'127.0.0.1',port:${port}});
  try { await assert.rejects(once(socket,'connect'),{code:/EPERM|EACCES|ECONNREFUSED|EAFNOSUPPORT/}); }
  finally { socket.destroy(); }
});
`);
    phase=84;
    assert.deepEqual(await p.build(),['dist/app.js','dist/cues.js']);
    phase=85;
    assert.match((await p.test()).join('\n'),/compiler descendant is confined/);
    phase=86;
    const preview=await p.capture({profile:'web',cols:40,rows:14});
    assert.match(preview.text,/Witness/);
    phase=87;
    const live=await p.live({cols:40,rows:14,onFrame(){}});
    await live.close();
    await live.finished;
    save(test,original);
    phase=88;
    const result=await p.qualify();
    phase=89;
    assert.equal(result[5],expected);
    await assert.rejects(p.submit(),{code:'TAF_STUDIO_DENIED'});
    phase=90;
    permit=true;
    assert.equal((await p.submit())[1],expected);
    assert.ok(submitted);
    await assert.rejects(p.submit(),{code:'TAF_STUDIO_STALE'});
  } finally { await lease.close(); }
} finally { await host.close(); }
for (const stats of [host.stats(),host.previewStats()]) assert.deepEqual(stats,{running:0,queued:0,closed:true});
// Distinguish completion from an accidental early zero exit. Never a grant.
process.exitCode=78;

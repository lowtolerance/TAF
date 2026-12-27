// Independent known-answer verifier. No guest manifest, execution report,
// source, archive, path, user identity or approval token is accepted here.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {qualifyProject} from '@lowtolerance/taf/dev';
import {captureApp,assertCleanCapture} from '@lowtolerance/taf/testing';
import {createStudioReview} from '../../examples/studio/review.js';

const expected='0183f968e85fede0bbbfbbe101bc75530b62071b2883659a78dfd528025e6e9e';
const owner={tenant:'lab',user:'author',app:'lab.witness',reviewer:'operator'};
const caller={tenant:'lab',user:'reader'};
let approve=false,submit=true,launch=false;
function authorize({tenant,user,app,action,sha256}) {
  if (tenant!==owner.tenant || app!==owner.app) return false;
  if (action==='list') return user===owner.reviewer;
  if (sha256!==expected) return false;
  if (action==='submit') return submit && user===owner.user;
  if (action==='launch') return launch && user===caller.user;
  return user===owner.reviewer && (action==='plan' || action==='approve' && approve);
}
assert.throws(()=>createStudioReview({...owner,reviewer:owner.user,authorize}),/denied/);
const dir=mkdtempSync(join(tmpdir(),'taf-w9-operator-'));
const review=createStudioReview({...owner,authorize});
try {
  const template='src/dev/templates/tsx';
  for (const sub of ['src','assets','node_modules/@lowtolerance/taf']) mkdirSync(join(dir,sub),{recursive:true});
  for (const file of ['src','package.json']) cpSync(file,join(dir,'node_modules/@lowtolerance/taf',file),{recursive:true});
  cpSync('node_modules/typescript',join(dir,'node_modules/typescript'),{recursive:true});
  for (const file of ['app.tsx','check.mjs']) cpSync(join(template,file),join(dir,'src',file));
  cpSync('src/dev/templates/jsx/tsconfig.json',join(dir,'tsconfig.json'));
  const write=(file,data)=>writeFileSync(join(dir,file),data);
  const descriptor={...JSON.parse(readFileSync(join(template,'taf.json'))),id:owner.app};
  write('taf.json',JSON.stringify(descriptor,null,2)+'\n');
  write('package.json','{"type":"module"}');
  write('assets/help.md','# Set List\n\nEnter advances. Tab moves focus.\n');
  write('src/cues.ts',readFileSync(join(template,'cues.ts'),'utf8').replace('Intro','Witness'));
  const report=await qualifyProject({directory:dir,target:'1.4.0',assets:['assets/help.md']});
  const bytes=readFileSync(join(dir,report.bundle.file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),expected);
  const corrupt=Buffer.from(bytes);
  corrupt[0]^=1;
  assert.throws(()=>review.submit(report,corrupt));
  assert.deepEqual(review.submissions(),[]);
  const ticket=review.submit(report,bytes);
  assert.equal(ticket.sha256,expected);
  const binding={...ticket,entry:descriptor.entry,app:(await import(pathToFileURL(join(dir,report.build.entry)))).default};
  const attempt=(who=caller,entry=binding)=>review.launch(who,entry,()=>assert.fail('unexpected activation'));
  const plan=review.plan(expected);
  assert.ok(plan.ready && plan.origin.proof);
  assert.equal(plan.candidate.sha256,expected);
  assert.throws(()=>review.approve(expected,plan.reviewId),/denied/);
  approve=true;
  submit=false;
  assert.throws(()=>review.approve(expected,plan.reviewId),/denied/);
  submit=true;
  assert.throws(()=>review.approve(expected,'0'.repeat(64)));
  assert.deepEqual(review.list(),[]);
  review.approve(expected,plan.reviewId);
  approve=false;
  assert.equal(review.list()[0].sha256,expected);
  await assert.rejects(attempt(),/denied/i);
  launch=true;
  await assert.rejects(attempt({...caller,tenant:'other'}),/denied/i);
  await assert.rejects(attempt(caller,{...binding,sha256:'0'.repeat(64)}),/denied/i);
  for (const profile of ['ansi','web']) {
    const result=await captureApp(ui=>review.launch({...caller,signal:ui.signal},binding,ui.push),
      {profile,cols:40,rows:14,steps:[{key:'enter'}]});
    assertCleanCapture(result);
    assert.match(result.text,/Verse/);
  }
  launch=false;
  await assert.rejects(attempt(),/denied/i);
} finally {
  await review.close();
  rmSync(dir,{recursive:true,force:true,maxRetries:5});
}
assert.throws(review.list,/denied/);
console.log('Independent rebuild, signed review, denial, grant, launch and withdrawal passed',expected);

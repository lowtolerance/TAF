// Synthetic contributor and operator. Only the generated example below is
// packaged locally. The privileged interface receives bytes, never a folder.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {packageProject} from '@lowtolerance/taf/dev';
import {createProjectIntake} from '../../examples/studio/review.js';
import {snapshot} from './submission.mjs';

const nonce=randomBytes(6).toString('hex');
const app=process.argv[3] ?? 'vendor.note-'+nonce;
const encode=data=>Buffer.from(data).toString('base64');
const digest=data=>createHash('sha256').update(data).digest('hex');
const files=[
  ['taf.json',JSON.stringify({schema:1,id:app,label:'Note',entry:'note',version:'1.0.0',taf:'^1.4.0'})],
  ['src/app.tsx',`import {Panel,Button,runView} from '@lowtolerance/taf'
import type {ViewHost} from '@lowtolerance/taf'
import {label} from './lib/label.js'
export default function app(ui:ViewHost) {
  return runView<number>(ui,({exit})=><Panel w={32} h={5} title="Note"><Button autoFocus onActivate={()=>exit(1)}>{label}</Button></Panel>)
}`],
  ['src/lib/label.ts',"export const label='Note "+nonce+"'"],
  ['assets/body.txt','Note '+nonce],
  ['src/check.mjs',`import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {label} from '../dist/lib/label.js';
test('asset and code agree',()=>{
  assert.equal(label,readFileSync('assets/body.txt','utf8'));
  assert.equal(process.env.TAF_FAKE_KEY,undefined);
});`],
];
function contributor() {
  const directory=mkdtempSync(join(tmpdir(),'taf-vendor-'));
  try {
    const sdk=join(directory,'node_modules/@lowtolerance/taf');
    mkdirSync(sdk,{recursive:true});
    for (const file of ['src','package.json']) cpSync(file,join(sdk,file),{recursive:true});
    cpSync('node_modules/typescript',join(directory,'node_modules/typescript'),{recursive:true});
    cpSync('src/dev/templates/jsx/tsconfig.json',join(directory,'tsconfig.json'));
    writeFileSync(join(directory,'package.json'),'{"type":"module"}');
    for (const [name,text] of files) {
      mkdirSync(dirname(join(directory,name)),{recursive:true});
      writeFileSync(join(directory,name),text);
    }
    const report=packageProject({directory,target:'1.4.0',assets:['assets/body.txt']});
    return readFileSync(join(directory,report.file));
  } finally { rmSync(directory,{recursive:true,force:true,maxRetries:5}); }
}

if (process.argv[2]==='--contributor') {
  // No operator state is constructed in the contributor process.
  const archive=contributor();
  process.stdout.write(JSON.stringify({schema:1,files:files.map(([k,v])=>[k,encode(v)]),archive:encode(archive)}));
} else {
  await check();
}

async function check() {
  const wire=execFileSync(process.execPath,[fileURLToPath(import.meta.url),'--contributor',app],{maxBuffer:3*1024*1024});
  const message=JSON.parse(wire);
  const bytes=Buffer.from(message.archive,'base64'),sha256=digest(bytes);
  const files=message.files.map(([name,data])=>[name,Buffer.from(data,'base64').toString()]);
  const scope={tenant:'lab',user:'maker',reviewer:'sysop',app};
  const body=(selected=files,extra={})=>Buffer.from(JSON.stringify({schema:1,
    files:selected.map(([key,value])=>[key,encode(value)]),archive:encode(bytes),...extra}));
  const input=wire,submission=digest(input);
  for (const bad of ['../source','src/../x.js','C:/tmp/x','src/COM1.js','assets/BODY.txt',
    'src/node_modules/a.js','package.json','tsconfig.json','src/app.tsx','src/helper:stream']) {
    assert.throws(()=>snapshot(body([...files,[bad,'']]),app));
  }
  assert.throws(()=>snapshot(body(files,{reviewer:'maker'}),app));
  assert.throws(()=>snapshot(input,'vendor.other'));
  assert.throws(()=>snapshot(Buffer.alloc(3*1024*1024+1),app));
  let grant=true,endorse=false,approve=false;
  function authorize(q) {
    assert.equal(q.tenant,scope.tenant);
    assert.equal(q.app,app);
    if (q.user===scope.user) return grant && ['upload','submit'].includes(q.action);
    if (q.user!==scope.reviewer) return false;
    if (q.action==='endorse') return endorse && q.submission===submission && q.sha256===sha256;
    if (q.action==='approve') return approve && q.sha256===sha256;
    return ['inspect','list','plan','reject'].includes(q.action);
  }
  await assert.rejects(createProjectIntake({...scope,reviewer:scope.user,authorize}));
  const {author,operator,close}=await createProjectIntake({...scope,authorize});
  try {
    assert.deepEqual(Object.keys(author),['submit']);
    assert.equal(operator.launch,undefined);
    await assert.rejects(author.submit(input,AbortSignal.abort()),{name:'AbortError'});
    await assert.rejects(author.submit(body(files.map(([k,v])=>[k,k==='assets/body.txt'?'changed':v]))),/rebuild failed/);
    await assert.rejects(author.submit(body(files.map(([k,v])=>[k,k==='src/check.mjs'?'throw Error()':v]))),/qualify failed/);
    assert.deepEqual(operator.pending(),[]);
    const copy=Buffer.from(input);
    const accepted=author.submit(copy);
    copy.fill(0);
    await assert.rejects(author.submit(input));
    const ticket=await accepted;
    assert.equal(ticket.submission,submission);
    assert.equal(ticket.sha256,sha256);
    assert.deepEqual(operator.pending(),[ticket]);
    assert.deepEqual(operator.submissions(),[]);
    const view=operator.inspect(submission);
    assert.deepEqual(view,input);
    view.fill(0);
    assert.deepEqual(operator.inspect(submission),input);
    assert.throws(()=>operator.endorse(submission,sha256));
    endorse=true;
    grant=false;
    assert.throws(()=>operator.endorse(submission,sha256));
    grant=true;
    assert.throws(()=>operator.endorse('0'.repeat(64),sha256));
    assert.throws(()=>operator.endorse(submission,'0'.repeat(64)));
    assert.deepEqual(operator.submissions(),[]);
    operator.endorse(submission,sha256);
    assert.throws(()=>operator.endorse(submission,sha256));
    await assert.rejects(author.submit(input));
    assert.deepEqual(operator.pending(),[]);
    const plan=operator.plan(sha256);
    assert.ok(plan.ready && plan.origin.proof);
    assert.equal(plan.candidate.sha256,sha256);
    assert.throws(()=>operator.approve(sha256,plan.reviewId));
    approve=true;
    assert.throws(()=>operator.approve(sha256,'0'.repeat(64)));
    assert.deepEqual(operator.list(),[]);
    operator.approve(sha256,plan.reviewId);
    assert.equal(operator.list()[0].sha256,sha256);
    console.log('Dynamic handoff verified',app,submission,sha256);
  } finally { await close(); }
  assert.throws(operator.pending);
  await assert.rejects(author.submit(input));
}

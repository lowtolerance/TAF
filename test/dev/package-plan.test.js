import assert from 'node:assert/strict';
import {execFile,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {archive,entry} from '../../scripts/fixtures/tar.mjs';
import {packageCommand} from '../../src/dev/packages.js';

const cli = fileURLToPath(new URL('../../src/dev/cli.js',import.meta.url));
const id = 'example.reader';
const grant = ['--grant','settings'];
const forbidden = /private-sentinel|[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-\x9f]/i;

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(),'taf plan ü '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:4}));
  const store = join(cwd,'active packages'), local = ['--store',store];
  const marker = join(cwd,'unsafe'), policy = join(cwd,'rules.json');
  const code = 'require("node:fs").writeFileSync('+JSON.stringify(marker)+',"private-sentinel")';
  function pack(extra={},file='old.txt') {
    const manifest = {schema:1,id,label:'Reader',version:'1.0.0',entry:'reader',taf:'^1.3.0',
      requires:['settings'],optional:['audio'],storageSchema:1,...extra};
    const bytes = archive(entry('app/taf.json',JSON.stringify(manifest)),entry('app/main.cjs',code),
      entry('app/package.json',JSON.stringify({main:'main.cjs',scripts:{install:'node main.cjs'}})),
      entry('app/'+file,'private-sentinel'));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const name = join(cwd,sha256+'.tgz');
    writeFileSync(name,bytes);
    return ['install',name,'--sha256',sha256];
  }
  function shell(status,...args) {
    const out = spawnSync(process.execPath,[cli,'packages',...args,...local],{cwd,encoding:'utf8',timeout:15000});
    assert.ifError(out.error);
    assert.equal(out.status,status,out.stdout+out.stderr);
    assert.equal(out.stderr,'');
    assert.doesNotMatch(out.stdout,forbidden);
    return out.stdout;
  }
  function json(status,...args) {
    const data = JSON.parse(shell(status,...args,'--json'));
    assert.equal(data.schema,1);
    assert.equal(data.ok,status===0);
    return data;
  }
  return {cwd,store,marker,policy,local,pack,shell,json};
}

test('operator approves the reviewed grants and bytes for install, upgrade, rollback and removal',t=>{
  const {store,marker,local,pack,shell,json} = fixture(t);
  const original = pack();
  const first = [...original,...grant];
  const blocked = shell(1,'plan',...original);
  assert.match(blocked,/Blocked/);
  assert.match(blocked,/MISSING_GRANT/);
  assert.doesNotMatch(blocked,/--approve/);
  const plan = json(0,'plan',...first);
  assert.equal(plan.applied,false);
  assert.ok(plan.plan.warnings.includes('NPM_SCRIPTS'));
  assert.equal(plan.plan.direction,'new');
  const review = plan.plan.reviewId;
  assert.match(review,/^[a-f0-9]{64}$/);
  assert.equal(existsSync(store),false);
  assert.equal(json(0,'apply',...first,'--approve',review).applied,true);
  const replacement = pack({version:'1.1.0',requires:['audio','settings'],optional:[],storageSchema:2},'new.txt');
  const upgrade = [...replacement,...grant,'--grant','audio'];
  const index = join(store,'taf-store.json');
  const before = readFileSync(index);
  const diff = packageCommand(['plan',...upgrade,...local]);
  assert.match(diff,/audio +optional withheld -> required granted/);
  assert.match(diff,/Storage schema +1 -> 2/);
  assert.match(diff,/changed +taf.json/);
  assert.match(diff,/added +new.txt/);
  assert.match(diff,/removed +old.txt/);
  assert.match(diff,/2 unchanged/);
  assert.doesNotMatch(diff,/main.cjs|private-sentinel/);
  const next = json(0,'plan',...upgrade);
  assert.match(diff,new RegExp(next.plan.reviewId));
  assert.equal(json(1,'apply',...upgrade,'--approve',review).error.code,'TAF_PACKAGE');
  assert.deepEqual(readFileSync(index),before);
  json(0,'apply',...upgrade,'--approve',next.plan.reviewId);
  const rollback = ['rollback',id,'--sha256',original[3],...grant];
  const prior = json(0,'plan',...rollback);
  assert.equal(prior.plan.direction,'downgrade');
  assert.match(shell(0,'apply',...rollback,'--approve',prior.plan.reviewId),/Applied/);
  const remove = json(0,'plan','remove',id);
  assert.equal(remove.plan.direction,'remove');
  assert.equal(remove.plan.inventory.removed.length,4);
  json(0,'apply','remove',id,'--approve',remove.plan.reviewId);
  assert.match(packageCommand(['list',...local]),/None/);
  const restore = packageCommand(['plan',...upgrade,...local]);
  assert.match(restore,/Last removed \(inactive\) +example\.reader@1\.0\.0/);
  assert.ok(restore.includes(original[3]));
  assert.match(restore,/settings +required withheld -> required granted/);
  assert.equal(existsSync(marker),false);
});

test('missing pins and local policy denials explain a blocked plan without writing',t=>{
  const {store,policy,pack,shell,json} = fixture(t);
  const app = pack({dependencies:{'example.lib':'1.0.0'}});
  const request = [...app,...grant,'--policy',policy];
  writeFileSync(policy,'{"allowServices":[],"maxFiles":2}');
  const {plan,applied} = json(1,'plan',...request);
  assert.equal(applied,false);
  assert.equal(plan.ready,false);
  for (const code of ['SERVICE_DENIED','MAX_FILES','DEPENDENCY_CONFLICT']) assert.ok(plan.blockers.includes(code));
  assert.match(shell(1,'plan',...request),/example.reader needs example.lib@1.0.0 +found none/);
  assert.equal(existsSync(store),false);
});

test('apply requires the same host policy and rejects duplicated keys, malformed UTF-8 and linked policies',t=>{
  const {store,policy,local,pack,json} = fixture(t);
  const app = pack();
  const args = [...app,...grant,'--policy',policy];
  const rules = '{"allowServices":["settings"]}';
  writeFileSync(policy,rules.padEnd(8192));
  const {plan} = json(0,'plan',...args);
  writeFileSync(policy,'{}');
  assert.equal(json(1,'apply',...args,'--approve',plan.reviewId).error.code,'TAF_PACKAGE');
  for (const bad of [rules.padEnd(8193),'','{"maxFiles":3,"max\\u0046iles":4}',
    '{"private-sentinel":true',Buffer.from([0xff,0xfe]),Buffer.from('{"A":"\x1b[2J"}')]) {
    writeFileSync(policy,bad);
    assert.equal(json(1,'plan',...args).error.code,'TAF_POLICY');
  }
  writeFileSync(policy,'{"private-sentinel":true}');
  assert.equal(json(1,'plan',...args).error.code,'TAF_PACKAGE');
  writeFileSync(policy,rules);
  const link = policy+'.link';
  try { symlinkSync(policy,link); }
  catch (error) {
    if (process.platform!=='win32' || error.code!=='EPERM') throw error;
  }
  if (existsSync(link)) assert.throws(()=>packageCommand(['plan',...app,...grant,'--policy',link,...local]),/regular/);
  assert.equal(existsSync(store),false);
});

test('strict action-specific options and diagnostics never echo unsafe arguments or paths',t=>{
  const {store,policy,local,pack,json} = fixture(t);
  const app = pack(), subject = [...app,...grant], review = ['--approve','0'.repeat(64)];
  for (const args of [
    ['plan','list'],['plan','review',...subject.slice(1)],['plan','install',subject[1]],
    ['plan','remove',id,...grant],['plan','remove',id,...subject.slice(2,4)],
    ['plan',...subject,...review],['plan',...subject,'--dry-run'],['plan',...subject,...grant],
    ['plan',...subject,'--policy','https://example.invalid/file'],
    ['plan',...subject,'--policy',policy,'--policy',policy],['plan',...subject,'--json','--json'],
    ['apply',...subject],['apply',...subject,...review,...review],['apply',...subject,'--approve','no'],
  ]) assert.throws(()=>packageCommand([...args,...local]));
  assert.equal(json(1,'plan',...subject,'--private-sentinel\x1b[2J').error.code,'TAF_OPTIONS');
  assert.equal(json(1,'apply',...subject,'--approve','private-sentinel').error.code,'TAF_OPTIONS');
  assert.equal(json(1,'plan',...subject,'--policy','private-sentinel').error.code,'TAF_POLICY');
  assert.equal(json(1,'plan','install','private-sentinel',...subject.slice(2)).error.code,'TAF_PACKAGE');
  assert.equal(existsSync(store),false);
});

test('two operators approving different releases against one snapshot cannot overwrite each other',async t=>{
  const {pack,store,local,json,cwd} = fixture(t);
  const requests = [pack(),pack({version:'2.0.0'})].map(args=>[...args,...grant]);
  const plans = requests.map(args=>json(0,'plan',...args).plan);
  assert.equal(existsSync(store),false);
  const results = await Promise.all(requests.map((args,i)=>new Promise(resolve=>{
    execFile(process.execPath,[cli,'packages','apply',...args,...local,'--approve',plans[i].reviewId,'--json'],
      {cwd,encoding:'utf8',timeout:30000},(err,stdout,stderr)=>resolve({status:err?.code ?? 0,stdout,stderr}));
  })));
  assert.deepEqual(results.map(r=>r.status).sort(),[0,1]);
  const [{plan:accepted},{error}] = results.sort((a,b)=>a.status-b.status).map(r=>JSON.parse(r.stdout));
  assert.match(error.message,/locked|changed/);
  const bytes = accepted.candidate.sha256;
  assert.deepEqual(readdirSync(store).sort(),[bytes+'.tgz','taf-store.json']);
  assert.match(packageCommand(['list',...local]),new RegExp(bytes));
});

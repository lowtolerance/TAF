import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,
  rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {PackageError} from '@lowtolerance/taf/packages';
import {openPermissionAudit} from '../../src/security/audit.js';

const base = {action:'launch',outcome:'allowed',actor:'usr-7',tenant:'board.a',app:'example.mail'};
const hash = text=>createHash('sha256').update(text).digest('hex');
const secret = 'PRIVATE-SENTINEL';
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(),'taf-audit ü '));
  t.after(()=>rmSync(root,{force:true,recursive:true,maxRetries:5}));
  const file = join(root,secret+'.jsonl');
  return {file,root,open:options=>openPermissionAudit(file,options)};
}

test('audit preserves canonical grants and immutable receipts across writers and restarts',t=>{
  const {open,file} = fixture(t);
  const a = open(), b = open();
  assert.deepEqual(a.read(),[]);
  assert.ok(!existsSync(file));
  const event = {...base,action:'apply',outcome:'committed',version:'1.2.3',grants:['mail','audio'],
    previousGrants:['mail'],publisher:'example.studio',source:'example.mirror',keyId:hash('key'),
    snapshot:hash('snap'),trustId:hash('trust'),storeId:hash('store'),sha256:hash('archive'),reviewId:hash('review')};
  const first = a.record(event);
  event.grants.length = 0;
  assert.deepEqual(first.event.grants,['audio','mail']);
  assert.equal(first.seq,1);
  assert.equal(first.previous,'0'.repeat(64));
  assert.ok(Number.isSafeInteger(first.timestamp));
  const view = b.read();
  assert.deepEqual(view,[first]);
  assert.equal(view,b.read());
  const second = b.record({...base,action:'service',outcome:'denied',service:'posts',
    operation:'edit',reason:'MISSING_GRANT'});
  assert.equal(second.previous,first.hash);
  assert.equal(second.seq,2);
  const third = a.record({...base,action:'revoke',reason:'EXPIRED'});
  assert.equal(third.previous,second.hash);
  assert.equal(third.seq,3);
  assert.deepEqual(view,[first]);
  assert.throws(()=>view.push(third),TypeError);
  assert.throws(()=>view[0].event.grants.push('settings'),TypeError);
  assert.throws(()=>view[0].event.actor='other',TypeError);
  assert.throws(()=>view[0].seq=42,TypeError);
  const all = open().read();
  assert.deepEqual(all,[first,second,third]);
  assert.deepEqual(b.read(),all);
  assert.equal(readFileSync(file,'utf8'),all.map(item=>JSON.stringify(item)+'\n').join(''));
  for (const item of all) {
    const {hash:actual,...data} = item;
    assert.equal(actual,hash('taf-permission-audit-v1\n'+JSON.stringify(data)));
  }
});

test('audit rejects raw payloads, control bytes, getters and unknown keys before touching disk',t=>{
  const {open,root} = fixture(t);
  const log = open();
  let touched = false;
  const dangerous = {get actor(){touched=true;return 'user';}};
  const trap = [];
  Object.defineProperty(trap,'0',{enumerable:true,get(){touched=true;return 'mail';}});
  const input = {...base};
  Object.defineProperty(input,'actor',Object.getOwnPropertyDescriptor(dangerous,'actor'));
  const bad = [null,{},input,new Proxy(base,{ownKeys(){touched = true;}}),
    ...[{action:'read'},{outcome:'success'},{actor:''},{actor:secret+'\n'},{actor:'../secret'},
      {tenant:'a'.repeat(65)},{app:'only'},{app:'x.y.z.'},{publisher:'example.1'},
      {version:'1.02.3'},{grants:['foo','foo']},{grants:Array(33)},{grants:trap},
      {previousGrants:['secret path']},{grants:new Proxy(['mail'],{})},{grants:[secret]},
      {source:'https://secret'},{snapshot:secret},{sha256:'A'.repeat(64)},{reviewId:'a'.repeat(65)},
      {keyId:0},{trustId:''},{storeId:'x'},{service:'\x1b[2J'},{operation:'hello world'},
      {reason:'free text'},{reason:undefined},{payload:secret},{[Symbol()]:secret},
      {toJSON(){touched=true;}}].map(change=>({...base,...change}))];
  for (const event of bad) assert.throws(()=>log.record(event),error=>
    error instanceof PackageError && !error.message.includes(secret));
  assert.throws(()=>open({get maxBytes(){touched=true;}}),PackageError);
  for (const options of [{x:1},{maxBytes:-1},{maxBytes:1.5},{maxBytes:16*1024*1024+1}])
    assert.throws(()=>open(options),PackageError);
  assert.equal(touched,false);
  assert.deepEqual(readdirSync(root),[]);
});

test('audit refuses a full file, stale lock or unavailable directory without dropping old records',t=>{
  const {file,open,root} = fixture(t);
  const log = open();
  assert.throws(()=>open({maxBytes:1}).record(base),/full/);
  assert.ok(!existsSync(file));
  const first = log.record(base);
  const bytes = readFileSync(file);
  const bounded = open({maxBytes:bytes.length});
  assert.throws(()=>bounded.record(base),/full/);
  assert.deepEqual(bounded.read(),[first]);
  assert.throws(()=>open({maxBytes:bytes.length-1}),PackageError);
  writeFileSync(file+'.lock',secret);
  for (const work of [open,log.read,()=>log.record(base)]) assert.throws(()=>work(),/locked/);
  assert.equal(readFileSync(file+'.lock','utf8'),secret);
  assert.deepEqual(readFileSync(file),bytes);
  rmSync(file+'.lock');
  assert.deepEqual(log.read(),[first]);
  assert.throws(()=>openPermissionAudit(join(root,'missing',secret)),PackageError);
  assert.throws(()=>openPermissionAudit('https://'+secret),PackageError);
});

test('corrupt, truncated and forked audit histories cannot be silently extended',t=>{
  const {open,file,root} = fixture(t);
  const log = open(), observer = open();
  const a = log.record(base);
  const initial = readFileSync(file,'utf8');
  observer.read();
  const b = log.record({...base,outcome:'failed'});
  const original = readFileSync(file,'utf8');
  const data = JSON.stringify(b);
  for (const damaged of ['',original.slice(0,-1),original.replace('usr-7','usr-9'),
    original.replace('"seq":1','"seq":1,"seq":1'),original.replace(a.hash,'f'.repeat(64)),
    initial+initial,data+'\n'+initial,'\ufeff'+original,original+'\n',original+'{"seq":',
    original+secret+'x'.repeat(8192)+'\n',Buffer.from([0xff,10])]) {
    writeFileSync(file,damaged);
    const before = readFileSync(file);
    for (const work of [open,log.read,()=>log.record(base),()=>observer.record(base)])
      assert.throws(()=>work(),e=>e instanceof PackageError && !e.message.includes(secret));
    assert.deepEqual(readFileSync(file),before);
    assert.ok(!existsSync(file+'.lock'));
  }
  writeFileSync(file,original);
  assert.deepEqual(observer.read(),[a,b]);
  writeFileSync(file,initial);
  assert.throws(log.read,/changed/);
  assert.throws(()=>observer.record(base),/changed/);
  // A valid prefix alone cannot prove offline removal after a restart.
  assert.deepEqual(open().read(),[a]);
  const fork = openPermissionAudit(join(root,'other'));
  fork.record({...base,actor:'usr-8'});
  fork.record({...base,actor:'usr-8'});
  writeFileSync(file,readFileSync(join(root,'other')));
  assert.throws(log.read,/changed/);
  rmSync(file);
  assert.throws(()=>log.record(base),/changed/);
  assert.ok(!existsSync(file));
});

test('audit rejects links to files and directories, including redirection after opening',t=>{
  const {root,file,open} = fixture(t);
  const log = open();
  log.record(base);
  const bytes = readFileSync(file);
  const backup = join(root,'backup');
  linkSync(file,backup);
  assert.throws(open,PackageError);
  assert.throws(()=>log.record(base),PackageError);
  assert.deepEqual(readFileSync(backup),bytes);
  rmSync(backup);
  const dir = join(root,'folder'), renamed = join(root,'moved');
  mkdirSync(dir);
  const other = openPermissionAudit(join(dir,'audit'));
  renameSync(dir,renamed);
  symlinkSync(renamed,dir,process.platform==='win32' ? 'junction' : 'dir');
  assert.throws(()=>other.record(base),/unlinked/);
  assert.deepEqual(readdirSync(renamed),[]);
  renameSync(file,backup);
  try { symlinkSync(backup,file); }
  catch (error) {
    if (process.platform==='win32' && error.code==='EPERM') return;
    throw error;
  }
  assert.throws(open,PackageError);
  assert.throws(()=>log.record(base),PackageError);
  assert.deepEqual(readFileSync(backup),bytes);
});

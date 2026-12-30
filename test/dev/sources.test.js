import assert from 'node:assert/strict';
import {chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {openProjectSources, ProjectError} from '@lowtolerance/taf/dev';

const file = 'src/app.tsx';
const issue = (code='TAF_SOURCE')=>error=>error instanceof ProjectError && error.code===code;

function workspace(t) {
  const base = mkdtempSync(join(tmpdir(),'taf source ü '));
  t.after(()=>rmSync(base,{recursive:true,force:true,maxRetries:3}));
  const directory = join(base,'work');
  const path = name=>join(directory,name);
  const write = (name,text)=>writeFileSync(path(name),text);
  const read = name=>readFileSync(path(name),'utf8');
  mkdirSync(path('src'),{recursive:true});
  write(file,'export default function app() {}\n');
  return {directory,path,write,read,open:writable=>openProjectSources({directory,writable})};
}

test('source navigation is deterministic, read-only by default and independent of code execution',t=>{
  const {path,write,open,read} = workspace(t);
  mkdirSync(path('src/ui'));
  for (const name of ['src/ui/edit.jsx','src/check.mjs','src/strings.json','README.md','AGENTS.md',
    'taf.json','package.json','tsconfig.json']) write(name,'throw Error("must not run")');
  const project = open();
  assert.ok(Object.isFrozen(project));
  const names = ['AGENTS.md','README.md','package.json',file,'src/check.mjs','src/strings.json',
    'src/ui/edit.jsx','taf.json','tsconfig.json'];
  assert.deepEqual(project.list(),names);
  project.list().pop();
  assert.deepEqual(project.list(),names);
  const current = project.read(file);
  assert.equal(current.text,read(file));
  assert.equal(typeof current.revision,'string');
  assert.throws(()=>project.save(file,{...current,text:'changed'}),issue('TAF_SOURCE_READONLY'));
  assert.throws(()=>open('true'),issue());
  assert.equal(current.text,read(file));
  assert.deepEqual(readdirSync(path('src')).sort(),['app.tsx','check.mjs','strings.json','ui']);
});

test('direct reads and saves use the same portable source allowlist as discovery',t=>{
  const {path,write,open} = workspace(t);
  mkdirSync(path('src/node_modules'));
  const hidden = ['src/.env.js','src/env.json','src/ui.credentials.json','src/API-Key.ts',
    'src/auth_token.json','src/key.pem','src/config.secrets.js','src/node_modules/app.js',
    'package-lock.json','entry.js'];
  for (const name of hidden) write(name,'private');
  const sources = open(true);
  assert.deepEqual(sources.list(),[file]);
  const original = sources.read(file);
  for (const name of [...hidden,'src/../src/app.tsx','src//app.tsx','src/./app.tsx','src/NUL.js',
    'src\\app.tsx','src/app.tsx:part.js','src/app.tsx\0','src/absent.ts',path(file),'../taf.json',null]) {
    assert.throws(()=>sources.read(name),issue());
    assert.throws(()=>sources.save(name,original),issue());
  }
  assert.equal(existsSync(path('src/absent.ts')),false);
});

test('source handles reject linked roots, directories, new aliases and replaced ancestors',t=>{
  const {directory,path,open,read} = workspace(t);
  const project = open(true), before = project.read(file);
  const alias = path('../alias');
  symlinkSync(directory,alias,'junction');
  assert.throws(()=>openProjectSources({directory:alias}),issue());
  linkSync(path(file),path('../copy'));
  if (process.platform!=='win32') symlinkSync(path(file),path('src/alias.js'));
  assert.deepEqual(project.list(),[]);
  assert.throws(()=>project.save(file,{...before,text:'overwrite'}),issue());
  assert.throws(()=>project.read(file),issue());
  rmSync(path('../copy'));
  renameSync(path('src'),path('../original'));
  symlinkSync(path('../original'),path('src'),'junction');
  assert.deepEqual(project.list(),[]);
  assert.throws(()=>project.read(file),issue());
  assert.throws(()=>project.save(file,{...before,text:'overwrite'}),issue());
  assert.equal(read('../original/app.tsx'),before.text);
  renameSync(directory,path('../replaced'));
  mkdirSync(directory);
  assert.throws(()=>project.list(),issue());
});

test('save preserves UTF-8 preamble, line endings, final newline choice and file permissions',t=>{
  const {path,write,open,read} = workspace(t);
  write(file,'\ufeffa\r\nb\r\n');
  chmodSync(path(file),0o750);
  const originalMode = statSync(path(file)).mode;
  const project = open(true);
  const before = project.read(file);
  assert.equal(before.text,'a\nb\n');
  const text = 'One\nTwo 👋';
  const after = project.save(file,{...before,text});
  assert.equal(after.text,text);
  assert.equal(read(file),'\ufeffOne\r\nTwo 👋');
  assert.equal(statSync(path(file)).mode,originalMode);
  assert.deepEqual(after,project.read(file));
  assert.notEqual(before.revision,after.revision);
  assert.deepEqual(project.save(file,after),after);
  write('src/empty.ts','');
  const empty = project.read('src/empty.ts');
  project.save('src/empty.ts',{...empty,text:'\n'});
  assert.equal(read('src/empty.ts'),'\n');
  assert.deepEqual(readdirSync(path('src')).sort(),['app.tsx','empty.ts']);
});

test('stale drafts, wrong file revisions, missing originals and existing recovery stages fail closed',t=>{
  const {path,write,open,read} = workspace(t);
  const project = open(true), other = open(true);
  const current = project.read(file);
  write('src/other.ts',current.text);
  const change = {...current,text:'edited'};
  assert.throws(()=>project.save('src/other.ts',change),issue('TAF_SOURCE_STALE'));
  assert.throws(()=>project.save(file,{text:'no revision'}),issue('TAF_SOURCE_STALE'));
  other.save(file,{...current,text:'another session'});
  assert.throws(()=>project.save(file,change),issue('TAF_SOURCE_STALE'));
  assert.equal(read(file),'another session');
  write('src/.taf-app.tsx.editing','recovery');
  assert.throws(()=>project.save(file,{...project.read(file),text:'edited'}),issue());
  assert.equal(read('src/.taf-app.tsx.editing'),'recovery');
  assert.equal(read(file),'another session');
  rmSync(path(file));
  assert.throws(()=>project.save(file,change),issue());
  assert.equal(existsSync(path(file)),false);
});

test('unsupported source text and expanded output fail without a lossy editor round trip',t=>{
  const {path,write,open,read} = workspace(t);
  const project = open(true);
  for (const text of ['a\r\nb\n','\t','\ra','\0','\x1b','\u202e',Buffer.from([0xff])]) {
    write(file,text);
    assert.throws(()=>project.read(file),issue());
  }
  write(file,'a'.repeat(65537));
  assert.throws(()=>project.read(file),issue('TAF_SOURCE_LIMIT'));
  write(file,'a\r\n');
  const current = project.read(file);
  for (const text of ['\t','\r\n','\0','\x1b','\ud800','\ufeffa','\u202e',undefined])
    assert.throws(()=>project.save(file,{...current,text}),issue());
  for (const text of ['é'.repeat(32769),'\n'.repeat(32769),'a'.repeat(65537)])
    assert.throws(()=>project.save(file,{...current,text}),issue('TAF_SOURCE_LIMIT'));
  assert.equal(read(file),'a\r\n');
  assert.deepEqual(readdirSync(path('src')),['app.tsx']);
});

test('source scan budget counts ignored files without exposing a partial list',t=>{
  const {write,open} = workspace(t);
  for (let i=0;i<1024;i++) write('src/.ignored'+i,'');
  assert.throws(()=>open().list(),issue('TAF_SOURCE_LIMIT'));
});

test('an explicit text asset grant is narrow, revision checked and independent of the input list',t=>{
  const {path,write,open,directory}=workspace(t);
  const name='assets/help.txt', other='assets/other.md';
  mkdirSync(path('assets'));
  write(name,'Notes\n');
  write(other,'Unselected');
  assert.throws(()=>open().read(name),issue());
  const assets=[name];
  const editor=openProjectSources({directory,writable:true,assets});
  assets.push(other);
  assert.deepEqual(editor.list(),[name,file]);
  assert.throws(()=>editor.read(other),issue());
  const before=editor.read(name);
  editor.save(name,{...before,text:'Edited'});
  assert.throws(()=>editor.save(name,before),issue('TAF_SOURCE_STALE'));
  for (const bad of ['README.md','assets/../help.txt','assets//other.md','assets/.env.json','assets/key.js',
    'assets/private-key.txt','assets/CON.txt','assets/x.png',null]) {
    assert.throws(()=>openProjectSources({directory,assets:[bad]}),issue());
  }
  for (const invalid of [[name,name],new Array(1),Array.from({length:17},(_,i)=>'assets/'+i+'.txt')])
    assert.throws(()=>openProjectSources({directory,assets:invalid}),issue());
  linkSync(path(name),path('alias'));
  assert.throws(()=>editor.list(),issue());
  assert.throws(()=>editor.read(name),issue());
  rmSync(path('alias'));
  renameSync(path('assets'),path('replaced'));
  symlinkSync(path('replaced'),path('assets'),'junction');
  assert.throws(()=>editor.save(name,before),issue());
});

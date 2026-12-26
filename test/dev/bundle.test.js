import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {createPackageStore} from '@lowtolerance/taf/packages';
import {bundleProject} from '../../src/dev/bundle.js';
import {readArchive} from '../../src/packages/archive.js';

const manifest = {schema:1,id:'example.widget',entry:'widget',label:'Widget',version:'0.1.0',taf:'^1.4.0'};
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(),'taf bundle ü '));
  t.after(()=>rmSync(directory,{recursive:true,force:true,maxRetries:3}));
  const files = new Map([['dist/app.js','export default function widget() {}'],['dist/lib/helper.js','export {}']]);
  const write = (path,data)=>writeFileSync(join(directory,path),data);
  write('taf.json',JSON.stringify(manifest));
  const pack = (options={})=>bundleProject({directory,files,target:'1.4.0',...options});
  return {directory,files,write,pack};
}

test('bundle is repeatable across projects and excludes hooks, secrets and stale dist files',t=>{
  const {directory,files,write,pack} = fixture(t);
  mkdirSync(join(directory,'dist'));
  write('dist/stale.js','throw Error("stale")');
  write('.env','secret');
  write('package.json',JSON.stringify({scripts:{prepare:'node hook.cjs'},dependencies:{private:'file:secret'}}));
  write('hook.cjs',"require('node:fs').writeFileSync('executed','yes')");
  const result = pack();
  assert.deepEqual(pack(),result);
  const other = fixture(t);
  assert.deepEqual(other.pack({files:new Map([...files].reverse())}),result);
  assert.equal(existsSync(join(directory,'executed')),false);
  const bytes = readFileSync(join(directory,result.file));
  assert.equal(bytes.length,result.size);
  const entries = readArchive(bytes);
  assert.deepEqual([...entries.keys()],['dist/app.js','dist/lib/helper.js','package.json','taf.json']);
  assert.equal(entries.get('dist/app.js').toString(),files.get('dist/app.js'));
  assert.deepEqual(JSON.parse(entries.get('package.json')),{name:manifest.id,version:manifest.version,private:true,type:'module'});
  assert.deepEqual(JSON.parse(entries.get('taf.json')),manifest);
  files.set('dist/app.js','export default 2');
  assert.throws(()=>pack(),/bump the version/);
  assert.deepEqual(readFileSync(join(directory,result.file)),bytes);
  assert.ok(!readdirSync(directory).some(file=>file.startsWith('.taf-bundle-')));
});

test('checkout line endings do not change a bundle or rewrite source and asset bytes',t=>{
  const lf = fixture(t), crlf = fixture(t);
  const json = JSON.stringify(manifest,null,2)+'\n';
  const windows = json.replaceAll('\n','\r\n');
  lf.write('taf.json',json);
  crlf.write('taf.json',windows);
  for (const project of [lf,crlf]) {
    mkdirSync(join(project.directory,'assets'));
    project.write('assets/data.bin',Buffer.from([13,10,0,255]));
  }
  const options = {assets:['assets/data.bin']};
  const bundle = crlf.pack(options);
  assert.deepEqual(bundle,lf.pack(options));
  const entries = readArchive(readFileSync(join(crlf.directory,bundle.file)));
  assert.equal(entries.get('taf.json').toString(),json);
  assert.deepEqual(entries.get('assets/data.bin'),Buffer.from([13,10,0,255]));
  assert.equal(readFileSync(join(crlf.directory,'taf.json'),'utf8'),windows);
});

test('explicit binary assets and long paths survive store review, dry run and activation',t=>{
  const {directory,write,pack} = fixture(t);
  const prefix = 'assets/'+'a'.repeat(90);
  mkdirSync(join(directory,prefix),{recursive:true});
  const name = prefix+'/image.bin', data = Buffer.from([0,128,255,13,10]);
  write(name,data);
  write('assets/empty.txt','');
  write('assets/ignored.txt','not requested');
  const assets = [name,'assets/empty.txt'];
  const result = pack({assets});
  assert.equal(result.files,6);
  assert.deepEqual(pack({assets:assets.reverse()}),result);
  const path = join(directory,result.file);
  const storePath = join(directory,'store');
  const store = createPackageStore(storePath,{target:'1.4.0'});
  const {sha256} = result;
  assert.equal(store.review(path,{sha256}).manifest.entry,'widget');
  assert.equal(store.install(path,{sha256,dryRun:true}).files,result.files);
  assert.equal(existsSync(storePath),false);
  store.install(path,{sha256});
  assert.deepEqual(store.readFile(manifest.id,sha256,name),data);
  assert.throws(()=>store.readFile(manifest.id,sha256,'assets/ignored.txt'),/Missing/);
  write(result.file,'tampered');
  assert.throws(()=>store.review(path,{sha256}),/SHA-256/);
  assert.throws(()=>pack({assets}),/Cannot replace/);
});

test('unsupported descriptors, paths, collisions and oversized files never publish a bundle',t=>{
  const {directory,files,write,pack} = fixture(t);
  assert.throws(()=>pack({target:'1.3.0'}),/Incompatible/);
  assert.throws(()=>pack({files:new Map()}),/entry/);
  for (const path of ['dist/../app.js','dist/APP.js','dist/LIB/tool.js','dist/NUL.js',
    'dist/source.ts','/tmp/file.js','dist/'+ 'x'.repeat(101)+'.js']) {
    assert.throws(()=>pack({files:new Map([...files,[path,'']])}));
  }
  mkdirSync(join(directory,'assets'));
  write('assets/a.txt','a');
  for (const assets of [['../taf.json'],['assets/../taf.json'],['assets\\..\\taf.json'],
    ['assets/.env'],['assets/a.txt','assets/a.txt'],['assets/NUL'],['assets/a.txt:stream']]) {
    assert.throws(()=>pack({assets}));
  }
  write('assets/large.bin',Buffer.alloc(8*1024*1024+1));
  assert.throws(()=>pack({assets:['assets/large.bin']}),/limit/);
  write('taf.json',JSON.stringify({...manifest,entry:'./dist/app.js'}));
  assert.throws(()=>pack(),/symbolic/);
  write('taf.json','{"id":"example.widget","id":"example.other"}');
  assert.throws(()=>pack(),/Duplicate/);
  write('taf.json',Buffer.from([255]));
  assert.throws(()=>pack(),/UTF-8/);
  assert.ok(!readdirSync(directory).some(file=>file.endsWith('.tgz')));
});

test('assets cannot follow directory symlinks or Windows junctions',t=>{
  const {directory,pack,write} = fixture(t);
  mkdirSync(join(directory,'assets'));
  mkdirSync(join(directory,'private'));
  write('private/key','private');
  symlinkSync(join(directory,'private'),join(directory,'assets/books'),'junction');
  assert.throws(()=>pack({assets:['assets/books/key']}),/linked/);
  if (process.platform !== 'win32') {
    symlinkSync(join(directory,'private/key'),join(directory,'assets/key'));
    assert.throws(()=>pack({assets:['assets/key']}),/without links/);
  }
});

test('the 1.3 target preserves required services without granting them',t=>{
  const {directory,write,pack} = fixture(t);
  write('taf.json',JSON.stringify({...manifest,taf:'^1.3.0',requires:['settings']}));
  const {file,sha256} = pack({target:'1.3.0'});
  const path = join(directory,file);
  const store = createPackageStore(join(directory,'store'));
  assert.deepEqual(store.review(path,{sha256}).missing,['settings']);
  assert.throws(()=>store.install(path,{sha256,dryRun:true}),/Missing required/);
  const grant = store.install(path,{sha256,dryRun:true,grants:['settings']});
  assert.deepEqual(grant.grants,['settings']);
  assert.deepEqual(store.list(),[]);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readProject,starterProject,writeProject} from '@lowtolerance/taf/game/studio';
import {studioOptions} from '../scripts/game-studio.mjs';

const json=writeProject(starterProject());
function folder(t) {
  const root=mkdtempSync(join(tmpdir(),'taf-studio-cli-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return name=>join(root,name);
}

test('Game Studio grants no project files by default and validates terminal options before launch',()=>{
  assert.deepEqual(studioOptions([]),{
    profile:undefined,mouse:undefined,plain:false,project:undefined,save:undefined,
  });
  for (const profile of ['ansi','modern']) for (const mouse of ['none','sgr','legacy']) {
    const options=studioOptions(['--profile',profile,'--mouse',mouse,'--plain']);
    assert.equal(options.profile,profile);
    assert.equal(options.mouse,mouse);
    assert.equal(options.plain,true);
  }
  assert.deepEqual(studioOptions(['--help','--load','absent.json']),{help:true});
  for (const args of [['--profile','web'],['--mouse','pixel'],['--out',''],['--write'],
    ['--load','save.js'],['--out','data.txt'],['--out','a.json','--out','b.json'],['a.json']])
    assert.throws(()=>studioOptions(args),args.join(' '));
});

test('load accepts only a bounded, regular, valid UTF-8 project and grants no writes',t=>{
  const path=folder(t),input=path('scene.JSON');
  writeFileSync(input,json);
  const {project,save}=studioOptions(['--load',input]);
  assert.deepEqual(project,starterProject());
  assert.equal(save,undefined);
  const invalid=path('bad.json');
  for (const bad of ['{}','{',Buffer.from([255]),json+' '.repeat(256*1024)]) {
    writeFileSync(invalid,bad);
    assert.throws(()=>studioOptions(['--load',invalid]));
  }
  assert.equal(readFileSync(input,'utf8'),json);
  mkdirSync(path('folder.json'));
  assert.throws(()=>studioOptions(['--load',path('folder.json')]),/regular/);
});

test('saving validates first, creates only the granted name on demand and never overwrites',t=>{
  const path=folder(t),input=path('scene.json'),out=path('scene two.json');
  writeFileSync(input,json);
  assert.throws(()=>studioOptions(['--load',input,'--out',input]),/new output/);
  const {project,save}=studioOptions(['--load',input,'--out',out]);
  assert.equal(existsSync(out),false);
  assert.throws(()=>save('{"version":2}'));
  assert.equal(existsSync(out),false);
  save(JSON.stringify({...project,name:'Daybreak'}));
  assert.equal(readProject(readFileSync(out,'utf8')).name,'Daybreak');
  if (process.platform!=='win32') assert.equal(statSync(out).mode & 0o077,0);
  assert.throws(()=>save(json),{code:'EEXIST'});
  assert.equal(readProject(readFileSync(out,'utf8')).name,'Daybreak');
  assert.equal(readFileSync(input,'utf8'),json);
});

test('a late destination file or swapped directory invalidates the export',t=>{
  const path=folder(t),out=path('late.json');
  const {save}=studioOptions(['--out',out]);
  writeFileSync(out,'another process');
  assert.throws(()=>save(json),{code:'EEXIST'});
  assert.equal(readFileSync(out,'utf8'),'another process');
  const dir=path('dir'),target=join(dir,'project.json');
  mkdirSync(dir);
  const grant=studioOptions(['--out',target]);
  renameSync(dir,path('old'));
  mkdirSync(dir);
  assert.throws(()=>grant.save(json),/directory changed/);
  assert.equal(existsSync(target),false);
});

test('the local project launcher refuses symbolic links and protects existing linked outputs',t=>{
  const path=folder(t),data=path('actual.json'),alias=path('linked.json');
  writeFileSync(data,json);
  // Use an NTFS junction on Windows, where ordinary symlinks can require a privilege.
  if (process.platform==='win32') {
    mkdirSync(path('folder'));
    symlinkSync(path('folder'),alias,'junction');
  } else symlinkSync(data,alias);
  assert.throws(()=>studioOptions(['--load',alias]),/regular/);
  assert.throws(()=>studioOptions(['--out',alias]),/new output/);
  const later=path('later.json'),grant=studioOptions(['--out',later]);
  linkSync(data,later);
  assert.throws(()=>grant.save(json),{code:'EEXIST'});
  assert.equal(readFileSync(data,'utf8'),json);
});

// Use a disposable checkout of Soundings 7880585. Copy only the reviewed fixture
// sources into a temporary project. Never change the downstream checkout.
import {cpSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const root=process.cwd(), source=resolve(process.argv[2]);
const dir=mkdtempSync(join(tmpdir(),'taf-soundings-'));
try {
  for (const file of ['src','serve.mjs','tsconfig.json','package.json','taf.json'])
    cpSync(join(source,file),join(dir,file),{recursive:true});
  const modules=join(dir,'node_modules');
  mkdirSync(join(modules,'@lowtolerance'),{recursive:true});
  for (const [name,target] of [['@lowtolerance/taf',root],['@lowtolerance/taf-audio',join(root,'packages/audio')],
    ['typescript',join(root,'node_modules/typescript')]])
    symlinkSync(target,join(modules,name),'junction');
  const run=(...args)=>execFileSync(process.execPath,args,{cwd:dir,stdio:'inherit'});
  const suite=()=>{
    run(join(root,'node_modules/typescript/bin/tsc'),'-p','.');
    run('--test','src/check.mjs');
  };
  console.log('Soundings legacy timing');
  suite();
  const file=join(dir,'src/app.jsx');
  const app=readFileSync(file,'utf8');
  const from=app.indexOf('    const elapsed = app.last==='),to=app.indexOf('    settle()',from);
  assert.ok(from>0 && to>from && app.includes('tickMs:80,'));
  const adapted=(app.slice(0,from)+app.slice(to)).replace('tickMs:80,',
    'simulation:{tickRate:20,maxFPS:20,maxSteps:20,update(dt){if (!app.turns) advance(dt)}},');
  writeFileSync(file,adapted);
  console.log('Soundings fixed-step timing');
  suite();
} finally {rmSync(dir,{recursive:true,force:true});}

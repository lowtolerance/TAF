// Export only committed files. All workload dependencies are part of this tree.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {inventory} from './soak-files.mjs';

const cwd=resolve(import.meta.dirname,'..');
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
assert.ok(process.argv.length===3,'Usage: node scripts/build-soak-kit.mjs NEW_DIRECTORY');
assert.equal(git('status','--porcelain'),'','Use a clean checkout');
const sha=git('rev-parse','HEAD');
const dir=resolve(process.argv[2]);
mkdirSync(dir);
const archive=join(dir,'source.tar');
git('-c','core.autocrlf=false','archive','--format=tar','--prefix=source/','-o',archive,sha);
execFileSync(process.platform==='win32'?'tar.exe':'tar',['-xf',archive],{cwd:dir});
unlinkSync(archive);
const files=inventory(join(dir,'source'));
writeFileSync(join(dir,'kit.json'),JSON.stringify({sha,files},null,2)+'\n',{flag:'wx'});
for (const mode of ['12h','rehearse']) {
  const script=['@echo off','setlocal','cd /d "%~dp0" || exit /b 1',
    'echo TAF 1.5 RC - '+mode+' - keep this computer awake and idle.',
    'node source/scripts/soak-w12.mjs --kit '+sha+(mode==='12h'?'':' --rehearse'),
    'set "result=%errorlevel%"','if not "%result%"=="0" echo INCOMPLETE. Check the error above.',
    'pause','exit /b %result%',''].join('\r\n');
  writeFileSync(join(dir,'Run-'+mode+'.cmd'),script,{flag:'wx'});
}
console.log('Offline kit',sha,Object.keys(files).length,'files in',dir);

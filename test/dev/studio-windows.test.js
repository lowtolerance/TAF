import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('Studio supervisor keeps Node descendants in the Windows job without pwsh on PATH',
  {skip:process.platform!=='win32',timeout:60000},t=>{
    // Exercise the real launcher and admission probe without an npm cache,
    // compiler or Docker daemon. No caller code runs in this fixture.
    const dir=mkdtempSync(join(tmpdir(),'taf-job-'));
    t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:5}));
    mkdirSync(join(dir,'scripts/isolation'),{recursive:true});
    mkdirSync(join(dir,'_cacache'));
    for(const file of ['studio-isolated.mjs','isolation/windows.ps1','isolation/StudioJob.cs','isolation/pressure.mjs'])
      copyFileSync(new URL('../../scripts/'+file,import.meta.url),join(dir,'scripts',file));
    writeFileSync(join(dir,'scripts/isolation/entry.mjs'),
      `import {checkAdmission} from './pressure.mjs';
       import {spawn} from 'node:child_process';
       await checkAdmission();
       const child=spawn(process.execPath,['-e','setTimeout(()=>{},15000)'],{stdio:'ignore'});
       child.unref();
       console.log('TAF cleanup probe pid='+child.pid);`);
    const result=spawnSync(process.execPath,['scripts/studio-isolated.mjs','rehearse'],{
      cwd:dir,encoding:'utf8',timeout:45000,stdio:['ignore','pipe','pipe'],
      env:{...Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toLowerCase()!=='path')),TEMP:dir,TMP:dir,TAF_STUDIO_CACHE:dir,
        Path:process.env.SystemRoot+'\\System32'}
    });
    assert.ifError(result.error && new Error(result.error.message+' '+result.stdout+' '+result.stderr));
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stderr,/Verified Studio Job Object/);
    assert.match(result.stdout,/Verified descendant teardown/);
    assert.match(result.stdout,/OS denied additional process after 14 children/);
  });

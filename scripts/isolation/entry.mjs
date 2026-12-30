// Internal entry. The operator starts scripts/studio-isolated.mjs.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {once} from 'node:events';

const windows=process.platform==='win32', mode=process.argv[2];
const checking=['check','soak','rehearse'].includes(mode);
let cgroup;
if (!windows) {
  const group=readFileSync('/proc/self/cgroup','utf8');
  const path=cgroup=join('/sys/fs/cgroup',group.match(/^0::(.+)$/m)[1]);
  const limit=name=>readFileSync(join(path,name),'utf8').trim();
  assert.equal(limit('memory.max'),'1610612736');
  assert.equal(limit('memory.swap.max'),'0');
  assert.equal(limit('pids.max'),'128');
  const [quota,period]=limit('cpu.max').split(' ');
  assert.equal(Number(quota)/Number(period),2);
  assert.match(readFileSync('/proc/self/status','utf8'),/^NoNewPrivs:\s+1$/m);
  assert.equal(execFileSync(process.execPath,['-e',
    "process.stdout.write(require('fs').readFileSync('/proc/self/cgroup'))"],{encoding:'utf8'}),group);
  console.log('Verified nested cgroup, memory, swap, task and CPU limits.');
  if (checking) {
    assert.throws(()=>writeFileSync('.taf-write-probe-'+process.pid,'',{flag:'wx'}),{code:'EROFS'});
    await assert.rejects(once(createServer().listen(0,'127.0.0.1'),'listening'),{code:/EAFNOSUPPORT|EPERM|EACCES/});
  }
}
const dir=mkdtempSync(join(tmpdir(),'taf-session-'));
try {
  const cache=windows?process.env.TAF_STUDIO_CACHE:'/run/taf-cache';
  Object.assign(process.env,{TAF_STUDIO_CPU_LIMITED:'1',HOME:dir,USERPROFILE:dir,TMP:dir,TEMP:dir,TMPDIR:dir,
    npm_config_cache:join(dir,'cache'),npm_config_offline:'true'});
  cpSync(join(cache,'_cacache'),join(dir,'cache','_cacache'),{recursive:true});
  if (checking) {
    const {checkAdmission}=await import('./pressure.mjs');
    await checkAdmission(cgroup);
    await import('../check-m3-studio.mjs');
    execFileSync(process.execPath,['--expose-gc','scripts/bench-w9-studio.mjs','queue',mode==='check'?'--rounds=2':'--'+mode],
      {stdio:'inherit',timeout:mode==='soak'?45000000:180000,killSignal:'SIGKILL'});
    // Leave a bounded stray descendant for the external supervisor test.
    const child=spawn(process.execPath,['-e','console.log("ready"); setTimeout(()=>{},30000)'],
      {stdio:['ignore','pipe','ignore']});
    await once(child.stdout,'data');
    child.stdout.destroy();
    child.unref();
    console.log('TAF cleanup probe pid='+child.pid);
  } else {
    process.argv.splice(2,1,...(mode==='plain'?['--plain']:['--profile',mode]));
    await import('../studio-host.mjs');
  }
} finally {
  rmSync(dir,{recursive:true,force:true,maxRetries:5});
}

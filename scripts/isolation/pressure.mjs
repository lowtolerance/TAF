// Bounded admission probe. Each child has its own exit deadline even if
// the harness fails. Never consume more than the configured task ceiling.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

export async function checkAdmission(group) {
  const windows=process.platform==='win32';
  const children=[],closed=[];
  const events=()=>Number(readFileSync(join(group,'pids.events'),'utf8').match(/^max (\d+)/m)[1]);
  const before=windows?0:events();
  try {
    let denied;
    for (let i=0;i<(windows?16:128);i++) {
      let child;
      try {
        child=windows
          ? spawn(process.execPath,['--v8-pool-size=1','-e','setTimeout(()=>{},15000)'],{stdio:'ignore'})
          : spawn('/usr/bin/sleep',['15'],{stdio:'ignore'});
      } catch (error) {
        // Windows libuv can throw synchronously at the Job Object limit.
        if (!windows || error.syscall!=='spawn' || error.code!=='UNKNOWN') throw error;
        denied=error;
        break;
      }
      closed.push(new Promise(resolve=>child.once('close',resolve)));
      denied=await new Promise(resolve=>{
        child.once('error',resolve);
        child.once('spawn',()=>resolve(null));
      });
      if (denied) break;
      children.push(child);
    }
    assert.ok(denied,'Process limit did not reject another child');
    if (windows) {
      // The job already contains pwsh and the Studio process.
      assert.equal(children.length,14);
    } else {
      assert.equal(denied.code,'EAGAIN');
      assert.ok(events()>before,'Missing cgroup rejection');
    }
    console.log('OS denied additional process after',children.length,'children:',denied.code);
  } finally {
    for (const child of children) child.kill();
    await Promise.all(closed);
  }
}

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {compile,decode,render,studio} from './studio.mjs';
import {build,targets} from './targets.mjs';

for (const target of targets) {
  const dir=mkdtempSync(join(tmpdir(),'taf-studio-'));
  try {
    const preview=compile(target,dir);
    const frames=execFileSync(preview,[],{encoding:'utf8',
      input:'1 3\n2 9\n3 3\n4 4\n5 5\n6 1\n7 4\n507 -1\n508 10\n'})
      .trim().split(/\r?\n/).map(decode);
    const label=i=>frames[i].grid.filter((_,j)=>!(j%2)).toString('latin1');
    assert.equal(frames.length,10);
    assert.match(label(0),/PEDALBOARD/);
    assert.match(label(1),/60%/);
    assert.match(label(2),/APPS/);
    assert.match(label(3),/DIAGNOSTICS/);
    assert.equal(frames[4].cells,0);
    assert.equal(frames[4].keys,0);
    assert.match(label(7),/120 BPM/);
    assert.notDeepEqual(frames[7].grid,frames[8].grid);
    assert.deepEqual(frames[9].grid,frames[0].grid);
    assert.match(render(frames[0],target),/Native preview/);
    const port=process.platform==='win32'?'COM8':'/dev/ttyACM0';
    const calls=[];
    const mock=(tool,args)=>{calls.push({tool,args});};
    build(target,undefined,mock);
    assert.equal(calls.length,1);
    assert.ok(!calls[0].args.includes('flash') && !calls[0].args.includes('upload'));
    await studio(['flash',target,port,'--confirm-flash'],(t,p)=>build(t,p,mock));
    assert.equal(calls.length,3);
    assert.ok(calls[2].args.includes(port));
    assert.ok(calls[2].args.includes(target.startsWith('a2')||target==='esp32s3'?'flash':'upload'));
    assert.throws(()=>build(target,'--help',mock));
    let attempted=0;
    assert.throws(()=>build(target,port,()=>{ attempted++; throw Error('compile failed'); }));
    assert.equal(attempted,1);
    assert.ok(existsSync(preview));
    console.log(target,'native preview, stats, timer, reboot and simulated flash checks passed');
  } finally {rmSync(dir,{recursive:true,force:true});}
}
await assert.rejects(studio(['flash','a2','COM4'],()=>assert.fail('unconfirmed write')),/Expected/);
assert.throws(()=>build('unknown',undefined,()=>{}));
assert.throws(()=>decode('corrupt'));

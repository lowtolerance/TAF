import assert from 'node:assert/strict';
import test from 'node:test';
import {apiSpec} from '@lowtolerance/taf/dev';
import {captureApp,assertCleanCapture,assertAccessible} from '@lowtolerance/taf/testing';
import {referenceProject} from '../../examples/studio/project.js';
import studio from '../../examples/studio/app.js';

for (const [i,name] of referenceProject().samples.entries()) {
  test(name+' is discoverable and usable across Studio profiles',async()=>{
    const project=referenceProject(i);
    const [entry]=apiSpec({example:name}).examples;
    assert.equal(entry.path,'examples/'+project.files[0]);
    assert.ok(entry.topics.length);
    for (const mode of ['ansi','modern','web','plain']) {
      const plain=mode==='plain';
      const r=await project.capture({profile:plain?'ansi':mode,plain,cols:40,rows:14,
        seed:42,reducedMotion:true,steps:[{key:'tab'},{resize:[80,25]}]});
      assertCleanCapture(r);
      assertAccessible(r);
      assert.ok(r.text.trim());
      if (plain) assert.doesNotMatch(r.text,/\x1b/);
    }
  });
}

test('Studio reads plain output without replacing the interactive capture',async()=>{
  for (const profile of ['web','ansi']) {
    const steps=[{key:'n'}];
    const r=await captureApp(studio,{profile,steps,reducedMotion:true});
    assert.match(r.text,/Plain text .*CP437/);
    assert.match(r.text,/box LIGHT TABLE/);
    const back=await captureApp(studio,{profile,steps:[...steps,{key:'escape'}],reducedMotion:true});
    assert.match(back.text,/Web RGB/);
  }
});

test('the isolated SDK loads developer services without any example sources',async t=>{
  const {cpSync,mkdtempSync,rmSync}=await import('node:fs');
  const {join}=await import('node:path');
  const {tmpdir}=await import('node:os');
  const {pathToFileURL}=await import('node:url');
  const dir=mkdtempSync(join(tmpdir(),'taf-core-only-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for (const file of ['src','package.json'])
    cpSync(new URL('../../'+file,import.meta.url),join(dir,file),{recursive:true});
  const sdk=await import(pathToFileURL(join(dir,'src/dev/index.js')).href);
  assert.equal(typeof sdk.openPreviewSession,'function');
  assert.ok(sdk.apiIndex().discovery.examples.includes('Game and cutscene'));
});

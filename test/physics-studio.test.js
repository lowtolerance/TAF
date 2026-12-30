import test from 'node:test';
import assert from 'node:assert/strict';
import {apiSpec} from '@lowtolerance/taf/dev';
import {assertAccessible,assertCleanCapture,captureApp} from '@lowtolerance/taf/testing';
import studio from '../examples/studio/app.js';
import {referenceProject} from '../examples/studio/project.js';
import {samples} from '../examples/studio/samples.js';

const path='/studio/project/physics-lab/';
async function show(keys,options={}) {
  const result=await captureApp(studio,{profile:'ansi',cols:80,rows:25,timeoutMs:25000,
    reducedMotion:true,steps:keys.map(key=>typeof key==='string'?{key}:key),...options});
  assertCleanCapture(result);
  assertAccessible(result);
  return result;
}

test('Studio lists the bundled Lab, restricts source reads and tests both profiles',async()=>{
  const [info]=apiSpec({example:'Physics Lab'}).examples;
  assert.equal(info.path,'examples/physics-lab/app.js');
  assert.ok(info.topics.includes('studio-sample'));
  const project=referenceProject(samples.findIndex(([,id])=>id==='physics-lab'));
  for (const file of project.files) {
    const {text} = project.read(file);
    assert.ok(text.length);
    for (const [,name] of text.matchAll(/from ['"]\.\/([^'"]+\.js)['"]/g))
      assert.ok(project.files.includes('physics-lab/'+name),file+' needs '+name+' in the exported sample');
  }
  assert.match(project.read('physics-lab/inspector.js').text,/describeInspector/);
  assert.throws(()=>project.read('physics-lab/../studio/app.js'));
  const checks=await project.test();
  assert.equal(checks.length,2);
  assert.match(checks[0],/ansi +Physics step/);
  assert.match(checks[1],/web +Physics step/);
});

test('Studio inspector buttons and app keys target the same ANSI simulation',async()=>{
  const start=await show(['x']);
  assert.match(start.text,/2D HOLD +ANSI 16/);
  assert.match(start.text,/INSPECT +#\d+/);
  const button=name=>{
    const i=start.frame.ch.join('').indexOf(name);
    assert.ok(i>=0,name);
    return {click:[i%start.cols,Math.floor(i/start.cols)]};
  };
  const byClick=await show(['x',button('Apply impulse'),button('One tick'),'5']);
  const byKey=await show(['i','j','n','f8','5'],{profile:'web',services:{destination:path+'preview'}});
  const values=capture=>{
    assert.match(capture.text,/Tick 1\./);
    assert.match(capture.text,/Contacts \d+ started/);
    assert.match(capture.text,/Joints 3/);
    return capture.text.match(/Velocity [^\n]+/)?.[0].trim();
  };
  assert.ok(values(byClick));
  assert.equal(values(byClick),values(byKey));
  assert.match(values(byKey),/Velocity 4,/);
  const undo=await show(['x','i','n','f8','u','5']);
  assert.match(undo.text,/Tick 0\./);
});

test('Studio inspector follows the selected 3D chassis through replay',async()=>{
  const replay=await show(['x','i','a','d','right','n','n','v','left','f8','5'],{profile:'web',cols:96,rows:30});
  assert.match(replay.text,/REPLAY\s*\d+\/\d+ Rally 3D paused/);
  assert.match(replay.text,/dynamic box \(chassis\)/);
  assert.match(replay.text,/Wheels grounded \d\/4/);
});

test('Live Studio opens a separate physics dock and returns the last frame',async()=>{
  const options={profile:'web',cols:120,rows:30,services:{destination:path+'preview'}};
  const live=await show(['l','f8','3','x'],options);
  assert.match(live.text,/LIVE \/ physics/);
  assert.match(live.text,/LAB +\/ +APP KEYS/);
  const stopped=await show(['l','f8','q','5'],options);
  assert.match(stopped.text,/Physics \/ live/);
  assert.match(stopped.text,/Last live frame/);
});

test('Studio can address Undertow independently from Undo',async()=>{
  const view=await show(['x','i','u','g','n','f8','5'],{cols:112,rows:32});
  assert.match(view.text,/Undertow 2D paused/);
  assert.match(view.text,/WEST/);
});

test('Studio X opens the Lab and focused X selects the Skyline pilot',async()=>{
  const view=await show(['x','i','x','n','f8','5'],{cols:112,rows:32});
  assert.match(view.text,/Skyline 2D paused/);
  assert.match(view.text,/dynamic ball \(glider\)/);
});

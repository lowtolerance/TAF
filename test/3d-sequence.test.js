import test from 'node:test';
import assert from 'node:assert/strict';
import {bakeCameraSequence,createScene,createViewport3D} from '@lowtolerance/taf/3d';
import {createSurface} from '@lowtolerance/taf/ui/composite';
import {Cutscene} from '@lowtolerance/taf/ui/game';

function fixture() {
  const scene = createScene({background:0x080a15,ambient:1});
  scene.box(0,0,4,1.2,1.2,.2,0x48c1bc);
  return scene;
}

const keys = [{t:0,x:-1},{t:200,x:1}];
for (const tier of ['ansi16','indexed256','truecolor']) {
  test('bake '+tier+' at cumulative frame starts and play the final hold in Cutscene',()=>{
    const scene = fixture();
    const options = {cols:40,rows:14,tier,labels:[{text:'EXIT',x:0,y:0,z:3.8}]};
    const sequence = bakeCameraSequence(scene,keys,{...options,durationsMs:[50,150,400],smooth:false});
    assert.equal(sequence.durationMs,600);
    const expected = createViewport3D(options);
    const surface = createSurface(40,14);
    for (const [i,x] of [-1,-.5,1].entries()) {
      expected.render(scene,{x},options.labels).paint(surface);
      const frame = sequence.frames[i];
      assert.deepEqual(frame,surface.snapshot());
      assert.ok(frame.ch.join('').includes('EXIT'));
    }
    const shot = Cutscene({id:'door',sequence,accessibleLabel:'Track past the exit'});
    assert.deepEqual(shot.props.spec.tracks[0].keyframes,[
      {atMs:0,value:0},{atMs:50,value:1},{atMs:200,value:2},{atMs:600,value:2},
    ]);
    assert.equal(shot.props.children.props.frame,sequence.frames[2]);
    assert.equal(shot.props.children.props.describe(),'Track past the exit');
  });
}

test('a bake is repeatable and snapshots share no writable buffers',()=>{
  const scene = fixture(), durationsMs = [50,50,50];
  const sequence = bakeCameraSequence(scene,keys,{durationsMs});
  assert.deepEqual(sequence,bakeCameraSequence(scene,keys,{durationsMs}));
  const [a,b] = sequence.frames;
  const saved = structuredClone(b);
  durationsMs[0] = 1;
  assert.equal(sequence.durationsMs[0],50);
  assert.ok(Object.isFrozen(sequence.durationsMs) && Object.isFrozen(sequence.frames));
  for (const name of ['ch','fg','bg','at','coverage']) {
    assert.notEqual(a[name],b[name]);
    a[name].fill(name==='ch' ? '!' : 7);
  }
  assert.deepEqual(b,saved);
});

test('reject invalid cuts and out-of-budget sequences before touching scene geometry',()=>{
  const unreadable = new Proxy({}, {get() { assert.fail('unexpected scene traversal'); }});
  for (const options of [
    {tier:'graphics'}, {tier:'bad'}, {cols:1025}, {rows:513}, {durationsMs:[]},
    {durationsMs:[0]}, {durationsMs:[.5]}, {durationsMs:[600000,1]},
    {durationsMs:Array(128).fill(1)}, {cols:512,rows:512,durationsMs:[1,1]},
  ]) assert.throws(()=>bakeCameraSequence(unreadable,keys,{durationsMs:[1],...options}),RangeError);
  assert.throws(()=>bakeCameraSequence(unreadable,[{t:0},{t:0}],{durationsMs:[20]}),RangeError);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createScene, createRenderer, sampleCamera} from '@lowtolerance/taf/3d';

const ink = color => ({color,emissive:1});
function pixel(frame, x=frame.width>>1, y=frame.height>>1) {
  const k = 4*(x+y*frame.width);
  return [...frame.rgba.slice(k,k+4)];
}
const red=[255,0,0,255], green=[0,255,0,255], blue=[0,0,255,255];

test('z-buffer keeps the closest surface in either order and resets between frames', () => {
  const scene=createScene({background:0x0000ff});
  const near=scene.box(0,0,3,1,1,1,ink(0xff0000));
  const far=scene.box(0,0,6,4,4,1,ink(0x00ff00));
  const renderer=createRenderer(51,51);
  const frame=renderer.render(scene);
  assert.deepEqual(pixel(frame),red);
  assert.deepEqual(pixel(frame,32,25),green);
  assert.equal(frame.depth[25*51+25],2.5);
  near.visible=false;
  assert.equal(renderer.render(scene),frame);
  assert.deepEqual(pixel(frame),green);
  assert.equal(frame.depth[25*51+25],5.5);
  scene.box(0,0,3,1,1,1,ink(0xff0000));
  assert.deepEqual(pixel(renderer.render(scene)),red);
  far.visible=false;
  renderer.render(scene,{yaw:Math.PI});
  assert.deepEqual(pixel(frame),blue);
  assert.ok(frame.depth.every(v=>v===Infinity));
});

test('camera, nested transforms and group visibility share the same world coordinates', () => {
  const scene=createScene({background:0x0000ff});
  const rig=scene.group({x:2,y:3,z:4,yaw:Math.PI/2});
  const actor=rig.group({z:3,scale:2});
  actor.box(0,0,1,.25,.25,.25,ink(0xff0000));
  const renderer=createRenderer(51,31), camera={x:2,y:3,z:4,yaw:Math.PI/2};
  const frame=renderer.render(scene,camera);
  assert.deepEqual(pixel(frame),red);
  assert.equal(frame.depth[15*51+25],4.75);
  rig.visible=false;
  assert.deepEqual(pixel(renderer.render(scene,camera)),blue);
  rig.visible=true;
  rig.yaw=0;
  rig.pitch=Math.PI/4;
  actor.roll=.3;
  assert.deepEqual(pixel(renderer.render(scene,{...camera,yaw:0,pitch:Math.PI/4})),red);
});

test('near and far clipping preserve a slanted face crossing the eye plane', () => {
  const scene=createScene({near:1,far:4,fogStart:4,background:0x0000ff});
  scene.quad([-3,2,-1],[4,2,6],[4,-2,6],[-3,-2,-1],ink(0xff0000));
  scene.triangle([-1,1,.2],[1,1,.2],[0,-1,.2],ink(0x00ff00));
  const frame=createRenderer(101,31).render(scene);
  assert.deepEqual(pixel(frame),red);
  assert.deepEqual(pixel(frame,92,15),blue);
  assert.ok(frame.depth.every(z=>z===Infinity || (z>=1 && z<=4)));
  assert.ok(frame.depth.some(z=>z<1.1));
  assert.ok(frame.depth.some(z=>z>3.7 && z<4));
});

test('perspective-correct UVs survive a steep angle and clipping', () => {
  const scene=createScene({near:2.5});
  const texture={width:2,height:1,rgba:new Uint8ClampedArray([...red,...green])};
  // At x=0 the ray hits one third of the way across the face in world space.
  // Interpolating after projection would incorrectly sample the green texel.
  scene.quad([-1,1,2],[2,1,8],[2,-1,8],[-1,-1,2],{texture,emissive:1});
  const frame=createRenderer(101,51).render(scene);
  assert.deepEqual(pixel(frame),red);
  assert.deepEqual(pixel(frame,58,25),green);
  assert.equal(frame.depth[25*101+50],4);
});

test('alpha cutouts leave color and depth available to a later surface', () => {
  const scene=createScene();
  const texture={width:2,height:1,rgba:new Uint8ClampedArray([255,0,0,0,...green])};
  scene.quad([-2,2,2],[2,2,2],[2,-2,2],[-2,-2,2],{texture,repeat:[2,1],emissive:1});
  scene.quad([-4,4,4],[4,4,4],[4,-4,4],[-4,-4,4],ink(0x0000ff));
  const frame=createRenderer(64,32).render(scene);
  for (const x of [8,40]) {
    assert.deepEqual(pixel(frame,x,16),blue);
    assert.equal(frame.depth[16*64+x],4);
    assert.deepEqual(pixel(frame,x+16,16),green);
    assert.equal(frame.depth[16*64+x+16],2);
  }
  assert.ok(frame.depth.every(Number.isFinite),'No cracks at the shared diagonal');
});

test('point lights move with groups, respect radius and preserve emissive color', () => {
  const scene=createScene({ambient:0});
  const mat={color:0xffffff};
  scene.quad([-4,4,3],[4,4,3],[4,-4,3],[-4,-4,3],mat);
  const fixture=scene.group({z:2});
  const bulb=fixture.light(0,0,0,0xff0000,2,1);
  const renderer=createRenderer(41,41);
  const frame=renderer.render(scene);
  assert.deepEqual(pixel(frame),[143,0,0,255]);
  assert.deepEqual(pixel(frame,1,20),[0,0,0,255]);
  bulb.color=0x0000ff;
  fixture.x=2;
  assert.deepEqual(pixel(renderer.render(scene)),[0,0,0,255]);
  assert.ok(pixel(frame,34,20)[2]>100);
  mat.emissive=1;
  assert.deepEqual(pixel(renderer.render(scene)),[255,255,255,255]);
  mat.emissive=0;
  fixture.visible=false;
  assert.deepEqual(pixel(renderer.render(scene),34,20),[0,0,0,255]);
});

test('fog blends even emissive surfaces at the requested depth', () => {
  const scene=createScene({fog:0x0000ff,far:10,fogStart:2});
  scene.box(0,0,6.5,2,2,1,ink(0xff0000));
  assert.deepEqual(pixel(createRenderer(31,31).render(scene)),[128,0,128,255]);
});

test('camera path sampling clamps, eases, seeks and takes the shorter turn', () => {
  const keys=[{t:1,x:2,yaw:Math.PI*.9},{t:3,x:10,yaw:-Math.PI*.9}];
  assert.equal(sampleCamera(keys,4).x,10);
  assert.equal(sampleCamera(keys,0).x,2);
  assert.equal(sampleCamera(keys,1.5).x,3.25);
  assert.equal(sampleCamera(keys,1.5,{smooth:false}).x,4);
  assert.equal(sampleCamera(keys,2).yaw,Math.PI);
  assert.throws(()=>sampleCamera([keys[0],keys[0]],2),RangeError);
});

test('invalid geometry, limits, textures and projections fail before rasterization', () => {
  for(const size of [0,-1,1.2,NaN,Infinity,4097]) assert.throws(()=>createRenderer(size,1),RangeError);
  assert.throws(()=>createRenderer(4096,4096),RangeError);
  const scene=createScene(), renderer=createRenderer(32,32);
  assert.throws(()=>renderer.render(scene,{fov:Math.PI}),RangeError);
  assert.throws(()=>renderer.render(scene,{x:Infinity}),RangeError);
  assert.throws(()=>renderer.render(createScene({near:0})),RangeError);
  assert.throws(()=>scene.triangle([0,0,1],[0,0,2],[0,0,3]),RangeError);
  assert.throws(()=>scene.box(0,0,1,1,0,1),RangeError);
  scene.box(0,0,2,1,1,1,{texture:{width:2,height:2,rgba:new Uint8Array(2)}});
  assert.throws(()=>renderer.render(scene),RangeError);
});

test('solid emissive boxes match the textured path through rotations, fog and near clipping',()=>{
  const renderer=createRenderer(97,61);
  const white={width:1,height:1,rgba:new Uint8Array([255,255,255,255])};
  for(const z of [-1,0,.75,2.4,5,8,10]){
    const scene=createScene({near:.1,far:11,fogStart:6,fog:0x241379});
    const g=scene.group({yaw:.39,pitch:-.24,z,scale:1.2}).group({roll:.22});
    const box=g.box(0,0,0,2,3,2,ink(0x13ba72));
    scene.box(-1.5,1,4,1,2,2,0x996633);
    scene.light(-2,1,3,0xffccaa,6);
    for(const x of [-2,0,2]){
      const camera={x,y:x/2,yaw:-x*.15};
      box.material.texture=white;
      const ref=renderer.render(scene,camera);
      const pixels=ref.rgba.slice(),depth=ref.depth.slice();
      delete box.material.texture;
      const actual=renderer.render(scene,camera);
      assert.deepEqual(actual.rgba,pixels);
      assert.deepEqual(actual.depth,depth);
    }
  }
});

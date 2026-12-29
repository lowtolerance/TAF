import test from 'node:test';
import assert from 'node:assert/strict';
import {createScene,createRenderer,importOBJ} from '@lowtolerance/taf/3d';

const panel=[
  '# Original test fixture', 'mtllib unused.mtl', 'o Panel', 'g Face', 's off',
  'v -1 1 2e0', 'v +1 1 2', 'v 1 -1 2', 'v -1 -1 2',
  'vt 0 1', 'vt 1 1', 'vt 1 0', 'vt 0 0', 'vn 0 0 -1'
].join('\r\n')+'\r\n';
const triangle='f 1 2 3\n';

test('OBJ imports a textured convex quad with relative indices and a shared material',()=>{
  const scene=createScene({ambient:0}), mount=scene.group({z:1});
  const source=panel+'usemtl Lit sign\nf -4/-4/-1 -3/-3/-1 -2/-2/-1 -1/-1/-1 # panel\n';
  const sign={emissive:1,texture:{width:1,height:2,rgba:new Uint8Array([255,0,0,255,0,0,255,255])}};
  const materials={'Lit sign':sign};
  const model=importOBJ(mount,source,{materials});
  assert.equal(mount.children.length,1);
  assert.equal(mount.children[0],model);
  assert.equal(model.children[0].material,sign);
  const renderer=createRenderer(41,41), k=16*41+20;
  const frame=renderer.render(scene);
  assert.equal(frame.depth[k],3);
  assert.deepEqual([...frame.rgba.slice(k*4,k*4+4)],[255,0,0,255]);
  model.visible=false;
  importOBJ(mount,source,{materials,flipV:false});
  assert.deepEqual([...renderer.render(scene).rgba.slice(k*4,k*4+4)],[0,0,255,255]);
});

test('OBJ resolves materials by own name and accepts all common triangle reference formats',()=>{
  const scene=createScene();
  const source=panel+triangle+'usemtl black\nf 1/1 3/3 4/4\n'+
    'usemtl constructor\nf 1//1 2//1 3//1\nusemtl blue\nf 1/1/1 3/3/1 4/4/1';
  const model=importOBJ(scene,source,{material:0xff0000,materials:{black:0,blue:255}});
  assert.deepEqual(model.children.map(m=>m.material.color),[0xff0000,0,0xff0000,255]);
});

test('OBJ rejects malformed and unsupported records without attaching partial geometry',()=>{
  const scene=createScene();
  const keep=scene.box(0,0,2,1,1,1);
  for(const record of [
    'v 1 2', 'v NaN 0 0', 'v 0x10 0 0', 'v 1e7 0 0', 'vt 1 .2 3', 'vn 0 0 0',
    'f 1 2 0','f 1 -5 3','f 1 2 5','f 1 2 3.0','f 1/1 2/2 3','f 1//1 2 3',
    'f 1/1 2/2 3/5','f 1//1 2//1 3//-2','f 1/ 2/ 3/','f 1/1/1/1 2 3',
    'f 1 2 3 4 1','f 1 2 2','f 1 3 2 4','f 1 2 3 1','v 0 0 3\nf 1 2 3 5',
    'v 0 .4 2\nf 1 2 5 4','s x','usemtl','mtllib','call another.obj','g x\x00'
  ]) {
    assert.throws(()=>importOBJ(scene,panel+triangle+record),SyntaxError,record);
    assert.equal(scene.children.length,1);
    assert.equal(scene.children[0],keep);
  }
  assert.throws(()=>importOBJ(scene,panel),SyntaxError);
  assert.throws(()=>importOBJ(scene,new Uint8Array()),TypeError);
  assert.throws(()=>importOBJ(scene,panel+triangle,{material:-1}),TypeError);
  assert.equal(scene.children.length,1);
});

test('OBJ bounds source size, lines, coordinates and geometry before attaching',()=>{
  const scene=createScene();
  for(const source of [
    '#'.repeat(1048577), '#'.repeat(4097), '\n'.repeat(65536),
    'v 0 0 0\n'.repeat(16385), panel+triangle.repeat(8193)
  ]) assert.throws(()=>importOBJ(scene,source),RangeError);
  assert.equal(scene.children.length,0);
});

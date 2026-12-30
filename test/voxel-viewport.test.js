import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoxelViewport, createWorld, createPlayer, mine, place, step, BLOCK } from '@lowtolerance/taf/voxel';
import { encodeCP437, decodeCP437 } from '@lowtolerance/taf/term/cp437';

for(const tier of ['ansi16','indexed256','truecolor','graphics']) {
  test(tier+' renders distinct material, edit and motion frames with a stable camera',()=>{
    const world=createWorld(), p=createPlayer(world);
    const view=createVoxelViewport({tier});
    const snapshot=()=>structuredClone(view.render(world,p));
    const frame=snapshot();
    if(tier==='graphics') {
      assert.equal(frame.pixels.length,320*180);
      assert.ok(frame.pixels instanceof Uint16Array);
      assert.equal(frame.pixels[90*320+160],0xe7ff); // crystal glint
      assert.ok(frame.pixels.includes(0xff92)); // gold target rim in RGB565
    } else {
      assert.equal(frame.ch.length,80*25);
      assert.ok(frame.ch.includes('▀'));
      const fg=frame.fg, bg=frame.bg;
      if(tier==='ansi16') {
        assert.equal(decodeCP437(encodeCP437(frame.ch.join(''))),frame.ch.join(''));
        assert.ok(fg.every(k=>k>=0 && k<16) && bg.every(k=>k>=0 && k<8));
        assert.ok(new Set(fg).size>=10);
      } else if(tier==='indexed256') {
        assert.ok(fg.some(k=>k>15) && [...fg,...bg].every(k=>k>=0 && k<256));
      } else assert.ok(fg.every(k=>k>=0x1000000 && k<=0x1ffffff));
    }
    assert.equal(mine(world,p).id,BLOCK.CRYSTAL);
    assert.notDeepEqual(snapshot(),frame);
    assert.equal(place(world,p,BLOCK.CRYSTAL).id,BLOCK.STONE);
    assert.deepEqual(snapshot(),frame);
    step(world,p,{forward:1,turn:1},.1);
    assert.notDeepEqual(snapshot(),frame);
    assert.deepEqual(snapshot(),snapshot());
  });
}
test('bounded buffers, no invalid tier and no cross-viewport writes',()=>{
  for(const options of [{tier:'auto'},{cols:0},{rows:1.5},{tier:'graphics',width:4096,height:4096}])
    assert.throws(()=>createVoxelViewport(options),RangeError);
  const w=createWorld(), p=createPlayer(w);
  const a=createVoxelViewport({cols:40,rows:14}), b=createVoxelViewport({cols:40,rows:14});
  const f=a.render(w,p), original=structuredClone(f);
  assert.equal(f.ch.length,560);
  p.yaw=1;
  assert.notDeepEqual(b.render(w,p),original);
  assert.deepEqual(f,original);
});

for (const tier of ['ansi16','indexed256','truecolor','graphics']) {
  test(tier+' projects a peer through the same camera and hides it behind terrain',()=>{
    const world=createWorld(), p=createPlayer(world);
    const view=createVoxelViewport({tier});
    const point={x:.5,y:12.6,z:5.4};
    assert.equal(view.project(world,p,point),null);
    mine(world,p);
    mine(world,p);
    const {x,y,depth}=view.project(world,p,point);
    assert.equal(x,tier==='graphics' ? 160 : 40);
    assert.ok(Math.abs(y-(tier==='graphics' ? 90 : 12))<=1);
    assert.ok(depth>4 && depth<6);
    assert.equal(view.project(world,p,{...point,z:60}),null);
    assert.equal(view.project(world,p,{...point,z:-2}),null);
    assert.equal(view.project(world,p,{...point,x:10}),null);
    p.yaw=Math.PI/2;
    assert.equal(view.project(world,p,point),null);
    assert.equal(view.project(world,p,{...point,z:.5,x:5.4}).x,x);
  });
}

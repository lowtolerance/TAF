import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlayer, createWorld, createVoxelViewport, daylight } from '@lowtolerance/taf/voxel';
import { decodeCP437, encodeCP437 } from '@lowtolerance/taf/term/cp437';

test('a shared 600-second solar cycle wraps and eases through sunrise and sunset',()=>{
  for(const [seconds,phase,light] of [
    [0,'Dawn',0],[30,'Dawn',.5],[60,'Day',1],[120,'Day',1],
    [300,'Dusk',1],[330,'Dusk',.5],[360,'Night',0],[480,'Night',0],
  ]) {
    for(const offset of [-600,0,600,1200]) {
      assert.deepEqual(daylight(seconds+offset),{seconds,phase,light});
    }
  }
  assert.ok(daylight(15).light<.25);
  assert.equal(daylight(15).light,daylight(345).light);
  assert.equal(daylight(-.25).seconds,599.75);
  for(const invalid of [Infinity,NaN,'42',null]) assert.throws(()=>daylight(invalid),RangeError);
});

for(const [tier,rim,glint] of [
  ['ansi16',11,15],['indexed256',229,231],['truecolor',0x1fff090,0x1e5ffff],['graphics',0xff92,0xe7ff],
]) {
  test(tier+' changes skies and ground while keeping the crystal, reticle and camera stable',()=>{
    const w=createWorld(), p=createPlayer(w);
    const view=createVoxelViewport({tier,width:160,height:90});
    const original=structuredClone(view.render(w,p));
    const [dawn,day,dusk,night]=[30,120,330,480].map(t=>structuredClone(view.render(w,p,daylight(t))));
    const colors=f=>f.pixels??f.fg;
    assert.notDeepEqual(dawn,dusk);
    const cut=colors(day).length/3;
    assert.notDeepEqual(colors(day).slice(0,cut),colors(night).slice(0,cut));
    assert.notDeepEqual(colors(day).slice(-cut),colors(night).slice(-cut));
    assert.deepEqual(view.render(w,p,daylight(1080)),night);
    assert.deepEqual(view.render(w,p),original);
    assert.deepEqual(p,createPlayer(w));
    assert.deepEqual([...w.changes()],[]);
    for(const f of [dawn,day,dusk,night]) {
      assert.ok(colors(f).includes(rim));
      assert.ok(colors(f).includes(glint));
      if(tier==='ansi16') {
        assert.equal(decodeCP437(encodeCP437(f.ch.join(''))),f.ch.join(''));
        assert.ok(f.fg.every(v=>v>=0 && v<=15) && f.bg.every(v=>v>=0 && v<=7));
        assert.ok(new Set(f.fg).size>=10);
      } else if(tier==='indexed256') assert.ok([...f.fg,...f.bg].every(v=>v>=0 && v<=255));
      else if(tier==='truecolor') {
        const rgb=v=>v>=0x1000000 && v<=0x1ffffff;
        assert.ok(f.fg.every(rgb));
        assert.ok(f.bg.every((v,i)=>rgb(v) || (v===0 && f.ch[i]==='█')));
      }
    }
  });
}

test('the moon and stars are anchored in world directions',()=>{
  const w=createWorld(), p=createPlayer(w);
  const view=createVoxelViewport({tier:'graphics',width:100,height:60});
  // Look from above the build ceiling. The moon is due north at midnight.
  p.y=49;
  p.pitch=Math.asin(.24);
  const frame=view.render(w,p,daylight(480));
  const moon=frame.pixels[30*100+50];
  assert.equal(moon,0xd7ff);
  assert.ok(frame.pixels.includes(0xffff));
  assert.notEqual(view.render(w,p,daylight(180)).pixels[30*100+50],moon);
  assert.notEqual(view.render(w,p,daylight(420)).pixels[30*100+50],moon);
  p.yaw=Math.PI;
  assert.ok(!view.render(w,p,daylight(480)).pixels.includes(moon));
});

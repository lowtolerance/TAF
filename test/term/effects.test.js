import test from 'node:test';
import assert from 'node:assert/strict';
import {effectCells,effectPacket,effectPlayer} from '@lowtolerance/taf/term/effects';
import {negotiateMedia} from '@lowtolerance/taf/term/media';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';

const spec={kind:'burst',x:0,y:0};
const options={granted:true,consent:true,effects:true};

test('bounded local and server samples agree, clip and clear on replacement, resize or reduced motion',()=>{
  let cols=80,reduced=false,frame,draw;
  const clock={requestAnimationFrame(fn){frame=fn;return 0;},cancelAnimationFrame(){frame=undefined;}};
  const player=effectPlayer({clock,size:()=>({cols,rows:25}),reduced:()=>reduced,paint:c=>{draw=c;}});
  for(const kind of ['ring','burst']) {
    const p=effectPacket({...spec,kind,radius:12},80,25);
    const wire=JSON.stringify(p);
    assert.ok(player.receive(wire));
    for(const time of [0,150,300,590]) {
      frame(time);
      assert.deepEqual(draw,effectCells(p,time));
      assert.ok(draw.length<=108 && draw.every(c=>c.x>=0 && c.y>=0));
    }
    const stale=frame;
    assert.ok(player.receive(wire));
    frame(700);
    stale(720);
    assert.equal(draw.length,1);
    frame(1300);
    assert.deepEqual(draw,[]);
    player.receive(wire);
    cols=60; frame(1500); cols=80;
    assert.deepEqual(draw,[]);
    reduced=true;
    assert.equal(player.receive(wire),false);
    reduced=false;
    for (const bad of ['{','x'.repeat(161),JSON.stringify({...p,kind:'script'}),JSON.stringify({...p,ms:9999})])
      assert.equal(player.receive(bad),false);
  }
  player.clear();
  for (const patch of [{x:-1},{x:80},{radius:13},{ms:0},{y:NaN}])
    assert.throws(()=>effectPacket({...spec,...patch},80,25),RangeError);
});

test('traditional sessions sample from their own draw loop; no protocol bytes or extra timers',async t=>{
  for(const profile of ['ansi','modern','web']) {
    const transport=new MemoryTransport({caps:makeCaps(profile)});
    const s=new TerminalSession(transport);
    t.after(()=>s.close());
    const m=await negotiateMedia(s,options);
    const fx=m.effect(spec);
    assert.equal(fx.route,'server');
    assert.equal(fx.sample(0)[0].ch,'*');
    assert.deepEqual(transport.take(),[]);
    transport.resize(90,30);
    assert.deepEqual(fx.sample(10),[]);
    m.dispose();
    assert.equal(m.effect(spec).route,'static');
  }
});

test('motion, grant, bandwidth and plain mode restrictions yield a static scene',async t=>{
  for(const opts of [{plain:true},{linkBytesPerSecond:128},{granted:false},{consent:false},{effects:false},{reducedMotion:true}]) {
    const transport=new MemoryTransport();
    const s=new TerminalSession(transport,opts);
    t.after(()=>s.close());
    const m=await negotiateMedia(s,{...options,...opts});
    assert.equal(m.effect(spec).route,'static');
    assert.deepEqual(transport.take(),[]);
  }
});

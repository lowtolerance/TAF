import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld} from '@lowtolerance/taf/physics';

for (const dimensions of [2,3]) {
  const v = (x=0,y=0,z=0) => [x,y,z].slice(0,dimensions);
  const rotation = angle => dimensions===2 ? angle : [0,0,Math.sin(angle/2),Math.cos(angle/2)];
  async function scene(t,options={}) {
    const w = await createPhysicsWorld({dimensions,...options});
    t.after(()=>w.free());
    const box = (x,y,width,height,angle=0) => w.box({type:'fixed',position:v(x,y),
      size:v(width,height,5),rotation:rotation(angle)});
    const hero = options => w.character({position:v(0,.91),...options});
    return {w,box,hero};
  }

  test(dimensions+'D character has bounded one-tick movement and rejects malformed input', async t=>{
    const {w,hero} = await scene(t,{gravity:v(),tickRate:40});
    for (const options of [{size:v(1,-1,1)}, {speed:NaN}, {jumpSpeed:-1}, {position:[0]},
      {maxSlope:Math.PI/2}, {stepHeight:-1}]) assert.throws(()=>hero(options));
    assert.equal(w.bodies.length,0);
    const runner=hero();
    assert.throws(()=>runner.move([1]));
    assert.throws(()=>runner.move(v(NaN)));
    assert.throws(()=>runner.move(v(),1));
    runner.move(v(2,10,2),true);
    w.step();
    const [x,y,z=0]=runner.body.position;
    assert.ok(Math.abs(Math.hypot(x,z)-.1)<1e-5);
    assert.ok(Math.abs(y-.91)<1e-5 && !runner.grounded);
    w.step();
    assert.deepEqual(runner.body.position,v(x,y,z));
    w.removeBody(runner.body);
    assert.throws(()=>runner.move(v()));
    assert.throws(()=>runner.support);
    w.step();
    const late=hero();
    w.free();
    assert.throws(()=>late.grounded);
  });

  test(dimensions+'D first-tick jump, ceiling contact and no midair jump', async t=>{
    const {w,box,hero}=await scene(t);
    const ground=box(0,-.5,10,1);
    box(0,2.7,10,.4);
    const runner=hero();
    runner.move(v(),true);
    w.step();
    assert.ok(runner.body.position[1]>.98 && !runner.grounded);
    let peak=0;
    for(let i=0;i<31;i++){
      if(i===14) runner.move(v(),true);
      w.step();
      peak=Math.max(peak,runner.body.position[1]);
    }
    assert.ok(peak>1.5 && peak<1.61);
    assert.ok(runner.grounded);
    assert.equal(runner.support,ground);
    w.removeBody(ground);
    assert.equal(runner.support,null);
    runner.move(v(),true);
    w.step();
    assert.ok(runner.body.velocity[1]<0);
  });

  test(dimensions+'D stairs require a low enough tread and overhead clearance',async t=>{
    for(const [rise,ceiling] of [[.3,false],[.45,false],[.3,true]]) {
      const {w,box,hero}=await scene(t);
      box(0,-.5,20,1);
      for(let i=0;i<4;i++) box(i+1.5,rise*(i+1)/2,1,rise*(i+1));
      if(ceiling) box(1.5,2.2,2,.4);
      const runner=hero({stepHeight:.35});
      for(let i=0;i<76;i++){runner.move(v(1));w.step();}
      const [x,y]=runner.body.position;
      if(ceiling||rise>.35) assert.ok(x<.71 && y<.94);
      else assert.ok(x>3.8 && y>2.09);
      assert.ok(runner.grounded);
    }
  });

  test(dimensions+'D ramps honor the climb angle',async t=>{
    for(const angle of [.24,.9]){
      const {w,box,hero}=await scene(t);
      box(0,-.5,20,1);
      box(1+3*Math.cos(angle),3*Math.sin(angle)-.25,6,.4,angle);
      const runner=hero({maxSlope:.7});
      for(let i=0;i<90;i++){runner.move(v(1));w.step();}
      const [x,y]=runner.body.position;
      if(angle>.7) assert.ok(x<.8 && y<1);
      else assert.ok(x>4 && y>1.8);
      assert.ok(runner.grounded);
    }
  });

  test(dimensions+'D moving platforms carry once in all directions and respect side walls',async t=>{
    const {w,box,hero}=await scene(t);
    const lift=w.box({position:v(0,-.5),type:'kinematic',size:v(6,1,6)});
    const runner=hero();
    for(const velocity of [v(1,-1,-1),v(-1,1,1),v(1,0)]) {
      lift.setVelocity(velocity);
      for(let i=0;i<60;i++){
        w.step();
        assert.equal(runner.support,lift);
        const position=lift.position;
        runner.body.position.forEach((p,k)=>{
          assert.ok(Math.abs(p-position[k]-(k===1?1.41:0))<.02);
        });
      }
    }
    box(2.5,2,1,4);
    for(let i=0;i<70;i++) w.step();
    assert.ok(runner.body.position[0]<1.71 && lift.position[0]>2);
  });
}

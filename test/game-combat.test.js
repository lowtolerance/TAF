import test from 'node:test';
import assert from 'node:assert/strict';
import {applyDamage,hitboxesOverlap,stepProjectile} from '@lowtolerance/taf/game/combat';

const box=(x,y,w=1,h=1)=>({x,y,w,h});
const shot=(vx,vy=0,ttl=2)=>({...box(0,0),vx,vy,ttl});
const wall=(id,x,y=0)=>({id,...box(x,y)});

test('armor blocks flat damage, pierce bypasses protection and overkill does not inflate credit',()=>{
  const target=Object.freeze({hp:6,armor:4});
  assert.deepEqual(applyDamage(target,3),{hp:6,blocked:3,dealt:0,defeated:false});
  assert.deepEqual(applyDamage(target,7,2),{hp:1,blocked:2,dealt:5,defeated:false});
  assert.deepEqual(applyDamage(target,15,8),{hp:0,blocked:0,dealt:6,defeated:true});
  assert.deepEqual(applyDamage({hp:0},1),{hp:0,blocked:0,dealt:0,defeated:true});
  assert.equal(applyDamage({hp:8},0).hp,8);
  assert.ok(Object.isFrozen(applyDamage(target,7)));
  assert.equal(applyDamage({hp:Number.MAX_SAFE_INTEGER},Number.MAX_SAFE_INTEGER).hp,0);
  for (const bad of [-1,1.2,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,null]) {
    assert.throws(()=>applyDamage({hp:bad},1));
    assert.throws(()=>applyDamage({hp:1,armor:bad},1));
    assert.throws(()=>applyDamage(target,bad));
    assert.throws(()=>applyDamage(target,1,bad));
  }
});

test('static boxes have positive area and edge contact is symmetric',()=>{
  const a=box(-3,-2,3,2);
  for (const [b,want] of [[box(-1,-1),true],[box(-.25,-.75),true],[box(0,-1),false],
    [box(-2,0),false],[box(-4,-2),false],[box(-8,-8,9,9),true]]) {
    assert.equal(hitboxesOverlap(a,b),want);
    assert.equal(hitboxesOverlap(b,a),want);
  }
  for (const b of [null,box(0,0,0),box(0,0,1,-1),box(Infinity,0),box(0,0,NaN),
    box(Number.MAX_VALUE,0,Number.MAX_VALUE),box(2**55,0,1)]) assert.throws(()=>hitboxesOverlap(a,b));
});

test('high-speed projectiles hit the nearest target before expiry independent of insertion order',()=>{
  const p=Object.freeze(shot(40,0,1)),targets=[wall('far',20),wall('near',4),wall('past',45)];
  const impact={hit:'near',time:3/40,x:3,y:0,projectile:null};
  assert.deepEqual(stepProjectile(p,targets),impact);
  assert.deepEqual(stepProjectile(p,targets.reverse()),impact);
  assert.deepEqual(stepProjectile(shot(-40),[wall('near',-4)]),{...impact,x:-3});
  assert.deepEqual(stepProjectile(shot(0,40),[wall('near',0,4)]),{...impact,x:0,y:3});
  assert.deepEqual(stepProjectile(shot(0,-40),[wall('near',0,-4)]),{...impact,x:0,y:-3});
  assert.equal(stepProjectile(p,[wall(9,41),wall(5,41),wall('a',41)]).hit,5);
  assert.equal(stepProjectile(p,[wall('b',41),wall('a',41)]).hit,'a');
  assert.equal(stepProjectile(p,[wall('late',42)]).hit,null);
});

test('the sweep rejects a corner graze, a slide and a retreat, while including entry and initial overlap',()=>{
  assert.equal(stepProjectile(shot(4,4),[wall(1,2,0)]).hit,null);
  assert.equal(stepProjectile(shot(4),[wall(1,3,1)]).hit,null);
  assert.equal(stepProjectile(shot(-1),[wall(1,1)]).hit,null);
  assert.equal(stepProjectile(shot(0),[wall(1,1)]).hit,null);
  assert.equal(stepProjectile(shot(1),[wall(1,1)]).time,0);
  assert.equal(stepProjectile(shot(0),[wall(1,.5)]).hit,1);
  assert.equal(stepProjectile(shot(4,4),[wall(1,2,2)]).time,.25);
  assert.deepEqual(stepProjectile(shot(4,4),[wall(1,5,5)]),{hit:1,time:1,x:4,y:4,projectile:null});
});

test('a surviving projectile resumes from plain data and advances exactly ttl ticks',()=>{
  const p=shot(1,-.5,2);
  const first=stepProjectile(p,[]);
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.projectile));
  assert.deepEqual(first,{time:1,hit:null,x:1,y:-.5,projectile:{...p,x:1,y:-.5,ttl:1}});
  assert.deepEqual(stepProjectile(JSON.parse(JSON.stringify(first.projectile)),[]),
    {time:1,hit:null,x:2,y:-1,projectile:null});
  assert.equal(p.ttl,2);
});

test('all directions agree with an independent unit-grid sweep over 9,801 flights',()=>{
  // With integer coordinates and velocities up to four, every edge crossing
  // lies on a twelfth of a tick. Sample inside each open interval, including
  // the one immediately after the endpoint for an incoming contact at t=1.
  for (let vx=-4;vx<=4;vx++) for (let vy=-4;vy<=4;vy++) {
    for (let x=-5;x<=5;x++) for (let y=-5;y<=5;y++) {
      const flight=stepProjectile(shot(vx,vy),[wall(7,x,y)]);
      let first=null;
      for (let i=0;i<=12;i++) {
        const dx=(i+.5)*vx/12,dy=(i+.5)*vy/12;
        if (dx<x+1 && dx+1>x && dy<y+1 && dy+1>y) {
          first=i/12;
          break;
        }
      }
      assert.equal(flight.hit,first===null?null:7);
      assert.equal(flight.time,first??1);
    }
  }
});

test('invalid or ambiguous projectile records throw before a hit can be committed',()=>{
  const p=shot(2);
  for (const bad of [{ttl:0},{ttl:1.5},{vx:NaN},{vy:Infinity},{h:-1}])
    assert.throws(()=>stepProjectile({...p,...bad},[]));
  for (const input of [{},[wall(0,2)],[wall('',2)],[wall(1,2),wall(1,4)],Array(2),[wall(3,0),null]])
    assert.throws(()=>stepProjectile(p,input));
  let touched=false;
  const target={...box(1,1),get id(){touched=true;return 'secret';}};
  assert.throws(()=>stepProjectile(p,[target]));
  assert.equal(touched,false);
});

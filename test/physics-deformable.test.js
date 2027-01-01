import test from 'node:test';
import assert from 'node:assert/strict';
import {createPhysicsWorld,createDeformable} from '@lowtolerance/taf/physics';

function step(world,count) {
  for (let i=0;i<count;i++) world.step();
}
function near(actual,expected,tolerance=.001) {
  assert.ok(Math.abs(actual-expected)<tolerance,actual+' expected near '+expected);
}
const distance=(a,b)=>Math.hypot(...a.position.map((x,i)=>x-b.position[i]));
const center=nodes=>nodes.reduce((x,node)=>x+node.position[0],0)/nodes.length;

// An independent area/volume measurement. Use the same triangulation for
// the control with bulk stiffness disabled, regardless of cell winding.
function contents(points,cells) {
  let total=0;
  for (const [a,b,c,d] of cells) {
    const edge=i=>points[i].map((x,k)=>x-points[a][k]);
    const [x,y,z]=edge(b),[u,v,w]=edge(c);
    if (d===undefined) total+=Math.abs(x*v-y*u)/2;
    else {
      const [l,m,n]=edge(d);
      total+=Math.abs(x*(v*n-w*m)-y*(u*n-w*l)+z*(u*m-v*l))/6;
    }
  }
  return total;
}

for (const dimensions of [2,3]) {
  const v=(x=0,y=0,z=0)=>[x,y,z].slice(0,dimensions);
  const unit={position:v(),size:v(1,1,1),resolution:v(2,2,2)};
  const sheet={position:v(),size:v(3,2),resolution:v(4,3,1)};
  async function setup(t,options={}) {
    const world=await createPhysicsWorld({dimensions,gravity:v(),...options});
    t.after(()=>world.free());
    return world;
  }

  test(dimensions+'D rectangular lattice links neighbours, shares mass and conserves momentum',async t=>{
    const world=await setup(t);
    const shape=createDeformable(world,{position:v(),size:v(3,4,3),resolution:v(4,3,2),
      mass:3,layer:4,mask:5,material:'wood'});
    const {nodes}=shape, state=shape.snapshot();
    assert.equal(nodes.length,dimensions===2?12:24);
    assert.equal(state.kind,'mesh');
    assert.deepEqual(state.nodes,nodes.map(b=>b.id));
    near(nodes.reduce((s,node)=>s+node.mass,0),3);
    assert.ok(nodes.every(node=>node.ccd && node.layer===4 && node.mask===5 && node.material==='wood'));
    const byId=new Map(nodes.map(node=>[node.id,node]));
    const neighbours=new Set();
    for (const [a,b,length] of state.links) {
      const i=byId.get(a),j=byId.get(b);
      near(distance(i,j),length);
      assert.ok(i.position.every((x,k)=>Math.abs(x-j.position[k])<=[1,2,3][k]));
      neighbours.add(Math.min(a,b)+'/'+Math.max(a,b));
    }
    // One plane contains 9 + 8 axial and 12 shear links. Across two
    // planes, each axis contributes n aligned and 2(n-1) adjacent pairs.
    assert.equal(neighbours.size,dimensions===2 ? 29 : 2*29+10*7);
    assert.equal(state.links.length,neighbours.size);
    shape.applyImpulse(v(3));
    nodes[0].applyImpulse(v(-.15));
    step(world,60);
    near(center(nodes),.95);
    near(nodes.reduce((s,b)=>s+b.velocity[0]*b.mass,0),2.85);
    assert.deepEqual(shape.snapshot(),state);
  });

  test(dimensions+'D cloth, curtain, flag, net and rope hold only their prescribed anchors',async t=>{
    const world=await setup(t,{gravity:v(0,-9.81)});
    for (const [kind,pins] of [['cloth',[8,11]],['curtain',[8,9,10,11]],['flag',[0,4,8]],
        ['net',[0,3,8,11]],['rope',[0]]]) {
      const geometry=kind==='rope'?{position:v(),size:v(4),resolution:v(5,1,1)}:sheet;
      const shape=createDeformable(world,{...geometry,kind,...(kind==='cloth'?{pinned:pins}:{})});
      const {nodes}=shape, before=nodes.map(b=>b.position);
      assert.deepEqual(nodes.flatMap((n,i)=>n.type==='fixed'?[i]:[]),pins);
      near(nodes.filter(b=>b.type==='dynamic').reduce((s,b)=>s+b.mass,0),1);
      shape.applyImpulse(v(0,-1));
      step(world,12);
      for (const i of pins) assert.deepEqual(nodes[i].position,before[i]);
      assert.ok(nodes.some((b,i)=>!pins.includes(i) && b.position[1]<before[i][1]-.001),kind);
      assert.equal(shape.groups().length,1);
      shape.free();
      assert.deepEqual(world.bodies,[]);
    }
  });

  test(dimensions+'D jelly, rubber and flesh resist compression under sustained pressure',async t=>{
    const world=await setup(t);
    const template=createDeformable(world,{...unit,kind:'jelly'});
    const {cells,nodes}=template.snapshot();
    const simplices=cells.map(ids=>ids.map(id=>nodes.indexOf(id)));
    assert.equal(simplices.length,dimensions===2?2:6);
    template.free();
    for (const kind of ['jelly','rubber','flesh']) {
      function squeeze(options) {
        const mesh=createDeformable(world,{...unit,mass:8,kind,...options});
        const volume=()=>contents(mesh.nodes.map(n=>n.position),simplices);
        near(volume(),1);
        const pressure=kind==='rubber'?16:4;
        for (let i=0;i<60;i++) {
          for (const node of mesh.nodes) node.applyForce(node.position.map(x=>-2*x*pressure));
          world.step();
        }
        const compressed=volume();
        step(world,120);
        near(volume(),1,.005);
        mesh.free();
        return compressed;
      }
      const plain=squeeze({bulk:0}), preserved=squeeze({});
      assert.ok(plain<.98,kind+' control volume '+plain);
      assert.ok(Math.abs(1-preserved)<(1-plain)*.4,kind+' volume '+preserved+' vs '+plain);
    }
  });

  test(dimensions+'D inward forces compress a stiff mesh on the first step and drain exactly once',async t=>{
    const forced=await setup(t), kicked=await setup(t);
    const shape=createDeformable(forced,{...unit,kind:'metal'});
    const control=createDeformable(kicked,{...unit,kind:'metal'});
    for (const [i,node] of shape.nodes.entries()) {
      const push=-Math.sign(node.position[0])*30;
      node.applyForce(v(push));
      node.applyForce(v(0,7.5));
      control.nodes[i].applyImpulse(v(push/forced.tickRate,7.5/forced.tickRate));
    }
    const expected=shape.nodes.length*7.5/forced.tickRate;
    for (let tick=1;tick<=5;tick++) {
      forced.step();
      kicked.step();
      for (const [i,node] of shape.nodes.entries()) {
        if (tick===1) assert.ok(Math.abs(node.position[0])<.499);
        for (const [k,x] of node.position.entries()) near(x,control.nodes[i].position[k],1e-5);
      }
      near(shape.nodes.reduce((sum,b)=>sum+b.mass*b.velocity[1],0),expected,1e-5);
    }
  });

  test(dimensions+'D a light rope under gravity stretches downward and rests at its static extension',async t=>{
    for (const tickRate of [30,60,120]) {
      const world=await setup(t,{tickRate,gravity:v(0,-9.81)});
      const mass=.1, stiffness=2400;
      const rope=createDeformable(world,{kind:'rope',position:v(),size:v(0,1),resolution:v(1,2,1),
        pinned:[1],mass,stiffness,damping:0});
      const [end,pin]=rope.nodes;
      world.step();
      assert.ok(end.position[1]<-.5,'First step at '+tickRate+' Hz');
      step(world,tickRate-1);
      near(distance(end,pin),1+mass*9.81/stiffness,.00001);
      near(end.velocity[1],0,.0001);
      world.setGravity(v());
      step(world,tickRate);
      near(distance(end,pin),1,.00001);
    }
  });

  test(dimensions+'D plastic yielding leaves a dent after unloading while elastic links recover',async t=>{
    const world=await setup(t);
    for (const kind of ['mesh','metal']) {
      const mesh=createDeformable(world,{...unit,mass:8,kind,stiffness:1800,damping:8,plasticLimit:.3});
      const original=mesh.snapshot();
      const directions=mesh.nodes.map(b=>-Math.sign(b.position[0]));
      const width=()=>distance(mesh.nodes[0],mesh.nodes[1]);
      function press(force,ticks) {
        for (let i=0;i<ticks;i++) {
          mesh.nodes.forEach((b,j)=>b.applyForce(v(directions[j]*force)));
          world.step();
        }
      }
      press(1,12);
      assert.deepEqual(mesh.snapshot(),original);
      press(200,12);
      assert.ok(width()<.98);
      step(world,120);
      if (kind==='metal') {
        const dent=mesh.snapshot();
        assert.ok(width()<.98,'residual width '+width());
        assert.ok(dent.links.some(([,,length],i)=>length<original.links[i][2]*.98));
        for (const [i,[,,length]] of dent.links.entries())
          assert.ok(Math.abs(length/original.links[i][2]-1)<=.300001);
      } else {
        near(width(),1);
        assert.deepEqual(mesh.snapshot(),original);
      }
      mesh.free();
    }
  });

  test(dimensions+'D a cut releases bend, shear and volume constraints across the plane',async t=>{
    const world=await setup(t);
    for (const kind of ['cloth','jelly']) {
      const mesh=createDeformable(world,{kind,...(kind==='cloth'?sheet:
        {position:v(),size:v(3,2,1),resolution:v(4,3,2)})});
      const before=mesh.snapshot();
      const removed=mesh.cut(0,0);
      assert.ok(removed>0);
      assert.equal(mesh.cut(0,0),0);
      const after=mesh.snapshot();
      assert.equal(after.links.length,before.links.length-removed);
      if (kind==='jelly') {
        assert.ok(after.cells.length>0);
        assert.equal(after.cells.length*3,before.cells.length*2);
      }
      const groups=mesh.groups().slice().sort((a,b)=>center(a)-center(b));
      assert.equal(groups.length,2);
      const [left,right]=groups;
      const ids=new Set(left.map(b=>b.id));
      assert.ok(after.links.every(([a,b])=>ids.has(a)===ids.has(b)));
      assert.ok(after.cells.every(cell=>cell.every(i=>ids.has(i)===ids.has(cell[0]))));
      const start=center(left), fixed=right.map(node=>node.position);
      for (const node of left) node.setVelocity(v(-2));
      step(world,30);
      near(center(left),start-1);
      right.forEach((node,i)=>near(Math.hypot(...node.position.map((x,k)=>x-fixed[i][k])),0));
      mesh.free();
    }
  });

  test(dimensions+'D tensile loading breaks a rope and releases its far end',async t=>{
    const world=await setup(t);
    const rope=createDeformable(world,{position:v(),size:v(1),resolution:v(2,1,1),
      kind:'rope',stiffness:60,tearStrain:.15});
    const [pin,end]=rope.nodes;
    for (let i=0;i<20;i++) {
      end.applyForce(v(1));
      world.step();
    }
    assert.equal(rope.groups().length,1);
    for (let i=0;i<30 && rope.groups().length===1;i++) {
      end.applyForce(v(50));
      world.step();
    }
    assert.equal(rope.groups().length,2);
    assert.deepEqual(rope.snapshot().links,[]);
    assert.deepEqual(pin.position,v(-.5));
    const speed=end.velocity[0];
    assert.ok(speed>0);
    step(world,10);
    near(end.velocity[0],speed);
  });

  test(dimensions+'D retiring a node removes every incident link and cell without leaking handles',async t=>{
    const world=await setup(t);
    const mesh=createDeformable(world,{...unit,kind:'jelly'});
    const other=world.ball({position:v(4),radius:.1});
    const [a,b]=mesh.nodes;
    world.rope(a,other,{length:8});
    world.removeBody(a);
    world.step();
    const [state]=world.snapshot().deformables;
    assert.ok(!state.nodes.includes(a.id));
    assert.ok(state.links.every(([u,w])=>u!==a.id && w!==a.id));
    assert.ok(state.cells.every(cell=>!cell.includes(a.id)));
    assert.ok(!mesh.groups().flat().includes(a));
    assert.deepEqual(world.joints,[]);
    mesh.applyImpulse(v(.1));
    step(world,2);
    assert.ok(b.position.every(Number.isFinite));
    mesh.free();
    mesh.free();
    assert.deepEqual(world.deformables,[]);
    assert.deepEqual(world.bodies,[other]);
    const next=createDeformable(world,unit);
    for (const n of next.nodes) world.removeBody(n);
    assert.deepEqual(world.deformables,[]);
    assert.equal(world.snapshot().deformables,undefined);
    world.free();
    next.free();
    assert.throws(()=>createDeformable(world,unit));
  });

  test(dimensions+'D invalid grids, presets, solver inputs and cuts fail atomically',async t=>{
    const world=await setup(t);
    for (const invalid of [{kind:'toString'},{kind:'rope'},{kind:'jelly',size:v(1),resolution:v(2,1,1)},{position:[]},
      {position:v(1e25)},{size:v(-1,1,1)},{size:v(0,1,1)},{resolution:v(2.5,2,2)},
      {resolution:v(514,2,2)},{pinned:[1,1]},{pinned:[1<<dimensions]},{pinned:[-1]},
      {pinned:Array.from({length:1<<dimensions},(_,i)=>i)},{iterations:25},{iterations:1.5},
      {bulk:-1},{bend:NaN},{velocity:v(Infinity)},{mask:-1},{layer:0},{radius:.501},
      {mass:0},{damping:-1},{creep:0},{yieldStrain:0},{plasticLimit:1},{tearStrain:-1},
      {stiffness:0},{material:'velvet'}]) {
      assert.throws(()=>createDeformable(world,{...unit,...invalid}),JSON.stringify(invalid));
      assert.deepEqual(world.bodies,[]);
      assert.deepEqual(world.deformables,[]);
    }
    const mesh=createDeformable(world,unit);
    const original=mesh.snapshot();
    for (const pair of [[-.5,0],[-1,0],[dimensions,0],[0,NaN],[0,Infinity]]) {
      assert.throws(()=>mesh.cut(...pair));
      assert.deepEqual(mesh.snapshot(),original);
    }
    assert.throws(()=>mesh.applyImpulse(v(NaN)));
    assert.ok(mesh.nodes.every(b=>b.velocity.every(x=>x===0)));
  });
}

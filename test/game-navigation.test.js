import test from 'node:test';
import assert from 'node:assert/strict';
import {createNavGrid,createNavMesh} from '@lowtolerance/taf/game';

const p=(x,y)=>({x,y});
const v=(x,y,z)=>({x,y,z});

test('weighted A* takes a stable detour, observes edits and distinguishes search limits',()=>{
  const grid=createNavGrid({width:3,height:3,cost:(x,y)=>x===1 && y===1 ? 8 : 1});
  const start=p(0,1), goal=p(2,1);
  assert.deepEqual(grid.path(start,goal),{status:'found',cost:4,visited:5,
    points:[start,p(0,0),p(1,0),p(2,0),goal]});
  assert.deepEqual(grid.path(start,goal,{maxVisited:4}),
    {status:'budget',cost:null,visited:4,points:[]});
  grid.setCost(1,1,1);
  assert.deepEqual(grid.path(start,goal).points,[start,p(1,1),goal]);
  assert.deepEqual(grid.path(goal,goal),{status:'found',cost:0,visited:1,points:[goal]});
  for (let y=0;y<3;y++) grid.setCost(1,y,0);
  assert.equal(grid.path(start,goal).status,'unreachable');
  assert.equal(grid.path(p(1,1),goal).visited,0);
  assert.equal(grid.path(goal,p(1,1)).visited,0);
});

test('diagonal movement checks both corner cells, borders and one-column maps',()=>{
  const grid=createNavGrid({width:2,height:2,diagonal:true});
  const cost=()=>grid.path(p(0,0),p(1,1)).cost;
  assert.equal(cost(),1.4);
  grid.setCost(0,1,0);
  assert.equal(cost(),2);
  grid.setCost(1,0,0);
  assert.equal(cost(),null);
  grid.setCost(0,1,1);
  assert.equal(cost(),2);
  const column=createNavGrid({width:1,height:4,diagonal:true});
  assert.deepEqual(column.path(p(0,0),p(0,3)).points,[p(0,0),p(0,1),p(0,2),p(0,3)]);
});

test('flow fields weight the destination, publish only settled cells and invalidate on changes',()=>{
  const grid=createNavGrid({width:4,height:1,cost:x=>x+1});
  const goal=p(3,0), field=grid.flow(goal,{maxVisited:2});
  assert.equal(field.visited,2);
  assert.equal(field.complete,false);
  assert.equal(field.distance(goal),0);
  assert.equal(field.next(goal),null);
  assert.equal(field.distance(p(2,0)),4);
  assert.deepEqual(field.next(p(2,0)),goal);
  assert.equal(field.distance(p(1,0)),Infinity);
  assert.equal(field.next(p(1,0)),null);
  const all=grid.flow(goal);
  assert.equal(all.complete,true);
  assert.equal(all.distance(p(0,0)),9);
  grid.setCost(1,0,2);
  assert.equal(all.stale,false);
  grid.setCost(1,0,0);
  assert.equal(grid.revision,1);
  assert.equal(all.stale,true);
  assert.throws(()=>field.next(goal),/Stale/);
  assert.throws(()=>all.distance(goal),/Stale/);
  assert.equal(grid.flow(goal).distance(p(0,0)),Infinity);
  assert.equal(grid.flow(p(1,0)).visited,0);
});

test('reverse flow and individual paths agree across varied terrain for a crowd',()=>{
  const grid=createNavGrid({width:15,height:11,diagonal:true,
    cost:(x,y)=>(x*37+y*11+13)%7});
  const goal=p(0,0), field=grid.flow(goal);
  for (let y=0;y<grid.height;y++) for (let x=0;x<grid.width;x++) {
    const start=p(x,y), route=grid.path(start,goal);
    assert.equal(field.distance(start),route.cost ?? Infinity);
    if (route.status!=='found') continue;
    let at=start, tenths=0;
    while (field.distance(at)>0) {
      const next=field.next(at);
      assert.ok(next && field.distance(next)<field.distance(at));
      tenths+=grid.cost(next.x,next.y)*(next.x!==at.x && next.y!==at.y?14:10);
      at=next;
    }
    assert.deepEqual(at,goal);
    assert.equal(tenths/10,route.cost);
  }
});

test('3D routing crosses portals on the walkable surface across a change in slope',()=>{
  const vertices=[v(0,0,0),v(2,0,0),v(0,0,2),v(2,2,2),v(4,2,0)];
  const triangles=[[0,1,2],[2,1,3],[1,3,4]];
  const mesh=createNavMesh({vertices,triangles});
  const a=v(.25,0,.25), b=v(1.75,1.5,1.75), c=v(2.5,1,.5);
  vertices[1].y=42;
  triangles[1][0]=4;
  assert.equal(mesh.locate(a),0);
  assert.equal(mesh.locate(b),1);
  assert.equal(mesh.locate(c),2);
  assert.equal(mesh.locate(v(.25,1,.25)),null);
  assert.equal(mesh.locate(v(1,0,1)),0);
  const route=mesh.path(a,b);
  assert.deepEqual(route.points,[a,v(1,0,1),b]);
  assert.deepEqual(route.triangles,[0,1]);
  assert.ok(Math.abs(route.cost-(Math.sqrt(1.125)+Math.sqrt(3.375)))<1e-10);
  assert.deepEqual(mesh.path(c,a).triangles,[2,1,0]);
  assert.equal(mesh.path(a,c,{maxVisited:2}).status,'budget');
  mesh.setBlocked(1,true);
  assert.equal(mesh.locate(b),null);
  assert.equal(mesh.path(a,c).status,'unreachable');
  assert.equal(mesh.path(a,b).status,'unreachable');
  mesh.setBlocked(1,false);
  assert.equal(mesh.revision,2);
  assert.deepEqual(mesh.path(a,c).triangles,[0,1,2]);
});

test('overlapping 3D floors remain separate and a planar crossing can leave the edge midpoint',()=>{
  const mesh=createNavMesh({vertices:[v(0,0,0),v(2,0,0),v(0,0,2),v(2,0,2),
    v(0,3,0),v(2,3,0),v(0,3,2)],triangles:[[0,1,2],[1,3,2],[4,5,6]]});
  const a=v(.25,0,.5), b=v(1.75,0,.5);
  const {points,cost}=mesh.path(a,b);
  assert.equal(points.length,3);
  assert.ok(Math.abs(points[1].x-1.5)<1e-10 && Math.abs(points[1].z-.5)<1e-10);
  assert.ok(Math.abs(cost-1.5)<1e-10);
  assert.deepEqual(mesh.path(a,v(.5,0,.5)).triangles,[0]);
  assert.equal(mesh.path(a,v(.25,3,.5)).status,'unreachable');
});

test('invalid dimensions, costs, topology and query values fail at the boundary',()=>{
  const size={width:2,height:2};
  for (const opts of [{width:0},{height:262144},{cost:()=>.5},{cost:()=>65536},{diagonal:1}])
    assert.throws(()=>createNavGrid({...size,...opts}));
  const grid=createNavGrid(size);
  assert.throws(()=>grid.cost(2,0));
  assert.throws(()=>grid.setCost(1,0,-1));
  assert.throws(()=>grid.flow(p(1,1),{maxVisited:0}));
  assert.throws(()=>grid.path(p(0,1),p(0,-1)));
  const vertices=[v(0,0,0),v(1,0,0),v(2,0,0),v(0,1,0),v(0,0,1),v(0,-1,0)];
  for (const triangles of [[[0,1,2]],[[0,1,6]],[[0,1,3],[3,1,0]],
    [[0,1,3],[0,1,4],[0,1,5]]]) assert.throws(()=>createNavMesh({vertices,triangles}));
  const mesh=createNavMesh({vertices,triangles:[[0,1,3]]});
  assert.throws(()=>mesh.locate(v(0,0,Infinity)));
  assert.throws(()=>mesh.setBlocked(1,false));
});

test('large mesh extents do not inflate the accepted distance beyond an edge',()=>{
  const mesh=createNavMesh({vertices:[v(0,0,0),v(1e9,0,0),v(0,0,1e9)],triangles:[[0,1,2]]});
  assert.equal(mesh.locate(v(-.5,0,20)),null);
  assert.equal(mesh.locate(v(0,0,20)),0);
  assert.equal(mesh.locate(v(5e8,0,5e8+.5)),null);
});

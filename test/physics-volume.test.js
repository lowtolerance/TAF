import test from 'node:test';
import assert from 'node:assert/strict';
import {measure,volumeConstraint} from '../src/physics/volume.js';

function near(actual,expected,epsilon=1e-10) {
  assert.ok(Math.abs(actual-expected)<epsilon,actual+' expected near '+expected);
}

for (const d of [2,3]) {
  const axis = () => Array.from({length:d+1},(_,i)=>
    Array.from({length:d},(_,k)=>i===k+1 ? 1 : 0));
  const cell = () => [[3.2,-1,4],[2,3.5,-2.3],[0,1,1.7],[1.2,3,2]]
    .slice(0,d+1).map(p=>p.slice(0,d));
  const unit = 1/(d===2 ? 2 : 6);
  const free = () => Array(d+1).fill(1);

  test(d+'D signed simplex projection agrees with finite differences at every vertex',()=>{
    near(measure(axis()),unit);
    const points=cell(), original=structuredClone(points), weights=free().map((_,i)=>i+.5);
    const value=measure(points), error=.27, alpha=.6, h=1e-5;
    let norm=0;
    const gradient=points.map((p,i)=>p.map((x,k)=>{
      p[k]=x+h;
      const plus=measure(points);
      p[k]=x-h;
      const slope=(plus-measure(points))/(2*h);
      p[k]=x;
      norm+=weights[i]*slope*slope;
      return slope;
    }));
    volumeConstraint(points,weights,value-error).solve(alpha);
    for(let k=0;k<d;k++){
      let drift=0;
      for(let i=0;i<=d;i++){
        const moved=points[i][k]-original[i][k];
        near(moved,-error*weights[i]*gradient[i][k]/(norm+alpha));
        drift+=moved/weights[i];
      }
      near(drift,0);
    }
  });

  test(d+'D signed orientation recovers through a pinned face in either winding',()=>{
    for(const sign of [1,-1]){
      const points=axis(), weights=free().fill(0,0,d);
      points[d][d-1]=sign;
      const start=structuredClone(points);
      const constraint=volumeConstraint(points,weights,measure(points));
      points[d][d-1]=-sign;
      near(measure(points),-sign*unit);
      constraint.solve(0);
      assert.deepEqual(points,start);
    }
  });

  test(d+'D XPBD retains multiplier through iterations and clears it on the next tick',()=>{
    const points=axis();
    const constraint=volumeConstraint(points,free().fill(0,0,d),unit);
    points[d][d-1]=.2;
    for(let i=0;i<10;i++) constraint.solve(unit**2);
    near(measure(points),unit*.6);
    constraint.reset();
    constraint.solve(unit**2);
    near(measure(points),unit*.8);
  });

  test(d+'D a compressed free cell regains its rest measure without moving the center',()=>{
    const points=cell(), rest=measure(points), solver=volumeConstraint(points,free(),rest);
    for(const p of points) p[1]*=.3;
    const sums=()=>points[0].map((_,k)=>points.reduce((s,p)=>s+p[k],0));
    const before=sums();
    for(let i=0;i<12;i++) solver.solve(0);
    near(measure(points),rest);
    sums().forEach((x,k)=>near(x,before[k]));
  });

  test(d+'D thin cells can contract across many rest lengths',()=>{
    const points=axis(), rest=unit*1e-6;
    volumeConstraint(points,free().fill(0,0,d),rest).solve(0);
    near(measure(points),rest);
  });

  test(d+'D fixed or singular cells remain finite and near-collapse corrections stay bounded',()=>{
    for(const pinned of [false,true]){
      const points=axis(), weights=free().fill(pinned ? 0 : 1);
      if(pinned) points[d][d-1]*=2;
      else for(const p of points) p.fill(0);
      const start=structuredClone(points), solver=volumeConstraint(points,weights,unit);
      for(const alpha of [0,.001]) solver.solve(alpha);
      assert.deepEqual(points,start);
    }
    const points=axis().map(p=>p.map(x=>x*1e-9));
    const solver=volumeConstraint(points,free(),unit);
    solver.solve(0);
    for(const p of points) assert.ok(Math.hypot(...p)<2.001);
    for(let i=0;i<12;i++) solver.solve(0);
    near(measure(points),unit);
  });
}

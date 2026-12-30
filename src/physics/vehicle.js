// The chassis is a real dynamic rigid body. Each tyre probes along chassis
// down, so roll and pitch change both the contact location and spring travel.
const add = (a,b,k=1) => a.map((x,i)=>x+k*b[i]);
const dot = (a,b) => a.reduce((sum,x,i)=>sum+x*b[i],0);
const cross = ([x,y,z],[u,v,w]) => [y*w-z*v,z*u-x*w,x*v-y*u];
const scale = (v,k) => v.map(x=>x*k);
const clip = (x,limit) => Math.max(-limit,Math.min(limit,x));
const frozen = Object.freeze;

function axes(body) {
  const r=body.rotation;
  if(typeof r==='number') {
    const c=Math.cos(r),s=Math.sin(r);
    return [[c,s],[-s,c]];
  }
  const [x,y,z,w]=r;
  return [
    [1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)],
    [2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)],
    [2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)],
  ];
}
export function vehicleSystem({api,world,R,dimensions,lookup,colliders,vector,tuple,
  tickRate,read,finite,positive,nonnegative,live}) {
  const fleet=new Map(), fresh=new Set(), depth=dimensions===3;
  function vehicle({position,rotation,velocity,size=[3.2,.65,1.65].slice(0,dimensions),mass=900,
    radius=.46,travel=.65,stiffness,damping,grip=1.25,acceleration=9,maxSpeed=23}={}) {
    live();
    const [length,height,width]=read(size,'size');
    const load=positive(mass,'mass')/(depth?4:2);
    if(stiffness===undefined) stiffness=load*60;
    if(damping===undefined) damping=1.35*Math.sqrt(stiffness*load);
    positive(stiffness,'stiffness');
    nonnegative(damping,'damping');
    positive(radius,'radius');
    positive(travel,'travel');
    positive(grip,'grip');
    positive(maxSpeed,'maxSpeed');
    positive(acceleration,'acceleration');
    const body=api.box({position,rotation,velocity,size,mass,ccd:true,friction:.5});
    const mounts=[];
    for(const end of [-1,1]) for(const side of depth?[-1,1]:[0])
      mounts.push([end*length*.36,-height*.3,side*(width??0)*.47].slice(0,dimensions));
    const state={body,load,mounts,travel,stiffness,damping,radius,grip,acceleration,maxSpeed,
      throttle:0,brake:0,steer:0,spins:mounts.map(()=>0)};
    state.wheels=measure(state,false);
    fleet.set(body,state);
    return frozen({body,radius,travel,
      get speed(){return dot(body.velocity,axes(body)[0]);},
      get wheels(){lookup(body); return state.wheels;},
      get compression(){return this.wheels.reduce((n,w)=>n+w.compression,0)/mounts.length;},
      drive({throttle=0,brake=0,steer=0}={}) {
        lookup(body);
        if(Math.abs(finite(throttle,'throttle'))>1 || nonnegative(brake,'brake')>1 ||
          Math.abs(finite(steer,'steer'))>1 || (!depth && steer!==0))
          throw RangeError('Invalid vehicle controls');
        Object.assign(state,{throttle,brake,steer});
      }
    });
  }

  function measure(car,apply) {
    const {body,radius,travel,grip,load,acceleration,maxSpeed}=car;
    const basis=axes(body), [forward,up,side]=basis, down=scale(up,-1);
    const origin=body.position, raw=lookup(body);
    const impulses=[];
    const wheels=car.mounts.map((offset,i)=>{
      const mount=offset.reduce((p,v,j)=>add(p,basis[j],v),origin);
      const ray=new R.Ray(vector(mount),vector(down));
      let hit=world.castRayAndGetNormal(ray,travel+radius,false,undefined,undefined,undefined,raw);
      // The broad phase is refreshed by step(). Also check supports just
      // added by this tick's level builder or terrain edits.
      for(const support of fresh) {
        if(support===body) continue;
        const collider=lookup(support).collider(0);
        const probe=collider.castRayAndGetNormal(ray,hit?.timeOfImpact??travel+radius,false);
        if(probe && (!hit || probe.timeOfImpact<hit.timeOfImpact))
          hit={collider,timeOfImpact:probe.timeOfImpact,normal:probe.normal};
      }
      const steer=depth && offset[0]>0 ? car.steer*.43 : 0;
      const normal=hit && tuple(hit.normal);
      const grounded=!!hit && dot(normal,up)>.25;
      const compression=grounded?Math.min(travel,travel+radius-hit.timeOfImpact):0;
      const position=add(mount,down,travel-compression);
      if(grounded && apply) {
        const point=vector(add(mount,down,hit.timeOfImpact));
        const other=lookup(colliders.get(hit.collider.handle));
        const relative=add(tuple(raw.velocityAtPoint(point)),tuple(other.velocityAtPoint(point)),-1);
        const force=Math.max(0,compression*car.stiffness-car.damping*dot(relative,normal));
        // Project the axle's heading into the surface. Limit the combined
        // drive, brake and cornering impulse by the current tyre load.
        const heading=steer?add(scale(forward,Math.cos(steer)),side,Math.sin(steer)):forward;
        const tangent=add(heading,normal,-dot(heading,normal));
        const along=scale(tangent,1/Math.max(.001,Math.hypot(...tangent)));
        const speed=dot(relative,along);
        const drive=car.throttle*acceleration*Math.max(0,1-Math.sign(car.throttle)*speed/maxSpeed);
        const braking=clip(speed*tickRate*.5,car.brake*8+.12);
        let traction=scale(along,load*(drive-braking));
        if(depth) {
          const across=cross(along,normal);
          traction=add(traction,across,-load*dot(relative,across)*Math.min(6,tickRate*.3));
        }
        const ratio=Math.min(1,grip*force/Math.max(.001,Math.hypot(...traction)));
        const impulse=scale(add(scale(normal,force),traction,ratio),1/tickRate);
        // Transmit tyre forces to the sprung body through the suspension arm.
        const arm=vector(add(mount,down,(travel-compression)*.5));
        impulses.push({point,arm,other,impulse});
        car.spins[i]=(car.spins[i]-speed/(radius*tickRate))%(Math.PI*2);
      }
      return frozen({mount:frozen(mount),position:frozen(position),compression,grounded,
        spin:car.spins[i],steer});
    });
    // Read every wheel at the same pose before applying any of its impulses.
    for(const {point,arm,other,impulse} of impulses) {
      raw.applyImpulseAtPoint(vector(impulse),arm,true);
      if(other.isDynamic()) other.applyImpulseAtPoint(vector(scale(impulse,-1)),point,true);
    }
    return frozen(wheels);
  }
  return {vehicle,
    beforeStep(){for(const car of fleet.values()) measure(car,true);},
    afterStep(){
      fresh.clear();
      for(const car of fleet.values()) {
        car.wheels=measure(car,false);
        car.steer=car.throttle=car.brake=0;
      }
    },
    onCreate(body){fresh.add(body);},
    onRemove(body){fleet.delete(body);fresh.delete(body);},
    free(){fleet.clear();fresh.clear();}
  };
}

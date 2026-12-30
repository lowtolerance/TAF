// One deterministic 12 Hz simulation for every Studio viewport.
import {createNavGrid,createNavMesh} from './navigation.js';
import {createBehaviorTree} from './behavior.js';
import {spatialCue} from './spatial.js';
import {copy} from './game-data.js';
import {readProject} from './studio-project.js';

const hz=12,historyLimit=180,epsilon=1e-9;
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const cell=({x,y})=>({x:Math.round(x),y:Math.round(y)});
const same=(a,b)=>a.x===b.x && a.y===b.y;
const square=n=>n*n;
const distance2=(a,b)=>square(a.x-b.x)+square(a.y-b.y);
function freeze(value) {
  if (value && typeof value==='object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

// The overlay and pathfinder share vertex indices. Adjacent open squares
// meet at a portal, while diagonally touching corners stay disconnected.
function navigation(tiles,home) {
  const width=tiles[0].length,height=tiles.length,stride=width+1;
  const grid=createNavGrid({width,height,cost:(x,y)=>tiles[y][x]==='#'?0:1});
  const vertices=[],faces=[],centers=[],walls=[];
  for (let y=0;y<=height;y++) for (let x=0;x<=width;x++)
    vertices.push({x:x-.5,y:y-.5,z:0});
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    if (!grid.cost(x,y)) { walls.push({x,y}); continue; }
    centers.push({x,y});
    const i=stride*y+x;
    faces.push([i,i+1,i+1+stride],[i,i+1+stride,i+stride]);
  }
  const mesh=createNavMesh({vertices,triangles:faces});
  const triangles=faces.map(face=>face.map(i=>vertices[i]));
  const flow=grid.flow(home);
  const reachable=centers.filter(p=>Number.isFinite(flow.distance(p)));
  // Prefer a short patrol in the warden's region, even on a split map.
  const nearest=goal=>reachable.reduce((a,b)=>distance2(a,goal)<=distance2(b,goal)?a:b);
  const patrol=[nearest({x:home.x-4,y:home.y+2}),nearest({x:home.x+3,y:home.y-2})];
  if (same(...patrol) && reachable.length>1)
    patrol[1]=reachable.find(p=>!same(p,patrol[0]));
  function route(from,to) {
    // Follow the corridor of actual mesh faces. Turn at cell centers
    // to allow clearance for the largest editable collider.
    const path=mesh.path({...cell(from),z:0},{...cell(to),z:0});
    const result=[];
    for (const id of path.triangles) {
      const p=centers[id>>1];
      if (p!==result.at(-1)) result.push(p);
    }
    return result;
  }
  return {width,height,centers:freeze(centers),triangles:freeze(triangles),grid,
    walls,patrol,route};
}

function compile(project) {
  const [pilot,wing,warden]=project.entities;
  const nav=navigation(project.tiles,warden);
  const {root,range,nodes}=project.behavior;
  const nearby=ctx=>distance2(ctx.pilot,ctx.warden)<=range*range;
  const tree=createBehaviorTree({[root]:nodes.map((node,i)=>{
    if (node==='near') return {condition:nearby};
    return {action:(ctx,elapsed)=>{
      if (node==='seek' && !nearby(ctx)) return 'failure';
      const target=node==='seek'?ctx.pilot:nav.patrol[ctx.leg];
      const path=node==='idle'?[]:nav.route(ctx.warden,target);
      if (node!=='idle' && !path.length) return 'failure';
      // A sequence can advance past a completed action. A selector
      // continuously retries the highest-priority available action.
      if (root==='sequence' && elapsed>=hz) return 'success';
      ctx.path=path;
      ctx.activeNode=i;
      ctx.intent=node;
      return 'running';
    }};
  })});
  return {project,nav,tree,pilot,wing,warden};
}

function decide(scene,previous,pilot,warden) {
  const {nav,tree}=scene;
  let {leg,ai}=previous;
  if (distance2(warden,nav.patrol[leg])<epsilon) leg=1-leg;
  const ctx={leg,pilot,warden,path:[],activeNode:-1,intent:'idle'};
  const next=tree.step(ai,ctx);
  return {leg,ai:next,path:ctx.path,intent:ctx.intent,activeNode:ctx.activeNode};
}

// At a bend finish crossing the current square before steering into the
// next one. Otherwise a nonzero radius can catch on an inside corner.
function follow(body,path,speed) {
  const [here,next]=path;
  if (!here) return {x:0,y:0};
  let goal=here;
  if (next && Math.abs(next.x===here.x?body.x-here.x:body.y-here.y)<epsilon) goal=next;
  const x=goal.x-body.x,y=goal.y-body.y;
  const scale=1/Math.max(speed/hz,Math.sqrt(x*x+y*y));
  return {x:x*scale,y:y*scale};
}

// A circle's footprint narrows near a corner. At each axis sweep project
// that exact cross-section onto the moving axis, then clip against slabs.
function extent(spec,offset) {
  const d=Math.max(0,Math.abs(offset)-.5);
  if (d>=spec.radius-epsilon) return 0;
  return spec.shape==='box'?spec.radius:Math.sqrt(square(spec.radius)-square(d));
}
function clear(nav,p,spec) {
  if (p.x<spec.radius-.5 || p.y<spec.radius-.5 ||
      p.x>nav.width-.5-spec.radius || p.y>nav.height-.5-spec.radius) return false;
  return !nav.walls.some(w=>{
    const r=extent(spec,p.y-w.y);
    return r>0 && Math.abs(p.x-w.x)<r+.5-epsilon;
  });
}
function touch(a,sa,b,sb,startA,startB) {
  const x=a.x-b.x,y=a.y-b.y,x0=startA.x-startB.x,y0=startA.y-startB.y;
  const flat=(sa.shape==='box'?sa.radius:0)+(sb.shape==='box'?sb.radius:0);
  const round=(sa.shape==='circle'?sa.radius:0)+(sb.shape==='circle'?sb.radius:0);
  function overlaps(dx,dy) {
    return square(Math.max(0,dx-flat))+square(Math.max(0,dy-flat))<=square(round)+epsilon;
  }
  // Test relative motion in the same X, Y order used for the walls.
  // Opposing bodies can traverse a full tile in a single tick.
  const closest=(a,b)=>a*b<=0?0:Math.min(Math.abs(a),Math.abs(b));
  return overlaps(closest(x0,x),Math.abs(y0)) || overlaps(Math.abs(x),closest(y0,y));
}
function pose(scene,spec,p,tick,vx=0,vy=0) {
  const sprite=scene.project.sprites[spec.sprite];
  return {id:spec.id,x:p.x,y:p.y,vx,vy,frame:Math.floor(tick/sprite.period)%sprite.frames.length};
}
function move(scene,spec,body,input,tick,contacts) {
  const {nav}=scene,p={x:body.x,y:body.y};
  const step=spec.speed/hz/Math.max(1,Math.sqrt(square(input.x)+square(input.y)));
  function sweep(axis,other,size) {
    const delta=input[axis]*step;
    if (!delta) return;
    const desired=p[axis]+delta;
    let end=clamp(desired,spec.radius-.5,size-.5-spec.radius),hit='edge';
    for (const wall of nav.walls) {
      const r=extent(spec,p[other]-wall[other]);
      if (!r || (wall[axis]-p[axis])*delta<=0) continue;
      const edge=wall[axis]-Math.sign(delta)*(.5+r);
      if ((end-edge)*Math.sign(delta)>0) {
        end=edge;
        hit='wall '+wall.x+','+wall.y;
      }
    }
    if (Math.abs(end-desired)>epsilon) contacts.push(spec.id+' '+hit);
    p[axis]=end;
  }
  sweep('x','y',nav.width);
  sweep('y','x',nav.height);
  return pose(scene,spec,p,tick,(p.x-body.x)*hz,(p.y-body.y)*hz);
}

function escort(grid,from,target,speed) {
  const start=cell(from);
  // Aim off the pilot's wing. Overlapping the two ships at rest would
  // obscure the pilot and its selection bounds in the editor.
  for (const [dx,dy] of [[-1,1],[-1,-1],[1,1],[1,-1],[-1,0],[0,1],[1,0],[0,-1]]) {
    const x=target.x+dx,y=target.y+dy;
    if (x<0 || y<0 || x>=grid.width || y>=grid.height || !grid.cost(x,y)) continue;
    const {points}=grid.path(start,{x,y});
    if (points.length) return follow(from,points,speed);
  }
  return {x:0,y:0};
}

function channel(scene,prior,pilot,wing,input,tick) {
  const {lag,loss}=scene.project.network;
  const command=input.wingX===undefined && input.wingY===undefined?
    {target:cell(pilot)}:
    {x:input.wingX??0,y:input.wingY??0};
  const queue=prior.queue.slice();
  let {sent,dropped,delivered}=prior.frame.network;
  sent++;
  // A regular loss pattern keeps replay and alternate inputs reproducible.
  if ((sent*loss)%100<loss) dropped++;
  else queue.push({due:tick+lag,command});
  let drive={x:0,y:0};
  if (queue.length && queue[0].due<=tick) {
    const message=queue.shift().command;
    drive=message.target?escort(scene.nav.grid,wing,message.target,scene.wing.speed):message;
    delivered++;
  }
  return {drive,queue,network:{sent,dropped,delivered,queued:queue.length}};
}

function resources(tiles) {
  let n=0;
  for (const row of tiles) for (const tile of row) if (tile==='*') n++;
  return n;
}
function emit(scene,tick,previous,pilot,events) {
  const {count,life,color}=scene.project.particles;
  const particles=previous.filter(p=>p.life>1).map(p=>({
    ...p,x:p.x+p.vx,y:p.y+p.vy,life:p.life-1,
  }));
  const sounds=[];
  for (const {bus,body} of events) {
    const {mix}=scene.project;
    const gain=mix.master*mix[bus]/10000;
    const cue=spatialCue({position:pilot},{position:body,label:bus,gain});
    sounds.push({bus,gain:cue.gain,pan:cue.pan,caption:cue.caption});
    for (let i=0;i<count;i++) {
      const a=(tick*17+i*43)%97,b=(tick*31+i*13)%89;
      const vx=(a-48)/320-body.vx/28,vy=(b-44)/320-body.vy/28;
      particles.push({x:body.x+vx,y:body.y+vy,vx,vy,life,color});
    }
  }
  return {particles,sounds};
}

function advance(scene,prior,input) {
  const {project,pilot,wing,warden,nav}=scene,prev=prior.frame,tick=prev.tick+1;
  const contacts=[],events=[];
  const [first,second]=prev.bodies,guard=prev.bodies.at(-1);
  const brain=decide(scene,prior,first,guard);
  const enemy=move(scene,warden,guard,follow(guard,brain.path,warden.speed),tick,contacts);
  let player=move(scene,pilot,first,{x:input.x??0,y:input.y??0},tick,contacts);
  let {network}=prev,queue=[],peer;
  if (project.network.enabled) {
    const packet=channel(scene,prior,first,second,input,tick);
    queue=packet.queue;
    network=packet.network;
    peer=move(scene,wing,second,packet.drive,tick,contacts);
  }
  let grace=Math.max(0,prev.grace-1);
  if (player.vx || player.vy) events.push({bus:'engine',body:player});
  if (!prev.grace && touch(player,pilot,enemy,warden,first,guard)) {
    contacts.push('pilot warden');
    player=pose(scene,pilot,pilot,tick);
    grace=18;
  }
  if (contacts.some(c=>c.startsWith('pilot '))) events.push({bus:'impact',body:player});
  const tiles=prev.tiles.slice();
  let score=prev.score;
  for (const body of peer?[player,peer]:[player]) {
    const {x,y}=cell(body);
    if (tiles[y][x]!=='*') continue;
    tiles[y]=tiles[y].slice(0,x)+'.'+tiles[y].slice(x+1);
    score++;
    events.push({bus:'pickup',body});
  }
  const pos=cell(player),won=tiles[pos.y][pos.x]==='O' && !resources(tiles);
  if (won) events.push({bus:'pickup',body:player});
  const frame=freeze({tick,bodies:peer?[player,peer,enemy]:[player,enemy],tiles,score,won,grace,
    ...emit(scene,tick,prev.particles,player,events),contacts,network,
    mesh:nav.centers,triangles:nav.triangles,path:brain.path,
    activeNode:brain.activeNode,intent:brain.intent});
  return {frame,queue,leg:brain.leg,ai:brain.ai};
}

// Input records have already passed the same strict project schema.
// Editor exports from another tool can have a different field order.
function equal(a,b) {
  if (a===b) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object') return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(key=>equal(a[key],b[key]));
}

function initialize(scene,old,state) {
  const {project,nav,tree}=scene;
  const prev=state?.frame,tick=prev?.tick??0;
  const bodies=project.entities.filter(s=>s.id!=='wing' || project.network.enabled).map(spec=>{
    const prior=prev?.bodies.find(b=>b.id===spec.id);
    const start=old?.entities.find(b=>b.id===spec.id);
    if (!prior || !same(start,spec) || !clear(nav,prior,spec)) return pose(scene,spec,spec,tick);
    return pose(scene,spec,prior,tick,prior.vx,prior.vy);
  });
  // Preserve consumed shards only where both authored versions have a
  // shard. Newly placed ones are immediately available in the live scene.
  const tiles=project.tiles.map((row,y)=>row.replace(/\*/g,(_,x)=>
    old?.tiles[y][x]==='*' && prev.tiles[y][x]==='.'?'.':'*'));
  const remaining=resources(tiles),pos=cell(bodies[0]);
  const won=Boolean(prev?.won && !remaining && tiles[pos.y][pos.x]==='O');
  const ai=equal(project.behavior,old?.behavior)?state.ai:tree.start();
  const leg=state?.leg??0,brain=decide(scene,{ai,leg},bodies[0],bodies.at(-1));
  const preserve=equal(project.network,old?.network);
  const frame=freeze({tick,bodies,tiles,score:resources(project.tiles)-remaining,won,
    grace:prev?.grace??0,particles:equal(project.particles,old?.particles)?prev.particles:[],
    sounds:[],contacts:[],path:brain.path,mesh:nav.centers,triangles:nav.triangles,
    activeNode:brain.activeNode,intent:brain.intent,
    network:preserve?prev.network:{sent:0,dropped:0,delivered:0,queued:0}});
  return {frame,leg,ai,queue:preserve?state.queue:[]};
}

function controls(input) {
  const data=copy(input,256);
  if (!data || typeof data!=='object' || Array.isArray(data) ||
    !Object.entries(data).every(([k,v])=>['x','y','wingX','wingY'].includes(k) &&
      Number.isFinite(v) && Math.abs(v)<=1))
    throw TypeError('Invalid Studio movement');
  return data;
}

export function createSimulation(project) {
  let scene=compile(readProject(project)),state=initialize(scene);
  const history=[],future=[];
  function commit(input) {
    if (state.frame.won) return state.frame;
    const next=advance(scene,state,input);
    history.push({state,input});
    if (history.length>historyLimit) history.shift();
    state=next;
    return state.frame;
  }
  function step(input={}) {
    const result=commit(controls(input));
    future.length=0;
    return result;
  }
  function rewind(steps=1) {
    if (!Number.isSafeInteger(steps) || steps<=0) throw RangeError('Invalid rewind length');
    if (steps>history.length) return false;
    while (steps--) {
      const before=history.pop();
      future.push(before.input);
      state=before.state;
    }
    return true;
  }
  function replay() {
    if (!future.length) return false;
    commit(future.at(-1));
    future.pop();
    return true;
  }
  function reload(value) {
    const project=readProject(value);
    if (equal(project,scene.project)) return;
    const next=compile(project);
    const updated=initialize(next,scene.project,state);
    scene=next;
    state=updated;
    history.length=future.length=0;
  }
  function reset() {
    state=initialize(scene);
    history.length=future.length=0;
  }
  return Object.freeze({get project(){return scene.project;},get frame(){return state.frame;},
    get historyLength(){return history.length;},
    get canRewind(){return history.length>0;},get canReplay(){return future.length>0;},
    step,rewind,replay,reset,reload});
}

import {createGame,createWorld,loadGameAssets,packGameAssets,gameSpriteFromRGBA,
  type GameSnapshot,type EntitySpec} from '@lowtolerance/taf/game';
import {createRenderer2D} from '@lowtolerance/taf/2d';
const pilot: EntitySpec = {components:{x:0,persistent:true,sprite:'pilot'}};
const game = createGame<number>({prefabs:{pilot},scenes:{dock:{entities:[{prefab:'pilot'}]}}});
game.enter('dock');
game.world.system('move',(world,dx=0)=>{
  for (const id of world.query('x')) world.set(id,'x',world.get<number>(id,'x')!+dx);
});
game.step(3);
const save: GameSnapshot = game.snapshot();
const mirror = createWorld();
mirror.restore(save.world);
const [id] = mirror.query('x');
if (mirror.get(id,'x')!==3) throw Error('Lost movement');
const art = gameSpriteFromRGBA({glyph:'@',fg:11,width:1,height:1,pixels:new Uint8Array([0,255,255,255])});
const assets = loadGameAssets(packGameAssets({version:1,sprites:{pilot:art}}));
createRenderer2D({width:8,height:8}).begin().sprite(assets.sprite('pilot'),3,0).finish();

import {canSee,canHear,createNavGrid,createNavMesh,createSpatialIndex,createBehaviorTree,
  createStateMachine,createUtilitySelector,updateAwareness,resolveGridMoves,steerCrowd,
  type Awareness,type BehaviorState,type MachineState} from '@lowtolerance/taf/game';
const observer={x:0,y:0}, target={x:1,y:0};
const index=createSpatialIndex();
index.set(id,target);
const heard=canHear(observer,target,{range:2});
const seen=canSee(observer,target,{facing:target,range:2,fov:90});
const memory:Awareness=updateAwareness(null,{tick:0,heard:heard?target:null,seen:seen?target:null});
const mode=createStateMachine<Awareness>({initial:'rest',states:{
  rest:[{to:'chase',when:m=>m.sense==='sight'}],chase:[],
}});
mirror.set(id,'memory',memory);
mirror.set(id,'mode',mode.step(mode.start(),mirror.get<Awareness>(id,'memory')!));
const policy=createBehaviorTree<MachineState>({sequence:[
  {condition:m=>m.state==='chase'},{action:()=>'running'},
]});
mirror.set(id,'tree',policy.step(policy.start(),mirror.get<MachineState>(id,'mode')!));
if (mirror.get<BehaviorState>(id,'tree')?.status!=='running') throw Error('Lost behavior');
const focus=createUtilitySelector<Awareness>([{id:'track',score:m=>m.target?1:null}]);
if (index.nearby(observer,2)[0]!==id || focus(memory)!=='track') throw Error('Lost target');
const grid=createNavGrid({width:3,height:2});
const next=grid.flow(target).next(observer);
if (!next || !resolveGridMoves([{id,from:observer,to:next}])[0].moved) throw Error('Blocked');
const step=steerCrowd([{id,position:observer,velocity:observer,target:next}])[0];
if (step.position.x<=0) throw Error('Did not steer');
const mesh=createNavMesh({vertices:[{...observer,z:0},{...target,z:0},{x:0,y:1,z:0}],triangles:[[0,1,2]]});
if (mesh.path({...observer,z:0},{...target,z:0}).status!=='found') throw Error('No path');

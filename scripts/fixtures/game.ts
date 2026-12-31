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

import {createTileController,createPhysicsController,createAnimator,createRig,
  type TileControllerState,type AnimatorState} from '@lowtolerance/taf/game';
import type {PhysicsWorld} from '@lowtolerance/taf/physics';
const runner=createTileController({tile:(_,y)=>y>=1 ? 1 : 0,y:2});
mirror.set(id,'movement',runner.step({right:true,sprint:true}));
const movement=mirror.get<TileControllerState>(id,'movement')!;
runner.restore(movement);
const animator=createAnimator({initial:'run',assets,clips:{
  run:{frames:[{ticks:2,sprite:'pilot',root:{x:.1},pose:{arm:0},event:'stride'}]},
}});
const frame=animator.step(animator.start(),{clip:movement.motion});
mirror.set(id,'cursor',frame.state);
const rig=createRig({bones:[{name:'arm',length:1},{name:'hand',parent:'arm',length:1}]});
const pose=animator.sample(mirror.get<AnimatorState>(id,'cursor')!).pose;
const plant=rig.solveIK({pose,end:'hand',target:{x:1,y:1}});
if (!plant.reachable || Math.abs(rig.forward(plant.pose).hand.endX-1)>1e-6 ||
    frame.events[0]?.name!=='stride') throw Error('Lost character pose');

// The core-only install type-checks the optional adapter without loading a solver.
function drive(physics:PhysicsWorld<3>) {
  const motor=createPhysicsController(physics,{position:[0,1,0]});
  motor.queue({root:frame.root});
  physics.step();
  mirror.set(id,'resolved',motor.sync());
  motor.free();
}

import {createGameServer,createGameReplica,replayGame} from '@lowtolerance/taf/game/multiplayer';
import {generateDungeon,createTerrain} from '@lowtolerance/taf/game/generation';
import {createSpatialMixer} from '@lowtolerance/taf/game/spatial';
const level=generateDungeon({width:19,height:10,seed:17});
const tiles=createTerrain({seed:'field'});
tiles.stream(0,0);
const entity={id:1,...level.spawn};
const settings={game:'test/1',initial:{entities:[entity],meta:{seed:17}},
  update:()=>({entities:[entity],meta:{seed:17}})};
const server=createGameServer(settings);
const link=server.join('viewer',{spectator:true})!;
const client=createGameReplica<typeof entity,{seed:number}>();
server.step();
client.apply(link.read());
const tape=server.recordingData()!;
const replayed=replayGame(tape,settings);
const mixer=createSpatialMixer({listener:{position:level.spawn}});
const {cue}=mixer.play({position:level.exit,label:'Exit'});
if (!cue.caption || replayed.tick!==client.state?.tick) throw Error('Missing client frame');
server.close();

import {openPersistentWorld} from '@lowtolerance/taf/game/persistent';
import {openGameStore} from '@lowtolerance/taf/game/sqlite-store';
import {createTurns,playTurn,createMissionBoard,postMission} from '@lowtolerance/taf/game/async-play';
import {createGhost,createCompetition,sampleGhost} from '@lowtolerance/taf/game/competition';
const disk=openGameStore(':memory:');
const harbor=openPersistentWorld({game:'quay/1',key:'harbor',store:disk,initial:{count:0},
  update:(state,op)=>op.player?{count:state.count+1}:state,project:state=>state.count});
const visitor=harbor.connect('Sailor')!;
visitor.act(visitor.read()!.next,'dock');
const tally:number=visitor.read()!.view;
const turn=createTurns({players:['Sailor','Guide'],turnMs:1000});
playTurn(turn,{player:'Sailor',turn:1,now:1});
postMission(createMissionBoard({balances:{Sailor:2}}),
  {player:'Sailor',now:1,expires:100,reward:1,objective:{kind:'guide'}});
const chart=createCompetition({game:'quay/1',board:'Jetty',season:'summer'});
const trail=createGhost({game:'quay/1',seed:0,points:[{tick:0,x:0,y:0}]});
chart.submit('Sailor',tally,trail);
sampleGhost(chart.standings()[0].ghost!,0);
harbor.close();
disk.close();

import {createBlockArt} from '@lowtolerance/taf/game/blocks';
const beacon=createBlockArt(2,1,{m:[1,160,0xff0000],w:[15,231,0xffffff]});
beacon.stamp(0,0,[' w','mm']);
beacon.finish();

import {createWorkshop} from '@lowtolerance/taf/game/crafting';
import {createInventory,equipItem} from '@lowtolerance/taf/game/inventory';
import {createTrader,createVendor,buyItem} from '@lowtolerance/taf/game/economy';
import {applyDamage,stepProjectile} from '@lowtolerance/taf/game/combat';
import {createAbilities,useAbility} from '@lowtolerance/taf/game/abilities';
import {createStatuses,applyStatus,statusValue} from '@lowtolerance/taf/game/status';
import {createQuests} from '@lowtolerance/taf/game/quests';
import {createDialogue} from '@lowtolerance/taf/game/dialogue';
import {createFactions} from '@lowtolerance/taf/game/factions';
import {createProgression,gainExperience,learnSkill} from '@lowtolerance/taf/game/progression';
{
  const items={ore:{stack:2},blade:{slot:'hand'}}, containers={bag:3};
  const vendor=createVendor({inventory:createInventory({items,containers,stock:{bag:{ore:1}}}),
    balances:{gold:0},prices:{ore:{currency:'gold',buy:1}}});
  const hero=createTrader({inventory:createInventory({items,containers}),balances:{gold:2}});
  const trade=buyItem(hero,vendor,{item:'ore',container:'bag',store:'bag'})!;
  const shop=createWorkshop({forge:{ingredients:{ore:1},products:{blade:1}}});
  const made=shop.start(shop.open(trade.hero.inventory),'bag','forge')!;
  equipItem(made.inventory,'bag','blade');
  const quests=createQuests({hunt:{objectives:{strike:1}}});
  const dialogue=createDialogue({hello:{text:'Ready?'}});
  const guild=createFactions(['Vale']);
  guild.adjust(guild.start(),'Vale',1);
  dialogue.view(dialogue.start('hello'));
  const cast=useAbility(createAbilities({mana:3}),{id:'shot',effects:[{kind:'hit',strength:3}]})!;
  const hit=stepProjectile({x:0,y:0,w:1,h:1,vx:4,vy:0,ttl:1},[{id:'drake',x:2,y:0,w:1,h:1}]);
  const buffs=applyStatus(createStatuses(),{id:'guard',modifiers:{armor:1},duration:1});
  if (hit.hit) {
    applyDamage({hp:8,armor:statusValue(buffs,'armor',0)},cast.effects[0].strength);
    quests.trigger(quests.accept(quests.start(),'hunt'),'strike');
  }
  learnSkill(gainExperience(createProgression({thresholds:[2],skills:{ward:{max:1}}}),2),'ward');
}

import {createEditor,createSimulation,readProject,writeProject,type SimFrame,type StudioTile} from '@lowtolerance/taf/game/studio';
const studioEditor=createEditor();
const terrain:StudioTile='*';
studioEditor.paint(0,0,terrain);
studioEditor.edit(draft=>{draft.mix.engine=50;draft.entities[0].radius=.35;});
const studioScene=createSimulation(readProject(writeProject(studioEditor.project)));
const studioFrame:SimFrame=studioScene.step({x:1,wingY:-1});
if (studioFrame.tick>0 && studioScene.historyLength) studioScene.rewind();
studioScene.replay();
studioScene.reload(studioEditor.project);

import {createWorld as terrainWorld} from '@lowtolerance/taf/voxel/world';
import {createVoxelViewport,createPlayer as voxelPlayer,daylight} from '@lowtolerance/taf/voxel';
import {tierGrid} from '@lowtolerance/taf/ui/tier-grid';
const shelf=terrainWorld(1701);
const viewport=createVoxelViewport({tier:'graphics',width:80,height:45,reuseTerrain:true});
const plane:Uint16Array=viewport.render(shelf,voxelPlayer(shelf),daylight(120)).pixels;
const panes=tierGrid({encoding:'utf8',color:256,graphicsMode:'web'},{w:80,h:22});
if (plane.length!==3600 || viewport.terrainStats.misses!==1 || panes.length!==3)
  throw Error('Voxel projection or comparison failed');

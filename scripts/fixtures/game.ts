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

// One action is one simulation tick. Neither sensing nor planning reads a view.
import {canHear,canSee,createGame,createNavGrid,createStateMachine,createUtilitySelector,
  resolveGridMoves,updateAwareness} from '@lowtolerance/taf/game';

export const floor=[
  '###################',
  '#    #  K    #    #',
  '# ## #  ###  # ## #',
  '# #    ##       # #',
  '#   ##      ##    #',
  '###    #  #    ## #',
  '#    # ##   ##    #',
  '# ## #    #    ## #',
  '#    #  #    #   E#',
  '###################',
];
export const width=floor[0].length, height=floor.length;
export const directions={up:{x:0,y:-1},right:{x:1,y:0},down:{x:0,y:1},left:{x:-1,y:0}};
export const wall=(x,y)=>floor[y]?.[x]==='#';
const grid=createNavGrid({width,height,cost:(x,y)=>wall(x,y) ? 0 : 1});
const same=(a,b)=>a.x===b.x && a.y===b.y;
const posts=[
  [{x:6,y:4},{x:11,y:4},{x:11,y:1},{x:6,y:1}],
  [{x:14,y:7},{x:11,y:7},{x:11,y:5},{x:14,y:5}],
];
const sight=(from,to,facing)=>canSee(from,to,{range:5,facing,fov:90,opaque:wall});
const decide=createStateMachine({
  initial:'patrol',
  any:[
    {to:'chase',when:c=>c.seen},
    {to:'listen',when:c=>c.heard},
    {to:'search',when:c=>!!c.target},
  ],
  states:{
    patrol:[],
    chase:[{to:'patrol',when:()=>true}],
    listen:[{to:'patrol',when:()=>true}],
    search:[{to:'patrol',when:()=>true}],
  },
});
// An alarm cannot pull a guard off a confirmed sighting on the same turn.
const focus=createUtilitySelector([
  {id:'seen',score:c=>c.seen ? 3 : null},
  {id:'heard',score:c=>c.heard ? 2 : null},
  {id:'trail',score:c=>c.target ? 1 : null},
  {id:'post',score:()=>0},
]);
const turned=({x,y})=>({x:-y,y:x});

export function createWatch() {
  const game=createGame({prefabs:{
    guard:{components:{mind:decide.start(),memory:null,post:0}},
  },scenes:{vault:{entities:[
    {components:{position:{x:1,y:8},key:false,result:'playing',noise:null}},
    ...posts.map((route,i)=>({prefab:'guard',components:{
      position:route[0],route:i,facing:i ? directions.left : directions.right,
    }})),
  ]}}});
  game.enter('vault');
  const {world}=game, [player]=world.query('key'), guards=world.query('mind');
  const pos=id=>world.get(id,'position');
  const result=()=>world.get(player,'result');
  function destination(id) {
    const brain=world.get(id,'mind'), memory=world.get(id,'memory');
    const goal=focus({seen:brain.state==='chase',heard:brain.state==='listen',target:memory?.target});
    if (goal==='seen') return memory.lastSeen;
    if (goal==='heard') return memory.lastHeard;
    if (goal==='trail') return memory.target;
    return posts[world.get(id,'route')][world.get(id,'post')];
  }
  function path(id) {
    return grid.path(pos(id),destination(id)).points;
  }
  world.system('move',(w,action)=>{
    const delta=directions[action], from=pos(player);
    if (delta) {
      const x=from.x+delta.x, y=from.y+delta.y;
      if (!wall(x,y)) w.set(player,'position',{x,y});
    }
    const here=pos(player);
    if (floor[here.y][here.x]==='K') w.set(player,'key',true);
    w.set(player,'noise',action==='whistle' ? here : null);
    if (guards.some(id=>same(pos(id),here))) w.set(player,'result','caught');
  });

  world.system('sense',w=>{
    if (result()!=='playing') return;
    const here=pos(player), noise=w.get(player,'noise');
    for (const id of guards) {
      const from=pos(id);
      const seen=sight(from,here,w.get(id,'facing'));
      const heard=!!noise && canHear(from,noise,{range:8,opaque:wall,wallCost:2});
      const memory=updateAwareness(w.get(id,'memory'),{tick:w.tick,ttl:6,
        seen:seen ? here : null, heard:heard ? noise : null});
      w.set(id,'memory',memory);
      w.set(id,'mind',decide.step(w.get(id,'mind'),{seen,heard,target:memory.target}));
      if (!memory.target && same(from,destination(id))) {
        const route=posts[w.get(id,'route')];
        w.set(id,'post',(w.get(id,'post')+1)%route.length);
      }
    }
  });

  world.system('pursue',w=>{
    if (result()!=='playing') return;
    const proposals=guards.map(id=>{
      const from=pos(id), state=w.get(id,'mind').state;
      const next=path(id)[1];
      // Walk a patrol at half speed, chase a visible intruder every turn.
      const advance=state==='chase' || state==='listen' || w.tick%2===0;
      if (!next) w.set(id,'facing',turned(w.get(id,'facing')));
      return {id,from,to:advance && next ? next : from,priority:state==='chase' ? 1 : 0};
    });
    for (const {id,x,y,moved} of resolveGridMoves(proposals)) {
      if (moved) {
        const from=pos(id);
        w.set(id,'facing',{x:x-from.x,y:y-from.y});
        w.set(id,'position',{x,y});
      }
      if (same(pos(id),pos(player))) w.set(player,'result','caught');
    }
    const {x,y}=pos(player);
    if (result()==='playing' && w.get(player,'key') && floor[y][x]==='E')
      w.set(player,'result','escaped');
  });

  function move(action) {
    if (result()==='playing' && (Object.hasOwn(directions,action) ||
        action==='whistle' || action==='wait')) game.step(action);
  }
  function visible(point) {
    return guards.some(id=>sight(pos(id),point,world.get(id,'facing')));
  }
  return {game,player,guards,pos,move,result,path,visible,destination};
}

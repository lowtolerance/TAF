// Game Studio documents are inert data. Validate a detached tree before
// replacing the live scene or touching either side of the edit history.
import {copy} from './game-data.js';

function check(ok,where) {
  if (!ok) throw TypeError('Invalid Studio project '+where);
}

const integer=(n,min,max)=>Number.isSafeInteger(n) && n>=min && n<=max;
const record=value=>value!==null && typeof value==='object' && !Array.isArray(value);

function fields(value,names,where) {
  check(record(value) && Object.keys(value).length===names.length &&
    names.every(name=>Object.hasOwn(value,name)),where);
}

function detached(value) {
  const limit=262144;
  if (typeof value==='string') {
    check(value.length<=limit && new TextEncoder().encode(value).length<=limit,'size');
    value=JSON.parse(value);
  }
  return copy(value,limit,16);
}

// A forward-swept courier, a flapping solar kite and a warden's eye.
// Use detached frames so painting one frame never changes another.
const ship=[
  '...cc.....',
  '...4fc....',
  '...047eee.',
  '..c4feeff0',
  '9bf7c6777f',
  '..04fc440.',
  '...4c0....',
  '...c......',
];
const kite=[
  '.bb.......',
  '..3b......',
  '...3fb....',
  '.0aafffb..',
  'bbff2aaaaf',
  '...2fb....',
  '..2b......',
  '.bb.......',
];
const wisp=[
  '.9......9.',
  '.1d....d1.',
  '9019999109',
  '.100bb001.',
  '.9bf00fb9.',
  '..019910..',
  '...9dd9...',
  '..d....d..',
];

export function starterProject() {
  return readProject({
    version:1,name:'Skyglass',
    tiles:[
      '...##........##.',
      '...#...........#',
      '.....##.*.......',
      '......#.........',
      '....*....##...O.',
      '...#.....#.*....',
      '.............##.',
      '##....###.....#.',
      '###....#........',
    ],
    entities:[
      {id:'pilot',x:1,y:4,sprite:'ship',shape:'box',radius:.3,speed:4},
      {id:'wing',x:2,y:6,sprite:'kite',shape:'circle',radius:.3,speed:3},
      {id:'warden',x:12,y:3,sprite:'wisp',shape:'circle',radius:.3,speed:2},
    ],
    sprites:{
      ship:{frames:[ship,[
        '...cc.....',
        '...4fc....',
        '...047eee.',
        '.9c4ffeee0',
        'bff7c6777f',
        '.904fc440.',
        '...4c0....',
        '...c......',
      ]],period:2},
      kite:{frames:[kite,[
        '..........',
        '..........',
        '.bb3fb....',
        '..aafffb..',
        '3bff2aaaaf',
        '.bb2fb....',
        '..........',
        '..........',
      ]],period:4},
      wisp:{frames:[wisp,[
        '..d....d..',
        '.19....91.',
        '9019999109',
        '.10099001.',
        '.9ff00ff9.',
        '..019910..',
        '...d99d...',
        '....dd....',
      ]],period:5},
    },
    behavior:{root:'selector',nodes:['seek','patrol'],range:5},
    particles:{count:3,life:7,color:'e'},
    mix:{master:70,engine:25,pickup:80,impact:60},
    network:{enabled:true,lag:3,loss:10},
  });
}

const roles=['pilot','wing','warden'];
const assets=['ship','kite','wisp'];
const tiles=['.','#','*','O'];
const color=c=>typeof c==='string' && /^[0-9a-f]$/.test(c);
const between=(n,min,max)=>Number.isFinite(n) && n>=min && n<=max;
const list=(a,min,max)=>Array.isArray(a) && integer(a.length,min,max);

export function readProject(input) {
  const p=detached(input);
  fields(p,['version','name','tiles','entities','sprites','behavior','particles','mix','network'],'fields');
  check(p.version===1,'version');
  check(typeof p.name==='string' && /^[ -~]{1,32}$/.test(p.name) && p.name.trim(),'name');
  check(list(p.tiles,9,9) && p.tiles.every(row=>typeof row==='string' && /^[.#*O]{16}$/.test(row)),'tiles');
  check(p.tiles.join('').split('O').length===2,'gate count');

  check(list(p.entities,3,3),'entities');
  const spawns=new Set();
  for (const [index,e] of p.entities.entries()) {
    fields(e,['id','x','y','sprite','shape','radius','speed'],'entity');
    check(e.id===roles[index] && assets.includes(e.sprite),'entity role or sprite');
    check(integer(e.x,0,15) && integer(e.y,0,8) && p.tiles[e.y][e.x]!=='#','spawn');
    const cell=16*e.y+e.x;
    check(!spawns.has(cell),'occupied spawn');
    spawns.add(cell);
    check(['circle','box'].includes(e.shape) && between(e.radius,.15,.45),'collision shape');
    check(between(e.speed,1,6),'speed');
  }

  fields(p.sprites,assets,'sprites');
  for (const name of assets) {
    const sprite=p.sprites[name];
    fields(sprite,['period','frames'],name);
    check(integer(sprite.period,1,12) && list(sprite.frames,1,6),name+' animation');
    for (const frame of sprite.frames) {
      check(list(frame,8,8) && frame.every(row=>typeof row==='string' && /^[.0-9a-f]{10}$/.test(row)),
        name+' frame');
    }
  }
  const {behavior,particles,mix,network}=p;
  fields(behavior,['root','nodes','range'],'behavior');
  check(['selector','sequence'].includes(behavior.root) && integer(behavior.range,1,16) &&
    list(behavior.nodes,1,6) && behavior.nodes.every(n=>['near','seek','patrol','idle'].includes(n)),
    'behavior tree');
  fields(particles,['count','life','color'],'particles');
  check(integer(particles.count,0,8) && integer(particles.life,1,24) && color(particles.color),'emitter');
  fields(mix,['master','engine','pickup','impact'],'mix');
  check(Object.values(mix).every(value=>integer(value,0,100)),'volume');
  fields(network,['enabled','lag','loss'],'network');
  check(typeof network.enabled==='boolean' && integer(network.lag,0,12) && integer(network.loss,0,100),
    'link simulation');
  return p;
}

export function writeProject(project) {
  return JSON.stringify(readProject(project),null,2)+'\n';
}

// Document fields are unordered, but the order of arrays (especially the
// behavior tree and animation frames) is part of the project.
function equal(a,b) {
  if (a===b) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b))
    return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && equal(a[k],b[k]));
}

const replace=(row,x,c)=>row.slice(0,x)+c+row.slice(x+1);

export function createEditor(initial=starterProject()) {
  let project=readProject(initial),revision=0,busy=false;
  const past=[],future=[];
  function transaction(run) {
    if (busy) throw Error('Studio project change in progress');
    if (revision===Number.MAX_SAFE_INTEGER) throw RangeError('Studio project revision limit');
    busy=true;
    try { return run(); }
    finally { busy=false; }
  }
  function commit(value) {
    const next=readProject(value);
    if (equal(project,next)) return false;
    if (past.length===64) past.shift();
    past.push(project);
    project=next;
    future.length=0;
    revision++;
    return true;
  }
  function edit(fn) {
    return transaction(()=>{
      check(typeof fn==='function' && Object.prototype.toString.call(fn)==='[object Function]',
        'synchronous edit');
      const draft=JSON.parse(JSON.stringify(project));
      const result=fn(draft);
      check(typeof result?.then!=='function','synchronous edit');
      return commit(draft);
    });
  }
  function restore(from,to) {
    return transaction(()=>{
      if (!from.length) return false;
      to.push(project);
      project=from.pop();
      revision++;
      return true;
    });
  }
  function load(value,expectedRevision=revision) {
    return transaction(()=>{
      if (expectedRevision!==revision) throw Error('Studio project revision conflict');
      return commit(value);
    });
  }
  function paint(x,y,tile) {
    check(integer(x,0,15) && integer(y,0,8) && tiles.includes(tile),'tile brush');
    return edit(d=>{
      if (tile==='O') d.tiles=d.tiles.map(row=>row.replace('O','.'));
      d.tiles[y]=replace(d.tiles[y],x,tile);
    });
  }
  function pixel(sprite,frame,x,y,ink) {
    check(assets.includes(sprite) && integer(frame,0,project.sprites[sprite].frames.length-1) &&
      integer(x,0,9) && integer(y,0,7) && (ink==='.' || color(ink)),'pixel brush');
    return edit(d=>{
      const rows=d.sprites[sprite].frames[frame];
      rows[y]=replace(rows[y],x,ink);
    });
  }
  return Object.freeze({
    get project() { return project; },
    get revision() { return revision; },
    get canUndo() { return past.length>0; },
    get canRedo() { return future.length>0; },
    edit,load,paint,pixel,undo:()=>restore(past,future),redo:()=>restore(future,past),
  });
}

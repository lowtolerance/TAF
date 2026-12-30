import assert from 'node:assert/strict';
import test from 'node:test';
import {createNavGrid,createWorld} from '@lowtolerance/taf/game';
import {createSeededRandom,createGradientNoise,createSimplexNoise,generateDungeon,generateCave,generateCity,
  validateConnectivity,placeLoot,createTerrain,restoreTerrain,collapseTiles} from '@lowtolerance/taf/game/generation';

const p=(x,y)=>({x,y});
const options={seed:'beacon',width:19,height:10};
const copy=value=>JSON.parse(JSON.stringify(value));

test('a named random stream survives an ECS save without borrowing another stream’s cursor',()=>{
  const a=createSeededRandom('game'),b=createSeededRandom('game'),world=createWorld();
  const draw=()=>a.int(100);
  assert.deepEqual(Array.from({length:8},draw),[64,44,73,13,96,68,2,59]);
  const id=world.spawn({rng:a.snapshot()});
  const save=copy(world.snapshot());
  const batch=Array.from({length:16},a.next);
  world.restore(save);
  b.restore(world.get(id,'rng'));
  assert.deepEqual(Array.from({length:16},b.next),batch);
  assert.notEqual(createSeededRandom(0).next(),createSeededRandom('0').next());
  assert.notEqual(createSeededRandom(0).next(),createSeededRandom('3').next());
  const before=b.snapshot();
  for (const cursor of [{version:2},{seed:'another'},{index:-1},{index:.5},{index:0x100000001}])
    assert.throws(()=>b.restore({...before,...cursor}));
  for (const n of [-1,0,1.5,NaN,0x100000001]) assert.throws(()=>b.int(n));
  assert.deepEqual(b.snapshot(),before);
});

for (const generator of [generateDungeon,generateCave,generateCity]) {
  test(generator.name+' reproduces connected layouts with navigable endpoints across seeds and sizes',()=>{
    for (let seed=0;seed<48;seed++) {
      const config={seed,width:9+seed%30,height:9+seed%12};
      const map=generator(config);
      assert.deepEqual(generator(copy(config)),map);
      const {width,height,spawn,exit,rows}=map;
      assert.notDeepEqual(spawn,exit);
      assert.ok(rows.every((r,i)=>r.length===width && r.startsWith('#') && r.endsWith('#') &&
        (i>0 && i<height-1 || !r.includes('.'))));
      const report=validateConnectivity(map,spawn);
      assert.ok(report.connected);
      assert.equal(report.reachable,rows.join('').split('.').length-1);
      const nav=createNavGrid({width,height,cost:(x,y)=>Number(rows[y][x]==='.')});
      assert.equal(nav.path(spawn,exit).status,'found');
      for (const rect of map.rooms??map.blocks??[]) {
        assert.ok(rect.x>0 && rect.y>0 && rect.x+rect.width<width && rect.y+rect.height<height);
        if (map.rooms) for (let y=rect.y;y<rect.y+rect.height;y++)
          assert.equal(rows[y].slice(rect.x,rect.x+rect.width),'.'.repeat(rect.width));
      }
    }
  });
}

test('authored rooms fit their partitions and join the same connected corridor tree',()=>{
  const modules=[{id:'cross',rows:['#.#','...','#.#']}];
  const dungeon=generateDungeon({...options,modules});
  assert.ok(validateConnectivity(dungeon).connected);
  for (const room of dungeon.rooms) {
    assert.equal(room.module,'cross');
    assert.equal(dungeon.rows[room.y+1][room.x+1],'.');
  }
  for (const rows of [['...','.#.','...'],['.##','#.#','##.'],['....','....','....','....']])
    assert.throws(()=>generateDungeon({...options,modules:[{id:'bad',rows}]}),/module/);
  assert.throws(()=>generateDungeon({...options,modules:modules.concat(modules)}),/module/);
});

test('maps change with generation rules, including entirely eroded caves and accessible parks',()=>{
  const dungeon=generateDungeon(options);
  assert.deepEqual(validateConnectivity(dungeon),{connected:true,reachable:89,total:89});
  assert.equal(dungeon.rooms.length,6);
  assert.notDeepEqual(dungeon.rows,generateDungeon({...options,seed:9}).rows);
  assert.ok(generateDungeon({...options,roomSpan:4}).rooms.length>dungeon.rooms.length);
  const cave=generateCave({...options,density:1});
  assert.deepEqual(validateConnectivity(cave),{connected:true,reachable:9,total:9});
  assert.equal(validateConnectivity(generateCave({...options,density:0,rounds:0})).total,17*8);
  const city=generateCity({...options,width:80,height:40});
  const parks=city.blocks.filter(b=>b.zone==='park');
  assert.ok(parks.length);
  for (const {x,y,width,height} of parks)
    for (let row=y;row<y+height;row++)
      assert.equal(city.rows[row].slice(x,x+width),'.'.repeat(width));
});

test('orthogonal reachability, minimum spacing, placement rules and exclusions share the same tiles',()=>{
  const split={width:4,height:2,rows:['..##','##..']};
  assert.deepEqual(validateConnectivity(split),{connected:false,reachable:2,total:4});
  assert.equal(validateConnectivity({...split,rows:['####','####']}).connected,false);
  assert.equal(validateConnectivity(split,p(0,1)).reachable,0);
  const points=placeLoot(split,{seed:1,count:2,from:p(3,1)});
  assert.deepEqual(points.sort((a,b)=>a.x-b.x),[p(2,1),p(3,1)]);
  assert.throws(()=>placeLoot(split,{seed:1,count:3}),/capacity/);
  const map=generateDungeon(options),exclude=[map.spawn,map.exit];
  const config={seed:'crates',count:8,minDistance:3,exclude,allow:(x,y)=>x>=3 && y>1};
  const placements=placeLoot(map,config);
  assert.deepEqual(placements,placeLoot(copy(map),config));
  for (const [i,{x,y}] of placements.entries()) {
    assert.equal(map.rows[y][x],'.');
    assert.ok(config.allow(x,y));
    for (const other of [...exclude,...placements.slice(0,i)])
      assert.ok(Math.abs(other.x-x)+Math.abs(other.y-y)>=3);
  }
  assert.throws(()=>placeLoot(map,{...config,allow:()=>42}),/predicate/);
  assert.throws(()=>placeLoot(map,{...config,exclude:[p(19,0)]}),/point/);
  assert.throws(()=>placeLoot(map,{...config,minDistance:0}));
});

test('gradient noise crosses lattice and chunk seams independently of sampling order',()=>{
  const noise=createGradientNoise(42),again=createGradientNoise(42);
  for (let x=-4;x<=4;x++) {
    assert.equal(noise(x,0),0);
    assert.ok(Math.abs(noise(x-.00001,.4)-noise(x+.00001,.4))<.0001);
    assert.equal(noise(x,.25),again(x,.25));
  }
  const small=createTerrain({seed:42,size:8}),large=createTerrain({seed:42,size:16});
  const right=small.chunk(0,0),left=small.chunk(-1,0);
  const a=large.chunk(-1,0),b=large.chunk(0,0);
  for (let y=0;y<8;y++) for (let x=-8;x<8;x++) {
    const one=(x<0?left:right).cells[y*8+(x+8)%8];
    const two=(x<0?a:b).cells[y*16+(x+16)%16];
    assert.deepEqual(one,two);
    assert.deepEqual(one,large.sample(x,y));
  }
  const biomes=new Set(large.stream(0,0,2).loaded.flatMap(c=>c.cells.map(v=>v.biome)));
  assert.equal(biomes.size,7);
  assert.throws(()=>noise(Infinity,1));
});

test('stream enters, evicts, and repaints only changed chunks, even at negative coordinates',()=>{
  const terrain=createTerrain({seed:1,size:8});
  const first=terrain.stream(0,0);
  assert.equal(first.loaded.length,9);
  const original=terrain.chunk(-1,-1),cell={height:255,biome:'water'};
  assert.strictEqual(first.loaded[0],original);
  terrain.chunk(72,19);
  assert.deepEqual(terrain.stream(0,0),{loaded:[],unloaded:[]});
  terrain.set(-1,-1,cell);
  const updated=terrain.stream(0,0);
  assert.equal(updated.loaded.length,1);
  assert.deepEqual(updated.loaded[0].cells[63],cell);
  assert.notDeepEqual(original.cells[63],cell);
  assert.throws(()=>{ updated.loaded[0].cells[63].height=0; });
  terrain.set(-1,-1,{...cell});
  assert.deepEqual(terrain.stream(0,0),{loaded:[],unloaded:[]});
  const scroll=terrain.stream(1,0);
  assert.deepEqual(scroll.unloaded,['-1,-1','-1,0','-1,1']);
  assert.deepEqual(scroll.loaded.map(c=>c.id),['2,-1','2,0','2,1']);
  assert.deepEqual(terrain.stream(0,0).loaded[0],updated.loaded[0]);
  assert.throws(()=>terrain.stream(2**24,0));
  assert.deepEqual(terrain.stream(0,0),{loaded:[],unloaded:[]});
  terrain.set(-1,-1,null);
  assert.deepEqual(terrain.stream(0,0).loaded,[original]);
  assert.equal(terrain.snapshot().edits.length,0);
});

test('terrain saves contain canonical edits and a recipe, independent of streaming history',()=>{
  const recipe={seed:'route',size:12,scale:20},a=createTerrain(recipe),b=createTerrain(recipe);
  const edits=[p(-5,3),p(1,-7),p(0,-7)],cell={height:0,biome:'snow'};
  for (const {x,y} of edits) a.set(x,y,cell);
  a.stream(13,4);
  for (const {x,y} of edits.reverse()) b.set(x,y,cell);
  assert.deepEqual(a.snapshot(),b.snapshot());
  const save=copy(a.snapshot()),resumed=restoreTerrain(save);
  save.edits[0].cell.height=23;
  assert.deepEqual(resumed.snapshot(),a.snapshot());
  assert.deepEqual(resumed.stream(0,0).loaded,a.stream(0,0).loaded);
  resumed.set(0,-7,createTerrain(recipe).sample(0,-7));
  assert.equal(resumed.snapshot().edits.length,2);
  const edit=save.edits[0];
  for (const change of [{version:0},{edits:[edit,edit]},{edits:[{...edit,x:1.5}]},
    {edits:[{...edit,cell:{height:0,biome:'unknown'}}]},{size:0},{scale:0}])
    assert.throws(()=>restoreTerrain({...save,...change}));
});

const rules=(...tiles)=>tiles.map((edges,i)=>({id:String(i),edges:[...edges]}));
test('wave function collapse obeys pinned cells, shared edges and deterministic weights',()=>{
  const tiles=rules('0110','1001'),fixed=[{x:0,y:0,id:'1'}];
  const result=collapseTiles({seed:0,width:8,height:9,tiles,fixed});
  assert.equal(result.status,'solved');
  assert.equal(result.decisions,0);
  for (const [i,id] of result.cells.entries()) assert.equal(id,String(1-(i%8+Math.floor(i/8))%2));
  assert.equal(collapseTiles({seed:1,width:1,height:2,tiles,fixed:[...fixed,{x:0,y:1,id:'1'}]}).status,'impossible');
  const weighted={seed:123,width:8,height:8,tiles:rules('0000','0000')};
  weighted.tiles[0].weight=20;
  const fill=collapseTiles(weighted);
  assert.deepEqual(fill,collapseTiles(copy(weighted)));
  assert.ok(fill.cells.filter(id=>id==='0').length>48);
  assert.deepEqual(collapseTiles({...weighted,maxDecisions:1}),{status:'budget',decisions:1,cells:[]});
});

test('a failed branch backtracks and exhausted domains report a contradiction',()=>{
  const puzzle={width:3,height:3,seed:10,tiles:rules('0212','1010','2002','1010')};
  const result=collapseTiles(puzzle);
  assert.equal(result.status,'solved');
  assert.ok(result.decisions>result.cells.length);
  assert.ok(result.cells.every(id=>id==='1'||id==='3'));
  const impossible=collapseTiles({...puzzle,tiles:rules('1211','2002','0121','2110')});
  assert.equal(impossible.status,'impossible');
  assert.ok(impossible.decisions>0);
  assert.deepEqual(impossible.cells,[]);
});

test('invalid seeds, maps, terrain windows and collapse rules fail before unbounded allocation',()=>{
  for (const seed of [undefined,NaN,1.3,2**54,'','x'.repeat(129),[]])
    assert.throws(()=>createSeededRandom(seed));
  for (const generator of [generateDungeon,generateCave,generateCity]) {
    for (const changes of [{width:3},{height:-1},{width:1.2},{width:512,height:512}])
      assert.throws(()=>generator({...options,...changes}));
  }
  assert.throws(()=>validateConnectivity({width:2,height:1,rows:['..#']}));
  assert.throws(()=>validateConnectivity({width:2,height:1,rows:['.@']}));
  assert.throws(()=>generateDungeon({...options,roomSpan:2}));
  assert.throws(()=>generateCave({...options,density:NaN}));
  assert.throws(()=>generateCity({...options,blockSize:Infinity}));
  const terrain=createTerrain({seed:4,size:64});
  assert.throws(()=>terrain.stream(1,0,2));
  assert.throws(()=>terrain.chunk(-Infinity,1));
  assert.throws(()=>terrain.set(0,0,{height:256,biome:'water'}));
  const tiles=rules('1001');
  for (const bad of [{tiles:[]},{tiles:[...tiles,...tiles]},{tiles:rules('110')},
    {tiles:[{...tiles[0],weight:0}]},{maxDecisions:0},{fixed:[{x:0,y:0,id:'unknown'}]}])
    assert.throws(()=>collapseTiles({...options,tiles,...bad}));
});

test('simplex samples stay continuous across triangle boundaries and independent of order',()=>{
  const field=createSimplexNoise('fog'),same=createSimplexNoise('fog');
  assert.equal(field(0,0),0);
  assert.notEqual(field(1.32,-4.01),createSimplexNoise('rain')(1.32,-4.01));
  const recorded=[];
  for (let i=-120;i<=120;i++) {
    const u=i/17;
    assert.ok(Math.abs(field(u+.000001,u)-field(u-.000001,u))<.00005);
    recorded.push([u,field(u,-u)]);
  }
  for (const [u,value] of recorded.reverse()) assert.equal(same(u,-u),value);
  assert.throws(()=>field(0,NaN));
});

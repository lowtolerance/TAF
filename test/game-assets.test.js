import test from 'node:test';
import assert from 'node:assert/strict';
import {gameMapFromTiled,gameSpriteFromRGBA,loadGameAssets,packGameAssets} from '@lowtolerance/taf/game';
import {createRenderer2D} from '@lowtolerance/taf/2d';
import {Screen} from '@lowtolerance/taf/term/screen';
import {makeCaps} from '@lowtolerance/taf/term/caps';

function harbor() {
  return {
    version:1,
    sprites:{
      beacon:{
        glyph:'█',fg:11,rows:['Y '],palette:{Y:0xfab038},
        variants:{
          truecolor:{glyph:'*',fg:0xff8700},
          graphics:{rows:['RR'],palette:{R:0xff0000}},
        },
      },
      pilot:{glyph:'@',fg:15,variants:{indexed256:{fg:31,glyph:'P'}}},
    },
    maps:{pier:{cols:2,rows:1,tiles:['beacon'],cells:[0,-1]}},
  };
}

test('game assets default to CP437 cells, even without any pixel art',()=>{
  const assets = loadGameAssets(packGameAssets(harbor()));
  const {glyph,fg} = assets.cell('beacon');
  assert.deepEqual({glyph,fg},{glyph:'█',fg:11});
  const screen = new Screen(4,2), caps = makeCaps('ansi');
  screen.set(0,0,glyph,fg,0);
  const wire = caps.encode(screen.render(caps));
  assert.ok(wire.includes(0xdb));
  assert.doesNotMatch(caps.decode(wire),/(38|48);[25];/);
  assert.deepEqual(assets.cell('pilot'),{glyph:'@',fg:15});
  assert.deepEqual(assets.cell('pilot','indexed256'),{glyph:'P',fg:31});
  const r = createRenderer2D({width:1,height:1});
  assert.equal(r.begin().sprite(assets.sprite('pilot'),0,0).finish().pixels[0],0xffff);
});

test('one immutable pack feeds all four renderers and independent tile edits',()=>{
  const source = harbor(), pack = packGameAssets(source);
  source.sprites.beacon.palette.Y=0;
  source.maps.pier.cells[0]=-1;
  const assets = loadGameAssets(pack);
  assert.equal(assets.tile('pier',0,0),'beacon');
  assert.equal(assets.tile('pier',1,0),null);
  assert.throws(()=>assets.tile('pier',2,0));
  for (const [tier,fg,a,b] of [
    ['ansi16',11,65514,0],['indexed256',208,64875,0],
    ['truecolor',0x1ff8700,64903,0],['graphics',0x1ff8700,0xf800,0xf800],
  ]) {
    const cell = assets.cell('beacon',tier);
    assert.equal(cell.fg,fg);
    assert.ok(Object.isFrozen(cell));
    assert.equal(assets.sprite('beacon',tier),assets.sprite('beacon',tier));
    const r = createRenderer2D({width:4,height:1,tier});
    const map = assets.tilemap('pier',tier);
    map.set(1,0,0);
    assert.deepEqual([...r.begin().tiles(map).finish().pixels],[a,b,a,b]);
    const untouched = assets.tilemap('pier',tier);
    assert.deepEqual([...r.begin().tiles(untouched).finish().pixels],[a,b,0,0]);
    assert.equal(assets.tile('pier',1,0),null);
  }
});

test('reload validates references, indices and tile sizes for inactive tiers before publishing',()=>{
  const source = harbor(), assets = loadGameAssets(packGameAssets(source));
  const sprite = assets.sprite('beacon');
  const patch = source.maps.pier;
  patch.tiles.push('missing');
  assert.throws(()=>assets.reload(JSON.stringify(source)),/Unknown game asset/);
  patch.tiles[1]='lamp';
  source.sprites.lamp={glyph:'!',fg:1,rows:['XX'],palette:{X:0x330000},
    variants:{graphics:{rows:['X'],palette:{X:0x220000}}}};
  assert.throws(()=>assets.reload(JSON.stringify(source)),/equally sized/);
  delete source.sprites.lamp.variants;
  patch.cells[0]=2;
  assert.throws(()=>assets.reload(JSON.stringify(source)),/tile index/);
  assert.equal(assets.sprite('beacon'),sprite);
  assert.equal(assets.tile('pier',0,0),'beacon');
  patch.cells[0]=1;
  assets.reload(packGameAssets(source));
  assert.equal(assets.tile('pier',0,0),'lamp');
  assert.notEqual(assets.sprite('beacon'),sprite);
});

test('crop a decoded RGBA atlas without retaining source memory or flattening transparency',()=>{
  const pixels = new Uint8ClampedArray([
    0,0,0,0, 0,255,0,128, 255,0,0,127,
    0,0,0,0, 0,0,255,255, 0,255,0,255,
  ]);
  const image = {width:3,height:2,x:1,w:2,pixels,glyph:'%',fg:10};
  const raft = gameSpriteFromRGBA(image);
  pixels.fill(0);
  const assets = loadGameAssets(packGameAssets({version:1,sprites:{raft}}));
  const r = createRenderer2D({width:2,height:2,tier:'graphics'});
  const frame = r.begin({background:0xffffff}).sprite(assets.sprite('raft','graphics'),0,0).finish();
  assert.deepEqual([...frame.pixels],[0x07e0,0xffff,31,0x07e0]);
  for (const bad of [{w:3},{x:-1},{height:3},{pixels:[]},{w:0},{h:1.5}])
    assert.throws(()=>gameSpriteFromRGBA({...image,...bad}));
});

test('reject malformed packs, unsafe cells, bad palettes, unknown tiers and names',()=>{
  const source = harbor();
  for (const change of [
    {glyph:'\x1b'},{glyph:' '},{glyph:'※'},{glyph:'hi'},{fg:16},{fg:-1},
    {rows:['XX']},{palette:{}},{rows:['y'],palette:{x:1}},
    {variants:{indexed256:{fg:256}}},{variants:{truecolor:{fg:0x1000000}}},
    {variants:{graphics:{glyph:'猫'}}},{variants:{typo:{}}},{variants:null},
  ]) {
    source.sprites.pilot={glyph:'@',fg:14,...change};
    assert.throws(()=>packGameAssets(source));
  }
  assert.throws(()=>loadGameAssets(JSON.stringify({...harbor(),version:2})),/version/);
  assert.throws(()=>loadGameAssets(' '.repeat(4194305)),/pack size/);
  assert.throws(()=>loadGameAssets('{"version":1,"sprites":{"__proto__":{"glyph":"@","fg":14}}}'));
  const assets = loadGameAssets(packGameAssets(harbor()));
  assert.throws(()=>assets.cell('pilot','typo'));
  assert.throws(()=>assets.sprite('toString'));
  assert.throws(()=>assets.tilemap('unknown'));
});

test('animation clips advance by tick across tiers, clamp or loop and reload atomically',()=>{
  const source=harbor();
  const frames=[{sprite:'pilot',ticks:2},{sprite:'beacon',ticks:3}];
  source.animations={flash:{frames},land:{frames,loop:false}};
  const assets=loadGameAssets(packGameAssets(source));
  assert.deepEqual([0,1,2,4,5,7].map(t=>assets.frame('flash',t)),
    ['pilot','pilot','beacon','beacon','pilot','beacon']);
  assert.equal(assets.frame('land',100),'beacon');
  for (const tier of ['ansi16','indexed256','truecolor','graphics']) {
    assert.equal(assets.sprite(assets.frame('flash',2),tier),assets.sprite('beacon',tier));
  }
  assert.throws(()=>assets.frame('flash',-1));
  frames[1].sprite='missing';
  assert.throws(()=>assets.reload(JSON.stringify(source)));
  assert.equal(assets.frame('flash',2),'beacon');
  frames[1]={sprite:'beacon',ticks:0};
  assert.throws(()=>packGameAssets(source));
});

test('Tiled layer resolves explicit GIDs and rejects transforms and unbound tiles',()=>{
  const layer={type:'tilelayer',width:4,height:1,data:[99,0,42,99]};
  const map=gameMapFromTiled(layer,{99:'buoy',42:'boat'});
  assert.deepEqual(map,{cols:4,rows:1,tiles:['buoy','boat'],cells:[0,-1,1,0]});
  const assets=loadGameAssets(packGameAssets({version:1,
    sprites:{buoy:{glyph:'!',fg:9},boat:{glyph:'V',fg:15}},maps:{port:map}}));
  assert.equal(assets.tile('port',2,0),'boat');
  assert.throws(()=>gameMapFromTiled(layer,{42:'boat'}),/unbound/);
  assert.throws(()=>gameMapFromTiled({...layer,data:[0x80000001,0,0,0]},{}),/transform/);
});

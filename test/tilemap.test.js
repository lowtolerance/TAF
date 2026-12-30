import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createElement as h, createSurface, createTilemap, createView, decodeFrames, draw, prepareFrame, Surface,
} from '@lowtolerance/taf';
import { renderPlain } from '@lowtolerance/taf/ui/semantics';
import { Screen } from '@lowtolerance/taf/term/screen';
import { makeCaps } from '@lowtolerance/taf/term/caps';

function art(...lines) {
  const frame = createSurface(lines[0].length,lines.length);
  lines.forEach((line,y)=>frame.put(0,y,line));
  return frame;
}

const point = prepareFrame(art('@'));
const ship = {id:'ship',x:0,y:0,frame:point};
const make = options => createTilemap({cols:3,rows:1,width:3,height:1,tiles:[art('.')],cells:[0,0,0],...options});
const band = (w,y,h) => ({x:0,y,w,h});

test('camera clips tiles in cells, preserving offscreen edits, holes and viewport storage on resize',()=>{
  const tile = art('ab','cd'), cells = new Int16Array([0,0,-1,0]);
  const map = make({cols:2,rows:2,width:2,height:2,tiles:[tile],cells});
  const {frame} = map;
  cells.fill(-1);
  tile.erase();
  assert.deepEqual(map.paint({x:1,y:1}),[band(2,0,2)]);
  assert.equal(frame.ch.join(''),'dc a');
  assert.deepEqual([...frame.coverage],[255,255,0,255]);
  map.set(0,1,0);
  assert.deepEqual(map.paint({x:1,y:1}),[band(2,1,1)]);
  assert.equal(frame.ch.join(''),'dcba');
  map.set(0,1,0);
  assert.deepEqual(map.paint({x:1,y:1}),[]);
  assert.deepEqual(map.paint({x:-1,y:-1}),[band(2,0,2)]);
  assert.equal(frame.ch.join(''),'   a');
  map.set(1,1,-1);
  assert.deepEqual(map.paint({x:-1,y:-1}),[]);
  map.resize(4,4);
  assert.equal(map.frame,frame);
  assert.deepEqual(map.paint(),[band(4,0,4)]);
  assert.equal(frame.ch.join(''),'ababcdcdab  cd  ');
});

test('motion restores dirty rows under a moving sprite and merges adjacent bands',()=>{
  const map = make({height:5});
  const sprites = [ship];
  map.paint({sprites});
  assert.equal(map.frame.ch.slice(0,3).join(''),'@..');
  assert.deepEqual(map.paint({sprites}),[]);
  sprites[0] = {...ship,y:4};
  assert.deepEqual(map.paint({sprites}),[band(3,0,1),band(3,4,1)]);
  assert.equal(map.frame.ch.join(''),'...         @  ');
  sprites[0].y = 3;
  assert.deepEqual(map.paint({sprites}),[band(3,3,2)]);
  assert.deepEqual(map.paint(),[band(3,3,1)]);
  assert.equal(map.frame.coverage[9],0);
  assert.deepEqual(map.paint({sprites:[{...ship,x:3}]}),[]);
  assert.equal(map.hitTest(3,0),undefined);
});

test('written spaces cover, holes pass through, and mutable art and masks are sampled again',()=>{
  const map = make();
  const frame = createSurface(3,1), mask = Uint8Array.of(255,255,0);
  frame.set(0,0,' ',1,4);
  frame.set(2,0,'#');
  const sprites = [{...ship,frame,mask}];
  map.paint({sprites});
  assert.equal(map.frame.ch.join(''),' ..');
  assert.equal(map.frame.bg[0],4);
  assert.deepEqual(map.paint({sprites}),[]);
  mask[2] = 255;
  assert.deepEqual(map.paint({sprites}),[band(3,0,1)]);
  assert.equal(map.frame.ch.join(''),' .#');
  sprites[0].transparentSpaces = true;
  map.paint({sprites});
  assert.equal(map.frame.ch.join(''),'..#');
  frame.set(1,0,'!');
  map.paint({sprites});
  assert.equal(map.frame.ch.join(''),'.!#');
});

test('stable z order and rectangular hits honor camera offsets and passive overlays',()=>{
  const map = make();
  const upper = {id:'upper',frame:art('++'),x:1,y:1,mask:Uint8Array.of(0,255),zIndex:1};
  const lower = {id:'lower',frame:art('--'),x:1,y:1,zIndex:0};
  const view = {x:1,y:1,sprites:[upper,lower]};
  map.paint(view);
  assert.equal(map.frame.ch.join(''),'-+ ');
  assert.equal(map.hitTest(0,0),'upper');
  assert.equal(map.hitTest(2,0),undefined);
  upper.pointerEvents = 'none';
  assert.deepEqual(map.paint(view),[]);
  assert.equal(map.hitTest(1,0),'lower');
  upper.pointerEvents = 'auto';
  upper.zIndex = 0;
  map.paint(view);
  assert.equal(map.frame.ch.join(''),'-- ');
  assert.equal(map.hitTest(1,0),'lower');
  map.resize(4,2);
  assert.equal(map.hitTest(0,0),undefined);
});

test('wide pairs survive camera clipping, partial masks and a sprite covering the continuation',()=>{
  const wide = createSurface(2,1);
  wide.set(0,0,'界',4,2);
  const map = make({cols:2,cells:[0,0],width:2,tiles:[wide]});
  map.paint({x:1});
  assert.deepEqual(map.frame.ch,[' ',' ']);
  assert.deepEqual([...map.frame.fg],[4,4]);
  map.resize(4,1);
  map.paint({sprites:[{...ship,x:1}]});
  assert.deepEqual(map.frame.ch,[' ','@','界','']);
  map.paint();
  assert.deepEqual(map.frame.ch,['界','','界','']);
  map.paint({sprites:[{...ship,x:1,frame:wide,mask:Uint8Array.of(255,0)}]});
  assert.deepEqual(map.frame.ch,['界','','界','']);
  map.paint({sprites:[{...ship,x:1,frame:wide}]});
  assert.deepEqual(map.frame.ch,[' ','界','',' ']);

  // The old right edge must not suppress repairs inside the wider viewport.
  const growing = make({cols:2,cells:[0,0],width:1,tiles:[wide]});
  growing.paint();
  growing.resize(4,1);
  growing.paint({sprites:[{...ship,frame:{...point,coverage:undefined}}]});
  assert.deepEqual(growing.frame.ch,['@',' ','界','']);
});

test('the viewport reuses the ordinary Surface diff and terminal codecs with no bitmap escapes',()=>{
  const {frames} = decodeFrames({version:1,kind:'sprite',cols:1,rows:1,frames:[{durationMs:100,data:'■'}]});
  for (const profile of ['ansi','modern']) {
    const map = make({cells:[0,-1,0]}), screen = new Screen(5,1), caps = makeCaps(profile);
    function render(x) {
      map.paint({sprites:[{...ship,x,frame:frames[0]}]});
      screen.fill(0,0,5,1,'!');
      draw(screen,h(Surface,{x:1,frame:map.frame}));
      const wire = caps.encode(screen.render(caps));
      const output = caps.decode(wire);
      assert.doesNotMatch(output,/\x1b(?:P|_G)/);
      return {wire,output};
    }
    const {wire,output} = render(0);
    assert.equal(screen.ch.join(''),'!■!.!');
    assert.match(output,/■/);
    if (profile==='ansi') assert.ok(wire.includes(0xfe));
    assert.equal(render(0).wire.length,0);
    assert.ok(render(2).wire.length>0);
    assert.equal(screen.ch.join(''),'!.!■!');
  }
});

test('invalid input leaves prior art, hits and pending changes intact',()=>{
  const map = make();
  map.paint({sprites:[ship]});
  map.set(2,0,-1);
  assert.throws(()=>map.set(3,0,0),RangeError);
  assert.throws(()=>map.set(1,0,1),RangeError);
  assert.throws(()=>map.resize(512,513),RangeError);
  assert.throws(()=>map.paint({x:0.5}),RangeError);
  assert.throws(()=>map.paint({sprites:[ship,ship]}),/unique/);
  assert.throws(()=>map.paint({sprites:[{...ship,mask:new Uint8Array(0)}]}),/mask/);
  assert.throws(()=>map.paint({sprites:[{...ship,frame:{...point,ch:['\x1b']}}]}),/glyph/);
  assert.equal(map.frame.ch.join(''),'@..');
  assert.equal(map.hitTest(0,0),'ship');
  assert.deepEqual(map.paint({sprites:[ship]}),[band(3,0,1)]);
  assert.equal(map.frame.ch.join(''),'@. ');
});

test('map, viewport, tiles, sprites and damage have independent bounds',()=>{
  assert.throws(()=>make({cols:513,rows:512,cells:undefined}),/grid/);
  assert.throws(()=>make({width:undefined}),/surface/);
  assert.throws(()=>make({width:513,height:512}),/surface/);
  assert.throws(()=>make({cells:[0,0,65536]}),/index/);
  assert.throws(()=>make({tiles:[point,art('XX')]}),/dimensions/);
  assert.throws(()=>make({tiles:Array(257).fill(point)}),/tiles/);
  const large = {cols:512,rows:513};
  assert.throws(()=>make({tiles:[large]}),/budget/);
  const map = make({cols:1,rows:150,width:1,height:150,cells:undefined});
  assert.throws(()=>map.paint({sprites:Array(257).fill(ship)}),/sprites/);
  assert.throws(()=>map.paint({sprites:[{...ship,frame:large}]}),/budget/);
  map.paint();
  for (let i=0;i<150;i+=2) map.set(0,i,0);
  assert.deepEqual(map.paint(),[band(1,0,150)]);
  assert.equal(map.frame.ch.join(''),'. '.repeat(75));
});

test('the host keeps keyboard, plain descriptions and pointer ownership across camera changes',async t=>{
  const map = make(), screen = new Screen(40,14), view = createView({pointer:true});
  t.after(()=>view.dispose());
  const events = [];
  function show(x) {
    map.paint({x,sprites:[{...ship,x:1}]});
    view.draw(screen,h(Surface,{
      id:'harbor',x:5,y:2,w:3,h:1,frame:map.frame,focusable:true,
      describe:()=>'Inspect ship with Enter',
      onKey:e=>{ if (e.key.name==='enter') events.push('ship'); },
      onPointer:e=>{ if (e.action==='click') events.push(map.hitTest(e.col,e.row)); },
    }));
  }
  show(0);
  assert.match(renderPlain(view.describe()),/Inspect ship with Enter/);
  assert.equal(view.focused,'harbor');
  await view.dispatch({name:'enter'});
  const send = (action,revision=view.revision)=>view.dispatchPointer({
    kind:'pointer',action,col:6,row:2,revision,shift:false,alt:false,ctrl:false,button:0,deltaRows:0,
  });
  await send('press');
  await send('release');
  const old = view.revision;
  await send('press');
  view.invalidatePointer();
  show(1);
  await send('release',old);
  assert.deepEqual(events,['ship','ship']);
});

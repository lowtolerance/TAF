import test from 'node:test';
import assert from 'node:assert/strict';
import {createScene,createViewport3D} from '@lowtolerance/taf/3d';
import {presentationTier} from '@lowtolerance/taf/ui/progressive';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen} from '@lowtolerance/taf/term/screen';
import {bitmapSurface,rasterFrame} from '@lowtolerance/taf/term/bitmap';

function fixture() {
  const s=createScene({fog:0x191728,ambient:.84});
  s.box(0,-1,4,18,.2,16,0x463556);
  s.box(0,0,4,2,2,.2,0x10e4cf);
  s.light(-1,1,2,0xff7300,5,1);
  return s;
}
for(const [tier,caps,limit] of [
  ['ansi16',makeCaps('ansi'),16],['indexed256',makeCaps('modern',{color:256}),256],
  ['truecolor',makeCaps('modern'),0x2000000],
]) test('3D '+tier+' on a TAF Screen at both grid sizes',()=>{
  const scene=fixture();
  for(const [cols,rows] of [[40,14],[80,25]]) {
    const screen=new Screen(cols,rows);
    assert.equal(presentationTier(caps),tier);
    const view=createViewport3D({tier,cols,rows});
    const label={text:'TEST',x:0,y:0,z:3.8};
    const frame=view.render(scene,{},[label]);
    assert.ok(frame.chars.join('').includes('TEST'));
    frame.paint(screen);
    assert.ok(screen.fg.every(i=>i>=0&&i<limit));
    assert.ok(screen.bg.every(i=>i>=0&&i<(limit===16?8:limit)));
    const raw=screen.render(caps);
    const bytes=caps.encode(raw);
    assert.equal(caps.decode(bytes),raw);
    assert.ok(bytes.length>cols*rows);
    const colors=new Set([...frame.fg,...frame.bg]);
    assert.ok(colors.size>=4);
    if(tier==='ansi16') assert.doesNotMatch(raw,/\b[34]8;[25];/);
    if(tier==='indexed256') assert.match(raw,/\b[34]8;5;/);
    if(tier==='truecolor') assert.match(raw,/\b[34]8;2;/);
    frame.paint(screen); assert.equal(screen.render(caps),'');
    const blocked=view.render(scene,{},[{...label,z:6}]);
    assert.equal(blocked.chars.join('').includes('TEST'),false);
    view.render(scene,{yaw:.45}).paint(screen);
    assert.ok(screen.render(caps).length>0);
    console.log(tier,cols,rows,bytes.length,'wire bytes');
  }
});
test('3D graphics uses independently granted Kitty or Sixel and releases cleanly',()=>{
  const view=createViewport3D({tier:'graphics',width:192,height:108});
  const {width,height,rgba}=view.render(fixture());
  const frame=rasterFrame({width,height,sample(x,y){
    const k=4*(y*width+x);
    return rgba[k]<<16|rgba[k+1]<<8|rgba[k+2];
  }});
  for(const mode of ['kitty','sixel']){
    const caps=makeCaps('modern',{kittyGraphics:true,sixel:true,cellWidth:8,cellHeight:16});
    const surface=bitmapSurface(caps,mode);
    assert.equal(presentationTier(caps,surface.mode),'graphics');
    const wire=surface.draw(frame,80,25);
    assert.ok(wire.includes(mode==='kitty'?'\x1b_G':'\x1bP'));
    assert.ok(surface.clear().length>0);
    assert.equal(surface.clear(),'');
    console.log(mode,wire.length,'wire bytes');
    const denied=bitmapSurface({...caps,graphicsDisabled:true},mode);
    assert.equal(denied.draw(frame,80,25),'');
    assert.equal(presentationTier(caps,denied.mode),'truecolor');
  }
});
test('3D rejects invalid dimensions and inert label content',()=>{
  assert.throws(()=>createViewport3D({tier:'bad'}),RangeError);
  assert.throws(()=>createViewport3D({cols:1e8}),RangeError);
  const frame=createViewport3D().render(fixture(),{},[{x:0,y:0,z:2,text:'\x1b[2J'}]);
  assert.ok(!frame.chars.includes('\x1b'));
});

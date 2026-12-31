import test from 'node:test';
import assert from 'node:assert/strict';
import {Bitmap,createElement as h,runView,blockPair} from '@lowtolerance/taf';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {Canvas,Painter,VGA} from '@lowtolerance/taf/term/painter';
import {paint} from '@lowtolerance/taf/term/mci';
import {Screen} from '@lowtolerance/taf/term/screen';
import {makeCaps,PALETTE16} from '@lowtolerance/taf/term/caps';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {TerminalSession} from '@lowtolerance/taf/session';
import {captureApp} from '@lowtolerance/taf/testing';
import {rasterCells} from '../src/term/raster-cells.js';

const ansi=makeCaps('ansi');
const vga565=PALETTE16.map(([r,g,b])=> (r>>3)<<11 | (g>>2)<<5 | b>>3);
function readPairs(bytes) {
  const painter=new Painter(new Canvas(16,17),{height:17,classic:true,ice:false});
  paint(painter,decodeCP437(bytes),{mode:'none',ansi:true});
  const {fg,bg,ch}=painter.target;
  for(let top=0;top<16;top++) for(let bottom=0;bottom<16;bottom++) {
    const i=16*top+bottom, f=VGA.indexOf(fg[i]), b=VGA.indexOf(bg[i]);
    assert.ok(b>=0 && b<=7);
    const visible=ch[i]==='▀'?[f,b]:ch[i]==='▄'?[b,f]:ch[i]==='█'?[f,f]:ch[i]===' '?[b,b]:null;
    assert.deepEqual(visible,[top,top>7 && bottom>7 && top!==bottom?bottom-8:bottom],top+'/'+bottom);
  }
}

test('all 256 VGA pairs survive a classic byte stream with the declared bright-ink policy',async t=>{
  const screen=new Screen(16,17);
  const frame={width:16,height:34,pitch:19,pixels:new Uint16Array(19*34).fill(0xffff)};
  for(let top=0;top<16;top++) for(let bottom=0;bottom<16;bottom++) {
    const cell=blockPair(top,bottom);
    assert.ok(Object.isFrozen(cell));
    screen.set(bottom,top,cell.ch,cell.fg,cell.bg);
    frame.pixels[38*top+bottom]=vga565[top];
    frame.pixels[38*top+bottom+19]=vga565[bottom];
  }
  assert.deepEqual(blockPair(15,11,1),{ch:'▀',fg:15,bg:1});
  for (const pair of [[1,-1],[16,1],[2,1.5],[15,15,8]]) assert.throws(()=>blockPair(...pair),RangeError);
  readPairs(ansi.encode(screen.render(ansi)));
  const wire=new MemoryTransport({cols:16,rows:17,caps:ansi});
  const session=new TerminalSession(wire);
  t.after(()=>session.close());
  assert.equal(adaptiveDisplay(session).present(frame),'blocks');
  readPairs(Buffer.concat(wire.take()));
  const view=ui=>runView(ui,()=>h(Bitmap,{frame,describe:()=>'Two ink samples per cell'}));
  const {wireBase64}=await captureApp(view,{cols:16,rows:17,profile:'ansi'});
  readPairs(Buffer.from(wireBase64,'base64'));
});

function render(frame,color,history={},cols=1,halfRows=2) {
  const cells=[];
  rasterCells(frame,cols,halfRows,0,{color,history},(x,y,ch,fg,bg)=>cells.push({x,y,ch,fg,bg}));
  return cells;
}
function source(width,height,fn,pitch=width) {
  const pixels=new Uint16Array(pitch*height).fill(0xf81f);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) pixels[y*pitch+x]=fn(x,y);
  return {width,height,pitch,pixels};
}

test('mirrored verticals retain the bright side, horizontal edges and odd pitch survive shrink',()=>{
  for (const color of [16,256,'truecolor']) {
    const left=source(4,4,x=>x<2?65535:0,7);
    const right=source(4,4,x=>x<2?0:65535,7);
    for (const [frame,whiteLeft] of [[left,true],[right,false]]) {
      const [cell]=render(frame,color);
      assert.ok(['▌','▐'].includes(cell.ch));
      const visible=cell.ch==='▌'?[cell.fg,cell.bg]:[cell.bg,cell.fg];
      assert.equal(visible[0]>visible[1],whiteLeft);
      assert.deepEqual(render(frame,color),render(source(4,4,x=>left.pixels[x]^(whiteLeft?0:65535)),color));
    }
    const [horizontal]=render(source(4,4,(_,y)=>y<2?65535:0),color);
    assert.equal(horizontal.ch,'▀');
    assert.deepEqual(render(source(4,4,(x,y)=>(x+y)%2?65535:0),color),
      render(source(4,4,(x,y)=>(x+y)%2?0:65535),color));
    const odd=source(7,5,(x,y)=>x===6 || y===4?65535:0,11);
    assert.notDeepEqual(render(odd,color),render(source(7,5,()=>0),color));
  }
});

test('motion history is local, bounded and resets on a color or geometry change',()=>{
  const state={};
  const tile=g=>source(4,4,x=>x<2?g<<5:65535);
  const changed=Array.from({length:62},(_,i)=>i+1).find(i=>
    render(tile(i),256)[0].fg!==render(tile(i+1),256)[0].fg);
  assert.ok(changed);
  const first=render(tile(changed),256,state);
  assert.deepEqual(render(tile(changed+1),256,state),first);
  assert.notDeepEqual(render(tile(changed+1),256,{}),first);
  assert.notDeepEqual(render(tile(63),256,state),first);
  assert.equal(state.last.length,2);
  render(tile(0),16,state,2);
  assert.equal(state.last.length,4);
  assert.deepEqual(render(tile(changed+1),256,state),render(tile(changed+1),256,{}));
  render(tile(0),16,state,4,4);
  assert.equal(state.last,null);
});

for(const cells of [false,true]) test('resize cannot flush a cleared grid ahead of the app redraw, cells='+cells,t=>{
  const wire=new MemoryTransport({cols:40,rows:14,cells,capacity:1});
  const session=new TerminalSession(wire);
  t.after(()=>session.close());
  session.screen.put(0,0,'accepted');
  session.flush();
  session.screen.put(0,0,'deferred');
  session.flush();
  wire.resize(72,24);
  assert.equal(wire.take().length,1);
  assert.equal(wire.take().length,0);
  session.screen.put(0,0,'Live controls');
  session.flush();
  const [frame]=wire.take();
  assert.match(cells?frame.ch.join(''):frame.toString(),/Live.*controls/);
});

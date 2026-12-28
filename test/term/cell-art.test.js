import assert from 'node:assert/strict';
import test from 'node:test';
import xterm from '@xterm/headless';
import {Screen,rgb} from '@lowtolerance/taf/term/screen';
import {makeCaps,colorSgr,sameColor} from '@lowtolerance/taf/term/caps';
import {clientCaps} from '@lowtolerance/taf/term/client';

const shapes=' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█';
const {Terminal}=xterm;
const colors=[rgb(18,135,244),rgb(215,45,111)];
const parser=()=>new Terminal({cols:40,rows:8,allowProposedApi:true});
const write=(term,wire)=>new Promise(resolve=>term.write(wire,resolve));
function maskColors(cell) {
  const mask=shapes.indexOf(cell.getChars() || ' ');
  assert.ok(mask>=0);
  return Array.from({length:4},(_,n)=>mask&(1<<n) ? cell.getFgColor():cell.getBgColor());
}
for (const depth of [16,256,'truecolor']) test('balanced wire preserves all quadrant colors and real diff at '+depth,async t=>{
  const caps=makeCaps('modern',{color:depth});
  const native={...caps,cellArt:'native'};
  const a=new Screen(40,8),b=new Screen(40,8);
  const ta=parser(),tb=parser();t.after(()=>{ta.dispose();tb.dispose()});
  for(const s of [a,b]) {
    s.put(0,0,shapes,{fg:colors[0],bg:colors[1]});
    s.put(0,1,'─│┌┐└┘╬░▒▓',{fg:2,bg:4});
    s.put(0,2,'▀█',{fg:2,bg:4,at:32});
    s.put(0,3,'▀█',{bg:4});
    s.put(0,4,'界!');
  }
  const logical=a.snapshot();
  await write(ta,a.render(caps)); await write(tb,b.render(native));
  const compare=()=>{
    for(let i=0;i<16;i++) assert.deepEqual(maskColors(ta.buffer.active.getLine(0).getCell(i)),maskColors(tb.buffer.active.getLine(0).getCell(i)),shapes[i]);
    for(let y=1;y<5;y++) assert.equal(ta.buffer.active.getLine(y).translateToString(true),tb.buffer.active.getLine(y).translateToString(true));
  };
  compare();assert.deepEqual(a.snapshot(),logical);
  assert.equal(ta.buffer.active.getLine(0).getCell(15).getChars(),' ');
  assert.equal(ta.buffer.active.getLine(0).getCell(3).getChars(),'▄');
  for(const s of [a,b]) {s.set(15,0,'▛',colors[1],colors[0]);s.set(5,0,'A',2,4)}
  await write(ta,a.render(caps)); await write(tb,b.render(native));
  assert.equal(ta.buffer.active.getLine(0).getCell(5).getChars(),'A');
  assert.deepEqual(maskColors(ta.buffer.active.getLine(0).getCell(15)),maskColors(tb.buffer.active.getLine(0).getCell(15)));
  assert.equal(a.render(caps),'');
  await write(ta,a.render(native));
  assert.equal(ta.buffer.active.getLine(0).getCell(15).getChars(),'▛');
});
test('solid compatibility avoids explicit-color block and line glyphs without changing logical screen',async t=>{
  const s=new Screen(40,8),term=parser();t.after(()=>term.dispose());
  const caps=clientCaps(makeCaps('web'),{cellArt:'solid'});
  s.put(0,0,shapes+'░▒▓▁▉▔▕🬀',{fg:rgb(240,100,40),bg:rgb(0,0,0)});
  s.put(0,1,'┌─┬─┐│╬╱╲╳',{fg:7,bg:0});
  s.put(0,2,'Text █',{fg:7,bg:0}); const original=s.snapshot();
  await write(term,s.render(caps));
  assert.equal(term.buffer.active.getLine(0).translateToString(true).trim(),'');
  assert.equal(term.buffer.active.getLine(0).getCell(1).getBgColor(),0x3c190a);
  assert.equal(term.buffer.active.getLine(0).getCell(15).getBgColor(),0xf06428);
  assert.equal(term.buffer.active.getLine(0).getCell(17).getBgColor(),0x783214);
  assert.equal(term.buffer.active.getLine(1).translateToString(true),'+-+-+|+/\\X');
  assert.equal(term.buffer.active.getLine(2).translateToString(true).trim(),'Text');
  assert.deepEqual(s.snapshot(),original); assert.equal(s.render(caps),'');
  assert.throws(()=>clientCaps(makeCaps('modern'),{cellArt:'missing'}),RangeError);
});
test('classic glyph bytes and SGR remain native even when a solid mode is requested',()=>{
  const a=new Screen(40,8), b=new Screen(40,8);
  for(const s of [a,b])s.put(0,0,'▀▄█░▒▓╔═╗',{fg:15,bg:1});
  const caps=makeCaps('ansi'), out=caps.encode(a.render(caps));
  assert.deepEqual(out,caps.encode(b.render({...caps,cellArt:'solid'})));
  assert.ok(out.includes(0xdf)&&out.includes(0xdb)&&out.includes(0xb0));
  assert.doesNotMatch(out.toString('latin1'),/[34]8;[25];/);
});
test('256-color projection uses the actual gray ramp and the diff agrees',()=>{
  const caps=makeCaps('modern',{color:256});
  assert.equal(colorSgr(rgb(128,128,128),false,caps),'38;5;244');
  assert.equal(colorSgr(rgb(128,128,128),true,caps),'48;5;244');
  assert.equal(colorSgr(rgb(255,0,0),false,caps),'38;5;196');
  assert.ok(sameColor(rgb(128,128,128),rgb(129,129,129),caps));
  assert.equal(sameColor(rgb(128,128,128),rgb(150,150,150),caps),false);
});

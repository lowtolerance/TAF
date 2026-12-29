import assert from 'node:assert/strict';
import test from 'node:test';
import {presentationTier,createProgressiveTheme,themes,createElement as h,draw} from '@lowtolerance/taf';
import {Screen,hex} from '@lowtolerance/taf/term/screen';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {graphicsMode,adaptiveDisplay,rasterFrame} from '@lowtolerance/taf/term/bitmap';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {geometry} from '../src/ui/responsive.js';

const ansi16={base:{fg:7,bg:0},title:{fg:14},selected:{fg:0,bg:7}};
const choose=createProgressiveTheme({ansi16,indexed256:{title:{fg:81}},
  truecolor:{title:{fg:hex('#65eed0')}},graphics:{title:{at:1}}});
const indexed=makeCaps('modern',{color:256}), rgb=makeCaps('modern');
test('native palette, inherited styles, plain mode and per-caller graphics are independent',()=>{
  const classic=makeCaps('ansi');
  assert.equal(presentationTier(), 'ansi16');
  assert.equal(presentationTier({...rgb,kittyGraphics:true}), 'truecolor');
  assert.equal(presentationTier({...rgb,kittyKeyboard:true}), 'truecolor');
  assert.equal(presentationTier(indexed,'sixel'),'graphics');
  assert.equal(presentationTier({...rgb,graphicsDisabled:true},'kitty'),'truecolor');
  assert.equal(presentationTier({...rgb,cells:true},'kitty'),'truecolor');
  assert.equal(presentationTier(classic,'web'),'ansi16');
  assert.equal(choose({...rgb,plain:true},'kitty'),themes.mono);
  assert.throws(()=>createProgressiveTheme({truecolor:ansi16}),TypeError);
  assert.throws(()=>createProgressiveTheme({ansi16,graphics:{bad:{fg:7}}}),TypeError);
  assert.deepEqual(choose(indexed,'sixel').title,{fg:81,at:1});
  assert.deepEqual(choose(indexed).title,{fg:81});
  assert.equal(choose(rgb,'kitty').title.fg,hex('#65eed0'));
  assert.ok(Object.isFrozen(choose(classic).title));
  for (const [caps,tier,style] of [[classic,'ansi16',/1;36;40/],[indexed,'indexed256',/38;5;81/],[rgb,'truecolor',/38;2;101;238;208/]]) {
    const screen=new Screen(22,5), theme=choose(caps);
    assert.equal(presentationTier(caps),tier);
    assert.deepEqual(theme.selected,ansi16.selected);
    draw(screen,h('box',{theme,title:'Title'}));
    assert.match(screen.render(caps),style);
    assert.deepEqual(geometry(80,24,{level:{client:{color:caps.color}}},caps).active,['level']);
  }
  assert.throws(()=>geometry(80,25,{x:{client:{color:24}}},rgb),TypeError);
});

for (const [label,caps,mode] of [
  ['classic',makeCaps('ansi',{kittyGraphics:true}),'text'],['indexed',indexed,'text'],
  ['RGB',rgb,'text'],['Kitty',makeCaps('modern',{kittyGraphics:true}),'kitty'],
  ['Sixel',makeCaps('modern',{color:256,sixel:true,cellWidth:8,cellHeight:16}),'sixel'],
  ['declined',makeCaps('modern',{kittyGraphics:true,graphicsDisabled:true}),'text'],
]) test(label+' submits its text frame and builds detail only when usable',t=>{
  const wire=new MemoryTransport({caps,cols:80,rows:25}), s=new TerminalSession(wire);
  t.after(()=>s.close());
  const out=adaptiveDisplay(s,{request:'auto'}), area={x:1,y:1,w:8,h:4};
  let calls=0;
  const detail=()=>{calls++;return rasterFrame({width:8,height:4,sample:()=>0x33ee22})};
  s.screen.put(1,1,'Fallback',choose(caps).title);
  s.flush();
  assert.match(Buffer.concat(wire.take()).toString('latin1'),/Fallback/);
  assert.equal(graphicsMode(caps,'auto'),mode);
  assert.equal(out.presentRegion(detail,{...area,w:80}),'skipped');
  assert.equal(calls,0);
  assert.equal(out.presentRegion(detail,area),mode);
  const bytes=Buffer.concat(wire.take()).toString('latin1');
  if(mode==='text') assert.equal(bytes,'');
  else assert.match(bytes,mode==='kitty'?/\x1b_Ga=T/:/\x1bP0;0;0q/);
  assert.equal(calls,Number(mode!=='text'));
  s.flush();
  if(mode!=='text'){
    assert.match(Buffer.concat(wire.take()).toString('latin1'),mode==='kitty'?/Ga=d/:/8X/);
    assert.equal(out.presentRegion(()=>{wire.caps={...caps,graphicsDisabled:true};return detail()},area),'text');
    assert.equal(wire.take().length,0);
  }
});

import {runApp} from '@lowtolerance/taf/runtime';
test('app views see the negotiated mode without gaining transport access',async()=>{
  for (const [overrides,expected] of [
    [{},'text'],[{kittyGraphics:true},'kitty'],
    [{sixel:true,cellWidth:8,cellHeight:16},'sixel'],
    [{sixel:true},'text'],[{kittyGraphics:true,graphicsDisabled:true},'text'],
    [{kittyGraphics:true,color:16},'text'],[{kittyGraphics:true,encoding:'cp437'},'text']
  ]) {
    const wire=new MemoryTransport({caps:makeCaps('modern',overrides)});
    const session=new TerminalSession(wire);
    try {
      await runApp(session,async ui=>{
        assert.equal(ui.capabilities.graphicsMode,expected);
        assert.equal(ui.tryBitmap,undefined);
        assert.ok(Object.isFrozen(ui.capabilities));
      });
    } finally {session.close();}
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import xterm from '@xterm/headless';
import {Screen, rgb, REVERSE} from '../../src/term/screen.js';
import {makeCaps} from '../../src/term/caps.js';
import {TerminalSession} from '../../src/session/index.js';
import {MemoryTransport} from '../../src/transport/memory.js';
import {runApp} from '../../src/runtime/index.js';

for (const color of [16,256,'truecolor']) test('compact tile packets retain color, wrap, text and wide-cell boundaries at '+color, async t=>{
  const caps=makeCaps(color===16?'ansi':'modern',{color,cellArt:'native'});
  const s=new Screen(40,10);
  const term=new xterm.Terminal({cols:40,rows:10,allowProposedApi:true});
  t.after(()=>term.dispose());
  const palette=color===16?[2,10,14,7]:color===256?[33,111,234,200]:
    [rgb(1,2,3),rgb(254,34,160),rgb(5,70,10),rgb(180,83,245)];
  for(let k=0;k<5;k++){
    for(let y=0;y<10;y++) for(let x=0;x<40;x++){
      if(k && (x+y+k)%3===1) continue;
      const j=(x+2*y+k)%4;
      s.set(x,y,'░▄▀▒'[j],palette[j],(j+3)%8);
    }
    s.put(15,4,color===16?'HUD':'界Z',{fg:3,bg:6,at:REVERSE});
    s.showCursor(8,7);
    const packet=caps.encode(s.render(caps));
    if(!k)assert.ok(packet.length<400*(color===16?6:12));
    await new Promise(done=>term.write(caps.decode(packet),done));
    assert.equal(term.buffer.active.cursorX,8);
    assert.equal(term.buffer.active.cursorY,7);
    for(let i=0;i<400;i++){
      const c=term.buffer.active.getLine(Math.floor(i/40)).getCell(i%40);
      if(i===399 && color===16){assert.equal(c.getChars(),'');continue;}
      assert.equal(c.getChars(),s.ch[i]);
      if(!s.ch[i])continue;
      assert.equal(!!c.isInverse(),!!s.at[i]);
      assert.equal(c.getFgColor()+(color===16 && c.isBold()?8:0),s.fg[i]&0xffffff);
      assert.equal(c.getBgColor(),s.bg[i]);
    }
    assert.equal(s.render(caps),'');
  }
});

test('one app observes changing grants and body colors without stale or cross-caller state', async t=>{
  const tr=new MemoryTransport({caps:makeCaps('modern',{kittyGraphics:true})});
  const session=new TerminalSession(tr);
  t.after(()=>session.close());
  await runApp(session,async ui=>{
    const first=ui.capabilities;
    assert.equal(first.graphicsMode,'kitty');
    for(const color of [16,256,'truecolor']){
      tr.caps=makeCaps('modern',{color});
      tr.reducedMotion=color===16;
      assert.equal(ui.capabilities.color,color);
      assert.equal(ui.capabilities.graphicsMode,'text');
      assert.equal(ui.reducedMotion,tr.reducedMotion);
      ui.screen.set(0,0,'▀',rgb(239,1,45),7);
      ui.flush();
      assert.ok(Buffer.concat(tr.take()).includes('\x1b[2J'));
    }
    tr.caps=makeCaps('modern',{sixel:true,cellWidth:8,cellHeight:16});
    assert.equal(ui.capabilities.graphicsMode,'sixel');
    assert.equal(first.graphicsMode,'kitty');
  });
});

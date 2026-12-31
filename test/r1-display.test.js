import test from 'node:test';
import assert from 'node:assert/strict';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {presentation} from '../src/session/presentation.js';

function open(t,mode,capacity=16) {
  const caps = mode==='ansi' ? makeCaps('ansi') : makeCaps('modern',{
    kittyGraphics:mode==='kitty',sixel:mode==='sixel',cellWidth:8,cellHeight:16,
  });
  const wire=new MemoryTransport({caps,capacity});
  const session=new TerminalSession(wire);
  const display=adaptiveDisplay(session,{request:'auto'});
  t.after(()=>{display.release(); session.close();});
  const take=()=>Buffer.concat(wire.take());
  take();
  return {caps,session,display,take,output:presentation.get(session)};
}
const image={width:8,height:8,pixels:new Uint16Array(64).fill(0x07e0)};
const transmit=/\x1b_Ga=T|\x1bP[;\d]*q/;
for (const mode of ['kitty','sixel']) {
  const cleanup=mode==='kitty'?/\x1b_Ga=d/:/\x1b\[2J/;
  test(mode+' withdrawal and regrant affect only one viewer',t=>{
    const a=open(t,mode), b=open(t,mode);
    for (const viewer of [a,b]) {
      assert.equal(viewer.display.present(image),mode);
      const packet=viewer.take();
      assert.match(packet.toString('latin1'),transmit);
      assert.equal(viewer.output.frameBytes,packet.length);
    }
    const before=a.output.frameBytes;
    a.caps.graphicsDisabled=true;
    assert.equal(a.display.present(image,'Hull 12',(s,y)=>s.put(0,y,'Hull 12'),true),'blocks');
    const text=a.take().toString('latin1');
    assert.match(text,cleanup);
    assert.doesNotMatch(text,transmit);
    assert.match(text,/Hull/);
    assert.match(a.session.screen.ch.slice(-a.session.cols).join(''),/^Hull 12/);
    assert.ok(a.output.frameBytes>before);
    assert.equal(b.display.present(image),mode);
    assert.match(b.take().toString('latin1'),transmit);
    a.caps.graphicsDisabled=false;
    assert.equal(a.display.present(image),mode);
    assert.match(a.take().toString('latin1'),transmit);
    a.caps.encoding='cp437';
    assert.equal(a.display.present(image),'blocks');
    assert.doesNotMatch(a.take().toString('latin1'),transmit);
  });

  for (const queued of [true,false]) test(mode+' retires once and restores the HUD on drain, queued='+queued,t=>{
    const a=open(t,mode,1);
    assert.equal(a.display.present(image),mode);
    if (!queued) assert.match(a.take().toString('latin1'),transmit);
    a.caps.graphicsDisabled=true;
    assert.equal(a.display.present(image,'Hull 12','Hull 12'),'blocks');
    if (queued) assert.match(a.take().toString('latin1'),transmit);
    const control=a.take().toString('latin1');
    assert.match(control,cleanup);
    assert.doesNotMatch(control,transmit);
    const text=a.take().toString('latin1');
    assert.match(text,/Hull/);
    assert.match(a.session.screen.ch.slice(-a.session.cols).join(''),/^Hull 12/);
    assert.doesNotMatch(text,transmit);
    assert.equal(a.take().length,0);
  });
}

test('ANSI 16 area sampling stabilizes subcell motion and preserves the bright lower half',t=>{
  const {display,take,session}=open(t,'ansi');
  const pixels=new Uint16Array(320*200);
  for (let phase=0;phase<3;phase++) {
    for(let y=0;y<200;y++) for(let x=0;x<320;x++) pixels[320*y+x]=((x+y+phase)%2)*65535;
    assert.equal(display.present({width:320,height:200,pixels}),'blocks');
    const n=take().length;
    assert.equal(n>0,phase===0);
  }
  const raster=Uint16Array.from({length:80*50},(_,i)=>Math.floor(i/80)%2?0x52aa:0);
  display.present({width:80,height:50,pixels:raster});
  const bytes=take(), s=session.screen;
  assert.deepEqual([s.ch[0],s.fg[0],s.bg[0]],['▄',8,0]);
  assert.ok(bytes.includes(0xdc));
  assert.doesNotMatch(bytes.toString('latin1'),/\x1b\[(?:\d+;)*(?:38|48);[25];/);
});

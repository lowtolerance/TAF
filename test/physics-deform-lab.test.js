import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createPhysicsReplica} from '@lowtolerance/taf/physics';
import {captureApp,assertAccessible,assertCleanCapture,createTestClock} from '@lowtolerance/taf/testing';
import {encodeCP437,decodeCP437} from '@lowtolerance/taf/term/cp437';
import {TerminalSession} from '@lowtolerance/taf/session';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {bitmapSurface} from '@lowtolerance/taf/term/bitmap';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {runApp} from '@lowtolerance/taf/runtime';
import {presentation} from '../src/session/presentation.js';
import {createLab} from '../examples/physics-lab/lab.js';
import lab,{createDisplay,playLab} from '../examples/physics-lab/app.js';
import {labView,replayView} from '../examples/physics-lab/replay.js';

const tiers=['ansi16','indexed256','truecolor','graphics'];

// Isolate the scene for replay comparisons. The HUD belongs to the viewer
// and the pixel buffer is reused by the next paint.
function picture(frame) {
  if(frame.pixels) return frame.pixels.slice(frame.width*24,-frame.width*24);
  return [frame.ch,frame.fg,frame.bg].map(row=>row.slice(frame.cols,-frame.cols*3));
}

for(const d of [2,3]) test(d+'D Silkworks cuts, impacts and replay match on all four tiers',async t=>{
  const room=await createLab(),host=room.join(),peer=room.join();
  t.after(()=>{host.leave();peer.leave();room.free();});
  host.input('z');
  if(d===3) host.input('d');
  const {bay}=room,{world}=bay;
  assert.equal(world.dimensions,d);
  const replica=createPhysicsReplica(), local=tiers.map(()=>createDisplay()),remote=tiers.map(()=>createDisplay());
  function advance(n) {
    const end=world.tick+n;
    for(let i=0;i<n;i++) {host.update();peer.update();}
    assert.equal(world.tick,end);
  }
  function compare() {
    const packet=JSON.parse(JSON.stringify(room.packet(replica.sequence)));
    assert.equal(packet.kind,replica.sequence?'delta':'full');
    assert.ok(replica.receive(packet));
    const copy=labView(replica.current,host);
    assert.deepEqual(copy.room.bay.fabric,bay.fabric);
    assert.equal(replica.current.meta.players[1].ack,peer.ack);
    assert.deepEqual(copy.room.bay.world.deformables,[world.deformables[0].snapshot()]);
    const tick=world.tick;
    const images=tiers.map((tier,i)=>{
      const frame=local[i](room,host,tier,80,25);
      const mirror=remote[i](copy.room,copy.player,tier,80,25);
      if(tier==='graphics') {
        assert.deepEqual(mirror.pixels,frame.pixels);
        assert.ok(new Set(frame.pixels).size>=10);
      } else {
        for(const field of ['ch','fg','bg']) assert.deepEqual(mirror[field],frame[field]);
        const text=frame.ch.join('');
        assert.match(text,/SILKWORKS/);
        assert.ok(text.includes(bay.fabric.kind.toUpperCase()+'  PIECES '+bay.fabric.groups));
        if(tier==='ansi16') {
          assert.equal(decodeCP437(encodeCP437(text)),text);
          assert.ok(frame.fg.every(c=>c>=-1 && c<16) && frame.bg.every(c=>c>=-1 && c<8));
        } else if(tier==='indexed256') {
          assert.ok(frame.fg.some(c=>c>=16) && frame.fg.every(c=>c<256) && frame.bg.every(c=>c<256));
        } else assert.ok(frame.fg.some(c=>c>=0x1000000));
      }
      return picture(frame);
    });
    assert.equal(world.tick,tick);
    return images;
  }

  assert.equal(bay.fabric.kind,'flag');
  const intact=compare(), original=replica.sequence;
  const sheet=world.deformables[0];
  assert.equal(sheet.nodes.filter(n=>n.type==='fixed').length,7);
  assert.ok(peer.submit(1,'s'));
  advance(18);
  assert.ok(bay.fabric.gust>0);
  const waved=compare();
  assert.equal(peer.submit(3,'c'),false);
  assert.ok(peer.submit(2,'c'));
  assert.equal(peer.submit(2,'c'),false);
  assert.equal(bay.fabric.groups,2);
  const split=compare();
  for(let i=0;i<tiers.length;i++) assert.notDeepEqual(split[i],waved[i]);
  const loose=sheet.groups().find(part=>part.every(node=>node.type==='dynamic'));
  const bottom=()=>Math.min(...loose.map(n=>n.position[1]));
  const height=bottom();
  advance(100);
  assert.ok(bottom()<height-1);

  for(const kind of ['jelly','metal']) {
    host.input('up');
    assert.equal(bay.fabric.kind,kind);
    assert.equal(world.deformables.length,1);
    const mesh=world.deformables[0], before=mesh.snapshot();
    assert.ok(before.cells.length);
    advance(100);
    if(kind==='metal') assert.ok(mesh.snapshot().links.some(([, ,length],i)=>
      Math.abs(length-before.links[i][2])>.01));
    compare();
    host.input('c');
    assert.equal(bay.fabric.groups,2);
    assert.ok(mesh.snapshot().cells.length<before.cells.length);
    compare();
    host.input(' ');
    assert.ok(mesh.nodes.some(n=>n.velocity[1]>0));
    advance(4);
  }
  host.input('v');
  const index=host.replay.frames.findIndex(frame=>frame.sequence===original);
  assert.ok(index>=0);
  host.replay.index=index;
  const past=replayView(host);
  assert.equal(past.room.bay.fabric.kind,'flag');
  assert.equal(past.room.bay.fabric.groups,1);
  for(const [i,tier] of tiers.entries())
    assert.deepEqual(picture(local[i](room,host,tier,80,25)),intact[i]);
  host.input('v');
  assert.equal(bay.fabric.kind,'metal');
  host.input('r');
  assert.equal(bay.fabric.groups,1);
  assert.equal(bay.hits,0);
  host.input('z');
  assert.ok(!room.bay.silkworks);
});

test('Silkworks at 40x14 exposes sample, guide, fragments and plain controls',async()=>{
  async function show(keys,plain=false) {
    const capture=await captureApp(lab,{profile:'ansi',cols:40,rows:14,plain,
      inspect:true,reducedMotion:true,timeoutMs:25000,steps:keys.map(key=>({key}))});
    assertCleanCapture(capture);
    assertAccessible(capture);
    return capture.text;
  }
  const compact=await show(['p','z','d','2','right','c','t']);
  assert.match(compact,/SILKWORKS +3D HOLD +ANSI 16/);
  assert.match(compact,/JELLY +PIECES 2 +GUIDE X1/);
  assert.match(compact,/C cut +1-3 pick[\s\S]*H help/);
  const help=await show(['z','h']);
  assert.match(help,/1 Flag +2 Jelly +3 Metal[\s\S]*Cut at the guide[\s\S]*Q quit/);
  const plain=await show(['p','z','3','c'],true);
  assert.match(plain,/Silkworks 2D paused. metal. 2 pieces/);
  assert.match(plain,/Guide X 0.+C cuts/);
  assert.doesNotMatch(plain,/[▀▄█\x1b]/);
});

for(const mode of ['kitty','sixel']) test('Silkworks '+mode+' withdrawal keeps the live split and clock',async()=>{
  const room=await createLab(),clock=createTestClock(),flag=mode==='kitty'?'kittyGraphics':'sixel';
  const wire=new MemoryTransport({caps:makeCaps('modern',{[flag]:true,cellWidth:8,cellHeight:16})});
  const session=new TerminalSession(wire,{clock,bitmap:caps=>bitmapSurface(caps,'auto')});
  presentation.get(session).viewClock=clock;
  const running=runApp(session,ui=>playLab(ui,room,{graphics:mode}));
  running.catch(()=>{});
  const marker=mode==='kitty'?'\x1b_Ga=T':'\x1bP';
  async function draw(key) {
    if(key) wire.send(wire.caps.encode(key));
    await turn();
    return Buffer.concat(wire.take()).toString('latin1');
  }
  try {
    await draw();
    await draw('p');
    await draw('z');
    assert.match(session.screen.ch.join(''),/SILKWORKS.+HOLD.+ANSI 16/);
    await draw('t');
    await draw('t');
    assert.ok((await draw('t')).includes(marker));
    const tick=room.bay.world.tick;
    assert.ok((await draw('c')).includes(marker));
    wire.caps={...wire.caps,[flag]:false};
    const fallback=await draw('n');
    assert.ok(!fallback.includes(marker));
    assert.match(session.screen.ch.join(''),/SILKWORKS.+HOLD.+ANSI 16.+PIECES 2/);
    assert.equal(room.bay.world.tick,tick+1);
    wire.caps={...wire.caps,[flag]:true};
    assert.ok((await draw('n')).includes(marker));
    assert.equal(room.bay.fabric.groups,2);
    await draw('q');
    await running;
  } finally {
    session.close();
    await running.catch(()=>{});
    room.free();
  }
});

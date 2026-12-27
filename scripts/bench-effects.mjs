// Equivalent base scene and final state, excluding connection and idle traffic.
import assert from 'node:assert/strict';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {negotiateMedia} from '@lowtolerance/taf/term/media';

for(const kind of ['burst','ring']) for(const [profile,fps] of [['ansi',5],['modern',20],['web',60]]) {
  const transport=new MemoryTransport({caps:makeCaps(profile)});
  const s=new TerminalSession(transport);
  const media=await negotiateMedia(s,{granted:true,consent:true,effects:true});
  s.flush();
  transport.take();
  const fx=media.effect({kind,x:40,y:12,radius:6,ms:1000});
  assert.equal(fx.route,'server');
  let bytes=0,frames=0;
  for(let i=0;i<=fps;i++) {
    s.screen.clear();
    for(const c of fx.sample(1000*i/fps)) s.screen.put(c.x,c.y,c.ch);
    s.flush();
    for(const b of transport.take()) { bytes+=b.length;frames++; }
  }
  const event=Buffer.byteLength(JSON.stringify(fx.packet));
  console.log({kind,profile,fps,frames,bytes,event,saved:Math.round(100*(1-event/bytes))+'%'});
  if(profile==='web') assert.ok(bytes>event);
  media.dispose();s.close();
}

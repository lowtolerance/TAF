// Encoder baseline only. No engine, game data, network or audio.
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';
import { TerminalSession } from '@lowtolerance/taf/session';
import { makeCaps } from '@lowtolerance/taf/term/caps';
import { adaptiveDisplay } from '@lowtolerance/taf/term/bitmap';

export function meter(mode) {
  const transport = Object.assign(new EventEmitter(), {
    kind:mode==='web'?'web':'ssh', cols:80, rows:25, bytes:0,
    caps:makeCaps(mode==='sixel'?'modern':mode,{
      kittyGraphics:mode==='web', sixel:mode==='sixel',cellWidth:8,cellHeight:16
    }),
    write(bytes) { this.bytes+=bytes.length; return true; },
    close() {}
  });
  const session = new TerminalSession(transport);
  return {session,transport};
}

function baseline(count,mode) {
  const width=320,height=200;
  const clients=Array.from({length:count},()=>{
    const {session,transport}=meter(mode);
    return {session,transport,display:adaptiveDisplay(session,{request:'auto'}),
      frame:{width,height,pixels:new Uint16Array(width*height)}};
  });
  const durations=[];
  let start,actual;
  for(let tick=-4;tick<30;tick++) {
    if(!tick) {
      for (const c of clients) c.transport.bytes=0;
      start=performance.now();
    }
    const before=performance.now();
    for (const [i,c] of clients.entries()) {
      const pixels=c.frame.pixels;
      for(let y=0,p=0;y<height;y++) for(let x=0;x<width;x++,p++) {
        pixels[p]=((((x+tick*5+i)>>2)^(y>>1))&255)*257;
      }
      actual=c.display.present(c.frame);
    }
    if(tick>=0) durations.push(performance.now()-before);
  }
  const elapsed=performance.now()-start;
  const bytes=clients.reduce((n,c)=>n+c.transport.bytes,0);
  for(const c of clients) {c.display.release();c.session.close();}
  return {count,mode,actual,msPerBatch:+(elapsed/30).toFixed(2),
    p95ms:+durations.sort((a,b)=>a-b)[28].toFixed(2),bytesPerFrame:Math.round(bytes/(30*count))};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  for(const mode of ['web','sixel','ansi']) for(const count of [1,2,4,8])
    console.log(JSON.stringify(baseline(count,mode)));
}

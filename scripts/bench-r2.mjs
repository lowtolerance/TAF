// Local RGB565 projection and encoding only. Keep timings out of pass/fail
// decisions. These 80×25 workloads exercise quiet and changing text separately.
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {adaptiveDisplay} from '@lowtolerance/taf/term/bitmap';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

const results=[];
for (const tier of ['ansi16','indexed256','truecolor','kitty']) {
  const caps=makeCaps(tier==='ansi16'?'ansi':'modern',
    tier==='indexed256'?{color:256}:tier==='kitty'?{kittyGraphics:true}:{});
  const wire=new MemoryTransport({cols:80,rows:25,caps});
  const session=new TerminalSession(wire);
  const display=adaptiveDisplay(session,{request:'auto'});
  try {
    const width=320,height=200,pitch=323,pixels=new Uint16Array(height*pitch);
    const frame={width,height,pitch,pixels};
    for (const motion of [false,true]) {
      display.release();
      session.screen.invalidate();
      wire.take();
      const times=[],sizes=[];
      for (let i=0;i<70;i++) {
        for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
          const edge=motion && ((x+width-3*i)%width)<6;
          pixels[y*pitch+x]=edge ? 0xffe0 : motion ? (x>>4)<<11 | (y>>2)<<5 | 20 : ((x+y+i)%2)*65535;
        }
        const label=motion?'Ship '+i+'   Arrows steer   Q quit':'';
        const start=performance.now();
        const mode=display.present(frame,'Ship',label);
        const ms=performance.now()-start;
        assert.equal(mode,tier==='kitty'?'kitty':'blocks');
        const bytes=wire.take().reduce((total,b)=>total+b.length,0);
        if (!motion && i && tier!=='kitty') assert.equal(bytes,0,'checker phase must be stable');
        if (motion && tier!=='kitty') assert.equal(session.screen.ch.slice(-80,-80+label.length).join(''),label);
        if (i>=10) {times.push(ms); sizes.push(bytes);}
      }
      times.sort((a,b)=>a-b);
      results.push({tier,motion,samples:times.length,medianMs:+times[30].toFixed(4),
        p95Ms:+times[56].toFixed(4),totalBytes:sizes.reduce((a,b)=>a+b,0)});
    }
  } finally {display.release();session.close();}
}
console.log(JSON.stringify({node:process.version,platform:process.platform,results}));

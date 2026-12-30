// Synthetic memory sessions. Timings end at the first accepted frame with
// the corresponding key count, including scheduling and any coalescing.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,runView,Timeline} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

const spec = {id:'busy',loop:true,tracks:[{target:'lamp',property:'x',from:0,to:12,durationMs:600}]};
const decoration = h(Timeline,{spec},h('text',{id:'lamp',y:1,w:2,h:1},'<>'));
const input = i=>String.fromCharCode(97+i%26);
function percentiles(samples) {
  const sorted = samples.slice().sort((a,b)=>a-b);
  const p = n=>sorted[Math.ceil(sorted.length*n/100)-1];
  return {p50:p(50),p95:p(95),p99:p(99),samples:sorted.length};
}

export async function exercise({callers=200,sequential=100,burst=128,mode='full'}={}) {
  for (const [value,max] of [[callers,256],[sequential,256],[burst,512]])
    if (!Number.isInteger(value) || value<1 || value>max) throw RangeError('Invalid load');
  const seqMs = [], burstMs = [], batch = [];
  let frames = 0, coalesced = 0, highWater = 0;
  function connect(id) {
    const tr = new MemoryTransport({cells:true,cols:80,rows:25});
    const session = new TerminalSession(tr,{diagnostics:true});
    const c = {tr,session,sent:[],seen:0,shown:0};
    batch.push(c);
    c.done = runApp(session,ui=>runView(ui,ctx=>{
      c.motion = ctx.motion;
      return [h('text',{h:1},String(c.seen)),decoration];
    },{
      coalesceFrames:true,motion:{mode},
      onKey({key},{exit}) {
        if (key.name==='escape') return exit();
        assert.equal(key.ch,input(id+c.seen),'wrong key or order');
        c.seen++;
      },
      onFrame(sample) {
        if (sample.coalesced) { coalesced++; return; }
        const [frame] = tr.take();
        const end = performance.now();
        frames++;
        assert.equal(Number(frame.ch.slice(0,6).join('').trim()),c.seen);
        while (c.shown<c.seen) {
          const samples = c.shown<sequential ? seqMs : burstMs;
          samples.push(end-c.sent[c.shown++]);
        }
      },
    }));
    c.done.catch(err=>{ c.error=err; });
    c.send = ()=>{
      const ch = input(id+c.sent.length);
      c.sent.push(performance.now());
      tr.send({name:'char',ch});
    };
  }
  async function untilShown() {
    for (let turns=0;turns<2048;turns++) {
      if (batch.every(c=>{
        if (c.error) throw c.error;
        return c.shown===c.sent.length;
      })) return;
      await turn();
    }
    throw Error('Input made insufficient progress');
  }
  try {
    for (let i=0;i<callers;i++) connect(i);
    for (let i=0;i<sequential;i++) {
      // Rotate the leading caller to avoid a fixed ordering bias.
      for (let j=0;j<callers;j++) batch[(i+j)%callers].send();
      await untilShown();
    }
    for (let i=0;i<burst;i++) for (const c of batch) c.send();
    await untilShown();
    for (const c of batch) c.tr.send({name:'escape'});
    await Promise.all(batch.map(c=>c.done));
    for (const {session,motion} of batch) {
      assert.equal(session.reading,false);
      assert.equal(session.diagnostics.overflows,0);
      assert.equal(session.queue.length,0);
      assert.equal(motion.get('busy'),undefined);
      highWater = Math.max(highWater,session.diagnostics.queueHighWater);
    }
    assert.equal(seqMs.length,callers*sequential);
    assert.equal(burstMs.length,callers*burst);
    assert.ok(highWater<=burst);
    return {mode,frames,coalesced,highWater,sequentialMs:percentiles(seqMs),burstMs:percentiles(burstMs)};
  } finally {
    for (const c of batch) c.session.close();
    await Promise.allSettled(batch.map(c=>c.done));
    for (const c of batch) assert.deepEqual(c.tr.eventNames(),[]);
  }
}

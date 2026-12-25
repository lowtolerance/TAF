// A thread for the sealed engine. It warms up first and waits to be given a page.
import {parentPort as port,receiveMessageOnPort,workerData} from 'node:worker_threads';
import {createQuick} from './quick.js';
import {runPage,sources} from './runner.js';

const {bell,line,memory} = workerData, waiting = new Map(), inbox = [];
let asked = 0, deliver, begin;
const first = new Promise(resolve=>{ begin = resolve; });
port.on('message',m=>{
  if (m.start) begin(m.start);
  else if (m.reply) { waiting.get(m.reply)?.(m.value); waiting.delete(m.reply); }
  else if (deliver) deliver(m); else inbox.push(m);
});
const link = {
  tell(op,value) { if (value?.bytes) port.postMessage({op,value},[value.bytes.buffer]); else port.postMessage({op,value}); },
  ask(op,value) { return new Promise(resolve=>{ waiting.set(++asked,resolve); port.postMessage({op,value,ask:asked}); }); },
  // Modules and synchronous requests expect to be held until the answer is there.
  askNow(op,value,ms = 20000) {
    const turn = Atomics.load(bell,0), id = ++asked, end = Date.now()+ms;
    port.postMessage({op,value,ask:id,now:true});
    for (;;) {
      const got = receiveMessageOnPort(line)?.message;
      if (got?.ask === id) return got.value;
      if (got) continue;
      const left = end-Date.now();
      if (left <= 0) return {error:'No answer'};
      Atomics.wait(bell,0,turn,Math.min(left,500));
    }
  },
  onMessage(fn) { deliver = fn; for (const m of inbox.splice(0)) fn(m); },
  exit:()=>process.exit(),
};
const engine = await createQuick({memory},sources());
await runPage({engine,link,...await first});

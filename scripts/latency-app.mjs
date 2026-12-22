// Synthetic preview workload for scripts/latency.py. No live data.
import {createElement as h, runView} from '../src/index.js';

export default function latency(ui) {
  const items = Array.from({length:229}, (_,i)=>String(i));
  let count = 0, phase = 0, refresh;
  const timer = setInterval(() => { phase++; refresh?.(); }, 100);
  return runView(ui, ({cols,rows,invalidate}) => {
    refresh = invalidate;
    return h('column',null,
      h('text', {h:1}, 'Keys '+count+' / '+cols+'x'+rows),
      h('input',{id:'field',h:1,maxLength:256,onChange:e=>{count=e.value.length;}}),
      h('list',{id:'nav',h:3,items,onFocus:()=>{count=0;},onChange:e=>{count=e.value;}}),
      ...Array.from({length:rows-5},(_,i)=>h('text',{h:1},
        ((phase+i)%2 ? '. ' : ' .').repeat(Math.floor(cols/2)))));
  }, {coalesceFrames:true})
    .finally(()=>clearInterval(timer));
}

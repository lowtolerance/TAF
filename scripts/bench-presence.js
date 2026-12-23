import {createHub} from '@lowtolerance/taf/interop';
for (const size of [16,64]){
 let policyCalls = 0;
 const hub = createHub({canSee:()=>{policyCalls++;return true}});
 const watchers = Array.from({length:size},(_,i)=>hub.open({user:'view'+i,app:'board',grants:['watch']}));
 const sources = Array.from({length:size},(_,i)=>hub.open({user:'player'+i,app:'game',grants:['presence']}));
 for(const s of sources) s.enter();
 policyCalls = 0;
 let samples=[];
 for(let i=0;i<36;i++){
  const start=performance.now();
  if(watchers[i%size].snapshot().length!==size) throw Error('Missing rows');
  if(i>=4) samples.push(performance.now()-start);
 }
 samples.sort((a,b)=>a-b);
 console.log({size,callsPerRead:policyCalls/36,p50:samples[15],p95:samples[30]});
}

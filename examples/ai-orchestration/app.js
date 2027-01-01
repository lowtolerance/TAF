// Night Shift. Three independent ferry desks on synthetic data. No real dispatches.
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {createOrchestrator} from '@lowtolerance/taf/ai/orchestration';
import {createAgent} from '@lowtolerance/taf/ai/agent';
import {createInvocation} from '@lowtolerance/taf/host';
import {Screen} from '@lowtolerance/taf/term/screen';
import {createElement as h,run} from '@lowtolerance/taf/ui';

const routes=[
  {name:'Cove',riders:8,after:'21:30',sailings:['21:10','21:40','22:15'],piers:[{id:2,seats:6},{id:3,seats:12}]},
  {name:'Mill',riders:4,after:'21:50',sailings:['21:30','22:05','22:45'],piers:[{id:1,seats:6},{id:5,seats:12}]},
  {name:'Reef',riders:6,after:'22:15',sailings:['22:00','22:20','22:50'],piers:[{id:4,seats:4},{id:6,seats:8}]}
];

const crew=[
  {id:'clock',name:'Clock',ms:900,hint:'Find next sailing',
    instructions:'Return only the first sailing at or after the requested time, as HH:MM.',
    solve:({sailings,after})=>sailings.find(time=>time>=after)},
  {id:'dock',name:'Docks',ms:1800,hint:'Check pier seats',
    instructions:'Find the first pier with seats for all riders. Return only Pier and its number.',
    solve:({piers,riders})=>'Pier '+piers.find(p=>p.seats>=riders).id},
  {id:'desk',name:'Desk',ms:1100,hint:'Join both reports',
    instructions:'Combine both reports as route name / time / pier, under 35 characters.',
    solve:({name},{clock,dock})=>name+' / '+clock+' / '+dock}
];
const steps=crew.map(({id})=>({id,worker:id,...(id==='desk' && {needs:['clock','dock']})}));
const busy=s=>['queued','scheduled','running'].includes(s);
const labels={
  idle:'Ready',waiting:'Waiting',queued:'Queued',scheduled:'Scheduled',running:'Working',succeeded:'Done',
  cancelled:'Stopped',failed:'Failed','timed-out':'Timeout'
};
const colors={succeeded:10,running:11,cancelled:9,failed:9,'timed-out':9,scheduled:13,queued:14};
const clean=value=>value.replace(/[^ -~]/gu,'?').trim();
const fit=(s,w)=>s.length>w ? s.slice(0,w-3)+'...' : s;

// A two-pixel-per-cell waterfront. The silhouette and the ferry share the
// same waterline even on a narrow screen. All job data lives outside the art.
function harbor(width,rows,route) {
  const height=rows*2, water=height-Math.round(height*.26);
  const pixels=Array.from({length:height},(_,y)=>new Uint8Array(width).fill(
    y>=water ? 4 : y<water*.28 ? 0 : y<water*.65 ? 4 : 5));
  function bar(x,y,w,color) {
    if (pixels[y]) pixels[y].fill(color,Math.max(0,x),Math.max(0,x+w));
  }
  const moon=Math.round(width*.34), radius=Math.floor(height*.16);
  for (let y=-radius;y<=radius;y++) {
    const dx=Math.round(Math.sqrt(radius*radius-y*y));
    bar(moon-dx,y+radius+1,2*dx+1,11);
  }
  // Lit warehouse windows to the west and a breakwater to the east.
  for (let x=0;x<width;x+=4) {
    if (x+3>=moon-radius-1) break;
    const rise=2+(x/4*7+4)%Math.floor(water*.59);
    for (let y=water-rise;y<water;y++) {
      bar(x,y,4,0);
      if (y>water-rise && (x+y)%2) {
        bar(x+1,y,1,11);
        bar(x+3,y,1,(x+y)%3 ? 6 : 3);
      }
    }
  }
  const lamp=width-2*radius-5, light=Math.max(2,Math.floor(height*.22));
  bar(lamp-5,water-1,11,0);
  bar(lamp+3,water-2,3,1);
  for (let x=0;x<lamp-1;x++) {
    const beam=lamp-1-x;
    if (beam>width*.29) continue;
    bar(x,light,1,beam<width*.16 ? 15 : 14);
    if (beam>width*.18) bar(x,light+1,1,6);
  }
  bar(lamp-1,light-2,3,1);
  bar(lamp-2,light-1,5,0);
  bar(lamp-1,light,3,11);
  bar(lamp-2,light+1,5,0);
  for (let y=light+2;y<water;y++) {
    const w=y>=water-2 ? 2 : 1;
    bar(lamp-w,y,2*w+1,y%4<2 ? 9 : 15);
  }
  for (let y=water;y<height;y++) {
    for (let x=(y*y+2)%7;x<width;x+=7+(y%3)) bar(x,y,1+(x*y+y)%4,(x+y)%3 ? 0 : 6);
    bar(moon-(y%3),y,1+(y%4),y%2 ? 11 : 3);
    bar(lamp-1+(y%2),y,2,y%2 ? 9 : 15);
  }
  const keel=water+1, bow=Math.round(width*.66), stern=Math.round(width*.37);
  bar(stern+4,keel-5,1,15);
  if (height>12) bar(stern+4,keel-6,1,9);
  if (width>51 && height>=14) {
    bar(bow-8,keel-6,4,15);
    bar(bow-8,keel-5,4,0);
    bar(bow-6,keel-5,1,14);
  }
  bar(stern+3,keel-4,bow-stern-6,15);
  bar(stern+2,keel-3,bow-stern-4,0);
  for (let x=stern+3;x<bow-2;x+=2) bar(x,keel-3,1,11);
  bar(stern+1,keel-2,bow-stern-1,15);
  bar(stern,keel-1,bow-stern+2,[9,10,14][route]);
  bar(stern+1,keel,bow-stern-1,0);
  const frame=new Screen(width,rows);
  for (let y=0;y<rows;y++) for (let x=0;x<width;x++) {
    const top=pixels[2*y][x],bottom=pixels[2*y+1][x];
    if (top===bottom) frame.set(x,y,top?'█':' ',top,0);
    else if (bottom>7) frame.set(x,y,'▄',bottom,top);
    else frame.set(x,y,'▀',top,bottom);
  }
  for (let x=2;x<width;x+=7) {
    const y=(x*3)%Math.ceil(rows/3);
    if (pixels[y*2][x]===0 && pixels[y*2+1][x]===0) frame.set(x,y,x%3?'·':'*',15,0);
  }
  return frame.snapshot();
}

export function createDemo({provider,pause=(ms,signal)=>wait(ms,undefined,{signal})}={}) {
  const host=createInvocation({tenant:'demo',user:'keeper',app:'night-shift',generation:1});
  const {identity}=host;
  let selected=0,redraw,art;
  const jobs=[];
  const desk=createOrchestrator({
    identity,enabled:!!provider,concurrency:2,onEvent:()=>redraw?.(),
    workers:crew.map(({id,ms,solve,instructions})=>({
      id,instructions,
      agent:provider && createAgent({enabled:true,identity,provider}),
      async run({input,results,signal}) {
        await pause(ms,signal);
        signal.throwIfAborted();
        return solve(JSON.parse(input),results);
      }
    }))
  });
  function onKey({key},{cols,rows,exit}) {
    if (key.alt || key.ctrl || key.meta || key.super) return;
    const k=key.name==='char' ? key.ch.toLowerCase() : key.name;
    if (k==='q' || k==='f10') return exit();
    if (cols<40 || rows<14) return;
    if (/^[1-3]$/.test(k)) { selected=Number(k)-1; return; }
    const job=jobs[selected];
    if (busy(job?.snapshot().status)) {
      if (k==='x') job.cancel();
    } else if (k==='enter' || k==='s') {
      jobs[selected]=desk.submit({input:JSON.stringify(routes[selected]),steps,delayMs:k==='s' ? 3000 : 0});
    }
  }
  function render({cols,rows,invalidate}) {
    redraw=invalidate;
    if (cols<40 || rows<14) return h('text',{fg:11},'Resize to 40x14 / Q quits');
    const width=Math.min(96,cols), wide=width>=58;
    const route=routes[selected], snapshot=jobs[selected]?.snapshot(), state=snapshot?.status??'idle';
    const lines=[];
    const cell=(w,text,fg=7,bg=0,options={})=>h('text',{w,h:1,fg,bg,overflow:'clip',...options},fit(text,w).padEnd(w));
    const row=(...parts)=>lines.push(h('row',{h:1},...parts));
    const gap=()=>lines.push(cell(width,'',7,0,{decorative:true}));
    const mode=provider ? 'LOCAL AI' : 'AI OFF';
    row(cell(15,'  NIGHT SHIFT',0,6),cell(width-26,wide?'  BREAKWATER  /  FERRY DISPATCH':'  FERRY DESK',15,4),
      cell(11,'  '+mode,11,4));
    const sky=Math.min(10,Math.max(5,rows-11));
    if (art?.cols!==width || art.rows!==sky || art.route!==selected)
      art={...harbor(width,sky,selected),route:selected};
    lines.push(h('surface',{frame:art,w:width,h:sky,decorative:true}));
    const tabWidth=Math.floor(width/3);
    row(...routes.map(({name},i)=>{
      const status=jobs[i]?.snapshot().status, active=i===selected;
      const label=(active?'> ':'  ')+(i+1)+' '+name;
      return cell(i===2?width-2*tabWidth:tabWidth,
        label+(status?' '+(wide?labels[status]:busy(status)?'*':status==='succeeded'?'+':'-'):''),
        active?15:7,active?4:0,{accessibleLabel:(active?'Selected ':'')+(i+1)+' '+name+' '+labels[status??'idle']});
    }));
    if (rows>=22) gap();
    const detail=wide ? ' riders  /  Depart after ' : ' riders after ';
    row(cell(width-11,' '+route.name+' / '+route.riders+detail+route.after,15),cell(11,' '+labels[state],colors[state]??14));
    if (rows===24) gap();
    const col=wide?16:9, remaining=width-col*2;
    if (rows>=16) row(cell(col,' CREW',14,4),cell(col,' STATE',14,4),cell(remaining,' REPORT',14,4));
    for (const [i,role] of crew.entries()) {
      const step=snapshot?.steps[i], status=step?.status??'idle';
      const report=step?.output ? (i===2 ? '2 reports joined' : clean(step.output)) : role.hint;
      row(cell(col,' '+role.name,15),cell(col,' '+labels[status],colors[status]??7),
        cell(remaining,' '+report,step?.output?14:7));
      if (rows>=25 && i<2) gap();
    }
    if (rows>=23) gap();
    const bulletin=state==='succeeded' ? clean(snapshot.steps[2].output) :
      state==='cancelled' ? 'Job cancelled. Enter starts again.' :
      state==='scheduled' ? 'Set for a 3s delay. X cancels.' :
      busy(state) ? 'Switch routes while this desk works.' :
      state==='idle' ? 'Match a sailing with an open pier.' : 'No report. Enter retries.';
    lines.push(cell(width,provider?' DRAFT BULLETIN   /   VERIFY':' FERRY BULLETIN   /   SIMULATION',0,6));
    lines.push(h('status',{h:1,label:' '+fit(bulletin,width-2),fg:11,bg:0,accessibleLabel:fit(bulletin,width-2)}));
    if (rows>=15) lines.push(cell(width,wide?' 1-3 Switch routes. Each desk runs in the background.':' 1-3 Routes   * Active   + Done',7));
    lines.push(cell(width,wide?' Enter Run now    S Schedule +3s    X Cancel    Q Quit':' Enter Run  S +3s  X Cancel  Q Quit',15,4));
    return h('column',{w:width,x:Math.floor((cols-width)/2)},...lines);
  }
  return {onKey,render,current:()=>jobs[selected],dispose(){redraw=undefined;desk.dispose();host.dispose();}};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [arg,model,...extra]=process.argv.slice(2);
  let provider;
  if (arg!==undefined) {
    if (!['--ollama','--llama'].includes(arg) || !model || model.startsWith('--') || extra.length)
      throw Error('Use --ollama MODEL or --llama MODEL for optional synthetic dispatches.');
    const {ollama,llamaCpp}=await import('@lowtolerance/taf/ai/local');
    provider=(arg==='--ollama'?ollama:llamaCpp)({model});
  }
  const demo=createDemo({provider});
  try { await run(demo.render,{onKey:demo.onKey}); }
  finally { demo.dispose(); }
}

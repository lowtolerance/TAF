// Synthetic apps only. Each group has two chat peers and three players
// sharing a party feed with one passive spectator.
import assert from 'node:assert/strict';
import {setImmediate as turn,setTimeout as sleep} from 'node:timers/promises';
import {createElement as h,runView,Timeline} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

const roles = ['menu','menu','mail','mail','chat','chat','game','game','game','watch'];
const cycleMs = 5000;
const sections = ['Messages','Files','Chat','Doors'];
const radar = h(Timeline,{spec:{id:'scan',loop:true,tracks:[
  {target:'pulse',property:'x',from:0,to:36,durationMs:1500},
]}},h('text',{id:'pulse',y:18,w:2,h:1,fg:10},'<>'));
const line = (y,text) => h('text',{y,h:1},text);
const row = (frame,y) => frame.ch.slice(y*80,y*80+80).join('').trimEnd();

function distribution(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a,b)=>a-b);
  const p = n=>sorted[Math.ceil(sorted.length*n/100)-1];
  return {samples:values.length,p50:p(50),p95:p(95),p99:p(99),max:p(100)};
}

// Precompute deadlines independently of completions so a busy host cannot
// silently lower the offered load. Use a local, repeatable jitter sequence.
function schedule(callers,cycles,seed) {
  const plan = [];
  const jitter = n=>{
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    return seed%n;
  };
  for (const c of callers) for (let i=0;i<cycles;i++) {
    let at = i*cycleMs+jitter(1500);
    const add = (key,delay)=>{
      plan.push({c,key,at});
      at+=delay+jitter(60);
    };
    switch (c.role) {
      case 'menu':
        add('down',180); add('down',260); add('enter',1200); add('up',0);
        break;
      case 'mail':
        add('pagedown',2400); add('pagedown',0);
        break;
      case 'chat':
        for (const ch of i%2 ? 'go left!' : 'ready?') add(ch,95);
        add('enter',0);
        break;
      case 'game':
        for (const key of ['right','right','a','left','a','i','i'])
          add(key,key==='i' ? 900 : 160);
        break;
    }
  }
  return plan.sort((a,b)=>a.at-b.at);
}

function scene(c) {
  const {role,id,feed,seen} = c;
  const title = role==='game'||role==='watch' ? 'Dungeon Caller Crawl' : 'Nightline';
  const body = [line(0,title+' / '+role+' / '+id),line(23,'Actions '+seen)];
  if (role==='menu') {
    body.push(h('menu',{y:2,h:4,w:28,items:sections,
      onChange:e=>accept(c,e.key),
      onActivate:e=>{accept(c,e.key); c.section=sections[e.value];}}),
    line(9,'Opened '+c.section));
  } else if (role==='mail') {
    body.push(line(2,'From Finch / Expedition notes / Page '+(seen+1)));
    for (let i=0;i<12;i++) body.push(line(i+4,
      (seen*12+i+1)+'  Take the east exit. Check the map before entering the next room.'));
  } else if (role==='chat') {
    body.push(line(2,feed),h('input',{y:5,w:60,h:1,value:c.draft,
      onChange:e=>{accept(c,e.key); c.draft=e.value;},
      onActivate:e=>{
        accept(c,e.key);
        assert.equal(e.value,c.posts%2 ? 'go left!' : 'ready?');
        c.posts++;
        c.sentLine='Sent '+c.posts+' '+e.value;
        publish(c.peer,'Caller '+id+' #'+c.posts+' '+e.value);
        c.draft='';
      }}),line(7,c.sentLine??''));
  } else {
    body.push(radar,line(2,feed));
    if (role==='game') {
      body.push(line(4,'#'.repeat(44)),line(5,'#'+'.'.repeat(42)+'#'),
        h('text',{x:c.x,y:5,w:1,h:1},'@'),line(6,'#'.repeat(44)),
        line(8,'Enemy HP '+c.hp),line(10,c.bag ? 'Pack: key, torch, potion' : 'Arrows move / A attack / I inventory'));
    }
  }
  return body;
}

function publish(target,text) {
  target.feed=text;
  target.updates.push(performance.now());
  target.ctx.invalidate();
}

function accept(c,key) {
  assert.equal(key.ch??key.name,c.inputs[c.seen]?.key,'unexpected input or order');
  c.seen++;
}

function dispatch(c,key) {
  if (key.name==='escape') return c.ctx.exit();
  accept(c,key);
  if (c.role==='mail') return;
  assert.equal(c.role,'game');
  if (key.name==='right') c.x=Math.min(42,c.x+1);
  if (key.name==='left') c.x=Math.max(1,c.x-1);
  if (key.ch==='a') c.hp--;
  if (key.ch==='i') c.bag=!c.bag;
  if (key.ch!=='i') publish(c.watcher,'Player '+c.id+' move '+c.seen+' / x '+c.x+' / HP '+c.hp);
}

function record(c) {
  const [frame] = c.tr.take();
  const now = performance.now();
  assert.equal(row(frame,23),'Actions '+c.seen);
  if (c.role==='chat'||c.role==='watch') assert.equal(row(frame,2),c.feed);
  if (c.role==='chat') {
    assert.equal(frame.ch.slice(5*80,6*80).join(''),c.draft.padEnd(80));
    assert.equal(frame.cursor.x,c.draft.length);
    assert.equal(row(frame,7),c.sentLine??'');
  }
  if (c.role==='mail') assert.ok(row(frame,2).endsWith('Page '+(c.seen+1)));
  if (c.role==='menu') assert.equal(row(frame,9),'Opened '+c.section);
  if (c.role==='game') {
    assert.equal(frame.ch[5*80+c.x],'@');
    assert.equal(row(frame,8),'Enemy HP '+c.hp);
    assert.equal(row(frame,10).startsWith('Pack'),c.bag);
  }
  if (c.role==='game'||c.role==='watch') {
    const position = row(frame,18).indexOf('<>');
    assert.ok(position>=0);
    if (c.position!==undefined && position!==c.position) c.stats.motionChanges++;
    c.position=position;
  }
  c.stats.frames++;
  while (c.shown<c.seen) {
    const input = c.inputs[c.shown++];
    c.stats.keys.push(now-input.sent);
    c.stats.scheduled.push(now-input.due);
  }
  // An invalidation can supersede an earlier one. Count only the latest
  // update actually visible, and report the superseded count separately.
  if (c.updates.length) {
    c.stats.feed.push(now-c.updates.at(-1));
    c.stats.superseded+=c.updates.length-1;
    c.updates.length=0;
  }
}

export async function mixedLoad({groups=20,cycles=3,seed=42,paced=true}={}) {
  if (!Number.isInteger(groups)||groups<1||groups>20||
      !Number.isInteger(cycles)||cycles<1||cycles>10||
      !Number.isInteger(seed)||seed<0||seed>0xffffffff) throw RangeError('Invalid workload');
  const callers = [], stats = {};
  let failure;
  try {
    for (let g=0;g<groups;g++) {
      const group = roles.map((role,i)=>{
        const tr = new MemoryTransport({cells:true,cols:80,rows:25});
        const session = new TerminalSession(tr,{diagnostics:true});
        const s = stats[role]??={callers:0,frames:0,motionChanges:0,keys:[],scheduled:[],feed:[],superseded:0};
        s.callers++;
        const c = {tr,session,role,stats:s,id:callers.length,inputs:[],updates:[],
          seen:0,shown:0,posts:0,x:2,hp:30,bag:false,section:'Home',draft:'',feed:'Waiting'};
        callers.push(c);
        c.done=runApp(session,ui=>runView(ui,ctx=>{
          c.ctx=ctx;
          return scene(c);
        },{coalesceFrames:true,motion:{mode:i===8?'reduced':'full'},
          onKey:({key})=>dispatch(c,key),
          onFrame:({coalesced})=>{if (!coalesced) record(c);},
        }));
        c.done.catch(err=>{failure??=err;});
        return c;
      });
      group[4].peer=group[5];
      group[5].peer=group[4];
      for (const c of group.slice(6,9)) c.watcher=group[9];
    }
    const plan = schedule(callers,cycles,seed);
    const start = performance.now();
    for (const {c,key,at} of plan) {
      const due = start+(paced ? at : 0);
      // Use one clock reading per wait. A preemption between a separate
      // deadline check and subtraction can otherwise create a negative timer.
      let remaining;
      while ((remaining = due-performance.now())>0) await sleep(Math.ceil(remaining));
      if (failure) throw failure;
      c.inputs.push({key,due,sent:performance.now()});
      c.tr.send(key.length===1 ? {name:'char',ch:key} : {name:key});
    }
    for (let i=0;callers.some(c=>c.shown!==c.inputs.length||c.updates.length);i++) {
      if (failure) throw failure;
      assert.ok(i<2048,'mixed workload stalled');
      await turn();
    }
    const elapsedMs=performance.now()-start;
    for (const c of callers) c.tr.send({name:'escape'});
    await Promise.all(callers.map(c=>c.done));
    let highWater=0;
    for (const c of callers) {
      const {session}=c;
      assert.equal(c.shown,c.inputs.length);
      assert.equal(session.reading,false);
      assert.equal(session.queue.length,0);
      assert.equal(session.diagnostics.overflows,0);
      assert.equal(c.ctx.motion.get('scan'),undefined);
      highWater=Math.max(highWater,session.diagnostics.queueHighWater);
    }
    for (const [role,s] of Object.entries(stats)) {
      stats[role]={callers:s.callers,frames:s.frames,motionChanges:s.motionChanges,inputMs:distribution(s.keys),
        scheduledMs:distribution(s.scheduled),feedMs:distribution(s.feed),superseded:s.superseded};
    }
    assert.equal(stats.chat.feedMs.samples+stats.chat.superseded,groups*2*cycles);
    assert.equal(stats.watch.feedMs.samples+stats.watch.superseded,groups*15*cycles);
    return {callers:callers.length,cycles,seed,paced,inputs:plan.length,elapsedMs,highWater,stats};
  } finally {
    for (const c of callers) c.session.close();
    await Promise.allSettled(callers.map(c=>c.done));
    for (const c of callers) assert.deepEqual(c.tr.eventNames(),[]);
  }
}

// Run outside both checkouts with node parity.mjs ./TAF ./candidate.
// Deterministic headless behavior comparison. This is not a timing benchmark.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setImmediate as turn} from 'node:timers/promises';
import {mock} from 'node:test';

async function load(dir) {
  const base = resolve(dir);
  const require = createRequire(join(base,'package.json'));
  const from = suffix => import(pathToFileURL(require.resolve('@lowtolerance/taf'+suffix)));
  return Object.assign({},await from(''),await from('/session'),await from('/runtime'),
    await from('/term/caps'),await from('/term/screen'), await from('/transport/memory'),await from('/testing'),
    // Use the same session-local hook as src/testing/capture.js.
    await import(pathToFileURL(join(base,'src/session/presentation.js'))));
}

const profiles = [
  {profile:'web',cells:true},
  {profile:'modern'},
  {profile:'modern',color:256},
  {profile:'ansi'},
  {profile:'ansi',plain:true},
];
const cases = [];
for (const profile of profiles)
  for (const mode of ['full','reduced','off'])
    for (const held of [false,true]) cases.push({...profile,mode,held,coalesceFrames:true});
for (const profile of profiles.slice(0,2))
  for (const reuseTree of [false,true])
    cases.push({...profile,mode:'full',coalesceFrames:reuseTree,reuseTree,held:false});

async function trace(taf, {profile,cells=false,color,plain=false,mode,held,coalesceFrames,reuseTree=false}) {
  const {createElement:h, Timeline, createTestClock, runApp, runView, MemoryTransport,
    makeCaps, TerminalSession, presentation, useContainerSize, useEffect} = taf;
  const clock=createTestClock();
  // Link pressure and queue diagnostics use performance.now independently.
  // Freeze these too, without changing clocks in either checkout.
  const time=mock.method(performance,'now',clock.now);
  const caps=makeCaps(profile,color ? {color} : {});
  const wire=new MemoryTransport({cols:80,rows:25,cells,caps,capacity:held ? 1:128});
  const records=[], retained=[], keys=[], sent=[], edits=[], sizes=[], semantics=[], frames=[];
  let drained=0, blocked=0, revision, ctx, modal=false, draft='', expected='', error, mounts=0, unmounts=0, presses=0;
  const record = (kind, data) => records.push({kind,ms:clock.now(),data});
  const original=wire.write.bind(wire);
  wire.write=output=>{
    const writable=original(output);
    if (!writable) blocked++;
    const copy=structuredClone(output);
    retained.push({output,copy});
    record('accepted',{writable,output:copy});
    return writable;
  };
  const session=new TerminalSession(wire,{clock,diagnostics:true,mouse:cells,plain,
    onSemantics(items){semantics.push(items);record('semantics',structuredClone(items));}});
  presentation.get(session).viewClock=clock;

  const spec={id:'pulse',loop:true,tracks:[
    {target:'lamp',property:'x',from:0,to:12,durationMs:900},
    {target:'lamp',property:'fg',from:2,to:14,durationMs:900},
  ]};
  const capture=({key})=>{ keys.push(key); record('key',structuredClone(key)); };
  const map=new taf.Screen(8,1);
  map.put(0,0,'[====]');
  function Panel() {
    useEffect(()=>{mounts++;return ()=>{unmounts++;};},[]);
    const size=useContainerSize();
    return h('column',{grow:1},
      h('surface',{id:'map',frame:map,h:1,w:8,describe:()=> 'Handle',onPointer:event=>{presses++;record('click',event);}}),
      h('text',{h:1,fg:0x13492df,bg:0x1012377},'Café / 界 / e\u0301 / 👩‍💻 / '+size.cols),
      h(Timeline,{spec},h('text',{id:'lamp',h:1,w:2},'<>')),
      h('editor',{id:'draft',accessibleLabel:'Draft',autoFocus:true,grow:1,
        onKeyCapture:capture,onChange:({value})=>{draft=value;edits.push(value);record('edit',value);}}));
  }
  function tree() {
    return [
      h('container',{grow:1},h(Panel)),
      modal && h('box',{id:'modal',title:'Review',modal:true,w:24,h:6,center:true},
        h('button',{id:'resume',onKeyCapture:capture,onActivate:()=>{modal=false;}},'Resume')),
    ];
  }
  let cached, priorModal;
  const done=runApp(session,ui=>runView(ui,current=>{
    ctx=current;
    if (!reuseTree || !cached || priorModal!==modal) cached=tree();
    priorModal=modal;
    return cached;
  },{
    now:clock.now,coalesceFrames,reuseTree,maxKeysPerTurn:8,pointer:cells,motion:{mode,fps:12},
    onKey({key}) { if (key.name==='f2') modal=true; },
    onResize(){sizes.push([ctx.cols,ctx.rows]);record('resize',sizes.at(-1));},
    onFrame({coalesced,yieldDue}) {
      const frame={coalesced,yieldDue,focus:ctx.focused,cursor:{...session.screen.cursor},
        screen:session.screen.snapshot(),motion:structuredClone(ctx.motion.inspect()),draft};
      frames.push(frame);
      record('frame',frame);
    },
  }));
  done.catch(e=>{error=e;});
  async function settle() {
    for (let i=0;i<100;i++) {
      await turn();
      if (error) throw error;
      if (session.reading && !session.queue.length) return;
    }
    throw Error('A view failed to return to its reader');
  }
  function drain() {
    for (let i=0;i<8;i++) {
      const outputs=wire.take();
      if (!outputs.length) return;
      for (const output of outputs) {
        assert.equal(output,retained[drained++].output);
        if (cells) revision=output.pointerRevision;
        if (plain) assert.ok(!output.includes(27));
      }
    }
    throw Error('The writer did not drain');
  }
  const commands={backspace:'\x7f',f2:'\x1bOQ',enter:'\r'};
  function send(name,ch) {
    const key=ch ? {name,ch}:{name};
    sent.push(key);
    wire.send(cells ? key:caps.encode(ch ?? commands[name]));
    if (ch || name==='backspace') expected=ch ? expected+ch:expected.slice(0,-1);
  }
  function check() {
    assert.equal(draft,expected);
    assert.equal(ctx.focused,modal?'resume':'draft');
    const focused=semantics.at(-1).filter(item=>item.focused);
    assert.equal(focused.length,1);
    assert.equal(focused[0].label,modal?'Resume':'Draft');
    assert.equal('value' in focused[0],false);
    if (modal) assert.ok(!semantics.at(-1).some(item=>item.role==='editor'));
    else assert.ok(session.screen.cursor.visible);
    assert.equal(ctx.motion.get('pulse').status,plain||mode!=='full'?'finished':'playing');
    assert.equal(mounts,1);
    assert.equal(unmounts,0);
  }
  try {
    await settle();
    drain();
    check();
    const initialFrames=frames.length;
    clock.advance(375);
    await settle();
    const active=mode==='full' && !plain;
    if (active) {
      assert.ok(frames.length>initialFrames && ctx.motion.get('pulse').positionMs>0);
      assert.notDeepEqual(frames[0].screen,frames.at(-1).screen);
    }
    drain();
    if (cells) {
      assert.ok(revision);
      for (const action of ['press','release'])
        wire.send({kind:'pointer',revision,button:0,col:1,row:0,action,deltaRows:0,shift:false,alt:false,ctrl:false});
      await settle();
      drain();
      assert.equal(presses,1);
    }
    for (const ch of 'Café') {
      send('char',ch);
      await settle();
      check();
      drain();
    }
    const geometries=[[40,14],[132,43],[160,50],[240,80],[80,25]];
    for (const [cols,rows] of geometries) {
      // Occupy a one-slot writer, then leave it held across edits, resize,
      // a modal focus handoff, and an animation deadline.
      if (plain) {
        // Edits are deliberately hidden from readers. Change focus first
        // to generate a plain prompt the one-slot writer can hold.
        send('f2');
        await settle();
        send('enter');
        await settle();
      }
      send('char','A');
      await settle();
      const before=retained.length;
      if (held) assert.equal(before-drained,1);
      for (const ch of 'abcdef0123456789') send('char',ch);
      wire.resize(cols,rows);
      send('backspace');
      send('f2');
      await settle();
      assert.equal(modal,true);
      check();
      clock.advance(360);
      await settle();
      if (held) assert.equal(retained.length,before);
      drain();
      await settle();
      drain();
      send('enter');
      await settle();
      assert.equal(modal,false);
      check();
      drain();
      clock.advance(390);
      await settle();
      drain();
      check();
    }
    assert.deepEqual(keys,sent);
    assert.deepEqual(sizes,geometries);
    let prefix='';
    const expectedEdits=[];
    for (const key of sent) {
      if (key.name==='char') prefix+=key.ch;
      else if (key.name==='backspace') prefix=prefix.slice(0,-1);
      else continue;
      expectedEdits.push(prefix);
    }
    assert.deepEqual(edits,expectedEdits);
    const stats=session.diagnostics;
    record('diagnostics',stats);
    assert.equal(stats.overflows,0);
    assert.equal(stats.queueDepth,0);
    assert.equal(stats.blockedWrites,blocked);
    assert.equal(stats.deferredFlushes>0,held);
    const coalesced=frames.filter(f=>f.coalesced).length;
    assert.equal(coalesced>0,coalesceFrames);
    assert.ok(frames.some(f=>f.yieldDue));
    assert.ok(retained.length>0 && stats.inputSamples>0);
    ctx.exit(draft);
    assert.equal(await done,expected);
    assert.equal(ctx.motion.get('pulse'),undefined);
    assert.equal(session.reading,false);
    assert.equal(unmounts,1);
    session.close();
    drain();
    assert.equal(clock.pending,0);
    assert.equal(wire.eventNames().length,0);
    assert.equal(drained,retained.length);
    // Even the oldest accepted frame must still be detached after all edits.
    for (const {output,copy} of retained) assert.deepEqual(structuredClone(output),copy);
    const counts={keys:keys.length,edits:edits.length,resizes:sizes.length,clicks:presses,frames:frames.length,
      coalesced,semantics:semantics.length,accepted:retained.length,blocked,deferred:stats.deferredFlushes,
      cells:cells ? retained.length:0,bytes:cells ? 0:retained.reduce((n,{output})=>n+output.byteLength,0)};
    return {records,counts};
  } finally {
    session.close();
    await done.catch(()=>{});
    time.mock.restore();
  }
}

const [left='TAF',right='candidate']=process.argv.slice(2);
const frozen=await load(left), candidate=await load(right);
const totals={};
for (const scenario of cases) {
  try {
    const a=await trace(frozen,scenario), b=await trace(candidate,scenario);
    assert.equal(a.records.length,b.records.length);
    for (const [i,entry] of a.records.entries())
      assert.deepEqual(b.records[i],entry,'Mismatch at record '+i+' ('+entry.kind+', '+entry.ms+' ms)');
    assert.deepEqual(a.counts,b.counts);
    for (const [key,n] of Object.entries(a.counts)) totals[key]=(totals[key]??0)+n;
  } catch (error) {
    console.error('Parity failure',scenario);
    throw error;
  }
}
console.log(JSON.stringify({node:process.version,platform:process.platform,left,right,
  scenarios:cases.length,perCheckout:totals,identical:true},null,2));

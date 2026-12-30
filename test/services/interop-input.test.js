import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {createElement as h,runView,Timeline} from '@lowtolerance/taf';
import {createHub} from '@lowtolerance/taf/interop';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {createCommands} from '@lowtolerance/taf/ui/commands';
import {CommandMenu} from '@lowtolerance/taf/ui/command-menu';

function editor(t,hub,user,mode,stall) {
  const terminal = new MemoryTransport({cells:true,cols:40,rows:5});
  const session = new TerminalSession(terminal);
  const interop = hub.open({user,app:'mail',signal:session.signal,grants:['watch','join']});
  const revisions = [], attempts = [], markers = [];
  const spec = {id:'progress',tracks:[{target:'dot',property:'x',from:0,to:16,durationMs:128}],
    markers:[{name:'middle',atMs:64}]};
  let draft = '', friend, invalidate;
  const done = runApp(session,ui=>{
    const port = ui.services.interop;
    port.watch(revision=>{
      revisions.push(revision);
      [friend] = port.snapshot();
      invalidate();
      if (revisions.length===1) return stall;
    });
    const commands = createCommands([{id:'party.join',key:'J',label:'Join',
      enabled:()=>!!friend?.invite,run(){attempts.push(port.join(friend.invite));},
    }],{signal:ui.signal});
    return runView(ui,ctx=>{
      invalidate = ctx.invalidate;
      return [
        h('editor',{id:'draft',h:2,value:draft,onChange:e=>{draft=e.value;}}),
        h(CommandMenu,{id:'actions',y:2,h:1,commands}),
        h(Timeline,{spec,onMarker:()=>markers.push(draft.length)},h('text',{id:'dot',y:3,h:1,w:1},'*')),
      ];
    },{
      motion:{mode},now:()=>draft.length,coalesceFrames:true,maxTurnMs:1000,
      async onKey({key},ctx) {
        if (key.name==='escape') return ctx.exit(draft);
        await commands.dispatch(key);
      },
    });
  },{interop});
  t.after(async()=>{session.close(); await done.catch(()=>{});});
  return {terminal,session,done,revisions,attempts,markers,get draft(){return draft;},
    get friend(){return friend;}};
}

for (const mode of ['full','reduced','off']) {
  test(`128 keys stay in each editor through 1,000 presence changes with ${mode} motion`,async t=>{
    const hub = createHub({canSee:()=>true,now:()=>0});
    const game = hub.open({user:'Finch',app:'dcc',grants:['presence','offer']});
    t.after(()=>game.close());
    const gate = Promise.withResolvers(), admitted = [];
    const slow = editor(t,hub,'Alex',mode,gate.promise), fast = editor(t,hub,'Sam',mode);
    const offer = ({user})=>{admitted.push(user); return true;};
    game.enter(offer);
    await turn();
    const keys = Array.from({length:32},(_,i)=>'J'+String(i).padStart(3,'0'));
    const a = keys.join(''), b = keys.reverse().join('');
    for (const ch of a) slow.terminal.send({name:'char',ch});
    for (const ch of b) fast.terminal.send({name:'char',ch});
    // Yield between changes so the fast watcher can run during the input burst.
    for (let i=1;i<1000;i++) {
      game.enter(offer);
      await Promise.resolve();
      if (i%50===0) await turn();
      if (i===200) {
        for (const peer of [slow,fast]) assert.ok(peer.draft.length>0 && peer.draft.length<128);
      }
    }
    assert.deepEqual([slow.draft,fast.draft],[a,b]);
    assert.deepEqual(slow.revisions,[1]);
    assert.deepEqual(fast.revisions,Array.from({length:1000},(_,i)=>i+1));
    for (const peer of [slow,fast]) {
      assert.deepEqual(peer.attempts,[]);
      assert.deepEqual(peer.markers,mode==='full'?[64]:[]);
    }
    gate.resolve();
    await turn();
    assert.deepEqual(slow.revisions,[1,1000]);
    assert.equal(slow.friend.user,fast.friend.user);
    assert.notEqual(slow.friend.invite,fast.friend.invite);

    // Tab gives the command menu focus. Consuming the offer restores the editor.
    slow.terminal.send({name:'tab'});
    slow.terminal.send({name:'char',ch:'J'});
    slow.terminal.send({name:'char',ch:'J'});
    for (const peer of [slow,fast]) peer.terminal.send({name:'escape'});
    assert.deepEqual(await Promise.all([slow.done,fast.done]),[a+'J',b]);
    assert.deepEqual(admitted,['Alex']);
    assert.deepEqual(slow.attempts,['joined']);
    slow.session.close();
    fast.session.close();
    game.close();
    assert.deepEqual(hub.stats(),{ports:0,leases:0,subscriptions:0,queued:0,dropped:0,failures:0});
  });
}

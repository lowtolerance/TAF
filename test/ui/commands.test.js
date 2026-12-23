import test from 'node:test';
import assert from 'node:assert/strict';
import {runView} from '@lowtolerance/taf';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {createCommands} from '@lowtolerance/taf/ui/commands';

test('keyboard and named invocations check the same active scope at execution time',async()=>{
  let grant = true, calls = 0;
  const controller = new AbortController();
  const cmd = {id:'caller.join',key:'J',label:'Join',enabled:()=>grant,run:()=>{calls++;}};
  const c = createCommands([cmd],{signal:controller.signal});
  assert.deepEqual(c.list(),[{id:'caller.join',key:'j',label:'Join'}]);
  grant = false;
  assert.equal(await c.invoke(cmd.id),false);
  assert.deepEqual(c.list(),[]);
  grant = true;
  assert.equal(await c.dispatch({name:'char',ch:'j',alt:true}),false);
  assert.equal(await c.dispatch({name:'char',ch:'j'}),true);
  assert.equal(await c.invoke(cmd.id),true);
  controller.abort();
  assert.equal(await c.invoke(cmd.id),false);
  assert.equal(calls,2);
  assert.throws(()=>createCommands([cmd,{...cmd,id:'other.join',key:'j'}]),/duplicate/);
});

test('virtual character modifiers survive session normalization before shortcut dispatch',async t=>{
  const terminal = new MemoryTransport({cells:true});
  const session = new TerminalSession(terminal);
  t.after(()=>session.close());
  const received = [], handled = [];
  let runs = 0;
  const done = runApp(session,ui=>{
    const commands = createCommands([
      {id:'caller.join',label:'Join',key:'j',run(){runs++;}},
    ],{signal:ui.signal});
    return runView(ui,()=>'Press J',{
      async onKey({key},ctx) {
        if (key.name==='escape') return ctx.exit();
        received.push(key);
        handled.push(await commands.dispatch(key));
      },
    });
  });
  const keys = [
    {name:'char',ch:'j',ctrl:true},
    {name:'char',ch:'j',alt:true},
    {name:'char',ch:'j',ctrl:true,alt:true},
    {name:'char',ch:'J'},
  ];
  for (const key of keys) terminal.send({...key,text:'ignored',row:123,seq:'ignored'});
  terminal.send({name:'escape'});
  await done;
  assert.deepEqual(received,keys);
  assert.deepEqual(handled,[false,false,false,true]);
  assert.equal(runs,1);
});

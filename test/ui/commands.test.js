import test from 'node:test';
import assert from 'node:assert/strict';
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

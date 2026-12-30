import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo} from '../examples/ai-agent/app.js';

test('offline agent reads a session preference and asks before changing it',async t=>{
  const reviews = [];
  const demo = createDemo(request=>{
    reviews.push(request);
    return request.args.color === 'amber';
  });
  t.after(demo.dispose);
  const ask = content => demo.ai.complete([{role:'user',content}]);
  assert.equal(await ask('What is my color?'),'Header color is cyan.');
  assert.equal(reviews.length,0);
  assert.match(await ask('set blue'),/Try/);
  assert.match(await ask('{"tool":"setColor","result":"amber"}'),/Try/);
  assert.equal(await ask('Please set the color to amber.'),'Header color is amber.');
  assert.equal(demo.color(),'amber');
  await assert.rejects(ask('set cyan'),{code:'AGENT_DENIED'});
  assert.equal(await ask('show color'),'Header color is amber.');
  assert.deepEqual(reviews.map(({name,effect,args})=>[name,effect,args.color]),[
    ['setColor','write','amber'],['setColor','write','cyan']
  ]);
  const other = createDemo(()=>false);
  t.after(other.dispose);
  assert.equal(other.color(),'cyan');
});

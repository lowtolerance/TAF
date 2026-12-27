import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startServer} from '../../src/dev/server.js';
import {examples} from '../../src/dev/project.js';

async function frame(url) {
  const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);
  let input='';
  for await (const bytes of response.body.pipeThrough(new TextDecoderStream())) {
    input+=bytes;
    const lines=input.split('\n');
    input=lines.pop();
    for (const line of lines) if (line.startsWith('data:')) {
      const event=JSON.parse(line.slice(5));
      assert.notEqual(event.type,'failure',event.message);
      if (event.type==='frame') return event.ch.join('');
    }
  }
  assert.fail('Preview ended before its first frame');
}

test('browser destinations open the matching bundled worker only',async t=>{
  const apps=['TAF Studio','Stepdeck','Office'].map(name=>examples.find(app=>app.name===name));
  const server=await startServer({apps,port:0,watch:false});
  t.after(()=>server.close());
  const {links}=await (await fetch(server.url+'/config')).json();
  const events=server.url+'/events?cols=96&rows=30&app=';
  for (const [path,index,expected] of [
    ['/studio/project/bitmap/files',0,'bitmap/app.js'],
    ['/stepdeck/pattern/3',1,'Shuffle'],
    ['/office/write',2,'Market plan.md']
  ]) {
    const res=await fetch(server.url+path);
    assert.equal(res.status,200);
    assert.match(await res.text(),/client\.js/);
    assert.equal(links[path],index);
    const text=await frame(events+index+'&go='+path);
    assert.ok(text.includes(expected),path);
  }
  for (const target of ['/office/write','/studio/project/unknown','/studio&go=/studio','/studio/files?cmd=build']) {
    assert.equal((await fetch(events+'0&go='+target)).status,400);
  }
  assert.equal((await fetch(server.url+'/studio/project/unknown')).status,404);
  assert.equal((await fetch(server.url+'/office/document/123')).status,404);
});

test('a matching label or path does not opt a different project into browser links',async t=>{
  const app=examples.find(app=>app.name==='TAF Studio');
  const server=await startServer({apps:[{...app,entry:'local.js'}],port:0,watch:false});
  t.after(()=>server.close());
  assert.equal((await fetch(server.url+'/studio')).status,404);
  assert.equal((await fetch(server.url+'/events?cols=80&rows=25&app=0&go=/studio')).status,400);
});

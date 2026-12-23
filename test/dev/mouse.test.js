import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { cleanInput, startServer } from '../../src/dev/server.js';
import { bindMouse } from '../../src/dev/web/responsive.js';

const mouse = (revision, action, deltaRows = 0) => ({type:'mouse',event:{
  kind:'pointer', col:3, row:1, revision, action, deltaRows,
  button:action === 'wheel' ? null : 0, shift:false, ctrl:false, alt:false,
}});

test('canvas maps primary clicks and wheel to painted cells only, preserving browser zoom', () => {
  const canvas = Object.assign(new EventTarget(), {
    width:800, height:500,
    getBoundingClientRect:() => ({left:20,top:12,width:400,height:250}),
    setPointerCapture:id => assert.equal(id,7),
    focus() {},
  });
  const sent = [], frame = {cols:80,rows:25};
  const reset = bindMouse(canvas,() => frame, data => sent.push(data));
  const fire = (type, fields) => canvas.dispatchEvent(Object.assign(new Event(type,{cancelable:true}), {
    pointerId:7, isPrimary:true, button:0, clientX:39, clientY:23,
    shiftKey:false, ctrlKey:false, altKey:false, ...fields,
  }));
  assert.ok(fire('pointerdown'));
  assert.ok(fire('wheel',{deltaY:2}));
  frame.pointerRevision = 42;
  for (const fields of [{clientY:262},{clientX:19},{clientX:420},{button:2},{isPrimary:false}])
    assert.ok(fire('pointerdown',fields));
  assert.ok(fire('wheel',{deltaY:2,ctrlKey:true}));
  assert.equal(sent.length,0);

  assert.equal(fire('pointerdown',{shiftKey:true,ctrlKey:true}),false);
  fire('pointerup',{pointerId:8});
  fire('pointerup');
  assert.equal(fire('wheel',{deltaY:-120,altKey:true}),false);
  const press = mouse(42,'press'), wheel = mouse(42,'wheel',-1);
  press.event.shift = press.event.ctrl = wheel.event.alt = true;
  assert.deepEqual(sent,[press,mouse(42,'release'),wheel]);

  // At this zoom the first column fills pixels 0–7, inclusive.
  canvas.width = 600;
  fire('wheel',{clientX:25,deltaY:1});
  assert.equal(sent.at(-1).event.col,0);
  fire('wheel',{clientX:25.5,deltaY:1});
  assert.equal(sent.at(-1).event.col,1);

  fire('pointerdown');
  frame.pointerRevision++;
  fire('pointerup');
  assert.equal(sent.at(-1).event.revision,frame.pointerRevision);
  assert.equal(sent.at(-1).event.action,'release');
  for (const cancel of [()=>fire('pointercancel'),reset]) {
    fire('pointerdown');
    cancel();
    fire('pointerup');
    assert.equal(sent.at(-1).event.action,'press');
  }
});

test('preview validates mouse input separately from SQLite clicks', () => {
  const data = mouse(5,'press');
  const body = fields => ({...data,event:{...data.event,...fields}});
  assert.deepEqual(cleanInput(body({name:'escape',path:'ignored'})),data);
  for (const fields of [{revision:0},{row:60},{col:180},{row:-1},{col:0.25},
    {ctrl:'true'},{action:'wheel'},{action:'move'},{deltaRows:-1},{kind:'key'}])
    assert.equal(cleanInput(body(fields)),null);
  assert.equal(cleanInput({type:'mouse'}),null);
});

test('preview HTTP and worker dispatch click, scroll and keyboard in order, rejecting stale input', async t => {
  const dir = mkdtempSync(join(tmpdir(),'taf-mouse-'));
  const entry = join(dir,'app.mjs');
  const framework = new URL('../../src/index.js',import.meta.url).href;
  writeFileSync(entry,`
    import {createElement as h, runView} from ${JSON.stringify(framework)};
    export default function app(ui) {
      let clicks = 0, rows = 0;
      return runView(ui, () => h('column',{onScroll:e => {rows += e.deltaRows; return true;}},
        h('text',null,'Clicks '+clicks+' Rows '+rows),
        h('button',{id:'test',onActivate:() => clicks++},'Test')), {pointer:true});
    }
  `);
  const app = {name:'Mouse',entry,exportName:'default',path:'app.mjs',icon:'code'};
  const server = await startServer({apps:[app],port:0,watch:false});
  const abort = new AbortController(), signal = AbortSignal.any([abort.signal,AbortSignal.timeout(10000)]);
  t.after(async () => {
    abort.abort();
    await server.close();
    rmSync(dir,{recursive:true,force:true});
  });
  const res = await fetch(server.url+'/events?app=0&cols=80&rows=25',{signal});
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  async function next(type) {
    while (!pending.includes('\n\n')) {
      const {done,value} = await reader.read();
      assert.equal(done,false);
      pending += value;
    }
    const split = pending.indexOf('\n\n');
    const data = JSON.parse(pending.slice(6,split));
    pending = pending.slice(split+2);
    assert.equal(data.type,type,data.message);
    return data;
  }
  const {id,generation} = await next('ready');
  async function send(data, status=204) {
    const response = await fetch(server.url+'/input',{method:'POST',signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify({id,generation,...data})});
    assert.equal(response.status,status);
  }
  const {pointerRevision:revision} = await next('frame');
  assert.ok(revision > 0);
  await send({type:'pointer',x:3,y:1},409);
  const outside = mouse(revision,'press');
  outside.event.col = 80;
  await send(outside,409);
  await send(mouse(revision,'press'));
  assert.match((await next('frame')).ch.join(''),/^Clicks 0 Rows 0/);
  await send(mouse(revision,'release'));
  const clicked = await next('frame');
  assert.match(clicked.ch.join(''),/^Clicks 1 Rows 0/);
  await send(mouse(clicked.pointerRevision,'wheel',1));
  const scrolled = await next('frame');
  assert.match(scrolled.ch.join(''),/^Clicks 1 Rows 1/);
  await send({type:'resize',cols:60,rows:20});
  const resized = await next('frame');
  assert.notEqual(resized.pointerRevision,scrolled.pointerRevision);
  await send(mouse(scrolled.pointerRevision,'press'),409);
  await send({type:'keys',keys:[{name:'enter'}]});
  assert.match((await next('frame')).ch.join(''),/^Clicks 2 Rows 1/);
});

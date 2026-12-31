import test from 'node:test';
import assert from 'node:assert/strict';
import {createViewport3D} from '@lowtolerance/taf/3d';
import {assertCleanCapture,assertAccessible} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import workshop from '../examples/scene3d/app.js';

const pixelGrant={width:8,height:16};
const resize=(cols,rows)=>({resize:[cols,rows]});
const labels=point=>point.semantics.filter(s=>s.role==='surface').map(s=>s.label);
const image=point=>point.frame.images?.[0]?.pixels;

// Record every delivered frame, including the detached image and the native
// cell planes underneath it. Instrument the real viewport, not a fake frame.
async function route(steps,{reuse=true,grant=true,color='truecolor',profile='web',plain=false}={}) {
  const trace=[],allocations=[],calls=[];
  let wire;
  function viewport(options) {
    const view=createViewport3D(options);
    allocations.push(options);
    return {render(scene,pose){
      calls.push({scene,pose,tier:options.tier});
      return view.render(scene,pose);
    }};
  }
  const result=await runCapture(ui=>workshop(ui,{reuse,viewport}),
    {profile,plain,inspect:true,cols:80,rows:25},(point,index)=>{
      trace.push({...point,allocations:allocations.length,calls:calls.length});
      const step=steps[index];
      if(typeof step==='function') return step(wire);
      return typeof step==='string'?{key:step}:step;
    },{open(w){
      wire=w;
      if(profile==='web') {
        if(grant) w.pixels=pixelGrant;
        w.caps.color=color;
      }
    }});
  assertCleanCapture(result);
  if(!plain) assertAccessible(result);
  return {trace,calls,allocations,result};
}

test('Workshop fresh and reused panes match exactly through edits, undo, scrubbing and resize',async()=>{
  const steps=['a','h','h',']','l','u','enter','n','right','b','c','w','+','x','u',
    resize(91,28),resize(40,14),resize(20,8),'[',resize(80,25),'r','a','t','v','t','p','l','u','q'];
  const {trace,calls,result}=await route(steps);
  const fresh=await route(steps,{reuse:false});
  assert.deepEqual(result.result,fresh.result.result);
  for(const [i,point] of trace.entries()) {
    assert.deepEqual(point.frame,fresh.trace[i].frame,'frame '+i);
    assert.deepEqual(point.semantics,fresh.trace[i].semantics,'semantics '+i);
  }
  assert.equal(trace[0].calls,1);
  assert.equal(labels(trace[0]).length,1);
  assert.match(labels(trace[0])[0],/^ANSI 16/);
  assert.equal(labels(trace[1]).length,4);
  assert.deepEqual(calls.slice(1,5).map(c=>c.tier),['ansi16','indexed256','truecolor','graphics']);
  for(const c of calls.slice(1,5)) {
    assert.equal(c.scene,calls[1].scene);
    assert.equal(c.pose,calls[1].pose);
  }
  assert.equal(calls[5].scene,calls[1].scene,'scrub retains scene');
  assert.notEqual(calls[5].pose.x,calls[1].pose.x);
  assert.notEqual(calls[9].scene,calls[5].scene,'lighting rebuilds scene');
  assert.equal(calls[9].scene.children[0],calls[5].scene.children[0],'static skyline retained');
  assert.deepEqual(trace.slice(0,7).map(p=>[p.allocations,p.calls]),
    [[1,1],[5,5],[5,5],[5,5],[5,9],[5,13],[5,17]]);
  assert.ok(image(trace[1])?.length);
  assert.deepEqual(image(trace[1]),image(trace[2]),'help keeps pixels');
  assert.notDeepEqual(image(trace[3]),image(trace[4]),'camera moved');
  assert.notDeepEqual(image(trace[4]),image(trace[5]),'lighting changed');
  assert.deepEqual(trace[4].frame,trace[6].frame,'undo restores exact shot');
  assert.ok(trace.at(-1).calls<fresh.trace.at(-1).calls);
});

test('Workshop rechecks pixel regions, color and encoding on each redraw, including a HUD key',async()=>{
  for(const toggle of ['a','p']) {
    const {trace,allocations}=await route([toggle,']',
      w=>{w.caps.graphicsDisabled=true;return {key:'h'};},
      'right',
      w=>{w.caps.graphicsDisabled=false;return {key:'h'};},
      w=>{delete w.pixels;return resize(80,25);},
      w=>{w.pixels=pixelGrant;return resize(80,25);},
      w=>{w.caps.encoding='cp437';return {key:'h'};},
      w=>{w.caps.encoding='utf8';return {key:'h'};}],{color:256});
    for(const [i,p] of trace.entries()) {
      assert.ok(p.frame.fg.every(c=>c<256) && p.frame.bg.every(c=>c<256));
      assert.equal(!!image(p),[1,2,5,7,9].includes(i),'pixels at '+i);
      if(i>=2) assert.ok(labels(p).every(s=>s.includes('Shot 6/10')));
      if(i>=4) assert.ok(labels(p).every(s=>s.includes('X -1.5')));
    }
    assert.ok(allocations.every(o=>o.tier!=='truecolor'));
    assert.equal(allocations.filter(o=>o.tier==='graphics').length,4);
    assert.deepEqual(image(trace[5]),image(trace[7]));
    assert.deepEqual(image(trace[7]),image(trace[9]));
    assert.notDeepEqual(image(trace[2]),image(trace[5]));
    assert.deepEqual(labels(trace[8]).map(s=>s.split('.')[0]),['ANSI 16']);
    assert.ok(trace[8].frame.fg.every(c=>c<16) && trace[8].frame.bg.every(c=>c<8));
  }
});

test('Workshop stays session-local, does no plain raster work and never grants itself pixels',async()=>{
  const [a,b,reader]=await Promise.all([
    route(['a','right','h','q']),route(['a','p','q'],{grant:false}),
    route(['a','p','l',']','q'],{profile:'ansi',plain:true}),
  ]);
  assert.equal(a.result.result[0].x,-1.5);
  assert.equal(b.result.result[0].x,-2);
  assert.notEqual(a.calls[0].scene.children[0],b.calls[0].scene.children[0]);
  assert.ok(b.trace.every(p=>!image(p)));
  assert.equal(b.allocations.filter(o=>o.tier==='graphics').length,0);
  assert.equal(reader.allocations.length,0);
  assert.match(reader.result.text,/Selected column 1 of 3.*Shot 6\/10\. Day\./);
  assert.doesNotMatch(reader.result.text,/\x1b/);
});

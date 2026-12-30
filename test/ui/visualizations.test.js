import test from 'node:test';
import assert from 'node:assert/strict';
import {Chart,Sparkline,Meter,Waveform,createElement as h,createView,draw} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {drawChart,sparkline,ticks} from '@lowtolerance/taf/ui/chart-renderer';
import * as office from '../../examples/office/charts.js';
import app from '../../examples/charts/app.js';
import studio from '../../examples/studio/app.js';

test('Office uses the same engine, including bounded degenerate tick generation',()=>{
  assert.equal(drawChart,office.drawChart);
  assert.equal(sparkline,office.sparkline);
  for (const [a,b] of [[1e40,1e40],[0,0],[1,1+Number.EPSILON],[-42,-42]]) {
    const marks=ticks(a,b,8);
    assert.ok(marks.length>=2 && marks.length<=512 && marks.at(-1)>marks[0]);
  }
});

test('charts reflow, summarize series in plain text and tolerate missing values',()=>{
  const view=createView(),screen=new Screen(58,15);
  const tree=h(Chart,{title:'Demand',grow:1,labels:['Jan','Feb','Mar'],
    series:[{name:'Load',values:[-2,null,7]},{name:'Cost',values:[9,2,1]}]});
  view.draw(screen,tree);
  assert.match(screen.ch.join(''),/Demand/);
  assert.match(renderPlain(view.describe()),/Load min -2, max 7, last 7.*Cost min 1/);
  screen.resize(12,4); view.draw(screen,tree);
  screen.resize(60,19); view.draw(screen,tree);
  assert.match(screen.ch.join(''),/Demand/);
  view.draw(screen,h(Chart,{grow:1,data:[]}));
  assert.match(renderPlain(view.describe()),/No data/);
  view.dispose();
});

test('waveform preserves impulses and meter clamps fill while reporting real units',()=>{
  const s=new Screen(4,5), samples=new Float32Array(4096);
  samples[17]=1; samples[18]=-1;
  draw(s,h(Waveform,{samples,w:4,h:5}));
  for(let y=0;y<5;y++) assert.equal(s.get(0,y).ch,'█');
  const view=createView();
  view.draw(s,h(Meter,{accessibleLabel:'RPM',value:120,max:100,warning:90,w:4}));
  assert.equal(s.get(0,0).fg,12);
  assert.equal(s.ch.slice(0,4).join(''),'████');
  assert.match(renderPlain(view.describe()),/RPM 120/);
  view.dispose();
});

test('reject invalid plot inputs before encoding',()=>{
  assert.throws(()=>Chart({data:[1],labels:[]}));
  assert.throws(()=>Chart({data:[1],series:[]}));
  assert.throws(()=>Chart({series:Array(9).fill({values:[]})}));
  assert.throws(()=>Chart({data:[Infinity]}));
  assert.throws(()=>Sparkline({values:[NaN]}));
  assert.throws(()=>Meter({min:1,max:1,value:1}));
  assert.throws(()=>Waveform({samples:new Float32Array(262145)}));
});

for (const profile of ['ansi','web']) test('Studio charts sample and all chart modes on '+profile,async()=>{
  async function show(target,keys,cols=60,rows=18) {
    const r=await captureApp(target,{profile,cols,rows,steps:keys.map(key=>({key})),reducedMotion:true,inspect:true});
    assertCleanCapture(r);assertAccessible(r);
    return r;
  }
  const gallery=await show(studio,Array(6).fill('g'),80,25);
  assert.match(gallery.text,/Charts and meters/);
  for (const [n,type] of ['line','column','bar'].entries()) {
    const r=await show(app,Array(n).fill('space'));
    assert.match(r.text,new RegExp('Sample load.*'+type));
    if (profile==='ansi') {
      assert.doesNotMatch(r.text,/[⠀-⣿▁-▃▅-▇]/u);
      assert.doesNotMatch(decodeCP437(Buffer.from(r.wireBase64,'base64')).replace(/\x1b\[\?/g,''),/\?/);
    } else if (!n) assert.match(r.text,/[⠀-⣿]/u);
  }
});

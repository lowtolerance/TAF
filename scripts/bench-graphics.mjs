// Local CPU and encoded payload only. A synthetic 20 Hz clock advances an
// actual JSX timeline. Setup, assertions and warm-up are outside the samples.
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
import {
  Editor, Layer, Panel, Sprite, Surface, Text, Timeline, createElement as h, createSurface,
  createView, decodeFrames, drawing, linearGradient, subcells, themes,
} from '@lowtolerance/taf';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {Screen,hex} from '@lowtolerance/taf/term/screen';

const {quick=false} = parseArgs({options:{quick:{type:'boolean'}}}).values;
const cols=80, rows=25, stepMs=50;
const warmup=quick ? 20 : 150, samples=quick ? 150 : 1500;
const width=cols-2, height=rows-2;
const chart = subcells(width,height,hex('0c1d34'));
const ink = linearGradient(0,0,width-1,0,hex('35e3bb'),hex('ecac53'));
const series = [26,13,24,19,32,12,18,10,17,29,15,22];
for (let i=1;i<series.length;i++)
  chart.line((i-1)*7,series[i-1],i*7,series[i],ink);
const grid = createSurface(width,height);
const ticks = drawing(grid,{glyph:'·',bg:1});
for (let x=0;x<width;x+=7) ticks.line(x,0,x,height-1,14);
const beacon = decodeFrames({kind:'sprite',version:1,cols:3,rows:1,
  frames:['─■─',' ■ '].map(data=>({data,fg:11,bg:0,durationMs:100}))});
const path = {id:'sweep',loop:true,tracks:[
  {target:'marker',property:'x',from:0,to:width-3,durationMs:(width-3)*stepMs},
]};

// The plot, its grid, the active editor, and the sprite share one diff.
const tree = h(Panel,{title:'Field log',kind:'single',w:cols,h:rows},
  h(Layer,{w:width,h:height},
    h(Timeline,{spec:path},
      h(Sprite,{id:'marker',zIndex:3,y:2,w:3,h:1,sequence:beacon,transparentSpaces:true,decorative:true})),
    h(Surface,{frame:chart.frame,describe:()=>'Signal history'}),
    h(Surface,{frame:grid,opacity:0.38,blend:'screen',decorative:true}),
    h(Layer,{x:41,y:13,w:34,h:8,opacity:0.85,zIndex:2},
      h(Panel,{kind:'single',title:'Notes'},
        h(Editor,{id:'notes',autoFocus:true,accessibleLabel:'Notes',defaultValue:'Antenna 7\nSignal steady'}))),
    h(Text,{x:2,y:1,w:16,h:1},'Signal history')));

function stats(values) {
  const sorted = values.slice().sort((a,b)=>a-b);
  const p = n=>Number(sorted[Math.ceil(n*sorted.length)-1].toFixed(4));
  return {p50:p(.5),p95:p(.95),p99:p(.99),max:p(1)};
}

function run(profile,mode) {
  const screen = new Screen(cols,rows), caps = makeCaps(profile);
  let now=0;
  const view = createView({now:()=>now,theme:themes.ocean,motion:{mode,fps:1000/stepMs}});
  const paint=[], render=[], bytes=[];
  function frame(measured) {
    const start = performance.now();
    screen.clear();
    view.draw(screen,tree);
    const painted = performance.now();
    const output = screen.render(caps);
    const encoded = caps.encode(output);
    const end = performance.now();
    if (measured) {
      paint.push(painted-start);
      render.push(end-painted);
      bytes.push(encoded.length);
    }
    if (profile==='ansi') {
      assert.doesNotMatch(output,/\x1b(?:P|_G)|\x1b\[(?:\d+;)*(?:38|48);[25];/);
      assert.equal(caps.decode(encoded),output);
    }
    return encoded.length;
  }
  try {
    const initialBytes = frame(false);
    assert.ok(initialBytes>0);
    assert.equal(view.focused,'notes');
    assert.equal(screen.cursor.visible,true);
    assert.match(screen.ch.join(''),/Signal history.+■.+[▀▄].+Signal steady/);
    const initial = screen.snapshot();
    assert.equal(frame(false),0);
    assert.deepEqual(screen.snapshot(),initial);
    for (let i=0;i<warmup+samples;i++) {
      now+=stepMs;
      const size = frame(i>=warmup);
      assert.equal(size>0,mode==='full');
    }
    if (mode==='reduced') {
      assert.equal(view.nextUpdateIn(),undefined);
      assert.deepEqual(screen.snapshot(),initial);
    }
    return {profile,mode,initialBytes,paintMs:stats(paint),renderAndEncodeMs:stats(render),
      frameBytes:stats(bytes),totalBytes:bytes.reduce((a,b)=>a+b,0)};
  } finally {
    view.dispose();
    assert.deepEqual(view.motion.inspect(),[]);
  }
}
const runs = [];
for (const profile of ['ansi','modern'])
  for (const mode of ['full','reduced']) runs.push(run(profile,mode));
console.log(JSON.stringify({node:process.version,platform:process.platform,quick,cols,rows,stepMs,warmup,samples,runs},null,2));

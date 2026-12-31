import assert from 'node:assert/strict';
import test from 'node:test';
import {Bitmap,createElement as h,createProgressiveTheme,presentationTier,runView} from '@lowtolerance/taf';
import {assertProgressiveApp} from '@lowtolerance/taf/testing';
import {hex} from '@lowtolerance/taf/term/screen';

const ink = hex('#df904a');
const theme = createProgressiveTheme({
  ansi16:{base:{fg:7,bg:0},button:{fg:15,bg:7},focus:{fg:0,bg:6}},
  indexed256:{base:{fg:173,bg:235}},truecolor:{base:{fg:ink}},
});
const steps = ['enter','tab','enter'].map(key=>({key}));
const image = {width:2,height:2,pixels:Uint16Array.of(0,31,31,0)};

function counter(change=()=>({})) {
  return ui=>{
    let value = 0;
    const started = ui.capabilities.graphicsMode;
    return runView(ui,({exit})=>{
      const caps = ui.capabilities;
      const tier = caps.plain ? 'plain' : presentationTier(caps,caps.graphicsMode);
      const edit = change({tier,value,cols:ui.cols,lost:started==='web' && tier!=='graphics'});
      return h('layer',{theme:theme(caps,caps.graphicsMode)},
        h('column',{w:18,h:5},
          h('text',edit.style ?? {},edit.label ?? 'Café ✓ '+value),
          h('button',{onActivate:()=>value++},'Add'),
          !edit.hide && h('button',{onActivate:()=>exit(edit.result ?? value)},'Quit')),
        tier==='graphics' && !edit.skip && h(Bitmap,{frame:image,x:16,y:5,w:3,h:2,decorative:true}));
    });
  };
}

test('same keyboard decisions on native colors, CP437 bytes and a real web pixel grant',async()=>{
  const modes = [];
  const {runs} = await assertProgressiveApp(counter(),{
    steps,expectedResult:1,withdrawAfter:1,requirePixels:true,
    check({tier,scenario,step,cols,frame,text,wireBase64,semantics}) {
      if (scenario==='withdrawal' && cols===80) modes.push(tier);
      if (tier==='plain') {
        if (!step) assert.match(text,/> button Add .*activate\r\nbutton Quit/);
        if (step===1) assert.match(text,/Café √ 1/);
        if (step===2) assert.match(text,/> button Quit/);
        return;
      }
      assert.ok(text.includes('Add') && text.includes('Quit'));
      assert.ok(text.includes('Café '+(tier==='ansi16'?'√':'✓')+' '+Number(step>0)));
      assert.equal(semantics.find(s=>s.focused).label,step>=2?'Quit':'Add');
      const bytes = Buffer.from(wireBase64,'base64');
      if (!step && tier==='ansi16') {
        assert.ok(bytes.includes(Buffer.from([0x82,32,0xfb])));
        assert.doesNotMatch(bytes.toString('latin1'),/\x1b\[[\d;]*(?:38|48);[25];/);
        assert.ok(frame.ch.includes('✓'));
      }
      if (!step && tier==='indexed256') assert.match(bytes.toString(),/38;5;173/);
      if (!step && scenario==='truecolor') assert.match(bytes.toString(),/38;2;223;144;74/);
      assert.equal(!!frame.images?.length,tier==='graphics');
    },
  });
  assert.deepEqual(modes,['graphics','graphics','truecolor','truecolor','truecolor']);
  assert.equal(runs.length,21);
  assert.equal(runs.filter(r=>r.pixels).length,6);
  assert.deepEqual(runs.filter(r=>r.scenario==='ansi16').map(r=>[r.cols,r.rows]),[[80,25],[40,14],[20,8]]);
  assert.doesNotMatch(JSON.stringify(runs),/Café|Quit|wireBase64/);
});

test('plain announces unsolicited news once and omits the per-tick counter',async()=>{
  const app = ui=>{
    return runView(ui,({animationMs})=>h('column',{},
      h('status',{},animationMs ? 'Order ready' : 'Waiting'),
      h('text',{},'Tick '+animationMs)),{tickMs:20});
  };
  await assertProgressiveApp(app,{steps:[{advance:20},{advance:20}],check({tier,text,step}) {
    if (tier!=='plain') return;
    if (step===1) assert.equal(text.trim(),'status Order ready');
    if (step===2) assert.equal(text,'');
  }});
});

for (const [name,change,failure] of [
  ['bright background',({tier})=>tier==='ansi16'?{style:{bg:8}}:{},/ansi16 .*bg palette/],
  ['non-native ink',({tier})=>tier==='ansi16'?{style:{fg:16}}:{},/ansi16 .*fg palette/],
  ['quantized RGB',({tier})=>tier==='indexed256'?{style:{fg:ink}}:{},/indexed256 .*fg palette/],
  ['silent glyph loss',()=>({label:'Café ☃'}),/ansi16 .*CP437 substitution/],
  ['hidden plain action',({tier})=>({hide:tier==='plain'}),/ansi16 .*controls/],
  ['hidden narrow action',({cols})=>({hide:cols===20}),/plain 20x8 .*controls/],
  ['intermediate state',({tier,value})=>tier==='truecolor' && value ? {label:'Wrong'}:{},/truecolor .*step 1: semantic/],
  ['different exit',({tier})=>tier==='graphics'?{result:9}:{},/graphics .*exit result/],
  ['lost fallback',({lost})=>({hide:lost}),/withdrawal .*step 1: controls/],
  ['only startup pixels',({value})=>({skip:value>0}),/withdrawal .*no pixels at withdrawal/],
  ['missing pixels',()=>({skip:true}),/graphics .*missing granted pixels/],
]) test('rejects '+name,async()=>{
  await assert.rejects(assertProgressiveApp(counter(change),{steps,withdrawAfter:1,requirePixels:true}),failure);
});

test('invalid scripts and misspelled assertions fail before launch',async()=>{
  let calls = 0;
  for (const options of [{withdrawAfter:1},{steps:[{resize:[40,14]}]},{requirePixel:true},
    {steps:[{click:[1,1]}]},{steps:[{key:'not-a-key'}]}])
    await assert.rejects(assertProgressiveApp(()=>calls++,options));
  assert.equal(calls,0);
});

test('qualification follows the active child while its parent is suspended',async()=>{
  const parent = ui=>ui.push(counter());
  await assertProgressiveApp(parent,{steps,withdrawAfter:1,expectedResult:1});
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement as h, createView, Timeline} from '@lowtolerance/taf';
import {composeTransition} from '@lowtolerance/taf/ui/transition';
import {Screen} from '@lowtolerance/taf/term/screen';

function scene(lines,fg) {
  const s = new Screen(3,lines.length);
  lines.forEach((value,y)=>s.put(0,y,value,{fg:fg+y,bg:2,at:1}));
  return s.snapshot();
}
const first = scene(['abc','d界','ghi','jkl'],1);
const second = scene(['ABC','D語','GHI','JKL'],8);

test('vertical composition copies complete styled rows and static modes snap to the destination',()=>{
  for (const transition of ['wipeDown','slideDown']) {
    const sample = (t,mode)=>composeTransition(first,second,t,{transition,mode});
    assert.deepEqual(sample(0),first);
    assert.deepEqual(sample(1),second);
    assert.deepEqual(sample(0.5,'reduced'),second);
    assert.deepEqual(sample(0,'off'),second);
    const halfway = sample(0.5);
    const slide = transition==='slideDown';
    assert.equal(halfway.ch.join(''),slide ? 'GHIJKLabcd界' : 'ABCD語ghijkl');
    assert.deepEqual([0,3,6,9].map(i=>halfway.fg[i]),slide?[10,11,1,2]:[8,9,3,4]);
    assert.deepEqual(composeTransition(first,scene(['End'],1),0.5,{transition}),scene(['End'],1));
  }
});

test('JSX and imperative downward entry agree for independent layers and replacement snapshots',()=>{
  for (const transition of ['wipeDown','slideDown']) for (const jsx of [true,false]) {
    let now = 0;
    const view = createView({now:()=>now});
    const s = new Screen(3,4);
    const spec = {id:'show',tracks:[{target:'panel',durationMs:100,transition}]};
    if (!jsx) view.motion.play(spec);
    for (const replacement of [false,true]) {
      const target = h('surface',{id:'panel',w:3,h:4,frame:second,outgoingFrame:replacement ? first : undefined});
      const tree = [h('surface',{frame:first}),jsx?h(Timeline,{spec},target):target];
      view.draw(s,tree);
      now = 50;
      view.draw(s,tree);
      const left = transition==='slideDown' ? 'GHIJKL':'ABCD語';
      const right = transition==='slideDown' && replacement ? 'abcd界':'ghijkl';
      assert.equal(s.ch.join(''),left+right);
    }
    view.motion.dispose();
  }
});

test('downward disclosure blocks pointer fallthrough below the moving edge',async()=>{
  const v = createView({pointer:true,now:()=>0});
  const s = new Screen(8,4);
  v.motion.play({id:'slide',tracks:[{target:'front',transition:'slideDown',durationMs:100}]});
  v.draw(s,[h('button',{id:'back',y:3,h:1},'Back'),h('column',{id:'front',h:4},'cover')]);
  assert.equal(await v.dispatchPointer({kind:'pointer',col:2,row:3,button:0,action:'press',
    deltaRows:0,shift:false,alt:false,ctrl:false,revision:v.revision}),false);
});

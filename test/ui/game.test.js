import test from 'node:test';
import assert from 'node:assert/strict';
import {createView,createElement as h,GameViewport,GameHUD,DialogueBox,Cutscene,
  createTilemap,decodeFrames} from '@lowtolerance/taf';
import {Screen} from '@lowtolerance/taf/term/screen';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import {renderPlain} from '@lowtolerance/taf/ui/semantics';
import {captureApp,assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import app from '../../examples/game/app.js';
import studio from '../../examples/studio/app.js';

const sequence=decodeFrames({version:1,kind:'sprite',cols:1,rows:1,
  frames:['A','B','C'].map(data=>({durationMs:100,data}))});
test('camera, viewport allocation and frontmost sprite picking',async()=>{
  const map=createTilemap({cols:20,rows:8,width:1,height:1,tiles:sequence.frames});
  const screen=new Screen(20,5),view=createView({pointer:true});
  let hit;
  const draw=w=>view.draw(screen,h(GameViewport,{id:'field',map,x:2,y:1,w,h:3,camera:{x:5,y:2},
    accessibleLabel:'Pilot near exit',onPick:p=>{hit=p;},
    sprites:['floor','pilot'].map((id,i)=>({id,x:6,y:3,frame:sequence.frames[i]}))}));
  draw(10);
  assert.equal(screen.ch[43],'B');
  assert.match(renderPlain(view.describe()),/Pilot near exit/);
  for(const action of ['press','release']) await view.dispatchPointer({kind:'pointer',action,revision:view.revision,
    button:0,col:3,row:2,deltaRows:0,alt:false,ctrl:false,shift:false});
  assert.deepEqual(hit,{x:6,y:3,sprite:'pilot'});
  draw(6);
  assert.equal(map.frame.cols,6);
  assert.equal(map.frame.rows,3);
  view.dispose();
});

test('cutscene uses view clock, marker, replay revision and static poster',()=>{
  let t=0,count=0;
  const view=createView({now:()=>t}),s=new Screen(6,2);
  function draw(revision=0) {
    view.draw(s,h(Cutscene,{id:'open',sequence,revision,poster:1,accessibleLabel:'Opening',
      markers:[{name:'cue',atMs:100}],onMarker:()=>count++}));
    return s.ch[0];
  }
  assert.equal(draw(),'A');
  t=230;
  assert.equal(draw(),'C');
  assert.equal(count,1);
  assert.equal(draw(1),'A');
  view.motion.setMode('reduced');
  assert.equal(draw(2),'B');
  assert.equal(view.nextUpdateIn(),undefined);
  view.dispose();
});

test('bounded stats and literal dialogue in plain output',()=>{
  const view=createView(),s=new Screen(32,5);
  view.draw(s,h('layer',{w:32,h:5},h(GameHUD,{w:32,stats:[{name:'HP',value:8,max:10}]}),
    h(DialogueBox,{w:32,y:1,h:3,speaker:'Pilot',text:'Stop\x1b[2J now'})));
  const text=renderPlain(view.describe());
  assert.match(text,/HP 8\/10/);
  assert.match(text,/Stop\?\[2J now/);
  assert.throws(()=>GameHUD({stats:[{name:'HP',value:NaN}]}));
  assert.throws(()=>Cutscene({id:'bad',sequence,poster:4,accessibleLabel:'Start'}));
  view.dispose();
});

for (const profile of ['ansi','web']) test('Studio game launch, docking and replay '+profile,async()=>{
  async function show(target,steps) {
    const r=await captureApp(target,{profile,cols:80,rows:25,inspect:true,reducedMotion:true,steps});
    assertCleanCapture(r);assertAccessible(r);
    if (profile==='ansi' && target===app)
      assert.match(decodeCP437(Buffer.from(r.wireBase64,'base64')),/Flight(?: |\x1b\[C)control/);
    return r.text;
  }
  assert.match(await show(studio,Array(8).fill({key:'g'})),/Game and cutscene/);
  const steps=[{key:'enter'},{resize:[28,10]},...Array(8).fill({key:'right'})];
  assert.match(await show(app,steps),/Docked!/);
  assert.match(await show(app,[...steps,{key:'r'}]),/Enter to launch/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {tierGrid} from '@lowtolerance/taf/ui/tier-grid';
import {assertAccessible,assertCleanCapture} from '@lowtolerance/taf/testing';
import {runCapture} from '../src/testing/capture.js';
import {decodeCP437} from '@lowtolerance/taf/term/cp437';
import watch from '../examples/night-watch/app.js';
import ferry from '../examples/star-ferry/app.js';
import craft from '../examples/craft/app.js';
import {createRoom} from '../examples/craft/room.js';

const grant={width:8,height:16};
const resize=(cols=80,rows=25)=>({resize:[cols,rows]});
const label=p=>p.semantics.map(s=>s.label).join(' ');
const screen=p=>p.frame.ch.join('');
const hasImage=p=>!!p.frame.images?.length;
const deny=w=>{delete w.pixels;return resize();};
const restore=w=>{w.pixels=grant;return resize();};
const mixed=w=>{w.caps.color=256;return resize();};
const downgrade=w=>{w.caps.color=16;return resize();};

async function trace(app,steps,{profile='web',plain=false,indexed=false}={}) {
  let wire;
  const points=[];
  const capture=await runCapture(app,{profile,plain,seed:42,reducedMotion:true,cols:80,rows:25},(point,i)=>{
    const {frame}=point;
    if (plain || !wire.pixels || wire.caps.color===16) assert.ok(!hasImage(point));
    if (!plain && wire.caps.color!=='truecolor') {
      const cap=wire.caps.color===16;
      assert.ok(frame.fg.every(v=>v<=(cap?15:255)));
      assert.ok(frame.bg.every(v=>v<=(cap?7:255)));
    }
    points.push(point);
    const step=steps[i];
    if (typeof step==='function') return step(wire);
    return typeof step==='string'?{key:step}:step;
  },{open(w){
    wire=w;
    if (profile==='web') w.pixels=grant;
    if (indexed) w.caps.color=256;
  }});
  assertCleanCapture(capture);
  if (!plain) assertAccessible(capture);
  return points;
}

test('tier grid keeps equal pane sizes, live grants, odd dimensions and heading space',()=>{
  const caps={encoding:'utf8',color:256,graphicsMode:'web',cells:true};
  const bounds={x:1,y:2,w:81,h:23,minWidth:40,minHeight:10};
  const panes=tierGrid(caps,bounds);
  assert.deepEqual(panes,[
    {tier:'ansi16',x:1,y:3,w:40,h:10},
    {tier:'indexed256',x:42,y:3,w:40,h:10},
    {tier:'graphics',x:1,y:15,w:40,h:10},
  ]);
  for(const mode of ['kitty','sixel','text']) {
    const choices=tierGrid({...caps,graphicsMode:mode,cells:false},bounds);
    assert.deepEqual(choices.map(v=>v.tier),['ansi16','indexed256']);
  }
  for(const restricted of [{plain:true},{encoding:'cp437'},{color:16}])
    assert.deepEqual(tierGrid({...caps,...restricted},bounds),[]);
  assert.equal(tierGrid({...caps,graphicsDisabled:true},bounds).length,2);
  assert.deepEqual(tierGrid(caps,{...bounds,w:79}),[]);
  assert.deepEqual(tierGrid(caps,{...bounds,h:21}),[]);
  for(const bad of [{w:NaN},{y:-1},{minHeight:0},{h:Infinity}])
    assert.throws(()=>tierGrid(caps,{...bounds,...bad}),RangeError);
});

const journeys=[
  {app:ferry,name:'Star Ferry',route:'wddwdddddssdssddddwwdssdddddwwwdddwddsddsd',
    identity:/^Ferry at /,done:/All four stars delivered/,mid:/Sound +2\/4/,turn:21},
  {app:watch,name:'Night Watch',route:'wwddwddxdwwwwdddddssssdddsssddd',
    identity:/^You at /,done:/ESCAPED/,mid:/KEY HELD/,turn:17},
];
for (const {app,name,route,identity,done,mid,turn} of journeys)
  test(name+' keeps one active game through grant changes, narrow views and every turn',async()=>{
    const actions=[...route],before=actions.slice(0,turn),after=actions.slice(turn);
    const at=point=>point.semantics.map(s=>s.label).filter(t=>identity.test(t));
    const reference=await trace(app,actions,{profile:'ansi'});
    const changes=[mixed,deny,resize(40,14),restore,downgrade,mixed,'c','c'];
    const live=await trace(app,['c',...before,...changes,...after]);
    assert.ok(!hasImage(live[0]));
    assert.ok(hasImage(live[1]));
    assert.match(screen(live[1]),/4 VIEWS/);
    // Check real cell colors inside each pane, excluding the headings.
    const {fg,bg}=live[1].frame;
    const pens=(x,y)=>[fg,bg].flatMap(a=>Array.from(a).filter((v,i)=>
      i%80>=x && i%80<x+40 && i>=y*80 && i<(y+9)*80));
    assert.ok(pens(0,2).every(c=>c<16));
    assert.ok(pens(40,2).every(c=>c<256) && pens(40,2).some(c=>c>=16));
    assert.ok(pens(0,13).some(c=>c>=256));
    const checkpoints=live.slice(turn+1,turn+changes.length+2);
    assert.deepEqual(checkpoints.map(hasImage),[true,true,false,false,true,false,true,false,true]);
    assert.ok(!screen(checkpoints[1]).includes('RGB'));
    assert.match(screen(checkpoints[1]),/3 VIEWS/);
    assert.match(screen(checkpoints[2]),/2 VIEWS/);
    for (const p of checkpoints) {
      assert.match(screen(p),mid);
      for (const text of at(p)) assert.equal(text,at(reference[turn])[0]);
    }
    const frames=[...live.slice(1,turn+2),...live.slice(turn+changes.length+2)];
    assert.equal(frames.length,actions.length+1);
    for(const [i,point] of frames.entries()){
      const expected=i<=turn?4:3;
      const targets=at(point);
      assert.equal(targets.length,expected);
      assert.deepEqual(targets,Array(expected).fill(at(reference[i])[0]));
      assert.deepEqual([...screen(point).matchAll(/Tick (\d+)/g)].map(m=>+m[1]),Array(expected).fill(i));
    }
    assert.match(screen(live.at(-1)),done);
    assert.match(screen(reference.at(-1)),done);
  });

test('Compare remains safe if the terminal shrinks below the status bars',async()=>{
  for (const {app} of journeys) {
    const points=await trace(app,[resize(12,2),'c',resize(),'c']);
    assert.ok(!hasImage(points[3]));
    assert.ok(hasImage(points[4]));
  }
});

test('Craft mine, recipe, refusal and placement preserve one inventory at every tier and in plain text',async()=>{
  const actions=[...'fi11i6e'];
  let baseline;
  for (const setup of [{profile:'ansi'},{profile:'modern',indexed:true},{profile:'modern'},{profile:'web'},
    {profile:'web',indexed:true},{profile:'ansi',plain:true}]) {
    const room=createRoom({automatic:false});
    const steps=await trace(ui=>craft(ui,{room}),actions,setup);
    const script=steps.map(label);
    assert.match(script[1],/Mined Crystal/);
    assert.match(script[2],/Crystal 1/);
    assert.match(script[3],/Made 4 Sand.*Sand 4.*Crystal 0/);
    assert.match(script[4],/Need materials.*Sand 4/);
    assert.match(script.at(-1),/Placed Sand/);
    baseline??=script;
    assert.deepEqual(script,baseline);
    assert.equal(room.online,0);
    const member=room.join('local');
    assert.equal(member.inventory[7],3);
    member.leave();
    if(setup.profile==='web') assert.ok(steps.every(hasImage));
    if(setup.profile==='ansi' && !setup.plain) {
      const text=decodeCP437(Buffer.from(steps[0].wireBase64,'base64'));
      assert.match(text,/TAF-CRAFT/);
      assert.doesNotMatch(text,/\x1b_G|[34]8;[25];/);
    }
  }
});

test('Craft drops pixels to indexed HUD, keeps the open bag and restores without repeating a purchase',async()=>{
  const room=createRoom({automatic:false});
  const points=await trace(ui=>craft(ui,{room}),['f','i','1',deny,restore,'i','t','t','t'],{indexed:true});
  assert.ok(hasImage(points[3]));
  assert.match(screen(points[4]),/SAND/);
  assert.match(label(points[4]),/Made 4 Sand/);
  assert.equal(label(points[5]),label(points[3]));
  assert.deepEqual(points[5].frame.images,points[3].frame.images);
  assert.deepEqual(points.slice(-3).map(hasImage),[false,false,true]);
  assert.match(screen(points.at(-3)).slice(0,80),/ 16 /);
  assert.match(screen(points.at(-2)).slice(0,80),/ 256 /);
});

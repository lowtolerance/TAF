import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {Animate, createElement as h, createView, decodeFrames, draw, prepareFrame, runView, Sprite,
  Timeline, TimelineControls} from '@lowtolerance/taf';
import {createAudio} from '@lowtolerance/taf/audio';
import {Screen} from '@lowtolerance/taf/term/screen';
import {TerminalSession} from '@lowtolerance/taf/session';
import {runApp} from '@lowtolerance/taf/runtime';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';

const sheet = decodeFrames({version:1,kind:'sprite',cols:3,rows:1,
  frames:[{durationMs:100,data:' X '},{durationMs:200,data:' Y '}]});
const track = {target:'ship',property:'x',durationMs:300,from:0,to:6};
const cues = [{name:'hit',asset:'hat',maxLateMs:50}];
const spec = {id:'path',tracks:[track],markers:[{name:'hit',atMs:100}],loop:true};
const ship = h('text',{id:'ship',w:1,h:1},'X');

function host() {
  const active = new Set(), heard = [];
  const audio = createAudio({granted:true,consent:true,assets:['hat','other'],effects:true,
    adapter:{
      start(token,asset) { active.add(token); heard.push(asset); },
      stop(token) { assert.ok(active.delete(token)); },
    }});
  return {audio,active,heard};
}

test('layered JSX sprites use the shared clock and a still for draw, reduced and off',()=>{
  const art = h(Animate,{id:'route',steps:[{...track,target:'boat'}]},
    h('text',null,'~~~~~~~~~~'),
    h(Sprite,{id:'boat',sequence:sheet,still:1,transparentSpaces:true}));
  const screen = new Screen(10,1);
  draw(screen,art);
  assert.equal(screen.ch.join(''),'~Y~~~~~~~~');
  for (const mode of ['full','reduced','off']) {
    let ms = 0;
    const view = createView({now:()=>ms,motion:{mode,profile:true}});
    view.draw(screen,art);
    const full = mode === 'full';
    assert.equal(screen.ch.join(''),full ? '~X~~~~~~~~' : '~Y~~~~~~~~');
    ms = 150;
    view.draw(screen,art);
    assert.equal(screen.ch.join(''),full ? '~~~~Y~~~~~' : '~Y~~~~~~~~');
    assert.equal(view.nextUpdateIn(),full ? 50 : undefined);
    assert.equal(view.motion.inspect()[0].channelMs.length,full ? 1 : 0);
    const player = view.motion.get('sprite:boat');
    view.dispose();
    assert.equal(player.status,full ? 'cancelled' : 'finished');
    assert.deepEqual(view.motion.inspect(),[]);
    assert.equal(view.nextUpdateIn(),undefined);
  }
});

test('controls pause, step on the negotiated cadence and never start their own loop',async()=>{
  let ms = 0;
  const view = createView({now:()=>ms,motion:{fps:10}});
  const screen = new Screen(42,3);
  const tree = h('column',null,h(Sprite,{id:'boat',sequence:sheet}),
    h(TimelineControls,{id:'bar',motion:view.motion,timeline:'sprite:boat'}));
  const paint = ()=>view.draw(screen,tree);
  paint();
  const p = view.motion.get('sprite:boat');
  async function activate(id) {
    assert.ok(view.focus('bar-'+id));
    await view.dispatch({name:'enter'});
    paint();
  }
  await activate('play');
  assert.equal(view.nextUpdateIn(),undefined);
  ms += 800;
  await activate('next');
  assert.equal(p.positionMs,100);
  assert.equal(screen.ch[1],'Y');
  await activate('back');
  assert.equal(p.positionMs,0);
  await activate('play');
  assert.equal(view.nextUpdateIn(),100);
  view.dispose();
});

test('each audio binding stops only its own voices on seek, pause, reverse, hide, replacement or disposal',()=>{
  for (const action of ['seek','pause','reverse','cancel','finish','hide','replace','service','reduce','unmount','dispose']) {
    let now = 0;
    const {audio,active,heard} = host(), other = audio.play('other');
    const screen = new Screen(12,1), view = createView({now:()=>now});
    const render = (revision=0,service=audio,x=0) => view.draw(screen,
      h(Timeline,{spec,revision,cues,audio:service},h('text',{id:'ship',x},'X')));
    render();
    now=114;
    render();
    assert.deepEqual(heard,['other','hat']);
    const p = view.motion.get('path');
    if (action === 'hide') render(0,audio,25);
    else if (action === 'replace') render(1);
    else if (action === 'service') render(0,createAudio());
    else if (action === 'reduce') view.motion.setMode('reduced');
    else if (action === 'unmount') view.draw(screen,null);
    else if (action === 'dispose') view.dispose();
    else p[action](0);
    assert.equal(active.size,1,action);
    assert.ok(other.active);
    view.dispose();
    audio.dispose();
    assert.equal(active.size,0);
  }
});

test('markers remain ordered while late, muted, missing and failed adapters leave cells identical',()=>{
  for (const kind of ['live','muted','missing','throw']) {
    const {audio,heard} = host(), stamped = [];
    let t = 0;
    const view = createView({now:()=>t}), s = new Screen(12,1);
    if (kind === 'muted') audio.mute();
    const service = kind === 'throw' ? {play(){throw Error('lost');}} : kind === 'missing' ? undefined : audio;
    view.motion.play(spec,{audio:service,cues,onCue:cue=>stamped.push(cue)});
    for (const ms of [0,180,420,700]) {
      t=ms;
      s.clear();
      view.draw(s,ship);
      assert.equal(s.ch.indexOf('X'),Math.round(ms%300/50));
    }
    assert.deepEqual(stamped.map(c=>[c.atMs,c.positionMs]),[[100,180],[400,420],[700,700]]);
    assert.equal(heard.length,kind === 'live' ? 2 : 0);
    const info = view.motion.inspect()[0];
    assert.equal(info.audio.dropped,3-heard.length);
    assert.equal(info.audio.maxLagMs,heard.length ? 20 : 0);
    assert.ok(info.skippedFrames>0);
    assert.equal(info.channelMs.length,0);
    view.dispose();
  }
});

test('a queued hit interrupted by pause cannot be revived by an end marker',()=>{
  const {audio,heard,active} = host();
  let now = 0;
  const view = createView({now:()=>now}), screen = new Screen(12,1);
  const times = [];
  const p = view.motion.play({...spec,loop:false,markers:[...spec.markers,{name:'hit',atMs:300}]},
    {audio,cues,onCue:cue=>times.push(cue.atMs)});
  view.draw(screen,ship);
  now=100;
  p.pause();
  p.resume();
  now=300;
  view.draw(screen,ship);
  assert.deepEqual(heard,['hat']);
  assert.deepEqual(times,[300]);
  assert.equal(view.motion.inspect()[0].audio.dropped,1);
  view.dispose();
  assert.equal(active.size,0);
});

test('a rejected cue bank never supersedes a playing revision or invokes the backend',()=>{
  const {audio,heard} = host();
  const view = createView({now:()=>0});
  const p = view.motion.play(spec,{audio,cues});
  for (const bad of [[...cues,...cues],[{name:'name',asset:'../file'}],[{...cues[0],maxLateMs:1001}]]) {
    assert.throws(()=>view.motion.play(spec,{audio,cues:bad}),/cue/);
    assert.equal(view.motion.get('path'),p);
  }
  assert.deepEqual(heard,[]);
  view.dispose();
});

test('child handoff, blocked output and disconnect do not replay old sounds',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let now = 0;
  const {audio,active,heard} = host();
  const wire = new MemoryTransport({cells:true,capacity:1});
  const session = new TerminalSession(wire);
  t.after(()=>session.close());
  const done = runApp(session,ui=>runView(ui,()=>h(Timeline,{spec,audio,cues},ship),{
    now:()=>now,async onKey({key}) { if (key.name === 'enter') await ui.push(child=>child.key()); },
  }));
  wire.take();
  now=100;
  t.mock.timers.tick(100);
  await turn();
  assert.equal(active.size,1);
  now=400;
  wire.send({name:'char',ch:'x'});
  await turn();
  assert.equal(heard.length,1);
  wire.take();
  wire.send({name:'enter'});
  await turn();
  assert.equal(active.size,0);
  now+=3000;
  wire.send({name:'escape'});
  await turn();
  assert.equal(heard.length,1);
  wire.close();
  await assert.rejects(done,/disconnect/i);
  assert.equal(session.reading,false);
  assert.equal(active.size,0);
});

test('prepared backgrounds detach from their source and match the clipped writer at wide edges',()=>{
  const art = new Screen(4,2);
  art.put(0,0,'A B#',{fg:10,bg:3});
  art.put(0,1,'C ▄█',{fg:12,bg:7});
  const plain = art.snapshot(), copy = prepareFrame(art);
  art.clear();
  assert.throws(()=>{copy.ch[0]='!';},TypeError);
  assert.throws(()=>prepareFrame({...plain,fg:[1000,...plain.fg.slice(1)]}),/style/);
  assert.throws(()=>prepareFrame({...plain,ch:['\x1b',...plain.ch.slice(1)]}),/glyph/);
  for (const x of [-1,0,1,2,3]) for (const transparentSpaces of [true,false]) {
    function render(frame) {
      const grid = new Screen(8,2);
      grid.put(0,0,'界界界界');
      grid.put(0,1,'12345678');
      draw(grid,h('surface',{x,frame,transparentSpaces}),{x:1,w:6,h:2});
      return grid.snapshot();
    }
    assert.deepEqual(render(copy),render(plain));
  }
  const wide = new Screen(4,2);
  wide.put(0,0,'界界');
  const grid = new Screen(2,1);
  draw(grid,h('surface',{x:-1,frame:prepareFrame(wide)}));
  assert.equal(grid.ch.join(''),'  ');
});

test('timeline offsets use the marker time and cancellation reaches pending audio',()=>{
  const events = [], screen = new Screen(12,1);
  let now = 0;
  const view = createView({now:()=>now});
  const audio = createAudio({granted:true,consent:true,assets:['hat'],effects:true,adapter:{
    scheduled:true,start(token,id,end,options){events.push(options.delayMs);},stop(){events.push('stop');},
  }});
  const mapping = delayMs=>[{...cues[0],delayMs}];
  for (const invalid of [-1,1001,NaN]) assert.throws(()=>view.motion.play(spec,{audio,cues:mapping(invalid)}),/cue/);
  const player = view.motion.play(spec,{audio,cues:mapping(27)});
  view.draw(screen,ship);
  now = 120;
  view.draw(screen,ship);
  player.pause();
  assert.deepEqual(events,[7,'stop']);
  view.dispose();
});

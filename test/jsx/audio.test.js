import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate as turn} from 'node:timers/promises';
import {createView, runView, useState, AudioProvider, AudioCue, AudioControls,
  TrackerPosition, useCue, useAudio} from '@lowtolerance/taf';
import {jsx, jsxs} from '@lowtolerance/taf/jsx-runtime';
import {createAudio} from '@lowtolerance/taf/audio';
import {runApp} from '@lowtolerance/taf/runtime';
import {TerminalSession, Disconnected} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {Screen} from '@lowtolerance/taf/term/screen';
import {makeCaps} from '@lowtolerance/taf/term/caps';
import {createReader} from '@lowtolerance/taf/ui/semantics';

function service(events,limit=4) {
  return createAudio({granted:true,consent:true,effects:true,music:true,assets:['a','b'],limit,
    adapter:{
      start(token,id,end,{channel}) { events.push(channel+' '+id); },
      stop(token) { events.push('stop '+token.description); },
      pause(token) { events.push('pause '+token.description); },
      resume(token) { events.push('resume '+token.description); },
    }});
}
const provide = (value,children) => jsx(AudioProvider,{value,children});

test('a keyed audio declaration survives reorder, revision changes replay only the selected cue',t=>{
  const events = [], audio = service(events,2), screen = new Screen(40,6);
  const view = createView({onInvalidate(){ assert.fail('renderless cue requested a redraw'); }});
  t.after(()=>view.dispose());
  const show = (list,revision=0) => view.draw(screen,provide(audio,jsxs('column',{children:[
    ...list.map(asset => jsx(AudioCue,{asset,revision:asset==='a' ? revision : 0},asset)),
    jsx('text',{children:'Ready'}),
  ]})));
  show(['a','b']);
  assert.match(screen.ch.join(''),/^Ready/);
  assert.deepEqual(view.describe().map(item=>item.label),['Ready']);
  show(['b','a']);
  screen.resize(32,5);
  show(['a','b']);
  assert.deepEqual(events,['effects a','effects b']);
  show(['b','a'],1);
  assert.deepEqual(events.slice(2),['stop a','effects a']);
  show(['b']);
  assert.deepEqual(events.slice(4),['stop a']);
  view.dispose();
  assert.deepEqual(events.slice(5),['stop b']);
  assert.equal(audio.supported,true);
});

test('cue owns its committed handle across pause, resume, failed render and replacement',t=>{
  const events = [], audio = service(events,1), screen = new Screen(40,4);
  let cue, wakes = 0;
  const view = createView({onInvalidate(){ wakes++; }});
  t.after(()=>view.dispose());
  function Track({asset,state}) {
    cue = useCue(asset,{channel:'music',state});
    return jsx('text',{id:'info',children:cue?.paused ? 'Paused' : cue?.active ? 'Playing' : 'Idle'});
  }
  const render = (state,asset='a',bad=false) => {
    screen.clear();
    view.draw(screen,provide(audio,jsxs('column',{children:[
      jsx(Track,{asset,state}),bad && jsx('button',{id:'info',children:'Duplicate'}),
    ]})));
    return screen.ch.join('').trim();
  };
  assert.equal(render('paused'),'Idle');
  assert.deepEqual(events,[]);
  render('playing');
  assert.equal(cue,undefined);
  assert.equal(wakes,1);
  assert.equal(render('playing'),'Playing');
  const first = cue;
  render('paused');
  assert.equal(render('paused'),'Paused');
  assert.equal(cue,first);
  render('playing');
  assert.equal(render('playing'),'Playing');
  assert.equal(cue,first);
  assert.equal(wakes,3);
  assert.throws(()=>render('playing','b',true),/Duplicate view id/);
  assert.throws(()=>render('other'),/playing, paused or stopped/);
  assert.equal(first.active,true);
  assert.deepEqual(events,['music a','pause a','resume a']);
  render('playing','b');
  assert.equal(cue,undefined);
  assert.equal(first.active,false);
  assert.equal(render('playing','b'),'Playing');
  render('stopped','b');
  assert.equal(cue,undefined);
  render('playing','b');
  view.dispose();
  assert.deepEqual(events.slice(3),['stop a','music b','stop b','music b','stop b']);
});

test('audio providers isolate children, missing services and sibling views',t=>{
  const events = [], other = [], first = service(events), second = service(other);
  const left = createView(), right = createView(), screen = new Screen(40,4);
  t.after(()=>{ left.dispose(); right.dispose(); });
  const seen = {};
  function Probe({name}) {
    seen[name] = useAudio();
    return jsx(AudioCue,{asset:'a'});
  }
  const draw = audio=>left.draw(screen,provide(audio,[
    jsx(Probe,{name:'outer'}),
    provide(second,jsx(Probe,{name:'inner'})),
    provide(undefined,jsx(Probe,{name:'silent'})),
  ]));
  draw(first);
  right.draw(screen,jsx(Probe,{name:'other'}));
  assert.equal(seen.outer,first);
  assert.equal(seen.inner,second);
  assert.equal(seen.silent.supported,false);
  assert.equal(seen.other.supported,false);
  seen.silent.mute();
  draw(undefined);
  assert.equal(seen.silent.muted,true);
  assert.equal(seen.other.muted,false);
  assert.equal(seen.outer.supported,false);
  assert.deepEqual(events,['effects a','stop a']);
  assert.deepEqual(other,['effects a']);
  right.dispose();
  assert.deepEqual(other,['effects a']);
  left.dispose();
  assert.deepEqual(other,['effects a','stop a']);
});

test('transport buttons work without sound, retain keyboard focus and share pointer actions',async t=>{
  const view = createView({pointer:true}), screen = new Screen(40,4);
  t.after(()=>view.dispose());
  function Deck({labels}) {
    const [state,setState] = useState('stopped');
    return jsxs('column',{children:[
      jsx('button',{id:'other',children:'Other'}),
      jsx(AudioControls,{id:'deck',state,onChange:setState,autoFocus:true,labels,accessibleLabel:'Transport'}),
      jsx(AudioCue,{asset:'a',state}),
      jsx(TrackerPosition,{fallback:'Silent'}),
    ]});
  }
  const draw = labels=>{
    screen.clear();
    view.draw(screen,jsx(Deck,{labels}));
    return screen.ch.join('');
  };
  assert.match(draw(),/\[ Play \] \[ Stop \].*Silent/);
  assert.equal(view.focused,'deck-play');
  assert.equal(view.describe().find(i=>i.label==='Stop').disabled,true);
  await view.dispatch({name:'enter'});
  assert.match(draw(),/\[ Pause \]/);
  assert.equal(view.describe().find(i=>i.focused).group,'Transport');
  await view.dispatch({name:'right'});
  assert.equal(view.focused,'deck-stop');
  await view.dispatch({name:'left'});
  assert.equal(view.focused,'deck-play');
  await view.dispatch({name:'enter'});
  assert.match(draw(),/\[ Resume \]/);
  const click = async col=>{
    for (const action of ['press','release']) await view.dispatchPointer({
      kind:'pointer',action,col,row:1,revision:view.revision,shift:false,ctrl:false,alt:false,button:0,deltaRows:0,
    });
  };
  await click(2);
  const line = draw({pause:'Pausa',stop:'Parar'});
  assert.match(line,/\[ Pausa \] \[ Parar \]/);
  await click(line.indexOf('Parar')%screen.cols);
  assert.match(draw(),/\[ Play \]/);
  assert.equal(view.focused,'deck-play');
});

test('tracker reads a late-granted service position without a timer or live announcements per row',t=>{
  let row = 2;
  const screen = new Screen(40,4), view = createView(), read = createReader();
  t.after(()=>view.dispose());
  const events = [];
  const audio = {supported:false,play(asset,{channel}) {
    events.push(channel+' '+asset);
    return {get position(){ return {order:1,pattern:3,row}; },stop(){ events.push('stop'); }};
  }};
  function Deck({format}) {
    const cue = useCue('a',{channel:'music'});
    return jsx(TrackerPosition,{position:cue?.position,format});
  }
  const draw = format=>{
    screen.clear();
    view.draw(screen,provide(audio,jsx(Deck,{format})));
    const report = read(view.describe());
    assert.equal(report.announcement,'');
    return report.text;
  };
  assert.equal(draw(),'text No position');
  assert.equal(draw(),'text Order 01  Pattern 03  Row 02');
  audio.supported = true;
  row = 120;
  assert.equal(draw(),'text Order 01  Pattern 03  Row 120');
  assert.equal(draw(pos=>'Fila '+pos.row),'text Fila 120');
  assert.deepEqual(events,['music a']);
  view.dispose();
  assert.deepEqual(events,['music a','stop']);
});

test('CP437 sessions emit identical bytes with and without a cue, disconnect releases only owned playback',async()=>{
  async function visit(audio) {
    const caps = makeCaps('ansi'), wire = new MemoryTransport({caps,cells:false,cols:40,rows:8});
    const session = new TerminalSession(wire);
    const done = runApp(session,ui=>runView(ui,()=>provide(ui.services.audio,jsxs('column',{children:[
      jsx(AudioCue,{asset:'a',channel:'music'}),
      jsx(AudioControls,{id:'deck',state:'playing',onChange(){}}),
      jsx(TrackerPosition,{fallback:'Waiting'}),
    ]}))),{audio});
    await turn();
    const bytes = Buffer.concat(wire.take());
    session.close();
    await assert.rejects(done,Disconnected);
    assert.match(caps.decode(bytes),/Pause/);
    assert.equal(bytes.includes(7),false);
    return bytes;
  }
  const events = [], audio = service(events);
  const sibling = audio.play('b');
  assert.deepEqual(await visit(audio),await visit());
  assert.equal(sibling.active,true);
  assert.deepEqual(events,['effects b','music a','stop a']);
  sibling.stop();
});

test('a scheduled AudioCue owns its pending start across redraw and replacement',()=>{
  const events = [], view = createView(), screen = new Screen(40,4);
  const audio = createAudio({granted:true,consent:true,effects:true,assets:['a'],limit:1,adapter:{
    scheduled:true,
    start(token,id,end,options) { events.push(options.delayMs); },
    stop() { events.push('stop'); },
  }});
  const draw = delayMs=>view.draw(screen,provide(audio,jsx(AudioCue,{asset:'a',delayMs})));
  draw(7);
  draw(7);
  draw(7.5);
  view.dispose();
  assert.deepEqual(events,[7,'stop',7.5,'stop']);
});

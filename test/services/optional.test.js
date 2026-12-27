import test from 'node:test';
import assert from 'node:assert/strict';
import {createAudio} from '@lowtolerance/taf/audio';
import {createLocale} from '@lowtolerance/taf/locale';
import {measure,clip} from '@lowtolerance/taf/term/measure';
test('backend failure cannot resurrect stopped voices or leak async rejections',()=>{
  const options = {consent:true,granted:true,effects:true,assets:['click']};
  let count = 0;
  const a = createAudio({...options,adapter:{start(){},stop(){
    count++;
    assert.equal(a.play('click').active,false);
    throw Error('lost');
  }}});
  const one = a.play('click'), two = a.play('click');
  a.stopAll();
  assert.equal(count,2);
  assert.equal(one.active || two.active || a.supported,false);
  const b = createAudio({...options,adapter:{async start(){throw Error('lost');},stop(){}}});
  assert.equal(b.play('click').active,false);
  assert.equal(b.supported,false);
});
test('plural rules follow the message language and encoding follows the terminal',()=>{
  const locale = createLocale({locale:'fr-CA',catalogs:{
    fr:{'app.hello':'Salut, {user}'},
    en:{'app.users':{one:'{count} user',other:'{count} users'}},
  }});
  assert.equal(locale.text('app.users',{count:0}),'0 users');
  assert.equal(locale.text('app.users',{count:1}),'1 user');
  assert.equal(locale.text('app.unknown'),'app.unknown');
  assert.equal(locale.text('app.hello',{user:'\x1b\r\u202e'}),'Salut, ???');
  const msg = locale.text('app.hello',{user:'e\u0301界👩‍💻'});
  assert.equal(clip(measure(msg,{encoding:'cp437',width:'grapheme'}),20),'Salut, é??');
  assert.equal(clip(measure(msg,{encoding:'utf8',width:'grapheme'}),11),'Salut, e\u0301界');
  assert.throws(()=>locale.text('app.hello'),/Missing/);
  assert.throws(()=>createLocale({timeZone:'bad-zone'}));
  assert.match(locale.date(0),/1970/);
});

test('channels share a pool, pause is idempotent and muted channels release voices',()=>{
  const calls = [];
  const adapter = {
    start(token,id,end,{channel,level}){calls.push([channel,level]);},
    pause(){calls.push('pause');},resume(){calls.push('resume');},
    setLevel(token,n){calls.push(n);},stop(){calls.push('stop');},
  };
  const a = createAudio({adapter,music:true,effects:true,granted:true,consent:true,assets:['bell'],limit:1});
  assert.equal(a.supports('ambience'),false);
  assert.equal(a.play('bell',{channel:'ambience'}).active,false);
  a.setLevel('music',0.3);
  const first = a.play('bell',{channel:'music'});
  first.pause();
  first.pause();
  assert.ok(first.paused);
  assert.equal(a.play('bell').active,false);
  a.setLevel('music',0.5);
  first.resume();
  a.setLevel('music',0);
  assert.equal(first.active,false);
  assert.equal(a.play('bell').active,true);
  a.dispose();
  assert.deepEqual(calls,[['music',0.3],'pause',0.5,'resume','stop',['effects',1],'stop']);
});

test('delayed legacy starts share the voice cap and can be paused, dropped or cancelled',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let now = 0;
  t.mock.method(performance,'now',()=>now);
  const advance = ms=>{ now += ms; t.mock.timers.tick(ms); };
  const events = [], controller = new AbortController();
  const adapter = {
    start(token,id,end,options){ events.push(options); },
    setLevel(){ events.push('level'); },
    stop(){ events.push('stop'); },
  };
  const audio = createAudio({granted:true,consent:true,effects:true,assets:['hit'],limit:1,
    adapter,signal:controller.signal});
  const play = (delayMs=7,maxLateMs)=>audio.play('hit',{delayMs,maxLateMs});
  for (const bad of [-1,1001,NaN,Infinity,'7',null]) assert.equal(play(bad).active,false);
  const cue = play();
  assert.equal(cue.active,true);
  assert.equal(play().active,false);
  advance(3);
  cue.pause();
  audio.setLevel('effects',.5);
  advance(100);
  cue.resume();
  advance(3);
  assert.deepEqual(events,[]);
  advance(1);
  cue.stop();
  assert.deepEqual(events,[{channel:'effects',level:.5},'stop']);
  const late = play(7,1);
  advance(10);
  assert.equal(late.active,false);
  play().stop();
  play();
  audio.mute();
  audio.mute(false);
  play();
  controller.abort();
  advance(100);
  assert.equal(events.length,2,'pending starts never reached the adapter');
});

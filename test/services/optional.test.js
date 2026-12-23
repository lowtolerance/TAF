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

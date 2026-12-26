import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createView, LocaleProvider, LocalizedText, useLocale, useState} from '@lowtolerance/taf';
import {jsx, jsxs} from '@lowtolerance/taf/jsx-runtime';
import {createLocale} from '@lowtolerance/taf/locale';
import {pseudoLocalePack} from '@lowtolerance/taf/locale-packs';
import {Screen} from '@lowtolerance/taf/term/screen';

const en = {'mail.count':{one:'{count} message',other:'{count} messages'},'mail.open':'Open'};
const es = {'mail.count':{one:'{count} mensaje',other:'{count} mensajes'},'mail.open':'Abrir'};
const locale = tag=>createLocale({locale:tag,catalogs:{en,es}});
const provide = (value,children)=>jsx(LocaleProvider,{value,children});

test('locales follow their JSX subtree and changes preserve state and focus',async t=>{
  function Mail() {
    const current = useLocale();
    const [count,setCount] = useState(1);
    return jsxs('column',{language:current.locale,children:[
      jsx(LocalizedText,{message:'mail.count',values:{count}}),
      provide(locale('en'),jsx(LocalizedText,{message:'mail.count',values:{count}})),
      jsx('button',{id:'open',onActivate:()=>setCount(count+1),children:current.text('mail.open')}),
    ]});
  }
  const view = createView(), screen = new Screen(40,5);
  t.after(()=>view.dispose());
  const render = tag=>{
    view.draw(screen,provide(locale(tag),jsx(Mail,{})));
    return view.describe().map(item=>[item.language,item.label]);
  };
  assert.deepEqual(render('es-MX'),[['es-MX','1 mensaje'],['en','1 message'],['es-MX','Abrir']]);
  await view.dispatch({name:'enter'});
  assert.deepEqual(render('fr'),[['fr','2 messages'],['en','2 messages'],['fr','Open']]);
  assert.equal(view.focused,'open');
  assert.equal(render('es')[0][1],'2 mensajes');
});

test('localized text clips whole graphemes and exposes the full translation',t=>{
  const message = 'mail.preview', full = 'A界cafe\u0301';
  const pack = {[message]:full};
  const value = createLocale({catalogs:{en:pack}});
  let snapshot;
  const view = createView({onSemantics:items=>{ snapshot = items; }}), screen = new Screen(40,4);
  t.after(()=>view.dispose());
  function render(language,props) {
    screen.clear();
    view.draw(screen,provide(language,jsx(LocalizedText,{message,...props})));
    return screen.ch.join('').trim();
  }
  assert.equal(render(value,{maxCells:2}),'A');
  assert.equal(snapshot[0].label,full);
  assert.equal(render(value,{maxCells:6,encoding:'cp437'}),'A?café');
  assert.equal(snapshot[0].label,full);
  const pseudo = pseudoLocalePack(JSON.stringify(pack));
  const expanded = createLocale({locale:'en-XA',catalogs:{'en-XA':pseudo}});
  assert.equal(render(expanded,{maxCells:2}),pseudo[message].slice(0,2));
  assert.equal(snapshot[0].label,pseudo[message]);
  assert.equal(snapshot[0].language,'en-XA');
  render(value,{accessibleLabel:'A preview'});
  assert.equal(snapshot[0].label,'A preview');
  assert.throws(()=>render(value,{maxCells:-1}),/cell budget/);
});

test('missing locale provider produces a useful JSX diagnostic',t=>{
  const view = createView();
  t.after(()=>view.dispose());
  assert.throws(()=>view.draw(new Screen(40,4),jsx(LocalizedText,{message:'mail.open'})),/LocaleProvider/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocale} from '@lowtolerance/taf/locale';
import {parseLocalePack, pseudoLocalePack} from '@lowtolerance/taf/locale-packs';
import {createElement as h, normalize} from '../src/ui/node.js';
import {componentRuntime} from '../src/ui/components.js';
import {LocaleProvider, LocalizedText} from '../src/ui/locale.js';

const source = JSON.stringify({
  'game.1.title':'First\r\n\nSecond\n',
  'errors.404':'Missing',
  'game.3d':{one:'One\n{name}',other:'Many\n{name}'},
});
const en = parseLocalePack(source);
const locale = createLocale({locale:'es',catalogs:{en}});

test('numeric IDs, fallback, plural templates and pack round trips',()=>{
  assert.equal(locale.text('errors.404'),'Missing');
  assert.equal(locale.text('game.1.title'),'First\n\nSecond\n');
  assert.equal(locale.text('game.3d',{count:2,name:'A\nB\x1b'}),'Many\nA?B?');
  const pseudo = pseudoLocalePack(source);
  assert.match(parseLocalePack(JSON.stringify(pseudo),{base:en})['game.1.title'],/First\r\n\nSecond/);
});

test('reject malformed keys and keep terminal controls out',()=>{
  for (const key of ['1.title','game..1','game.-1','game.','game._','game']) {
    assert.throws(()=>locale.text(key),TypeError);
    assert.throws(()=>parseLocalePack(JSON.stringify({[key]:'ok'})),TypeError);
  }
  for (const control of ['\r','\t','\x1b','\u009b','\u202e','\u2028','\ud800']) {
    const pack = {'app.x':'a'+control+'b'};
    assert.throws(()=>parseLocalePack(JSON.stringify(pack)),TypeError);
    assert.equal(createLocale({catalogs:{en:pack}}).text('app.x'),'a?b');
  }
});

test('LocalizedText clips each row and preserves its full label',()=>{
  for (const encoding of ['utf8','cp437']) {
    const tree = h(LocaleProvider,{value:locale},h(LocalizedText,{message:'game.1.title',maxCells:3,encoding}));
    const [node] = normalize(tree,[],componentRuntime().begin());
    assert.deepEqual(node.props.children,['Fir\n\nSec\n']);
    assert.equal(node.props.accessibleLabel,'First\n\nSecond\n');
  }
});

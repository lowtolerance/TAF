import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {createLocale} from '@lowtolerance/taf/locale';
import {clip,measure} from '@lowtolerance/taf/term/measure';
import {maxLocalePackBytes,parseLocalePack,pseudoLocalePack} from '@lowtolerance/taf/locale-packs';
import {localeCommand} from '../../src/dev/locales.js';

const en = {
  'board.hello':'Welcome {user} to {room}',
  'board.posts':{one:'{count} post',other:'{count} posts'},
};
const es = {
  'board.hello':'En {room}, hola {user}',
  'board.posts':{one:'{count} mensaje',other:'{count} mensajes'},
};
const source = JSON.stringify(en), target = JSON.stringify(es);
const cli = fileURLToPath(new URL('../../src/dev/cli.js',import.meta.url));
function run(...args) {
  const result = spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:15000});
  assert.ifError(result.error);
  return result;
}

test('locale packs preserve a flat, immutable catalog and locale-specific plural forms',()=>{
  const base = parseLocalePack(source,{locale:'en'});
  const pack = parseLocalePack(Buffer.from(target),{locale:'es',base});
  assert.ok(Object.isFrozen(pack));
  assert.ok(Object.isFrozen(pack['board.posts']));
  const locale = createLocale({locale:'es-MX',catalogs:{en:base,es:pack}});
  assert.equal(locale.text('board.hello',{user:'Sol',room:'Norte'}),'En Norte, hola Sol');
  assert.equal(locale.text('board.posts',{count:1}),'1 mensaje');
  assert.equal(locale.text('board.posts',{count:4}),'4 mensajes');
  const ja = {'board.hello':'{room} {user}','board.posts':{other:'{count} 件'}};
  assert.deepEqual(parseLocalePack(JSON.stringify(ja),{base,locale:'ja'}),ja);
  assert.throws(()=>parseLocalePack(target,{base,locale:'ja'}),/plural category.*board.posts/);
  assert.throws(()=>parseLocalePack(target,{locale:'bad tag'}),/locale/);
});

test('locale validation rejects duplicate decoded names, unsafe text, ambiguous syntax and resource overruns',()=>{
  for (const value of [
    '{"a.b":"first","a.\\u0062":"second"}',
    '{"a.b":{"other":"ok","oth\\u0065r":"duplicate"}}',
  ]) assert.throws(()=>parseLocalePack(value),/Duplicate/);
  for (const value of [
    '[]','{}','null','{"plain":"x"}','{"a..b":"x"}','{"a.b":["x"]}','{"a.b":{}}',
    '{"a.b":{"one":"x"}}','{"a.b":{"other":"yes","odd":"no"}}',
    '{"a.b":{"other":"{count}","one":"{number}"}}','{"a.b":{"other":true}}',
    ...[' ','\n','\x1b[2J','\u009b','\u202e','\u2067','\u2028','\ud800','{bad-name}','{open',
      'close}','{{user}}','x'.repeat(4097)].map(text=>JSON.stringify({'a.b':text})),
    JSON.stringify(Object.fromEntries(Array.from({length:2049},(_,i)=>['a.b'+i,'text']))),
    Buffer.alloc(maxLocalePackBytes+1),
  ]) assert.throws(()=>parseLocalePack(value),TypeError);
  assert.throws(()=>parseLocalePack(Buffer.from([0xc3,0x28])),/UTF-8/);
  assert.throws(()=>pseudoLocalePack(JSON.stringify({'a.b':'x'.repeat(4096)})),/4096/);
});

test('translation checks identify missing and extra keys, shape changes and broken named values',()=>{
  const base = parseLocalePack(source);
  const check = pack=>parseLocalePack(JSON.stringify(pack),{base,locale:'es'});
  assert.throws(()=>check({'board.hello':es['board.hello']}),/Missing.*board.posts/);
  assert.throws(()=>check({...es,'board.extra':'unused'}),/Extra.*board.extra/);
  assert.throws(()=>check({...es,'board.posts':'{count} mensajes'}),/plural structure.*board.posts/);
  assert.throws(()=>check({...es,'board.hello':'{user}'}),/placeholders.*board.hello/);
  assert.throws(()=>check({...es,'board.hello':'{user} {Room}'}),/placeholders.*board.hello/);
  assert.throws(()=>check({...es,'board.posts':{other:'{total}'}}),/placeholders.*board.posts/);
  check({...es,'board.hello':'{user}, {room}, {user}'});
});

test('pseudo expansion preserves names and Unicode clusters for UTF-8 and CP437',()=>{
  const json = JSON.stringify({...en,'board.glyphs':'e\u0301界👩‍💻 {user}'});
  const expanded = pseudoLocalePack(json);
  assert.deepEqual(Object.keys(expanded),Object.keys(JSON.parse(json)));
  assert.deepEqual(parseLocalePack(JSON.stringify(expanded),{base:parseLocalePack(json)}),expanded);
  const locale = createLocale({catalogs:{en:expanded}});
  for (const count of [1,2]) assert.match(locale.text('board.posts',{count}),/^\[[12] posts?~+\]$/);
  const text = locale.text('board.glyphs',{user:'Sol'});
  assert.match(text,/^\[e\u0301界👩‍💻 Sol~+\]$/);
  const show = encoding=>clip(measure(text,{encoding,width:'grapheme'}),100);
  assert.equal(show('utf8'),text);
  assert.match(show('cp437'),/^\[é\?\? Sol~+\]$/);
});

test('locale CLI checks local files, writes only JSON for pseudo and never loads application code', t=>{
  const dir = mkdtempSync(join(tmpdir(),'taf packs ü '));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const base = join(dir,'en.json'), pack = join(dir,'es.json'), marker = join(dir,'executed');
  writeFileSync(base,source);
  writeFileSync(pack,target);
  const result = run('locale','check',base,pack,'--locale','es');
  assert.equal(result.status,0,result.stderr);
  assert.match(result.stdout,/es.*2 messages/);
  const expanded = run('locale','pseudo',base);
  assert.equal(expanded.status,0,expanded.stderr);
  assert.deepEqual(JSON.parse(expanded.stdout),pseudoLocalePack(source));
  const code = join(dir,'evil.mjs');
  writeFileSync(code,"import {writeFileSync} from 'node:fs'; writeFileSync("+JSON.stringify(marker)+",'ran')");
  const failed = run('locale','pseudo',code);
  assert.equal(failed.status,1);
  assert.equal(failed.stdout,'');
  assert.equal(existsSync(marker),false);
  assert.doesNotMatch(failed.stderr,/writeFileSync|executed|evil/);
  writeFileSync(pack,'{"\\u001b[2Jsecret":"x"}');
  assert.throws(()=>localeCommand(['check',base,pack,'--locale','es']),e=>!/\x1b|secret/.test(e.message));
  writeFileSync(pack,Buffer.alloc(maxLocalePackBytes+1));
  assert.throws(()=>localeCommand(['pseudo',pack]),/256 KiB/);
  for (const args of [
    ['pseudo',dir],['check',base,pack],['pseudo',base,'--locale','es'],
    ['check',base,pack,'--locale','es','--locale','en'],['pseudo','https://example.invalid/file'],
  ]) assert.throws(()=>localeCommand(args));
});

test('locale and reader options are limited to supported commands',()=>{
  for (const args of [
    ['start','--reader'],['check','--locale','es'],['dev','--locale','es','--locale','en'],
    ['dev','--locale','invalid tag'],['start','--locale','invalid tag'],
  ]) {
    const failure = run(...args);
    assert.equal(failure.status,1);
    assert.match(failure.stderr,/taf locale|valid locale tag/);
  }
});

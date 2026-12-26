import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {apiIndex,apiSpec,ProjectError} from '@lowtolerance/taf/dev';
import {manifest,root} from '../../src/dev/project.js';

const base = manifest.name;
const source = path=>readFileSync(join(root,path),'utf8').replace(/\r\n?/g,'\n');
const symbol = (module,name)=>apiSpec({module,symbol:name}).modules[0].symbols[0];

test('every detailed public signature points to the declared source and one-based line',()=>{
  const index = apiIndex(), spec = apiSpec(), files = new Map();
  assert.equal(spec.schema,1);
  assert.equal(spec.version,index.version);
  assert.deepEqual(spec.modules.map(m=>m.specifier),index.modules.map(m=>m.specifier));
  for (const [i,{specifier,declaration,symbols}] of spec.modules.entries()) {
    assert.equal(declaration,index.modules[i].declaration);
    for (const kind of ['type','value']) {
      const names = symbols.filter(s=>s.category===kind).map(s=>s.name);
      assert.deepEqual(names,index.modules[i][kind+'s'],specifier);
    }
    for (const {kind,name,declarations} of symbols) {
      assert.ok(declarations.length,name);
      for (const {file,line,signature} of declarations) {
        assert.match(file,/^src\/[A-Za-z0-9_/-]+\.d\.ts$/);
        if (!files.has(file)) files.set(file,source(file).split('\n'));
        const lines = files.get(file);
        const context = specifier+' '+name+' '+file+':'+line;
        assert.ok(Number.isInteger(line) && line>=1 && line<=lines.length,context);
        if (kind==='variable') {
          // The SDK isolates each binding even on shared export const lines.
          assert.ok(signature.startsWith('export const '+name+':'),context);
          assert.ok(lines[line-1].includes(signature.slice('export const '.length,-1).split('\n')[0]),context);
        } else {
          // JSDoc belongs to the signature. The location identifies the declaration.
          const body = signature.replace(/^(?:\/\*\*[\s\S]*?\*\/\s*)+/,'');
          assert.ok(lines.slice(line-1).join('\n').trimStart().startsWith(body),context);
          assert.ok(lines.join('\n').includes(signature),context);
        }
      }
    }
  }
});

test('exact lookups follow aliases, keep overloads separate and retain declaration comments',()=>{
  const runtime = base+'/jsx-runtime';
  const alias = symbol(runtime,'jsxs');
  assert.equal(alias.name,'jsxs');
  assert.deepEqual(alias.declarations,symbol(runtime,'jsx').declarations);
  assert.equal(symbol(base,'Panel').declarations[0].signature,"export const Panel: 'box';");
  const overloads = symbol(base,'createElement').declarations;
  const lines = source('src/ui/node.d.ts').split('\n');
  const expected = lines.flatMap((s,i)=>s.startsWith('export function createElement') ? [i+1] : []);
  assert.ok(expected.length>1);
  assert.deepEqual(overloads.map(d=>d.line),expected);
  assert.ok(overloads.every(d=>d.file==='src/ui/node.d.ts'));
  const revision = symbol(base+'/intents','DocumentRevision');
  assert.equal(revision.category,'type');
  assert.match(revision.declarations[0].signature,/UUID[\s\S]*export type DocumentRevision/);
});

test('JSON results and filtered queries are independent of mutable consumer state',()=>{
  const spec = apiSpec(), expected = JSON.parse(JSON.stringify(spec));
  assert.deepEqual(spec,expected);
  spec.modules[0].symbols[0].declarations[0].signature = 'changed';
  spec.components[0].properties.responsive.overrideKeys.pop();
  spec.schemas.capabilities.examples[0].name = 'changed';
  spec.diagnostics.TAF_REPLAY = 'changed';
  spec.examples[0].topics.pop();
  assert.deepEqual(apiSpec(),expected);
  const panel = apiSpec({component:'Panel'});
  assert.deepEqual(panel,apiSpec({component:'box'}));
  assert.equal(panel.components[0].props,'BoxProps');
  assert.equal(panel.components.length,1);
  assert.deepEqual([panel.modules,panel.schemas,panel.diagnostics,panel.examples],[[],{},{},[]]);
  assert.match(apiSpec({diagnostic:'TAF_REPLAY'}).diagnostics.TAF_REPLAY,/step/);
  assert.ok(apiSpec({example:'Night Harbor'}).examples[0].topics.includes('reduced-motion'));
});

test('unknown names, path fragments and ambiguous selectors do not fall back to a full dump',()=>{
  for (const query of [null,1,[],{module:'../../private'},{module:base,symbol:'constructor'},
    {symbol:'Button'},{component:''},{component:'BUTTON'},{component:'Button',schema:'manifest'},
    {schema:'__proto__'},{example:'not-an-example'},{diagnostic:'toString'},{all:true}]) {
    assert.throws(()=>apiSpec(query),e=>e instanceof ProjectError && e.code==='TAF_API');
  }
});

test('taf api queries the installed SDK from a broken project and returns repair hints on errors',t=>{
  const cwd = mkdtempSync(join(tmpdir(),'taf discovery ü '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:3}));
  for (const name of ['taf.json','package.json','tsconfig.json']) writeFileSync(join(cwd,name),'{');
  function run(ok,...args) {
    const result = spawnSync(process.execPath,[join(root,manifest.bin.taf),'api',...args,'--json'],
      {cwd,encoding:'utf8',maxBuffer:4*1024*1024,timeout:30000});
    assert.equal(result.status,ok ? 0 : 1,result.stderr+' '+result.stdout.slice(0,250));
    const report = JSON.parse(result.stdout);
    assert.equal(report.schema,1);
    assert.equal(report.command,'api');
    assert.equal(report.ok,ok);
    return report;
  }
  assert.deepEqual(run(true).api,apiIndex());
  assert.deepEqual(run(true,'--all').spec,apiSpec());
  for (const query of [{module:base+'/ui/link'},{module:base,symbol:'createElement'},{component:'surface'},
    {schema:'manifest'},{diagnostic:'TAF_MANIFEST'},{example:'Night Harbor'}]) {
    const args = Object.entries(query).flatMap(([name,value])=>['--'+name,value]);
    assert.deepEqual(run(true,...args).spec,apiSpec(query));
  }
  const invalid = run(false,'--module','../../private');
  assert.equal(invalid.error.code,'TAF_API');
  assert.equal(invalid.error.hint,apiSpec({diagnostic:'TAF_API'}).diagnostics.TAF_API);
  assert.doesNotMatch(JSON.stringify(invalid),/private/);
  for (const args of [['--symbol','Button'],['--all','--schema','manifest'],
    ['--component','input','--component','text']]) {
    const {error} = run(false,...args);
    assert.ok(['TAF_API','TAF_OPTIONS'].includes(error.code));
    assert.equal(error.hint,apiSpec({diagnostic:error.code}).diagnostics[error.code]);
  }
});

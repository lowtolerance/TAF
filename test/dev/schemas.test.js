import assert from 'node:assert/strict';
import {join} from 'node:path';
import {test} from 'node:test';
import ts from 'typescript';
import {openItem,pasteClipboard,viewDocument} from '@lowtolerance/taf/intents';
import {parseManifest} from '@lowtolerance/taf/manifest';
import {makeCaps,PROFILES} from '@lowtolerance/taf/term/caps';
import {root} from '../../src/dev/project.js';
import {schemas} from '../../src/dev/schemas.js';

test('schema discovery returns detached JSON without live encoders, validators or tickets',()=>{
  const all = schemas();
  assert.deepEqual(JSON.parse(JSON.stringify(all)),all);
  for (const [key,s] of Object.entries(all)) {
    assert.equal(s.$schema,'https://json-schema.org/draft/2020-12/schema');
    assert.equal(s.$id,'urn:taf:schema:'+key+':1');
    assert.equal(s['x-taf-version'],1);
    assert.equal(s.additionalProperties,false);
    for (const example of s.examples) {
      for (const name of s.required) assert.ok(Object.hasOwn(example,name),name);
      for (const name of Object.keys(example)) assert.ok(Object.hasOwn(s.properties,name),name);
    }
  }
  all.manifest.examples[0].actions.pop();
  all.capabilities.examples[0].color = 16;
  all.intents['x-taf-standard'].openItem.output.enum.pop();
  const next = schemas();
  assert.deepEqual(next.capabilities.examples,Object.values(PROFILES));
  assert.equal(next.capabilities.examples[0].color,'truecolor');
  assert.deepEqual(next.manifest.examples[0].actions,['open','view-document','paste-clipboard']);
  assert.deepEqual(next.intents['x-taf-standard'].openItem.output.enum,['opened','cancelled']);
});

test('schema fields, required properties and profile choices track public declarations including inherited fields',()=>{
  const {manifest,capabilities,intents} = schemas();
  const specs = [
    [manifest,'services/manifest.d.ts','AppManifest'],
    [capabilities,'term/caps.d.ts','Profile'],
    [intents,'intents/index.d.ts','IntentDescriptor'],
  ];
  const files = specs.map(([,file])=>join(root,'src',file));
  const program = ts.createProgram(files,{noLib:true,types:[],strict:true});
  const checker = program.getTypeChecker();
  for (const [i,[schema,,name]] of specs.entries()) {
    const file = program.getSourceFile(files[i]);
    const decl = file.statements.find(s=>ts.isInterfaceDeclaration(s) && s.name.text===name);
    const props = checker.getTypeAtLocation(decl).getProperties();
    assert.deepEqual(Object.keys(schema.properties).sort(),props.map(p=>p.name).sort());
    for (const p of props) {
      const rule = schema.properties[p.name];
      // Normalized manifests always have the arrays and dependency map.
      const optional = !!(p.flags & ts.SymbolFlags.Optional) || Object.hasOwn(rule,'default');
      assert.equal(schema.required.includes(p.name),!optional,p.name);
      if (rule.enum) {
        const members = checker.getTypeOfSymbolAtLocation(p,file).types;
        const literals = members.filter(t=>t.isLiteral()).map(t=>t.value);
        assert.deepEqual(new Set(rule.enum),new Set(literals),p.name);
      }
    }
  }
  assert.deepEqual(capabilities['x-taf-profiles'],Object.keys(PROFILES));
  assert.equal(capabilities['x-taf-default'],makeCaps().name);
  for (const profile of capabilities.examples) {
    const {encode,decode,...data} = makeCaps(profile.name);
    assert.deepEqual(data,profile);
    assert.equal(decode(encode('TAF')),'TAF');
  }
});

test('raw manifest patterns and collection limits agree with the canonical parser',()=>{
  const {manifest:s} = schemas(), p = s.properties;
  const seed = s.examples[0];
  const parse = patch=>parseManifest(JSON.stringify({...seed,...patch}));
  const parsed = parse({});
  for (const name of s.required) {
    const partial = {...seed};
    delete partial[name];
    assert.throws(()=>parseManifest(JSON.stringify(partial)),name);
  }
  const samples = {
    id:['studio.reader','reader','app.Upper','app.item\n','a.b.c-d'],
    label:['Reader','   ','α','A\tB','A'.repeat(32),'!'.repeat(33)],
    entry:['read','reader-2','read.app','a'.repeat(48),'x'.repeat(49)],
    version:['1.0.0','0.0.1','1.01.0','1.0','0.0.1-rc.1','0.0.10000000'],
    locales:['es','en-US','eng','!','en-US-test-us-custom'],
    events:['board.open.v1','foo.v1','board.open.v0','a.b.v01','foo.bar.baz.v13'],
  };
  for (const [field,values] of Object.entries(samples)) {
    const rule = p[field].items ?? p[field];
    for (const value of values) {
      const patch = {[field]:p[field].items ? [value] : value};
      const matches = new RegExp(rule.pattern).test(value) && value.length<=(rule.maxLength ?? Infinity);
      if (matches) assert.doesNotThrow(()=>parse(patch));
      else assert.throws(()=>parse(patch));
    }
  }
  const {maxItems,uniqueItems} = p.actions;
  const actions = Array.from({length:maxItems},(_,i)=>'open'+i);
  assert.ok(uniqueItems);
  assert.throws(()=>parse({actions:['a','a']}));
  assert.doesNotThrow(()=>parse({actions}));
  assert.throws(()=>parse({actions:[...actions,'another']}));
  assert.deepEqual(parsed.optional,p.optional.default);
  assert.deepEqual(parsed.dependencies,p.dependencies.default);
  assert.throws(()=>parse({lifecycle:{policy:'resume'}}));
  assert.throws(()=>parse({storageSchema:p.storageSchema.maximum+1}));
  // Structural validation alone cannot enforce these byte and sibling constraints.
  const policy = s['x-taf-runtime'];
  assert.equal(policy.validator,'@lowtolerance/taf/manifest#parseManifest');
  assert.throws(()=>parseManifest(JSON.stringify(seed)+' '.repeat(policy.maxUtf8Bytes)));
  assert.throws(()=>parse({dependencies:{[seed.id]:seed.version}}));
  assert.throws(()=>parse({optional:seed.requires}));
  assert.throws(()=>parse({taf:'^1.4.0'}));
});

test('standard intent metadata matches the public contracts and signed manifest example',()=>{
  const {manifest,intents:s} = schemas(), example = manifest.examples[0];
  const standards = {openItem:openItem(example.id),viewDocument:viewDocument(example.id,['text/plain']),
    pasteClipboard:pasteClipboard(example.id,['text/plain'])};
  const grant = s['x-taf-grants'];
  assert.deepEqual(example.requires,grant.target);
  assert.deepEqual(grant.source,['intents']);
  for (const [name,c] of Object.entries(standards)) {
    const spec = s['x-taf-standard'][name];
    assert.equal(c.action,spec.action);
    assert.ok(example[grant.targetManifestField].includes(c.action));
    assert.equal(c.version,spec.version);
    assert.equal(c.requiresDocument,spec.requiresDocument);
    assert.deepEqual(s.examples.find(e=>e.action===c.action),
      {app:c.app,action:c.action,version:c.version,requiresDocument:c.requiresDocument,
        accepts:c.accepts,label:example.label});
    for (const value of [null,0,'','hello','UPPER','x'.repeat(64),'x'.repeat(65),'next-1','../file']) {
      const match = spec.input.type==='null' ? value===null :
        typeof value==='string' && new RegExp(spec.input.pattern).test(value);
      assert.equal(c.input(value),match);
    }
    for (const value of [null,true,'opened','cancelled','ok'])
      assert.equal(c.output(value),spec.output.enum.includes(value));
  }
});

test('bitmap discovery keeps host assertions separate from ordinary profiles',async ()=>{
  const {capabilities}=schemas(), metadata=capabilities['x-taf-bitmap'];
  const {graphicsMode}=await import('@lowtolerance/taf/term/bitmap');
  const grants={kittyGraphics:true,sixel:true,cellWidth:8,cellHeight:16};
  assert.equal(metadata.module,'@lowtolerance/taf/term/bitmap');
  assert.equal(graphicsMode(grants),metadata.default);
  assert.deepEqual(metadata.requests.map(r=>graphicsMode(grants,r)),['text','kitty','kitty','sixel']);
  for (const [mode,keys] of Object.entries(metadata.requires)) for (const key of keys) {
    assert.equal(Object.hasOwn(capabilities.properties,key),false);
    assert.equal(graphicsMode({...grants,[key]:undefined},mode),'text');
  }
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import ts from 'typescript';
import * as taf from '@lowtolerance/taf';
import {componentSchemas} from '../../scripts/component-schemas.mjs';

const schemas = componentSchemas();

test('JSX schema entries resolve to supported intrinsic tags and runtime aliases',()=>{
  const aliases = Object.entries(taf).filter(([,v])=>typeof v==='string');
  assert.equal(aliases.length,20);
  assert.deepEqual(schemas.layer.properties.blend.values,['normal','screen','multiply','add']);
  assert.ok(schemas.surface.properties.responsive.overrideKeys.includes('zIndex'));
  assert.deepEqual(Object.keys(schemas),aliases.map(([,v])=>v).sort());
  for (const [name,intrinsic] of aliases) {
    assert.equal(schemas[intrinsic].name,name);
    assert.equal(schemas[intrinsic].intrinsic,intrinsic);
    const [node] = taf.normalize(taf.createElement(taf[name],{}));
    assert.equal(node.type,intrinsic);
  }
  assert.equal(schemas.box.name,'Panel');
  assert.deepEqual(JSON.parse(JSON.stringify(schemas)),schemas);
  assert.doesNotMatch(JSON.stringify(schemas),/import\(|file:\/\/|\.\.\.|\bany\b/);
});

test('the public automatic JSX runtime agrees on every prop and required field',()=>{
  const file = fileURLToPath(new URL('../../src/jsx-runtime.d.ts',import.meta.url));
  const program = ts.createProgram([file],{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.NodeNext,
    strict:true,lib:['lib.es2022.d.ts'],types:[],
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const runtime = checker.getSymbolAtLocation(source);
  const jsx = checker.getAliasedSymbol(checker.getExportsOfModule(runtime).find(s=>s.name==='JSX'));
  const elements = checker.getExportsOfModule(jsx).find(s=>s.name==='IntrinsicElements');
  const tags = checker.getDeclaredTypeOfSymbol(elements).getProperties();
  assert.deepEqual(tags.map(t=>t.name).sort(),Object.keys(schemas));
  for (const tag of tags) {
    const {properties,props} = schemas[tag.name];
    const fields = checker.getTypeOfSymbolAtLocation(tag,source).getProperties();
    assert.equal(props,tag.valueDeclaration.type.getText());
    assert.deepEqual(Object.keys(properties),fields.map(f=>f.name).sort(),tag.name);
    for (const field of fields) {
      const optional = Boolean(field.flags & ts.SymbolFlags.Optional);
      assert.equal(properties[field.name].required,!optional,tag.name+'.'+field.name);
    }
  }
});

test('agent metadata preserves generic event payloads, exclusions and valid overrides',()=>{
  const {surface,button,input,checkbox,editor,table,text,container} = schemas;
  assert.equal(surface.properties.frame.required,true);
  assert.equal(surface.properties.children.type,'never');
  assert.match(surface.properties.onDrag.description,/stable id/);
  assert.match(button.properties.onActivate.signatures[0],/WidgetEvent<undefined, "activate">/);
  for (const [schema,type] of [[input,'string'],[checkbox,'boolean'],[table,'number']]) {
    assert.ok(schema.properties.validate.signatures[0].startsWith('(value: '+type+','));
    assert.ok(schema.properties.onChange.signatures[0].includes('WidgetEvent<'+type+', "change">'));
  }
  assert.equal(editor.properties.password,undefined);
  assert.equal(editor.properties.onActivate,undefined);
  assert.equal(table.properties.items,undefined);
  assert.deepEqual(Object.keys(table.properties).filter(k=>table.properties[k].required),['columns','rows']);
  assert.deepEqual(new Set(text.properties.wrap.values),new Set([false,'word','grapheme']));
  assert.deepEqual(new Set(text.properties.overflow.values),new Set(['clip','ellipsis','scroll']));
  assert.equal(input.properties.required.values,undefined);
  assert.ok(container.properties.responsive.overrideKeys.includes('direction'));
  assert.ok(text.properties.responsive.overrideKeys.includes('overflow'));
  assert.ok(!text.properties.responsive.overrideKeys.includes('direction'));
});

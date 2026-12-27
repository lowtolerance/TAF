import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import * as taf from '@lowtolerance/taf';
import { PROFILES } from '@lowtolerance/taf/term/caps';
import * as dev from '@lowtolerance/taf/dev';
import * as testing from '@lowtolerance/taf/testing';
import { manifest, root } from '../../src/dev/project.js';

test('API discovery is portable, serializable and detached from the runtime', () => {
  const index = dev.apiIndex();
  assert.equal(index.schema,1);
  assert.equal(index.version,manifest.version);
  assert.deepEqual(JSON.parse(JSON.stringify(index)),index);
  assert.deepEqual(index.profiles,PROFILES);
  index.profiles.ansi.color = 256;
  assert.equal(dev.apiIndex().profiles.ansi.color,16);
  assert.ok(index.examples.includes('examples/workbench/app.jsx'));
  for (const path of index.examples) assert.ok(existsSync(join(root,path)),path);
  for (const [suffix,api] of [['',taf],['/dev',dev],['/testing',testing]]) {
    const entry = index.modules.find(m=>m.specifier===manifest.name+suffix);
    assert.deepEqual(entry.values,Object.keys(api).sort());
  }
  assert.ok(index.modules.some(m=>m.specifier===manifest.name+'/term/screen' && m.values.includes('Screen')));
  assert.ok(!index.modules.some(m=>m.specifier===manifest.name+'/ui/layout'));
  assert.deepEqual(index.components.find(c=>c.name==='Button'),
    {name:'Button',intrinsic:'button',props:'ButtonProps'});
  const aliases = Object.entries(taf).filter(([,value])=>typeof value==='string');
  assert.deepEqual(Object.fromEntries(index.components.filter(c=>c.intrinsic).map(c=>[c.name,c.intrinsic])),Object.fromEntries(aliases));
  for (const name of ['ScrollView','RichText','CommandBar','Dialog','TreeView','SplitPane','DataGrid','AppShell','Chart','Sparkline','Meter','Waveform','MessageFeed','PresenceList','NotificationCenter','SpectatorView','GameViewport','GameHUD','DialogueBox','Cutscene']) {
    assert.equal(typeof taf[name],'function');
    const [spec] = dev.apiSpec({component:name}).components;
    assert.equal(spec.intrinsic,null);
    // TypeScript can emit absolute import paths in inherited callback types.
    assert.doesNotMatch(JSON.stringify(spec).replaceAll('\\',''),/import\("([a-z]:)?\//i);
    assert.ok(Object.keys(spec.properties).length);
  }
  const rootTypes = index.modules.find(m=>m.specifier===manifest.name).types;
  for (const c of index.components) assert.ok(rootTypes.includes(c.props),c.name);
});

test('each indexed module resolves and its export names match TypeScript', () => {
  const {modules} = dev.apiIndex();
  const files = modules.map(m=>join(root,m.declaration));
  const program = ts.createProgram(files,{noEmit:true,noLib:true,types:[]});
  const checker = program.getTypeChecker();
  for (const [i,m] of modules.entries()) {
    const url = new URL(import.meta.resolve(m.specifier));
    assert.ok(existsSync(url),m.specifier);
    const source = program.getSourceFile(files[i]);
    const values = [], types = [];
    for (const symbol of checker.getExportsOfModule(checker.getSymbolAtLocation(source))) {
      // Ambient declarations also expose unmarked helper types. Public
      // discovery covers only explicit exports (including named aliases).
      if (!symbol.declarations.some(d=>ts.isExportSpecifier(d) ||
          ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Export)) continue;
      const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      (target.flags & ts.SymbolFlags.Value ? values : types).push(symbol.name);
    }
    assert.deepEqual(m.values,values.sort(),m.specifier);
    assert.deepEqual(m.types,types.sort(),m.specifier);
  }
});

test('taf api --json describes the installed framework even in a broken project', t => {
  const cwd = mkdtempSync(join(tmpdir(),'taf api ü '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true,maxRetries:3}));
  writeFileSync(join(cwd,'package.json'),'{');
  writeFileSync(join(cwd,'taf.json'),'{');
  const out = execFileSync(process.execPath,[join(root,manifest.bin.taf),'api','--json'],{cwd,encoding:'utf8'});
  const report = JSON.parse(out);
  assert.equal(report.ok,true);
  assert.deepEqual(report.api,dev.apiIndex());
});

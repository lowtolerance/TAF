import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkBudget,checkDependencies,measureBundles} from '../../scripts/check-bundle-size.mjs';

test('hosted and standalone apps stay within their shipping budgets',async ()=>{
  const rows = await measureBundles();
  assert.deepEqual(rows.map(row=>row.name).sort(),
    ['corePackage','counter','hosted','interactive','legacyCounter','legacyWeb','screen','uiPackage','uiStarter','web','webPackage']);
  for (const row of rows.filter(r=>r.name.endsWith('Package')))
    assert.ok(row.files>row.exports && row.exports>0,row.name);
});

test('the size gate rejects raw and compressed growth independently',()=>{
  const {limits} = checkBudget('screen',{bytes:1,gzip:1});
  checkBudget('screen',limits);
  for (const field of ['bytes','gzip']) {
    assert.throws(()=>checkBudget('screen',{...limits,[field]:limits[field]+1}),new RegExp('screen '+field));
    assert.throws(()=>checkBudget('screen',{...limits,[field]:undefined}),new RegExp('screen '+field));
  }
  assert.throws(()=>checkBudget('hosted',{bytes:2_000}),/hosted bytes/);
  assert.throws(()=>checkBudget('unknown',{bytes:1}),/Unknown bundle budget/);
  assert.throws(()=>checkBudget('screen',{bytes:0,gzip:1}),/screen bytes/);
});

test('even one emitted byte from an optional engine fails the gate',()=>{
  const graph = (file,bytesInOutput=1,imports=[])=>({outputs:{'app.js':{imports,inputs:{
    '../TAF/src/term/screen.js':{bytesInOutput:100},
    '../TAF/src/session/index.js':{bytesInOutput:200},
    '../TAF/src/ui/view-base.js':{bytesInOutput:150},
    [file]:{bytesInOutput},
  }}}});
  for (const file of ['src/ai/index.js','../TAF/src/game/navigation.js','../TAF/src/3d/index.js','../TAF/src/physics/index.js',
    'C:\\Program Files\\TAF\\src\\voxel\\world.js','node_modules/@dimforge/rapier2d-compat/rapier.js',
    'C:\\src\\TAF\\packages\\taf-indexed\\index.mjs','src/term/indexed.js','src/term/bitmap.js',
    'node_modules/@lowtolerance/taf/src/ui/bitmap.js','src/term/raster-cells.js',
    'node_modules/@lowtolerance/taf-audio/web/page.js','src/dev/cli.js']) {
    checkDependencies('counter',graph(file,0));
    assert.throws(()=>checkDependencies('counter',graph(file)),/counter includes/);
    assert.throws(()=>checkDependencies('web',graph(file)),/web includes/);
  }
  assert.throws(()=>checkDependencies('legacyCounter',graph('src/ai/ui.js')),/legacyCounter includes/);
  checkDependencies('legacyCounter',graph('src/game/view-loop.js'));
  checkDependencies('legacyCounter',graph('src/ui/bitmap.js'));
  assert.throws(()=>checkDependencies('legacyCounter',graph('packages/taf-indexed/index.mjs')),/legacyCounter includes/);
  assert.throws(()=>checkDependencies('counter',graph('src/game/view-loop.js')),/counter includes/);
  assert.throws(()=>checkDependencies('interactive',graph('src/ui/view.js')),/interactive includes/);
  assert.throws(()=>checkDependencies('counter',graph('dist/app.js',1,[{path:'@lowtolerance/taf',external:true}])),
    /counter requires/);
});

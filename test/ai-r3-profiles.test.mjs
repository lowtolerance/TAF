import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {buildRuntimePackage,verifyRuntimePackage} from '@lowtolerance/taf/dev';

const demos=['ai-agent','ai-board','ai-orchestration','ai-search','ai-vision','ai-voice','ai-world'];
const aiEntries=report=>report.exports.filter(key=>key==='./ai' || key.startsWith('./ai/'));
const manifest=directory=>JSON.parse(readFileSync(join(directory,'package.json'),'utf8'));
function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'taf ai apps '));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}));
  return root;
}

test('R3 AI presets expose just the demo imports including optional launch paths',t=>{
  const root=fixture(t);
  for (const app of demos) {
    const directory=join(root,app);
    const report=buildRuntimePackage({directory,apps:[app]});
    const pkg=manifest(directory);
    assert.deepEqual(verifyRuntimePackage({directory,...pkg.tafRuntime}),report);
    assert.equal(report.profile,'ui');
    assert.equal(pkg.exports['.'],pkg.exports['./ui']);
    for (const path of ['src/dev','src/game','src/physics','src/ui/view.js','src/ai/copilot.js'])
      assert.ok(!existsSync(join(directory,path)),app+' included '+path);
    const required=new Set();
    // Read only the bundled example sources. Lookout borrows Last Light.
    for (const name of app==='ai-vision' ? [app,'ai-world'] : [app]) {
      const source=readFileSync(new URL('../examples/'+name+'/app.js',import.meta.url),'utf8');
      for (const [,specifier] of source.matchAll(/['"]@lowtolerance\/taf(\/[^'"]+)['"]/g)) {
        const key='.'+specifier;
        assert.ok(report.exports.includes(key),app+' requires '+key);
        if (specifier==='/ai' || specifier.startsWith('/ai/')) required.add(key);
      }
    }
    assert.deepEqual(aiEntries(report),[...required].sort(),app);
  }
});

test('R3 shared CLI selection is canonical and detects changed AI files without executing them',t=>{
  const directory=join(fixture(t),'installed');
  const cli=fileURLToPath(new URL('../src/dev/cli.js',import.meta.url));
  const {runtime}=JSON.parse(execFileSync(process.execPath,[cli,'runtime',directory,
    '--app','ai-world','--app','ai-shared','--json'],{encoding:'utf8',timeout:60000}));
  assert.deepEqual(runtime.apps,demos);
  assert.deepEqual(verifyRuntimePackage({directory,apps:[...demos].reverse()}),runtime);
  assert.throws(()=>verifyRuntimePackage({directory,apps:['ai-vision']}),{code:'TAF_RUNTIME'});
  writeFileSync(join(directory,'src/ai/local-stream.js'),'throw Error("must never execute")');
  assert.throws(()=>verifyRuntimePackage({directory,apps:['ai-shared']}),/Runtime file differs/);
});

test('R3 AI apps preserve interactive game roots and explicit feature choices',t=>{
  const root=fixture(t);
  const options={directory:join(root,'mixed'),apps:['game-studio','ai-board'],features:['ai/search']};
  const mixed=buildRuntimePackage(options);
  const {exports}=manifest(options.directory);
  assert.equal(exports['.'],exports['./ui/interactive']);
  assert.ok(exports['./game/studio'] && exports['./ai/board-ui'] && exports['./ai/search']);
  assert.equal(exports['./ai/voice-ui'],undefined);
  assert.deepEqual(verifyRuntimePackage(options),mixed);
  const search=buildRuntimePackage({directory:join(root,'search'),profile:'ui',features:['ai/search']});
  assert.deepEqual(aiEntries(search),['./ai/search']);
  assert.equal(existsSync(join(search.directory,'src/ai/local-stream.js')),false);
  const blocked=join(root,'unsupported');
  for (const selection of [{features:['ai/copilot']},{apps:['ai-copilot']},{apps:['ai-shared','ai-unknown']}])
    assert.throws(()=>buildRuntimePackage({directory:blocked,...selection}),{code:'TAF_RUNTIME'});
  assert.equal(existsSync(blocked),false);
});

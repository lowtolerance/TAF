import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {analyzeProject,resolveCopilotSDK} from '@lowtolerance/taf/ai/copilot';
import {apiIndex} from '@lowtolerance/taf/dev';
import {fileURLToPath} from 'node:url';

test('R3 Copilot respects every named SDK import and the six audited examples',t=>{
  const root=new URL('../',import.meta.url);
  const sdk=resolveCopilotSDK(fileURLToPath(root));
  assert.equal(sdk.status,'verified');
  // Use the bundled catalog for the exhaustive loop. Verify the project target separately.
  const fixes=source=>analyzeProject({source}).filter(f=>f.fix);
  let count=0;
  const {modules}=apiIndex();
  for (const {specifier,values,types} of modules) {
    for (const [prefix,names] of [['',values],['type ',types]]) for (const name of names) {
      if (name==='default') continue;
      const line='import '+prefix+'{'+name+"} from '"+specifier+"';";
      assert.deepEqual(fixes(line),[],line);
      count++;
    }
  }
  assert.ok(count>=2170);
  for (const app of ['craft','physics-lab','game-studio','ashwing','night-watch','star-ferry']) {
    const source=readFileSync(new URL('examples/'+app+'/app.js',root),'utf8');
    assert.deepEqual(fixes(source),[],app);
  }
  const valid="import {presentationTiers} from '@lowtolerance/taf';";
  assert.deepEqual(analyzeProject({source:valid,sdk}).filter(f=>f.fix),[]);
  const [typo]=fixes("import {createSurfac} from '@lowtolerance/taf';");
  assert.match(typo.fix.after,/\bcreateSurface\b/);
  t.diagnostic(count+' named imports across '+modules.length+' modules, 6 examples, 0 false edits, typo corrected');
});

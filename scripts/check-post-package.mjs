// Isolated package smoke check for the opt-in kit. Keep W12 qualification independent.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../',import.meta.url));
const dir = mkdtempSync(join(tmpdir(),'taf-post-'));
const run = (cwd,...args) => execFileSync(process.execPath,args,{cwd,encoding:'utf8',timeout:45000});
const npm = (cwd,...args) => run(cwd,process.env.npm_execpath,...args,'--offline','--ignore-scripts',
  '--no-fund','--no-audit','--cache',join(dir,'cache'));
const pack = cwd => JSON.parse(npm(cwd,'pack','--json','--pack-destination',dir))[0];

try {
  const core = pack(root), kit = pack(join(root,'packages/kit'));
  assert.equal(core.version,kit.version);
  for (const path of ['actions.jsx','actions.js','actions.d.ts','example/post.js','example/post.jsx','example/verify-post.mjs'])
    assert.ok(kit.files.some(file => file.path === path),path);
  writeFileSync(join(dir,'package.json'),'{"private":true,"type":"module"}');
  npm(dir,'install','--no-save',join(dir,core.filename),join(dir,kit.filename));
  const checkout = JSON.parse(run(root,'packages/kit/example/verify-post.mjs'));
  const installed = JSON.parse(run(dir,'node_modules/@lowtolerance/taf-kit/example/verify-post.mjs','--installed'));
  assert.equal(checkout.status,'passed');
  assert.deepEqual(installed,{...checkout,source:'installed'});
  copyFileSync(join(root,'scripts/fixtures/kit-actions.tsx'),join(dir,'kit-actions.tsx'));
  for (const mode of ['react-jsx','react-jsxdev']) {
    run(dir,join(root,'node_modules/typescript/bin/tsc'),'--strict','--noEmitOnError','--target','ES2022',
      '--module','NodeNext','--lib','ES2022','--jsx',mode,'--jsxImportSource','@lowtolerance/taf',
      '--typeRoots',join(dir,'empty-types'),'kit-actions.tsx');
    run(dir,'kit-actions.js');
  }
  console.log('Verified',installed.observations.length,'Post traces, translated controls and both JSX modes.',
    core.integrity,kit.integrity);
} finally {
  rmSync(dir,{recursive:true,force:true});
}

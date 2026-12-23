// Run from a local clone containing the reviewed trees. No fetch, checkout,
// commit, dependency installation or application execution in this script.
import {execFileSync,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

// One leaf per workstream, including the parent drafts in its history.
// PR number and Git tree, followed by the corresponding commit.
const inputs = new Map([
  [16, '288e2f585508c2f013d90c92d8ba32c5c0569ed8'], // 457ab36ff3eb52f732048fad4900fe9479acc2ae
  [20, 'f63ad034dfe4bf2c6e00781948d9283a619eb62b'], // b7b64722de6c198fcf048244bd930a560be2b457
  [13, '86664c80853e0baeaf0234e2f82f5ec3c095f8b3'], // 564ddd787dab6d883778a36f5e3e2594f0272dbf
  [17, '7bd28713380bbfc5b70edf5859d3fe35a0c6cec2'], // cea8add309369025e805a22a354eb0d7ce11a9d7
  [18, 'cfcbab58d827cee6d78976ea5de694145135c4a2'], // 514ae11b00994faa56d08e0b5ee69afd55a456fe
  [22, '21121ea91a7ab745c0cb2254c15badf21f65172a'], // da0a5c785aef2f9ba9325a95e916a0b32b169bd6
  [23, 'f76c53fe10428db9ab75658ac116a9e02b2c2cc4'], // fbcc6a80c13c55278c8e7eae43a6014dba5a7c4f
]);
const git = (...args)=>execFileSync('git',['--no-replace-objects',...args],{maxBuffer:16*1024*1024});
for (const [pr,tree] of inputs) {
  if (spawnSync('git',['cat-file','-e',tree+'^{tree}']).status!==0)
    throw Error('Missing pinned tree for #'+pr+'. Fetch the reviewed PR history first.');
}
const base = inputs.get(16), load = inputs.get(20);
const scratch = mkdtempSync(join(tmpdir(),'taf-review-'));
const out = join(scratch,'source');

function reconcile(pr,previous,path) {
  const files = [inputs.get(pr),base,inputs.get(previous)].map((tree,i)=>{
    const name = join(scratch,String(i));
    writeFileSync(name,git('show',tree+':'+path));
    return name;
  });
  const merge = spawnSync('git',['-c','merge.conflictStyle=merge','merge-file','-p','-L','incoming','-L','base','-L','previous',...files],
    {encoding:'utf8'});
  const writer = path==='src/ui/draw.js';
  assert.equal(merge.status,writer?1:0,merge.stderr||path);
  let source = merge.stdout;
  if (writer) {
    // #18 returns after painting atomic runs. Keep #20's measured fallback
    // and lazy scroll key for all ordinary widget strings.
    source = source.replace('<<<<<<< incoming\n','').replace(
      '        overflowLine(put, span, span.y, value, ink, align,\n=======\n',''
    ).replace('>>>>>>> previous\n','');
  }
  // Reject an unreviewed combination, even if Git merged it cleanly.
  const expected = {
    'src/ui/view.d.ts':'d995370bad36b38637a0bb9f25bdb802866631e7',
    'src/ui/draw.js':'db79f45fe476668b7be34d52a6b90a750b3395bb',
    'src/term/screen.js':'e3ba6e31d41f72203e65fa0f4951d656f2124c7c',
    'test/ui/session.test.js':'c5731ce201395e5a0af7a6b370eed17362c7ed2c',
  };
  const file = join(out,path);
  writeFileSync(file,source);
  assert.equal(git('hash-object','--no-filters',file).toString().trim(),expected[path],path);
}

try {
  execFileSync('tar',['-xf','-','-C',scratch],{input:git('archive','--prefix=source/',load)});
  // The load branch is the starting tree. Apply each remaining delta
  // from #16 exactly once, checking the result of every shared path.
  const owners = new Map();
  for (const [pr,tree] of inputs) {
    if (pr===16) continue;
    const touched = git('diff','--no-color','--no-renames','--name-only','-z',base,tree).toString().split('\0').filter(Boolean);
    const shared = touched.filter(path=>owners.has(path));
    for (const path of shared) {
      reconcile(pr,owners.get(path),path);
    }
    if (pr!==20) {
      const patch = git('diff','--no-color','--no-renames','--no-ext-diff','--no-textconv','--binary',base,tree);
      execFileSync('git',['-c','core.autocrlf=false','apply',...shared.map(path=>'--exclude='+path)],{cwd:out,input:patch});
    }
    for (const path of touched) owners.set(path,pr);
  }
  for (const name of ['combined.mjs','consumer.ts'])
    copyFileSync(fileURLToPath(new URL(name,import.meta.url)),join(out,name));
  console.log(out);
} catch (error) {
  rmSync(scratch,{recursive:true,force:true});
  throw error;
}

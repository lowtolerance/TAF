// Measure only a synchronous, read-only operator plan. Use the actual catalog,
// archive parser and validation path. Never time these calls on a caller thread.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPackageStore} from '@lowtolerance/taf/packages';
import {archive,entry} from './fixtures/tar.mjs';

const root = mkdtempSync(join(tmpdir(),'taf-plan-'));
const dir = join(root,'store');
const store = createPackageStore(dir);
const index = join(dir,'taf-store.json');
const count = 25;
function release(i,version='1.0.0') {
  const id = 'example.app'+i;
  const manifest = {schema:1,id,version,label:'Notes',entry:'notes',taf:'^1.3.0',
    requires:['settings'],optional:['audio'],dependencies:i ? {'example.app0':'1.0.0'} : {}};
  const bytes = archive(entry('pkg/taf.json',JSON.stringify(manifest)),
    entry('pkg/app.js','export default function app() {}'),entry('pkg/assets/help.txt','x'.repeat(4096)));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const file = join(root,sha256+'.tgz');
  writeFileSync(file,bytes);
  return {file,sha256,grants:['settings']};
}
try {
  let n = 0;
  for (const apps of [1,32,200]) {
    while (n<apps) {
      const {file,sha256,grants} = release(n++);
      store.install(file,{sha256,grants});
    }
    const request = {action:'install',...release(n-1,'1.1.0'),policy:{allowServices:['settings'],maxFiles:3}};
    const before = readFileSync(index);
    const warm = store.plan(request);
    assert.ok(warm.ready);
    assert.equal(warm.direction,'upgrade');
    const times = [];
    for (let i=0;i<count;i++) {
      const start = performance.now();
      const plan = store.plan(request);
      times.push(performance.now()-start);
      assert.equal(plan.reviewId,warm.reviewId);
    }
    assert.deepEqual(readFileSync(index),before);
    assert.equal(readdirSync(dir).length,apps+1);
    if (apps>1) {
      const blocked = store.plan({action:'remove',id:'example.app0'});
      assert.ok(!blocked.ready);
      assert.equal(blocked.conflicts.length,apps-1);
    }
    times.sort((a,b)=>a-b);
    const ms = p=>Math.round(100*times[Math.ceil(count*p)-1])/100;
    console.log(JSON.stringify({platform:process.platform,node:process.version,apps,samples:count,
      p50Ms:ms(0.5),p95Ms:ms(0.95),maxMs:ms(1)}));
  }
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:5});
}

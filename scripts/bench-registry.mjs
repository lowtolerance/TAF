// Exercise the public operator API against two separately pinned local
// snapshots. Fixture I/O, inventory checks and assertions are outside timing.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRegistry,writeSnapshot} from '@lowtolerance/taf/registry';
import {archive,entry} from './fixtures/tar.mjs';

const samples = 25;
const id = i=>'example.app'+i;
const version = '1.0.0';
const hash = bytes=>createHash('sha256').update(bytes).digest('hex');

// The root depends transitively on every release. Alternate repositories so
// each pair of children includes one release from the other repository.
function fixtures(root,apps) {
  const sources = [], pins = {}, expected = new Map();
  for (const [offset,visibility] of ['public','private'].entries()) {
    const dir = join(root,visibility), source = 'example.'+visibility;
    mkdirSync(dir);
    const archives = [];
    for (let i=offset;i<apps;i+=2) {
      const dependencies = {};
      for (const child of [2*i+1,2*i+2]) if (child<apps) dependencies[id(child)] = version;
      const manifest = {schema:1,id:id(i),label:'Notes '+i,entry:'notes',version,taf:'^1.3.0',
        requires:['settings'],optional:['audio'],dependencies};
      const bytes = archive(entry('pkg/taf.json',JSON.stringify(manifest)),
        entry('pkg/app.js','export default function app() {}'));
      const name = id(i)+'.tgz';
      writeFileSync(join(dir,name),bytes);
      archives.push(name);
      expected.set(id(i),{source,sha256:hash(bytes),dependencies});
    }
    const path = join(dir,'index.json');
    pins[source] = writeSnapshot(path,{id:source,publisher:source+'.team',visibility,archives}).sha256;
    sources.push(path);
  }
  return {registry:createRegistry({sources,pins,store:join(root,'store')}),expected};
}

function inventory(dir) {
  const files = readdirSync(dir,{withFileTypes:true});
  return files.sort((a,b)=>a.name<b.name ? -1 : a.name>b.name ? 1 : 0).map(item=>{
    const path = join(dir,item.name);
    return [item.name,item.isDirectory() ? inventory(path) : hash(readFileSync(path))];
  });
}

function summary(times) {
  times.sort((a,b)=>a-b);
  const ms = p=>Math.round(100*times[Math.ceil(times.length*p)-1])/100;
  return {p50Ms:ms(0.5),p95Ms:ms(0.95),maxMs:ms(1)};
}

for (const apps of [32,200]) {
  const root = mkdtempSync(join(tmpdir(),'taf-registry-'));
  try {
    const {registry,expected} = fixtures(root,apps);
    const before = inventory(root);
    const request = {id:id(0),version,source:expected.get(id(0)).source};
    const discover = [], resolve = [];
    for (let i=0;i<=samples;i++) {
      const start = performance.now();
      const {sources,releases} = registry.discover();
      const middle = performance.now();
      const {steps,blockers} = registry.resolve(request);
      const end = performance.now();
      if (i) { discover.push(middle-start); resolve.push(end-middle); }
      assert.equal(sources.length,2);
      assert.equal(releases.length,apps);
      assert.equal(new Set(releases.map(r=>r.manifest.id)).size,apps);
      assert.ok(releases.every(r=>r.eligible && r.sha256===expected.get(r.manifest.id).sha256));
      assert.deepEqual(blockers,[]);
      const done = new Set();
      for (const step of steps) {
        const {dependencies,source,sha256} = expected.get(step.id);
        assert.ok(Object.keys(dependencies).every(dep=>done.has(dep)));
        assert.deepEqual(step,{id:step.id,version,source,sha256});
        done.add(step.id);
      }
      assert.equal(steps.length,apps);
      assert.equal(done.size,apps);
    }
    assert.deepEqual(inventory(root),before);
    console.log(JSON.stringify({platform:process.platform,node:process.version,apps,sources:2,samples,
      discover:summary(discover),resolve:summary(resolve)}));
  } finally {
    rmSync(root,{recursive:true,force:true,maxRetries:5});
  }
}

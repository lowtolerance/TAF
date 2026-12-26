// Run from a clean consumer directory. The two host module paths are fixed
// by the test harness and only point to code built by this checkout.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {
  createPackageStore, type PackageBinding, type PackageCatalog, type PackagePolicy,
  type PackageInventory, type PackagePlan, type PackageRequest,
} from '@lowtolerance/taf/packages';
import {
  createRegistry,writeSnapshot,readSnapshot,type RegistryPlan,type RegistrySelection,type PackageRegistry,
} from '@lowtolerance/taf/registry';
import {runApp,type Application,type AppView} from '@lowtolerance/taf/runtime';
import {TerminalSession} from '@lowtolerance/taf/session';
import {MemoryTransport} from '@lowtolerance/taf/transport/memory';
import {makeCaps} from '@lowtolerance/taf/term/caps';

const [kit,reader] = process.argv.slice(2);
const folder = 'approved apps';
const opts = {target:'1.4.0'} as const;
const store = createPackageStore(folder,opts);
// These are the two known artifacts produced by this test harness. No code
// is selected from a repository by name or imported from an archive.
const publisher = 'example.studio';
const guide = writeSnapshot('guide.json',{id:'studio.guide',publisher,visibility:'public',archives:[kit]});
const board = writeSnapshot('board.json',{id:'studio.board',publisher,visibility:'private',archives:[reader]});
const registry:PackageRegistry = createRegistry({...opts,store:folder,sources:['board.json','guide.json'],
  pins:{'studio.guide':guide.sha256,'studio.board':board.sha256}});
assert.deepEqual(readSnapshot('guide.json'),guide);
assert.equal(registry.discover({compatibleOnly:true}).releases.length,2);
const approved = new Map<string,PackageBinding<Application<unknown>>>();
const load = (path:string) => import(pathToFileURL(resolve(path)).href);
const sha = (file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
const guideHash = sha(kit), readerHash = sha(reader);
const staged = store.install(kit,{sha256:guideHash,dryRun:true});
// The older W9c and 1.4 RC guide bytes retain their own immutable pins.
assert.equal(staged.manifest.version,'0.2.0');
assert.equal(existsSync(folder),false);
for (const [file,sha256,id,host,module] of [
  [kit,guideHash,'example.kit-guide','node_modules/@lowtolerance/taf-kit/example/app.js','example/app.js'],
  [reader,readerHash,'example.reader','reader project/src/app.js','src/app.js'],
]) {
  const policy:PackagePolicy = {allowServices:[],maxFiles:2048};
  const request:PackageRequest = {action:'install',file,sha256,policy};
  const plan:PackagePlan = store.plan(request);
  assert.ok(plan.ready);
  const inventory:PackageInventory = plan.inventory;
  assert.ok(inventory.entries.some(item=>item.path===module));
  assert.ok(!plan.permissions.some(p=>p.granted));
  const selection:RegistrySelection = {source:id==='example.reader' ? 'studio.board' : 'studio.guide',
    id,version:plan.candidate!.manifest.version};
  const step = registry.resolve(selection).steps[0];
  assert.equal(step.sha256,sha256);
  const review:RegistryPlan = registry.plan({...step,policy});
  assert.ok(review.ready);
  assert.deepEqual(review.inventory,inventory);
  assert.notEqual(review.reviewId,plan.reviewId);
  const {candidate} = registry.apply({...step,policy},review.reviewId);
  assert.equal(registry.resolve(selection).steps.length,0);
  assert.ok(candidate);
  const {manifest} = candidate;
  assert.equal(manifest.id,id);
  assert.deepEqual(Buffer.from(store.readFile(id,sha256,module)),readFileSync(host));
  approved.set(id,{entry:manifest.entry,version:manifest.version,sha256,app:(await load(host)).default});
}
const {catalogApp} = await load('node_modules/@lowtolerance/taf/examples/catalog/app.js');
const services = () => new Map<string,unknown>();
const catalog:PackageCatalog<Application<unknown>> = createPackageStore(folder,opts).catalog(approved,services);
assert.equal(catalog.discover().length,2);
assert.equal(catalog.describe('example.reader')?.sha256,readerHash);
const launcher = (ui:AppView) => catalogApp(ui,catalog);
for (const cells of [true,false]) {
  const caps = makeCaps('ansi');
  const wire = new MemoryTransport({cells,caps,capacity:32});
  const session = new TerminalSession(wire);
  const done = runApp(session,launcher);
  async function press(name:string, bytes:string, expected:string) {
    wire.send(cells ? name.length===1 ? {name:'char',ch:name} : {name} : caps.encode(bytes));
    for (let i=0;i<64;i++) {
      await new Promise<void>(resolve=>setImmediate(resolve));
      if (session.reading && !session.queue.length && session.screen.ch.join('').includes(expected)) return;
    }
    assert.fail('Missing catalog or child output: '+expected);
  }
  try {
    assert.ok(session.screen.ch.join('').includes(guideHash.slice(0,32)));
    await press('enter','\r','FIELD GUIDE');
    await press('q','q','APPLICATION CATALOG');
    await press('down','\x1b[B',readerHash.slice(0,32));
    await press('enter','\r','Print swap');
    await press('n','n','Apple harvest');
    await press('q','q','APPLICATION CATALOG');
    store.remove('example.reader');
    await press('enter','\r','example.kit-guide');
    assert.ok(!session.screen.ch.join('').includes('Community board'));
    store.rollback('example.reader',{sha256:readerHash});
    await press('r','r','Community board');
    session.post({name:'escape'});
    await done;
    assert.equal(session.reading,false);
  } finally {
    session.close();
    await done.catch(()=>{});
  }
}

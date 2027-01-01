// Check installed consumers outside the checkout, with zero, one or both solvers.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'taf-physics-'));
const cli = process.env.npm_execpath || (process.platform === 'win32' &&
  join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'));
function npm(cwd, ...args) {
  args.push('--offline', '--ignore-scripts', '--no-update-notifier', '--no-audit',
    '--no-fund', '--cache', join(dir, 'cache'));
  return execFileSync(cli ? process.execPath : 'npm', cli ? [cli, ...args] : args,
    {cwd, encoding:'utf8', timeout:60000});
}
const node = (...args) => execFileSync(process.execPath, args,
  {cwd:dir, stdio:'inherit', timeout:30000});

// Pass a directory containing playwright-core for an additional offline
// browser check. Ordinary package checks only require the project's dev tools.
let browser;
async function web(n, mixed) {
  const specifier = '@lowtolerance/taf/physics' + (mixed ? '' : '/'+n+'d');
  writeFileSync(join(dir, 'src/app.ts'), `
    import {createPhysicsWorld} from '${specifier}';
    export default async function app() {
      const world = await createPhysicsWorld(${mixed ? '{dimensions:'+n+'}' : ''});
      try {
        const body = world.ball({radius:0.5});
        body.applyImpulse(${n===2?'[1,0]':'[1,0,0]'});
        world.step();
        if (world.dimensions !== ${n} || !(body.position[0] > 0)) throw Error('Solver did not advance');
        Object.assign(globalThis, {physicsTick:world.tick});
      } finally { world.free(); }
    }
  `);
  // Check emitted bytes from the installed SDK. Identifier minification
  // removes module paths from the page, and a string is not proof of code.
  const sdk = pathToFileURL(join(dir,'node_modules/@lowtolerance/taf/src/dev/web-build.js'));
  const {buildPage} = await import(sdk.href);
  let inputs;
  const {web} = await buildPage({directory:dir},meta=>{
    inputs = Object.values(meta.outputs).flatMap(output => Object.entries(output.inputs));
  });
  const filename = join(dir,web.file);
  const embedded = n => inputs.some(([path,data])=>data.bytesInOutput>0 &&
    path.replaceAll('\\','/').includes('@dimforge/rapier'+n+'d-compat/'));
  assert.ok(embedded(n), 'selected solver must be embedded');
  assert.ok(!embedded(5-n), 'unused solver in '+specifier);
  if (!mixed) assert.ok(!readFileSync(filename,'utf8').includes('@dimforge/rapier'+(5-n)+'d-compat'));
  if (browser) {
    const page = await browser.newPage({offline:true});
    try {
      const address = pathToFileURL(filename).href, requests = [], errors = [];
      page.on('request', request => { if (request.url() !== address) requests.push(request.url()); });
      page.on('pageerror', err => errors.push(err.message));
      await page.goto(address);
      await page.waitForFunction(() => !document.querySelector('[data-taf=notice]').hidden, null, {timeout:10000});
      assert.equal(await page.evaluate(() => globalThis.physicsTick), 1, await page.locator('[data-taf=notice]').textContent());
      assert.deepEqual(requests, []);
      assert.deepEqual(errors, []);
    } finally { await page.close(); }
  }
}

try {
  const [pkg] = JSON.parse(npm(root, 'pack', '--json', '--pack-destination', dir));
  writeFileSync(join(dir, 'package.json'), '{"private":true,"type":"module"}');
  npm(dir, 'install', '--no-save', join(dir, pkg.filename));
  node('--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {apiIndex} from '@lowtolerance/taf/dev';
    assert.ok(!apiIndex().discovery.examples.includes('Physics Lab'));
    import {createSurface} from '@lowtolerance/taf';
    import {createPhysicsWorld} from '@lowtolerance/taf/physics';
    assert.equal(typeof createSurface, 'function');
    assert.equal(typeof createPhysicsWorld, 'function');
    await assert.rejects(createPhysicsWorld(), /rapier2d-compat/);
    await assert.rejects(createPhysicsWorld({dimensions:3}), /rapier3d-compat/);
    for (const n of [2, 3])
      assert.throws(() => import.meta.resolve('@dimforge/rapier'+n+'d-compat'), {code:'ERR_MODULE_NOT_FOUND'});
  `);

  // Even the declarations must work before a solver is installed.
  for (const n of [2, 3]) {
    const vector = n === 2 ? '[1, 0]' : '[1, 0, 0]';
    writeFileSync(join(dir, n+'.ts'), `
      import {createPhysicsWorld,createPhysicsRegions,createVoxelTerrain,createPhysicsStream,createPhysicsReplica,
        createRagdoll,createStructure,createSoftBody,createDeformable,createPhysicsFactory,createPhysicsTimeline,
        type PhysicsCommand,type PhysicsVector} from '@lowtolerance/taf/physics';
      import {createWorld} from '@lowtolerance/taf/voxel/world';
      import * as single from '@lowtolerance/taf/physics/${n}d';
      const make = await single.createPhysicsFactory();
      const fixed: single.PhysicsWorld<${n}> = make();
      const gel = single.createDeformable(fixed,{kind:'jelly',
        position:${n===2?'[0,0]':'[0,0,0]'},size:${n===2?'[3,1]':'[3,1,1]'},
        resolution:${n===2?'[4,2]':'[4,2,2]'}});
      if (!gel.cut(0,0) || gel.groups().length!==2) throw Error('Missing mesh split');
      fixed.step();
      if (fixed.snapshot().deformables?.[0].id!==gel.id) throw Error('Lost deformable');
      gel.free();
      if (fixed.deformables.length || fixed.bodies.length) throw Error('Leaked fragments');
      fixed.free();
      if (false) {
        // @ts-expect-error This entry only accepts its own dimension.
        await single.createPhysicsWorld({dimensions:${5-n}});
        // @ts-expect-error A factory must reject a vector of the opposite dimension.
        await single.createPhysicsFactory({gravity:${n===2?'[0,0,0]':'[0,0]'}});
      }
      const world = await createPhysicsWorld({dimensions:${n}});
      try {
        const ball = world.ball({position:${vector}, radius:0.5, mass:1});
        ball.applyImpulse(${vector});
        world.step();
        if (!(ball.position[0] > 1)) throw Error('Ball did not move');
        const zero = ${n===2?'[0, 0]':'[0, 0, 0]'} as const;
        const point = ${n===2?'[4, 3]':'[4, 3, 0]'} as const;
        const terrain = createVoxelTerrain(world,{source:createWorld(),min:point,
          size:${n===2?'[2, 1]':'[2, 1, 1]'}});
        const hero=world.character({position:zero});
        hero.move(${vector});
        const projectile=world.projectile({position:point,velocity:zero});
        if (!projectile.ccd) throw Error('Projectile CCD is off');
        world.explode({position:point,radius:2,impulse:1});
        if (terrain.destroy(point,3).length!==2) throw Error('Voxel removal failed');
        terrain.free();
        const car=world.vehicle({position:point});
        car.drive({throttle:1});
        const stream=createPhysicsStream<${n},{driver:number}>();
        const viewer=createPhysicsReplica<${n},{driver:number}>();
        stream.push(world.snapshot(),{driver:car.body.id});
        if(!viewer.receive(stream.packet())) throw Error('Missing initial keyframe');
        world.step();
        stream.push(world.snapshot(),{driver:car.body.id});
        if(!viewer.receive(stream.packet(viewer.sequence)) || viewer.current?.meta?.driver!==car.body.id
          || viewer.current.snapshot.tick!==world.tick || !car.wheels.length) throw Error('Vehicle sync failed');
      } finally { world.free(); }

      const v = (x=0,y=0,z=0): PhysicsVector<${n}> => ${n===2?'[x,y]':'[x,y,z]'};
      const lab = await createPhysicsWorld({dimensions:${n},gravity:v()});
      try {
        const map=createPhysicsRegions(lab,{size:16,radius:0,generate:(x,z)=>[
          {position:v(16*x,-2,16*z),size:v(16,1,16)}]});
        map.update([v(0),v(0)]);
        map.update([v(24000)]);
        if(map.stats.evicted!==1||map.regions[0].x!==1500) throw Error('Failed to stream terrain');
        map.free();
        const flag=createDeformable(lab,{kind:'flag',position:v(),size:v(4,2),resolution:v(5,3,1)});
        if (flag.snapshot().nodes.length!==15) throw Error('Invalid flag');
        flag.free();
        const gate = lab.ball({type:'fixed',radius:1,sensor:true,layer:2,mask:4});
        const target = lab.capsule({radius:.3,halfHeight:.4,layer:4,mask:2,
          material:'rubber',frictionCombine:'min',restitutionCombine:'max'});
        const cast = {origin:v(-3),direction:v(1),maxDistance:5,mask:4,includeSensors:false};
        if (lab.raycast(cast)?.body!==target || lab.castBall({...cast,radius:.1})?.body!==target ||
            lab.overlapBall({position:v(),radius:1,exclude:gate})[0]!==target ||
            lab.overlapBox({position:v(),size:v(1,1,1),mask:2,includeSensors:true})[0]!==gate)
          throw Error('Filtered shape queries failed');
        const frame = lab.convex({type:'fixed',position:v(6),
          points:[v(),v(1),v(0,1)${n===3?',v(0,0,1)':''}]});
        const cart = lab.compound({position:v(6),material:'steel',parts:[
          {shape:'box',size:v(1,1,1)},{shape:'ball',position:v(1),radius:.3}]});
        const rail = lab.slider(frame,cart,{axis:v(1),limits:[0,1],motor:{position:.5},breakSpeed:2});
        const doll = createRagdoll(lab,{position:v(12),mass:12,scale:.5});
        doll.joints[0].setMotor({velocity:1,maxForce:2});
        lab.step();
        if (lab.triggers[0]?.sensor!==gate || lab.triggers[0]?.other!==target ||
            target.material!=='rubber' || cart.parts.length!==2 || frame.points.length!==${n+1} ||
            !(doll.parts.leftShin.halfHeight>0) || !(cart.velocity[0]>0))
          throw Error('Sensor, geometry or motor integration failed');
        const pose = lab.snapshot();
        const slider = pose.joints[0];
        if (pose.triggers[0]?.sensor!==gate.id || slider.type!=='slider' ||
            slider.motor?.position!==.5 || 'setMotor' in slider) throw Error('Invalid machine snapshot');
        rail.setMotor(null);
        cart.applyImpulse(v(0,5));
        lab.step();
        if (lab.breaks[0]?.joint!==rail || lab.snapshot().breaks[0]?.b!==cart.id)
          throw Error('Missing joint break');
        doll.free();
      } finally { lab.free(); }

      const factory=await createPhysicsFactory({dimensions:${n}});
      const create=()=>{
        const world=factory();
        const water=world.environment({kind:'water',position:v(),size:v(4,4,4),buoyancy:4,mask:2});
        const wind=world.environment({kind:'wind',position:v(),size:v(4,4,4),flow:v(1)});
        const cargo=createSoftBody(world,{position:v(),size:v(1.5,1.5,1.5),mass:.5,material:'wood',layer:2});
        const foot=world.box({position:v(5),size:v(1,1,1),type:'fixed'});
        const top=world.box({position:v(5,1),size:v(1,1,1)});
        const dam=createStructure(world,{bonds:[{a:foot,b:top,strength:2}]});
        return {world,water,wind,cargo,top,dam};
      };
      const recipe={
        id:'canal-1',create,
        step({world,cargo,dam,top,water}:ReturnType<typeof create>,commands:readonly PhysicsCommand<number>[]) {
          for (const {input} of commands) {
            dam.damage(top,input);
            water.setFlow(v(input));
            cargo.applyImpulse(v(input));
          }
          world.step();
        }
      };
      const line=createPhysicsTimeline(recipe);
      try {
        const id={tick:1,player:1,sequence:1};
        if(!line.predict({...id,input:1}) || !line.advance() || line.model.dam.bonds[0].health!==1)
          throw Error('Failed predicted damage');
        if(!line.confirm({...id,input:2}) || line.rollbacks!==1 || !line.model.dam.bonds[0].broken)
          throw Error('Failed fracture rollback');
        const copy=createPhysicsTimeline({...recipe,saved:JSON.parse(JSON.stringify(line.save()))});
        try {
          const {cargo,water,wind,dam}=copy.model;
          if(dam.groups().length!==2 || water.sample(cargo.nodes[0]).fraction<.99 ||
              cargo.springs.length!==${n===2?6:28} || !(cargo.center[1]>0) ||
              cargo.center[0]!==line.model.cargo.center[0]) throw Error('Failed resumed water and soft body');
          water.remove();
          wind.remove();
          dam.free();
          cargo.free();
        } finally { copy.free(); }
      } finally { line.free(); }
    `);
  }
  node(join(root, 'node_modules/typescript/bin/tsc'), '--strict', '--noEmitOnError',
    '--target', 'ES2022', '--module', 'NodeNext', '--lib', 'ES2022',
    '--typeRoots', join(dir, 'empty-types'), '2.ts', '3.ts');
  for (const name of ['typescript','esbuild'])
    symlinkSync(join(root,'node_modules',name), join(dir,'node_modules',name), 'junction');
  mkdirSync(join(dir,'src'));
  writeFileSync(join(dir,'tsconfig.json'), JSON.stringify({compilerOptions:{
    target:'ES2022', module:'NodeNext', strict:true, types:[], lib:['ES2022'], rootDir:'src', outDir:'dist'
  }, include:['src']}));
  if (process.argv[2]) {
    const load = createRequire(resolve(process.argv[2],'package.json'));
    browser = await load('playwright-core').chromium.launch(process.env.TAF_CHROMIUM
      ? {executablePath:process.env.TAF_CHROMIUM} : {channel:'chrome'});
  }
  for (const n of [2, 3]) {
    const peer = 'node_modules/@dimforge/rapier'+n+'d-compat';
    cpSync(join(root, peer), join(dir, peer), {recursive:true});
    node(n+'.js');
    await web(n, false);
    await web(n, true);
    rmSync(join(dir, peer), {recursive:true});
  }
  // Even a project with both packages installed gets only its chosen solver.
  for (const n of [2,3]) {
    const peer = 'node_modules/@dimforge/rapier'+n+'d-compat';
    cpSync(join(root, peer), join(dir, peer), {recursive:true});
  }
  for (const n of [2,3]) await web(n, false);
  console.log('Packed physics passed with no solver, 2D alone, 3D alone and both installed.' +
    (browser ? ' All six pages ran offline in Chromium.' : ''));
} finally {
  await browser?.close();
  rmSync(dir, {recursive:true, force:true});
}
